/**
 * Import external datasets into PECCD-compatible staging.
 * Does NOT change PECCD class ids or damage levels.
 *
 * Output: ml/datasets/external/raw
 * Then: npm run vision:prepare && npm run vision:train
 */
const fs = require('fs')
const path = require('path')

const outRaw = path.join(__dirname, 'datasets', 'external', 'raw')

// PECCD ids: 0 deep_crack, 1 simple_crack, 2 multi_branched, 3 spalling, 4 scaling, 5 holes
const PECCD = {
  simple_crack: 1,
  multi_branched: 2,
  spalling: 3,
  scaling: 4,
  holes: 5,
}

const MAX_PROVA_CRACK_IMAGES = Number(process.env.MAX_PROVA_CRACK_IMAGES || 1500)
const MAX_CICS_PER_CLASS = Number(process.env.MAX_CICS_PER_CLASS || 1200)

const sources = {
  damSegment: {
    images: path.join(process.env.DAMSEGMENT_ROOT || 'D:\\DamSegment', 'Damage Detection', 'Images'),
    labels: path.join(process.env.DAMSEGMENT_ROOT || 'D:\\DamSegment', 'Damage Detection', 'Labels', 'Yolo'),
    map: { 1: PECCD.spalling },
    prefix: 'damseg',
  },
  buildingSurface: {
    root: process.env.BUILDING_SURFACE_ROOT || 'D:\\dataset',
    splits: ['train', 'val', 'test'],
    map: { 3: PECCD.spalling },
    prefix: 'bsdef',
  },
  honeycomb: {
    root:
      process.env.HONEYCOMB_ROOT ||
      'D:\\honeycomb_defect_detection.v1-honeycomb-dataset.yolov8',
    splits: ['train', 'valid', 'test'],
    map: { 0: PECCD.holes },
    prefix: 'honey',
  },
  prova: {
    root: process.env.PROVA_ROOT || 'D:\\Prova.v1i.yolov8',
    splits: ['train', 'valid', 'test'],
    map: {
      0: PECCD.scaling,
      1: PECCD.scaling,
      6: PECCD.spalling,
      7: PECCD.simple_crack,
      15: PECCD.holes,
      18: PECCD.simple_crack,
      23: PECCD.spalling,
    },
    prefix: 'prova',
    crackSourceIds: new Set([7, 18]),
  },
  // Lexo — Concrete defect detection v4
  lexo: {
    root: process.env.LEXO_ROOT || 'D:\\Concrete defect detection.v4-train_80.yolov8',
    splits: ['train', 'valid', 'test'],
    map: {
      2: PECCD.scaling, // Scaling
      3: PECCD.spalling, // Spalling
      // skip Exposed_reinforcement, Ruststrain, crack, efflorescence
    },
    prefix: 'lexo',
  },
  // Structural Defects v4
  structural: {
    root: process.env.STRUCTURAL_ROOT || 'D:\\Structural Defects.v4i.yolov8',
    splits: ['train', 'valid', 'test'],
    map: {
      3: PECCD.simple_crack, // Fessura diagonale → simple_crack (approx)
      4: PECCD.scaling, // Scaling
      5: PECCD.spalling, // Spalling
      6: PECCD.holes, // Vespaio / honeycomb
    },
    prefix: 'struc',
    crackSourceIds: new Set([3]),
  },
  // CICS — classification folders → weak full-image boxes
  cics: {
    root:
      process.env.CICS_ROOT ||
      'D:\\Cracks In Concrete Structures (CICS) Dataset\\Cracks In Concrete Structures (CICS) Dataset\\CICS Dataset\\CICS',
    folders: [
      { name: 'Multibranched Crack', peccdId: PECCD.multi_branched, prefix: 'cics_multi' },
      { name: 'Simple Cracks', peccdId: PECCD.simple_crack, prefix: 'cics_simple' },
      // Without Crack skipped
    ],
  },
}

function ensureCleanDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
}

function linkOrCopy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true })
  if (fs.existsSync(to)) fs.rmSync(to)
  try {
    fs.linkSync(from, to)
  } catch {
    fs.copyFileSync(from, to)
  }
}

function findImageForStem(imagesDir, stem) {
  for (const ext of ['.jpg', '.jpeg', '.png', '.JPG', '.JPEG', '.PNG', '.webp']) {
    const candidate = path.join(imagesDir, `${stem}${ext}`)
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

function remapLabel(labelText, classMap) {
  const kept = []
  for (const line of labelText.trim().split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const parts = trimmed.split(/\s+/)
    const sourceId = Number(parts[0])
    if (!Number.isInteger(sourceId) || !(sourceId in classMap)) continue
    parts[0] = String(classMap[sourceId])
    kept.push(parts.join(' '))
  }
  return kept
}

function emptyStats() {
  return { imported: 0, boxes: 0, skippedEmpty: 0, missingImages: 0, capped: 0 }
}

function importMappedDir({ imagesDir, labelsDir, classMap, prefix, stats, crackSourceIds, crackBudget }) {
  if (!fs.existsSync(labelsDir) || !fs.existsSync(imagesDir)) {
    console.warn(`Skip ${prefix}: missing ${imagesDir} or ${labelsDir}`)
    return crackBudget
  }

  const labels = fs.readdirSync(labelsDir).filter((file) => file.toLowerCase().endsWith('.txt'))
  for (const labelFile of labels) {
    const stem = labelFile.replace(/\.txt$/i, '')
    const imagePath = findImageForStem(imagesDir, stem)
    if (!imagePath) {
      stats.missingImages += 1
      continue
    }

    const kept = remapLabel(fs.readFileSync(path.join(labelsDir, labelFile), 'utf8'), classMap)
    if (kept.length === 0) {
      stats.skippedEmpty += 1
      continue
    }

    if (crackSourceIds && crackBudget) {
      const onlyCrack = kept.every((line) => {
        const id = Number(line.split(/\s+/)[0])
        return id === PECCD.simple_crack
      })
      if (onlyCrack) {
        if (crackBudget.left <= 0) {
          stats.capped += 1
          continue
        }
        crackBudget.left -= 1
      }
    }

    const safeStem = `${prefix}_${stem}`.replace(/[^\w.\-()+ ]+/g, '_')
    linkOrCopy(imagePath, path.join(outRaw, `${safeStem}${path.extname(imagePath)}`))
    fs.writeFileSync(path.join(outRaw, `${safeStem}.txt`), `${kept.join('\n')}\n`, 'utf8')
    stats.imported += 1
    stats.boxes += kept.length
  }

  return crackBudget
}

function importRoboflowStyle(config, stats, crackBudget) {
  const root = config.root
  if (!fs.existsSync(root)) {
    console.warn(`Skip ${config.prefix}: missing ${root}`)
    return crackBudget
  }
  for (const split of config.splits) {
    crackBudget = importMappedDir({
      imagesDir: path.join(root, split, 'images'),
      labelsDir: path.join(root, split, 'labels'),
      classMap: config.map,
      prefix: `${config.prefix}_${split}`,
      stats,
      crackSourceIds: config.crackSourceIds,
      crackBudget,
    })
  }
  return crackBudget
}

/** CICS is classification-only; create a weak centered box covering most of the patch. */
function importCics(stats) {
  const root = sources.cics.root
  if (!fs.existsSync(root)) {
    console.warn(`Skip cics: missing ${root}`)
    return
  }

  for (const folder of sources.cics.folders) {
    const dir = path.join(root, folder.name)
    if (!fs.existsSync(dir)) {
      console.warn(`Skip cics folder: ${dir}`)
      continue
    }
    const images = fs
      .readdirSync(dir)
      .filter((file) => /\.(jpe?g|png|webp)$/i.test(file))
      .sort()

    let taken = 0
    for (const image of images) {
      if (taken >= MAX_CICS_PER_CLASS) {
        stats.capped += 1
        continue
      }
      const from = path.join(dir, image)
      const stem = path.parse(image).name
      const safeStem = `${folder.prefix}_${stem}`.replace(/[^\w.\-()+ ]+/g, '_')
      linkOrCopy(from, path.join(outRaw, `${safeStem}${path.extname(image)}`))
      // inset box so the model does not treat the whole frame edge as object
      fs.writeFileSync(
        path.join(outRaw, `${safeStem}.txt`),
        `${folder.peccdId} 0.5 0.5 0.85 0.85\n`,
        'utf8',
      )
      stats.imported += 1
      stats.boxes += 1
      taken += 1
    }
  }
}

ensureCleanDir(outRaw)

const summary = {
  out: outRaw,
  damSegment: emptyStats(),
  buildingSurface: emptyStats(),
  honeycomb: emptyStats(),
  prova: emptyStats(),
  lexo: emptyStats(),
  structural: emptyStats(),
  cics: emptyStats(),
}

importMappedDir({
  imagesDir: sources.damSegment.images,
  labelsDir: sources.damSegment.labels,
  classMap: sources.damSegment.map,
  prefix: sources.damSegment.prefix,
  stats: summary.damSegment,
})

for (const split of sources.buildingSurface.splits) {
  importMappedDir({
    imagesDir: path.join(sources.buildingSurface.root, 'images', split),
    labelsDir: path.join(sources.buildingSurface.root, 'labels', split),
    classMap: sources.buildingSurface.map,
    prefix: `${sources.buildingSurface.prefix}_${split}`,
    stats: summary.buildingSurface,
  })
}

importRoboflowStyle(sources.honeycomb, summary.honeycomb)

const provaCrackBudget = { left: MAX_PROVA_CRACK_IMAGES }
importRoboflowStyle(sources.prova, summary.prova, provaCrackBudget)

importRoboflowStyle(sources.lexo, summary.lexo)

const structuralCrackBudget = { left: 800 }
importRoboflowStyle(sources.structural, summary.structural, structuralCrackBudget)

importCics(summary.cics)

const parts = [
  summary.damSegment,
  summary.buildingSurface,
  summary.honeycomb,
  summary.prova,
  summary.lexo,
  summary.structural,
  summary.cics,
]
summary.totalImages = parts.reduce((sum, part) => sum + part.imported, 0)
summary.totalBoxes = parts.reduce((sum, part) => sum + part.boxes, 0)
summary.limits = {
  maxProvaCrackImages: MAX_PROVA_CRACK_IMAGES,
  maxCicsPerClass: MAX_CICS_PER_CLASS,
  maxStructuralDiagonalCrack: 800,
}
summary.mappingNotes = {
  lexo: 'Scaling→4, Spalling→3',
  structural: 'Scaling→4, Spalling→3, Vespaio→5, Fessura→simple_crack(capped)',
  cics: 'Multibranched→2, Simple→1 as weak full-image boxes (no deep_crack source)',
}
summary.next = [
  'Remove-Item -Recurse -Force ml\\runs\\peccd-yolov8n -ErrorAction SilentlyContinue',
  'npm run vision:prepare',
  'npm run vision:train',
]

console.log(JSON.stringify(summary, null, 2))

if (summary.totalImages === 0) {
  console.error('No external samples imported. Check dataset paths.')
  process.exit(1)
}

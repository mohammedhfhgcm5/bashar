/**
 * Import spalling-only samples from external datasets into a PECCD-compatible
 * staging folder. Does NOT change PECCD class order or damage levels.
 *
 * Mapping:
 *   DamSegment YOLO class 1 (spalling)  -> PECCD id 3 (spalling)
 *   D:\dataset YOLO class 3 (spalling)  -> PECCD id 3 (spalling)
 *
 * Other classes are dropped. Output: ml/datasets/external-spalling/raw
 * Then run: npm run vision:prepare
 */
const fs = require('fs')
const path = require('path')

const PECCD_SPALLING_ID = 3
const outRaw = path.join(__dirname, 'datasets', 'external-spalling', 'raw')

const damSegment = {
  root: process.env.DAMSEGMENT_ROOT || 'D:\\DamSegment',
  images: path.join(process.env.DAMSEGMENT_ROOT || 'D:\\DamSegment', 'Damage Detection', 'Images'),
  labels: path.join(process.env.DAMSEGMENT_ROOT || 'D:\\DamSegment', 'Damage Detection', 'Labels', 'Yolo'),
  sourceClassId: 1,
  prefix: 'damseg',
}

const buildingSurface = {
  root: process.env.BUILDING_SURFACE_ROOT || 'D:\\dataset',
  sourceClassId: 3,
  prefix: 'bsdef',
  splits: ['train', 'val', 'test'],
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
  for (const ext of ['.jpg', '.jpeg', '.png', '.JPG', '.JPEG', '.PNG']) {
    const candidate = path.join(imagesDir, `${stem}${ext}`)
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

function remapSpallingLabel(labelText, sourceClassId) {
  const kept = []
  for (const line of labelText.trim().split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const parts = trimmed.split(/\s+/)
    const classId = Number(parts[0])
    if (classId !== sourceClassId) continue
    parts[0] = String(PECCD_SPALLING_ID)
    kept.push(parts.join(' '))
  }
  return kept
}

function importFromFlatYolo({ imagesDir, labelsDir, sourceClassId, prefix, stats }) {
  if (!fs.existsSync(labelsDir) || !fs.existsSync(imagesDir)) {
    console.warn(`Skip ${prefix}: missing ${imagesDir} or ${labelsDir}`)
    return
  }

  const labels = fs.readdirSync(labelsDir).filter((file) => file.toLowerCase().endsWith('.txt'))
  for (const labelFile of labels) {
    const stem = labelFile.replace(/\.txt$/i, '')
    const imagePath = findImageForStem(imagesDir, stem)
    if (!imagePath) {
      stats.missingImages += 1
      continue
    }

    const kept = remapSpallingLabel(fs.readFileSync(path.join(labelsDir, labelFile), 'utf8'), sourceClassId)
    if (kept.length === 0) {
      stats.skippedNoSpalling += 1
      continue
    }

    const safeStem = `${prefix}_${stem}`.replace(/[^\w.\-()+ ]+/g, '_')
    const imageExt = path.extname(imagePath)
    linkOrCopy(imagePath, path.join(outRaw, `${safeStem}${imageExt}`))
    fs.writeFileSync(path.join(outRaw, `${safeStem}.txt`), `${kept.join('\n')}\n`, 'utf8')
    stats.imported += 1
    stats.boxes += kept.length
  }
}

function importBuildingSurface(stats) {
  const root = buildingSurface.root
  if (!fs.existsSync(root)) {
    console.warn(`Skip ${buildingSurface.prefix}: missing ${root}`)
    return
  }

  for (const split of buildingSurface.splits) {
    importFromFlatYolo({
      imagesDir: path.join(root, 'images', split),
      labelsDir: path.join(root, 'labels', split),
      sourceClassId: buildingSurface.sourceClassId,
      prefix: `${buildingSurface.prefix}_${split}`,
      stats,
    })
  }
}

ensureCleanDir(outRaw)

const damStats = { imported: 0, boxes: 0, skippedNoSpalling: 0, missingImages: 0 }
const bsStats = { imported: 0, boxes: 0, skippedNoSpalling: 0, missingImages: 0 }

importFromFlatYolo({
  imagesDir: damSegment.images,
  labelsDir: damSegment.labels,
  sourceClassId: damSegment.sourceClassId,
  prefix: damSegment.prefix,
  stats: damStats,
})

importBuildingSurface(bsStats)

const summary = {
  out: outRaw,
  peccdSpallingId: PECCD_SPALLING_ID,
  damSegment: damStats,
  buildingSurface: bsStats,
  totalImages: damStats.imported + bsStats.imported,
  totalBoxes: damStats.boxes + bsStats.boxes,
  next: 'npm run vision:prepare && npm run vision:train',
}

console.log(JSON.stringify(summary, null, 2))

if (summary.totalImages === 0) {
  console.error('No spalling samples imported. Check dataset paths.')
  process.exit(1)
}

/**
 * Demo seed: organization, org user, citizen, sample reports with PECCD photos, a demo repair
 * catalog, room surveys, versioned cost estimates, review logs and aid (with coverage).
 * Safe to re-run: every piece is created only when missing. Existing demo passwords are kept
 * unless SEED_RESET_PASSWORDS=1.
 *
 * Estimates are computed with the API's own CostService, so run `npm run build` first
 * (apps/api/dist). Without it the estimate/allocation part is skipped with a warning.
 * The catalog prices are DEMO values, not market prices.
 *
 * Run from repo root: npm run db:seed
 */
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { randomUUID } from 'crypto'
import { copyFile, mkdir, readdir } from 'fs/promises'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

const prisma = new PrismaClient()
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const uploadRoot = process.env.UPLOAD_DIR
  ? path.resolve(process.cwd(), process.env.UPLOAD_DIR)
  : path.join(root, 'apps/api/uploads')
const imageDir = path.join(root, 'ml/datasets/peccd/images/train')
const password = process.env.SEED_PASSWORD || 'Demo1234!'
const resetPasswords = process.env.SEED_RESET_PASSWORDS === '1'

const samples = [
  {
    address: 'المزة، دمشق',
    lat: 33.5035,
    lng: 36.2582,
    propertyType: 'APARTMENT',
    description: 'تشققات ظاهرة على الواجهة وتفتت سطحي قرب الشرفة بعد الزلزال.',
    damageLevel: 'HIGH',
    status: 'SUBMITTED',
  },
  {
    address: 'كفرسوسة، دمشق',
    lat: 33.4951,
    lng: 36.2714,
    propertyType: 'HOUSE',
    description: 'ثقوب في الجدار الحامل وشقوق متفرعة على السقف الداخلي.',
    damageLevel: 'CRITICAL',
    status: 'APPROVED',
  },
  {
    address: 'أبو رمانة، دمشق',
    lat: 33.5218,
    lng: 36.2789,
    propertyType: 'BUILDING',
    description: 'شقوق بسيطة على الجدار الخارجي دون سقوط عناصر.',
    damageLevel: 'LOW',
    status: 'UNDER_REVIEW',
  },
  {
    address: 'المهاجرين، دمشق',
    lat: 33.5156,
    lng: 36.2681,
    propertyType: 'COMMERCIAL',
    description: 'تقشر خرسانة على الأعمدة الأمامية مع شق عميق في أحدها.',
    damageLevel: 'CRITICAL',
    status: 'APPROVED',
  },
  {
    address: 'ركن الدين، دمشق',
    lat: 33.5382,
    lng: 36.2915,
    propertyType: 'HOUSE',
    description: 'مسودة بلاغ لمنزل يحتاج صوراً إضافية قبل الإرسال.',
    damageLevel: 'MEDIUM',
    status: 'DRAFT',
  },
  {
    address: 'المالكي، دمشق',
    lat: 33.5199,
    lng: 36.281,
    propertyType: 'VILLA',
    description: 'بلاغ عن فيلا بدون صور كافية لتحديد الضرر.',
    damageLevel: 'LOW',
    status: 'REJECTED',
    rejectionReason: 'الصور غير واضحة، يرجى إعادة التصوير من زوايا متعددة.',
  },
  {
    address: 'باب توما، دمشق',
    lat: 33.5128,
    lng: 36.3159,
    propertyType: 'ARAB_HOUSE',
    description: 'تشققات في جدران البيت العربي حول الباحة وتفتت في الإطار الحجري.',
    damageLevel: 'MEDIUM',
    status: 'SUBMITTED',
  },
]

async function pickImages(count) {
  let names = []
  try {
    names = (await readdir(imageDir)).filter((name) => /\.(jpe?g|png|webp)$/i.test(name))
  } catch {
    names = []
  }
  if (names.length === 0) {
    console.log('No seed photos found. Demo reports will be created without images.')
    return []
  }
  const chosen = []
  for (let i = 0; i < count; i += 1) {
    chosen.push(names[i % names.length])
  }
  return chosen
}

async function attachImages(reportId, fileNames) {
  const stored = []
  for (const name of fileNames) {
    const id = randomUUID()
    const ext = path.extname(name).slice(1).toLowerCase() || 'jpg'
    const key = `${reportId}/${id}.${ext}`
    const dest = path.join(uploadRoot, key)
    await mkdir(path.dirname(dest), { recursive: true })
    await copyFile(path.join(imageDir, name), dest)
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
    stored.push({
      id,
      storageKey: key,
      originalName: name,
      mimeType: mime,
      sizeBytes: 1,
    })
  }
  return stored
}

async function upsertUser(data) {
  const existing = await prisma.user.findUnique({ where: { email: data.email } })
  if (existing) {
    return prisma.user.update({
      where: { id: existing.id },
      data: {
        fullName: data.fullName,
        phone: data.phone,
        ...(resetPasswords ? { passwordHash: data.passwordHash } : {}),
        role: data.role,
        organizationId: data.organizationId ?? null,
        isActive: true,
      },
    })
  }
  return prisma.user.create({ data })
}

// ---- Demo repair catalog (DEMO prices, not market data) -------------------------------------
const base = { active: true, currency: 'USD', region: '', effective: '2025-01-01', origin: 'بيانات تجريبية (ليست أسعار سوق)' }
const material = (code, name, unit, price, category) => ({ ...base, kind: 'material', code, name, unit, price, category })
const labor = (code, name, unit, price) => ({ ...base, kind: 'labor', code, name, unit, price, category: 'أجور' })
const rule = (code, name, type, element, unit, levels, lines) => ({
  kind: 'rule',
  active: true,
  engineering: false,
  code,
  name,
  type,
  element,
  unit,
  levels,
  lines,
})
export const catalog = [
  material('demo-putty', 'معجون جدران', 'كغ', '0.60', 'دهانات'),
  material('demo-paint', 'دهان داخلي', 'لتر', '3.00', 'دهانات'),
  material('demo-cement', 'إسمنت', 'كغ', '0.15', 'بناء'),
  material('demo-plaster', 'مونة ترميم', 'كغ', '0.30', 'بناء'),
  labor('demo-labor-m2', 'أجرة عامل لكل م²', 'م²', '2.50'),
  labor('demo-labor-m', 'أجرة عامل لكل متر طولي', 'م', '1.50'),
  rule('demo-rule-paint', 'إعادة طلاء الجدار', 'تقشر الدهان', 'الجدار الأول', 'م²', ['LOW', 'MEDIUM'], [
    { code: 'demo-putty', rate: 0.5, waste: 10 },
    { code: 'demo-paint', rate: 0.25, waste: 10 },
    { code: 'demo-labor-m2', rate: 1, waste: 0 },
  ]),
  rule('demo-rule-crack', 'ترميم شق بسيط', 'شق بسيط', 'الجدار الثاني', 'م', ['LOW', 'MEDIUM'], [
    { code: 'demo-cement', rate: 1.5, waste: 5 },
    { code: 'demo-putty', rate: 0.4, waste: 10 },
    { code: 'demo-labor-m', rate: 1, waste: 0 },
  ]),
  rule('demo-rule-scaling', 'ترميم تفتت سطحي في السقف', 'تفتت سطحي', 'السقف', 'م²', ['MEDIUM', 'HIGH'], [
    { code: 'demo-plaster', rate: 12, waste: 8 },
    { code: 'demo-labor-m2', rate: 1, waste: 0 },
  ]),
]

// ---- Demo room surveys, one per sample address ------------------------------------------
const uid = () => randomUUID()
const room = (o) => ({ id: uid(), accessible: true, damages: [], ...o })
const damage = (o) => ({ id: uid(), source: 'MANUAL', engineering: false, confirmed: true, images: [], ...o })
const survey = (rooms, photos, extra = {}) => ({
  currency: 'USD',
  region: '',
  city: 'دمشق',
  construction: 'هيكل بيتوني',
  cause: 'زلزال',
  date: '2023-02-06',
  rooms,
  photos: photos.filter(Boolean),
  ...extra,
})
// img = stored image (or undefined when the demo has no photos); a photo links one image to a room.
const link = (img, r, element) => (img ? { image: img.id, room: r.id, element } : null)
const ids = (img) => (img ? [img.id] : [])

const lounge = (imgs, repair = {}) => {
  const walls = imgs[0]
  const ceiling = imgs[1]
  const r = room({
    name: 'الصالون',
    type: 'صالون',
    condition: 'متضررة',
    length: 5,
    width: 4,
    height: 3,
    doors: { count: 1, width: 1, height: 2.1 },
    windows: { count: 2, width: 1.5, height: 1.2 },
  })
  r.damages = [
    damage({
      type: 'تقشر الدهان',
      element: 'الجدار الأول',
      method: 'مساحة مباشرة',
      area: repair.paint ?? 6,
      level: repair.paintLevel ?? 'LOW',
      confirmed: repair.confirmed ?? true,
      images: ids(walls),
    }),
    damage({
      type: 'تفتت سطحي',
      element: 'السقف',
      method: 'مساحة مباشرة',
      area: 4,
      level: 'MEDIUM',
      confirmed: repair.confirmed ?? true,
      images: ids(ceiling),
    }),
  ]
  return { r, photos: [link(walls, r, 'الجدار الأول'), link(ceiling, r, 'السقف')] }
}
const bedroom = (imgs, length = 2.5, source = 'MANUAL') => {
  const r = room({ name: 'غرفة النوم', type: 'غرفة نوم', condition: 'متضررة', length: 4, width: 3.5, height: 2.8 })
  r.damages = [
    damage({
      type: 'شق بسيط',
      element: 'الجدار الثاني',
      method: 'طول',
      length,
      level: 'LOW',
      source,
      images: ids(imgs[0]),
    }),
  ]
  return { r, photos: [link(imgs[0], r, 'الجدار الثاني')] }
}

/** addr -> (images) => { versions: [{ actor, reason, survey, stale?, approve? }] } */
export const plans = {
  'المزة، دمشق': (imgs) => {
    const { r, photos } = lounge(imgs)
    const sleep = room({ name: 'الشرفة', type: 'شرفة', condition: 'سليمة ظاهرياً', length: 3, width: 1.5, height: 2.8 })
    return {
      versions: [{ actor: 'citizen', reason: 'إنشاء البلاغ', survey: survey([r, sleep], photos, { district: 'المزة', floors: 5, floor: 3, year: 1995 }) }],
    }
  },
  'كفرسوسة، دمشق': (imgs) => {
    const { r, photos } = bedroom(imgs)
    return {
      versions: [
        {
          actor: 'supervisor',
          reason: 'تقدير أعمال التشطيب بعد المعاينة',
          approve: true,
          survey: survey([r], photos, { district: 'كفرسوسة', transport: '20.00', debris: '15.00' }),
        },
      ],
    }
  },
  'أبو رمانة، دمشق': (imgs) => {
    const first = bedroom(imgs, 1.2)
    const second = structuredClone(first)
    second.r.damages[0].length = 1.8
    second.r.damages[0].source = 'REVIEWER_ADJUSTED'
    return {
      versions: [
        { actor: 'citizen', reason: 'إنشاء البلاغ', stale: true, survey: survey([first.r], first.photos, { district: 'أبو رمانة' }) },
        { actor: 'supervisor', reason: 'تصحيح طول الشق بعد المعاينة', survey: survey([second.r], second.photos, { district: 'أبو رمانة' }) },
      ],
    }
  },
  'المهاجرين، دمشق': (imgs) => {
    const r = room({ name: 'المستودع', type: 'مستودع', condition: 'متضررة', length: 8, width: 6, height: 4 })
    r.damages = [
      damage({
        type: 'تقشر الخرسانة',
        element: 'العمود',
        method: 'عدد',
        pieces: 2,
        level: 'CRITICAL',
        engineering: true,
        notes: 'حديد التسليح ظاهر في عمودين أماميين.',
        images: ids(imgs[0]),
      }),
    ]
    return {
      versions: [
        {
          actor: 'citizen',
          reason: 'إنشاء البلاغ',
          survey: survey([r], [link(imgs[0], r, 'العمود')], { district: 'المهاجرين', construction: 'أعمدة بيتونية', floors: 3 }),
        },
      ],
    }
  },
  'ركن الدين، دمشق': (imgs) => {
    const { r, photos } = lounge(imgs, { confirmed: false, paint: 5, paintLevel: 'MEDIUM' })
    return { versions: [{ actor: 'citizen', reason: 'مسودة', survey: survey([r], photos, { district: 'ركن الدين' }) }] }
  },
}

async function loadCostService() {
  const file = path.join(root, 'apps/api/dist/repair/cost.service.js')
  try {
    const mod = await import(pathToFileURL(file).href)
    const Service = mod.CostService ?? mod.default?.CostService
    if (!Service) throw new Error('CostService export not found')
    return new Service()
  } catch (error) {
    console.warn(`Skipping estimates and allocations (build the API first): ${error.message}`)
    return null
  }
}

const logFor = {
  APPROVED: { action: 'APPROVE', note: 'اعتماد البلاغ بعد المراجعة.' },
  REJECTED: { action: 'REJECT', note: 'رفض البلاغ لعدم كفاية الصور.' },
}

/** Fills everything beyond the base report rows. Each step is skipped when already present. */
async function enrich({ citizen, supervisor, org, orgUser }) {
  // Catalog revisions (version 1 only; admins version them later from the UI).
  const have = new Set((await prisma.repairRevision.findMany({ select: { code: true } })).map((r) => r.code))
  const fresh = catalog.filter((entry) => !have.has(entry.code))
  if (fresh.length) {
    await prisma.repairRevision.createMany({
      data: fresh.map((entry) => ({ code: entry.code, version: 1, actorId: supervisor.id, entry })),
    })
  }

  const reports = await prisma.report.findMany({
    where: { submittedById: citizen.id },
    orderBy: { createdAt: 'asc' },
    include: { property: true, images: { orderBy: { createdAt: 'asc' } }, estimates: true, reviewLogs: true },
  })

  for (const report of reports) {
    const log = logFor[report.status]
    if (log && report.reviewLogs.length === 0) {
      const after = {
        status: report.status,
        damageLevel: report.damageLevel,
        description: report.description,
        rejectionReason: report.rejectionReason,
      }
      await prisma.reviewLog.create({
        data: {
          reportId: report.id,
          actorId: supervisor.id,
          action: log.action,
          note: report.rejectionReason ?? log.note,
          before: { ...after, status: 'SUBMITTED', rejectionReason: null },
          after,
        },
      })
    }
  }

  const costs = await loadCostService()
  if (!costs) return
  const history = (await prisma.repairRevision.findMany({ orderBy: { version: 'desc' } })).map((r) => ({
    entry: r.entry,
    version: r.version,
    actorId: r.actorId,
    createdAt: r.createdAt.toISOString(),
  }))
  const actors = { citizen: citizen.id, supervisor: supervisor.id }
  const quotes = new Map()

  for (const report of reports) {
    const plan = plans[report.property.address]?.(report.images)
    if (!plan || report.estimates.length > 0) continue
    let version = 0
    for (const step of plan.versions) {
      version += 1
      const result = JSON.parse(JSON.stringify(costs.calculate(step.survey, history)))
      await prisma.costEstimate.create({
        data: {
          reportId: report.id,
          version,
          actorId: actors[step.actor],
          reason: step.reason,
          survey: step.survey,
          result,
          stale: step.stale ?? false,
          ...(step.approve && report.status === 'APPROVED' && result.total !== null
            ? { approvedAt: new Date(), approvedBy: supervisor.id }
            : {}),
        },
      })
      quotes.set(report.id, result)
    }
  }

  // Aid: planned shelter on the first approved report, plus delivered/in-progress samples.
  const approved = reports.filter((r) => r.status === 'APPROVED')
  const priced = await prisma.costEstimate.findFirst({
    where: { reportId: { in: approved.map((r) => r.id) }, approvedAt: { not: null } },
    orderBy: { createdAt: 'asc' },
  })
  const wanted = []
  if (approved[0]) {
    wanted.push({
      reportId: approved[0].id,
      aidType: 'SHELTER',
      status: 'PLANNED',
      notes: 'توزيع إيواء تجريبي مرتبط بأول بلاغ معتمد.',
      scheduledAt: new Date(),
    })
  }
  if (priced) {
    wanted.push({
      reportId: priced.reportId,
      aidType: 'RECONSTRUCTION',
      status: 'DELIVERED',
      notes: 'مواد ترميم مسلّمة تغطي جزءاً من التقدير المعتمد.',
      scheduledAt: new Date(Date.now() - 7 * 86400000),
      deliveredAt: new Date(Date.now() - 2 * 86400000),
      allocate: priced,
    })
  }
  const second = approved.find((r) => r.id !== priced?.reportId)
  if (second) {
    wanted.push({
      reportId: second.id,
      aidType: 'FOOD',
      status: 'IN_PROGRESS',
      notes: 'سلال غذائية قيد التوزيع.',
      scheduledAt: new Date(),
    })
  }

  for (const aid of wanted) {
    const exists = await prisma.aidDistribution.findFirst({
      where: { reportId: aid.reportId, organizationId: org.id, aidType: aid.aidType },
      include: { allocation: true },
    })
    let row = exists
    if (!row) {
      const { allocate: _skip, ...data } = aid
      row = await prisma.aidDistribution.create({
        data: { ...data, organizationId: org.id, createdById: orgUser.id },
        include: { allocation: true },
      })
    }
    if (aid.allocate && !row.allocation) {
      const quote = aid.allocate.result
      const codes = [...new Set(quote.lines.filter((l) => l.rate.kind === 'material').map((l) => l.rate.code))]
      const items = codes.map((code) => {
        const required = quote.lines
          .filter((l) => l.rate.code === code)
          .reduce((sum, l) => sum + Number(l.quantity), 0)
        return { code, quantity: Math.max(0.01, Math.round((required / 2) * 100) / 100) }
      })
      await prisma.aidAllocation.create({
        data: {
          aidId: row.id,
          actorId: orgUser.id,
          details: { currency: quote.currency, value: (Number(quote.total) / 2).toFixed(2), items },
        },
      })
    }
  }
}

async function main() {
  const hash = await bcrypt.hash(password, 12)
  let org = await prisma.organization.findFirst({ where: { contactEmail: 'org@damage.local' } })
  if (org) {
    org = await prisma.organization.update({
      where: { id: org.id },
      data: {
        name: 'منظمة الإغاثة التجريبية',
        description: 'جهة تجريبية لتوزيع المساعدات على البلاغات المعتمدة.',
        contactPhone: '0933000000',
        isActive: true,
      },
    })
  } else {
    org = await prisma.organization.create({
      data: {
        name: 'منظمة الإغاثة التجريبية',
        description: 'جهة تجريبية لتوزيع المساعدات على البلاغات المعتمدة.',
        contactEmail: 'org@damage.local',
        contactPhone: '0933000000',
      },
    })
  }

  const supervisorEmail = (process.env.BOOTSTRAP_SUPERVISOR_EMAIL || 'supervisor@damage.local').toLowerCase()
  let supervisor = await prisma.user.findUnique({ where: { email: supervisorEmail } })
  if (!supervisor) {
    supervisor = await prisma.user.create({
      data: {
        fullName: process.env.BOOTSTRAP_SUPERVISOR_NAME || 'مشرف النظام',
        email: supervisorEmail,
        phone: process.env.BOOTSTRAP_SUPERVISOR_PHONE || '0900000000',
        passwordHash: await bcrypt.hash(process.env.BOOTSTRAP_SUPERVISOR_PASSWORD || password, 12),
        role: 'SUPERVISOR',
      },
    })
  }

  const citizen = await upsertUser({
    fullName: 'مواطن تجريبي',
    email: 'citizen@damage.local',
    phone: '0944000000',
    passwordHash: hash,
    role: 'CITIZEN',
  })

  const orgUser = await upsertUser({
    fullName: 'منسق المنظمة',
    email: 'org@damage.local',
    phone: '0955000000',
    passwordHash: hash,
    role: 'ORGANIZATION',
    organizationId: org.id,
  })

  const existingReports = await prisma.report.count({ where: { submittedById: citizen.id } })
  if (existingReports < samples.length) {
    const year = new Date().getFullYear()
    let counter = await prisma.reportCounter.findUnique({ where: { year } })
    if (!counter) counter = await prisma.reportCounter.create({ data: { year, last: 0 } })

    const imagePool = await pickImages(samples.length * 2)
    let imageCursor = 0
    const toCreate = samples.slice(existingReports)

    for (const sample of toCreate) {
      counter = await prisma.reportCounter.update({
        where: { year },
        data: { last: { increment: 1 } },
      })
      const reportId = randomUUID()
      const photoNames = imagePool.length
        ? [imagePool[imageCursor++], imagePool[imageCursor++]].filter(Boolean)
        : []
      const files = await attachImages(reportId, photoNames)
      const property = await prisma.property.create({
        data: {
          address: sample.address,
          lat: sample.lat,
          lng: sample.lng,
          propertyType: sample.propertyType,
        },
      })
      const submitted = sample.status !== 'DRAFT'
      const approved = sample.status === 'APPROVED'
      await prisma.report.create({
        data: {
          id: reportId,
          referenceCode: `RPT-${year}-${String(counter.last).padStart(5, '0')}`,
          propertyId: property.id,
          submittedById: citizen.id,
          description: sample.description,
          damageLevel: sample.damageLevel,
          status: sample.status,
          submittedAt: submitted ? new Date() : null,
          reviewedAt: approved || sample.status === 'REJECTED' ? new Date() : null,
          reviewedById: approved || sample.status === 'REJECTED' ? supervisor.id : null,
          rejectionReason: sample.rejectionReason ?? null,
          images: { create: files },
        },
      })
    }
  }

  await enrich({ citizen, supervisor, org, orgUser })

  console.log('Seed ready.')
  console.log(`  supervisor: ${supervisorEmail} / (BOOTSTRAP_SUPERVISOR_PASSWORD)`)
  console.log(`  citizen:    citizen@damage.local / ${password}`)
  console.log(`  org user:   org@damage.local / ${password}`)
  console.log('Open each seeded report and press «تقييم الصور» if assessment is empty.')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
    .catch((error) => {
      console.error(error)
      process.exitCode = 1
    })
    .finally(async () => {
      await prisma.$disconnect()
    })
}

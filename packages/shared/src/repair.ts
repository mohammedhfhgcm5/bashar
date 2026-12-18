import { z } from 'zod'
import { DamageLevel } from './levels'
import { aggregateDamage, type DamageSuggestion } from './defects'

export const roomTypes = [
  'غرفة نوم',
  'غرفة معيشة',
  'صالون',
  'غرفة طعام',
  'مطبخ',
  'حمام',
  'مرحاض',
  'ممر',
  'شرفة',
  'مستودع',
  'درج',
  'سطح',
  'مرفق آخر',
] as const
export const conditions = ['لم يتم تقييمها', 'سليمة ظاهرياً', 'متضررة', 'غير قابلة للوصول'] as const
export const elements = [
  'الجدار الأول',
  'الجدار الثاني',
  'الجدار الثالث',
  'الجدار الرابع',
  'جدار إضافي',
  'السقف',
  'الأرضية',
  'الباب',
  'النافذة',
  'العمود',
  'الجسر',
  'التمديدات الكهربائية',
  'التمديدات الصحية',
  'عنصر آخر',
] as const
const walls: readonly string[] = elements.slice(0, 5)
/** Rules written for one wall apply to every wall; an exact element match wins when one exists. */
export function byElement<T extends { entry: object }>(list: T[], element: string): T[] {
  const of = (x: T) => ('element' in x.entry ? String(x.entry.element) : '')
  const exact = list.filter((x) => of(x) === element)
  if (exact.length || !walls.includes(element)) return exact
  return list.filter((x) => walls.includes(of(x)))
}
export const finishes = ['على الهيكل', 'اقتصادي', 'متوسط', 'جيد', 'فاخر', 'غير معروف'] as const
export const units = ['م²', 'م', 'م³', 'قطعة'] as const
export const materials = [...units, 'كغ', 'لتر', 'طن', 'كيس'] as const
export const modes = ['غير متوفر', 'طول × عرض', 'مساحة مباشرة', 'طول', 'حجم', 'عدد'] as const
const level = z.nativeEnum(DamageLevel),
  currency = z.enum(['USD', 'SYP']),
  text = z.string().trim().max(200),
  name = text.min(1, 'أدخل الاسم أو النوع'),
  id = z.string().uuid(),
  positive = z.number().finite().positive('أدخل قيمة موجبة').max(1e8),
  dim = positive.max(1000),
  count = z.number().int().min(0).max(1000)
const money = z.string().regex(/^(0|[1-9]\d{0,11})(\.\d{1,4})?$/, 'أدخل مبلغاً صالحاً حتى أربع منازل عشرية')
const damage = z.object({
  id,
  reference: text.optional(),
  workGroup: text.optional(),
  original: z
    .object({
      source: z.literal('AI_DETECTED'),
      label: name,
      level,
      confidence: z.number().min(0).max(1),
      box: z.array(z.number()).length(4),
    })
    .optional(),
  element: z.enum(elements),
  type: name,
  level: level.optional(),
  source: z.enum(['MANUAL', 'AI_CONFIRMED', 'REVIEWER_ADJUSTED']),
  images: z.array(name).max(10),
  method: z.enum(modes),
  length: dim.optional(),
  width: dim.optional(),
  depth: dim.optional(),
  area: positive.optional(),
  volume: positive.optional(),
  pieces: positive.int().optional(),
  confirmed: z.boolean(),
  engineering: z.boolean(),
  notes: text.optional(),
  rule: text.optional(),
  detection: z.object({ image: name, index: count }).optional(),
})
const opening = z.object({
  count,
  width: dim.optional(),
  height: dim.optional(),
  wall: z.number().int().min(0).max(3).optional(),
})
const room = z.object({
  id,
  name,
  type: z.enum(roomTypes),
  condition: z.enum(conditions),
  accessible: z.boolean().optional(),
  length: dim.optional(),
  width: dim.optional(),
  height: dim.optional(),
  area: positive.optional(),
  doors: opening.optional(),
  windows: opening.optional(),
  floor: text.optional(),
  walls: text.optional(),
  ceiling: text.optional(),
  notes: text.optional(),
  damages: z.array(damage).max(100),
})
export type Room = z.infer<typeof room>
export type Damage = z.infer<typeof damage>
export function geometry(r: Room) {
  const { length: l, width: w, height: h } = r
  const area = l && w ? l * w : r.area,
    perimeter = l && w ? 2 * (l + w) : undefined,
    gross = perimeter && h ? perimeter * h : undefined
  const openings = [r.doors, r.windows]
  const known = openings.every((o) => o && (!o.count || (o.width && o.height)))
  const cut = (wall?: number) =>
    openings.reduce(
      (n, o) =>
        n +
        (o?.width && o.height && (wall === undefined || wall === o.wall) ? o.count * o.width * o.height : 0),
      0,
    )
  const net = gross && known ? gross - cut() : undefined
  return {
    area,
    ceiling: area,
    perimeter,
    gross,
    net,
    volume: area && h ? area * h : undefined,
    wallAreas: [l, w, l, w].map((x, i) => (x && h ? x * h - cut(i) : undefined)),
  }
}
export function measure(r: Room, d: Damage) {
  const g = geometry(r),
    i = elements.indexOf(d.element)
  const limit = i < 4 ? g.wallAreas[i] : i === 5 || i === 6 ? g.area : undefined
  const index = modes.indexOf(d.method)
  const unit = ([undefined, units[0], ...units] as const)[index]
  const quantity = [
    undefined,
    d.length && d.width ? d.length * d.width : undefined,
    d.area,
    d.length,
    d.volume,
    d.pieces,
  ][index]
  const grossBasis =
    i < 4 &&
    [r.doors, r.windows].some(
      (o) => !o || (o.count && (o.wall === undefined || (o.wall === i && (!o.height || !o.width)))),
    )
  const percent = unit === 'م²' && quantity && limit ? (100 * quantity) / limit : undefined
  return { unit, quantity, limit, percent, grossBasis }
}
export const surveySchema = z
  .object({
    capacity: text.optional(),
    region: text.optional(),
    city: text.optional(),
    district: text.optional(),
    area: positive.optional(),
    floors: count.min(1).optional(),
    floor: z.number().int().min(-20).max(1000).optional(),
    year: z.number().int().min(1).max(new Date().getFullYear()).optional(),
    construction: text.optional(),
    finish: z.enum(finishes).optional(),
    occupancy: text.optional(),
    cause: text.optional(),
    date: z
      .string()
      .date()
      .refine((v) => v <= new Date().toISOString().slice(0, 10), 'تاريخ الضرر في المستقبل')
      .optional(),
    rooms: z.array(room).max(100),
    photos: z
      .array(z.object({ image: name, room: id.optional(), element: z.enum(elements).optional() }))
      .max(10),
    currency,
    transport: money.optional(),
    debris: money.optional(),
    other: money.optional(),
    referral: text.optional(),
  })
  .superRefine((s, c) => {
    const issue = (message: string) => c.addIssue({ code: 'custom', message })
    const ids = new Set<string>(),
      photos = new Set<string>(),
      refs = new Set<string>()
    for (const p of s.photos) {
      if (photos.has(p.image) || (p.room && !s.rooms.some((r) => r.id === p.room)))
        issue('تحقق من ارتباط الصور بالغرف')
      photos.add(p.image)
    }
    for (const r of s.rooms) {
      if (ids.has(r.id)) issue('غرفة مكررة')
      ids.add(r.id)
      const g = geometry(r)
      if (
        (r.area && (r.length || r.width)) ||
        (g.net != null && g.net < 0) ||
        g.wallAreas.some((x) => x != null && x < 0)
      )
        issue('تحقق من أبعاد الغرفة والفتحات')
      if ([r.doors, r.windows].some((o) => o?.count && o.height && r.height && o.height > r.height))
        issue('ارتفاع الفتحة أكبر من ارتفاع الغرفة')
      if (r.damages.length && r.condition !== conditions[2] && r.condition !== conditions[3])
        issue('حدد حالة الغرفة المتضررة')
      const physical = new Set<string>()
      for (const d of r.damages) {
        const key = d.reference
          ? ['ref', d.reference]
          : d.detection
            ? ['detection', d.detection.image, d.detection.index]
            : [d.element, d.type, [...d.images].sort(), measure(r, d).unit, measure(r, d).quantity]
        const fingerprint = JSON.stringify(key)
        if (physical.has(fingerprint))
          issue('ضرر متطابق • اربط الصور بضرر واحد أو ضع رمزاً مختلفاً لكل موقع مستقل')
        physical.add(fingerprint)
        if (ids.has(d.id)) issue('ضرر مكرر')
        ids.add(d.id)
        if (
          new Set(d.images).size !== d.images.length ||
          d.images.some((image) => !s.photos.some((p) => p.image === image && p.room === r.id))
        )
          issue('الصورة لا تنتمي إلى الغرفة')
        if (d.detection) {
          const key = JSON.stringify(d.detection)
          if (!d.images.includes(d.detection.image) || refs.has(key)) issue('اربط الكشف بضرر واحد فقط')
          refs.add(key)
        } else if (d.source === 'AI_CONFIRMED') issue('حدد صورة الكشف')
        if (
          d.method === modes[5] &&
          d.pieces &&
          ((d.element === 'الباب' && r.doors && d.pieces > r.doors.count) ||
            (d.element === 'النافذة' && r.windows && d.pieces > r.windows.count))
        )
          issue('عدد القطع المتضررة يتجاوز العدد المسجل')
        if (d.method === modes[1] && d.width && d.length && elements.indexOf(d.element) < 4 && r.height) {
          const wall = elements.indexOf(d.element) % 2 ? r.width : r.length
          if (
            wall &&
            (Math.min(d.length, d.width) > Math.min(wall, r.height) ||
              Math.max(d.length, d.width) > Math.max(wall, r.height))
          )
            issue('أبعاد الجزء المتضرر تتجاوز أبعاد الجدار')
        }
        if (d.confirmed && !measure(r, d).quantity) issue('أكمل القياس قبل تأكيده')
      }
    }
  })
export type Survey = z.infer<typeof surveySchema>
export function linkPhotos(s: Survey, convert: (key: string) => string): Survey {
  return {
    ...s,
    photos: s.photos.map((p) => ({ ...p, image: convert(p.image) })),
    rooms: s.rooms.map((r) => ({
      ...r,
      damages: r.damages.map((d) => ({
        ...d,
        images: d.images.map(convert),
        detection: d.detection && { ...d.detection, image: convert(d.detection.image) },
      })),
    })),
  }
}
export function roomVision(s: Survey, r: Room, images: DamageSuggestion['images']) {
  return aggregateDamage(images.filter((i) => s.photos.some((p) => p.room === r.id && p.image === i.imageId)))
}
const base = z.object({
  code: name.regex(/^[\p{L}\p{N}_-]+$/u, 'الرمز دون مسافات'),
  name,
  active: z.boolean(),
})
const rate = base.extend({
  kind: z.enum(['material', 'labor']),
  unit: z.enum(materials),
  category: text.optional(),
  quality: text.optional(),
  price: money.optional(),
  currency,
  region: text.default(''),
  effective: z.string().date(),
  origin: name,
})
const template = base.extend({
  kind: z.literal('rule'),
  unit: z.enum(units),
  type: name,
  element: z.enum(elements),
  levels: z.array(level).min(1),
  finish: z.enum(finishes).optional(),
  engineering: z.boolean(),
  lines: z
    .array(
      z.object({
        code: name,
        shared: z.boolean().optional(),
        rate: positive,
        waste: z.number().min(0).max(100),
      }),
    )
    .min(1)
    .max(50),
})
export const entrySchema = z
  .union([rate, template])
  .refine((e) => e.kind !== 'rule' || new Set(e.lines.map((l) => l.code)).size === e.lines.length, 'بند مكرر')
export type Entry = z.infer<typeof entrySchema>
export type Revision = { entry: Entry; version: number; actorId: string; createdAt: string }
export type Rule = z.infer<typeof template>
export type Rate = z.infer<typeof rate>
export const allocationSchema = z
  .object({
    currency,
    value: money.optional(),
    items: z.array(z.object({ code: name, quantity: positive })).max(100),
  })
  .refine((a) => new Set(a.items.map((i) => i.code)).size === a.items.length, 'مادة مكررة')
export type Allocation = z.infer<typeof allocationSchema>
export type Quote = {
  currency: Survey['currency']
  status: 'INCOMPLETE' | 'ENGINEERING' | 'ESTIMATED'
  total: string | null
  materials: string
  labor: string
  missing: string[]
  engineering: string[]
  rooms: {
    id: string
    total: string | null
    damages: {
      id: string
      total: string | null
      rule?: Rule
      version?: number
      quantity?: string
      unit?: string
    }[]
  }[]
  lines: {
    room: string
    damage: string
    rate: Rate
    version: number
    required: string
    waste: number
    quantity: string
    cost: string
  }[]
}
export type Estimate = {
  version: number
  actorId: string
  actorName?: string
  createdAt: string
  reason: string
  approvedBy?: string
  approverName?: string
  approvedAt?: string
  stale: boolean
  survey: Survey
  result: Quote
}
export type Coverage = {
  delivered: string | null
  remaining: string | null
  percent: string | null
  unvalued: number
  items: { code: string; name: string; unit: string; required: string; provided: string; remaining: string }[]
}

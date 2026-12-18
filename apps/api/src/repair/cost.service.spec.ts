import { randomUUID } from 'node:crypto'
import {
  geometry,
  measure,
  roomVision,
  linkPhotos,
  surveySchema,
  type Room,
  type Damage,
  type Survey,
  type Rate,
  type Revision,
  type Rule,
} from '@damage/shared'
import { CostService, coverage } from './cost.service'
import { checkSurvey, verifyDetections } from './survey'

function fixture() {
  const d: Damage = {
    id: randomUUID(),
    type: 'تقشر الدهان',
    element: 'الجدار الأول',
    images: ['a', 'b'],
    method: 'مساحة مباشرة',
    area: 8,
    level: 'LOW',
    confirmed: true,
    source: 'MANUAL',
    engineering: false,
  }
  const r: Room = {
    id: randomUUID(),
    name: 'غرفة',
    type: 'صالون',
    length: 5,
    width: 4,
    height: 3,
    doors: { count: 1, width: 1, height: 2 },
    windows: { count: 2, height: 1, width: 1.5 },
    condition: 'متضررة',
    damages: [d],
  }
  const s: Survey = { currency: 'USD', rooms: [r], photos: d.images.map((image) => ({ image, room: r.id })) }
  const material: Rate = {
    kind: 'material',
    code: 'putty',
    unit: 'كغ',
    active: true,
    name: 'معجون',
    effective: '2025-01-01',
    region: '',
    currency: 'USD',
    price: '0.60',
    origin: 'اختبار',
  }
  const labor: Rate = { ...material, kind: 'labor', code: 'worker', name: 'أجور', unit: 'م²', price: '2' }
  const rule: Rule = {
    kind: 'rule',
    name: 'طلاء',
    code: 'paint',
    active: true,
    engineering: false,
    unit: 'م²',
    levels: ['LOW'],
    type: d.type,
    element: d.element,
    lines: [
      { code: 'putty', rate: 0.5, waste: 10 },
      { code: 'paintL', rate: 0.25, waste: 10 },
      { code: 'worker', rate: 1, waste: 0 },
    ],
  }
  const paint: Rate = { ...material, code: 'paintL', unit: 'لتر', name: 'دهان', price: '3' }
  const history: Revision[] = [material, labor, paint, rule].map((entry) => ({
    entry,
    version: 1,
    actorId: 'u',
    createdAt: '2025-01-01',
  }))
  const calculate = () => new CostService().calculate(s, history, '2026-01-01')
  return { d, r, s, rule, paint, material, history, calculate }
}

it('calculates gross and net surfaces, perimeter and volume', () => {
  const { r, d } = fixture()
  expect(geometry(r)).toMatchObject({ area: 20, ceiling: 20, perimeter: 18, gross: 54, net: 49, volume: 60 })
  expect(measure(r, { ...d, method: 'طول × عرض', length: 2, width: 1.5 })).toMatchObject({
    quantity: 3,
    percent: 20,
    limit: 15,
  })
  r.doors!.wall = 0
  expect(geometry(r).wallAreas[0]).toBe(13)
  expect(geometry({ ...r, windows: undefined }).net).toBeUndefined()
  expect(geometry({ ...r, width: undefined, length: undefined, area: 14 }).gross).toBeUndefined()
})
it('uses only linked images and retains manual calculation without vision', () => {
  const { r, s, calculate } = fixture()
  const detections = [
    {
      classId: 0,
      confidence: 0.99,
      box: [0, 0, 1, 1] as [number, number, number, number],
      level: 'CRITICAL' as const,
      label: 'شق عميق',
    },
  ]
  expect(roomVision(s, r, [{ imageId: 'other', detections }]).suggestedLevel).toBeNull()
  expect(roomVision(s, r, [{ imageId: 'a', detections }]).suggestedLevel).toBe('CRITICAL')
  expect(linkPhotos(s, (x) => 'id-' + x).rooms[0].damages[0].images).toEqual(['id-a', 'id-b'])
  expect(calculate().total).toBe('25.24')
})
it('prices two materials and labor once for several photos', () => {
  const { calculate } = fixture()
  const q = calculate()
  expect(q.lines.map((x) => [x.quantity, x.cost])).toEqual([
    ['4.4', '2.64'],
    ['2.2', '6.60'],
    ['8', '16.00'],
  ])
  expect(q).toMatchObject({ materials: '9.24', labor: '16.00', total: '25.24', rooms: [{ total: '25.24' }] })
})
it('applies extras once and rounds half up', () => {
  const { s, calculate } = fixture()
  s.debris = '2'
  s.transport = '1.005'
  s.other = '3'
  expect(calculate().total).toBe('31.25')
})
it('rejects repeated IDs, invalid references, negative and unconfirmed measurements', () => {
  const { r, s, d } = fixture()
  expect(() => checkSurvey(s, ['a'])).toThrow()
  d.detection = { image: 'b', index: 0 }
  expect(() => verifyDetections(s, [])).toThrow()
  r.damages.push({ ...d })
  expect(surveySchema.safeParse(s).success).toBe(false)
  r.damages.pop()
  d.area = -1
  expect(surveySchema.safeParse(s).success).toBe(false)
  d.area = undefined
  expect(surveySchema.safeParse(s).success).toBe(false)
})
it('blocks unsupported, unpriced and incompatible inputs', () => {
  const { d, rule, material, calculate } = fixture()
  d.area = undefined
  d.confirmed = false
  expect(calculate().total).toBeNull()
  d.area = 8
  d.confirmed = true
  material.price = undefined
  expect(calculate().total).toBeNull()
  material.price = '1'
  material.currency = 'SYP'
  expect(calculate().total).toBeNull()
  material.currency = 'USD'
  material.region = 'دمشق'
  expect(calculate().total).toBeNull()
  material.region = ''
  rule.unit = 'م'
  expect(calculate().total).toBeNull()
})
it('keeps the previous snapshot and ignores future prices', () => {
  const { history, paint, calculate } = fixture()
  const old = calculate()
  history.push({ ...history[2], version: 2, entry: { ...paint, price: '5' } })
  history.push({ ...history[2], version: 3, entry: { ...paint, effective: '2028-01-01', price: '8' } })
  expect(calculate().total).toBe('29.64')
  expect(old.lines[1].rate.price).toBe('3')
  expect(old.total).toBe('25.24')
})
it('defers structural and oversized damage', () => {
  const { d, calculate } = fixture()
  d.area = 16
  expect(calculate().status).toBe('ENGINEERING')
  d.area = 1
  d.element = 'العمود'
  expect(calculate().total).toBeNull()
})
it('does not allow citizen extras or a forged reviewer identity', () => {
  const { s, d } = fixture()
  s.other = '25'
  expect(() => checkSurvey(s, d.images)).toThrow()
  delete s.other
  d.source = 'REVIEWER_ADJUSTED'
  checkSurvey(s, d.images)
  expect(d.source).toBe('MANUAL')
})
it('handles old reports and counts only delivered allocations', () => {
  const { calculate } = fixture()
  expect(new CostService().calculate({ rooms: [], photos: [], currency: 'SYP' }, []).total).toBeNull()
  const row = {
    status: 'DELIVERED',
    allocation: { currency: 'USD' as const, value: '12.62', items: [{ code: 'putty', quantity: 1 }] },
  }
  const q = calculate(),
    c = coverage(q, [row, { ...row, status: 'PLANNED' }, { ...row, status: 'CANCELLED' }])
  expect(c).toMatchObject({ remaining: '12.62', percent: '50.00' })
  expect(c.items[0].remaining).toBe('3.4')
  expect(coverage(q, [row, row, row]).remaining).toBe('0.00')
  expect(coverage({ ...q, total: '0' }, [row]).percent).toBeNull()
  expect(coverage({ ...q, currency: 'SYP' }, [row]).remaining).toBeNull()
})

it('uses a matching regional rate in preference to a general one', () => {
  const { s, history, paint, calculate } = fixture()
  history.push({ ...history[2], version: 2, entry: { ...paint, region: 'دمشق', price: '4' } })
  expect(calculate().total).toBe('25.24')
  s.region = 'دمشق'
  expect(calculate().total).toBe('27.44')
})
it('keeps verified detection evidence separate from a reviewer correction', () => {
  const { d, s, calculate } = fixture()
  d.detection = { image: 'a', index: 0 }
  verifyDetections(s, [
    {
      imageId: 'a',
      detections: [{ label: 'شق عميق', level: 'CRITICAL', confidence: 0.91, box: [0, 0, 1, 1], classId: 0 }],
    },
  ])
  expect(d.type).toBe('تقشر الدهان')
  expect(d.original?.source).toBe('AI_DETECTED')
  expect(calculate().status).toBe('ENGINEERING')
})
it('detects an identical physical entry even when copied with a new UUID', () => {
  const { d, s, r } = fixture()
  r.damages.push({ ...d, id: randomUUID() })
  expect(surveySchema.safeParse(s).success).toBe(false)
})

it('deduplicates explicitly shared work while keeping independent quantities', () => {
  const { d, r, s, rule, calculate } = fixture()
  d.workGroup = 'طابق 1'
  rule.lines[2].shared = true
  s.rooms.push({ ...r, id: randomUUID(), damages: [{ ...d, id: randomUUID(), images: [] }] })
  expect(calculate()).toMatchObject({ labor: '16.00', materials: '18.48', total: '34.48' })
  s.rooms[1].damages[0].area = 6
  expect(calculate().total).toBeNull()
})
it('applies a wall rule to any wall but never to a non-wall element', () => {
  const { d, calculate } = fixture()
  d.element = 'الجدار الثالث'
  expect(calculate().total).toBe('25.24')
  d.element = 'السقف'
  expect(calculate().total).toBeNull()
})
it('prefers a rule written for the exact wall over a general wall rule', () => {
  const { d, rule, history, calculate } = fixture()
  d.element = 'الجدار الثاني'
  const exact = { ...rule, code: 'paint-2', element: 'الجدار الثاني' as const, lines: rule.lines.slice(2) }
  history.push({ entry: exact, version: 1, actorId: 'u', createdAt: '2025-01-01' })
  expect(calculate().total).toBe('16.00')
})

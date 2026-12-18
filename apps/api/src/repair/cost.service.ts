import { Injectable } from '@nestjs/common'
import { Decimal } from '@prisma/client/runtime/library'
import {
  byElement,
  conditions,
  measure,
  surveySchema,
  type Allocation,
  type Coverage,
  type Quote,
  type Revision,
  type Survey,
} from '@damage/shared'

const D = Decimal.clone({ precision: 48, rounding: Decimal.ROUND_HALF_UP })
const cash = (v: Decimal) => v.toFixed(2)
const sum = (values: string[]) => values.reduce((s, n) => s.plus(n), new D(0))
export function current(
  history: Revision[],
  today = new Date().toISOString().slice(0, 10),
  scope?: Pick<Survey, 'region' | 'currency'>,
) {
  const list = new Map<string, Revision>()
  for (const rev of [...history].sort((a, b) => a.version - b.version)) {
    const e = rev.entry,
      prior = list.get(e.code)?.entry
    if (scope && e.kind !== 'rule' && e.active) {
      if (e.currency !== scope.currency || (e.region && e.region !== scope.region)) continue
      if (prior && prior.kind !== 'rule' && prior.active) {
        if (prior.region && !e.region) continue
        if (!prior.region && e.region && e.effective <= today) {
          list.set(e.code, rev)
          continue
        }
      }
    }
    if (
      e.kind === 'rule' ||
      !e.active ||
      (e.effective <= today &&
        (!prior || prior.kind === 'rule' || !prior.active || prior.effective <= e.effective))
    )
      list.set(e.code, rev)
  }
  return [...list.values()].filter((r) => r.entry.active)
}

@Injectable()
export class CostService {
  calculate(input: Survey, history: Revision[], today?: string): Quote {
    const s = surveySchema.parse(input),
      catalog = current(history, today, s)
    const lines: Quote['lines'] = [],
      missing: string[] = [],
      engineering: string[] = []
    if (!s.rooms.some((r) => r.damages.length)) missing.push('لا توجد أضرار مقاسة')
    if (s.referral) engineering.push(s.referral)
    const sharedWork = new Map<string, Decimal>()
    const rooms = s.rooms.map((r) => {
      const before = missing.length,
        held = engineering.length
      if (
        r.condition === conditions[3] ||
        r.condition === conditions[0] ||
        (r.condition === conditions[2] && !r.damages.length)
      )
        missing.push(r.name + ' • يلزم استكمال التقييم')
      const surfaces = new Map<string, Decimal>()
      const damages = r.damages.map((d) => {
        const label = r.name + ' • ' + d.type
        const m = measure(r, d)
        const quantity =
          d.method === 'طول × عرض' && d.length && d.width
            ? new D(d.length).mul(d.width)
            : m.quantity
              ? new D(m.quantity)
              : undefined
        const item: Quote['rooms'][number]['damages'][number] = {
          id: d.id,
          total: null,
          quantity: quantity?.toString(),
          unit: m.unit,
        }
        if (
          d.engineering ||
          d.original?.level === 'CRITICAL' ||
          d.original?.label === 'تقشر الخرسانة' ||
          ['العمود', 'الجسر'].includes(d.element) ||
          d.level === 'CRITICAL' ||
          /إنشائ|انشائ|شق عميق|هبوط|انهيار|أساس|تقشر الخرسانة/.test(d.type)
        ) {
          engineering.push(label + ' • مراجعة إنشائية')
          return item
        }
        if (!quantity || !d.confirmed || !d.level) {
          missing.push(label + ' • أكمل القياس وأكّد الشدة والقياس')
          return item
        }
        if (m.unit === 'م²' && m.limit !== undefined) {
          const area = (surfaces.get(d.element) ?? new D(0)).plus(quantity)
          surfaces.set(d.element, area)
          if (area.gt(new D(m.limit).toDecimalPlaces(10))) {
            engineering.push(label + ' • المساحات تتجاوز سطح العنصر')
            return item
          }
        }
        const options = byElement(
          catalog.filter(
            ({ entry: e }) =>
              e.kind === 'rule' &&
              (!d.rule || d.rule === e.code) &&
              e.type === d.type &&
              e.unit === m.unit &&
              e.levels.includes(d.level!) &&
              (!e.finish || e.finish === s.finish),
          ),
          d.element,
        )
        const chosen = options[0]
        if (options.length !== 1 || chosen.entry.kind !== 'rule') {
          missing.push(label + (options.length ? ' • اختر عملية إصلاح واحدة' : ' • لا توجد قاعدة متوافقة'))
          return item
        }
        const rule = chosen.entry
        item.rule = rule
        item.version = chosen.version
        if (rule.engineering) {
          engineering.push(label + ' • تتطلب العملية مهندساً')
          return item
        }
        const start = missing.length
        let cost = new D(0)
        for (const line of rule.lines) {
          const rev = catalog.find((c) => c.entry.code === line.code),
            rate = rev?.entry
          if (
            !rev ||
            !rate ||
            rate.kind === 'rule' ||
            rate.price === undefined ||
            rate.currency !== s.currency ||
            (rate.region && rate.region !== s.region) ||
            (rate.kind === 'labor' && rate.unit !== rule.unit)
          ) {
            missing.push(label + ' • سعر أو وحدة أو عملة أو منطقة غير متوافقة • ' + line.code)
            continue
          }
          const required = rate.kind === 'labor' ? quantity : quantity.mul(line.rate)
          const final = rate.kind === 'labor' ? required : required.mul(new D(line.waste).div(100).plus(1))
          // Explicitly shared operations are allocated to their first room only.
          if (line.shared && d.workGroup) {
            const key = JSON.stringify([d.workGroup, line.code])
            const prior = sharedWork.get(key)
            if (prior) {
              if (!prior.eq(final)) missing.push(label + ' • الكميات المشتركة غير متطابقة • ' + line.code)
              continue
            }
            sharedWork.set(key, final)
          }
          const amount = cash(final.mul(rate.price))
          lines.push({
            room: r.id,
            damage: d.id,
            rate,
            version: rev.version,
            required: required.toString(),
            waste: rate.kind === 'labor' ? 0 : line.waste,
            quantity: final.toString(),
            cost: amount,
          })
          cost = cost.plus(amount)
        }
        if (missing.length === start) item.total = cash(cost)
        return item
      })
      return {
        id: r.id,
        damages,
        total:
          before === missing.length && held === engineering.length && damages.length
            ? cash(sum(damages.map((d) => d.total!)))
            : null,
      }
    })
    const subtotal = (kind: string) => cash(sum(lines.filter((l) => l.rate.kind === kind).map((l) => l.cost)))
    const materials = subtotal('material'),
      labor = subtotal('labor')
    const total =
      missing.length || engineering.length
        ? null
        : cash(sum([materials, labor, ...[s.transport, s.debris, s.other].filter((v): v is string => !!v)]))
    return {
      rooms,
      lines,
      missing,
      engineering,
      total,
      materials,
      labor,
      currency: s.currency,
      status: engineering.length ? 'ENGINEERING' : missing.length ? 'INCOMPLETE' : 'ESTIMATED',
    }
  }
}

export function coverage(q: Quote, rows: { status: string; allocation: Allocation | null }[]): Coverage {
  const delivered = rows.filter((r) => r.status === 'DELIVERED')
  const valid = delivered.flatMap(({ allocation: a }) =>
    a?.currency === q.currency && a.value != null ? [a.value] : [],
  )
  const unvalued = delivered.length - valid.length
  const value = sum(valid),
    total = q.total ? new D(q.total) : null
  const items = [...new Set(q.lines.filter((l) => l.rate.kind === 'material').map((l) => l.rate.code))].map(
    (code) => {
      const lines = q.lines.filter((l) => l.rate.code === code),
        { name, unit } = lines[0].rate
      const required = sum(lines.map((l) => l.quantity)),
        provided = sum(
          delivered.flatMap(
            (r) => r.allocation?.items.filter((i) => i.code === code).map((i) => String(i.quantity)) ?? [],
          ),
        )
      return {
        code,
        name,
        unit,
        required: required.toString(),
        provided: provided.toString(),
        remaining: D.max(0, required.minus(provided)).toString(),
      }
    },
  )
  return {
    items,
    unvalued,
    delivered: unvalued ? null : cash(value),
    remaining: !unvalued && total ? cash(D.max(0, total.minus(value))) : null,
    percent: !unvalued && total?.gt(0) ? cash(value.div(total).mul(100)) : null,
  }
}

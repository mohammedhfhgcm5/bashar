import { Link } from 'react-router-dom'
import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  elements,
  finishes,
  units,
  materials,
  DamageLevel,
  damageLevelLabel,
  entrySchema,
  type Entry,
  type Revision,
} from '@damage/shared'
import { Button, ErrorNote, Field, PageTitle, fieldClass } from '../components/ui'
import { api } from '../api'
import { grid, input, panel } from './Fields'
const labels = { material: 'إدارة مواد البناء والأسعار', labor: 'أجور أعمال الإصلاح', rule: 'قواعد الإصلاح' }
function blank(kind: Entry['kind']): Entry {
  const base = { name: '', code: '', active: true, unit: units[0] }
  return kind === 'rule'
    ? { ...base, kind, levels: [], element: elements[0], type: '', engineering: false, lines: [] }
    : {
        ...base,
        kind,
        currency: 'SYP',
        region: '',
        effective: new Date().toISOString().slice(0, 10),
        origin: '',
      }
}
export function Catalog() {
  const [e, set] = useState<Entry>(blank('material')),
    [base, version] = useState(0),
    [search, filter] = useState(''),
    [active, show] = useState(false)
  const path = '/api/repairs/catalog'
  const q = useQuery({ queryKey: ['admin-catalog'], queryFn: () => api<Revision[]>(path) })
  const queue = useQuery({
    queryKey: ['engineering-queue'],
    queryFn: () => api<{ id: string; code: string; issues: string[] }[]>('/api/repairs/engineering/queue'),
  })
  const history = q.data ?? [],
    latest = history.filter((r, i) => history.findIndex((x) => x.entry.code === r.entry.code) === i)
  const mutation = useMutation({
    mutationFn: async () => {
      const result = entrySchema.safeParse(e)
      if (!result.success) throw Error('تحقق من الاسم والرمز والمصدر والوحدة والمعاملات والمستويات')
      await api(path, { method: 'POST', body: JSON.stringify({ entry: result.data, base }) })
      await q.refetch()
    },
    onSuccess: () => reset(e.kind),
  })
  const reset = (k: Entry['kind']) => {
    set(blank(k))
    version(0)
  }
  const f = input(e, set)
  return (
    <main className="space-y-5">
      <PageTitle
        title={labels[e.kind]}
        subtitle="كل تحديث يُحفظ بإصدار مستقل. استخدم أسعاراً موثقة ومعاملات معتمدة."
      />
      <details className={panel}>
        <summary>الإحالات للمراجعة الهندسية ({queue.data?.length ?? '…'})</summary>
        {queue.isError
          ? 'تعذر تحميل الإحالات'
          : queue.data?.length === 0
            ? 'لا توجد إحالات'
            : queue.data?.map((item) => (
                <Link className="block border-t py-2" key={item.id} to={'/reports/' + item.id}>
                  {item.code} · {item.issues.join('، ')}
                </Link>
              ))}
      </details>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(labels) as Entry['kind'][]).map((k) => (
          <Button
            variant={k === e.kind ? 'primary' : 'ghost'}
            key={k}
            onClick={() => {
              reset(k)
              mutation.reset()
            }}
          >
            {labels[k]}
          </Button>
        ))}
      </div>
      <section className={panel}>
        <h2 className="font-semibold">{base ? 'تحديث الإصدار ' + base : 'إضافة بند'}</h2>
        <div className={grid}>
          {f('name', 'الاسم')}
          {f('code', 'الرمز', 'text', !!base)}
          {f('unit', 'وحدة القياس', e.kind === 'material' ? materials : units, !!base)}
          {f('active', 'مفعّل', 'check')}
        </div>
        {e.kind === 'rule'
          ? (() => {
              const edit = input(e, set)
              return (
                <>
                  <div className={grid}>
                    {edit('type', 'نوع الضرر')}
                    {edit('element', 'العنصر', elements)}
                    {edit('finish', 'الإكساء عند الحاجة', finishes)}
                    {edit('engineering', 'يتطلب مهندساً', 'check')}
                  </div>
                  <p>مستويات الضرر المشمولة</p>
                  <div className="flex flex-wrap gap-3">
                    {Object.values(DamageLevel).map((l) => (
                      <label key={l}>
                        <input
                          type="checkbox"
                          checked={e.levels.includes(l)}
                          onChange={(ev) =>
                            set({
                              ...e,
                              levels: ev.target.checked ? [...e.levels, l] : e.levels.filter((x) => x !== l),
                            })
                          }
                        />{' '}
                        {damageLevelLabel[l]}
                      </label>
                    ))}
                  </div>
                  {e.lines.map((l, i) => {
                    const change = (v: typeof l) =>
                      set({ ...e, lines: e.lines.map((x, j) => (i === j ? v : x)) })
                    const line = input(l, change),
                      item = latest.find((x) => x.entry.code === l.code)?.entry
                    return (
                      <div key={i} className={grid}>
                        <Field label="المادة أو العمل">
                          <select
                            className={fieldClass}
                            value={l.code}
                            onChange={(ev) => change({ code: ev.target.value, rate: 1, waste: 0 })}
                          >
                            <option value="">اختر بنداً</option>
                            {latest
                              .filter(
                                ({ entry: t }) =>
                                  t.kind === 'material' || (t.kind === 'labor' && t.unit === e.unit),
                              )
                              .map(({ entry: t }) => (
                                <option key={t.code} value={t.code}>
                                  {t.name} · {t.code} ({t.unit})
                                </option>
                              ))}
                          </select>
                        </Field>
                        {item?.kind === 'material' && (
                          <>
                            {line('rate', 'استهلاك ' + item.unit + ' لكل ' + e.unit, 'number')}
                            {line('waste', 'الهدر ٪', 'number')}
                          </>
                        )}
                        {line('shared', 'يُحتسب مرة واحدة لكل مجموعة أعمال مشتركة', 'check')}
                        <Button
                          variant="ghost"
                          onClick={() => set({ ...e, lines: e.lines.filter((x) => x !== l) })}
                        >
                          إزالة البند
                        </Button>
                      </div>
                    )
                  })}
                  <Button
                    variant="ghost"
                    onClick={() => set({ ...e, lines: [...e.lines, { code: '', rate: 1, waste: 0 }] })}
                  >
                    ربط مادة أو أجرة
                  </Button>
                </>
              )
            })()
          : (() => {
              const edit = input(e, set)
              return (
                <div className={grid}>
                  {edit('category', 'التصنيف')}
                  {edit('quality', 'الجودة')}
                  {edit('price', 'سعر الوحدة أو الأجرة', 'money')}
                  {edit('currency', 'العملة', ['SYP', 'USD'])}
                  {edit('region', 'المنطقة • اتركها فارغة للتعميم')}
                  {edit('effective', 'سريان السعر', 'date')}
                  {edit('origin', 'مصدر السعر')}
                </div>
              )
            })()}
        <div className="flex gap-2">
          <Button disabled={mutation.isPending} onClick={() => mutation.mutate()}>
            حفظ إصدار
          </Button>
          <Button variant="ghost" onClick={() => reset(e.kind)}>
            إلغاء
          </Button>
        </div>
        {mutation.isError && <ErrorNote message={mutation.error.message} />}
        {mutation.isSuccess && <p role="status">حُفظ الإصدار</p>}
      </section>
      <input
        className={fieldClass}
        placeholder="بحث بالرمز أو الاسم أو المنطقة"
        value={search}
        onChange={(ev) => filter(ev.target.value)}
      />
      <label className="block">
        <input type="checkbox" checked={active} onChange={() => show(!active)} /> المفعّلة فقط
      </label>
      {q.isPending
        ? 'جارٍ التحميل…'
        : q.isError
          ? 'تعذر تحميل السجل'
          : !latest.some((x) => x.entry.kind === e.kind) && 'لا توجد بنود بعد'}
      {latest
        .filter(
          ({ entry: t }) =>
            t.kind === e.kind &&
            (!active || t.active) &&
            [t.name, t.code, t.kind !== 'rule' && t.region].join(' ').includes(search),
        )
        .map(({ entry: t, version: v }) => (
          <section className={panel} key={t.code}>
            <div className="flex flex-wrap items-center justify-between">
              <strong>
                {t.name} · {t.code} · {t.unit} · {t.active ? 'مفعّل' : 'معطّل'}
              </strong>
              <Button
                variant="ghost"
                onClick={() => {
                  set(t)
                  version(v)
                  mutation.reset()
                  window.scrollTo(0, 0)
                }}
              >
                تعديل أو تعطيل
              </Button>
            </div>
            <details>
              <summary>سجل الإصدارات والأسعار</summary>
              {history
                .filter((x) => x.entry.code === t.code)
                .map(({ entry: a, createdAt, actorId, version: n }) => (
                  <p className="break-words border-t py-2 text-sm" key={n}>
                    #{n} · {a.name} ·{' '}
                    {a.kind === 'rule'
                      ? a.lines.map((l) => l.code + ' × ' + l.rate + ' + ' + l.waste + '٪').join('، ')
                      : [a.price ?? 'غير مسعّر', a.currency, a.region, a.effective, a.origin].join(' · ')}{' '}
                    · {new Date(createdAt).toLocaleString('ar')} · {actorId}
                  </p>
                ))}
            </details>
          </section>
        ))}
    </main>
  )
}

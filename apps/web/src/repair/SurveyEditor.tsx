import { ReportImage } from '../components/ReportImage'
import { useQuery } from '@tanstack/react-query'
import {
  conditions,
  elements,
  roomTypes,
  geometry,
  measure,
  roomVision,
  finishes,
  DamageLevel,
  damageLevelLabel,
  modes,
  byElement,
  DefectClass,
  type Room,
  type Damage,
  type Survey,
  type DamageSuggestion,
  type Revision,
  type Quote,
} from '@damage/shared'
import { Button, Field, fieldClass, DamageBadge } from '../components/ui'
import { api } from '../api'
import { fmt, grid, input, panel } from './Fields'
export const emptySurvey: Survey = { currency: 'SYP', rooms: [], photos: [] }
export type Photo = { key: string; name: string; url?: string; file?: File }
type Props = {
  s: Survey
  set: (s: Survey) => void
  step: number
  photos: Photo[]
  images: DamageSuggestion['images']
  quote?: Quote
}
export function PropertyFields({
  s,
  set,
  disabled = false,
}: {
  s: Survey
  set: (s: Survey) => void
  disabled?: boolean
}) {
  const f = input(s, set, disabled)
  return (
    <details className={panel}>
      <summary>
        <span>
          <span className="block text-sm font-bold text-ink">تفاصيل العقار والمساحة</span>
          <span className="block text-xs font-normal text-muted">اختيارية · تساعد في تقدير التكلفة بدقة أكبر</span>
        </span>
      </summary>
      <div className={grid}>
        {f('capacity', 'صفة مقدم البلاغ')}
        {f('region', 'المحافظة أو منطقة التسعير')}
        {f('city', 'المدينة')}
        {f('district', 'الحي')}
        {f('area', 'مساحة العقار م²', 'number')}
        {f('floors', 'عدد الطوابق', 'number')}
        {f('floor', 'طابق العقار', 'number')}
        {f('year', 'سنة البناء التقريبية', 'number')}
        {f('construction', 'نوع البناء', [
          'بيتون مسلح',
          'بناء حجري',
          'بلوك إسمنتي',
          'بناء معدني',
          'مختلط',
          'غير معروف',
        ])}
        {f('finish', 'الإكساء السابق', finishes)}
        {f('occupancy', 'حالة الإشغال')}
        {f('cause', 'سبب الضرر')}
        {f('date', 'تاريخ الضرر', 'date')}
      </div>
    </details>
  )
}
export function SurveyEditor({ s, set, step, photos, images, quote }: Props) {
  const rules = useQuery({
    queryKey: ['repair-options'],
    queryFn: () => api<Revision[]>('/api/repairs/catalog'),
    enabled: step === 4,
  })
  function roomChange(r: Room) {
    set({ ...s, rooms: s.rooms.map((x) => (x.id === r.id ? r : x)) })
  }
  if (step === 3)
    return (
      <div className="space-y-3">
        {photos.map(({ key, name }, i) => {
          const p = s.photos.find((x) => x.image === key) ?? { image: key }
          const detections = images.find((x) => x.imageId === key)?.detections ?? []
          return (
            <div key={key} className="surface grid gap-5 p-5 sm:grid-cols-[14rem_1fr]">
              <div className="space-y-2">
                <div className="overflow-hidden rounded-xl">
                  <ReportImage url={photos[i].url} file={photos[i].file} name={name} detections={detections} />
                </div>
                <p className="truncate text-xs font-medium text-muted">
                  <span className="font-bold text-ink">{i + 1}</span> · {name}
                </p>
              </div>
              <div className="space-y-4">
              <div className={grid}>
                <Field label="مكان الصورة">
                  <select
                    className={fieldClass}
                    value={p.room ?? ''}
                    onChange={(e) => {
                      const room = e.target.value
                      if (s.rooms.some((r) => r.damages.some((d) => d.images.includes(key))))
                        return alert('افصل الصورة عن الضرر أولاً')
                      set({
                        ...s,
                        photos: [
                          ...s.photos.filter((x) => x.image !== key),
                          ...(room ? [{ ...p, room }] : []),
                        ],
                      })
                    }}
                  >
                    <option value="">صورة عامة للعقار</option>
                    {s.rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </Field>
                {p.room &&
                  input(p, (v) => set({ ...s, photos: s.photos.map((x) => (x.image === key ? v : x)) }))(
                    'element',
                    'العنصر',
                    elements,
                  )}
              </div>
              {detections.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {detections.map((d, j) => (
                    <li key={j} className="inline-flex items-center gap-2 rounded-full border border-line bg-subtle px-3 py-1 text-xs font-semibold text-slate-700">
                      {d.label} · {damageLevelLabel[d.level]}
                      <span className="text-pine">{fmt(100 * d.confidence)}٪</span>
                    </li>
                  ))}
                </ul>
              )}
              </div>
            </div>
          )
        })}
      </div>
    )
  const types = [
    ...new Set([
      ...DefectClass.map((x) => x.label),
      ...(rules.data ?? []).flatMap((x) => (x.entry.kind === 'rule' ? [x.entry.type] : [])),
    ]),
  ]
  return (
    <div className="space-y-4">
      <datalist id="damage-types">
        {types.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      {!s.rooms.length && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-10 text-center">
          <p className="font-semibold text-ink">لم تُضف غرفاً بعد</p>
          <p className="mt-1 text-sm text-muted">يمكنك المتابعة إن تعذّر تقييمها.</p>
        </div>
      )}
      {s.rooms.map((r, i) => {
        const f = input(r, roomChange),
          g = geometry(r),
          vision = roomVision(s, r, images),
          linked = photos.filter((p) => s.photos.some((x) => x.image === p.key && x.room === r.id))
        const change = (d: Damage) =>
          roomChange({ ...r, damages: r.damages.map((x) => (x.id === d.id ? d : x)) })
        function add(image?: string, index = 0) {
          const det = images.find((x) => x.imageId === image)?.detections[index]
          const d: Damage = {
            id: crypto.randomUUID(),
            source: det ? 'AI_CONFIRMED' : 'MANUAL',
            type: det?.label ?? '',
            level: det?.level,
            element: s.photos.find((x) => x.image === image)?.element ?? elements[13],
            method: modes[0],
            images: image ? [image] : [],
            original: det
              ? {
                  source: 'AI_DETECTED',
                  label: det.label,
                  confidence: det.confidence,
                  box: det.box,
                  level: det.level,
                }
              : undefined,
            detection: image ? { image, index } : undefined,
            engineering: false,
            confirmed: false,
          }
          roomChange({
            ...r,
            condition: r.condition === conditions[3] ? conditions[3] : conditions[2],
            damages: [...r.damages, d],
          })
        }
        return (
          <article className={panel} key={r.id}>
            <header className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-pine-50 text-sm font-bold text-pine">
                  {i + 1}
                </span>
                <div>
                  <h3 className="font-bold text-ink">{r.name}</h3>
                  <p className="text-xs text-muted">{r.type}</p>
                </div>
              </div>
              {vision.suggestedLevel && <DamageBadge level={vision.suggestedLevel} />}
            </header>
            <ul className="flex flex-wrap gap-2 text-xs font-medium text-slate-600">
              {[
                `${fmt(g.area)} م²`,
                r.condition,
                `الصور ${linked.length}`,
                `الأضرار ${r.damages.length}`,
                `${quote?.rooms.find((x) => x.id === r.id)?.total ?? 'لم تكتمل التكلفة'} ${s.currency}`,
              ].map((chip, k) => (
                <li key={k} className="rounded-lg bg-subtle px-2.5 py-1 ring-1 ring-inset ring-line">
                  {chip}
                </li>
              ))}
            </ul>
            {step === 1 && (
              <>
                <details open className="border-t border-line pt-4">
                  <summary className="text-sm font-semibold text-slate-700">تفاصيل الغرفة وتعديلها</summary>
                  <div className={grid + ' mt-3'}>
                    {f('name', 'اسم الغرفة')}
                    {f('type', 'النوع', roomTypes)}
                    {r.area == null && (
                      <>
                        {f('length', 'الطول م', 'number')}
                        {f('width', 'العرض م', 'number')}
                      </>
                    )}
                    {!r.length && !r.width && f('area', 'أو المساحة مباشرة م²', 'number')}
                    {f('height', 'الارتفاع م', 'number')}
                    {f('floor', 'نوع الأرضية')}
                    {f('walls', 'تشطيب الجدران')}
                    {f('ceiling', 'نوع السقف')}
                    {f('notes', 'ملاحظات')}
                    {(['doors', 'windows'] as const).map((k) => {
                      const o = r[k],
                        label = k === 'doors' ? 'الأبواب' : 'النوافذ'
                      const edit = input(o ?? { count: 0 }, (v) =>
                        roomChange({ ...r, [k]: v.count == null ? undefined : v }),
                      )
                      return (
                        <div key={k} className="surface-muted grid gap-4 p-4 sm:col-span-2 sm:grid-cols-2">
                          <Field label={'عدد ' + label}>
                            <input
                              className={fieldClass}
                              type="number"
                              min="0"
                              value={o?.count ?? ''}
                              onChange={(e) =>
                                roomChange({
                                  ...r,
                                  [k]: e.target.value ? { ...o, count: Number(e.target.value) } : undefined,
                                })
                              }
                            />
                          </Field>
                          {!!o?.count && (
                            <>
                              {edit('width', 'عرض الفتحة م', 'number')}
                              {edit('height', 'ارتفاع الفتحة م', 'number')}
                              <Field label="الجدار إن كانت على جدار واحد">
                                <select
                                  className={fieldClass}
                                  value={o.wall ?? ''}
                                  onChange={(e) =>
                                    roomChange({
                                      ...r,
                                      [k]: {
                                        ...o,
                                        wall: e.target.value === '' ? undefined : Number(e.target.value),
                                      },
                                    })
                                  }
                                >
                                  <option value="">غير محدد</option>
                                  {elements.slice(0, 4).map((w, j) => (
                                    <option key={w} value={j}>
                                      {w}
                                    </option>
                                  ))}
                                </select>
                              </Field>
                            </>
                          )}
                        </div>
                      )
                    })}
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {(
                      [
                        ['السقف', `${fmt(g.ceiling)} م²`],
                        ['المحيط', `${fmt(g.perimeter)} م`],
                        ['الجدران', `${fmt(g.gross)} م²`],
                        ['الصافي', `${fmt(g.net)} م²`],
                        ['الحجم', `${fmt(g.volume)} م³`],
                      ] as const
                    ).map(([k, v]) => (
                      <div key={k} className="surface-muted px-3 py-2">
                        <dt className="text-[0.7rem] text-muted">{k}</dt>
                        <dd className="text-sm font-bold text-ink">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
                <Button
                  variant="danger"
                  className="self-start"
                  onClick={() => {
                    if (confirm('حذف الغرفة وأضرارها؟ ستبقى الصور عامة.'))
                      set({
                        ...s,
                        rooms: s.rooms.filter((x) => x !== r),
                        photos: s.photos.filter((x) => x.room !== r.id),
                      })
                  }}
                >
                  حذف الغرفة
                </Button>
              </>
            )}
            {step === 2 && (
              <div className={grid}>
                {f('condition', 'حالة الغرفة', conditions)}
                <Field label="إمكانية الوصول">
                  <select
                    className={fieldClass}
                    value={r.accessible == null ? '' : String(r.accessible)}
                    onChange={(e) =>
                      roomChange({
                        ...r,
                        accessible: e.target.value === '' ? undefined : e.target.value === 'true',
                      })
                    }
                  >
                    <option value="">غير معروف</option>
                    <option value="true">متاحة</option>
                    <option value="false">غير متاحة</option>
                  </select>
                </Field>
              </div>
            )}
            {step === 4 && (
              <>
                <div className="flex flex-wrap gap-2">
                {linked.map((p) =>
                  images
                    .find((img) => img.imageId === p.key)
                    ?.detections.map((det, j) => (
                      <Button
                        key={p.key + j}
                        variant="soft"
                        disabled={r.damages.some(
                          (d) => d.detection?.image === p.key && d.detection.index === j,
                        )}
                        onClick={() => add(p.key, j)}
                      >
                        تأكيد {det.label} · {p.name} · {Math.round(100 * det.confidence)}٪
                      </Button>
                    )),
                )}
                </div>
                {r.damages.map((d, j) => {
                  const m = measure(r, d),
                    edit = input(d, (v) => {
                      const changed = ['length', 'width', 'depth', 'pieces', 'volume', 'area'].some(
                        (k) => v[k as keyof Damage] !== d[k as keyof Damage],
                      )
                      change({
                        ...v,
                        confirmed: changed ? false : v.confirmed,
                        rule:
                          d.type !== v.type || d.level !== v.level || d.element !== v.element
                            ? undefined
                            : v.rule,
                      })
                    })
                  const options =
                    rules.data &&
                    byElement(
                      rules.data.filter(
                        (x, i, a) =>
                          a.findIndex((y) => y.entry.code === x.entry.code) === i &&
                          x.entry.active &&
                          x.entry.kind === 'rule' &&
                          x.entry.type === d.type &&
                          x.entry.unit === m.unit &&
                          (!d.level || x.entry.levels.includes(d.level)) &&
                          (!x.entry.finish || x.entry.finish === s.finish),
                      ),
                      d.element,
                    )
                  return (
                    <div className="surface-muted space-y-4 p-4" key={d.id}>
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-sm">الضرر {j + 1}</strong>
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-pine ring-1 ring-inset ring-line">
                          {fmt(m.quantity)} {m.unit}
                        </span>
                      </div>
                      <div className={grid}>
                        {edit('element', 'العنصر', elements)}
                        <Field label="نوع الضرر">
                          <input
                            className={fieldClass}
                            list="damage-types"
                            placeholder="اختر من القائمة أو اكتب"
                            value={d.type}
                            onChange={(e) =>
                              change({
                                ...d,
                                type: e.target.value,
                                rule: e.target.value === d.type ? d.rule : undefined,
                              })
                            }
                          />
                        </Field>
                        {edit('reference', 'رمز الموقع لتمييز ضررين متشابهين')}
                        {options?.some(
                          (x) => x.entry.kind === 'rule' && x.entry.lines.some((line) => line.shared),
                        ) && edit('workGroup', 'رمز مجموعة الأعمال المشتركة إن وجدت')}
                        {edit('level', 'الشدة المؤكدة', Object.values(DamageLevel))}
                        <Field label="طريقة القياس">
                          <select
                            className={fieldClass}
                            value={d.method}
                            onChange={(e) =>
                              change({
                                ...d,
                                method: e.target.value as Damage['method'],
                                confirmed: false,
                                length: undefined,
                                width: undefined,
                                area: undefined,
                                pieces: undefined,
                                volume: undefined,
                                rule: undefined,
                              })
                            }
                          >
                            {modes.map((o) => (
                              <option key={o}>{o}</option>
                            ))}
                          </select>
                        </Field>
                        {[modes[1], modes[3]].some((a) => a === d.method) &&
                          edit('length', 'طول الضرر م', 'number')}
                        {d.method === modes[1] && edit('width', 'عرض الضرر م', 'number')}
                        {d.method === modes[2] && edit('area', 'المساحة م²', 'number')}
                        {d.method === modes[4] && edit('volume', 'الحجم م³', 'number')}
                        {d.method === modes[5] && edit('pieces', 'العدد', 'number')}
                        {edit('depth', 'العمق أو السماكة م', 'number')}
                        {edit('notes', 'ملاحظات')}
                        {m.grossBasis && m.percent != null && <p>نسبة تقريبية قبل خصم الفتحات غير المحددة</p>}
                        {edit('engineering', 'يحتاج إلى مراجعة هندسية', 'check')}
                        {edit('confirmed', 'أؤكد القياس', 'check')}
                      </div>
                      <p className="text-sm text-slate-600">
                        {fmt(m.quantity)} {m.unit}{' '}
                        {m.percent != null && ' · ' + fmt(m.percent) + '٪ من مساحة العنصر المعروفة'}{' '}
                        {(m.percent ?? 0) > 100 && ' • يلزم تدقيق هندسي'}
                      </p>
                      <Field label="عملية الإصلاح">
                        <select
                          className={fieldClass}
                          value={d.rule ?? ''}
                          onChange={(e) => change({ ...d, rule: e.target.value || undefined })}
                        >
                          <option value="">تلقائي عند وجود قاعدة واحدة</option>
                          {options?.map((x) => (
                            <option key={x.entry.code} value={x.entry.code}>
                              {x.entry.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      {!!linked.length && <p className="text-xs font-semibold text-muted">اربط صور الضرر نفسه هنا لمنع تكرار التكلفة</p>}
                      {linked.map((p) => (
                        <label key={p.key} className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={d.images.includes(p.key)}
                            onChange={(e) =>
                              change({
                                ...d,
                                images: e.target.checked
                                  ? [...d.images, p.key]
                                  : d.images.filter((x) => x !== p.key),
                                ...(!e.target.checked && d.detection?.image === p.key
                                  ? { detection: undefined, original: undefined, source: 'MANUAL' }
                                  : {}),
                              })
                            }
                          />{' '}
                          {p.name}
                        </label>
                      ))}
                      <Button
                        variant="ghost"
                        onClick={() => roomChange({ ...r, damages: r.damages.filter((x) => x !== d) })}
                      >
                        حذف الضرر
                      </Button>
                    </div>
                  )
                })}
                <Button variant="soft" className="self-start" onClick={() => add()}>+ إضافة ضرر يدوي</Button>
              </>
            )}
          </article>
        )
      })}
      {step === 1 && (
        <button
          type="button"
          className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-white/60 px-4 py-5 text-sm font-bold text-pine hover:border-pine/50 hover:bg-pine-50"
          onClick={() =>
            set({
              ...s,
              rooms: [
                ...s.rooms,
                {
                  id: crypto.randomUUID(),
                  name: 'غرفة ' + (s.rooms.length + 1),
                  type: roomTypes[0],
                  condition: conditions[0],
                  damages: [],
                },
              ],
            })
          }
        >
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-pine text-white">+</span>
          إضافة غرفة أو مرفق
        </button>
      )}
    </div>
  )
}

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
      <summary className="cursor-pointer font-semibold">تفاصيل العقار والمساحة • اختيارية</summary>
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
            <div key={key} className={panel}>
              <strong>
                {i + 1} · {name}
              </strong>
              <div className="max-w-xs">
                <ReportImage url={photos[i].url} file={photos[i].file} name={name} detections={detections} />
              </div>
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
              {detections.map((d, j) => (
                <p key={j}>
                  {d.label} · {damageLevelLabel[d.level]} · ثقة {fmt(100 * d.confidence)}٪
                </p>
              ))}
            </div>
          )
        })}
      </div>
    )
  return (
    <div className="space-y-4">
      {!s.rooms.length && <p>لم تُضف غرفاً بعد. يمكنك المتابعة إن تعذّر تقييمها.</p>}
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
            <h3 className="flex flex-wrap items-center justify-between gap-2 font-semibold">
              {i + 1} · {r.name} — {r.type}{' '}
              {vision.suggestedLevel && <DamageBadge level={vision.suggestedLevel} />}
            </h3>
            <p className="text-sm">
              {fmt(g.area)} م² · {r.condition} · الصور {linked.length} · الأضرار {r.damages.length} ·{' '}
              {quote?.rooms.find((x) => x.id === r.id)?.total ?? 'لم تكتمل التكلفة'} {s.currency}
            </p>
            {step === 1 && (
              <>
                <details open>
                  <summary>تفاصيل الغرفة وتعديلها</summary>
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
                        <div key={k} className="space-y-2">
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
                  <p className="mt-3 text-sm">
                    السقف {fmt(g.ceiling)} م² · المحيط {fmt(g.perimeter)} م · الجدران {fmt(g.gross)} م² ·
                    الصافي {fmt(g.net)} م² · الحجم {fmt(g.volume)} م³
                  </p>
                </details>
                <Button
                  variant="danger"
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
              <>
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
              </>
            )}
            {step === 4 && (
              <>
                {linked.map((p) =>
                  images
                    .find((img) => img.imageId === p.key)
                    ?.detections.map((det, j) => (
                      <Button
                        key={p.key + j}
                        variant="ghost"
                        disabled={r.damages.some(
                          (d) => d.detection?.image === p.key && d.detection.index === j,
                        )}
                        onClick={() => add(p.key, j)}
                      >
                        تأكيد {det.label} · {p.name} · {Math.round(100 * det.confidence)}٪
                      </Button>
                    )),
                )}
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
                  const options = rules.data?.filter(
                    (x, i, a) =>
                      a.findIndex((y) => y.entry.code === x.entry.code) === i &&
                      x.entry.active &&
                      x.entry.kind === 'rule' &&
                      x.entry.type === d.type &&
                      x.entry.element === d.element &&
                      x.entry.unit === m.unit &&
                      (!d.level || x.entry.levels.includes(d.level)) &&
                      (!x.entry.finish || x.entry.finish === s.finish),
                  )
                  return (
                    <div className="space-y-3 rounded-xl bg-white/70 p-4" key={d.id}>
                      <strong>الضرر {j + 1}</strong>
                      <div className={grid}>
                        {edit('element', 'العنصر', elements)}
                        {edit('type', 'نوع الضرر')}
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
                      <p>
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
                      {!!linked.length && <p>اربط صور الضرر نفسه هنا لمنع تكرار التكلفة</p>}
                      {linked.map((p) => (
                        <label key={p.key} className="block text-sm">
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
                <Button onClick={() => add()}>إضافة ضرر يدوي</Button>
              </>
            )}
          </article>
        )
      })}
      {step === 1 && (
        <Button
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
          إضافة غرفة أو مرفق
        </Button>
      )}
    </div>
  )
}

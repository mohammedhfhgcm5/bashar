import { ReportImage } from '../components/ReportImage'
import {
  conditions,
  geometry,
  roomTypes,
  damageLevelLabel,
  measure,
  roomVision,
  type DamageSuggestion,
  type Quote,
  type Survey,
} from '@damage/shared'
import { fmt, panel } from './Fields'
import type { Photo } from './SurveyEditor'
export function Results({
  s,
  q,
  images,
  photos,
}: {
  s: Survey
  q?: Quote
  images: DamageSuggestion['images']
  photos: Photo[]
}) {
  const rooms = s.rooms,
    damaged = rooms.filter((r) => r.condition === conditions[2] || r.damages.length)
  const sum = (rs: typeof rooms) =>
    rs.every((r) => geometry(r).area) ? rs.reduce((n, r) => n + geometry(r).area!, 0) : undefined
  const area = sum(rooms),
    affected = sum(damaged),
    regular = rooms.filter((r) => roomTypes.indexOf(r.type) < 4).length
  const surface = rooms
    .flatMap((r) => r.damages.map((d) => ({ d, m: measure(r, d) })))
    .filter(({ d, m }) => d.confirmed && m.unit === 'م²')
  const state =
    q && { ESTIMATED: 'تقديري', INCOMPLETE: 'غير مكتمل', ENGINEERING: 'بانتظار مراجعة هندسية' }[q.status]
  return (
    <section className={panel}>
      <h2 className="text-base font-bold">ملخص العقار والتكلفة</h2>
      <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
        {Object.entries({
          'مساحة العقار م²': s.area,
          'مجموع قياسات السطوح المؤكدة م²': surface.length
            ? surface.reduce((n, x) => n + x.m.quantity!, 0)
            : undefined,
          'مساحات الغرف والمرافق م²': rooms.length ? area : undefined,
          'الغرف والمرافق': rooms.length,
          الغرف: regular,
          المرافق: rooms.length - regular,
          المتضررة: damaged.length,
          'سليمة ظاهرياً': rooms.filter((r) => r.condition === conditions[1]).length,
          'غير مقيمة': rooms.filter((r) => r.condition === conditions[0] || r.condition === conditions[3])
            .length,
          'نسبة المتضررة ٪': rooms.length ? (100 * damaged.length) / rooms.length : undefined,
          'أرضيات المتضررة م²': affected,
          'من مساحة العقار ٪': s.area && affected != null ? (affected * 100) / s.area : undefined,
          الأضرار: rooms.reduce((n, r) => n + r.damages.length, 0),
        }).map(([label, n]) => (
          <div key={label} className="surface-muted p-3">
            {label}
            <strong className="block text-lg">{fmt(n)}</strong>
          </div>
        ))}
      </div>
      {rooms.length > 0 && area != null && s.area && Math.abs(area - s.area) > 0.01 && (
        <p>قد يختلف المجموع بسبب الجدران والمرافق أو المساحات غير المسجلة.</p>
      )}
      <p className="text-sm">
        مساحة الغرف المتضررة لا تعبّر عن نسبة الدمار. التكلفة تقديرية تخضع للمراجعة ولا تثبت سلامة السكن.
      </p>
      {rooms.map((r) => {
        const cost = q?.rooms.find((c) => c.id === r.id),
          v = roomVision(s, r, images)
        return (
          <details key={r.id} className="border-t border-line py-3">
            <summary className="cursor-pointer font-semibold">
              {r.name} · {fmt(geometry(r).area)} م² · {r.condition} · {cost?.total ?? '—'} {q?.currency}
            </summary>
            <p>
              {r.type} · {r.notes}{' '}
              {v.suggestedLevel && ' • اقتراح النموذج ' + damageLevelLabel[v.suggestedLevel]}
            </p>
            <p>
              الأبعاد بالمتر {fmt(r.length)} × {fmt(r.width)} × {fmt(r.height)} · صافي الجدران{' '}
              {fmt(geometry(r).net)} م² · الحجم {fmt(geometry(r).volume)} م³
            </p>
            <p>
              الأبواب {r.doors?.count ?? '—'} · النوافذ {r.windows?.count ?? '—'} · الوصول{' '}
              {r.accessible == null ? 'غير معروف' : r.accessible ? 'متاح' : 'متعذر'}
            </p>
            <p>
              الأرضية {r.floor ?? '—'} · الجدران {r.walls ?? '—'} · السقف {r.ceiling ?? '—'}
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              {photos
                .filter((p) => s.photos.some((i) => i.room === r.id && i.image === p.key))
                .map((p) => (
                  <figure key={p.key}>
                    <ReportImage
                      name={p.name}
                      file={p.file}
                      url={p.url}
                      detections={images.find((i) => i.imageId === p.key)?.detections ?? []}
                    />
                    <figcaption className="truncate">{p.name}</figcaption>
                  </figure>
                ))}
            </div>
            {r.damages.map((d) => {
              const m = measure(r, d),
                row = cost?.damages.find((x) => x.id === d.id)
              return (
                <div key={d.id} className="surface-muted my-2 p-3">
                  <strong>
                    {d.element} · {d.type} · {d.level ? damageLevelLabel[d.level] : 'غير مؤكد'}
                  </strong>
                  <p>
                    {
                      { MANUAL: 'يدوي', AI_CONFIRMED: 'تأكيد اقتراح آلي', REVIEWER_ADJUSTED: 'تعديل المشرف' }[
                        d.source
                      ]
                    }{' '}
                    · {fmt(m.quantity)} {m.unit} {m.percent != null && ' • ' + fmt(m.percent) + '٪'} ·{' '}
                    {row?.rule?.name} · {row?.total ?? '—'}
                  </p>
                  <p>
                    {d.method} · {d.confirmed ? 'قياس مؤكد' : 'غير مؤكد'}{' '}
                    {d.depth && ' • العمق ' + d.depth + ' م'} {d.workGroup && ' • مجموعة ' + d.workGroup}{' '}
                    {m.grossBasis && m.percent != null && ' • النسبة تقريبية قبل خصم الفتحات غير المحددة'}
                  </p>
                  {d.original && (
                    <p>
                      الكشف الأصلي · {d.original.label} · {damageLevelLabel[d.original.level]} · ثقة{' '}
                      {fmt(100 * d.original.confidence)}٪
                    </p>
                  )}
                  <p>
                    {d.notes}{' '}
                    {photos
                      .filter((p) => d.images.includes(p.key))
                      .map((p) => p.name)
                      .join('، ')}
                  </p>
                  {q?.lines
                    .filter((x) => x.damage === d.id)
                    .map((x) => (
                      <p key={x.rate.code}>
                        {x.rate.name} · {x.quantity} {x.rate.unit} · {x.cost}
                      </p>
                    ))}
                </div>
              )
            })}
          </details>
        )
      })}
      {q && (
        <>
          <h3 className="font-semibold">حصر كميات المواد والأجور · {q.currency}</h3>
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-right text-sm">
              <thead>
                <tr>
                  {[
                    'الغرفة',
                    'البند',
                    'الوحدة',
                    'المطلوب',
                    'الهدر ٪',
                    'النهائي',
                    'سعر الوحدة',
                    'الإجمالي',
                  ].map((t) => (
                    <th className="bg-subtle p-2.5 text-xs font-semibold text-muted" key={t}>
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {q.lines.map((l) => (
                  <tr key={l.damage + l.rate.code} className="border-t border-line">
                    {[
                      rooms.find((r) => r.id === l.room)?.name,
                      l.rate.name,
                      l.rate.unit,
                      l.required,
                      l.waste,
                      l.quantity,
                      l.rate.price,
                      l.cost,
                    ].map((x, i) => (
                      <td key={i} className="p-2">
                        {x}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            المواد المسعّرة {q.lines.some((l) => l.rate.kind === 'material') ? q.materials : '—'} · الأجور
            المسعّرة {q.lines.some((l) => l.rate.kind === 'labor') ? q.labor : '—'} · النقل{' '}
            {s.transport ?? '—'} · الأنقاض {s.debris ?? '—'} · إضافات {s.other ?? '—'}
          </p>
          {[...q.missing, ...q.engineering].map((m, i) => (
            <p key={i} className="text-sm text-danger">
              {m}
            </p>
          ))}
          <div className="rounded-xl bg-gradient-to-l from-pine to-indigo-500 p-5 text-lg font-bold text-white shadow-lift">
            {state} · الإجمالي {q.total ?? 'غير متاح'} {q.currency}
          </div>
        </>
      )}
    </section>
  )
}

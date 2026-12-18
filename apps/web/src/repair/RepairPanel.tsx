import { useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import {
  Role,
  aidTypeLabel,
  aidStatusLabel,
  surveySchema,
  type Allocation,
  type Coverage,
  type Estimate,
  type Survey,
} from '@damage/shared'
import { api, type ReportDetail } from '../api'
import { useAuth } from '../auth'
import { Button, ErrorNote, Field, fieldClass } from '../components/ui'
import { Results } from './Results'
import { SurveyEditor, PropertyFields, emptySurvey } from './SurveyEditor'
import { panel, input, grid } from './Fields'
type Info = { estimates: Estimate[]; coverage?: Coverage; allocations: Record<string, Allocation> }
export function RepairPanel({ report, owner }: { report: ReportDetail; owner: boolean }) {
  const { user } = useAuth()
  const url = '/api/repairs/' + report.id
  const query = useQuery({
    queryKey: ['estimates', report.id, user?.id, report.status],
    queryFn: () => api<Info>(url),
  })
  const [editing, edit] = useState<Survey>(),
    [reason, note] = useState(''),
    [step, go] = useState(1),
    [selected, select] = useState(0)
  const change = useMutation({
    mutationFn: async ({ path, body }: { path: string; body: unknown }) => {
      await api(path, { method: 'POST', body: JSON.stringify(body) })
      await query.refetch()
    },
    onSuccess: () => {
      edit(undefined)
      note('')
      select(0)
    },
  })
  if (query.isPending) return <p>جارٍ تحميل التقديرات…</p>
  if (!query.data) return <ErrorNote message="تعذر تحميل التقدير" />
  const { estimates, coverage, allocations } = query.data,
    latest = estimates[0],
    current = estimates.find((e) => e.version === selected) ?? latest
  const org = user?.role === Role.ORGANIZATION,
    reviewer =
      user?.role === Role.SUPERVISOR && ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'].includes(report.status)
  const photos = report.images.map((i) => ({ key: i.id, name: i.originalName, url: i.url })),
    images = report.assessment?.images ?? []
  const base = latest?.version ?? 0,
    approved = estimates.find((e) => e.approvedAt)
  const save = (survey: Survey, reason: string) => {
    const parsed = surveySchema.safeParse(survey)
    if (!parsed.success) return alert('راجع الحقول والقياسات والارتباطات • ' + parsed.error.issues[0].message)
    change.mutate({ path: url, body: { base, survey, reason } })
  }
  const extras = editing && input(editing, edit)
  return (
    <section className={panel}>
      <h2 className="text-xl font-semibold">الغرف وتقديرات الإصلاح</h2>
      {!current ? (
        <p>لا يوجد تقدير متاح لهذا البلاغ.</p>
      ) : (
        <>
          <Field label="سجل الإصدارات">
            <select
              className={fieldClass}
              value={current.version}
              onChange={(e) => select(Number(e.target.value))}
            >
              {estimates.map((e) => (
                <option key={e.version} value={e.version}>
                  #{e.version} · {new Date(e.createdAt).toLocaleString('ar')} ·{' '}
                  {e.approvedAt ? 'معتمد' : e.stale ? 'يحتاج إعادة حساب' : 'تقدير'} · {e.reason}
                </option>
              ))}
            </select>
          </Field>
          {user?.role === Role.SUPERVISOR && (
            <p className="text-sm text-muted">
              أعدّه <span className="font-semibold text-ink">{current.actorName ?? 'مستخدم محذوف'}</span> · اعتمده{' '}
              <span className="font-semibold text-ink">
                {current.approvedBy ? (current.approverName ?? 'مستخدم محذوف') : '—'}
              </span>
            </p>
          )}
          <PropertyFields s={current.survey} set={() => {}} disabled />
          <Results s={current.survey} q={current.result} photos={photos} images={images} />
        </>
      )}
      {(reviewer || owner) && !editing && (!current || current === latest) && (
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              edit(current?.survey ?? emptySurvey)
              go(1)
              change.reset()
            }}
          >
            تعديل الغرف والقياسات
          </Button>
          {latest && (
            <Button
              variant="ghost"
              disabled={change.isPending}
              onClick={() => save(latest.survey, 'إعادة حساب بالأسعار السارية')}
            >
              إعادة الحساب بإصدار جديد
            </Button>
          )}
          {reviewer &&
            report.status === 'APPROVED' &&
            latest &&
            !latest.approvedAt &&
            !latest.stale &&
            latest.result.total !== null && (
              <Button
                variant="brass"
                disabled={change.isPending}
                onClick={() => {
                  if (confirm('اعتماد هذا الإصدار المالي؟'))
                    change.mutate({ path: url + '/approve', body: { base } })
                }}
              >
                اعتماد التقدير المالي
              </Button>
            )}
        </div>
      )}
      {editing && extras && (
        <>
          <PropertyFields s={editing} set={edit} />
          <div className="flex flex-wrap gap-2">
            {['الغرف', 'الحالة', 'الصور', 'الأضرار'].map((t, i) => (
              <Button key={t} variant={step === i + 1 ? 'primary' : 'ghost'} onClick={() => go(i + 1)}>
                {t}
              </Button>
            ))}
          </div>
          <SurveyEditor s={editing} set={edit} step={step} photos={photos} images={images} />
          <div className={grid}>
            {extras('currency', 'العملة', ['SYP', 'USD'])}
            {reviewer && (
              <>
                {extras('transport', 'النقل', 'money')}
                {extras('debris', 'إزالة الأنقاض', 'money')}
                {extras('other', 'بنود إضافية معتمدة', 'money')}
                {extras('referral', 'سبب الإحالة للمراجعة الهندسية')}
              </>
            )}
          </div>
          <Field label="سبب التعديل">
            <input className={fieldClass} value={reason} onChange={(e) => note(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button disabled={!reason.trim() || change.isPending} onClick={() => save(editing, reason)}>
              حفظ وحساب إصدار جديد
            </Button>
            <Button variant="ghost" onClick={() => edit(undefined)}>
              إلغاء
            </Button>
          </div>
        </>
      )}
      {approved && coverage && (
        <>
          <h3 className="font-semibold">تغطية المساعدات {org && ' • منظمتك فقط'}</h3>
          <p>
            المعتمد #{approved.version} · {approved.result.total} {approved.result.currency} · المنفّذ{' '}
            {coverage.delivered ?? '—'} · المتبقي {coverage.remaining ?? '—'} · التغطية{' '}
            {coverage.percent ?? '—'}٪
          </p>
          {!!coverage.unvalued && <p>توجد مساعدات دون تقييم مالي أو بعملة أخرى.</p>}
          {coverage.items.map((i) => (
            <p key={i.code}>
              {i.name} · المطلوب {i.required} · المقدّم {i.provided} · المتبقي {i.remaining} {i.unit}
            </p>
          ))}
          {org &&
            report.aidRecords?.map((a) => (
              <details key={a.id}>
                <summary>
                  {aidTypeLabel[a.aidType]} · {aidStatusLabel[a.status]}
                </summary>
                <AllocationForm
                  coverage={coverage}
                  initial={allocations[a.id] ?? { currency: approved.result.currency, items: [] }}
                  save={(body) => change.mutate({ path: '/api/repairs/aid/' + a.id, body })}
                />
              </details>
            ))}
        </>
      )}
      {change.isError && <ErrorNote message={change.error.message} />}
      {change.isSuccess && <p role="status">تم الحفظ</p>}
    </section>
  )
}
function AllocationForm({
  initial,
  coverage,
  save,
}: {
  initial: Allocation
  coverage: Coverage
  save: (a: Allocation) => void
}) {
  const [a, set] = useState(initial),
    f = input(a, set)
  return (
    <div className={grid}>
      {f('value', 'القيمة الإجمالية بما فيها العيني إن عُرفت', 'money')}
      {f('currency', 'العملة', ['USD', 'SYP'])}
      {coverage.items.map(({ code, name, unit }) => (
        <Field key={code} label={name + ' • ' + unit}>
          <input
            className={fieldClass}
            type="number"
            min="0"
            step="any"
            value={a.items.find((x) => x.code === code)?.quantity ?? ''}
            onChange={(e) =>
              set({
                ...a,
                items: [
                  ...a.items.filter((x) => x.code !== code),
                  ...(e.target.value ? [{ code, quantity: Number(e.target.value) }] : []),
                ],
              })
            }
          />
        </Field>
      ))}
      <Button onClick={() => save(a)}>حفظ المساعدة</Button>
    </div>
  )
}

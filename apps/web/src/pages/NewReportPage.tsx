import { useEffect, useRef, type ReactNode } from 'react'
import { type Survey, type Quote, type Revision, surveySchema, linkPhotos } from '@damage/shared'
import { api } from '../api'
import { useAuth } from '../auth'
import { draftStore } from '../repair/draft'
import { SurveyEditor, PropertyFields, emptySurvey } from '../repair/SurveyEditor'
import { Results } from '../repair/Results'
import { input } from '../repair/Fields'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  DamageLevel,
  MAX_IMAGES,
  PropertyType,
  ReportStatus,
  propertyTypeLabel,
  reportFieldsSchema,
} from '@damage/shared'
import { ApiError, reportsApi } from '../api'
import { MapCanvas } from '../components/MapCanvas'
import { PhotoPicker } from '../components/PhotoPicker'
import { Button, DamageBadge, ErrorNote, Field, Notice, PageTitle, SectionHeader, fieldClass } from '../components/ui'

type Draft = {
  address: string
  lat: string
  lng: string
  propertyType: PropertyType
  description: string
  damageLevel: DamageLevel
  files: File[]
}

const initial: Draft = {
  address: '',
  lat: '',
  lng: '',
  propertyType: PropertyType.HOUSE,
  description: '',
  damageLevel: DamageLevel.MEDIUM,
  files: [],
}

type Preview = Awaited<ReturnType<typeof reportsApi.preview>> & { signature: string }

function fileSignature(files: File[]) {
  return files.map((file) => `${file.name}:${file.size}:${file.lastModified}`).join('|')
}

export function NewReportPage() {
  const { user } = useAuth()
  const uid = user!.id
  const [survey, setSurvey] = useState<Survey>(emptySurvey)
  const [quote, setQuote] = useState<Quote>()
  const [notice, setNotice] = useState('')
  type Saved = { draft: Draft; survey: Survey; step: number }
  const [saved, setSaved] = useState<Saved>()
  useEffect(() => {
    draftStore<Saved>(uid, 'read')
      .then(setSaved)
      .catch(() => setError('التخزين المحلي غير متاح'))
  }, [uid])
  const save = async () => {
    try {
      const data = { draft, survey, step }
      await draftStore(uid, 'write', data)
      setNotice('حُفظت المسودة مع الصور على هذا الجهاز')
    } catch {
      setError('تعذر حفظ المسودة على الجهاز')
    }
  }
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState<Draft>(initial)
  // Every failure bumps n, so the alert scrolls into view even when the message repeats.
  const [failure, setFailure] = useState({ text: '', n: 0 })
  const error = failure.text
  const setError = (text: string) => setFailure((prev) => ({ text, n: text ? prev.n + 1 : prev.n }))
  const [preview, setPreview] = useState<Preview | null>(null)

  const previewMutation = useMutation({
    mutationFn: (files: File[]) => {
      const body = new FormData()
      files.forEach((file) => body.append('images', file))
      return reportsApi.preview(body).then((result) => ({ ...result, signature: fileSignature(files) }))
    },
    onSuccess: (result) => {
      setPreview(result)
      setError('')
      if (result.suggestedLevel) {
        setDraft((current) => ({ ...current, damageLevel: result.suggestedLevel! }))
      } else if (result.status === 'READY') {
        setDraft((current) => ({ ...current, damageLevel: DamageLevel.LOW }))
      }
    },
    onError: (reason) => setError(reason instanceof Error ? reason.message : 'تعذر تقييم الصور'),
  })

  const mutation = useMutation({
    mutationFn: ({
      intent,
      damageLevel,
    }: {
      intent: typeof ReportStatus.DRAFT | typeof ReportStatus.SUBMITTED
      damageLevel: DamageLevel
    }) => {
      const parsed = reportFieldsSchema.safeParse({
        ...draft,
        damageLevel,
        lat: Number(draft.lat),
        lng: Number(draft.lng),
        intent,
      })
      if (!parsed.success) throw new ApiError(parsed.error.issues[0]?.message || 'تحقق من الحقول', 400)
      if (intent === ReportStatus.SUBMITTED && draft.files.length === 0) {
        throw new ApiError('أرفق صورة واحدة على الأقل', 400)
      }
      const body = new FormData()
      Object.entries(parsed.data).forEach(([key, value]) => body.append(key, String(value)))
      body.append('survey', JSON.stringify(surveySchema.parse(survey)))
      draft.files.forEach((file) => body.append('images', file))
      return reportsApi.create(body)
    },
    onSuccess: (report) => {
      void draftStore(uid, 'clear').catch(() => {})
      navigate(`/reports/${report.id}`)
    },
    onError: (reason) => setError(reason instanceof Error ? reason.message : 'تعذر حفظ البلاغ'),
  })

  const freshPreview = preview && preview.signature === fileSignature(draft.files) ? preview : null

  const photos = draft.files.map((file, i) => ({ key: String(i), name: file.name, file }))
  const images = freshPreview?.images ?? []
  const [waiting, setWaiting] = useState(false)
  const client = useQueryClient()
  const alertRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (failure.text) alertRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [failure])
  const price = async (s: Survey) => {
    setWaiting(true)
    try {
      setQuote(await api<Quote>('/api/repairs/preview', { method: 'POST', body: JSON.stringify(s) }))
    } catch {
      setQuote(undefined)
      setError('تعذر حساب التكلفة الآن. يمكنك المتابعة للمراجعة.')
    } finally {
      setWaiting(false)
    }
  }
  // A fresh report starts in SYP; when the price list only has another currency, use that one instead.
  const pricedCurrency = async (s: Survey): Promise<Survey> => {
    try {
      const catalog = await client.fetchQuery({
        queryKey: ['repair-options'],
        queryFn: () => api<Revision[]>('/api/repairs/catalog'),
      })
      const priced = [
        ...new Set(catalog.flatMap(({ entry: e }) => (e.kind !== 'rule' && e.active ? [e.currency] : []))),
      ]
      if (priced.length && !priced.includes(s.currency)) {
        const next = { ...s, currency: priced[0] }
        setSurvey(next)
        setNotice(`اختيرت عملة ${priced[0]} لأن أسعار المواد والأجور متاحة بها.`)
        return next
      }
    } catch {
      /* keep the chosen currency; the estimate explains what is missing */
    }
    return s
  }
  const go = async (n: number) => {
    setNotice('')
    setError('')
    if (n > step) {
      if (!draft.lat || !draft.lng) return setError('حدد موقع العقار')
      const result = reportFieldsSchema.safeParse({
        ...draft,
        lat: Number(draft.lat),
        lng: Number(draft.lng),
      })
      if (!result.success) return setError(result.error.issues[0].message)
      // Returning to an earlier step must not lock users out of unfinished damage records.
      const parsed = surveySchema.safeParse(
        step === 0
          ? { ...survey, rooms: [], photos: [] }
          : step < 4
            ? { ...survey, rooms: survey.rooms.map((r) => ({ ...r, damages: [] })) }
            : survey,
      )
      if (!parsed.success)
        return setError(
          parsed.error.issues[0].message.match(/[ء-ي]/)
            ? parsed.error.issues[0].message
            : 'راجع الأسماء والأبعاد والأعداد والتواريخ',
        )
    }
    if ((n === 5 && step <= 5) || (n === 6 && !quote)) {
      await price(n === 5 && step < 5 && !quote ? await pricedCurrency(survey) : survey)
    }
    setStep(n)
    window.scrollTo(0, 0)
  }
  const edit = (s: Survey) => {
    setSurvey(s)
    setQuote(undefined)
  }
  const editor = (
    <SurveyEditor s={survey} set={edit} step={step} photos={photos} images={images} quote={quote} />
  )
  const locate = () => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setDraft((current) => ({
          ...current,
          lat: position.coords.latitude.toFixed(6),
          lng: position.coords.longitude.toFixed(6),
        }))
      },
      () => setError('تعذر قراءة الموقع. حدّد النقطة على الخريطة.'),
    )
  }

  const meta = steps[step]
  const busy = waiting || mutation.isPending

  return (
    <div className="mx-auto max-w-4xl pb-28">
      <PageTitle
        eyebrow={`الخطوة ${step + 1} من ${steps.length}`}
        title="بلاغ جديد"
        subtitle="أدخل ما تعرفه فقط. لا تدخل مكاناً غير آمن لالتقاط الصور أو القياس."
        actions={
          <Button variant="ghost" onClick={save}>
            <SaveIcon />
            حفظ على هذا الجهاز
          </Button>
        }
      />

      <nav className="surface mb-5 px-3 pb-3 pt-4 sm:px-5" aria-label="خطوات البلاغ">
        <ol className="stepper">
          {steps.map(({ label }, index) => {
            const state = index === step ? 'current' : index < step ? 'done' : 'upcoming'
            return (
              <li key={label} data-state={state}>
                <button disabled={index > step || waiting} onClick={() => go(index)} aria-current={state === 'current' ? 'step' : undefined}>
                  <span className="dot">{state === 'done' ? <CheckIcon /> : index + 1}</span>
                  <span className="label">{label}</span>
                </button>
              </li>
            )
          })}
        </ol>
        <div className="meter mt-3" aria-hidden>
          <span style={{ ['--meter' as string]: (step + 1) / steps.length }} />
        </div>
      </nav>

      <div className="space-y-4">
        {saved && (
          <div className="surface flex flex-wrap items-center justify-between gap-3 border-amber-200 bg-amber-50/60 p-4">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-100 text-amber-700" aria-hidden>
                <SaveIcon />
              </span>
              <div>
                <p className="text-sm font-bold text-ink">لديك مسودة محفوظة على هذا الجهاز</p>
                <p className="text-xs text-muted">يمكنك متابعتها من حيث توقفت أو حذفها والبدء من جديد.</p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                onClick={() => {
                  void draftStore(uid, 'clear').then(() => setSaved(undefined))
                }}
              >
                حذف
              </Button>
              <Button
                onClick={() => {
                  setDraft(saved.draft)
                  edit(saved.survey)
                  setPreview(null)
                  setStep(Math.min(3, saved.step))
                  setNotice('تمت استعادة البيانات. أعد تقييم الصور عند الحاجة.')
                  setSaved(undefined)
                }}
              >
                استكمال المسودة
              </Button>
            </div>
          </div>
        )}
        {notice && <Notice>{notice}</Notice>}
        {error ? (
          <div ref={alertRef} className="scroll-mt-24">
            <ErrorNote message={error} />
          </div>
        ) : null}

        <div key={step} className="fade-in space-y-4">
          <SectionHeader title={meta.label} body={meta.body} />

          {step === 0 ? (
            <>
              <section className="surface overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
                  <div className="flex items-center gap-3">
                    <span className="grid h-9 w-9 place-items-center rounded-xl bg-pine-50 text-pine" aria-hidden>
                      <PinIcon />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold">موقع العقار</h3>
                      <p className="text-xs text-muted" dir={draft.lat ? 'ltr' : undefined}>
                        {draft.lat ? `${draft.lat}, ${draft.lng}` : 'انقر على الخريطة لتحديد النقطة'}
                      </p>
                    </div>
                  </div>
                  <Button type="button" variant="soft" onClick={locate}>
                    <LocateIcon />
                    استخدام موقعي
                  </Button>
                </div>
                <div className="[&>.surface]:rounded-none [&>.surface]:border-0 [&>.surface]:shadow-none [&>.surface]:h-[min(55vh,420px)]">
                  <MapCanvas
                    pin={draft.lat && draft.lng ? { lat: Number(draft.lat), lng: Number(draft.lng) } : null}
                    onPick={(lat, lng) =>
                      setDraft((current) => ({ ...current, lat: lat.toFixed(6), lng: lng.toFixed(6) }))
                    }
                  />
                </div>
              </section>

              <section className="surface space-y-4 p-5">
                <h3 className="text-sm font-bold">المعلومات الأساسية</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="العنوان">
                    <input
                      className={fieldClass}
                      placeholder="الحي، الشارع، رقم البناء"
                      value={draft.address}
                      onChange={(event) => setDraft({ ...draft, address: event.target.value })}
                    />
                  </Field>
                  <Field label="نوع العقار">
                    <select
                      className={fieldClass}
                      value={draft.propertyType}
                      onChange={(event) => setDraft({ ...draft, propertyType: event.target.value as PropertyType })}
                    >
                      {Object.values(PropertyType).map((type) => (
                        <option key={type} value={type}>
                          {propertyTypeLabel[type]}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field label="وصف الضرر">
                  <textarea
                    className={`${fieldClass} min-h-32 resize-y leading-7`}
                    placeholder="صف ما حدث وما تراه من أضرار ظاهرة…"
                    value={draft.description}
                    onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                  />
                </Field>
              </section>
              <PropertyFields s={survey} set={edit} />
            </>
          ) : null}
          {[1, 2, 4].includes(step) && editor}
          {step === 3 && (
            <>
              <PhotoPicker
                files={draft.files}
                max={MAX_IMAGES}
                onChange={(files) => {
                  const remap = (key: string) => String(files.indexOf(draft.files[Number(key)]))
                  const next = linkPhotos(survey, remap)
                  edit({
                    ...next,
                    photos: next.photos.filter((p) => p.image !== '-1'),
                    rooms: next.rooms.map((r) => ({
                      ...r,
                      damages: r.damages.map((d) => ({
                        ...d,
                        images: d.images.filter((k) => k !== '-1'),
                        ...(d.detection?.image === '-1'
                          ? { detection: undefined, original: undefined, source: 'MANUAL' as const }
                          : {}),
                      })),
                    })),
                  })
                  setPreview(null)
                  setDraft((current) => ({ ...current, files }))
                }}
              />
              <section className="surface overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-pine text-white" aria-hidden>
                      <SparkIcon />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold">تحليل الصور بالذكاء الاصطناعي</h3>
                      <p className="text-xs text-muted">يقترح النموذج مستوى الضرر من الصور المرفوعة.</p>
                    </div>
                  </div>
                  {freshPreview?.status === 'READY' ? (
                    <DamageBadge level={freshPreview.suggestedLevel ?? DamageLevel.LOW} />
                  ) : null}
                </div>
                <div className="space-y-3 border-t border-line bg-subtle px-5 py-4">
                  <p className="text-sm leading-7 text-slate-600">
                    {freshPreview?.summary ?? 'ارفع الصور ثم أرسلها للنموذج ليحدد مستوى الضرر.'}
                  </p>
                  {freshPreview?.confidence != null ? (
                    <div className="max-w-xs space-y-1.5">
                      <div className="flex justify-between text-xs font-semibold text-slate-600">
                        <span>درجة الثقة</span>
                        <span>{Math.round(freshPreview.confidence * 100)}٪</span>
                      </div>
                      <div className="meter">
                        <span style={{ ['--meter' as string]: freshPreview.confidence }} />
                      </div>
                    </div>
                  ) : null}
                  {freshPreview && freshPreview.totals.length > 0 ? (
                    <ul className="flex flex-wrap gap-2">
                      {freshPreview.totals.map((row) => (
                        <li key={row.key} className="rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-slate-700">
                          {row.label} <span className="text-pine">· {row.count}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <Button
                    type="button"
                    disabled={previewMutation.isPending || draft.files.length === 0}
                    onClick={() => previewMutation.mutate(draft.files)}
                  >
                    <SparkIcon />
                    {previewMutation.isPending ? 'جارٍ التقييم…' : freshPreview ? 'إعادة التقييم' : 'تقييم الصور بالنموذج'}
                  </Button>
                </div>
              </section>
              {editor}
            </>
          )}
          {step === 5 && (
            <section className="surface flex flex-wrap items-end gap-3 p-5">
              <div className="min-w-48 flex-1">
                {input(survey, (next) => {
                  edit(next)
                  void price(next)
                }, waiting)('currency', 'عملة التقدير', ['SYP', 'USD'])}
              </div>
              <Button variant="soft" disabled={waiting} onClick={() => go(5)}>
                إعادة حساب
              </Button>
            </section>
          )}
          {step === 6 && (
            <section className="surface overflow-hidden">
              <div className="border-b border-line p-5">
                <p className="text-xs font-semibold text-pine">{propertyTypeLabel[draft.propertyType]}</p>
                <h3 className="mt-1 text-lg font-bold">{draft.address || 'بدون عنوان'}</h3>
                {draft.description ? <p className="mt-2 text-sm leading-7 text-slate-600">{draft.description}</p> : null}
              </div>
              <dl className="grid grid-cols-2 divide-x divide-x-reverse divide-line border-b border-line sm:grid-cols-3">
                <div className="p-4">
                  <dt className="text-xs text-muted">الصور</dt>
                  <dd className="mt-1 text-lg font-bold">{draft.files.length}</dd>
                </div>
                <div className="p-4">
                  <dt className="text-xs text-muted">الغرف</dt>
                  <dd className="mt-1 text-lg font-bold">{survey.rooms.length}</dd>
                </div>
                <div className="col-span-2 border-t border-line p-4 sm:col-span-1 sm:border-t-0">
                  <dt className="text-xs text-muted">اقتراح النموذج</dt>
                  <dd className="mt-1.5">
                    {freshPreview?.suggestedLevel ? (
                      <DamageBadge level={freshPreview.suggestedLevel} />
                    ) : (
                      <span className="text-sm font-semibold text-slate-500">غير متاح</span>
                    )}
                  </dd>
                </div>
              </dl>
              <div className="p-5">
                {input(draft, setDraft)(
                  'damageLevel',
                  'مستوى الضرر عند غياب التحليل',
                  Object.values(DamageLevel),
                  !!freshPreview?.suggestedLevel,
                )}
              </div>
            </section>
          )}
          {step === 6 && <PropertyFields s={survey} set={() => {}} disabled />}
          {step >= 5 && <Results s={survey} q={quote} photos={photos} images={images} />}
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white/85 backdrop-blur-xl md:mr-64">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-3 md:px-0">
          <div>
            {step > 0 && (
              <Button variant="ghost" disabled={busy} onClick={() => go(step - 1)}>
                <ArrowIcon dir="next" />
                السابق
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {step < 6 ? (
              <Button className="min-w-32" disabled={waiting || previewMutation.isPending} onClick={() => go(step + 1)}>
                {waiting ? 'جارٍ الحساب…' : `التالي: ${steps[step + 1].label}`}
                <ArrowIcon dir="prev" />
              </Button>
            ) : (
              <>
                <Button
                  variant="ghost"
                  disabled={mutation.isPending}
                  onClick={() => mutation.mutate({ intent: ReportStatus.DRAFT, damageLevel: draft.damageLevel })}
                >
                  حفظ مسودة في حسابي
                </Button>
                <Button
                  className="min-w-32"
                  disabled={mutation.isPending}
                  onClick={() =>
                    mutation.mutate({
                      intent: ReportStatus.SUBMITTED,
                      damageLevel: freshPreview?.suggestedLevel ?? draft.damageLevel,
                    })
                  }
                >
                  {mutation.isPending ? 'جارٍ الإرسال…' : 'إرسال البلاغ'}
                  <SendIcon />
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

const steps = [
  { label: 'العقار', body: 'حدّد موقع العقار على الخريطة وأدخل معلوماته الأساسية.' },
  { label: 'الغرف والمرافق', body: 'أضف غرف العقار ومرافقه مع أبعادها التقريبية.' },
  { label: 'الغرف المتضررة', body: 'حدّد حالة كل غرفة وإمكانية الوصول إليها.' },
  { label: 'الصور والتحليل', body: 'ارفع صور الضرر ودع النموذج يقترح مستوى الضرر.' },
  { label: 'الأضرار والقياس', body: 'أكّد الأضرار المكتشفة أو أضفها يدوياً مع قياساتها.' },
  { label: 'تكلفة الإصلاح', body: 'تقدير تلقائي لتكلفة الإصلاح بناءً على القياسات والأسعار.' },
  { label: 'المراجعة والإرسال', body: 'راجع البيانات قبل إرسال البلاغ للمراجعة.' },
]

function Svg({ children, size = 16 }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  )
}
const CheckIcon = () => <Svg size={15}><path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>
const SaveIcon = () => <Svg><path d="M5 4h11l3 3v13H5z" /><path d="M8 4v5h7V4M8 20v-6h8v6" /></Svg>
const PinIcon = () => <Svg size={18}><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></Svg>
const LocateIcon = () => <Svg><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></Svg>
const SparkIcon = () => <Svg size={18}><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></Svg>
const SendIcon = () => <Svg><path d="M20 4L4 11l6 2.5L12.5 20z" /><path d="M10 13.5L20 4" /></Svg>
const ArrowIcon = ({ dir }: { dir: 'next' | 'prev' }) => (
  <Svg>{dir === 'prev' ? <path d="M15 6l-6 6 6 6" /> : <path d="M9 6l6 6-6 6" />}</Svg>
)

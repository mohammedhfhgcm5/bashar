import { useEffect } from 'react'
import { type Survey, type Quote, surveySchema, linkPhotos, damageLevelLabel } from '@damage/shared'
import { api } from '../api'
import { useAuth } from '../auth'
import { draftStore } from '../repair/draft'
import { SurveyEditor, PropertyFields, emptySurvey } from '../repair/SurveyEditor'
import { Results } from '../repair/Results'
import { input } from '../repair/Fields'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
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
import { Button, DamageBadge, ErrorNote, Field, PageTitle, fieldClass } from '../components/ui'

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
      setSaved(data)
      setNotice('حُفظت المسودة مع الصور على هذا الجهاز')
    } catch {
      setError('تعذر حفظ المسودة على الجهاز')
    }
  }
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState<Draft>(initial)
  const [error, setError] = useState('')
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
      setWaiting(true)
      try {
        setQuote(await api<Quote>('/api/repairs/preview', { method: 'POST', body: JSON.stringify(survey) }))
      } catch {
        setQuote(undefined)
        setError('تعذر حساب التكلفة الآن. يمكنك المتابعة للمراجعة.')
      } finally {
        setWaiting(false)
      }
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

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageTitle
        title="بلاغ جديد"
        subtitle="أدخل ما تعرفه فقط. لا تدخل مكاناً غير آمن لالتقاط الصور أو القياس."
      />
      <ol className="stepper" aria-label="خطوات البلاغ">
        {[
          'العقار',
          'الغرف والمرافق',
          'الغرف المتضررة',
          'الصور والتحليل',
          'الأضرار والقياس',
          'تكلفة الإصلاح',
          'المراجعة والإرسال',
        ].map((label, index) => (
          <li key={label} data-state={index === step ? 'current' : index < step ? 'done' : 'upcoming'}>
            <button disabled={index > step || waiting} onClick={() => go(index)}>
              {index + 1} · {label}
            </button>
          </li>
        ))}
      </ol>
      {saved && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              setDraft(saved.draft)
              edit(saved.survey)
              setPreview(null)
              setStep(Math.min(3, saved.step))
              setNotice('تمت استعادة البيانات. أعد تقييم الصور عند الحاجة.')
              setSaved(undefined)
            }}
          >
            استكمال المسودة المحلية
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              void draftStore(uid, 'clear').then(() => setSaved(undefined))
            }}
          >
            مسح المسودة المحلية
          </Button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {error ? <ErrorNote message={error} /> : null}
      {step === 0 ? (
        <section className="space-y-4">
          <MapCanvas
            pin={draft.lat && draft.lng ? { lat: Number(draft.lat), lng: Number(draft.lng) } : null}
            onPick={(lat, lng) =>
              setDraft((current) => ({ ...current, lat: lat.toFixed(6), lng: lng.toFixed(6) }))
            }
          />
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="ghost" onClick={locate}>
              استخدام موقعي
            </Button>
            <span className="self-center text-sm text-[#5e574e]">
              {draft.lat ? `${draft.lat} ، ${draft.lng}` : 'انقر على الخريطة لتحديد العقار'}
            </span>
          </div>
          <Field label="العنوان">
            <input
              className={fieldClass}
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
          <Field label="وصف الضرر">
            <textarea
              className={`${fieldClass} min-h-32`}
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            />
          </Field>
          <PropertyFields s={survey} set={edit} />
        </section>
      ) : null}
      {[1, 2, 4].includes(step) && editor}
      {step === 3 && (
        <section className="space-y-4">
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
          <div className="surface space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">مستوى الضرر</h2>
              {freshPreview?.status === 'READY' ? (
                <DamageBadge level={freshPreview.suggestedLevel ?? DamageLevel.LOW} />
              ) : null}
            </div>
            <p className="text-sm leading-7 text-[#5e574e]">
              {freshPreview?.summary ?? 'ارفع الصور ثم أرسلها للنموذج ليحدد مستوى الضرر.'}
            </p>
            {freshPreview?.confidence != null ? (
              <p className="text-sm text-[#5e574e]">الثقة {Math.round(freshPreview.confidence * 100)}٪</p>
            ) : null}
            {freshPreview && freshPreview.totals.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {freshPreview.totals.map((row) => (
                  <li
                    key={row.key}
                    className="rounded-full bg-white/80 px-3 py-1 text-xs font-medium text-ink"
                  >
                    {row.label} · {row.count}
                  </li>
                ))}
              </ul>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              disabled={previewMutation.isPending || draft.files.length === 0}
              onClick={() => previewMutation.mutate(draft.files)}
            >
              {previewMutation.isPending ? 'جارٍ التقييم…' : 'تقييم الصور بالنموذج'}
            </Button>
          </div>

          {editor}
        </section>
      )}
      {step === 5 && (
        <div className="flex items-end gap-3">
          {input(survey, edit, waiting)('currency', 'عملة التقدير', ['SYP', 'USD'])}
          <Button disabled={waiting} onClick={() => go(5)}>
            إعادة حساب
          </Button>
        </div>
      )}
      {step === 6 && (
        <section className="surface space-y-3 p-4">
          <h2>
            {propertyTypeLabel[draft.propertyType]} · {draft.address}
          </h2>
          <p>{draft.description}</p>
          <p>
            الصور {draft.files.length} · اقتراح النموذج{' '}
            {freshPreview?.suggestedLevel ? damageLevelLabel[freshPreview.suggestedLevel] : 'غير متاح'}
          </p>
          {input(draft, setDraft)(
            'damageLevel',
            'مستوى الضرر عند غياب التحليل',
            Object.values(DamageLevel),
            !!freshPreview?.suggestedLevel,
          )}
        </section>
      )}
      {step === 6 && <PropertyFields s={survey} set={() => {}} disabled />}
      {step >= 5 && <Results s={survey} q={quote} photos={photos} images={images} />}
      <div className="flex flex-wrap gap-2">
        {step > 0 && (
          <Button variant="ghost" disabled={waiting || mutation.isPending} onClick={() => go(step - 1)}>
            السابق
          </Button>
        )}
        <Button variant="ghost" onClick={save}>
          حفظ على هذا الجهاز
        </Button>
        {step < 6 ? (
          <Button disabled={waiting || previewMutation.isPending} onClick={() => go(step + 1)}>
            {waiting ? 'جارٍ الحساب…' : 'التالي'}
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
              disabled={mutation.isPending}
              onClick={() =>
                mutation.mutate({
                  intent: ReportStatus.SUBMITTED,
                  damageLevel: freshPreview?.suggestedLevel ?? draft.damageLevel,
                })
              }
            >
              إرسال البلاغ
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

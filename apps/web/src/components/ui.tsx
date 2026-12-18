import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { damageLevelLabel, reportStatusLabel, type DamageLevel, type ReportStatus } from '@damage/shared'

export const fieldClass =
  'w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-[0.95rem] text-ink placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] outline-none transition hover:border-slate-300 focus:border-pine focus:shadow-focus disabled:cursor-not-allowed disabled:bg-subtle disabled:text-muted'

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-[0.82rem] font-semibold text-slate-700">{label}</span>
      {children}
      {hint ? <span className="block text-xs font-medium text-danger">{hint}</span> : null}
    </label>
  )
}

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'brass' | 'soft' }) {
  const styles = {
    primary:
      'bg-pine text-white shadow-[0_1px_2px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.12)] hover:bg-pine-600 active:bg-pine-700',
    ghost: 'border border-line bg-white text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-slate-300 hover:bg-subtle',
    soft: 'bg-pine-50 text-pine hover:bg-pine-100',
    danger: 'border border-danger/15 bg-danger-50 text-danger hover:bg-danger hover:text-white',
    brass: 'bg-brass text-white hover:bg-[#b07818]',
  }[variant]
  return (
    <button
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`}
      {...props}
    />
  )
}

const damageTone: Record<DamageLevel, string> = {
  LOW: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
  MEDIUM: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  HIGH: 'bg-orange-50 text-orange-700 ring-orange-600/20',
  CRITICAL: 'bg-rose-50 text-rose-700 ring-rose-600/20',
}

const damageDot: Record<DamageLevel, string> = {
  LOW: 'bg-emerald-500',
  MEDIUM: 'bg-amber-500',
  HIGH: 'bg-orange-500',
  CRITICAL: 'bg-rose-500',
}

const statusTone: Record<ReportStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-600 ring-slate-500/15',
  SUBMITTED: 'bg-sky-50 text-sky-700 ring-sky-600/15',
  UNDER_REVIEW: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  APPROVED: 'bg-pine-50 text-pine ring-pine/15',
  REJECTED: 'bg-rose-50 text-rose-700 ring-rose-600/20',
}

const badge = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset'

export function DamageBadge({ level }: { level: DamageLevel }) {
  return (
    <span className={`${badge} ${damageTone[level]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${damageDot[level]}`} aria-hidden />
      {damageLevelLabel[level]}
    </span>
  )
}

export function StatusBadge({ status }: { status: ReportStatus }) {
  return <span className={`${badge} ${statusTone[status]}`}>{reportStatusLabel[status]}</span>
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="surface px-6 py-14 text-center" role="status">
      <span className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-pine-50 text-pine" aria-hidden>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 7h16M4 12h10M4 17h7" />
        </svg>
      </span>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-sm text-sm leading-6 text-muted">{body}</p>
    </div>
  )
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <p className="flex items-start gap-2.5 rounded-xl border border-danger/15 bg-danger-50 px-4 py-3 text-sm font-medium text-danger" role="alert">
      <svg className="mt-0.5 flex-none" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v5M12 16.5v.01" />
      </svg>
      {message}
    </p>
  )
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2.5 rounded-xl border border-emerald-600/15 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800" role="status">
      <svg className="mt-0.5 flex-none" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
      {children}
    </p>
  )
}

export function PageTitle({ title, subtitle, eyebrow, actions }: { title: string; subtitle?: string; eyebrow?: string; actions?: ReactNode }) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow ? <p className="mb-1.5 text-xs font-semibold text-pine">{eyebrow}</p> : null}
        <h1 className="text-[1.85rem] font-bold text-ink">{title}</h1>
        {subtitle ? <p className="mt-2 max-w-2xl text-[0.95rem] leading-7 text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  )
}

export function SectionHeader({ title, body, aside }: { title: string; body?: string; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-base font-bold text-ink">{title}</h2>
        {body ? <p className="mt-1 text-sm leading-6 text-muted">{body}</p> : null}
      </div>
      {aside}
    </div>
  )
}

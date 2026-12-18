import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Role, roleLabel } from '@damage/shared'
import { useAuth } from '../auth'
import { isDesktopSheet, prefersReducedMotion, project, rubberband, sheetWidth, springConstants } from './sheet-motion'

export function Shell() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const asideRef = useRef<HTMLElement>(null)
  const scrimRef = useRef<HTMLButtonElement>(null)
  const motion = useRef({ x: sheetWidth, v: 0, target: sheetWidth, dragging: false })
  const frame = useRef(0)
  const momentum = useRef(false)

  const paint = () => {
    const aside = asideRef.current
    const scrim = scrimRef.current
    if (!aside) return
    if (isDesktopSheet()) {
      aside.style.transform = ''
      if (scrim) {
        scrim.style.opacity = '0'
        scrim.style.pointerEvents = 'none'
      }
      return
    }
    const x = motion.current.x
    aside.style.transform = `translate3d(${x}px,0,0)`
    if (scrim) {
      const shown = 1 - Math.min(sheetWidth, Math.max(0, x)) / sheetWidth
      scrim.style.opacity = String(shown)
      scrim.style.pointerEvents = shown > 0.04 ? 'auto' : 'none'
    }
  }

  const settle = () => {
    cancelAnimationFrame(frame.current)
    if (motion.current.dragging || isDesktopSheet()) {
      paint()
      return
    }
    if (prefersReducedMotion()) {
      motion.current.x = motion.current.target
      motion.current.v = 0
      momentum.current = false
      paint()
      return
    }
    const ratio = momentum.current ? 0.8 : 1
    momentum.current = false
    const { stiffness, damping } = springConstants(ratio, ratio === 1 ? 0.4 : 0.3)
    let last = performance.now()
    const step = (now: number) => {
      if (motion.current.dragging) return
      const dt = Math.min(0.032, (now - last) / 1000)
      last = now
      const { x, v, target } = motion.current
      const accel = -stiffness * (x - target) - damping * v
      motion.current.v = v + accel * dt
      motion.current.x = x + motion.current.v * dt
      paint()
      const resting = Math.abs(motion.current.x - target) < 0.45 && Math.abs(motion.current.v) < 8
      if (resting) {
        motion.current.x = target
        motion.current.v = 0
        paint()
        return
      }
      frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
  }

  useEffect(() => {
    const next = open ? 0 : sheetWidth
    const continuing = motion.current.target === next && frame.current !== 0 && !isDesktopSheet()
    motion.current.target = next
    if (!continuing) settle()
  }, [open])

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const openRef = useRef(open)
  openRef.current = open

  useEffect(() => {
    const query = window.matchMedia('(min-width: 768px)')
    const sync = () => {
      cancelAnimationFrame(frame.current)
      motion.current.dragging = false
      motion.current.v = 0
      if (query.matches) {
        motion.current.x = 0
        motion.current.target = 0
      } else {
        motion.current.target = openRef.current ? 0 : sheetWidth
        motion.current.x = motion.current.target
      }
      paint()
    }
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])

  const onGrab = (event: React.PointerEvent<HTMLElement>) => {
    if (isDesktopSheet() || event.button !== 0) return
    const startX = event.clientX
    const startY = event.clientY
    const origin = motion.current.x
    const history: { x: number; t: number }[] = []
    let decided = false

    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY
      if (!decided) {
        if (Math.hypot(dx, dy) < 10) return
        if (Math.abs(dy) > Math.abs(dx)) {
          end()
          return
        }
        decided = true
        motion.current.dragging = true
        cancelAnimationFrame(frame.current)
        asideRef.current?.setPointerCapture(ev.pointerId)
      }
      let next = origin + dx
      if (next < 0) next = -rubberband(-next, sheetWidth)
      if (next > sheetWidth) next = sheetWidth + rubberband(next - sheetWidth, sheetWidth)
      motion.current.x = next
      history.push({ x: next, t: performance.now() })
      if (history.length > 6) history.shift()
      paint()
    }

    const up = () => {
      end()
      if (!decided) return
      motion.current.dragging = false
      const first = history[0]
      const last = history[history.length - 1]
      const dt = first && last ? (last.t - first.t) / 1000 : 0
      const velocity = dt > 0 && first && last ? (last.x - first.x) / dt : 0
      const projected = motion.current.x + project(velocity)
      const closing = projected > sheetWidth / 2
      motion.current.target = closing ? sheetWidth : 0
      motion.current.v = velocity
      momentum.current = true
      settle()
      setOpen(!closing)
    }

    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  if (!user) return null

  const items: { to: string; label: string; icon: IconName }[] = [
    { to: '/map', label: 'الخريطة', icon: 'map' },
    { to: '/reports', label: user.role === Role.ORGANIZATION ? 'البلاغات المعتمدة' : 'البلاغات', icon: 'list' },
  ]
  if (user.role !== Role.ORGANIZATION) items.push({ to: '/reports/new', label: 'بلاغ جديد', icon: 'plus' })
  if (user.role === Role.SUPERVISOR || user.role === Role.ORGANIZATION) items.push({ to: '/stats', label: 'الإحصاء', icon: 'chart' })
  if (user.role === Role.ORGANIZATION || user.role === Role.SUPERVISOR) items.push({ to: '/aid', label: 'المساعدات', icon: 'hand' })
  if (user.role === Role.SUPERVISOR) {
    items.push({ to: '/admin/repairs', label: 'المواد والأسعار', icon: 'tag' })
    items.push({ to: '/admin/users', label: 'المستخدمون', icon: 'users' }, { to: '/admin/organizations', label: 'المنظمات', icon: 'building' })
  }
  const initials = user.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join(' ')

  return (
    <div className="min-h-screen">
      <div className="chrome sticky top-0 z-40 flex items-center justify-between px-4 py-2.5 md:hidden">
        <div className="flex items-center gap-2.5">
          <BrandMark />
          <strong className="font-bold">سجل الأضرار</strong>
        </div>
        <button
          className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-white text-ink"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-controls="app-nav"
          aria-label="فتح القائمة"
        >
          <Icon name="menu" />
        </button>
      </div>
      <button
        ref={scrimRef}
        className="scrim fixed inset-0 z-30 bg-slate-900/40 opacity-0 md:hidden"
        style={{ pointerEvents: 'none' }}
        aria-label="إغلاق القائمة"
        aria-hidden={!open}
        tabIndex={open ? 0 : -1}
        onClick={() => setOpen(false)}
      />
      <aside
        id="app-nav"
        ref={asideRef}
        className="sidebar fixed inset-y-0 right-0 z-40 flex w-64 flex-col text-slate-100"
        style={{ transform: 'translate3d(256px,0,0)' }}
        onPointerDown={onGrab}
      >
        <div className="flex items-center gap-3 px-5 pb-6 pt-6">
          <BrandMark />
          <div>
            <p className="text-[1.05rem] font-bold leading-tight text-white">سجل الأضرار</p>
            <p className="text-[0.72rem] font-medium text-indigo-200/70">منصة التوثيق الميداني</p>
          </div>
        </div>
        <p className="px-6 pb-2 text-[0.68rem] font-semibold text-indigo-200/50">القائمة الرئيسية</p>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className="nav-link press"
              aria-current={
                (item.to === '/reports' ? pathname.startsWith('/reports') && pathname !== '/reports/new' : pathname.startsWith(item.to))
                  ? 'page'
                  : undefined
              }
              onClick={() => setOpen(false)}
            >
              <Icon name={item.icon} />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="m-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-gradient-to-br from-amber-300 to-amber-500 text-sm font-bold text-[#3b2a06]" aria-hidden>
              {initials}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{user.fullName}</p>
              <p className="truncate text-xs text-indigo-200/70">
                {roleLabel[user.role]}
                {user.organization ? ` · ${user.organization.name}` : ''}
              </p>
            </div>
          </div>
          <button
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-white/[0.06] px-3 py-2 text-sm font-medium text-indigo-100 hover:bg-white/10 hover:text-white"
            onClick={async () => {
              await logout()
              navigate('/login')
            }}
          >
            <Icon name="logout" />
            تسجيل الخروج
          </button>
        </div>
      </aside>
      <main className="px-4 py-6 md:mr-64 md:px-10 md:py-10">
        <div className="mx-auto max-w-6xl">
          <Outlet />
        </div>
      </main>
    </div>
  )
}

function BrandMark() {
  return (
    <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-gradient-to-br from-indigo-400 to-pine text-white shadow-[0_6px_16px_-4px_rgba(79,70,229,0.55)]" aria-hidden>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 10.5L12 3l9 7.5" />
        <path d="M5 9v11h14V9" />
        <path d="M10 20v-5l2-2 2 2v5" />
      </svg>
    </span>
  )
}

type IconName = 'map' | 'list' | 'plus' | 'chart' | 'hand' | 'tag' | 'users' | 'building' | 'logout' | 'menu'

const paths: Record<IconName, JSX.Element> = {
  map: (
    <>
      <path d="M9 4L3 6.5v13.5L9 17.5l6 2.5 6-2.5V4l-6 2.5L9 4z" />
      <path d="M9 4v13.5M15 6.5V20" />
    </>
  ),
  list: (
    <>
      <rect x="4" y="3.5" width="16" height="17" rx="2.5" />
      <path d="M8 8.5h8M8 12h8M8 15.5h5" />
    </>
  ),
  plus: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 8.5v7M8.5 12h7" />
    </>
  ),
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  hand: (
    <>
      <path d="M12 20s-7-4.35-7-10a4 4 0 0 1 7-2.65A4 4 0 0 1 19 10c0 5.65-7 10-7 10z" />
    </>
  ),
  tag: (
    <>
      <path d="M3 12V4h8l10 10-8 8L3 12z" />
      <circle cx="7.5" cy="8" r="1.2" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.8.7 3 2.4 3.5 5.2" />
    </>
  ),
  building: (
    <>
      <rect x="4" y="3" width="10" height="18" rx="1.5" />
      <path d="M14 9h5a1 1 0 0 1 1 1v11H14M7.5 7h3M7.5 11h3M7.5 15h3" />
    </>
  ),
  logout: (
    <>
      <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
      <path d="M10 16l-4-4 4-4M6 12h9" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h10" />,
}

function Icon({ name }: { name: IconName }) {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {paths[name]}
    </svg>
  )
}

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { inTelegramClient, showBackButton } from '../lib/tg'
import { art } from './art'
import { useApp } from '../lib/app'

/** Rect of an element marked with data-m, relative to the scene. */
export type Mark = { top: number; bottom: number; height: number }
export type Marks = (name: string) => Mark | null

const narrow = new Set(['float', 'happy', 'max', 'ny', 'dry', 'green', 'pink', 'blue', 'red', 'white'])
const second: Record<string, string> = { float: 'blink', hi: 'hi2' }

/**
 * Экран-озеро. `level` получает положения элементов с data-m и возвращает линию воды в px от верха сцены
 * (null — воды нет). Вода, бобр и цвет букв `.two` двигаются от одной переменной --y.
 */
export function Scene({
  level,
  bad,
  still,
  pet = 'float',
  side,
  standOn,
  splash,
  hop,
  dry,
  children,
}: {
  level: (m: Marks) => number | null
  bad?: boolean
  /** no easing while a finger drags the water */
  still?: boolean
  pet?: string
  side?: 'left'
  /** the beaver sits on this mark instead of floating (low water) */
  standOn?: string
  splash?: boolean
  /** the beaver jumps up when its picture changes */
  hop?: boolean
  /** the lake is empty: show its bottom starting at this mark */
  dry?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const col = useRef<HTMLDivElement>(null)
  const levelRef = useRef(level)
  levelRef.current = level
  const props = useRef({ standOn, dry })
  props.current = { standOn, dry }
  const [ready, setReady] = useState(false)

  const place = () => {
    const root = ref.current
    if (!root) return
    const base = root.getBoundingClientRect().top
    const mark: Marks = (name) => {
      const el = root.querySelector(`[data-m="${name}"]`)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { top: r.top - base, bottom: r.bottom - base, height: r.height }
    }
    const y = levelRef.current(mark)
    root.style.setProperty('--y', `${Math.round(y ?? root.clientHeight + 60)}px`)
    const { standOn: on, dry: d } = props.current
    if (on) root.style.setProperty('--stand', `${Math.round(mark(on)?.top ?? 0)}px`)
    if (d) root.style.setProperty('--dry', `${Math.round(root.clientHeight - (mark(d)?.top ?? 0))}px`)
    root.querySelectorAll<HTMLElement>('.two').forEach((el) => el.style.setProperty('--o', `${el.getBoundingClientRect().top - base}px`))
  }

  // Every render may move the marks: measure before paint.
  useLayoutEffect(place)
  useEffect(() => {
    const ro = new ResizeObserver(place)
    if (ref.current) ro.observe(ref.current)
    if (col.current) ro.observe(col.current)
    document.fonts?.ready.then(place)
    const t = requestAnimationFrame(() => setReady(true))
    return () => {
      ro.disconnect()
      cancelAnimationFrame(t)
    }
  }, [])

  const cls = ['lk-pet', narrow.has(pet) && 'narrow', side, standOn && 'on', pet === 'dry' && 'full', pet === 'hi' && 'wave', hop && 'hop'].filter(Boolean).join(' ')
  return (
    <div ref={ref} className={['lk', bad && 'bad', (still || !ready) && 'still'].filter(Boolean).join(' ')}>
      <div className="lk-hills" aria-hidden="true" />
      {dry && <div className="lk-dry" aria-hidden="true" style={{ height: 'calc(var(--dry, 200px) + 78px)' } as CSSProperties} />}
      <div className={cls} aria-hidden="true">
        <div>
          <span key={hop ? pet : ''}>
            <img src={art(pet)} alt="" />
            {second[pet] && <img src={art(second[pet])} alt="" />}
          </span>
        </div>
      </div>
      {!dry && (
        <div className="lk-water" aria-hidden="true">
          <i />
          <i />
        </div>
      )}
      {splash && <div className="lk-splash" aria-hidden="true" />}
      <main className="lk-col" ref={col}>
        {children}
      </main>
    </div>
  )
}

/** Top row: name of the shop or a back arrow (Telegram has its own back button), help on the right. */
export function Top({ back, help = true }: { back?: string | (() => void); help?: boolean }) {
  const nav = useNavigate()
  const { config, me } = useApp()
  const go = useRef<() => void>(() => {})
  go.current = () => (typeof back === 'function' ? back() : typeof back === 'string' ? nav(back) : undefined)
  const has = back !== undefined
  useEffect(() => (has ? showBackButton(() => go.current()) : undefined), [has])
  return (
    <header className="lk-top">
      {has && !inTelegramClient() ? (
        <button type="button" className="lk-back" onClick={() => go.current()} aria-label="Назад">
          <svg width="27" height="27" viewBox="0 0 9 9" fill="currentColor" aria-hidden="true" shapeRendering="crispEdges">
            <path d="M0 4h9v1H0zM1 3h2v1H1zM2 2h2v1H2zM3 1h2v1H3zM1 5h2v1H1zM2 6h2v1H2zM3 7h2v1H3z" />
          </svg>
        </button>
      ) : (
        <span className={has ? 'lk-brand slim' : 'lk-brand'}>{config.branding.title || config.shop_name}</span>
      )}
      <span className="lk-top-r">
        {!has && me?.customer.is_admin && (
          <Link to="/admin" className="lk-link">
            Админка
          </Link>
        )}
        {help && (
          <Link to="/support" className="lk-link">
            Помощь
          </Link>
        )}
      </span>
    </header>
  )
}

export function Btn({ to, dark, ...p }: { to?: string; dark?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const cls = dark ? 'lk-btn dark' : 'lk-btn'
  if (to) return <Link className={cls} to={to}>{p.children}</Link>
  return <button type="button" {...p} className={cls} />
}

/** A row drawn as a floating log. */
export function Log({ title, note, icon, to, href, onClick, right, disabled }: { title: ReactNode; note?: ReactNode; icon?: string; to?: string; href?: string; onClick?: (e: React.MouseEvent) => void; right?: ReactNode; disabled?: boolean }) {
  const inner = (
    <>
      {icon && <img src={art(icon)} alt="" />}
      <span className="t">
        <b>{title}</b>
        {note && <small>{note}</small>}
      </span>
      {right}
    </>
  )
  if (to) return <Link className="lk-log" to={to}>{inner}</Link>
  if (href) return <a className="lk-log" href={href} target="_blank" rel="noopener noreferrer" onClick={onClick}>{inner}</a>
  if (onClick) return <button type="button" className="lk-log" onClick={onClick} disabled={disabled}>{inner}</button>
  return <div className="lk-log">{inner}</div>
}

export function Huge({ children, mark = 'num' }: { children: string; mark?: string }) {
  const n = children.length
  return (
    <div data-m={mark} className={`huge two${n > 3 ? ' d4' : n > 2 ? ' d3' : ''}`}>
      {children}
    </div>
  )
}

/** Piecewise linear interpolation over [x, y] points sorted by x. */
export function interp(points: [number, number][], x: number): number {
  if (x <= points[0][0]) return points[0][1]
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i]
    const [x0, y0] = points[i - 1]
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
  }
  return points[points.length - 1][1]
}

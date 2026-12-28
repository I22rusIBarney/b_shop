import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type BuyResult, type CatalogPlan, type Subscription, post } from '../lib/api'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../lib/app'
import { periodLabel, rub, rubRound } from '../lib/format'
import { haptic } from '../lib/tg'
import { Sheet, useAction } from '../ui/kit'
import { followPayment, usePayMethod } from '../ui/pay'
import { art, newYear, plain } from './art'
import { bigDays, daysLeft, dayMonth } from './home'
import { AutoToggle, MethodLink } from './pay'
import { Btn, Huge, Scene, Top } from './scene'

const DAY = 86400000

const reach = () => (newYear() ? 'pullny' : 'pull')

/** Бобр реагирует на срок: на коротком торопится с будильником, на самом длинном празднует. */
function mood(i: number, n: number): string {
  const all = ['alarm', reach(), 'happy', 'party']
  return n < 2 ? 'happy' : all[Math.round((i / (n - 1)) * (all.length - 1))]
}

/** Выбор срока: клиент тянет бобра, вода поднимается, дни и цена меняются на ходу. */
export function Term({ plan, sub, back }: { plan: CatalogPlan; sub?: Subscription; back: () => void }) {
  const { config } = useApp()
  const nav = useNavigate()
  const pay = usePayMethod()
  const { busy, run } = useAction()
  const offers = useMemo(() => [...plan.offers].sort((a, b) => a.days - b.days), [plan.offers])
  const start = Math.max(0, offers.findIndex((o) => o.is_best))
  const [id, setID] = useState(offers[start]?.period_id || 0)
  const [drag, setDrag] = useState<number | null>(null) // 0..1 along the scale
  const [extra, setExtra] = useState(0)
  const [notice, setNotice] = useState(false)
  const scale = useRef<HTMLDivElement>(null)

  // Подпись выбранного срока приподнимаем над волной, если соседняя не близко.
  const [roomy, setRoomy] = useState(false)
  useLayoutEffect(() => setRoomy((scale.current?.clientHeight || 0) / Math.max(1, offers.length - 1) > 58))
  useEffect(() => {
    for (const a of ['alarm', 'happy', 'party', reach()]) new Image().src = art(a)
  }, [])

  // The price list may change while the page is open.
  useEffect(() => {
    if (offers.length && !offers.some((o) => o.period_id === id)) setID(offers[0].period_id)
  }, [offers, id])
  const i = Math.max(0, offers.findIndex((o) => o.period_id === id))
  const o = offers[i]
  if (!o) return null

  const n = offers.length
  const at = (k: number) => (n < 2 ? 0.5 : k / (n - 1))
  const near = (f: number) => (n < 2 ? 0 : Math.max(0, Math.min(n - 1, Math.round(f * (n - 1)))))
  const choose = (k: number) => {
    if (offers[k] && offers[k].period_id !== id) {
      haptic('light')
      setID(offers[k].period_id)
    }
  }

  const have = sub ? daysLeft(sub.expires_at) : 0
  const total = have + o.days
  // While dragging the number runs between the neighbouring terms.
  const shown = (() => {
    if (drag == null || n < 2) return total
    const f = Math.max(0, Math.min(1, drag)) * (n - 1)
    const a = offers[Math.floor(f)]
    const b = offers[Math.ceil(f)]
    return have + Math.round(a.days + (b.days - a.days) * (f - Math.floor(f)))
  })()

  const slider = !sub && plan.extra_devices_allowed && plan.device_limit > 0
  const maxExtra = plan.max_extra_devices > 0 ? plan.max_extra_devices : 20
  const dim = config.days_in_month || 31
  const extraBase = slider ? Math.floor((plan.extra_device_price * extra * o.days) / dim) : 0
  const price = o.price + Math.round(extraBase * (1 - (plan.discount_percent || 0) / 100))
  const save = o.full_price - o.price
  const dearest = offers[0].per_month
  const month =
    Math.round(o.per_month / 100) < Math.round(dearest / 100)
      ? `${rubRound(o.per_month)} в месяц вместо ${rubRound(dearest)}`
      : offers.some((x) => x.per_month < dearest)
        ? 'Чем дольше срок, тем дешевле месяц'
        : ''
  const f = drag ?? at(i)

  // Тянуть можно за любое место сцены: вода идёт за пальцем, срок защёлкивается на ближайшем.
  const touch = useRef<{ y: number; i: number; moved: boolean } | null>(null)
  const swipe = {
    onPointerDown: (e: React.PointerEvent) => {
      if (n > 1 && e.isPrimary && e.button === 0) touch.current = { y: e.clientY, i, moved: false }
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const t = touch.current
      if (!t || !scale.current || !e.isPrimary) return
      const up = t.y - e.clientY
      if (!t.moved) {
        if (Math.abs(up) < 7) return // это нажатие на срок, а не жест
        t.moved = true
        e.currentTarget.setPointerCapture(e.pointerId)
      }
      const p = Math.max(-0.08, Math.min(1.05, at(t.i) + up / scale.current.clientHeight))
      setDrag(p)
      choose(near(p))
    },
    onPointerUp: (e: React.PointerEvent) => {
      const t = touch.current
      touch.current = null
      if (!t?.moved) return
      setDrag(null)
      // Короткий взмах тоже переключает на соседний срок.
      const up = t.y - e.clientY
      if (i === t.i && Math.abs(up) > 20) choose(i + Math.sign(up))
    },
    onPointerCancel: () => {
      touch.current = null
      setDrag(null)
    },
  }

  const checkout = () =>
    run(async () => {
      const res = await post<BuyResult>('/api/payments', {
        plan_id: plan.id,
        period_id: o.period_id,
        subscription_id: sub?.id || 0,
        extra_devices: slider ? extra : 0,
        method: pay.method,
        save_card: config.save_card && pay.save,
        notice_ack: true,
      })
      followPayment(res, nav, '/?paid=1')
    })

  return (
    <Scene
      still={drag != null}
      side="left"
      pet={drag != null ? reach() : mood(i, n)}
      hop={drag == null}
      splash={drag == null && n > 1 && i === n - 1}
      level={(m) => {
        const s = m('scale')!
        return s.bottom - f * s.height
      }}
    >
      <Top back={back} help={false} />
      <div className="lk-drag" {...swipe}>
      <div className="tight"><Huge>{bigDays(shown)[0]}</Huge></div>
      <div className="two unit">{bigDays(shown)[1]}</div>
      <div className="two sub">
        до {dayMonth(new Date(Math.max(Date.now(), sub ? new Date(sub.expires_at).getTime() : 0) + o.days * DAY))} · {plain(plan.name)}
      </div>

      <div className="lk-scale" data-m="scale" ref={scale}>
        {(drag != null || i < n - 1) && (
          <svg className="lk-arrow" style={{ bottom: `${f * 100}%` }} width="36" height="46" viewBox="0 0 42 54" fill="var(--cream)" aria-hidden="true" shapeRendering="crispEdges">
            <path d="M18 0h6v6h6v6h6v6h6v6h-6v-6h-6v-6h-6V6h-6v6h-6v6H6v6H0v-6h6v-6h6V6h6zM18 24h6v6h6v6h6v6h6v6h-6v-6h-6v-6h-6v-6h-6v6h-6v6H6v6H0v-6h6v-6h6v-6h6z" />
          </svg>
        )}
        <div role="radiogroup" aria-label="Срок">
          {offers.map((x, k) => (
            <button
              key={x.period_id}
              type="button"
              role="radio"
              aria-checked={k === i}
              className={`lk-tick${k === i ? ' on' : at(k) < f ? ' low' : ''}`}
              style={{ bottom: `${at(k) * 100}%`, marginBottom: k === i && roomy ? 10 : undefined }}
              onClick={() => choose(k)}
            >
              {periodLabel(x.unit, x.amount)}
            </button>
          ))}
        </div>
      </div>
      </div>

      <div className="under" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 4 }}>
        {slider && (
          <div className="lk-row">
            <span>
              Устройства{extra ? `, +${rubRound((plan.extra_device_price * extra))} в месяц` : `, ещё одно ${rubRound(plan.extra_device_price)} в месяц`}
            </span>
            <span className="lk-step">
              <button type="button" aria-label="Меньше" disabled={extra === 0} onClick={() => setExtra(extra - 1)}>
                −
              </button>
              <output>{plan.device_limit + extra}</output>
              <button type="button" aria-label="Больше" disabled={extra >= maxExtra} onClick={() => setExtra(extra + 1)}>
                +
              </button>
            </span>
          </div>
        )}
        {price > 0 && !!pay.method && <AutoToggle pay={pay} />}
        {plan.promo_code && (
          <div>
            Скидка {plan.discount_percent}% по промокоду {plan.promo_code}
          </div>
        )}
        {month && <div style={{ fontWeight: 600 }}>{month}</div>}
        <div className="lk-row">
          <span className="lk-price">
            {rub(price)}
            {o.base_price > o.price ? <s>{rub(o.base_price)}</s> : save > 0 && <small>выгода {rubRound(save)}</small>}
          </span>
          {price > 0 && !!pay.method && <MethodLink pay={pay} autopay />}
        </div>
        <Btn dark disabled={busy || (price > 0 && !pay.method)} onClick={() => (plan.notice?.trim() ? setNotice(true) : checkout())}>
          {price === 0 ? 'Получить бесплатно' : pay.method ? 'Оплатить' : 'Оплата временно недоступна'}
        </Btn>
      </div>

      <Sheet open={notice} onClose={() => setNotice(false)} title="Важно знать">
        <p style={{ whiteSpace: 'pre-line' }}>{plan.notice}</p>
        <button className="btn block" style={{ marginTop: 18 }} disabled={busy} onClick={checkout}>
          Понятно, оплатить
        </button>
      </Sheet>
    </Scene>
  )
}

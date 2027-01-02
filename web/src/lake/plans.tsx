import { LakeError } from './error'
import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { get, post, type BuyResult, type CatalogPlan, type ChangeInfo, type ChangeQuote, type Gift, type Subscription } from '../lib/api'
import { useApp } from '../lib/app'
import { periodLabel, plural, rub, rubRound } from '../lib/format'
import { haptic, openLink } from '../lib/tg'
import { ErrorBox, PageLoader, Sheet, copy, useAction, useLoad, usePolling, useToast } from '../ui/kit'
import { followPayment, usePayMethod } from '../ui/pay'
import Buy from '../pages/Buy'
import { giftLink } from '../pages/Gifts'
import { art, monthly, plain } from './art'
import { days } from './home'
import { MethodLink } from './pay'
import { Btn, Huge, Scene, Top, type Marks } from './scene'
import { Term } from './term'
import { Deep } from './shell'

const devs = (n: number) => (n > 0 ? plural(n, 'устройство', 'устройства', 'устройств') : 'устройств без лимита')
const num = (n: number) => (n > 0 ? String(n) : '∞')
const traffic = (gb: number) => (gb > 0 ? `${gb} ГБ в месяц` : 'Трафик без ограничений')

export interface TileItem {
  id: number
  name: string
  n: number
  pic: string
}

export function Tiles({ items, value, onPick }: { items: TileItem[]; value: number; onPick: (id: number) => void }) {
  // Выбранный тариф может стоять за краем ленты.
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('.on')
    if (row.current && on) row.current.scrollLeft = on.offsetLeft - (row.current.clientWidth - on.offsetWidth) / 2
  }, [])
  return (
    <div className="lk-tiles" role="radiogroup" aria-label="Тариф" ref={row}>
      {items.map((x) => (
        <button
          key={x.id}
          type="button"
          role="radio"
          aria-checked={x.id === value}
          aria-label={x.name}
          className={x.id === value ? 'lk-tile on' : 'lk-tile'}
          onClick={(e) => {
            haptic('light')
            e.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest' })
            onPick(x.id)
          }}
        >
          <span>
            <img src={art(x.pic)} alt="" />
          </span>
          {num(x.n)}
        </button>
      ))}
    </div>
  )
}

/** Чем дороже тариф, тем выше вода: от строки под описанием до середины цифры. */
function levelByPrice(m: Marks, price: number, prices: number[]): number {
  const sorted = [...new Set(prices)].sort((a, b) => a - b)
  const f = sorted.length < 2 ? 0.5 : sorted.indexOf(price) / (sorted.length - 1)
  const n = m('num')!
  const note = m('note')!
  const low = m('tiles')!.top - 26
  const under = Math.min(low, note.bottom + (innerWidth < 370 ? 112 : 26))
  const over = m('unit')!.top - 10
  if (f <= 0.25) return f === 0 ? low : (low + under) / 2
  return over - ((f - 0.3) / 0.7) * (over - n.top - n.height * 0.45)
}

/** /buy — покупка, продление, подарок и покупка другому (старые параметры ссылки работают). */
export default function LakeBuy() {
  const [params] = useSearchParams()
  const nav = useNavigate()
  const { me } = useApp()
  const subID = Number(params.get('sub')) || 0
  const fixed = Number(params.get('plan')) || 0
  const other = !!params.get('to')
  const gift = params.get('gift') === '1'
  const catalog = useLoad(() => get<CatalogPlan[]>('/api/plans'))
  const subs = useLoad(() => (subID ? get<Subscription[]>('/api/subscriptions') : Promise.resolve([])), [subID])
  usePolling(catalog.refresh, 60000)
  const [pick, setPick] = useState(0)
  const [term, setTerm] = useState(false)
  const [info, setInfo] = useState(false)

  if (other) return <Deep back="/profile"><Buy /></Deep>
  if ((catalog.loading && !catalog.data) || (subs.loading && !subs.data)) return <PageLoader />
  if (catalog.error && !catalog.data) return <LakeError text={catalog.error} retry={catalog.reload} back="/" />
  const plans = catalog.data || []
  const sub = subs.data?.find((s) => s.id === subID)
  const own = plans.find((p) => p.id === fixed)
  if (own && !gift) return <Term plan={own} sub={sub} back={() => nav(-1)} />
  if (!plans.length)
    return (
      <Scene level={(m) => m('acts')!.top - 40}>
        <Top back="/" />
        <h1 className="two">Тарифов пока нет</h1>
        <p className="two lead" style={{ marginTop: 14 }}>Загляните чуть позже или напишите нам.</p>
        <div className="lk-push" />
        <div data-m="acts"><Btn to="/support">Написать</Btn></div>
      </Scene>
    )
  const plan = plans.find((p) => p.id === pick) || plans.find((p) => p.is_default) || plans[0]
  if (gift) return <GiftBuy plans={plans} plan={plan} onPick={setPick} />
  if (term) return <Term plan={plan} sub={sub} back={() => setTerm(false)} />

  const prices = plans.map(monthly)
  const price = monthly(plan)
  const pic = (p: CatalogPlan) => p.art || 'float'
  return (
    <Scene pet={pic(plan)} level={(m) => levelByPrice(m, price, prices)}>
      <Top back={() => nav(-1)} />
      <h1 className="two">{plain(plan.name)}</h1>
      <div className="two sub">
        {rubRound(price)} в месяц{plan.discount_percent > 0 ? `, скидка ${plan.discount_percent}% уже внутри` : ''}
      </div>
      <Huge>{num(plan.device_limit)}</Huge>
      <div className="two unit" data-m="unit">{devs(plan.device_limit)}</div>
      <div className="two sub" data-m="note">
        {plan.is_hidden ? `Открыт для вас. ${traffic(plan.traffic_limit_gb)}` : traffic(plan.traffic_limit_gb)}
      </div>
      {(plan.description || plan.features.length > 0 || plan.notice) && (
        <button type="button" className="lk-link two" style={{ alignSelf: 'flex-start' }} onClick={() => setInfo(true)}>
          Что входит
        </button>
      )}
      <div className="lk-push" style={{ minHeight: 48 }} />
      <div data-m="tiles" style={{ marginBottom: 16 }}>
        {me?.invitation && (
          <p className="under" style={{ marginBottom: 8, fontWeight: 600 }}>
            {me.invitation.from} дарит вам {days(me.invitation.days)} к первой оплате
          </p>
        )}
        <Tiles items={plans.map((p) => ({ id: p.id, name: p.name, n: p.device_limit, pic: pic(p) }))} value={plan.id} onPick={setPick} />
      </div>
      <Btn onClick={() => setTerm(true)}>Выбрать срок</Btn>

      <Sheet open={info} onClose={() => setInfo(false)} title={plain(plan.name)}>
        <PlanText p={plan} />
      </Sheet>
    </Scene>
  )
}

function PlanText({ p }: { p: { description: string; features: string[]; notice?: string } }) {
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {p.description && <p style={{ whiteSpace: 'pre-line' }}>{p.description}</p>}
      {p.features?.length > 0 && (
        <ul style={{ margin: 0, paddingLeft: 20 }}>
          {p.features.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
      {p.notice?.trim() && <p style={{ whiteSpace: 'pre-line' }}><b>Важно знать.</b> {p.notice}</p>}
    </div>
  )
}

function GiftBuy({ plans, plan, onPick }: { plans: CatalogPlan[]; plan: CatalogPlan; onPick: (id: number) => void }) {
  const nav = useNavigate()
  const pay = usePayMethod()
  const { busy, run } = useAction()
  const [months, setMonths] = useState(0)
  const [notice, setNotice] = useState(false)
  // Hidden plans are opened for one person: they are not for gifts.
  const list = plans.filter((p) => !p.is_hidden)
  const cur = plan.is_hidden ? list[0] : plan
  if (!cur) return <Navigate to="/" replace />
  const offers = [...cur.offers].sort((a, b) => a.days - b.days)
  const o = offers.find((x) => x.days === months) || offers.find((x) => x.is_best) || offers[0]
  const i = offers.indexOf(o)
  const label = periodLabel(o.unit, o.amount)
  const big = o.unit === 'month' && o.amount === 12 ? '12' : String(o.amount)
  const unit = o.unit === 'month' ? plural(o.amount, 'месяц', 'месяца', 'месяцев') : label.replace(/^\d+ /, '')

  const buy = () =>
    run(async () => {
      const res = await post<BuyResult>('/api/gifts', { recipient: '', plan_id: cur.id, period_id: o.period_id, method: pay.method, notice_ack: true })
      followPayment(res, nav, '/gift-ready')
    })

  return (
    <Scene
      pet="gift"
      level={(m) => {
        const n = m('num')!
        const low = m('tiles')!.top - 26
        const over = m('unit')!.top - 10
        const f = offers.length < 2 ? 0.5 : i / (offers.length - 1)
        return f < 0.5 ? low : over - (f - 0.5) * 2 * (over - n.top - n.height * 0.4)
      }}
    >
      <Top back={() => nav(-1)} />
      <h1 className="two">В подарок</h1>
      <div className="two sub">
        {plain(cur.name)}, {cur.device_limit > 0 ? cur.device_limit : ''} {devs(cur.device_limit)}
      </div>
      <Huge>{big}</Huge>
      <div className="two unit" data-m="unit">{unit}</div>
      <div className="lk-push" style={{ minHeight: 84 }} />
      <div data-m="tiles" style={{ display: 'grid', gap: 6, marginBottom: 10 }}>
        <Tiles items={list.map((p) => ({ id: p.id, name: p.name, n: p.device_limit, pic: p.art || 'float' }))} value={cur.id} onPick={onPick} />
        <div className="lk-tiles" role="radiogroup" aria-label="Срок">
          {offers.map((x) => (
            <button key={x.period_id} type="button" role="radio" aria-checked={x === o} className={x === o ? 'lk-tile text on' : 'lk-tile text'} onClick={() => setMonths(x.days)}>
              {x.unit === 'month' ? (x.amount === 12 ? 'Год' : `${x.amount} мес`) : periodLabel(x.unit, x.amount)}
            </button>
          ))}
        </div>
      </div>
      <div className="lk-row" style={{ marginBottom: 8 }}>
        <span className="lk-price">{rub(o.price)}</span>
        <MethodLink pay={pay} autopay={false} />
      </div>
      <Btn disabled={busy || !pay.method} onClick={() => (cur.notice?.trim() ? setNotice(true) : buy())}>
        Оплатить подарок
      </Btn>
      <Sheet open={notice} onClose={() => setNotice(false)} title="Важно знать">
        <p style={{ whiteSpace: 'pre-line' }}>{cur.notice}</p>
        <button className="btn block" style={{ marginTop: 18 }} disabled={busy} onClick={buy}>
          Понятно, оплатить
        </button>
      </Sheet>
    </Scene>
  )
}

/** After a gift is paid: the newest unused gift with its link. */
export function GiftReady() {
  const toast = useToast()
  const list = useLoad(() => get<Gift[]>('/api/gifts'))
  const g = (list.data || []).filter((x) => x.status === 'ready').sort((a, b) => b.id - a.id)[0]
  if (list.loading && !list.data) return <PageLoader />
  if (!g) return <Navigate to="/gifts" replace />
  const text = `Дарю подписку ${g.title}! Код: ${g.code}`
  return (
    <Scene pet="gift" splash level={(m) => m('code')!.top - 54}>
      <Top back="/profile" />
      <h1 className="two">Подарок готов</h1>
      <p className="two lead" style={{ marginTop: 14 }}>
        {plain(g.title)}, {days(g.days)}. Дни начнутся, когда друг примет подарок по ссылке.
      </p>
      <div className="lk-push" style={{ flexGrow: 0.4, minHeight: 150 }} />
      <div data-m="code" className="under">
        Код подарка
        <div className="lk-price" style={{ fontSize: 'clamp(20px, 6.4vw, 28px)' }}>{g.code}</div>
      </div>
      <div className="lk-push" />
      <div className="lk-acts">
        <Btn onClick={() => openLink(`https://t.me/share/url?url=${encodeURIComponent(giftLink(g.code))}&text=${encodeURIComponent(text)}`)}>Отправить другу в Telegram</Btn>
        <Btn dark onClick={async () => (await copy(giftLink(g.code))) && toast('Ссылка скопирована')}>
          Скопировать ссылку
        </Btn>
      </div>
    </Scene>
  )
}

/** /change/:id — смена тарифа. Все суммы и дни считает сервер. */
export function LakeChange() {
  const { id } = useParams()
  const nav = useNavigate()
  const data = useLoad(() => get<ChangeInfo>(`/api/subscriptions/${id}/change`), [id])
  const pay = usePayMethod()
  const { busy, run } = useAction()
  const [pick, setPick] = useState(0)
  const [ask, setAsk] = useState<ChangeQuote | null>(null)
  usePolling(data.refresh, 60000)
  useEffect(() => setAsk(null), [pick])

  if (data.loading && !data.data) return <PageLoader />
  if (!data.data)
    return (
      <Deep back="/">
        <ErrorBox text={data.error} retry={data.reload} />
      </Deep>
    )
  const d = data.data
  type Row = { id: number; name: string; n: number; gb: number; price: number; art: string; quotes: ChangeQuote[]; stop: string; mine: boolean; description: string; features: string[] }
  const rows: Row[] = [
    { id: d.plan_id, name: d.plan_name, n: d.device_limit, gb: d.traffic_limit_gb, price: d.price_per_month, art: d.art, quotes: [], stop: '', mine: true, description: '', features: [] },
    ...d.targets.map((t) => ({ id: t.plan_id, name: t.name, n: t.device_limit, gb: t.traffic_limit_gb, price: t.price_per_month, art: t.art, quotes: t.quotes || [], stop: t.unavailable || '', mine: false, description: t.description, features: t.features || [] })),
  ].sort((a, b) => a.price - b.price)
  const prices = rows.map((r) => r.price)
  const cur = rows.find((r) => r.id === (pick || d.plan_id)) || rows[0]
  const pic = (r: Row) => r.art || 'float'
  const up = cur.quotes.find((q) => q.mode === 'upgrade')
  const free = cur.quotes.find((q) => q.mode !== 'upgrade')
  const stop = cur.stop || (!cur.mine ? d.blocked : '')

  const submit = (q: ChangeQuote) =>
    run(async () => {
      const res = await post<BuyResult>(`/api/subscriptions/${id}/change`, { plan_id: cur.id, mode: q.mode, method: pay.method, save_card: false })
      followPayment(res, nav, '/?paid=1')
    })

  return (
    <Scene pet={pic(cur)} level={(m) => levelByPrice(m, cur.price, prices)}>
      <Top back="/" />
      <h1 className="two">{plain(cur.name)}</h1>
      <div className="two sub">{rubRound(cur.price)} в месяц</div>
      <Huge>{num(cur.n)}</Huge>
      <div className="two unit" data-m="unit">{devs(cur.n)}</div>
      <div className="two sub" data-m="note">
        {cur.mine ? `Ваш тариф, осталось ${days(d.days_left)}` : stop ? stop[0].toUpperCase() + stop.slice(1) : traffic(cur.gb)}
      </div>
      <div className="lk-push" style={{ minHeight: 48 }} />
      <div data-m="tiles" style={{ marginBottom: 16 }}>
        <Tiles items={rows.map((r) => ({ id: r.id, name: r.name, n: r.n, pic: pic(r) }))} value={cur.id} onPick={setPick} />
      </div>
      <div className="lk-acts">
        {cur.mine ? (
          <>
            <Btn to={`/buy?sub=${id}&plan=${d.plan_id}`}>Продлить этот тариф</Btn>
            <Btn dark to="/">На главную</Btn>
          </>
        ) : stop ? null : (
          <>
            {free && (
              <Btn disabled={busy} onClick={() => setAsk(free)}>
                Перейти, станет {days(free.days_after)}
              </Btn>
            )}
            {up && (
              <Btn dark={!!free} disabled={busy} onClick={() => setAsk(up)}>
                Оставить {days(up.days_after)} за {rub(up.amount)}
              </Btn>
            )}
          </>
        )}
      </div>

      <Sheet open={!!ask} onClose={() => setAsk(null)} title={`Перейти на «${plain(cur.name)}»?`}>
        {ask && (
          <div style={{ display: 'grid', gap: 14 }}>
            <p>
              {ask.mode === 'upgrade'
                ? `Срок не изменится: останется ${days(ask.days_after)}. Доплата ${rub(ask.amount)}.`
                : `Сейчас осталось ${days(ask.days_before)}, на новом тарифе будет ${days(ask.days_after)}. Платить не нужно.`}
              {d.penalty > 0 && ` Комиссия за смену ${d.penalty}% уже учтена.`}
            </p>
            <PlanText p={cur} />
            {ask.mode === 'upgrade' && (
              <div className="spread">
                <span>Оплата</span>
                <MethodLink pay={pay} autopay={false} />
              </div>
            )}
            <button className="btn block" disabled={busy || (ask.mode === 'upgrade' && !pay.method)} onClick={() => submit(ask)}>
              {ask.mode === 'upgrade' ? `Оплатить ${rub(ask.amount)}` : 'Перейти'}
            </button>
          </div>
        )}
      </Sheet>
    </Scene>
  )
}

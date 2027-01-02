import { LakeError } from './error'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { get, post, type Subscription } from '../lib/api'
import { useApp } from '../lib/app'
import { useBadges } from '../lib/badges'
import { bytes, plural } from '../lib/format'
import { haptic } from '../lib/tg'
import { PageLoader, Sheet, useAction, useLoad, usePolling } from '../ui/kit'
import { CabinetBanners } from '../ui/banners'
import { TrafficSheet } from '../pages/Traffic'
import { newYear, plain } from './art'
import { Btn, Huge, Scene, Top, interp, type Marks } from './scene'

export const dayMonth = (d: Date) =>
  d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }).replace(' г.', '')

/** Days left, rounded like on the server (plan change shows the same number); 0 only when it has really ended. */
export const daysLeft = (iso: string) => {
  const h = (new Date(iso).getTime() - Date.now()) / 3600000
  return h <= 0 ? 0 : Math.max(1, Math.floor((h + 12) / 24))
}

const LONG = 1100 // дальше трёх лет дни читаются хуже, чем годы

/** «42 дня», а для подписок на много лет — «33 года». */
export const days = (n: number) => (n > LONG ? years(n).join(' ') : `${n} ${plural(n, 'день', 'дня', 'дней')}`)
const years = (n: number): [string, string] => {
  const y = Math.floor(n / 365.25)
  return [String(y), plural(y, 'год', 'года', 'лет')]
}
/** Крупная цифра и слово под ней. */
export const bigDays = (n: number): [string, string] => (n > LONG ? years(n) : [String(n), plural(n, 'день', 'дня', 'дней')])

const subName = (s: Subscription) => plain(s.plan_name || s.title || 'Подписка')

/** Уровень воды по дням: месяц стоит под цифрой, три месяца режут её пополам, год закрывает целиком. */
function waterFor(days: number, m: Marks): number {
  const num = m('num')!
  const unit = m('unit')!
  const acts = m('acts')!
  const nav = m('nav')!
  let y = interp(
    [
      [1, nav.top - 8],
      [7, acts.top + acts.height * 0.55],
      [30, unit.top - 10],
      [90, num.top + num.height * 0.55],
      [180, num.top + num.height * 0.3],
      [365, num.top - 46],
      [900, num.top - 80],
    ],
    days,
  )
  // Бобр не должен прятаться за баннером: опускаем воду к цифре.
  const ban = m('ban')
  if (ban && ban.height > 0 && y < ban.bottom + 98) y = Math.max(ban.bottom + 98, num.top + num.height * 0.3)
  // Не резать водой подписи под цифрой.
  const text = m('till')!
  return y > unit.top - 10 && y < text.bottom + 28 ? unit.top - 10 : y
}

export default function LakeHome() {
  const { me, config, refreshMe } = useApp()
  const badges = useBadges()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const subs = useLoad(() => get<Subscription[]>('/api/subscriptions'))
  const [pick, setPick] = useState<number | null>(null)
  const [pickOpen, setPickOpen] = useState(false)
  const [traffic, setTraffic] = useState(false)
  const [paid] = useState(() => params.get('paid') === '1')
  const { busy, run } = useAction()
  // Prices, plans and days may change in the admin while the cabinet is open.
  usePolling(subs.refresh, 60000)

  const trial = () =>
    run(async () => {
      await post('/api/trial')
      haptic('success')
      const list = await get<Subscription[]>('/api/subscriptions')
      await refreshMe()
      if (list[0]) nav(`/install/${list[0].id}?new=1`, { replace: true })
      else subs.reload()
    })

  useEffect(() => {
    if (params.get('trial') === '1' && me?.trial_available) trial()
    if (params.size) setParams({}, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (subs.loading && !subs.data) return <PageLoader />
  if (subs.error && !subs.data) return <LakeError text={subs.error} retry={subs.reload} />
  const list = [...(subs.data || [])].sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
  const sub = list.find((s) => s.id === pick) || list[0]

  if (!sub) {
    const days = config.trial.days
    const canTry = !!me?.trial_available && days > 0
    return (
      <Scene pet="hi" level={(m) => m('acts')!.top - 44}>
        <Top />
        <div className="lk-push" style={{ flexGrow: 0.5 }} />
        <h1 className="two" style={{ fontSize: 'clamp(34px, 12vw, 46px)' }}>
          Интернет без преград
        </h1>
        <p className="two lead" style={{ marginTop: 16 }}>
          {canTry ? `Первые ${days} ${plural(days, 'день', 'дня', 'дней')} бесплатно. Карта не нужна.` : 'Выберите тариф, подключение займёт пару минут.'}
        </p>
        <div className="lk-push" style={{ minHeight: 160 }} />
        <div className="lk-acts" data-m="acts">
          {canTry && (
            <Btn disabled={busy} onClick={trial}>
              Попробовать бесплатно
            </Btn>
          )}
          <Btn dark={canTry} to="/buy">
            {canTry ? 'Посмотреть тарифы' : 'Выбрать тариф'}
          </Btn>
          <Link className="lk-link under" style={{ alignSelf: 'center' }} to="/profile">
            Промокод и другое
          </Link>
        </div>
      </Scene>
    )
  }

  const left = daysLeft(sub.expires_at)
  const isTrial = sub.kind === 'trial'
  const over = left === 0
  const low = left < 8 && !isTrial
  const limit = sub.traffic_limit_bytes
  const renew = sub.kind === 'paid' && sub.plan_id ? `/buy?sub=${sub.id}&plan=${sub.plan_id}` : `/buy?sub=${sub.id}`
  const canRenew = !(sub.kind === 'paid' && !!sub.plan_id && !sub.can_renew)
  const till = new Date(sub.expires_at)
  const pet = over ? 'dry' : low ? 'alarm' : paid ? 'happy' : newYear() ? 'ny' : 'float'

  return (
    <Scene
      bad={low || over}
      pet={pet}
      dry={over ? 'acts' : undefined}
      standOn={over || left < 8 ? 'acts' : undefined}
      splash={paid}
      level={(m) => (over ? null : waterFor(left, m))}
    >
      <Top />
      {list.length > 1 && (
        <button type="button" className="lk-link lk-pick" onClick={() => setPickOpen(true)}>
          {subName(sub)}, ещё {list.length - 1}
        </button>
      )}
      <div data-m="ban">
        <CabinetBanners />
      </div>
      {paid && (
        <div className="lk-note" role="status" style={{ marginTop: 10 }}>
          Оплачено, спасибо
        </div>
      )}
      <div className="lk-push" />
      <div className="two lead">{over ? 'Подписка закончилась' : isTrial ? 'Пробный доступ, осталось' : left <= LONG ? plural(left, 'Остался', 'Осталось', 'Осталось') : 'Осталось'}</div>
      <Huge>{bigDays(left)[0]}</Huge>
      <div className="two unit" data-m="unit">
        {bigDays(left)[1]}
      </div>
      <div className="two sub" data-m="till" style={over ? { maxWidth: '64%' } : undefined}>
        {over ? 'После оплаты всё включится само, настраивать заново не нужно.' : `до ${dayMonth(till)}${isTrial || low ? '' : ` · ${subName(sub)}`}`}
        {low && !over && (
          <>
            <br />
            {subName(sub)}
          </>
        )}
        {limit > 0 && !over && (
          <>
            <br />
            Трафик: {bytes(sub.used_traffic_bytes)} из {bytes(limit)}
          </>
        )}
      </div>
      {limit > 0 && !over && (sub.traffic_topup || sub.can_reset_traffic) && (
        <button type="button" className="lk-link two" style={{ alignSelf: 'flex-start' }} onClick={() => setTraffic(true)}>
          Добавить трафик
        </button>
      )}
      <div className="lk-push" style={{ flexGrow: 0.45, minHeight: left < 8 ? 96 : 26 }} />
      <div className="lk-acts" data-m="acts">
        {over || low ? (
          <Btn disabled={!canRenew} onClick={() => nav(renew)}>
            {over ? 'Включить снова' : 'Продлить'}
          </Btn>
        ) : (
          <>
            <Btn to={`/install/${sub.id}`}>Подключить устройство</Btn>
            {(canRenew || isTrial) && (
              <Btn dark onClick={() => nav(renew)}>
                {isTrial ? 'Выбрать тариф' : 'Продлить'}
              </Btn>
            )}
          </>
        )}
        {low && !over && (
          <Btn dark to={`/install/${sub.id}`}>
            Подключить устройство
          </Btn>
        )}
      </div>
      <nav className="lk-nav" data-m="nav" aria-label="Разделы" style={over ? { color: 'var(--cream)' } : undefined}>
        <Link to={`/devices/${sub.id}`} style={over ? { color: 'inherit' } : undefined}>
          Устройства
        </Link>
        <Link to={sub.can_change_plan && sub.kind === 'paid' ? `/change/${sub.id}` : renew} style={over ? { color: 'inherit' } : undefined}>
          Тариф
        </Link>
        <Link to="/profile" style={over ? { color: 'inherit' } : undefined}>
          Ещё
          {badges.news + badges.tickets > 0 && <span className="lk-dot">{badges.news + badges.tickets}</span>}
        </Link>
      </nav>

      <Sheet open={pickOpen} onClose={() => setPickOpen(false)} title="Ваши подписки">
        <div className="lk-logs">
          {list.map((s) => (
            <button
              key={s.id}
              type="button"
              className="lk-log"
              onClick={() => {
                setPick(s.id)
                setPickOpen(false)
              }}
            >
              <span className="t">
                <b>{subName(s)}</b>
                <small>
                  {daysLeft(s.expires_at) ? `до ${dayMonth(new Date(s.expires_at))}` : 'закончилась'}
                  {s.id === sub.id ? ', открыта' : ''}
                </small>
              </span>
            </button>
          ))}
        </div>
        <Link className="btn block" style={{ marginTop: 16 }} to="/buy">
          Новая подписка
        </Link>
      </Sheet>
      {limit > 0 && <TrafficSheet sub={sub} open={traffic} onClose={() => setTraffic(false)} />}
    </Scene>
  )
}

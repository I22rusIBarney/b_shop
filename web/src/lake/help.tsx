import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { get, post, type Paged, type Payment, type Subscription, type SupportConfig, type Ticket } from '../lib/api'
import { useApp } from '../lib/app'
import { openLink } from '../lib/tg'
import { Composer } from '../ui/chat'
import { PageLoader, useLoad, usePolling } from '../ui/kit'
import { daysLeft } from './home'
import { Btn, Log, Scene, Top } from './scene'

type Case = '' | 'off' | 'slow' | 'pay' | 'write'
interface Loc {
  name: string
  online: boolean
}

const Tick = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" shapeRendering="crispEdges">
    <path d="M18 3h3v6h-3v3h-3v3h-3v3H9v3H6v-3H3v-6h3v3h3v-3h3V9h3V6h3z" />
  </svg>
)

/** Помощь: четыре ситуации. Галочки ставим только за то, что действительно проверили. */
export default function LakeHelp() {
  const { me, config } = useApp()
  const nav = useNavigate()
  const [at, setAt] = useState<Case>('')
  const cfg = useLoad(() => get<SupportConfig>('/api/support/config'))
  const subs = useLoad(() => get<Subscription[]>('/api/subscriptions'))
  const tickets = useLoad(() => get<Ticket[]>('/api/tickets'))
  const pays = useLoad(() => get<Paged<Payment>>('/api/payments'))
  const nodes = useLoad(() => (me?.locations ? get<Loc[]>('/api/locations').catch(() => []) : Promise.resolve([])), [me?.locations])
  usePolling(tickets.refresh, 15000)
  useEffect(() => {
    window.scrollTo(0, 0) // returns a promise in new browsers: must not become the cleanup
  }, [at])
  if (cfg.loading && !cfg.data) return <PageLoader />

  const enabled = !!cfg.data?.enabled
  const contact = config.links.find((l) => l.kind === 'support')
  const human = () => (enabled ? setAt('write') : contact ? openLink(contact.url) : nav('/faq'))
  const open = (tickets.data || []).filter((t) => t.status !== 'closed')
  const down = Array.isArray(nodes.data) ? nodes.data.filter((n) => !n.online) : []
  const up = Array.isArray(nodes.data) ? nodes.data.filter((n) => n.online) : []
  const sub = subs.data?.find((s) => s.is_primary) || subs.data?.[0]
  const active = !!sub && daysLeft(sub.expires_at) > 0
  const limit = sub && sub.device_limit > 0 ? sub.device_limit + sub.extra_devices : 0
  const full = !!sub && limit > 0 && sub.devices_used >= limit
  const drained = !!sub && sub.traffic_limit_bytes > 0 && sub.used_traffic_bytes >= sub.traffic_limit_bytes

  if (!at)
    return (
      <Scene pet={down.length ? 'repair' : 'support'} bad={down.length > 0} level={(m) => m('list')!.top - 34}>
        <Top back="/" help={false} />
        <h1 className="two" style={{ marginTop: 14 }}>{down.length ? 'Уже чиним' : 'Что случилось?'}</h1>
        <p className="two lead" style={{ marginTop: 12, maxWidth: '56%', minHeight: 54 }}>
          {down.length ? `Не работает: ${down.map((n) => n.name).join(', ')}. ${up.length ? 'Остальные страны в порядке, выберите другую.' : ''}` : 'Чаще всего чинится одной кнопкой.'}
        </p>
        <div className="lk-logs" data-m="list" style={{ marginTop: 74 }}>
          {open.map((t) => (
            <Log key={t.id} to={`/support/${t.id}`} title={t.subject || `Обращение ${t.id}`} note={t.unread_customer ? 'Вам ответили' : 'Ваше обращение, ждём ответа'} />
          ))}
          <Log title="Не подключается" note="Или нет интернета" onClick={() => setAt('off')} />
          <Log title="Медленно работает" note="Видео тормозит" onClick={() => setAt('slow')} />
          <Log title="Не могу оплатить" note="Или деньги ушли, а дней нет" onClick={() => setAt('pay')} />
          <Log title="Другое" note={enabled ? 'Напишите нам, ответит человек' : 'Написать в поддержку'} onClick={human} />
          {(cfg.data?.faq.length || 0) > 0 && <Log title="Частые вопросы" to="/faq" />}
          {(tickets.data?.length || 0) > open.length && <Log title="Прошлые обращения" to="/tickets" />}
        </div>
        <div className="lk-push" />
      </Scene>
    )

  if (at === 'write')
    return (
      <Scene pet="support" level={(m) => m('form')!.top - 34}>
        <Top back={() => setAt('')} help={false} />
        <h1 className="two" style={{ marginTop: 14 }}>Напишите нам</h1>
        <p className="two lead" style={{ marginTop: 12 }}>Тариф и устройства мы видим, повторять не нужно.</p>
        <div data-m="form" className="card" style={{ marginTop: 130, padding: 14 }}>
          <Composer
            maxFiles={cfg.data?.max_files ?? 5}
            placeholder="Например: на телевизоре не открывается YouTube"
            onSend={async (body, attachments) => {
              const t = await post<Ticket>('/api/tickets', { subject: '', body, attachments })
              nav(`/support/${t.id}`)
            }}
          />
        </div>
        <div className="lk-push" />
      </Scene>
    )

  const pending = (pays.data?.items || []).find((p) => p.status === 'pending')
  let title = ''
  let text = ''
  let pet = 'happy'
  const ok: string[] = []
  let act: React.ReactNode = null
  if (at === 'off') {
    if (!sub) [title, text, pet, act] = ['Подписки пока нет', 'Выберите тариф, и всё заработает.', 'alarm', <Btn to="/buy">Выбрать тариф</Btn>]
    else if (!active) [title, text, pet, act] = ['Подписка закончилась', 'После оплаты всё включится само.', 'alarm', <Btn to={`/buy?sub=${sub.id}${sub.plan_id ? `&plan=${sub.plan_id}` : ''}`}>Продлить</Btn>]
    else if (drained) [title, text, pet, act] = ['Закончился трафик', 'Добавьте трафик на главной или дождитесь обновления.', 'alarm', <Btn to="/">На главную</Btn>]
    else if (full) [title, text, pet, act] = ['Все места заняты', 'Уберите устройство, которым не пользуетесь, и подключитесь снова.', 'phone', <Btn to={`/devices/${sub.id}`}>Мои устройства</Btn>]
    else [title, text, act] = ['С подпиской всё хорошо', 'Скорее всего, в приложении старый список стран. Обновите его или добавьте подписку заново.', <Btn to={`/install/${sub.id}`}>Подключить заново</Btn>]
    if (active) ok.push('Подписка активна')
    if (active && !drained && sub!.traffic_limit_bytes > 0) ok.push('Трафик ещё есть')
    if (active && !full && limit > 0) ok.push('Место для устройства есть')
    if (active && up.length && !down.length) ok.push('Серверы работают')
  } else if (at === 'slow') {
    title = 'Попробуйте другую страну'
    text = drained ? 'Трафик по тарифу закончился, поэтому медленно. Добавьте его на главной.' : 'Выберите её в приложении. Обычно быстрее всех те, что ближе.'
    pet = 'phone'
    if (active) ok.push('Подписка активна')
    if (up.length && !down.length) ok.push('Серверы работают')
    act = <Btn onClick={() => setAt('')}>Помогло</Btn>
  } else {
    pet = 'wait'
    if (pending) {
      title = 'Ждём оплату'
      text = `${pending.title}: платёж ещё не завершён. Откройте его, дни добавятся сразу, как банк подтвердит.`
      act = <Btn to={`/payment/${pending.id}`}>Открыть платёж</Btn>
    } else {
      title = 'Зависших платежей нет'
      text = 'Если деньги ушли, а дней нет, напишите нам, разберёмся.'
      act = <Btn to={sub?.plan_id ? `/buy?sub=${sub.id}&plan=${sub.plan_id}` : '/buy'}>Оплатить ещё раз</Btn>
    }
  }

  return (
    <Scene pet={pet} level={(m) => m('checks')!.top - 34}>
      <Top back={() => setAt('')} help={false} />
      <h1 className="two" style={{ marginTop: 14 }}>{title}</h1>
      <p className="two lead" style={{ marginTop: 12 }}>{text}</p>
      <div data-m="checks" style={{ marginTop: 140, display: 'grid', gap: 14 }}>
        {ok.map((x) => (
          <div className="lk-check" key={x}>
            <Tick />
            {x}
          </div>
        ))}
      </div>
      <div className="lk-push" />
      <div className="lk-acts">
        {act}
        <Btn dark onClick={human}>Не помогло, позовите человека</Btn>
      </div>
    </Scene>
  )
}

import { useState } from 'react'
import { get, type ReferralInfo } from '../lib/api'
import { useApp } from '../lib/app'
import { plural } from '../lib/format'
import { PageLoader, useLoad } from '../ui/kit'
import { openExternal, useClientMenu } from '../ui/menu'
import { benefitLine, mainLink, useShare } from '../ui/referral'
import { ReferralDetails } from '../pages/Referral'
import { Btn, Log, Scene, Top } from './scene'
import { Deep } from './shell'

const names: Record<string, [string, string?]> = {
  news: ['Новости'],
  locations: ['Страны', 'Что сейчас работает'],
  promo: ['Промокод', 'Скидка, дни или особый тариф'],
  buyfor: ['Оплатить за друга', 'Подписка появится у него'],
  gifts: ['Подарки', 'Подарить или ввести код'],
  faq: ['Частые вопросы'],
  logins: ['Способы входа'],
  payments: ['Платежи и чеки'],
  cards: ['Автопродление'],
  exit: ['Выйти'],
}
const order = ['ref', 'promo', 'payments', 'gifts', 'buyfor', 'cards', 'news', 'locations', 'faq', 'logins']

export default function LakeMore() {
  const { me } = useApp()
  const { groups, sheets } = useClientMenu()
  if (!me) return null
  const items = groups.flatMap((g) => g.items).filter((i) => i.only !== 'desktop')
  const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : k === 'exit' ? 99 : 50)
  items.sort((a, b) => rank(a.key) - rank(b.key))
  return (
    <Scene level={(m) => m('list')!.top - 34}>
      <Top back="/" />
      <h1 className="two" style={{ fontSize: 50 }}>Ещё</h1>
      <div className="lk-logs" data-m="list" style={{ marginTop: 78 }}>
        {me.customer.is_admin && <Log title="Админка" note="Видите только вы" to="/admin" />}
        {me.referral_enabled && <Log title="Позвать друга" note="Дни в подарок за друзей" to="/referral" />}
        {items.map((it) => {
          const [title, note] = names[it.key] || [it.label]
          const badge = it.badge ? <span className="lk-dot">{it.badge}</span> : undefined
          if (it.to) return <Log key={it.key} title={title} note={note} to={it.to} right={badge} />
          if (it.href) return <Log key={it.key} title={title} href={it.href} onClick={(e) => openExternal(e, it.href!)} />
          return <Log key={it.key} title={title} note={note} onClick={it.onClick} right={badge} />
        })}
      </div>
      <div className="lk-push" />
      {sheets}
    </Scene>
  )
}

export function LakeFriend() {
  const { copy, share } = useShare()
  const info = useLoad(() => get<ReferralInfo>('/api/referral'))
  const [more, setMore] = useState(false)
  if (info.loading && !info.data) return <PageLoader />
  const r = info.data
  const link = r ? mainLink(r) : ''
  if (!r || !r.enabled || !link)
    return (
      <Scene level={(m) => m('acts')!.top - 40}>
        <Top back="/profile" />
        <h1 className="two" style={{ marginTop: 14 }}>Приглашения на паузе</h1>
        <p className="two lead" style={{ marginTop: 12 }}>{info.error || 'Когда они заработают, здесь появится ваша ссылка.'}</p>
        <div className="lk-push" />
        <div data-m="acts"><Btn to="/profile">Понятно</Btn></div>
      </Scene>
    )
  if (more)
    return (
      <Deep back="/profile">
        <ReferralDetails r={r} />
      </Deep>
    )
  return (
    <Scene pet="gift" level={(m) => m('nums')!.top - 40}>
      <Top back="/profile" />
      <h1 className="two" style={{ marginTop: 14 }}>Позовите друга</h1>
      <p className="two lead" style={{ marginTop: 12 }}>{benefitLine(r)}</p>
      <div className="lk-num2" data-m="nums" style={{ marginTop: 150 }}>
        <div>
          <b>{r.stats.invited}</b>
          {plural(r.stats.invited, 'друг пришёл', 'друга пришли', 'друзей пришли')}
        </div>
        <div>
          <b>{r.stats.days > 0 ? `+${r.stats.days}` : '0'}</b>
          {plural(r.stats.days, 'день', 'дня', 'дней')} вы получили
        </div>
      </div>
      <button type="button" className="lk-link under" style={{ alignSelf: 'flex-start', marginTop: 10 }} onClick={() => setMore(true)}>
        Условия и история
      </button>
      <div className="lk-push" />
      <div className="lk-acts">
        <Btn onClick={() => share(link)}>Отправить другу</Btn>
        <Btn dark onClick={() => copy(link, 'Ссылка скопирована')}>Скопировать ссылку</Btn>
      </div>
    </Scene>
  )
}

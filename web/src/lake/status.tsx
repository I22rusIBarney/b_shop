import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { get, type Subscription } from '../lib/api'
import { useApp } from '../lib/app'
import { haptic, openLink } from '../lib/tg'
import type { Status } from '../pages/PaymentStatus'
import { Btn, Scene, Top } from './scene'

/** Экран оплаты: ждём банк, не прошла, прошла. */
export default function LakePayment() {
  const { id } = useParams()
  const nav = useNavigate()
  const { me, config } = useApp()
  const [st, setSt] = useState<Status | null>(null)
  const [tries, setTries] = useState(0)

  useEffect(() => {
    if (!me || !id) return
    let stop = false
    let timer = 0
    const tick = async (n: number) => {
      try {
        const s = await get<Status>(`/api/payments/${id}`)
        if (stop) return
        setSt(s)
        setTries(n)
        if (s.status === 'succeeded' && s.applied) {
          haptic('success')
          if (s.operation === 'gift') nav('/gift-ready', { replace: true })
          else if (s.operation !== 'buy_for') nav('/?paid=1', { replace: true })
          return
        }
        if (s.status === 'canceled' || s.status === 'refunded') {
          haptic('error')
          return
        }
      } catch {
        /* keep polling */
      }
      timer = window.setTimeout(() => tick(n + 1), n < 20 ? 3000 : 10000)
    }
    tick(0)
    return () => {
      stop = true
      window.clearTimeout(timer)
    }
  }, [id, me, nav])

  // Not history back: the previous page may be the bank's.
  const again = async () => {
    if (st?.operation === 'gift') return nav('/buy?gift=1', { replace: true })
    const subs = await get<Subscription[]>('/api/subscriptions').catch(() => [])
    const s = subs.find((x) => x.is_primary) || subs[0]
    nav(s ? `/buy?sub=${s.id}${s.kind === 'paid' && s.plan_id ? `&plan=${s.plan_id}` : ''}` : '/buy', { replace: true })
  }

  const low = (m: (n: string) => { top: number } | null) => m('acts')!.top - 190

  // Opened in an outside browser after paying: there is no session here.
  if (!me)
    return (
      <Scene pet="wait" level={low}>
        <Top help={false} />
        <h1 className="two" style={{ marginTop: 14 }}>Проверяем оплату</h1>
        <p className="two lead" style={{ marginTop: 12 }}>Когда она пройдёт, бот пришлёт сообщение. Эту страницу можно закрыть.</p>
        <div className="lk-push" style={{ minHeight: 330 }} />
        <div data-m="acts">
          {config.bot_username && <Btn onClick={() => openLink(`https://t.me/${config.bot_username}`)}>Вернуться в Telegram</Btn>}
        </div>
      </Scene>
    )

  if (st?.status === 'succeeded' && st.applied)
    return (
      <Scene pet="happy" splash level={low}>
        <Top back="/" help={false} />
        <h1 className="two" style={{ marginTop: 14 }}>Готово</h1>
        <p className="two lead" style={{ marginTop: 12 }}>Подписка выдана получателю, мы ему написали.</p>
        <div className="lk-push" style={{ minHeight: 330 }} />
        <div data-m="acts"><Btn to="/">На главную</Btn></div>
      </Scene>
    )

  if (st?.status === 'canceled' || st?.status === 'refunded')
    return (
      <Scene pet="fail" bad level={low}>
        <Top back="/" />
        <h1 className="two" style={{ marginTop: 14 }}>{st.status === 'refunded' ? 'Деньги вернулись' : 'Оплата не прошла'}</h1>
        <p className="two lead" style={{ marginTop: 12 }}>
          {st.status === 'refunded' ? 'Банк вернёт их на карту, обычно за несколько дней.' : 'Деньги не списаны. Попробуйте ещё раз или другим способом.'}
        </p>
        <div className="lk-push" style={{ minHeight: 330 }} />
        <div className="lk-acts" data-m="acts">
          <Btn onClick={again}>Попробовать ещё раз</Btn>
          <Btn dark to="/">На главную</Btn>
        </div>
      </Scene>
    )

  const got = st?.status === 'succeeded'
  return (
    <Scene pet="wait" level={low}>
      <Top back="/" />
      <h1 className="two" style={{ marginTop: 14 }}>{got ? 'Включаем подписку' : 'Ждём банк'}</h1>
      <p className="two lead" style={{ marginTop: 12 }} aria-live="polite">
        {got ? 'Деньги пришли, осталось несколько секунд.' : 'Подтвердите платёж в приложении банка. Дни добавятся сами, эту страницу можно закрыть.'}
      </p>
      {tries > 30 && (
        <p className="two sub" style={{ marginTop: 10 }}>Деньги ушли, а дней нет? Нажмите «Помощь», мы проверим.</p>
      )}
      <div className="lk-push" style={{ minHeight: 330 }} />
      <div className="lk-acts" data-m="acts">
        {st?.status === 'pending' && st.confirmation_url && <Btn onClick={() => openLink(st.confirmation_url)}>Открыть банк ещё раз</Btn>}
        <Btn dark to="/">На главную</Btn>
      </div>
    </Scene>
  )
}

import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { get, post, type SupportConfig, type TicketView } from '../lib/api'
import { haptic } from '../lib/tg'
import { Composer, Messages } from '../ui/chat'
import { PageLoader, useAction, useLoad, usePolling } from '../ui/kit'
import { art } from './art'
import { LakeError } from './error'
import { Btn, Top } from './scene'

const state: Record<string, string> = { open: 'Скоро ответим', waiting: 'Ждём вас', resolved: 'Решено', closed: 'Закрыто' }

/** Переписка с поддержкой: лента сверху, поле ответа плавает на воде и не уезжает. */
export default function LakeTicket() {
  const { id } = useParams()
  const t = useLoad(() => get<TicketView>(`/api/tickets/${id}`), [id])
  const cfg = useLoad(() => get<SupportConfig>('/api/support/config'))
  const { busy, run } = useAction()
  const [stars, setStars] = useState(0)
  const [comment, setComment] = useState('')
  usePolling(t.refresh, 8000)
  if (t.loading && !t.data) return <PageLoader />
  if (t.error && !t.data) return <LakeError text={t.error} retry={t.reload} back="/support" />
  const v = t.data!
  const done = v.status === 'closed' || v.status === 'resolved'
  const rate = done && !!cfg.data?.rating && !v.rating
  const close = () =>
    run(async () => {
      await post(`/api/tickets/${v.id}/close`)
      await t.reload()
    }, 'Обращение закрыто')

  return (
    <div className="lk-talk">
      <header>
        <Top back="/support" help={false} />
        <div className="who">
          <img src={art('support')} alt="" />
          <div>
            <h1>{v.subject || 'Поддержка'}</h1>
            <span>{state[v.status]} · обращение {v.id}</span>
          </div>
        </div>
      </header>
      <div className="tk-scroll">
        <Messages messages={v.messages} viewer="customer" />
      </div>
      <footer>
        <div className="lk-water" aria-hidden="true">
          <i />
          <i />
        </div>
        <div className="in">
          {rate && (
            <>
              <b className="q">Помогли вам?</b>
              <div className="stars" role="radiogroup" aria-label="Оценка">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={n === stars} className={n <= stars ? 'on' : ''} onClick={() => setStars(n)} aria-label={`${n} из 5`}>
                    ★
                  </button>
                ))}
              </div>
              {stars > 0 && (
                <>
                  <input className="lk-input" placeholder="Что понравилось или нет" aria-label="Комментарий" value={comment} onChange={(e) => setComment(e.target.value)} />
                  <Btn
                    dark
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await post(`/api/tickets/${v.id}/rate`, { rating: stars, comment })
                        await t.reload()
                      }, 'Спасибо!')
                    }
                  >
                    Отправить оценку
                  </Btn>
                </>
              )}
            </>
          )}
          {v.status === 'closed' ? (
            !rate && <Btn to="/support" dark>Новое обращение</Btn>
          ) : (
            !(rate && stars > 0) && (
              <>
                <Composer
                  bar
                  maxFiles={cfg.data?.max_files ?? 5}
                  placeholder={v.status === 'resolved' ? 'Остался вопрос?' : 'Ваше сообщение'}
                  onSend={async (body, attachments) => {
                    await post(`/api/tickets/${v.id}/messages`, { body, attachments })
                    haptic('success')
                    await t.reload()
                  }}
                />
                {v.status !== 'resolved' && (
                  <button type="button" className="lk-link under" disabled={busy} onClick={close}>
                    Вопрос решён
                  </button>
                )}
              </>
            )
          )}
        </div>
      </footer>
    </div>
  )
}

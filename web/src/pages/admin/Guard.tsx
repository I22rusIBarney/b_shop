import { useState } from 'react'
import { Link } from 'react-router-dom'
import { get, post } from '../../lib/api'
import { relative } from '../../lib/format'
import { Shield } from '../../ui/icons'
import { Panel } from '../../ui/admin'
import { Sheet, Spinner, useAction, useLoad } from '../../ui/kit'

export interface Finding {
  key: string
  name: string
  score: number
  level: 'warn' | 'crit'
  devices: number
  ips: number
  limit: number | null
  reasons: string[]
  ai: string
  ok: boolean
  limited: boolean
  subscription_id?: number
  customer_id?: number
  customer_name?: string
}
interface Report {
  enabled: boolean
  on: boolean
  group: string
  at: number
  users: number
  error?: string
  found: Finding[]
}

const useGuard = () => useLoad(() => get<Report>('/api/admin/guard'))

function Row({ f, link }: { f: Finding; link?: boolean }) {
  return (
    <div className="guard-row">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <span className={f.ok ? 'badge ok' : f.level === 'crit' ? 'badge bad' : 'badge warn'}>{f.ok ? 'в порядке' : f.level === 'crit' ? 'критично' : 'внимание'}</span>
        {link && (f.customer_id ? <Link to={`/admin/customers/${f.customer_id}`}><b>{f.customer_name}</b></Link> : <span><b>{f.name}</b> <span className="muted small">нет в магазине</span></span>)}
        <span className="muted small">устройств {f.devices}{f.limit ? ` из ${f.limit}` : ''}{f.ips ? ` · IP сейчас ${f.ips}` : ''}</span>
        {f.limited && <span className="badge">ограничен</span>}
      </div>
      <ul className="small">
        {(f.reasons || []).slice(0, 5).map((r) => <li key={r}>{r}</li>)}
        {f.ai && <li>Нейросеть: {f.ai}</li>}
      </ul>
    </div>
  )
}

/** Под настройками подключения: кого Страж считает подозрительным. */
export function GuardList() {
  const g = useGuard()
  if (g.error) return <p className="err small">{g.error}</p>
  if (!g.data) return <Spinner />
  const r = g.data
  if (!r.enabled) return null
  const list = [...(r.found || [])].sort((a, b) => Number(a.ok) - Number(b.ok) || b.score - a.score)
  return (
    <div className="stack" style={{ gap: 10 }}>
      <h3 style={{ margin: '4px 0 0' }}>Подозрительные подписки</h3>
      <p className="small muted" style={{ margin: 0 }}>
        Группа «{r.group}». {r.at ? `Проверка ${relative(new Date(r.at * 1000).toISOString())}.` : 'Проверок ещё не было.'} {!r.on && 'Страж в этой группе выключен, включите его в BobrNet.'} {r.error}
      </p>
      {list.length ? list.map((f) => <Row key={f.key} f={f} link />) : r.at ? <p className="small">Подозрительных нет.</p> : null}
    </div>
  )
}

/** В карточке клиента: показывается, только если Страж что-то нашёл. */
export function GuardPanel({ customerId, onWrite }: { customerId: number; onWrite: () => void }) {
  const g = useGuard()
  const mine = (g.data?.found || []).filter((f) => f.customer_id === customerId)
  if (!mine.length) return null
  return (
    <Panel icon={Shield} tone="rose" title="Страж подписок" wide actions={<button className="btn secondary small" onClick={onWrite}>Написать клиенту</button>}>
      {mine.map((f) => <Row key={f.key} f={f} />)}
      <p className="tiny muted" style={{ margin: 0 }}>Отключить подписку можно выше, в разделе «Подписки». Смена IP сама по себе не нарушение.</p>
    </Panel>
  )
}

export function MessageSheet({ open, customerId, onClose }: { open: boolean; customerId: number; onClose: () => void }) {
  const [text, setText] = useState('')
  const { busy, run } = useAction()
  return (
    <Sheet open={open} onClose={onClose} title="Написать клиенту">
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>Придёт в бот от имени магазина, а если бот недоступен, на почту. Ответ попадёт в «Обращения».</p>
        <textarea className="input" rows={6} maxLength={3000} value={text} onChange={(e) => setText(e.target.value)} aria-label="Сообщение" autoFocus />
        <button
          className="btn"
          disabled={busy || !text.trim()}
          onClick={() =>
            run(async () => {
              await post(`/api/admin/customers/${customerId}/message`, { text })
              setText('')
              onClose()
            }, 'Отправлено')
          }
        >
          Отправить
        </button>
      </div>
    </Sheet>
  )
}

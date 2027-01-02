import { useState } from 'react'
import { get, post } from '../lib/api'
import { dateTime } from '../lib/format'
import { useAction, useLoad } from './kit'

interface Row {
  provider: string
  user_agent: string
  ip: string
  created_at: string
  current: boolean
}

const unknown = 'Неизвестное устройство'

function device(ua: string): string {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : ''
  const app = /YaBrowser/.test(ua) ? 'Яндекс Браузер' : /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Version\/.*Safari/.test(ua) ? 'Safari' : ''
  return [os, app].filter(Boolean).join(', ') || unknown
}

/** Где открыт кабинет и «Выйти на других устройствах». */
export function Sessions({ open }: { open: boolean }) {
  const list = useLoad(() => (open ? get<Row[] | null>('/api/me/sessions') : Promise.resolve(null)), [open])
  const { busy, run } = useAction()
  const [done, setDone] = useState(false)
  const rows = list.data || []
  if (!rows.length) return null
  const others = rows.filter((r) => !r.current).length
  return (
    <div className="stack" style={{ marginTop: 22, gap: 10 }}>
      <h3 style={{ margin: 0 }}>Где открыт кабинет</h3>
      <div className="list">
        {rows.slice(0, 8).map((r, i) => (
          <div className="item" key={i}>
            <div className="grow">
              <div>{r.provider === 'telegram' ? ['Telegram', device(r.user_agent)].filter((x) => x !== unknown).join(', ') : device(r.user_agent)}</div>
              <div className="tiny muted">{r.current ? 'это устройство' : dateTime(r.created_at)}{r.ip && ` · ${r.ip}`}</div>
            </div>
          </div>
        ))}
      </div>
      {rows.length > 8 && <p className="tiny muted" style={{ margin: 0 }}>И ещё {rows.length - 8}.</p>}
      {done && others === 0 && <img className="ses-done" src="/lake/lock.webp" alt="" />}
      {done && others === 0 && <p className="small" style={{ margin: 0, textAlign: 'center' }}>Кабинет открыт только здесь.</p>}
      {others > 0 && (
        <button
          className="btn secondary"
          disabled={busy}
          onClick={() =>
            confirm('Выйти из кабинета на всех других устройствах? VPN на них продолжит работать.') &&
            run(async () => {
              await post('/api/me/sessions/logout-others')
              await list.reload()
              setDone(true)
            }, 'Готово, вы вышли на других устройствах')
          }
        >
          Выйти на других устройствах
        </button>
      )}
    </div>
  )
}

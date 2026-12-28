import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { del, get, patch, type Device, type Subscription } from '../lib/api'
import { plural, relative } from '../lib/format'
import { ErrorBox, PageLoader, Sheet, useAction, useLoad } from '../ui/kit'
import { MoreDevices, defaultName } from '../pages/Home'
import { deviceArt } from './art'
import { Btn, Log, Scene, Top } from './scene'
import { Deep } from './shell'

export default function LakeDevices() {
  const { id } = useParams()
  const subs = useLoad(() => get<Subscription[]>('/api/subscriptions'))
  const list = useLoad(() => get<Device[]>(`/api/subscriptions/${id}/devices`), [id])
  const { busy, run } = useAction()
  const [open, setOpen] = useState<Device | null>(null)
  const [name, setName] = useState('')
  const [sure, setSure] = useState(false)
  if ((subs.loading && !subs.data) || (list.loading && !list.data)) return <PageLoader />
  const sub = subs.data?.find((s) => s.id === Number(id))
  if (!sub || (list.error && !list.data))
    return (
      <Deep back="/">
        <ErrorBox text={list.error || subs.error || 'Подписка не найдена'} retry={list.reload} />
      </Deep>
    )
  const items = [...(list.data || [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const limit = sub.device_limit > 0 ? sub.device_limit + sub.extra_devices : 0
  const free = limit - items.length

  const remove = (d: Device) =>
    run(async () => {
      await del(`/api/subscriptions/${sub.id}/devices?hwid=${encodeURIComponent(d.hwid)}`)
      setOpen(null)
      await list.reload()
    }, 'Устройство убрано')
  const save = (d: Device) =>
    run(async () => {
      const v = name.trim()
      await patch(`/api/subscriptions/${sub.id}/devices`, { hwid: d.hwid, name: v === defaultName(d) ? '' : v })
      setOpen(null)
      await list.reload()
    }, 'Сохранено')

  return (
    <Scene level={(m) => m('list')!.top - 34}>
      <Top back="/" />
      <div className="two" style={{ marginTop: 6 }}>
        <span style={{ font: '400 min(26vw, 100px)/1.05 var(--big)', letterSpacing: '-.03em' }}>{items.length}</span>
        {limit > 0 && <span style={{ font: '400 min(11vw, 42px)/1 var(--big)' }}> из {limit}</span>}
      </div>
      <div className="two lead">{plural(items.length, 'устройство подключено', 'устройства подключено', 'устройств подключено')}</div>
      <div className="lk-logs" data-m="list" style={{ marginTop: 62 }}>
        {items.map((d) => (
          <Log
            key={d.hwid}
            icon={deviceArt(`${d.platform || ''} ${d.deviceModel || ''}`)}
            title={d.name || defaultName(d)}
            note={`${d.app ? `${d.app}, ` : ''}${relative(d.updatedAt)}`}
            onClick={() => {
              setOpen(d)
              setName(d.name || defaultName(d))
              setSure(false)
            }}
          />
        ))}
        {(free > 0 || !items.length) && <div className="lk-free">{limit ? `Свободно ещё ${free}` : 'Пока ничего не подключено'}</div>}
      </div>
      <div className="lk-push" />
      <Btn to={`/install/${sub.id}`}>Подключить ещё одно</Btn>

      <Sheet open={!!open} onClose={() => setOpen(null)} title="Устройство">
        {open && (
          <div className="stack">
            <input className="input" value={name} maxLength={40} aria-label="Название устройства" onChange={(e) => setName(e.target.value)} />
            <p className="small muted">{[[open.platform, open.osVersion].filter(Boolean).join(' '), open.app].filter(Boolean).join(', ') || 'Подробностей нет'}</p>
            <button className="btn block" disabled={busy || !name.trim()} onClick={() => save(open)}>
              Сохранить название
            </button>
            <button className="btn danger block" disabled={busy} onClick={() => (sure ? remove(open) : setSure(true))}>
              {sure ? 'Точно убрать?' : 'Убрать устройство'}
            </button>
          </div>
        )}
      </Sheet>
      {limit > 0 && <ExtraDevices sub={sub} />}
    </Scene>
  )
}

function ExtraDevices({ sub }: { sub: Subscription }) {
  const [open, setOpen] = useState(false)
  const offer = useLoad(() => get<{ allowed: boolean }>(`/api/subscriptions/${sub.id}/extra-devices`), [sub.id])
  if (!offer.data?.allowed) return null
  return (
    <>
      <button type="button" className="lk-link under" style={{ alignSelf: 'center', marginTop: 6 }} onClick={() => setOpen(true)}>
        Нужно больше мест
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Больше мест">
        <MoreDevices sub={sub} />
      </Sheet>
    </>
  )
}

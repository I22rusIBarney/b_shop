import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { get } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { Avatar, Pager } from '../../ui/admin'
import { ErrorBox, Spinner, useLoad } from '../../ui/kit'
import { settingLabel, settingTitle } from './Settings'

interface Entry {
  id: number
  actor_id: number | null
  actor_name: string
  action: string
  target: string
  link: string
  details: { key: string; from?: string; to: string }[] | null
  ip: string
  created_at: string
}

const PAGE = 50
const names: Record<string, string> = {
  is_blocked: 'Заблокирован', is_admin: 'Администратор', tag: 'Тег', notes: 'Заметки', personal_discount: 'Личная скидка, %', personal_markup: 'Личная наценка, %',
  name: 'Название', title: 'Название', description: 'Описание', features: 'Что входит', is_active: 'Включён', is_hidden: 'Скрытый', is_default: 'Основной', is_trial: 'Для пробного периода',
  periods: 'Сроки и цены', device_limit: 'Устройств', traffic_limit_gb: 'Трафик, ГБ', extra_devices_allowed: 'Докупка устройств', extra_device_price: 'Цена устройства', max_extra_devices: 'Докупить не больше',
  max_per_customer: 'Подписок на клиента', renewal_disabled: 'Продление запрещено', change_from_disabled: 'Уйти с тарифа нельзя', change_to_disabled: 'Перейти на тариф нельзя', conversion_disabled: 'Без пересчёта дней',
  trial_days: 'Дней пробного', traffic_packages: 'Пакеты трафика', notice: 'Предупреждение перед оплатой', art: 'Бобр', sort: 'Порядок', rw_internal_squads: 'Группы в панели', rw_tag: 'Тег в панели',
  days: 'Дней', plan_id: 'Тариф №', kind: 'Вид', code: 'Код', value: 'Значение', max_uses: 'Применений', expires_at: 'Действует до', enabled: 'Включено', active: 'Включён', amount: 'Сумма', withdraw: 'Отозвать покупку', tell: 'Написать клиенту',
  text: 'Текст', body: 'Текст', status: 'Статус', from: 'С', to: 'По', only_passwords: 'Только пароли', segment: 'Кому', url: 'Адрес', image: 'Картинка',
}

/** Журнал: кто, что и когда поменял в админке. */
export default function Journal() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') || '')
  const offset = Number(params.get('offset')) || 0
  const qs = new URLSearchParams({ q: params.get('q') || '', actor: params.get('actor') || '', limit: String(PAGE), offset: String(offset) }).toString()
  const data = useLoad(() => get<{ items: Entry[] | null; total: number; actors: Record<string, string> }>(`/api/admin/log?${qs}`), [qs])
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v)
    else p.delete(k)
    if (k !== 'offset') p.delete('offset')
    setParams(p, { replace: k === 'q' })
  }
  useEffect(() => {
    const t = window.setTimeout(() => (params.get('q') || '') !== q && set('q', q), 350)
    return () => window.clearTimeout(t)
  })
  const items = data.data?.items || []
  return (
    <>
      <div className="admin-head">
        <h1>Журнал</h1>
        <span className="muted small">Кто и что менял. Хранится год</span>
      </div>
      <div className="filters toolbar">
        <input className="input grow" placeholder="Действие, клиент, значение" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" value={params.get('actor') || ''} onChange={(e) => set('actor', e.target.value)} aria-label="Администратор">
          <option value="">Все админы</option>
          {Object.entries(data.data?.actors || {}).map(([id, n]) => (
            <option key={id} value={id}>{n}</option>
          ))}
        </select>
      </div>
      {data.error ? (
        <ErrorBox text={data.error} retry={data.reload} />
      ) : !data.data ? (
        <div className="center" style={{ padding: 40 }}><Spinner /></div>
      ) : !items.length ? (
        <div className="card empty"><h3>{q || params.get('actor') ? 'Ничего не нашлось' : 'Записей пока нет'}</h3></div>
      ) : (
        <>
          <div className="journal">
            {items.map((e) => {
              const section = e.action === 'Настройки изменены' ? e.target : ''
              return (
                <article key={e.id} className="card">
                  <div className="person">
                    <Avatar name={e.actor_name} seed={e.actor_id || 0} size={30} />
                    <div className="grow" style={{ minWidth: 0 }}>
                      <b>{e.action}</b>
                      {e.target && <> · {e.link ? <Link to={e.link}>{e.target}</Link> : settingTitle(e.target)}</>}
                      <div className="tiny muted">{e.actor_name} · {dateTime(e.created_at)}{e.ip && ` · ${e.ip}`}</div>
                    </div>
                  </div>
                  {!!e.details?.length && (
                    <ul className="small">
                      {e.details.map((d) => (
                        <li key={d.key}>
                          <span className="muted">{(section && settingLabel(section, d.key)) || names[d.key] || d.key}:</span> {d.from ? <><s>{d.from}</s> → </> : null}{d.to}
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              )
            })}
          </div>
          <Pager offset={offset} count={items.length} total={data.data.total} size={PAGE} onOffset={(o) => set('offset', String(o))} />
        </>
      )}
    </>
  )
}

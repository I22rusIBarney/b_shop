import { get, type Location } from '../lib/api'
import { PageLoader, useLoad } from '../ui/kit'
import { plain } from './art'
import { LakeError } from './error'
import { Btn, Scene, Top } from './scene'

/** Страны: что сейчас работает. Выбирают страну в самом приложении. */
export default function LakeLocations() {
  const list = useLoad(() => get<Location[]>('/api/locations'))
  if (list.loading && !list.data) return <PageLoader />
  if (list.error && !list.data) return <LakeError text={list.error} retry={list.reload} back="/profile" />
  const items = [...(list.data || [])].sort((a, b) => Number(b.online) - Number(a.online))
  return (
    <Scene pet="globe" level={(m) => m('list')!.top - 34}>
      <Top back="/profile" help={false} />
      <h1 className="two" style={{ fontSize: 44 }}>Страны</h1>
      <p className="two lead" style={{ marginTop: 10, maxWidth: '58%', minHeight: 80 }}>
        {items.length ? 'Страну выбирают в приложении VPN.' : 'Список пока пуст.'}
      </p>
      <div className="lk-lands" data-m="list" style={{ marginTop: 62 }}>
        {items.map((l, i) => (
          <div key={i} className={l.online ? '' : 'off'}>
            <b>{plain(l.name)}</b>
            <span>{l.online ? 'работает' : 'чиним'}</span>
          </div>
        ))}
      </div>
      <div className="lk-push" />
      {!items.length && <Btn to="/">На главную</Btn>}
    </Scene>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import QRCode from 'qrcode'
import DOMPurify from 'dompurify'
import { get, type Subscription } from '../lib/api'
import { useApp } from '../lib/app'
import { plural } from '../lib/format'
import { haptic, inTelegram, openAppLink, openLink } from '../lib/tg'
import { ErrorBox, PageLoader, copy, useLoad, useToast } from '../ui/kit'
import { detect, fromManual, fromRemnawave, type GButton, type GPlatform, type Guide } from '../pages/Install'
import { deviceArt } from './art'
import { Btn, Huge, Log, Scene, Top } from './scene'
import { Deep, toTop } from './shell'

/** QR помогает только там, где есть камера и браузер. */
const isPhone = (k: string) => k === 'ios' || k === 'android'

type View = { at: 'device' } | { at: 'share'; key: string } | { at: 'app'; key: string } | { at: 'step'; key: string; app: number; n: number } | { at: 'done' }

/** Подключение: устройство → приложение → шаги. Приложения, шаги и кнопки приходят из Remnawave. */
export default function LakeConnect() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const nav = useNavigate()
  const toast = useToast()
  const { config } = useApp()
  const subs = useLoad(() => get<Subscription[]>('/api/subscriptions'))
  const guide = useLoad(() => get<Guide>(`/api/install-guide?subscription_id=${id || ''}`), [id])
  const [here] = useState(detect)
  const [view, setView] = useState<View>({ at: 'device' })
  const [qr, setQr] = useState('')
  const sub = subs.data?.find((s) => s.id === Number(id))
  const url = sub?.subscription_url || ''

  const rw = guide.data?.source === 'remnawave' ? guide.data.config : undefined
  const platforms = useMemo<GPlatform[]>(
    () => (!url ? [] : rw ? fromRemnawave(rw, url, sub?.rw_username || '') : fromManual(config.install.apps, url, sub?.rw_username || '')),
    [rw, url, sub?.rw_username, config.install.apps],
  )
  const norm = (k: string) => (rw ? k : k === 'androidTV' || k === 'appleTV' ? 'tv' : k)
  const mine = platforms.find((p) => p.key === norm(here))

  useEffect(() => {
    let live = true
    if (url)
      QRCode.toDataURL(url, { margin: 0, scale: 8, errorCorrectionLevel: 'M', color: { dark: '#1b1005', light: '#fff1dc' } }).then(
        (v) => live && setQr(v),
        () => {},
      )
    return () => {
      live = false
    }
  }, [url])
  useEffect(() => {
    toTop()
  }, [view])

  const open = (p: GPlatform) => setView(p.apps.length > 1 ? { at: 'app', key: p.key } : { at: 'step', key: p.key, app: 0, n: 0 })
  // A new customer came to connect this very phone: skip the question.
  const fresh = params.get('new') === '1'
  useEffect(() => {
    if (fresh && mine) open(mine)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh, !!mine])

  if ((subs.loading && !subs.data) || (guide.loading && !guide.data)) return <PageLoader />
  if (!sub)
    return (
      <Deep back="/">
        <ErrorBox text={subs.error || 'Подписка не найдена'} retry={subs.reload} />
      </Deep>
    )

  const copyLink = async (t = url) => {
    if (await copy(t)) {
      haptic('success')
      toast('Ссылка скопирована')
    }
  }
  const press = (b: GButton) => {
    haptic('light')
    if (b.kind === 'copy') return copyLink(b.link)
    if (/^https?:/i.test(b.link)) return openLink(b.link)
    openAppLink(b.link)
    if (!inTelegram())
      setTimeout(() => {
        if (document.visibilityState === 'visible') toast('Приложение не открылось? Сначала установите его, потом нажмите ещё раз')
      }, 1800)
  }

  const limit = sub.device_limit > 0 ? sub.device_limit + sub.extra_devices : 0
  const room = limit - sub.devices_used

  if (view.at === 'device')
    return (
      <Scene level={(m) => m('list')!.top - 32}>
        <Top back="/" />
        <h1 className="two" style={{ marginTop: 14 }}>Что подключаем?</h1>
        <p className="two lead" style={{ marginTop: 12, maxWidth: '58%', minHeight: 54 }}>
          {!limit ? '' : room > 0 ? `Свободно ещё ${room} ${plural(room, 'место', 'места', 'мест')}.` : 'Все места заняты, сначала уберите лишнее.'}
        </p>
        <div className="lk-logs" data-m="list" style={{ marginTop: 74 }}>
          {mine && <Log title="Это устройство" note={mine.name} icon={deviceArt(mine.key)} onClick={() => open(mine)} />}
          {platforms
            .filter((p) => p !== mine)
            .map((p) => (
              <Log key={p.key} title={p.name} icon={deviceArt(p.key)} onClick={() => (isPhone(p.key) ? setView({ at: 'share', key: p.key }) : open(p))} />
            ))}
        </div>
        <div className="lk-push" />
        <Btn dark to={room > 0 || !limit ? undefined : `/devices/${sub.id}`} onClick={room > 0 || !limit ? () => copyLink() : undefined}>
          {room > 0 || !limit ? 'Скопировать ссылку подписки' : 'Мои устройства'}
        </Btn>
      </Scene>
    )

  if (view.at === 'done')
    return (
      <Scene pet="party" splash level={(m) => m('num')!.top - 4}>
        <Top back="/" help={false} />
        <div style={{ height: 96 }} />
        <Huge>Ура</Huge>
        <h1 className="two" style={{ marginTop: 26 }}>Вы на связи</h1>
        <p className="two lead" style={{ marginTop: 12 }}>Дальше всё работает само.</p>
        <div className="lk-push" />
        <div className="lk-acts">
          <Btn to="/">На главную</Btn>
          <Btn dark onClick={() => setView({ at: 'device' })}>Подключить ещё одно</Btn>
        </div>
      </Scene>
    )

  const p = platforms.find((x) => x.key === view.key) || platforms[0]
  if (!p) return null

  if (view.at === 'share')
    return (
      <Scene pet="camera" level={(m) => m('qr')!.top - 34}>
        <Top back={() => setView({ at: 'device' })} />
        <h1 className="two" style={{ marginTop: 14 }}>Наведите камеру</h1>
        <p className="two lead" style={{ marginTop: 12 }}>
          Там откроется страница, где подписка добавляется кнопкой.
        </p>
        <div className="lk-qr" data-m="qr" style={{ marginTop: 124 }}>{qr && <img src={qr} alt="QR-код для подключения" />}</div>
        <div className="lk-push" />
        <div className="lk-acts">
          <Btn onClick={() => copyLink()}>Скопировать ссылку</Btn>
          <Btn dark onClick={() => open(p)}>Показать шаги здесь</Btn>
        </div>
      </Scene>
    )

  if (view.at === 'app') {
    const star = p.apps.filter((a) => a.featured).length === 1
    return (
      <Scene level={(m) => m('list')!.top - 34}>
        <Top back={() => setView({ at: 'device' })} />
        <h1 className="two" style={{ marginTop: 14 }}>Какое приложение?</h1>
        <p className="two lead" style={{ marginTop: 12, maxWidth: '58%' }}>Не знаете, что выбрать? Берите первое.</p>
        <div className="lk-logs" data-m="list" style={{ marginTop: 84 }}>
          {p.apps.map((a, i) => (
            <Log key={a.name + i} title={a.name} note={star && a.featured ? 'Советуем' : undefined} onClick={() => setView({ at: 'step', key: p.key, app: i, n: 0 })} />
          ))}
        </div>
        <div className="lk-push" />
      </Scene>
    )
  }

  const app = p.apps[view.app] || p.apps[0]
  const total = app.steps.length
  const step = app.steps[view.n]
  const last = view.n >= total - 1
  const to = (n: number) => setView({ ...view, n })
  // Кнопка «добавить» сработала бы на этом телефоне, поэтому для компьютера и ТВ рядом даём ссылку.
  const away = p !== mine && !isPhone(p.key)
  const needLink = away && step?.buttons.some((b) => b.kind === 'add') && !step.buttons.some((b) => b.kind === 'copy')
  const back = () => (view.n > 0 ? to(view.n - 1) : setView(p.apps.length > 1 ? { at: 'app', key: p.key } : { at: 'device' }))
  if (!step) return null
  return (
    <Scene
      pet={view.n === 0 ? 'phone' : last ? 'power' : 'key'}
      level={(m) => {
        const low = m('acts')!.top - 34
        const high = m('num')!.top + m('num')!.height * 0.72
        const f = total < 2 ? 0 : view.n / (total - 1)
        // Between the first and the last step the water stays below the text.
        return last && total > 1 ? high : low - f * Math.max(0, low - m('text')!.bottom - 130)
      }}
    >
      <Top back={back} />
      <div className="tight"><Huge>{String(view.n + 1)}</Huge></div>
      <div data-m="text">
        <h1 className="two" style={{ marginTop: 14, fontSize: step.title.length > 34 ? 25 : undefined }}>{step.title}</h1>
        {step.text && <div className="two lead lk-guide" style={{ marginTop: 12 }} dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(step.text) }} />}
        {total > 1 && <div className="two sub">{app.name}, шаг {view.n + 1} из {total}</div>}
        {away && view.n === 0 && !/tv/i.test(p.key) && (
          <div className="two sub" style={{ marginTop: 10 }}>Удобнее открыть бота прямо на компьютере: там всё добавится кнопкой.</div>
        )}
      </div>
      <div className="lk-push" style={{ minHeight: last ? 24 : 140 }} />
      <div className="lk-acts" data-m="acts">
        {needLink && <Btn onClick={() => copyLink()}>Скопировать ссылку подписки</Btn>}
        {step.buttons.map((b, i) => (
          <Btn key={i} onClick={() => press(b)}>{b.label}</Btn>
        ))}
        <Btn dark={step.buttons.length > 0} onClick={() => (last ? (haptic('success'), setView({ at: 'done' })) : to(view.n + 1))}>
          {last ? 'Готово, работает' : view.n === 0 && step.buttons.length ? 'Уже установлено, дальше' : 'Дальше'}
        </Btn>
        {last && (
          <button type="button" className="lk-link under" style={{ alignSelf: 'center' }} onClick={() => nav('/support')}>
            Не получается
          </button>
        )}
      </div>
    </Scene>
  )
}

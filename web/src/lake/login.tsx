import { useEffect } from 'react'
import { Navigate } from 'react-router-dom'
import { useApp } from '../lib/app'
import { useLogin } from '../lib/login'
import { inTelegramClient, reopen } from '../lib/tg'
import { TelegramWidget } from '../pages/Login'
import { Btn, Scene, Top } from './scene'
import { toTop } from './shell'

/** Вход: сначала почта и Telegram, потом код из письма. */
export default function LakeLogin() {
  const { config, me, tgError } = useApp()
  const { ret, email, setEmail, code, setCode, step, setStep, busy, sendCode, verify, oauth, widget } = useLogin()
  useEffect(() => toTop(), [step])
  if (me) return <Navigate to={ret} replace />
  const a = config.auth
  const inApp = inTelegramClient()

  if (inApp)
    return (
      <Scene pet="alarm" level={(m) => m('acts')!.top - 40}>
        <Top help={false} />
        <h1 className="two" style={{ marginTop: 14 }}>Откройте кабинет заново</h1>
        <p className="two lead" style={{ marginTop: 12 }}>{tgError ? `Telegram не пустил: ${tgError}.` : 'Telegram не передал данные для входа. Так бывает, если кабинет долго был открыт.'}</p>
        <div className="lk-push" />
        <div className="lk-acts" data-m="acts"><Btn onClick={() => reopen(config.bot_username)}>Открыть заново</Btn></div>
      </Scene>
    )

  if (step === 'code')
    return (
      <Scene pet="mail" level={(m) => m('form')!.top - 34}>
        <Top back={() => setStep('start')} help={false} />
        <h1 className="two" style={{ marginTop: 14 }}>Код на почте</h1>
        <p className="two lead" style={{ marginTop: 12, overflowWrap: 'anywhere' }}>Отправили на {email}. Нет письма? Загляните в «Спам».</p>
        <form
          data-m="form"
          className="lk-form"
          onSubmit={(e) => {
            e.preventDefault()
            verify()
          }}
        >
          <input className="lk-input code" aria-label="Код из письма" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus placeholder="000000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <Btn dark type="submit" disabled={busy || code.length !== 6}>Войти</Btn>
          <button type="button" className="lk-link under" disabled={busy} onClick={sendCode}>Отправить ещё раз</button>
        </form>
        <div className="lk-push" />
      </Scene>
    )

  return (
    <Scene pet="login" level={(m) => m('form')!.top - 34}>
      <Top help={false} />
      <h1 className="two" style={{ marginTop: 14 }}>Войдите в кабинет</h1>
      <p className="two lead" style={{ marginTop: 12, maxWidth: '62%' }}>{config.branding.login_text || 'Подписка и дни уже ждут внутри.'}</p>
      <div data-m="form" className="lk-form">
        {a.email && (
          <form
            className="lk-form in"
            onSubmit={(e) => {
              e.preventDefault()
              sendCode()
            }}
          >
            <input className="lk-input" type="email" aria-label="Почта" inputMode="email" autoComplete="email" required placeholder="Ваша почта" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Btn dark type="submit" disabled={busy || !email}>Получить код</Btn>
          </form>
        )}
        {a.telegram && config.bot_username && <TelegramWidget bot={config.bot_username} onAuth={widget} />}
        {(a.yandex || a.vk) && (
          <div className="lk-two">
            {a.yandex && <Btn disabled={busy} onClick={() => oauth('yandex')}>Яндекс ID</Btn>}
            {a.vk && <Btn disabled={busy} onClick={() => oauth('vk')}>VK ID</Btn>}
          </div>
        )}
        {config.bot_username && (
          <a className="lk-link under" href={`https://t.me/${config.bot_username}`}>
            Открыть бота в Telegram
          </a>
        )}
      </div>
      <div className="lk-push" />
    </Scene>
  )
}

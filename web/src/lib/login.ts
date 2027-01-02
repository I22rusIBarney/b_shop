import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAction } from '../ui/kit'
import { post, type Session } from './api'
import { useApp } from './app'
import { savedRef } from './tg'

/** Только страницы кабинета: «//чужой.сайт» из ссылки увёл бы человека после входа на подделку. */
const localPath = (p: string | null) => (p && /^\/(?![/\\])/.test(p) ? p : '/')

/** Вход в кабинет: общий для обычного вида и «Озера». */
export function useLogin() {
  const { signIn } = useApp()
  const [params] = useSearchParams()
  const nav = useNavigate()
  const ret = localPath(params.get('return'))
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'start' | 'code'>('start')
  const { busy, run } = useAction()

  const done = async (s: Session) => {
    await signIn(s)
    nav(ret, { replace: true })
  }
  const sendCode = () =>
    run(async () => {
      await post('/api/auth/email/send', { email })
      setCode('')
      setStep('code')
    })
  const verify = () => run(async () => done(await post<Session>('/api/auth/email/verify', { email, code, start: savedRef() })))
  const oauth = (provider: string) =>
    run(async () => {
      const r = await post<{ url: string }>(`/api/auth/oauth/${provider}/start`, { return_to: ret, start: savedRef() })
      window.location.href = r.url
    })
  const widget = (u: Record<string, string | number>) => run(async () => done(await post<Session>('/api/auth/telegram/widget', { ...u, start: savedRef() })))
  return { ret, email, setEmail, code, setCode, step, setStep, busy, sendCode, verify, oauth, widget }
}

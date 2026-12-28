// Telegram Mini App helpers. initData is read from the SDK or straight from the launch URL,
// so login works even if telegram-web-app.js is slow to load.

declare global {
  interface Window {
    Telegram?: { WebApp?: any }
  }
}

const launchHash = window.location.hash

function webApp(): any | undefined {
  return window.Telegram?.WebApp
}

export function initData(): string {
  const sdk = webApp()?.initData
  if (sdk) return sdk
  const params = new URLSearchParams(launchHash.slice(1))
  const fromHash = params.get('tgWebAppData')
  if (fromHash) return fromHash
  // After a reload inside Telegram the launch hash is gone; the SDK keeps the launch params here.
  try {
    const saved = JSON.parse(sessionStorage.getItem('__telegram__initParams') || '{}')
    if (saved?.tgWebAppData) return saved.tgWebAppData
  } catch {
    /* ignore */
  }
  return ''
}

/** Opened inside Telegram (even if the launch data is missing). */
export function inTelegramClient(): boolean {
  if (initData() !== '') return true
  const p = webApp()?.platform
  return !!p && p !== 'unknown'
}

/** Resolves once telegram-web-app.js has loaded (or failed), at most after `ms`. */
export function whenSDK(ms = 3000): Promise<void> {
  if (webApp()) return Promise.resolve()
  return new Promise((resolve) => {
    const started = Date.now()
    const tick = () => {
      if (webApp() || Date.now() - started > ms) return resolve()
      const tag = document.querySelector<HTMLScriptElement>('script[src*="telegram-web-app.js"]')
      if (tag && (tag as any).dataset.failed) return resolve()
      setTimeout(tick, 40)
    }
    tick()
  })
}

/** Reopen the Mini App from the bot (fresh launch data). */
export function reopen(bot: string) {
  const w = webApp()
  if (w && bot) {
    try {
      w.openTelegramLink(`https://t.me/${bot}`)
      w.close()
      return
    } catch {
      /* fall through */
    }
  }
  window.location.reload()
}

// ---- session backup in Telegram CloudStorage ----
// Telegram keeps it per user and bot on its servers, so the session survives a cleared WebView storage.
const CLOUD_KEY = 'bshop_session'

function cloud(): any | undefined {
  const w = webApp()
  try {
    return w?.isVersionAtLeast?.('6.9') ? w.CloudStorage : undefined
  } catch {
    return undefined
  }
}

export function cloudGetToken(ms = 1500): Promise<string> {
  const c = cloud()
  if (!c) return Promise.resolve('')
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(''), ms)
    try {
      c.getItem(CLOUD_KEY, (err: unknown, v?: string) => {
        clearTimeout(t)
        resolve(!err && v ? v : '')
      })
    } catch {
      clearTimeout(t)
      resolve('')
    }
  })
}

export function cloudSetToken(tok: string | null) {
  const c = cloud()
  if (!c) return
  try {
    if (tok) c.setItem(CLOUD_KEY, tok)
    else c.removeItem(CLOUD_KEY)
  } catch {
    /* ignore */
  }
}

/** Short description of the launch for the login screen, to tell launch problems apart. */
export function launchInfo(): string {
  const w = webApp()
  return [w ? `${w.platform || '?'} ${w.version || ''}`.trim() : 'без SDK', initData() ? `данные ${initData().length} б` : 'без данных запуска'].join(' · ')
}

export function inTelegram(): boolean {
  return initData() !== ''
}

export function startParam(): string {
  const sdk = webApp()?.initDataUnsafe?.start_param
  if (sdk) return sdk
  const data = new URLSearchParams(initData())
  return data.get('start_param') || new URLSearchParams(window.location.search).get('startapp') || ''
}

const REF_KEY = 'bshop.ref'

/** Код из ссылки друга для браузера (?startapp=ref_…): хранится до входа — по пути к нему адрес меняется. */
export function keepRef() {
  const p = new URLSearchParams(window.location.search).get('startapp') || ''
  if (!/^ref_[A-Za-z0-9]{4,16}$/.test(p)) return
  try {
    localStorage.setItem(REF_KEY, p)
  } catch {
    /* без хранилища приглашение просто не запомнится */
  }
}

export function savedRef(): string {
  try {
    return localStorage.getItem(REF_KEY) || ''
  } catch {
    return ''
  }
}

export function ready() {
  const w = webApp()
  if (!w) return
  try {
    w.ready()
    w.expand()
    w.setHeaderColor?.('bg_color')
    w.disableVerticalSwipes?.()
    // Phones: open full screen like a native app (Telegram 8.0+).
    if (['ios', 'android'].includes(w.platform) && w.isVersionAtLeast?.('8.0')) w.requestFullscreen?.()
  } catch {
    /* old clients */
  }
}

/** Colours of Telegram's own bars around the mini app. */
export function barColors(top: string, bottom: string) {
  const w = webApp()
  try {
    w?.setHeaderColor?.(top)
    w?.setBackgroundColor?.(top)
    w?.setBottomBarColor?.(bottom)
  } catch {
    /* old clients */
  }
}

/** Use Telegram's native back control on a detail page; the app menu remains available in browsers. */
export function showBackButton(onBack: () => void): () => void {
  const back = inTelegramClient() ? webApp()?.BackButton : undefined
  if (!back?.onClick || !back?.offClick || !back?.show || !back?.hide) return () => {}
  back.onClick(onBack)
  back.show()
  return () => {
    back.offClick(onBack)
    back.hide()
  }
}

/** Opens an external link: in Telegram via the client, otherwise in the same tab. */
export function openLink(url: string) {
  const w = webApp()
  if (w && inTelegram()) {
    if (url.startsWith('https://t.me/')) w.openTelegramLink(url)
    else w.openLink(url)
    return
  }
  window.location.href = url
}

const viaBrowser = new Set<string>() // schemes that did not open directly on this visit

/** Opens an app link (happ://, incy://…). Telegram.WebApp.openLink takes only http(s), but a link that asks for a new
 *  window is handed by the Telegram apps straight to the system, so the VPN app opens without a browser in between.
 *  Resolves to false when we are still in front a moment later: the app is not installed or this client is an exception.
 *  The next press for the same scheme then goes through the shop's /open page in the browser. */
export function openAppLink(url: string): Promise<boolean> {
  if (/^https?:/i.test(url)) {
    openLink(url)
    return Promise.resolve(true)
  }
  const scheme = url.split(':')[0].toLowerCase()
  if (inTelegram() && viaBrowser.has(scheme)) {
    openLink(`${location.origin}/open?to=${encodeURIComponent(url)}`)
    return Promise.resolve(true)
  }
  const wait = 1800
  const started = Date.now()
  let left = false
  const away = () => {
    if (document.visibilityState === 'hidden') left = true
  }
  const blur = () => (left = true)
  document.addEventListener('visibilitychange', away)
  window.addEventListener('blur', blur)
  if (inTelegram()) {
    const a = document.createElement('a')
    a.href = url
    a.target = '_blank'
    a.rel = 'noopener'
    document.body.append(a)
    a.click()
    a.remove()
  } else window.location.href = url
  return new Promise((resolve) =>
    setTimeout(() => {
      document.removeEventListener('visibilitychange', away)
      window.removeEventListener('blur', blur)
      // Timers sleep while another app is in front, so a late one also means that we have been away.
      const ok = left || Date.now() - started > wait + 1200
      if (!ok) viaBrowser.add(scheme)
      resolve(ok)
    }, wait),
  )
}

export function haptic(kind: 'success' | 'error' | 'light' = 'light') {
  const h = webApp()?.HapticFeedback
  if (!h) return
  try {
    if (kind === 'light') h.impactOccurred('light')
    else h.notificationOccurred(kind)
  } catch {
    /* ignore */
  }
}

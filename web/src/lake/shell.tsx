import { useEffect, type ReactNode } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { refreshBadges } from '../lib/badges'
import { useApp } from '../lib/app'
import { barColors } from '../lib/tg'
import { ChannelGate } from '../ui/channelgate'
import { useStartRoute } from '../ui/shell'
import { Top } from './scene'

/** Страница крутится в своём контейнере, а не в окне: иначе iPhone даёт оттянуть её до пустого фона. */
export function toTop() {
  document.querySelector('.lk-scroll')?.scrollTo(0, 0)
}

/** Включает вид «Озеро» на страницах клиента и убирает его при уходе в админку. */
export function LakeShell() {
  const loc = useLocation()
  const { config } = useApp()
  useStartRoute()
  useEffect(() => {
    document.documentElement.classList.add('lake')
    const meta = document.querySelector('meta[name="theme-color"]')
    meta?.setAttribute('content', '#0f4742')
    barColors('#0f4742', '#ff9f1c')
    return () => {
      document.documentElement.classList.remove('lake')
      meta?.setAttribute('content', config.branding.colors.background)
      barColors(config.branding.colors.background, config.branding.colors.background)
    }
  }, [config.branding.colors.background])
  useEffect(() => {
    toTop()
    refreshBadges()
  }, [loc.pathname])
  return (
    <>
      <ChannelGate />
      <div className="lk-scroll">
        <Outlet />
      </div>
    </>
  )
}

/** Страница без озера: чат поддержки, новости, FAQ, подарки. */
export function Deep({ back, children }: { back: string; children: ReactNode }) {
  return (
    <div className="lk-deep">
      <main className="app">
        <Top back={back} help={back !== '/support'} />
        {children}
      </main>
    </div>
  )
}

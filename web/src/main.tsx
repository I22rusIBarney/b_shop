import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import './styles.css'
import { AppProvider, useApp } from './lib/app'
import { installHaptics, keepRef } from './lib/tg'
import { PageLoader, ToastProvider } from './ui/kit'
import { ClientShell } from './ui/shell'
import Login from './pages/Login'
import AuthDone from './pages/AuthDone'
import Home from './pages/Home'
import Buy from './pages/Buy'
import PaymentStatus from './pages/PaymentStatus'
import Install from './pages/Install'
import Profile from './pages/Profile'
import Support, { Faq } from './pages/Support'
import ChangePlan from './pages/ChangePlan'
import Referral from './pages/Referral'
import TicketPage from './pages/Ticket'
import News from './pages/News'
import Gifts from './pages/Gifts'
import Locations from './pages/Locations'
import './lake/lake.css'
import { Deep, LakeShell } from './lake/shell'
import LakeLogin from './lake/login'
import LakeLocations from './lake/locations'
import LakeNews from './lake/news'
import LakeTicket from './lake/ticket'
import LakeHome from './lake/home'
import LakeBuy, { GiftReady, LakeChange } from './lake/plans'
import LakePayment from './lake/status'
import LakeConnect from './lake/connect'
import LakeDevices from './lake/devices'
import LakeHelp from './lake/help'
import LakeMore, { LakeFriend } from './lake/more'

const Admin = lazy(() => import('./pages/admin/Admin'))

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { me } = useApp()
  const loc = useLocation()
  if (!me) return <Navigate to={`/login?return=${encodeURIComponent(loc.pathname + loc.search)}`} replace />
  return <>{children}</>
}

function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { me } = useApp()
  if (!me) return <Navigate to="/login?return=/admin" replace />
  if (!me.customer.is_admin) return <Navigate to="/" replace />
  return <>{children}</>
}

function Failed({ msg, retry }: { msg: string; retry: () => void }) {
  return (
    <div className="page-center" style={{ padding: 24 }}>
      <div className="stack" style={{ maxWidth: 340 }}>
        <h2>Не удалось открыть кабинет</h2>
        <p className="muted">{msg}</p>
        <button className="btn" onClick={retry}>
          Попробовать снова
        </button>
      </div>
    </div>
  )
}

/** Страницы кабинета в виде «Озеро» (Оформление → Вид кабинета). */
const lakeRoutes = (
  <Route
    element={
      <RequireAuth>
        <LakeShell />
      </RequireAuth>
    }
  >
    <Route index element={<LakeHome />} />
    <Route path="buy" element={<LakeBuy />} />
    <Route path="change/:id" element={<LakeChange />} />
    <Route path="gift-ready" element={<GiftReady />} />
    <Route path="install/:id" element={<LakeConnect />} />
    <Route path="devices/:id" element={<LakeDevices />} />
    <Route path="profile" element={<LakeMore />} />
    <Route path="referral" element={<LakeFriend />} />
    <Route path="support" element={<LakeHelp />} />
    <Route path="support/:id" element={<LakeTicket />} />
    <Route path="tickets" element={<Deep back="/support"><Support /></Deep>} />
    <Route path="faq" element={<Deep back="/support"><Faq /></Deep>} />
    <Route path="news" element={<LakeNews />} />
    <Route path="gifts" element={<Deep back="/profile"><Gifts /></Deep>} />
    <Route path="locations" element={<LakeLocations />} />
  </Route>
)

const classicRoutes = (
  <Route
    element={
      <RequireAuth>
        <ClientShell />
      </RequireAuth>
    }
  >
    <Route index element={<Home />} />
    <Route path="buy" element={<Buy />} />
    <Route path="install/:id" element={<Install />} />
    <Route path="profile" element={<Profile />} />
    <Route path="support" element={<Support />} />
    <Route path="support/:id" element={<TicketPage />} />
    <Route path="faq" element={<Faq />} />
    <Route path="gifts" element={<Gifts />} />
    <Route path="locations" element={<Locations />} />
    <Route path="news" element={<News />} />
    <Route path="change/:id" element={<ChangePlan />} />
    <Route path="referral" element={<Referral />} />
  </Route>
)

function Pages() {
  const { config } = useApp()
  const lake = config.branding.view === 'lake'
  return (
    <Routes>
      {!lake && <Route path="/login" element={<Login />} />}
      <Route path="/auth/done" element={<AuthDone />} />
      <Route element={lake ? <LakeShell /> : <ClientShell />}>
        {lake && <Route path="/login" element={<LakeLogin />} />}
        <Route path="/payment/:id" element={lake ? <LakePayment /> : <PaymentStatus />} />
      </Route>
      <Route
        path="/admin/*"
        element={
          <RequireAdmin>
            <Suspense fallback={<PageLoader />}>
              <Admin />
            </Suspense>
          </RequireAdmin>
        }
      />
      {lake ? lakeRoutes : classicRoutes}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

keepRef()
installHaptics()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <AppProvider fallback={<PageLoader />} failed={(m, r) => <Failed msg={m} retry={r} />}>
        <BrowserRouter>
          <Pages />
        </BrowserRouter>
      </AppProvider>
    </ToastProvider>
  </StrictMode>,
)

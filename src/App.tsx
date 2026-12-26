import type { ReactElement } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth/AuthContext'
import { homeFor } from './auth/permissions'
import Shell from './components/Shell'
import Guard from './components/Guard'
import GuestOnly from './components/GuestOnly'
import Login from './screens/Login'
import Activate from './screens/Activate'
import ForgotPassword from './screens/ForgotPassword'
import Account from './screens/Account'
import Dashboard from './screens/Dashboard'
import Patients from './screens/Patients'
import PatientProfile from './screens/PatientProfile'
import Therapists from './screens/Therapists'
import Clinical from './screens/Clinical'
import Payments from './screens/Payments'
import Withdrawals from './screens/Withdrawals'
import Programs from './screens/Programs'
import Packages from './screens/Packages'
import DocRequests from './screens/DocRequests'
import RedFlags from './screens/RedFlags'
import TherapistSwitches from './screens/TherapistSwitches'
import Reports from './screens/Reports'
import Audit from './screens/Audit'
import Settings from './screens/Settings'
import Tickets from './screens/Tickets'
import Faqs from './screens/Faqs'
import Users from './screens/Users'
import NotFound from './screens/NotFound'
import type { Screen } from './types'

const ROUTES: { screen: Screen; el: ReactElement }[] = [
  { screen: 'dashboard', el: <Dashboard /> },
  { screen: 'patients', el: <Patients /> },
  { screen: 'patient-profile', el: <PatientProfile /> },
  { screen: 'therapists', el: <Therapists /> },
  { screen: 'clinical', el: <Clinical /> },
  { screen: 'payments', el: <Payments /> },
  { screen: 'withdrawals', el: <Withdrawals /> },
  { screen: 'programs', el: <Programs /> },
  { screen: 'packages', el: <Packages /> },
  { screen: 'doc-requests', el: <DocRequests /> },
  { screen: 'red-flags', el: <RedFlags /> },
  { screen: 'therapist-switches', el: <TherapistSwitches /> },
  { screen: 'reports', el: <Reports /> },
  { screen: 'audit', el: <Audit /> },
  { screen: 'settings', el: <Settings /> },
  { screen: 'tickets', el: <Tickets /> },
  { screen: 'faqs', el: <Faqs /> },
  { screen: 'users', el: <Users /> },
]

function RootRedirect() {
  const { role } = useAuth()
  return <Navigate to={role ? `/${homeFor(role)}` : '/login'} replace />
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<GuestOnly><Outlet /></GuestOnly>}>
            <Route path="/activate" element={<Activate />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
          </Route>
          <Route element={<Shell />}>
            <Route path="/" element={<RootRedirect />} />
            {ROUTES.map((r) => (
              <Route key={r.screen} path={`/${r.screen}`} element={<Guard screen={r.screen}>{r.el}</Guard>} />
            ))}
            <Route path="/account" element={<Account />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

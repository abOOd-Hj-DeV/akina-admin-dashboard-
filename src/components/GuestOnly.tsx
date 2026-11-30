import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { homeFor } from '../auth/permissions'
import SessionRecovery from './SessionRecovery'

export default function GuestOnly({ children }: { children: ReactNode }) {
  const { role, ready } = useAuth()
  if (!ready) return <SessionRecovery />
  return role ? <Navigate to={`/${homeFor(role)}`} replace /> : <>{children}</>
}

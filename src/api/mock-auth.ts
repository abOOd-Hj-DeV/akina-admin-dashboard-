import type { ApiRole, ApiUser } from './types'

type MockUser = ApiUser & { password: string }
type Challenge = { whatsapp: string; expires_at: string }

const now = () => new Date()
const iso = (date: Date) => date.toISOString()
const token = (prefix: string) => `${prefix}-${crypto.randomUUID().replaceAll('-', '')}`

const users: MockUser[] = [
  ['super_admin', 'مدير المنصة التجريبي', '+963900000001'],
  ['admin', 'المدير التشغيلي التجريبي', '+963900000002'],
  ['clinical_supervisor', 'المشرف السريري التجريبي', '+963900000003'],
  ['finance_partner', 'الشريك المالي التجريبي', '+963900000004'],
  ['support_agent', 'موظف الدعم التجريبي', '+963900000005'],
  ['content_manager', 'مدير المحتوى التجريبي', '+963900000006'],
].map(([role, name, whatsapp_number], index) => ({
  id: `demo-admin-${index + 1}`,
  name: String(name),
  email: `${String(role).replaceAll('_', '.')}@demo.sakina.test`,
  role: role as ApiRole,
  whatsapp_number: String(whatsapp_number),
  password: 'Demo123456',
  is_active: true,
  last_login: null,
  created_at: '2026-01-01T00:00:00Z',
}))

const sessions = new Map<string, { user: MockUser; refresh: string }>()

const REFRESH_STORE_KEY = 'sakina-demo-admin-refresh'

const refreshStore = {
  read(): Record<string, string> {
    try {
      return JSON.parse(sessionStorage.getItem(REFRESH_STORE_KEY) ?? '{}') as Record<string, string>
    } catch {
      return {}
    }
  },
  write(value: Record<string, string>) {
    try { sessionStorage.setItem(REFRESH_STORE_KEY, JSON.stringify(value)) } catch { /* storage optional */ }
  },
  set(refresh: string, userId: string) {
    const value = this.read()
    value[refresh] = userId
    this.write(value)
  },
  remove(refresh: string) {
    const value = this.read()
    delete value[refresh]
    this.write(value)
  },
  userId(refresh: string): string | null {
    return this.read()[refresh] ?? null
  },
}
const USER_STORE_KEY = 'sakina-demo-admin-users'

const userStore = {
  read(): MockUser[] {
    try {
      const value = JSON.parse(sessionStorage.getItem(USER_STORE_KEY) ?? '[]') as MockUser[]
      return Array.isArray(value) ? value : []
    } catch {
      return []
    }
  },
  save(user: MockUser) {
    try {
      const usersToStore = userStore.read().filter(row => row.id !== user.id)
      usersToStore.push({ ...user })
      sessionStorage.setItem(USER_STORE_KEY, JSON.stringify(usersToStore))
    } catch { /* storage optional */ }
  },
}

for (const stored of userStore.read()) {
  if (!users.some(user => user.id === stored.id)) users.push(stored)
}

const challenges = new Map<string, Challenge>()
let currentOtp = '123456'

const json = (body: unknown, status = 200) => Response.json(body, { status })
const error = (status: number, message: string, errors: Record<string, string[]> = {}, code?: string) =>
  json({ message, errors, ...(code ? { code } : {}), meta: {} }, status)
const publicUser = (user: MockUser): ApiUser => {
  const { password: _password, ...safe } = user
  return { ...safe, last_login: iso(now()) }
}
const authPayload = (user: MockUser) => {
  const access = token('demo-access')
  const refresh = token('demo-refresh')
  sessions.set(access, { user, refresh })
  refreshStore.set(refresh, user.id)
  const issued = now()
  return {
    message: 'Login successful.',
    user: publicUser(user),
    access_token: access,
    token_type: 'Bearer' as const,
    expires_at: iso(new Date(issued.getTime() + 2 * 60 * 60 * 1000)),
    refresh_token: refresh,
    refresh_expires_at: iso(new Date(issued.getTime() + 15 * 24 * 60 * 60 * 1000)),
  }
}
const byWhatsapp = (value: unknown) => users.find(user => user.whatsapp_number === String(value ?? '').trim())
const bearer = (authorization: string | null) => authorization?.replace(/^Bearer\s+/i, '') ?? ''

export function resetMockAuth() {
  sessions.clear()
  challenges.clear()
  currentOtp = '123456'
}

/** نقل HTTP وهمي لعقد /api/v1/auth فقط؛ الواجهة لا تعرف أن المصدر محلي. */
export async function mockAuthFetch(path: string, method: string, payload: unknown, authorization: string | null): Promise<Response> {
  const body = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>
  const user = byWhatsapp(body.whatsapp_number)

  if (path === '/api/v1/auth/login' && method === 'POST') {
    if (!user || !user.is_active) return error(422, 'The supplied credentials are invalid.', { whatsapp_number: ['The supplied credentials are invalid.'] }, 'credentials_invalid')
    if (body.password !== user.password) return error(422, 'The supplied credentials are invalid.', { password: ['The supplied credentials are invalid.'] }, 'credentials_invalid')
    const challenge = token('demo-challenge')
    challenges.set(challenge, { whatsapp: user.whatsapp_number, expires_at: iso(new Date(Date.now() + 10 * 60 * 1000)) })
    return json({
      requires_2fa: true,
      message: 'A verification code has been sent.',
      login_challenge: challenge,
      challenge_expires_at: iso(new Date(Date.now() + 10 * 60 * 1000)),
      request_reference: challenge.slice(0, 12),
    })
  }

  if (path === '/api/v1/auth/login/2fa' && method === 'POST') {
    const challenge = challenges.get(String(body.login_challenge ?? ''))
    if (!challenge || challenge.whatsapp !== user?.whatsapp_number) {
      return error(422, 'This login challenge is no longer available.', { login_challenge: ['This login challenge is no longer available.'] }, 'otp_exhausted')
    }
    if (String(body.otp ?? '') !== currentOtp) {
      return error(422, 'The verification code is invalid.', { otp: ['The verification code is invalid.'] }, 'otp_invalid')
    }
    challenges.delete(String(body.login_challenge ?? ''))
    return json(authPayload(user))
  }

  if (path === '/api/v1/auth/login/2fa/resend' && method === 'POST') {
    const challenge = challenges.get(String(body.login_challenge ?? ''))
    if (!challenge) return error(422, 'This login challenge is no longer available.', { login_challenge: ['This login challenge is no longer available.'] }, 'otp_exhausted')
    return json({ message: 'A new verification code has been sent.' })
  }

  if (path === '/api/v1/auth/refresh' && method === 'POST') {
    const refresh = String(body.refresh_token ?? '')
    const session = [...sessions.values()].find(value => value.refresh === refresh)
    const persistedUser = users.find(row => row.id === refreshStore.userId(refresh))
    const userForSession = session?.user ?? persistedUser
    if (!userForSession) return error(401, 'This session cannot be renewed. Sign in again.', { refresh_token: ['This session cannot be renewed. Sign in again.'] })
    const accessEntry = [...sessions.entries()].find(([, value]) => value.refresh === refresh)
    if (accessEntry) sessions.delete(accessEntry[0])
    refreshStore.remove(refresh)
    return json(authPayload(userForSession))
  }

  if (path === '/api/v1/auth/user' && method === 'GET') {
    const session = sessions.get(bearer(authorization))
    if (!session) return error(401, 'Unauthenticated.')
    return json({ user: publicUser(session.user) })
  }

  if ((path === '/api/v1/auth/logout' || path === '/api/v1/auth/logout-all') && method === 'POST') {
    sessions.delete(bearer(authorization))
    return json({ message: 'Logged out successfully.' })
  }

  if (path === '/api/v1/auth/user/password' && method === 'PUT') {
    const session = sessions.get(bearer(authorization))
    if (!session) return error(401, 'Unauthenticated.')
    if (body.current_password !== session.user.password) return error(422, 'كلمة المرور الحالية غير صحيحة.', { current_password: ['كلمة المرور الحالية غير صحيحة.'] })
    if (!body.password || body.password !== body.password_confirmation) return error(422, 'تأكيد كلمة المرور غير مطابق.', { password: ['تأكيد كلمة المرور غير مطابق.'] })
    session.user.password = String(body.password)
    return json({ message: 'Password changed successfully.' })
  }

  if (path === '/api/v1/auth/forgot-password' && method === 'POST') {
    return json({ message: 'If the account exists, a reset code has been sent.' })
  }

  if (path === '/api/v1/auth/reset-password' && method === 'POST') {
    if (!user || String(body.otp ?? '') !== currentOtp) return error(422, 'The verification code is invalid.', { otp: ['The verification code is invalid.'] }, 'otp_invalid')
    user.password = String(body.password ?? user.password)
    return json({ message: 'Password reset successfully.' })
  }

  if (path === '/api/v1/auth/activate' && method === 'POST') {
    if (String(body.whatsapp_number ?? '') !== '+963900000099' || String(body.code ?? '') !== 'DEMO1234') {
      return error(422, 'The invitation code is invalid.', { code: ['The invitation code is invalid.'] })
    }
    if (!body.password || body.password !== body.password_confirmation) {
      return error(422, 'تأكيد كلمة المرور غير مطابق.', { password: ['تأكيد كلمة المرور غير مطابق.'] })
    }
    let invited = byWhatsapp(body.whatsapp_number)
    if (!invited) {
      invited = {
        id: 'demo-admin-invited', name: 'موظف الدعم المفعّل', email: 'invited.support@demo.sakina.test', role: 'support_agent',
        whatsapp_number: '+963900000099', password: String(body.password), is_active: true, last_login: null, created_at: iso(now()),
      }
      users.push(invited)
    }
    invited.password = String(body.password)
    invited.is_active = true
    userStore.save(invited)
    return json({ message: 'Account activated successfully.', user: publicUser(invited) })
  }

  return error(404, 'The requested demo auth endpoint was not found.')
}

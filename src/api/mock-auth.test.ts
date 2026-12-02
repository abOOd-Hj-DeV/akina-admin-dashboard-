// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { stubBrowser } from '../test/storage'

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', '')
  vi.stubEnv('VITE_API_MOCK', 'true')
  stubBrowser()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('ينفذ الديمو عقد تسجيل الدخول نفسه: تحدي 2FA ثم جلسة قابلة للاستعادة', async () => {
  const { loginApi, verifyLogin2faApi, restoreSessionApi, logoutApi } = await import('./auth')

  const challenge = await loginApi('+963900000001', 'Demo123456')
  expect(challenge).toMatchObject({ requires_2fa: true })
  if (challenge === null || !('requires_2fa' in challenge)) throw new Error('expected 2fa challenge')

  const session = await verifyLogin2faApi('+963900000001', '123456', challenge.login_challenge)
  expect(session?.user.role).toBe('super_admin')
  expect(session?.access_token).toBeTruthy()

  const restored = await restoreSessionApi()
  expect(restored).toMatchObject({ role: 'super_admin' })

  await logoutApi()
})

it('يرفض الديمو رمز OTP خاطئاً بنفس شكل خطأ الـAPI', async () => {
  const { loginApi, verifyLogin2faApi } = await import('./auth')
  const challenge = await loginApi('+963900000001', 'Demo123456')
  if (!('requires_2fa' in challenge)) throw new Error('expected 2fa challenge')
  await expect(verifyLogin2faApi('+963900000001', '000000', challenge.login_challenge)).rejects.toMatchObject({
    status: 422,
    code: 'otp_invalid',
  })
})

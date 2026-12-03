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

it('ينجو تحديث جلسة الديمو من إعادة تحميل الصفحة', async () => {
  const first = await import('./auth')
  const challenge = await first.loginApi('+963900000001', 'Demo123456')
  if (!('requires_2fa' in challenge)) throw new Error('expected 2fa challenge')
  await first.verifyLogin2faApi('+963900000001', '123456', challenge.login_challenge)

  vi.resetModules()
  const second = await import('./auth')
  await expect(second.restoreSessionApi()).resolves.toMatchObject({ role: 'super_admin' })
})

it('يفعّل الديمو الحساب برمز ثماني الخانات كما يفرضه نموذج التفعيل', async () => {
  const { activateApi } = await import('./auth')
  await expect(activateApi('+963900000099', 'DEMO1234', 'Password123', 'Password123')).resolves.toMatchObject({
    user: { whatsapp_number: '+963900000099' },
  })
})

it('يحتفظ الديمو بالحساب المفعّل بعد إعادة تحميل الصفحة', async () => {
  const first = await import('./auth')
  await first.activateApi('+963900000099', 'DEMO1234', 'Password123', 'Password123')
  const challenge = await first.loginApi('+963900000099', 'Password123')
  if (!('requires_2fa' in challenge)) throw new Error('expected 2fa challenge')
  await first.verifyLogin2faApi('+963900000099', '123456', challenge.login_challenge)

  vi.resetModules()
  const second = await import('./auth')
  await expect(second.restoreSessionApi()).resolves.toMatchObject({ whatsapp_number: '+963900000099' })
})

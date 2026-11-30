// @vitest-environment happy-dom
import { act } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { installDom, mount } from '../test/dom'
import Login from './Login'

const auth = vi.hoisted(() => ({
  role: null,
  ready: true,
  apiLogin: vi.fn(),
  apiVerify2fa: vi.fn(),
  apiResend2fa: vi.fn(),
}))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../api/client', async importOriginal => ({
  ...await importOriginal<typeof import('../api/client')>(),
  API_MOCK: false,
}))

beforeEach(() => {
  installDom()
  vi.resetAllMocks()
})
afterEach(() => vi.unstubAllGlobals())

const fill = (el: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})

const submit = (scope: HTMLElement) => act(async () => {
  scope.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
})

async function mountLogin() {
  const view = mount()
  await view.render(<MemoryRouter><Login /></MemoryRouter>)
  await fill(view.container.querySelector('input[autocomplete=tel]')!, '0990000000')
  await fill(view.container.querySelector('input[type=password]')!, 'synthetic-password')
  await submit(view.container)
  return view
}

it.each([
  [503, 'otp_send_failed', 'تعذّر إرسال الرمز على واتساب. حاول بعد قليل.'],
  [429, 'otp_cooldown', 'يمكنك طلب رمز جديد بعد 30 ثانية.'],
])('shows %s %s below the credentials', async (status, code, message) => {
  auth.apiLogin.mockRejectedValue(new ApiError(status, '', undefined, code, { retry_after: 30 }))
  const view = await mountLogin()
  try {
    expect(view.container.querySelector('[role=alert]')?.textContent).toBe(message)
    expect(view.container.querySelector('[autocomplete=one-time-code]')).toBeNull()
  } finally {
    await view.unmount()
  }
})

it('shows delivery errors at form level on resend, but flags an invalid verification code', async () => {
  auth.apiLogin.mockResolvedValue('2fa')
  auth.apiResend2fa.mockRejectedValue(new ApiError(429, '', undefined, 'otp_cooldown', { retry_after: 30 }))
  auth.apiVerify2fa.mockRejectedValue(new ApiError(422, '', undefined, 'otp_invalid'))
  const view = await mountLogin()
  try {
    const otp = view.container.querySelector<HTMLInputElement>('[autocomplete=one-time-code]')!
    const resend = Array.from(view.container.querySelectorAll('button')).find(b => b.textContent === 'إعادة إرسال الرمز')!
    await act(async () => resend.click())
    expect(resend.disabled).toBe(true)
    expect(view.container.querySelector('form > [role=alert]')?.textContent).toContain('30 ثانية')
    expect(otp.getAttribute('aria-invalid')).toBeNull()
    await fill(otp, '123456')
    await submit(view.container)
    expect(otp.getAttribute('aria-invalid')).toBe('true')
  } finally {
    await view.unmount()
  }
})

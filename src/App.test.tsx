// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installDom, mount } from './test/dom'
import { json } from './test/storage'

const fetchApi = vi.fn()
const user = { user: { id: 'test-user', name: 'حساب تجريبي', role: 'content_manager' }, access_token: 'synthetic-access', refresh_token: 'synthetic-refresh' }

beforeEach(() => {
  vi.resetModules()
  installDom()
  sessionStorage.clear()
  vi.stubEnv('VITE_API_URL', '')
  vi.stubEnv('VITE_API_MOCK', 'false')
  fetchApi.mockReset().mockImplementation(async (path: string) => {
    if (path === '/api/v1/auth/login') return json({ requires_2fa: true, login_challenge: 'synthetic-challenge' })
    if (path === '/api/v1/auth/login/2fa') return json(user)
    if (path === '/api/v1/auth/activate' || path === '/api/v1/auth/forgot-password' || path === '/api/v1/auth/reset-password') return json({})
    if (path.includes('/faqs?')) return json({ data: [], pagination: { current_page: 1, last_page: 1, total: 0 } })
    return json({}, 403)
  })
  vi.stubGlobal('fetch', fetchApi)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const setHistory = (older: string, current: string) => {
  window.history.replaceState({ idx: 0 }, '', older)
  window.history.pushState({ idx: 1 }, '', current)
}

const fill = (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})

const submit = (scope: HTMLElement) => act(async () => {
  scope.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
})

it.each(['/activate', '/forgot-password', '/login'])('does not reopen %s on Back after a verified login', async previous => {
  setHistory(previous, '/login')
  const { default: App } = await import('./App')
  const view = mount()
  try {
    await view.render(<App />)
    await fill(view.container.querySelector('input[autocomplete=tel]')!, '0990000000')
    await fill(view.container.querySelector('input[type=password]')!, 'Synthetic1')
    await submit(view.container)
    await fill(view.container.querySelector('input[autocomplete=one-time-code]')!, '123456')
    await submit(view.container)
    expect(window.location.pathname).toBe('/faqs')
    await act(async () => window.history.back())
    expect(window.history.state.idx).toBe(0)
    expect(window.location.pathname).toBe('/faqs')
    expect(view.container.querySelector('[autocomplete=one-time-code]')).toBeNull()
    expect(view.container.querySelector('[type=password]')).toBeNull()
  } finally {
    await view.unmount()
  }
})

it.each([
  ['/activate', 'ABC12345', 'تم تفعيل الحساب'],
  ['/forgot-password', '123456', 'تم تغيير كلمة المرور'],
])('replaces completed %s with login, including on Back and Forward', async (path, code, message) => {
  setHistory('/login', path)
  const { default: App } = await import('./App')
  const view = mount()
  try {
    await view.render(<App />)
    await fill(view.container.querySelector('input[autocomplete=tel]')!, '0990000000')
    if (path === '/forgot-password') await submit(view.container)
    await fill(view.container.querySelector('input[autocomplete=one-time-code]')!, code)
    const [password, confirmation] = view.container.querySelectorAll<HTMLInputElement>('input[type=password]')
    await fill(password, 'Synthetic1')
    await fill(confirmation, 'Synthetic1')
    await submit(view.container)
    expect(window.location.pathname).toBe('/login')
    expect(view.container.querySelector('[role=status]')?.textContent).toContain(message)
    await act(async () => window.history.back())
    expect(window.location.pathname).toBe('/login')
    await act(async () => window.history.forward())
    expect(window.location.pathname).toBe('/login')
    expect(view.container.querySelector('[autocomplete=one-time-code]')).toBeNull()
  } finally {
    await view.unmount()
  }
})

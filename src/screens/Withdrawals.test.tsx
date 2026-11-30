// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installDom, mount } from '../test/dom'
import type { Role } from '../types'

const auth = vi.hoisted(() => ({ role: 'admin' as Role, ready: true }))
vi.mock('../auth/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => auth,
}))

const path = '/api/v1/admin/withdrawals'
const financePath = '/api/v1/admin/finance/summary'
const noteError = 'يرجى تصحيح ملاحظة المراجعة.'
const fetchApi = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
const withdrawals = [
  { id: 'approve-row', status: 'pending', payout_details: { method: 'bank_transfer', holder_name: 'اسم تجريبي', account: 'TEST-1234' } },
  { id: 'reject-row', status: 'pending', payout_details: { method: 'paypal', account: 'sample@example.test' } },
  { id: 'paid-row', status: 'approved', payout_details: { method: 'wise', account: 'wise@example.test' } },
]
let rows: (typeof withdrawals[number] & { currency?: string })[]
let rejectNote: boolean

beforeEach(() => {
  vi.resetModules()
  installDom()
  vi.stubEnv('VITE_API_URL', '')
  vi.stubEnv('VITE_API_MOCK', 'false')
  auth.role = 'admin'
  window.history.replaceState({}, '', '/withdrawals')
  rows = withdrawals.map(row => ({ ...row }))
  rejectNote = false
  fetchApi.mockReset().mockImplementation(async (url, init) => {
    if (url === '/api/v1/admin/notifications') return Response.json({ data: [] })
    if (url === financePath) return Response.json({ data: { currency: 'EUR' } })
    if (url.startsWith(`${path}?`)) {
      const status = new URL(url, 'http://localhost').searchParams.get('status') ?? 'pending'
      const data = rows.filter(row => row.status === status).map(row => ({
        ...row, therapist_id: 'synthetic-therapist', amount: 25, created_at: '2026-01-01T00:00:00Z',
      }))
      return Response.json({ data, pagination: { current_page: 1, last_page: 1, total: data.length } })
    }
    if (url.endsWith('/review')) {
      if (rejectNote) return Response.json({ message: 'Validation failed', errors: { note: [noteError] } }, { status: 422 })
      const row = rows.find(item => url === `${path}/${item.id}/review`)!
      const { action } = JSON.parse(String(init?.body))
      row.status = action === 'paid' ? 'paid' : `${action}d`
      return Response.json({ data: row })
    }
    throw new Error('Unexpected request')
  })
  vi.stubGlobal('fetch', fetchApi)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const click = (scope: HTMLElement, label: string) => act(async () => {
  const button = Array.from(scope.querySelectorAll('button')).find(b => b.textContent?.trim() === label)
  expect(button).toBeDefined()
  button?.click()
})

const showPayout = 'إظهار بيانات الدفع'

it.each([true, false])('uses withdrawal currency before the summary fallback (some currency missing: %s)', async missing => {
  rows[0].currency = 'JPY'
  if (!missing) rows[1].currency = 'CAD'
  const { default: App } = await import('../App')
  const view = mount()
  try {
    await view.render(<App />)
    const amounts = Array.from(view.container.querySelectorAll('strong')).map(amount => amount.textContent)
    const formatted = (25).toLocaleString('ar', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    expect(amounts).toContain(`${formatted} JPY`)
    expect(amounts).toContain(`${formatted} ${missing ? 'EUR' : 'CAD'}`)
    expect(fetchApi.mock.calls.filter(([url]) => url === financePath)).toHaveLength(missing ? 1 : 0)
  } finally {
    await view.unmount()
  }
})

it.each(['موافقة', 'رفض', 'تسجيل الدفع'])('shows the server’s note error under the field on 422 when reviewing with %s', async action => {
  rejectNote = true
  const { default: App } = await import('../App')
  const view = mount()
  try {
    await view.render(<App />)
    if (action === 'تسجيل الدفع') {
      const status = view.container.querySelector<HTMLSelectElement>('select')!
      await act(async () => {
        status.value = 'approved'
        status.dispatchEvent(new Event('change', { bubbles: true }))
      })
    }
    await click(view.container, action)
    const note = view.container.querySelector('textarea')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, 'ملاحظة تجريبية')
      note.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(view.container, 'تأكيد')
    const error = note.parentElement?.nextElementSibling
    expect(error?.textContent).toBe(noteError)
    expect(note.getAttribute('aria-describedby')).toBe(error?.id)
    expect(view.container.textContent).not.toContain('تعذّرت مراجعة طلب السحب')
    expect(note.value).toBe('ملاحظة تجريبية')
  } finally {
    await view.unmount()
  }
})

function expectPayoutHidden(scope: HTMLElement) {
  for (const { payout_details } of withdrawals) {
    expect(scope.innerHTML).not.toContain(payout_details.account)
    if (payout_details.holder_name) expect(scope.innerHTML).not.toContain(payout_details.holder_name)
  }
}

it('denies direct access to payout details for finance partners', async () => {
  auth.role = 'finance_partner'
  const { default: App } = await import('../App')
  const view = mount()
  try {
    await view.render(<App />)
    expect(view.container.textContent).toContain('غير مصرح')
    expect(view.container.querySelector('nav a[href="/withdrawals"]')).toBeNull()
    expect(fetchApi.mock.calls.some(([url]) => url.startsWith(path))).toBe(false)
  } finally {
    await view.unmount()
  }
})

it('only reveals payout details on request for the active row and hides them on switch or cancel', async () => {
  const { default: App } = await import('../App')
  const view = mount()
  try {
    await view.render(<App />)
    expectPayoutHidden(view.container)
    expect(view.container.textContent).toContain('•••• 1234')
    expect(view.container.textContent).not.toContain(showPayout)
    const bank = Array.from(view.container.querySelectorAll('dl')).find(details => details.textContent?.includes('تحويل مصرفي'))!.parentElement!
    const paypal = Array.from(view.container.querySelectorAll('dl')).find(details => details.textContent?.includes('PayPal'))!.parentElement!

    await click(bank, 'موافقة')
    expectPayoutHidden(view.container)
    await click(bank, showPayout)
    expect(bank.querySelector('form')?.textContent).toContain('TEST-1234')
    expect(bank.querySelector('form')?.textContent).toContain('اسم تجريبي')
    expect(paypal.textContent).not.toContain('sample@example.test')
    await click(paypal, 'رفض')
    expectPayoutHidden(view.container)
    expect(bank.querySelector('form')).toBeNull()
    await click(paypal, showPayout)
    expect(paypal.querySelector('form')?.textContent).toContain('sample@example.test')
    await click(paypal, 'إلغاء')
    expectPayoutHidden(view.container)
    await click(paypal, 'رفض')
    expectPayoutHidden(view.container)
  } finally {
    await view.unmount()
  }
})

it('supports approve, reject with a reason, and paid without retaining revealed payout details', async () => {
  const { default: App } = await import('../App')
  const view = mount()
  try {
    await view.render(<App />)
    expect(view.container.querySelector('nav a[href="/withdrawals"]')).not.toBeNull()
    expect(view.container.textContent).toContain('تحويل مصرفي')
    expect(view.container.textContent).toContain('PayPal')
    await click(view.container, 'موافقة')
    await click(view.container, showPayout)
    expect(view.container.textContent).toContain('TEST-1234')
    expect(view.container.textContent).toContain('اسم تجريبي')
    await click(view.container, 'تأكيد')
    expectPayoutHidden(view.container)
    await click(view.container, 'رفض')
    await click(view.container, showPayout)
    await click(view.container, 'تأكيد')
    expect(rows.find(row => row.id === 'reject-row')?.status).toBe('pending')
    const note = view.container.querySelector('textarea')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, 'بيانات الحساب غير مطابقة')
      note.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(view.container, 'تأكيد')
    expectPayoutHidden(view.container)
    const status = view.container.querySelector<HTMLSelectElement>('[aria-label="حالة طلب السحب"]')!
    await act(async () => {
      status.value = 'approved'
      status.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(view.container.textContent).toContain('Wise')
    const wiseCard = Array.from(view.container.querySelectorAll<HTMLElement>('dl')).find(details => details.textContent?.includes('Wise'))!.parentElement!
    await click(wiseCard, 'تسجيل الدفع')
    await click(wiseCard, showPayout)
    expect(wiseCard.textContent).toContain('wise@example.test')
    await click(wiseCard, 'تأكيد')
    expectPayoutHidden(view.container)
    const reviews = fetchApi.mock.calls.filter(([url]) => url.endsWith('/review'))
    expect(reviews.map(([url, init]) => [url, JSON.parse(String(init?.body))])).toEqual([
      [`${path}/approve-row/review`, { action: 'approve' }],
      [`${path}/reject-row/review`, { action: 'reject', note: 'بيانات الحساب غير مطابقة' }],
      [`${path}/paid-row/review`, { action: 'paid' }],
    ])
  } finally {
    await view.unmount()
  }
})

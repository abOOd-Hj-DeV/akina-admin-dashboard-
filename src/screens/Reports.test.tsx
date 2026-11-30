// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import type { Role } from '../types'
import { installDom, mount } from '../test/dom'

const auth = vi.hoisted(() => ({ role: 'finance_partner' as Role | null }))
const fetchApi = vi.fn()
const financeUrl = '/api/v1/admin/finance/summary'

const summary = {
  currency: 'USD',
  payments: {
    approved: { count: 2, amount: '135.50' },
    pending: { count: 3, amount: '57.00' },
    rejected: { count: 1, amount: '13.00' },
  },
  subscriptions: { approved: 2, pending: 3 },
  withdrawals: {
    pending: { count: 1, amount: '20.00' },
    approved: { count: 0, amount: '0.00' },
    rejected: { count: 0, amount: '0.00' },
    paid: { count: 1, amount: '18.00' },
  },
  daily: [{ date: '2026-01-04', approved_amount: '15.50' }],
  monthly: [{ month: '2026-01', approved_amount: '135.50' }],
}

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ role: auth.role }) }))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', '')
  vi.stubEnv('VITE_API_MOCK', 'false')
  installDom()
  auth.role = 'finance_partner'
  fetchApi.mockReset().mockImplementation(async (url: string) => {
    if (url === financeUrl) return Response.json({ data: summary })
    return Response.json({}, { status: 403 })
  })
  vi.stubGlobal('fetch', fetchApi)
})

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('Financial summary reports', () => {
  it('shows placeholders instead of zero counts and amounts while loading and after failure', async () => {
    const request = deferred<Response>()
    fetchApi.mockReturnValue(request.promise)
    const { default: Reports } = await import('./Reports')
    const view = mount()
    await view.render(<MemoryRouter><Reports /></MemoryRouter>)

    expect(view.container.textContent).toContain('…')
    expect(view.container.textContent).not.toContain('0 عملية')
    expect(view.container.textContent).not.toContain('0 SR')

    await act(async () => {
      request.reject(new Error('summary unavailable'))
      await request.promise.catch(() => undefined)
    })
    expect(view.container.textContent).toContain('—')
    expect(view.container.textContent).not.toContain('0 عملية')
    expect(view.container.textContent).not.toContain('0 SR')
    await view.unmount()
  })

  it('gets only aggregates for the finance partner and uses the API currency and totals', async () => {
    const { default: Reports } = await import('./Reports')
    const view = mount()
    try {
      await view.render(<MemoryRouter><Reports /></MemoryRouter>)
      expect(fetchApi.mock.calls.map(([url]) => url)).toEqual([financeUrl])
      expect(view.container.textContent).toContain('135.50 USD')
      expect(view.container.textContent).toContain('57.00 USD')
      expect(view.container.textContent).toContain('15.50 USD')
      expect(view.container.textContent).toContain('18.00 USD')
      expect(view.container.textContent).not.toContain(' SR')
      expect(view.container.querySelectorAll('table')).toHaveLength(2)
    } finally {
      await view.unmount()
    }
  })

  it('shows synthetic finance aggregates in demo mode without fetching from the API', async () => {
    vi.stubEnv('VITE_API_MOCK', 'true')
    const { default: Reports } = await import('./Reports')
    const view = mount()
    try {
      await view.render(<MemoryRouter><Reports /></MemoryRouter>)
      expect(fetchApi).not.toHaveBeenCalled()
      expect(view.container.textContent).toContain('2200.00 USD')
      expect(view.container.textContent).toContain('5600.00 USD')
      expect(view.container.querySelectorAll('table')).toHaveLength(2)
    } finally {
      await view.unmount()
    }
  })
})

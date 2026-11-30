// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import type { Role } from '../types'
import { installDom, mount } from '../test/dom'

const services = vi.hoisted(() => ({
  countOpenRedFlags: vi.fn(),
  getFinanceSummary: vi.fn(),
  getOverview: vi.fn(),
  listDocRequests: vi.fn(),
  listPayments: vi.fn(),
  listRedFlags: vi.fn(),
  listTickets: vi.fn(),
  listWithdrawals: vi.fn(),
  activityFeed: vi.fn(),
}))
const auth = vi.hoisted(() => ({ role: 'admin' as Role | null }))

vi.mock('../services/data', () => services)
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
  auth.role = 'admin'
  services.countOpenRedFlags.mockReset()
  services.getFinanceSummary.mockReset()
  services.getOverview.mockReset().mockResolvedValue(null)
  services.listDocRequests.mockReset().mockResolvedValue([])
  services.listPayments.mockReset().mockResolvedValue([])
  services.listRedFlags.mockReset().mockResolvedValue([])
  services.listTickets.mockReset().mockResolvedValue([])
  services.listWithdrawals.mockReset().mockResolvedValue([])
  services.activityFeed.mockReset().mockResolvedValue([])
})

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('Dashboard data states', () => {
  it('shows an ellipsis while the red-flag count is pending, then an error instead of zero', async () => {
    const count = deferred<number>()
    services.countOpenRedFlags.mockReturnValue(count.promise)
    const { default: Dashboard } = await import('./Dashboard')
    const view = mount()
    await view.render(<MemoryRouter><Dashboard /></MemoryRouter>)

    expect(view.container.textContent).toContain('حالات الخطر…')
    expect(view.container.textContent).not.toContain('حالات الخطر0')
    expect(services.listRedFlags).not.toHaveBeenCalled()
    expect(services.getFinanceSummary).not.toHaveBeenCalled()

    await act(async () => { count.reject(new Error('stats unavailable')); await count.promise.catch(() => undefined) })
    expect(view.container.textContent).toContain('حالات الخطر—')
    expect(view.container.textContent).not.toContain('حالات الخطر0')
    expect(view.container.querySelector('[title="تعذّر التحميل"]')).not.toBeNull()
    await view.unmount()
  })

  it('shows finance aggregates without requesting payment or withdrawal queues', async () => {
    auth.role = 'finance_partner'
    services.getFinanceSummary.mockResolvedValue({
      currency: 'EUR',
      payments: { pending: { count: 3, amount: '72.50' }, approved: { count: 7, amount: '280.00' } },
      withdrawals: { pending: { count: 2, amount: '30.00' } },
    })
    const { default: Dashboard } = await import('./Dashboard')
    const view = mount()
    await view.render(<MemoryRouter><Dashboard /></MemoryRouter>)

    expect(services.listPayments).not.toHaveBeenCalled()
    expect(services.listWithdrawals).not.toHaveBeenCalled()
    expect(view.container.textContent).not.toContain('حوالات جديدة')
    expect(view.container.textContent).not.toContain('قوائم الانتظار المباشرة')
    expect(view.container.textContent).not.toContain('طلب تصفية')
    expect(view.container.querySelector('a[href="/reports"]')).not.toBeNull()
    expect(services.getFinanceSummary).toHaveBeenCalledTimes(1)
    const summary = view.container.querySelector('[aria-label="الملخص المالي"]')
    expect(summary?.textContent).toContain('حوالات قيد المراجعة72.50 EURعدد الحوالات: 3')
    expect(summary?.textContent).toContain('حوالات معتمدة280.00 EURعدد الحوالات: 7')
    expect(summary?.textContent).toContain('طلبات سحب قيد المراجعة30.00 EURعدد الطلبات: 2')
    await view.unmount()
  })

  it('shows placeholders rather than invented finance totals while loading and on failure', async () => {
    auth.role = 'finance_partner'
    const request = deferred<never>()
    services.getFinanceSummary.mockReturnValue(request.promise)
    const { default: Dashboard } = await import('./Dashboard')
    const view = mount()
    try {
      await view.render(<MemoryRouter><Dashboard /></MemoryRouter>)
      const summary = view.container.querySelector('[aria-label="الملخص المالي"]')
      expect(summary).not.toBeNull()
      expect(summary?.textContent).toContain('حوالات قيد المراجعة…')
      expect(summary?.textContent).not.toContain('عدد الحوالات: 0')
      await act(async () => { request.reject(new Error('summary unavailable')); await request.promise.catch(() => undefined) })
      expect(summary?.textContent).toContain('حوالات قيد المراجعة—')
      expect(summary?.textContent).not.toContain('عدد الحوالات: 0')
      expect(summary?.querySelector('[title="تعذّر التحميل"]')).not.toBeNull()
    } finally {
      await view.unmount()
    }
  })
})

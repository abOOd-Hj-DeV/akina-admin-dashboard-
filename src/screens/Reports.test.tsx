// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import type { Role } from '../types'
import { installDom, mount } from '../test/dom'

const auth = vi.hoisted(() => ({ role: 'finance_partner' as Role | null }))
const fetchApi = vi.fn()
const financeUrl = '/api/v1/admin/finance/summary'
const clinicalUrl = '/api/v1/admin/reports/clinical'

const revenue = {
  currency: 'USD',
  period: { from: null, to: null },
  revenue: { approved_count: 2, approved_amount: '135.50' },
  daily: [{ date: '2026-01-04', approved_amount: '15.50' }],
  monthly: [{ month: '2026-01', approved_amount: '135.50' }],
}

// ما يعيده الخادم للمدير والمدير الرئيسي فقط
const operational = {
  ...revenue,
  payments: {
    approved: { count: 2, amount: '135.50' },
    pending: { count: 3, amount: '57.00' },
    rejected: { count: 1, amount: '13.00' },
  },
  subscriptions: { approved: 2, pending: 3 },
  withdrawals: {
    pending: { count: 1, amount: '20.00' },
    approved: { count: 0, amount: '0.00' },
    rejected: { count: 1, amount: '9.00' },
    paid: { count: 1, amount: '18.00' },
    total: { count: 2, amount: '38.00' },
  },
}

const clinical = {
  period: { from: null, to: null },
  red_flags: { open_by_priority: { high: 2, medium: 1, low: 0 }, open_unassigned: 1, opened_in_period: 4, resolved_in_period: 1 },
  sessions: { completed_in_period: 6 },
  assessments: { completed_in_period: 5 },
  modules: { completed_in_period: 9 },
  patients: { by_compliance: { high: 3, medium: 2, low: 1 } },
  pending_therapist_switches: 2,
}

const path = (url: string) => url.split('?')[0]
const setDate = async (view: ReturnType<typeof mount>, label: string, value: string) => {
  const input = view.container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const submitPeriod = (view: ReturnType<typeof mount>) => act(async () => {
  view.container.querySelector('form[aria-label="فترة التقرير"]')!
    .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
})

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
    if (path(url) === financeUrl) return Response.json({ data: auth.role === 'finance_partner' ? revenue : operational })
    if (path(url) === clinicalUrl) return Response.json({ data: clinical })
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

  it('shows the finance partner approved revenue only, with no payment, withdrawal or subscription detail', async () => {
    const { default: Reports } = await import('./Reports')
    const view = mount()
    try {
      await view.render(<MemoryRouter><Reports /></MemoryRouter>)
      expect(fetchApi.mock.calls.map(([url]) => url)).toEqual([financeUrl])
      const text = view.container.textContent
      expect(text).toContain('الإيرادات المعتمدة في الفترة135.50 USD2 حوالة معتمدة')
      expect(text).toContain('15.50 USD')
      expect(text).not.toContain(' SR')
      for (const hidden of ['سحوبات', 'السحب', 'الاشتراكات', 'قيد المراجعة', 'مرفوض']) expect(text).not.toContain(hidden)
      expect(view.container.querySelectorAll('table')).toHaveLength(2)
    } finally {
      await view.unmount()
    }
  })

  it('shows total and pending withdrawals as separate indicators to the admin', async () => {
    auth.role = 'admin'
    const { default: Reports } = await import('./Reports')
    const view = mount()
    try {
      await view.render(<MemoryRouter><Reports /></MemoryRouter>)
      const text = view.container.textContent
      expect(text).toContain('إجمالي السحوبات38.00 USD2 طلب (بدون المرفوضة)')
      expect(text).toContain('سحوبات معلّقة20.00 USD1 طلب')
      expect(text).toContain('57.00 USD')
    } finally {
      await view.unmount()
    }
  })

  it('sends the chosen period to the server and tells an empty period apart from a failure', async () => {
    const { default: Reports } = await import('./Reports')
    const view = mount()
    try {
      await view.render(<MemoryRouter><Reports /></MemoryRouter>)
      fetchApi.mockImplementation(async () => Response.json({ data: {
        ...revenue, period: { from: '2026-03-01', to: '2026-03-31' },
        revenue: { approved_count: 0, approved_amount: '0.00' }, daily: [], monthly: [],
      } }))
      await setDate(view, 'من تاريخ', '2026-03-01')
      await setDate(view, 'إلى تاريخ', '2026-03-31')
      await submitPeriod(view)
      expect(fetchApi.mock.calls.at(-1)?.[0]).toBe(`${financeUrl}?from=2026-03-01&to=2026-03-31`)
      expect(view.container.textContent).toContain('0.00 USD')
      expect(view.container.textContent).toContain('لا توجد إيرادات معتمدة في هذه الفترة')
      expect(view.container.querySelector('[title="تعذّر التحميل"]')).toBeNull()

      const calls = fetchApi.mock.calls.length
      await setDate(view, 'من تاريخ', '2026-04-01')
      await submitPeriod(view)
      expect(fetchApi.mock.calls).toHaveLength(calls)
      expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('تاريخ البداية بعد تاريخ النهاية')
    } finally {
      await view.unmount()
    }
  })

  it('gives the clinical supervisor aggregate clinical indicators without calling finance or the admin overview', async () => {
    auth.role = 'clinical_supervisor'
    const { default: Reports } = await import('./Reports')
    const view = mount()
    try {
      await view.render(<MemoryRouter><Reports /></MemoryRouter>)
      expect(fetchApi.mock.calls.map(([url]) => url)).toEqual([clinicalUrl])
      const text = view.container.textContent
      expect(text).toContain('تنبيهات مفتوحة32 حرجة · 1 بلا مسؤول')
      expect(text).toContain('جلسات مكتملة في الفترة6')
      expect(text).toContain('طلبات تغيير معالج معلّقة2')
      expect(text).not.toContain('USD')
      expect(view.container.querySelector('[aria-label="الملخص المالي"]')).toBeNull()
    } finally {
      await view.unmount()
    }
  })

  it('shows a forbidden clinical report as an error, never as zeros', async () => {
    auth.role = 'clinical_supervisor'
    fetchApi.mockImplementation(async () => Response.json({ message: 'غير مصرح.' }, { status: 403 }))
    const { default: Reports } = await import('./Reports')
    const view = mount()
    try {
      await view.render(<MemoryRouter><Reports /></MemoryRouter>)
      expect(view.container.querySelector('[title="تعذّر التحميل"]')).not.toBeNull()
      expect(view.container.textContent).not.toMatch(/تنبيهات مفتوحة0/)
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
      expect(view.container.textContent).not.toContain('5600.00 USD')
      expect(view.container.querySelectorAll('table')).toHaveLength(2)
    } finally {
      await view.unmount()
    }
  })
})

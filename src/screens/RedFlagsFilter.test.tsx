// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Role } from '../types'
import { installDom, mount } from '../test/dom'

const { auth, redFlags, redFlagCounts } = vi.hoisted(() => ({
  auth: { role: 'clinical_supervisor' as Role },
  redFlags: vi.fn(),
  redFlagCounts: vi.fn(),
}))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../api/admin', () => ({ adminApi: { redFlags, redFlagCounts } }))

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_MOCK', 'false')
  installDom()
  redFlagCounts.mockReset().mockResolvedValue({ data: { open: { high: 1 } } })
  redFlags.mockReset().mockImplementation(async ({ status }) => {
    const closed = status === 'resolved'
    return {
      data: [{
        id: closed ? 'closed-fixture' : 'open-fixture',
        patient_name: closed ? 'مريض بلاغ مغلق' : 'مريض بلاغ مفتوح',
        patient_whatsapp: '+963900000000',
        status: closed ? 'resolved' : 'open',
        source: 'manual_support',
        type: 'safety',
        priority: 'high',
        allowed_decisions: ['reactivate'],
        action_taken: closed ? 'ملاحظة سابقة.\n\nملاحظة رفع التعليق.' : null,
        created_at: '2026-04-01T06:00:00Z',
      }],
      pagination: { current_page: 1, last_page: 1, total: 1 },
    }
  })
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it('switches the supervisor to server-filtered closed cases with read-only notes', async () => {
  auth.role = 'clinical_supervisor'
  const { default: RedFlags } = await import('./RedFlags')
  const view = mount()
  try {
    await view.render(<RedFlags />)
    expect(view.container.textContent).toContain('مريض بلاغ مفتوح')
    expect(view.container.textContent).toContain('تسجيل قرار المراجعة')
    const filter = view.container.querySelector<HTMLSelectElement>('select')!
    expect(filter.selectedOptions[0].textContent).toBe('مفتوحة')
    expect(filter.querySelector('option[value="resolved"]')?.textContent).toBe('مغلقة')
    await act(async () => {
      filter.value = 'resolved'
      filter.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(redFlags).toHaveBeenLastCalledWith({ status: 'resolved', page: 1 })
    expect(view.container.textContent).not.toContain('مريض بلاغ مفتوح')
    expect(view.container.textContent).toContain('مريض بلاغ مغلق')
    expect(view.container.textContent).toContain('طلب دعم عاجل من التطبيق')
    expect(view.container.querySelector('pre')?.textContent).toBe('ملاحظة سابقة.\n\nملاحظة رفع التعليق.')
    expect(view.container.querySelector('button, a, form')).toBeNull()
    expect(view.container.textContent).toContain('1 حالة مفتوحة')
  } finally {
    await view.unmount()
  }
})

it('keeps non-clinical Admin on counts only', async () => {
  auth.role = 'admin'
  const { default: RedFlags } = await import('./RedFlags')
  const view = mount()
  try {
    await view.render(<RedFlags />)
    expect(view.container.textContent).toContain('1 حالة مفتوحة')
    expect(view.container.querySelector('select')).toBeNull()
    expect(redFlags).not.toHaveBeenCalled()
  } finally {
    await view.unmount()
  }
})

// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Role } from '../types'
import { installDom, mount } from '../test/dom'

const { auth, redFlags, redFlagCounts, redFlagAssignees, assignRedFlag, redFlagContact } = vi.hoisted(() => ({
  redFlagContact: vi.fn(),
  auth: { role: 'clinical_supervisor' as Role },
  redFlags: vi.fn(),
  redFlagCounts: vi.fn(),
  redFlagAssignees: vi.fn(),
  assignRedFlag: vi.fn(),
}))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../api/admin', () => ({ adminApi: { redFlags, redFlagCounts, redFlagAssignees, assignRedFlag, redFlagContact } }))

const newAssigneeId = '1a111111-1111-4111-8111-111111111111'
let assigneeName: string
let canReveal: boolean

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_MOCK', 'false')
  installDom()
  assigneeName = 'مشرف الاختبار'
  canReveal = true
  redFlagContact.mockReset().mockResolvedValue({ data: { patient_name: 'مريض اصطناعي للتواصل', patient_whatsapp: '+963 900 000 000' } })
  redFlagAssignees.mockReset().mockResolvedValue({ data: [{ id: newAssigneeId, name: 'مشرفة الاختبار الجديدة' }] })
  assignRedFlag.mockReset().mockImplementation(async () => { assigneeName = 'مشرفة الاختبار الجديدة' })
  redFlagCounts.mockReset().mockResolvedValue({ data: { open: { high: 1 } } })
  redFlags.mockReset().mockImplementation(async ({ status }) => {
    const closed = status === 'resolved'
    const flag = {
      id: closed ? 'closed-fixture' : 'open-fixture',
      description: closed ? 'وصف بلاغ مغلق' : 'وصف بلاغ مفتوح',
      status: closed ? 'resolved' : 'open',
      source: 'manual_support',
      type: 'safety',
      priority: 'high',
      allowed_decisions: ['reactivate'],
      action_taken: closed ? 'ملاحظة سابقة.\n\nملاحظة رفع التعليق.' : null,
      created_at: '2026-04-01T06:00:00Z',
    }
    const data = closed ? [flag] : [flag, {
      ...flag,
      id: 'assigned-fixture',
      description: 'وصف بلاغ مسند',
      status: 'assigned',
      can_reveal_contact: canReveal,
      assignee_name: assigneeName,
      allowed_decisions: ['keep_hold'],
    }]
    return {
      data,
      pagination: { current_page: 1, last_page: 1, total: data.length },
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
    expect(view.container.textContent).toContain('وصف بلاغ مفتوح')
    expect(view.container.textContent).toContain('تسجيل قرار المراجعة')
    const filter = view.container.querySelector<HTMLSelectElement>('select')!
    expect(filter.selectedOptions[0].textContent).toBe('مفتوحة')
    expect(filter.querySelector('option[value="resolved"]')?.textContent).toBe('مغلقة')
    expect(view.container.textContent).toContain('وصف بلاغ مسند')
    const decisionButtons = [...view.container.querySelectorAll('button')]
      .filter(button => button.textContent === 'تسجيل قرار المراجعة')
    expect(decisionButtons).toHaveLength(2)
    await act(async () => decisionButtons[1].click())
    expect(view.container.querySelector('form')?.textContent).toContain('إبقاء الحساب معلّقًا')
    await act(async () => {
      filter.value = 'resolved'
      filter.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(redFlags).toHaveBeenLastCalledWith({ status: 'resolved', page: 1 })
    expect(view.container.textContent).not.toContain('وصف بلاغ مفتوح')
    expect(view.container.textContent).not.toContain('وصف بلاغ مسند')
    expect(view.container.textContent).toContain('وصف بلاغ مغلق')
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
    expect(redFlagAssignees).not.toHaveBeenCalled()
  } finally {
    await view.unmount()
  }
})

it('changes the assigned staff member by name without exposing UUIDs in labels', async () => {
  auth.role = 'clinical_supervisor'
  const { default: RedFlags } = await import('./RedFlags')
  const view = mount()
  try {
    await view.render(<RedFlags />)
    expect(redFlagAssignees).not.toHaveBeenCalled()
    const buttons = [...view.container.querySelectorAll('button')].filter(button => button.textContent === 'تغيير المكلّف')
    expect(buttons).toHaveLength(2)
    await act(async () => buttons[1].click())
    const select = view.container.querySelector<HTMLSelectElement>('form select')!
    expect(select.textContent).toContain('مشرفة الاختبار الجديدة')
    expect(view.container.textContent).not.toContain(newAssigneeId)
    await act(async () => {
      select.value = newAssigneeId
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => view.container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(assignRedFlag).toHaveBeenCalledWith('assigned-fixture', newAssigneeId)
    expect(view.container.textContent).toContain('المكلّف: مشرفة الاختبار الجديدة')
  } finally {
    await view.unmount()
  }
})

const revealButtons = (root: HTMLElement) => [...root.querySelectorAll('button')].filter(button => button.textContent?.startsWith('إظهار بيانات التواصل'))

it('reveals contact only on request, for the flag the server allows, and drops it once access ends', async () => {
  auth.role = 'clinical_supervisor'
  const { default: RedFlags } = await import('./RedFlags')
  const view = mount()
  try {
    await view.render(<RedFlags />)
    expect(redFlagContact).not.toHaveBeenCalled()
    expect(view.container.innerHTML).not.toMatch(/مريض اصطناعي للتواصل|wa\.me/)
    // الحالة غير المسندة إليه لا تعرض زر الكشف
    expect(revealButtons(view.container)).toHaveLength(1)

    await act(async () => revealButtons(view.container)[0].click())
    expect(redFlagContact).toHaveBeenCalledTimes(1)
    expect(redFlagContact).toHaveBeenCalledWith('assigned-fixture')
    expect(view.container.textContent).toContain('مريض اصطناعي للتواصل')
    expect(view.container.querySelector('a')?.getAttribute('href')).toBe('https://wa.me/963900000000')

    // نُقل التكليف: الخادم لم يعد يسمح، فتسقط الهوية من الشاشة مع أول تحديث
    canReveal = false
    const filter = view.container.querySelector<HTMLSelectElement>('select')!
    for (const value of ['resolved', 'open']) {
      await act(async () => {
        filter.value = value
        filter.dispatchEvent(new Event('change', { bubbles: true }))
      })
    }
    expect(view.container.innerHTML).not.toMatch(/مريض اصطناعي للتواصل|wa\.me|963900000000/)
    expect(revealButtons(view.container)).toHaveLength(0)
    expect(redFlagContact).toHaveBeenCalledTimes(1)

    // عاد التكليف إليه: لا تعود الهوية إلا بطلب جديد مسجَّل
    canReveal = true
    for (const value of ['resolved', 'open']) {
      await act(async () => {
        filter.value = value
        filter.dispatchEvent(new Event('change', { bubbles: true }))
      })
    }
    expect(view.container.innerHTML).not.toMatch(/مريض اصطناعي للتواصل|wa\.me|963900000000/)
    expect(revealButtons(view.container)).toHaveLength(1)
    expect(redFlagContact).toHaveBeenCalledTimes(1)
  } finally {
    await view.unmount()
  }
})

it('shows nothing when the server refuses the disclosure', async () => {
  auth.role = 'clinical_supervisor'
  const { ApiError } = await import('../api/client')
  redFlagContact.mockRejectedValue(new ApiError(403, 'Forbidden'))
  const { default: RedFlags } = await import('./RedFlags')
  const view = mount()
  try {
    await view.render(<RedFlags />)
    await act(async () => revealButtons(view.container)[0].click())
    expect(view.container.querySelector('[role="alert"]')?.textContent).toBe('بيانات التواصل متاحة للمكلّف بالحالة النشطة فقط.')
    expect(view.container.innerHTML).not.toMatch(/مريض اصطناعي للتواصل|wa\.me/)
  } finally {
    await view.unmount()
  }
})

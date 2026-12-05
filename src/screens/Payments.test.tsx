// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ApiPayment } from '../api/types'
import { installDom, mount } from '../test/dom'

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ role: 'admin' }) }))

const id = '1a111111-1111-4111-8111-111111111111'
const path = `payment-proofs/${id}/example.png`
const secondId = '2b222222-2222-4222-8222-222222222222'
const row: Partial<ApiPayment> &
  Pick<ApiPayment, 'id' | 'status' | 'patient_name' | 'amount' | 'currency' | 'proof_file_path' | 'created_at'> = {
  id, status: 'pending', patient_id: 'patient-1', subscription_id: 'sub-1', patient_name: 'مريض تجريبي', amount: '23.00', currency: 'CAD',
  proof_file_path: path, created_at: '2026-01-01T00:00:00Z',
  package: { id: 'pkg-1', name: 'باقة الاكتئاب', number_of_sessions: 2 },
  program: { id: 'prog-1', name: 'برنامج الاكتئاب' },
  therapeutic_category: { id: 'cat-1', key: 'depression', name_ar: 'الاكتئاب', is_active: true },
  subscription: { status: 'pending', verification_status: 'pending', sessions_total: 2, sessions_used: 0, sessions_remaining: 2 },
  enrollment: { status: 'active', sessions_total: 2, sessions_used: 1, sessions_remaining: 1 },
}
const page = (rows: typeof row[]) =>
  Response.json({ data: rows, pagination: { current_page: 1, last_page: 1, total: rows.length } })
const payments = '/api/v1/admin/payments'
const financeSummary = '/api/v1/admin/finance/summary'
const fetchApi = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

beforeEach(() => {
  vi.resetModules()
  installDom()
  vi.stubEnv('VITE_API_URL', '')
  vi.stubEnv('VITE_API_MOCK', 'false')
  fetchApi.mockReset().mockImplementation(async url => {
    if (url === `${payments}?page=1&per_page=5`) return page([row])
    if (url === financeSummary) return Response.json({ data: { currency: 'EUR' } })
    if (url === `/api/v1/files/download/${path}`) return new Response('preview', { headers: { 'Content-Type': 'image/png' } })
    if (url === `${payments}/${id}/review`) {
      return Response.json({
        message: 'Payment reviewed.',
        payment: { ...row, status: 'approved', enrollment_id: 'enrollment-1', reviewed_at: '2026-01-02T00:00:00Z' },
      })
    }
    if (url === '/api/v1/admin/patients/patient-1/care-lifecycle') {
      return Response.json({
        patient: { id: 'patient-1', full_name: row.patient_name, safety_flag: false, therapist: { id: 'th-1', full_name: 'المعالج المسؤول' } },
        latest_diagnosis: { id: 'diag-1', status: 'confirmed', severity_text: 'متوسط', category: row.therapeutic_category },
        recommendations: [{ id: 'rec-1', status: 'accepted', package: row.package, program: row.program, therapeutic_category: row.therapeutic_category }],
        subscriptions: [{
          id: 'sub-1', type: 'package', package_id: row.package?.id, program_id: row.program?.id, therapeutic_category_id: row.therapeutic_category?.id,
          program_name: row.program?.name, category_key: row.therapeutic_category?.key, enrollment_id: 'enrollment-1',
          verification_status: 'approved', is_active: true, price: row.amount, sessions_total: 2, sessions_used: 1,
        }],
        enrollments: [{
          id: 'enrollment-1', patient_id: 'patient-1', status: 'active', program_id: row.program?.id, program_name: row.program?.name,
          therapeutic_category_id: row.therapeutic_category?.id, subscription_id: 'sub-1', package_id: row.package?.id, package_name: row.package?.name,
          sessions_total: 2, sessions_used: 1, sessions_remaining: 1,
        }],
        sessions: { total: 2, completed: 1, cancelled: 0 },
        modules: { started: 2, completed: 1 },
        red_flags: { open: 0, total: 1 },
      })
    }
    throw new Error('Unexpected request')
  })
  vi.stubGlobal('fetch', fetchApi)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

async function mountPayments() {
  const { tokenStore } = await import('../api/client')
  tokenStore.set('synthetic-token')
  const { default: Payments } = await import('./Payments')
  const view = mount()
  await view.render(<Payments />)
  const click = (label: string) => act(async () => {
    view.container.querySelectorAll('button').forEach(button => {
      if (button.textContent?.trim() === label) button.click()
    })
  })
  return { ...view, click }
}

it.each([undefined, 'JPY'])('renders the session amount with the payment currency or summary fallback (%s)', async currency => {
  fetchApi.mockResolvedValueOnce(page([
    row,
    { ...row, id: secondId, therapy_session_id: 'synthetic-session', amount: '50', currency },
  ]))
  const view = await mountPayments()
  try {
    expect(view.container.textContent).toContain('جلسة مفردة')
    expect(view.container.textContent).toContain('23 CAD')
    expect(view.container.textContent).toContain(`50 ${currency ?? 'EUR'}`)
    expect(fetchApi.mock.calls.filter(([url]) => url === financeSummary)).toHaveLength(currency ? 0 : 1)
  } finally {
    await view.unmount()
  }
})

it('previews the protected proof without displaying its path', async () => {
  const makeUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
  const view = await mountPayments()
  try {
    expect(view.container.textContent).not.toContain(path)
    await view.click('عرض الإيصال')
    expect(fetchApi).toHaveBeenCalledWith(`/api/v1/files/download/${path}`, expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer synthetic-token' }),
    }))
    expect(makeUrl).toHaveBeenCalled()
    expect(view.container.querySelector('img')?.getAttribute('src')).toBe('blob:preview')
  } finally {
    await view.unmount()
  }
})

it('closes and revokes the first receipt after approval while another payment remains actionable', async () => {
  let firstApproved = false
  fetchApi.mockImplementation(async url => {
    if (url === `${payments}?page=1&per_page=5`) return page([
      firstApproved ? { ...row, status: 'approved' } : row,
      { ...row, id: secondId, patient_name: 'مريض آخر', proof_file_path: null },
    ])
    if (url === `/api/v1/files/download/${path}`) return new Response('preview', { headers: { 'Content-Type': 'image/png' } })
    if (url === `${payments}/${id}/review`) {
      firstApproved = true
      return Response.json({
        message: 'Payment reviewed.',
        payment: { ...row, status: 'approved', enrollment_id: 'enrollment-1', reviewed_at: '2026-01-02T00:00:00Z' },
      })
    }
    throw new Error(`Unexpected request ${url}`)
  })
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:first-receipt')
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  const view = await mountPayments()
  try {
    await view.click('عرض الإيصال')
    const approve = Array.from(view.container.querySelectorAll('button')).filter(button => button.textContent?.trim() === 'الموافقة وتفعيل الاشتراك')
    await act(async () => approve[0].click())
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(view.container.querySelector('img')).toBeNull()
    expect(revoke).toHaveBeenCalledWith('blob:first-receipt')
    expect(view.container.textContent).toContain('enrollment-1')
    expect(Array.from(view.container.querySelectorAll('button')).filter(button => button.textContent?.trim() === 'الموافقة وتفعيل الاشتراك').map(button => button.disabled)).toEqual([false])
  } finally {
    await view.unmount()
  }
})

it('labels a receipt with its owner and closes it when rejection starts for a different payment', async () => {
  fetchApi.mockResolvedValueOnce(page([row, { ...row, id: secondId, patient_name: 'مريض آخر', proof_file_path: null }]))
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:first-receipt')
  const view = await mountPayments()
  try {
    await view.click('عرض الإيصال')
    const preview = view.container.querySelector<HTMLElement>('[aria-label^="إيصال الحوالة"]')
    const reject = Array.from(view.container.querySelectorAll('button')).filter(button => button.textContent?.trim() === 'رفض')
    await act(async () => reject[1].click())
    expect(view.container.querySelector('textarea')).not.toBeNull()
    expect(view.container.querySelector('img')).toBeNull()
    expect(preview?.textContent).toContain(id)
    expect(preview?.textContent).toContain(row.patient_name)
  } finally {
    await view.unmount()
  }
})

it('loads approved history through the server status filter and never offers review controls there', async () => {
  const urls: string[] = []
  fetchApi.mockImplementation(async url => {
    urls.push(String(url))
    if (url === `${payments}?page=1&per_page=5`) return page([row])
    if (url === `${payments}?page=1&per_page=5&status=approved`) {
      return Response.json({ data: [{ ...row, id: secondId, status: 'approved', reviewed_at: '2026-01-02T00:00:00Z' }], pagination: { current_page: 1, last_page: 3, total: 11 } })
    }
    if (url === financeSummary) return Response.json({ data: { currency: 'EUR' } })
    throw new Error(`Unexpected request ${url}`)
  })
  const view = await mountPayments()
  try {
    const select = view.container.querySelector('[aria-label="تصفية حسب حالة الدفع"]') as HTMLSelectElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'approved')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(urls).toContain(`${payments}?page=1&per_page=5&status=approved`)
    expect(view.container.textContent).toContain('تمت الموافقة')
    expect(view.container.textContent).not.toContain('الموافقة وتفعيل الاشتراك')
    expect(view.container.textContent).toContain('صفحة 1 من 3')
  } finally {
    await view.unmount()
  }
})

it('يعرض حقول الباقة والبرنامج والوسم ويفتح دورة الرعاية من مراجعة الدفع', async () => {
  const view = await mountPayments()
  try {
    expect(view.container.textContent).toContain('الباقة: باقة الاكتئاب')
    expect(view.container.textContent).toContain('البرنامج: برنامج الاكتئاب')
    expect(view.container.textContent).toContain('الوسم: الاكتئاب')
    expect(view.container.textContent).toContain('الجلسات: 1/2')

    await view.click('دورة الرعاية')
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(fetchApi).toHaveBeenCalledWith('/api/v1/admin/patients/patient-1/care-lifecycle', expect.anything())
    expect(view.container.textContent).toContain('الوسم العلاجي/التشخيص')
    expect(view.container.textContent).toContain('حالة enrollment')
    expect(view.container.textContent).toContain('تقدم الوحدات')
    expect(view.container.textContent).toContain('التحذيرات/الأمان')
  } finally {
    await view.unmount()
  }
})

it('requires a nonblank reason and sends it in the rejection request', async () => {
  const view = await mountPayments()
  try {
    await view.click('رفض')
    const note = view.container.querySelector('textarea')!
    expect(note).not.toBeNull()
    expect(note.maxLength).toBe(500)
    await view.click('تأكيد الرفض')
    expect(fetchApi).toHaveBeenCalledTimes(1)
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, '  الإيصال لا يطابق المبلغ  ')
      note.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await view.click('تأكيد الرفض')
    expect(fetchApi).toHaveBeenCalledWith(`${payments}/${id}/review`, expect.objectContaining({
      method: 'POST', body: JSON.stringify({ action: 'reject', note: 'الإيصال لا يطابق المبلغ' }),
    }))
    expect(view.container.textContent).toContain('مرفوض')
  } finally {
    await view.unmount()
  }
})

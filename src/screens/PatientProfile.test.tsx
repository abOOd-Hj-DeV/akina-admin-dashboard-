// @vitest-environment happy-dom
import { act } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installDom, mount } from '../test/dom'
import type { ApiCareLifecycle } from '../api/types'

const { patient, therapists, redFlags, patientCareLifecycle } = vi.hoisted(() => ({
  patient: vi.fn(), therapists: vi.fn(), redFlags: vi.fn(), patientCareLifecycle: vi.fn(),
}))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ role: 'clinical_supervisor' }) }))
vi.mock('../api/admin', () => ({ adminApi: { patient, therapists, redFlags, patientCareLifecycle } }))

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_MOCK', 'false')
  installDom()
  patient.mockReset()
  therapists.mockReset()
  redFlags.mockReset().mockResolvedValue({ data: [], pagination: { current_page: 1, last_page: 1, total: 0 } })
  patientCareLifecycle.mockReset().mockResolvedValue({ data: null })
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it.each([
  [{ id: 'therapist-private-id', full_name: 'المعالج الجديد' }, 'المعالج الجديد'],
  [{ id: 'therapist-private-id' }, 'اسم المعالج غير متاح'],
  [undefined, 'اسم المعالج غير متاح'],
  [null, 'لا يوجد معالج معيّن'],
])('uses only the authorized current-assignment display name from patient detail (%j)', async (therapist, label) => {
  patient.mockResolvedValue({ data: { id: 'test-patient', full_name: 'اسم المريض', therapist, is_active: true, compliance_level: 'high' } })
  const { default: PatientProfile } = await import('./PatientProfile')
  const view = mount()
  try {
    await view.render(<MemoryRouter initialEntries={['/patient-profile?id=test-patient']}><PatientProfile /></MemoryRouter>)
    const tab = [...view.container.querySelectorAll('button')].find(button => button.textContent === 'المعالج والبرنامج')
    expect(tab).toBeDefined()
    await act(async () => tab?.click())
    expect(view.container.textContent).toContain(label)
    expect(view.container.textContent).not.toMatch(/therapist-private-id|اسم المريض/)
    expect(therapists).not.toHaveBeenCalled()
  } finally {
    await view.unmount()
  }
})

it('does not describe a failed patient request as unassigned', async () => {
  patient.mockRejectedValue(new Error('تعذّر جلب ملف المريض'))
  const { default: PatientProfile } = await import('./PatientProfile')
  const view = mount()
  try {
    await view.render(<MemoryRouter initialEntries={['/patient-profile?id=test-patient']}><PatientProfile /></MemoryRouter>)
    expect(view.container.textContent).toContain('تعذّر التحميل')
    expect(view.container.textContent).not.toContain('لا يوجد معالج معيّن')
  } finally {
    await view.unmount()
  }
})

it('AT-29 يعرض patient lifecycle كاملاً دون message bodies', async () => {
  const category = { id: 'cat-depression', key: 'depression', name_ar: 'الاكتئاب', is_active: true }
  const program = { id: 'prog-depression', name: 'برنامج الاكتئاب' }
  const pkg = { id: 'pkg-2', name: 'باقة الاكتئاب — جلستان', number_of_sessions: 2 }
  const lifecycle = {
    therapist: { id: 'th-1', full_name: 'المعالج المسؤول' },
    diagnosis: { severity_text: 'متوسط', therapeutic_category: category },
    current_recommendation: { status: 'alternative_selected', selected_package: pkg, program, therapeutic_category: category },
    current_subscription: {
      status: 'active', verification_status: 'approved', price: '120.00', sessions_total: 2, sessions_used: 1, sessions_remaining: 1,
      package: pkg, program, therapeutic_category: category,
    },
    active_enrollment: {
      id: 'enrollment-1', status: 'active', sessions_total: 2, sessions_used: 1, sessions_remaining: 1,
      progress_percent: 50, modules_completed: 2, modules_total: 4,
      package: pkg, program, therapeutic_category: category,
    },
    sessions: { total: 2, completed: 1, cancelled: 0, upcoming: 1, used: 1, remaining: 1 },
    progress: { percent: 50, completed_modules: 2, total_modules: 4 },
    red_flags: { open: 1, resolved: 2, safety_flag: true, on_hold: true },
    payment: { status: 'approved', verification_status: 'approved' },
    messages: [{ body: 'نص رسالة سرية يجب ألا يظهر' }],
  } as ApiCareLifecycle & { messages: Array<{ body: string }> }
  patient.mockResolvedValue({ data: { id: 'test-patient', full_name: 'اسم المريض', therapist: null, is_active: true, compliance_level: 'high' } })
  patientCareLifecycle.mockResolvedValue({ data: lifecycle })

  const { default: PatientProfile } = await import('./PatientProfile')
  const view = mount()
  try {
    await view.render(<MemoryRouter initialEntries={['/patient-profile?id=test-patient']}><PatientProfile /></MemoryRouter>)
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    const tab = [...view.container.querySelectorAll('button')].find(button => button.textContent === 'دورة الرعاية')
    expect(tab).toBeDefined()
    await act(async () => tab?.click())
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

    const text = view.container.textContent ?? ''
    for (const label of ['الوسم العلاجي/التشخيص', 'التوصية الحالية', 'البرنامج', 'الباقة', 'الاشتراك/الدفع', 'حالة enrollment', 'الجلسات', 'تقدم الوحدات', 'التحذيرات/الأمان']) {
      expect(text).toContain(label)
    }
    expect(text).toContain('الاكتئاب')
    expect(text).toContain('برنامج الاكتئاب')
    expect(text).toContain('باقة الاكتئاب — جلستان')
    expect(text).toContain('120.00')
    expect(text).toContain('enrollment-1')
    expect(text).toContain('المستخدمة 1 / الإجمالي 2')
    expect(text).toContain('إيقاف أمان فعال')
    expect(text).not.toContain('نص رسالة سرية يجب ألا يظهر')
    expect(patientCareLifecycle).toHaveBeenCalledWith('test-patient')
  } finally {
    await view.unmount()
  }
})

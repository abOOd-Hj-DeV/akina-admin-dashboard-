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
  const category = { id: 'cat-depression', key: 'depression', name_ar: 'الاكتئاب' }
  const program = { id: 'prog-depression', name: 'برنامج الاكتئاب' }
  const pkg = { id: 'pkg-2', name: 'باقة الاكتئاب جلستان', number_of_sessions: 2, duration_days: 30, daily_sessions_quota: 1 }
  const lifecycle = {
    patient: {
      id: 'test-patient', full_name: 'اسم المريض', safety_flag: true,
      therapist: { id: 'th-1', full_name: 'المعالج المسؤول' },
    },
    latest_diagnosis: { id: 'diag-1', status: 'confirmed', severity_text: 'متوسط', category, created_at: '2026-01-01T00:00:00Z' },
    recommendations: [{
      id: 'rec-1', status: 'alternative_selected', selected_package: pkg, package: pkg, program,
      therapeutic_category: { ...category, name_en: 'Depression' }, created_at: '2026-01-02T00:00:00Z',
    }],
    subscriptions: [{
      id: 'sub-1', type: 'package', package_id: pkg.id, recommendation_id: 'rec-1', program_id: program.id,
      therapeutic_category_id: category.id, program_name: program.name, category_key: category.key, enrollment_id: 'enrollment-1',
      sessions_total: 2, sessions_used: 1, duration_days: 30, daily_sessions_quota: 1,
      verification_status: 'approved', is_active: true, price: '120.00', start_date: '2026-01-03', end_date: '2026-02-02',
    }],
    enrollments: [{
      id: 'enrollment-1', patient_id: 'test-patient', status: 'active', program_id: program.id, program_name: program.name,
      therapeutic_category_id: category.id, subscription_id: 'sub-1', package_id: pkg.id, package_name: pkg.name,
      recommendation_id: 'rec-1', sessions_total: 2, sessions_used: 1, sessions_remaining: 1,
    }],
    sessions: { total: 3, completed: 1, cancelled: 1 },
    modules: { started: 4, completed: 2 },
    red_flags: { open: 1, total: 3 },
    messages: [{ body: 'نص رسالة سرية يجب ألا يظهر' }],
  } as ApiCareLifecycle & { messages: Array<{ body: string }> }
  patient.mockResolvedValue({ data: { id: 'test-patient', full_name: 'اسم المريض', therapist: null, is_active: true, compliance_level: 'high' } })
  patientCareLifecycle.mockResolvedValue(lifecycle)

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
    expect(text).toContain('باقة الاكتئاب جلستان')
    expect(text).toContain('120.00')
    expect(text).toContain('enrollment-1')
    expect(text).toContain('المستخدمة/غير الملغاة 1')
    expect(text).toContain('المخصصة 2')
    expect(text).toContain('إجمالي السجل 3')
    expect(text).toContain('إيقاف أمان فعال')
    expect(text).not.toContain('بانتظار توصية جديدة')
    expect(text).not.toContain('نص رسالة سرية يجب ألا يظهر')
    const valueNodes = Array.from(view.container.querySelectorAll('[data-care-lifecycle] .grid > div > div:last-child'))
    expect(valueNodes.length).toBeGreaterThan(8)
    for (const node of valueNodes) {
      const value = node.textContent?.trim() ?? ''
      expect(value).not.toBe('—')
      expect(value).not.toMatch(/(المستخدمة\/غير الملغاة|المخصصة|إجمالي السجل|المتبقي|المكتملة|الملغاة|لم تنعقد|القادمة|مفتوحة|محلولة)\s+—/)
    }
    expect(patientCareLifecycle).toHaveBeenCalledWith('test-patient')
  } finally {
    await view.unmount()
  }
})

it('C9: يعرض تقدم الوحدات من progress وشارة التوصية المرفوضة بلا بديل', async () => {
  patient.mockResolvedValue({ data: { id: 'test-patient', full_name: 'اسم المريض', therapist: null, is_active: true, compliance_level: 'high' } })
  patientCareLifecycle.mockResolvedValue({
    recommendations: [{ id: 'rec-1', status: 'rejected', needs_new_recommendation: true }, { id: 'rec-0', status: 'accepted', needs_new_recommendation: false }],
    enrollments: [{
      id: 'enrollment-1', status: 'active', modules: { started: 2, completed: 2 },
      progress_percent: 100, modules_completed: 2, modules_total: 2,
      progress: { total_modules: 10, completed_modules: 2, percent: 20, completed_at: null },
    }],
    sessions: { total: 5, completed: 1, cancelled: 1, missed: 2 },
    modules: { started: 2, completed: 2 },
  } as ApiCareLifecycle)

  const { default: PatientProfile } = await import('./PatientProfile')
  const view = mount()
  try {
    await view.render(<MemoryRouter initialEntries={['/patient-profile?id=test-patient']}><PatientProfile /></MemoryRouter>)
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    const tab = [...view.container.querySelectorAll('button')].find(button => button.textContent === 'دورة الرعاية')
    await act(async () => tab?.click())
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

    const text = view.container.querySelector('[data-care-lifecycle]')?.textContent ?? ''
    expect(text).toContain('بانتظار توصية جديدة من المعالج')
    expect(text).toContain('2/10')
    expect(text).toContain('20%')
    expect(text).not.toContain('100%')
    // C11: الجلسة التي لم تنعقد لا تُحسب قادمة ولا مستخدمة.
    expect(text).toContain('لم تنعقد 2')
    expect(text).toContain('القادمة 1')
    expect(text).toContain('المستخدمة/غير الملغاة 2')
  } finally {
    await view.unmount()
  }
})

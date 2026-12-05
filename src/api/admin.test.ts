import { expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn(async () => ({ data: [] })))
const post = vi.hoisted(() => vi.fn(async () => ({})))
const put = vi.hoisted(() => vi.fn(async () => ({})))
vi.mock('./client', () => ({ api: { get, post, put } }))

it('sends boolean filters as 1/0, the only form the server validates', async () => {
  const { adminApi } = await import('./admin')
  await adminApi.patients({ safety_flag: true, unassigned: false, page: 1, per_page: 1 })
  expect(get).toHaveBeenCalledWith('/api/v1/admin/patients?safety_flag=1&unassigned=0&page=1&per_page=1')
})

it('uses the care-lifecycle contract paths for categories, programs, packages, payment review, and patient lifecycle', async () => {
  const { adminApi } = await import('./admin')

  await adminApi.therapeuticCategories({ include_inactive: true })
  expect(get).toHaveBeenCalledWith('/api/v1/admin/therapeutic-categories?include_inactive=1')

  await adminApi.createTherapeuticCategory({ key: 'depression', name_ar: 'الاكتئاب' })
  expect(post).toHaveBeenCalledWith('/api/v1/admin/therapeutic-categories', { key: 'depression', name_ar: 'الاكتئاب' }, true)

  await adminApi.createProgram({ name: 'برنامج الاكتئاب', description: 'وصف', is_core: false, therapeutic_category_id: 'cat-1' })
  expect(post).toHaveBeenCalledWith('/api/v1/admin/programs', { name: 'برنامج الاكتئاب', description: 'وصف', is_core: false, therapeutic_category_id: 'cat-1' }, true)

  const packageBody = {
    code: 'depression_zero', name: 'باقة برنامج فقط', description: null, price: 100,
    program_id: 'prog-1', therapeutic_category_id: 'cat-1', number_of_sessions: 0,
    duration_days: 30, daily_sessions_quota: null,
  }
  await adminApi.createPackage(packageBody)
  expect(post).toHaveBeenCalledWith('/api/v1/admin/packages', packageBody, true)

  await adminApi.reviewPayment('payment-1', 'approve')
  expect(post).toHaveBeenCalledWith('/api/v1/admin/payments/payment-1/review', { action: 'approve', note: undefined }, true)

  await adminApi.patientCareLifecycle('patient-1')
  expect(get).toHaveBeenCalledWith('/api/v1/admin/patients/patient-1/care-lifecycle')
})

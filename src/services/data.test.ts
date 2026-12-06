import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ audit: vi.fn(), patients: vi.fn(), tickets: vi.fn(), patientCareLifecycle: vi.fn() }))
vi.mock('../api/admin', () => ({ adminApi: api }))

const patient = (id: string) => ({
  id,
  full_name: `Patient ${id}`,
  therapist: null,
  is_active: true,
  safety_flag: false,
  upcoming_sessions_count: 0,
  compliance_level: 'high',
  last_login: null,
})

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', '')
  vi.stubEnv('VITE_API_MOCK', 'false')
  api.patients.mockReset()
  api.audit.mockReset()
  api.tickets.mockReset()
  api.patientCareLifecycle.mockReset()
})

afterEach(() => vi.unstubAllEnvs())

describe('paginated dashboard data', () => {
  it('requests exactly one patient page with the server search, filter and page parameters', async () => {
    api.patients.mockResolvedValueOnce({ data: [patient('two')], pagination: { current_page: 2, last_page: 3, total: 31 } })
    const { listPatientsPage } = await import('./data')

    const result = await listPatientsPage({ search: ' أ ', status: 'risk', compliance: 'low', unassigned: true, page: 2 })

    expect(result).toMatchObject({ page: 2, lastPage: 3, total: 31 })
    expect(result.rows.map((row) => row.id)).toEqual(['two'])
    expect(api.patients).toHaveBeenCalledTimes(1)
    expect(api.patients).toHaveBeenCalledWith({
      search: 'أ', safety_flag: true, is_active: undefined, compliance_level: 'low', unassigned: true, page: 2, per_page: 15,
    })
  })

  it('maps the account-status filter to is_active and sends no filter when none is set', async () => {
    api.patients.mockResolvedValue({ data: [], pagination: { current_page: 1, last_page: 1, total: 0 } })
    const { listPatientsPage } = await import('./data')

    await listPatientsPage({ search: '', status: 'inactive', compliance: '', unassigned: false, page: 1 })
    await listPatientsPage({ search: '', status: '', compliance: '', unassigned: false, page: 1 })

    expect(api.patients.mock.calls[0][0]).toMatchObject({ is_active: false, safety_flag: undefined })
    expect(Object.entries(api.patients.mock.calls[1][0]).filter(([, value]) => value !== undefined))
      .toEqual([['page', 1], ['per_page', 15]])
  })

  it.each([
    [{ current_page: 1, last_page: 3, total: 31 }],
    [{ current_page: 2, last_page: 0, total: 0 }],
    [undefined],
  ])('rejects a patient page whose pagination does not answer the requested page (%j)', async (pagination) => {
    api.patients.mockResolvedValue({ data: [patient('one')], pagination })
    const { listPatientsPage } = await import('./data')

    await expect(listPatientsPage({ search: '', status: '', compliance: '', unassigned: false, page: 2 }))
      .rejects.toThrow('ترقيم صفحات غير صالح')
    expect(api.patients).toHaveBeenCalledTimes(1)
  })

  it('reads the chip counts from server totals, not from a loaded page', async () => {
    api.patients.mockImplementation(async (f: { compliance_level?: string }) => ({
      data: [patient('x')], pagination: { current_page: 1, last_page: f.compliance_level ? 40 : 7, total: f.compliance_level ? 40 : 7 },
    }))
    const { patientCounts } = await import('./data')

    expect(await patientCounts()).toEqual({ lowCompliance: 40, atRisk: 7 })
    expect(api.patients.mock.calls.map(([f]) => f)).toEqual([
      { compliance_level: 'low', page: 1, per_page: 1 }, { safety_flag: true, page: 1, per_page: 1 },
    ])
  })

  it('fetches every support-ticket paginator page', async () => {
    const ticket = (id: string) => ({
      id,
      subject: `Ticket ${id}`,
      user: { name: 'User' },
      type: 'technical',
      status: 'open',
      created_at: '2026-04-01',
    })
    api.tickets
      .mockResolvedValueOnce({ data: { data: [ticket('one')], current_page: 1, last_page: 2, total: 2 } })
      .mockResolvedValueOnce({ data: { data: [ticket('two')], current_page: 2, last_page: 2, total: 2 } })
    const { listTickets } = await import('./data')

    expect((await listTickets()).map((row) => row.id)).toEqual(['one', 'two'])
    expect(api.tickets.mock.calls.map(([filters]) => filters.page)).toEqual([1, 2])
  })

  const entry = (id: string) => ({
    id,
    action: `Action ${id}`,
    timestamp: '2026-04-01T10:00:00Z',
    actor: { id: 'actor', name: 'Staff', role: 'admin' },
    entity_id: id,
    details: {},
  })

  it('normalizes the real bare patient care lifecycle read-model in live mode without substituting fixture data', async () => {
    const lifecycle = {
      patient: { id: 'patient-1', full_name: 'مريض', safety_flag: false, therapist: { id: 'th-1', full_name: 'معالج' } },
      latest_diagnosis: { id: 'diag-1', severity_text: 'متوسط', category: { id: 'cat-1', key: 'depression', name_ar: 'الاكتئاب' } },
      recommendations: [{ id: 'rec-1', status: 'accepted', package: { id: 'pkg-1', name: 'باقة', number_of_sessions: 2 }, program: { id: 'prog-1', name: 'برنامج' }, therapeutic_category: { id: 'cat-1', key: 'depression', name_ar: 'الاكتئاب' } }],
      subscriptions: [{ id: 'sub-1', package_id: 'pkg-1', program_id: 'prog-1', therapeutic_category_id: 'cat-1', enrollment_id: 'enr-1', verification_status: 'approved', is_active: true, sessions_total: 2, sessions_used: 1 }],
      enrollments: [{ id: 'enr-1', status: 'active', program_id: 'prog-1', program_name: 'برنامج', subscription_id: 'sub-1', package_id: 'pkg-1', package_name: 'باقة', sessions_total: 2, sessions_used: 1 }],
      sessions: { total: 2, completed: 1, cancelled: 0 },
      modules: { started: 2, completed: 1 },
      red_flags: { open: 0, total: 1 },
    }
    api.patientCareLifecycle.mockResolvedValueOnce(lifecycle)
    const { getPatientCareLifecycle } = await import('./data')

    const normalized = await getPatientCareLifecycle('patient-1')
    expect(normalized).toMatchObject({
      therapist: { full_name: 'معالج' },
      diagnosis: { therapeutic_category: { name_ar: 'الاكتئاب' } },
      current_subscription: { package: { name: 'باقة' }, sessions_remaining: 1 },
      active_enrollment: { program: { name: 'برنامج' } },
      progress: { percent: 50, completed_modules: 1, total_modules: 2 },
      red_flags: { resolved: 1 },
      payment: { verification_status: 'approved', enrollment_id: 'enr-1' },
    })
    expect(api.patientCareLifecycle).toHaveBeenCalledWith('patient-1')
  })

  it('C9: reads module progress from the enrollment progress block instead of started/completed', async () => {
    api.patientCareLifecycle.mockResolvedValueOnce({
      recommendations: [{ id: 'rec-1', status: 'rejected', needs_new_recommendation: true }],
      enrollments: [{
        id: 'enr-1', status: 'active', modules: { started: 2, completed: 2 },
        progress: { total_modules: 10, completed_modules: 2, percent: 20, completed_at: null },
      }],
      modules: { started: 2, completed: 2 },
    })
    const { getPatientCareLifecycle } = await import('./data')

    expect(await getPatientCareLifecycle('patient-1')).toMatchObject({
      progress: { percent: 20, completed_modules: 2, total_modules: 10, completed_at: null },
      current_recommendation: { status: 'rejected', needs_new_recommendation: true },
    })
  })

  it('refuses to fabricate patient care lifecycle in demo mode', async () => {
    vi.stubEnv('VITE_API_MOCK', 'true')
    const { getPatientCareLifecycle } = await import('./data')

    await expect(getPatientCareLifecycle('patient-1')).rejects.toThrow('لا تتوفر دورة الرعاية الحقيقية')
    expect(api.patientCareLifecycle).not.toHaveBeenCalled()
  })

  it('limits the activity feed to the first audit page', async () => {
    api.audit.mockResolvedValueOnce({
      data: Array.from({ length: 10 }, (_, index) => entry(String(index))),
      pagination: { current_page: 1, last_page: 3, total: 30 },
    })
    const { activityFeed } = await import('./data')

    expect(await activityFeed()).toHaveLength(8)
    expect(api.audit).toHaveBeenCalledTimes(1)
    expect(api.audit).toHaveBeenCalledWith({ page: 1 })
  })

  it('loads one audit page with action and period filters and never walks the whole log', async () => {
    api.audit.mockResolvedValueOnce({
      data: [entry('one')], actions: ['patient.record_viewed'], snapshot: 'snap-1',
      pagination: { current_page: 1, last_page: 9, total: 210 },
    })
    const { listAuditPage } = await import('./data')

    const result = await listAuditPage({ action: 'patient.record_viewed', from: '2026-03-10', to: '2026-03-11', page: 1 })

    expect(result).toMatchObject({ page: 1, lastPage: 9, total: 210, snapshot: 'snap-1', actions: ['patient.record_viewed'] })
    expect(result.rows.map((row) => [row.id, row.action])).toEqual([['one', 'Action one']])
    expect(api.audit).toHaveBeenCalledTimes(1)
    expect(api.audit).toHaveBeenCalledWith({
      action: 'patient.record_viewed',
      from: '2026-03-09T21:00:00.000Z',
      to: '2026-03-11T20:59:59.000Z',
      snapshot: undefined,
      page: 1,
      per_page: 25,
    })
  })

  it('sends the first page snapshot with later audit pages and rejects a mismatched page', async () => {
    api.audit.mockResolvedValueOnce({ data: [entry('two')], snapshot: 'snap-1', pagination: { current_page: 2, last_page: 9, total: 210 } })
    const { listAuditPage } = await import('./data')

    await listAuditPage({ action: '', from: '', to: '', page: 2, snapshot: 'snap-1' })
    expect(api.audit).toHaveBeenCalledWith({ action: undefined, from: undefined, to: undefined, snapshot: 'snap-1', page: 2, per_page: 25 })

    api.audit.mockResolvedValueOnce({ data: [entry('one')], pagination: { current_page: 1, last_page: 9, total: 210 } })
    await expect(listAuditPage({ action: '', from: '', to: '', page: 3, snapshot: 'snap-1' })).rejects.toThrow('ترقيم صفحات غير صالح')
  })
})

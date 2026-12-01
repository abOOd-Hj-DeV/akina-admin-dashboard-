// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installDom } from '../test/dom'

const adminApi = vi.hoisted(() => ({
  patients: vi.fn(), exportFinanceCsv: vi.fn(), exportClinicalCsv: vi.fn(), exportAuditCsv: vi.fn(),
}))
vi.mock('../api/admin', () => ({ adminApi }))

beforeEach(() => {
  vi.resetModules(); vi.stubEnv('VITE_API_MOCK', 'false'); vi.stubEnv('VITE_API_URL', ''); installDom()
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:csv')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('does not fabricate compliance percentages and exposes only real level/score values', async () => {
  adminApi.patients.mockResolvedValue({
    data: [
      { id: 'p1', full_name: 'أ', is_active: true, deletion_scheduled_at: null, last_login: null, joined_at: '', safety_flag: false, compliance_level: 'high', compliance_score: 92, therapist: null, upcoming_sessions_count: 0 },
      { id: 'p2', full_name: 'ب', is_active: true, deletion_scheduled_at: null, last_login: null, joined_at: '', safety_flag: false, compliance_level: 'low', therapist: null, upcoming_sessions_count: 0 },
      { id: 'p3', full_name: 'ج', is_active: true, deletion_scheduled_at: null, last_login: null, joined_at: '', safety_flag: false, compliance_level: null, therapist: null, upcoming_sessions_count: 0 },
    ],
    pagination: { current_page: 1, last_page: 1, total: 3 },
  })
  const { listPatientsPage } = await import('./data')
  const { complianceDisplay } = await import('../lib/compliance')
  const result = await listPatientsPage({ search: '', status: '', compliance: '', unassigned: false, page: 1 })
  expect(result.rows.map(row => row.compliance)).toEqual([null, null, null])
  expect(complianceDisplay(result.rows[0]).text).toBe('92% · مرتفع')
  expect(complianceDisplay(result.rows[1]).text).toBe('منخفض')
  expect(complianceDisplay(result.rows[2]).text).toBe('لم يُحسب')
  expect(result.rows.map(row => complianceDisplay(row).text).join(' ')).not.toMatch(/85%|60%|35%|0%/)
})

it.each([
  ['finance', 'exportFinanceCsv', { from: '2026-01-01', to: '2026-01-31' }, 'finance-report-2026-01-01-2026-01-31.csv'],
  ['clinical', 'exportClinicalCsv', { from: '2026-01-01' }, 'clinical-report-2026-01-01-all.csv'],
] as const)('downloads a real %s CSV using the active report filters', async (_kind, method, period, filename) => {
  adminApi[method].mockResolvedValue(new Blob(['\ufeffa,b'], { type: 'text/csv' }))
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const services = await import('./data')
  if (method === 'exportFinanceCsv') await services.exportFinanceCsv(period)
  else await services.exportClinicalCsv(period)
  expect(adminApi[method]).toHaveBeenCalledWith(period)
  expect(click).toHaveBeenCalledTimes(1)
  expect((click.mock.instances[0] as HTMLAnchorElement).download).toBe(filename)
})

it('passes audit filters to the export endpoint and surfaces failure without fallback download', async () => {
  adminApi.exportAuditCsv.mockRejectedValueOnce(new Error('forbidden'))
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const { exportAuditCsv } = await import('./data')
  await expect(exportAuditCsv({ action: 'admin.payment_reviewed', from: '2026-01-01', to: '2026-01-31' })).rejects.toThrow('forbidden')
  expect(adminApi.exportAuditCsv).toHaveBeenCalledWith({ action: 'admin.payment_reviewed', from: '2026-01-01', to: '2026-01-31' })
  expect(click).not.toHaveBeenCalled()
})

/**
 * طبقة الخدمات — الشاشات تستدعي هذه الدوال فقط، والمصدر يتحدد بمتغير البيئة:
 *   VITE_API_URL مضبوط + VITE_API_MOCK!==true  → باك اند حقيقي (/api/v1/admin/*)
 *   VITE_API_URL فارغ + VITE_API_MOCK=false     → باك اند حقيقي على نفس الأصل (بروكسي /api)
 *   غير ذلك (الوضع الحالي)                    → بيانات mock من ../data/mock
 * عند الربط: لا تغيير في الشاشات — فقط تفعّل المتغيرات.
 */
import { API_MOCK, api, ApiError } from '../api/client'
import { adminApi } from '../api/admin'
import type {
  ApiAdminPatient, ApiAdminTherapist, ApiAdminTherapistDetail, ApiAuditEntry, ApiDocument, ApiEmergencyResources,
  ApiClinicalReport, ApiFaq, ApiFinanceSummary, ReportPeriod, ApiOverview, ApiPackage, ApiPayment, ApiProgram, ApiProgramModule, ApiRedFlag, ApiSupportTicket, ApiTherapistSwitch, ApiWithdrawal,
  CreateUserBody, PackageWriteBody, StaffAction, TherapistActionCode, WithdrawalAction, WithdrawalStatus,
} from '../api/types'
import type {
  AuditEntry, DocRequest, Patient, Payment, Program, RedFlag, Role, Ticket,
} from '../types'
import * as mock from '../data/mock'
import { mockStaff } from '../data/mock-staff'
import { THERAPIST_OPTIONS } from '../data/therapistOptions'
import { APPLICATION_REF_TAKEN } from '../lib/invite'

type DemoScenario = 'success' | 'loading' | 'error' | 'empty'
const initialDemoScenario = (): DemoScenario => {
  if (typeof window === 'undefined') return 'success'
  const value = window.location ? new URLSearchParams(window.location.search).get('demo_state') : null
  return value === 'loading' || value === 'error' || value === 'empty' ? value : 'success'
}
let demoScenario: DemoScenario = initialDemoScenario()
export const setDemoScenario = (scenario: DemoScenario) => {
  demoScenario = scenario
}

const wait = <T>(v: T): Promise<T> => {
  if (demoScenario === 'error') return Promise.reject(new ApiError(500, 'خطأ تجريبي مقصود في طبقة البيانات.'))
  if (demoScenario === 'loading') return new Promise<T>(() => {})
  if (demoScenario === 'empty') {
    if (Array.isArray(v)) return Promise.resolve([] as T)
    if (v && typeof v === 'object' && Array.isArray((v as { rows?: unknown[] }).rows)) {
      return Promise.resolve({ ...(v as object), rows: [], total: 0, lastPage: 1 } as T)
    }
  }
  return Promise.resolve(v)
}

/* ---------- محوّلات API → نماذج العرض ---------- */

const mapPatient = (p: ApiAdminPatient): Patient => ({
  id: p.id,
  name: p.full_name ?? '',
  therapistId: p.therapist?.full_name ?? '—',
  status: p.safety_flag ? 'في خطر' : p.is_active ? 'نشط' : 'مجمّد',
  subscription: '—',
  progress: p.upcoming_sessions_count,
  compliance: null,
  complianceLevel: p.compliance_level,
  complianceScore: p.compliance_score ?? null,
  lastActivity: p.last_login ?? '—',
  needsReport: p.compliance_level === 'low',
})

const PAYMENT_STATUS = { pending: 'قيد المراجعة', approved: 'تمت الموافقة', rejected: 'مرفوض' } as const
const mapPayment = (p: ApiPayment): Payment => ({
  id: p.id,
  patientId: p.patient_id,
  patientName: p.patient_name,
  amount: Number(p.amount),
  currency: p.currency?.trim(),
  plan: p.therapy_session_id ? 'جلسة مفردة' : 'اشتراك',
  date: p.created_at,
  receipt: p.proof_file_path && /^payment-proofs\/[\da-f-]{36}\/[\w.-]+$/i.test(p.proof_file_path) ? p.proof_file_path : undefined,
  status: PAYMENT_STATUS[p.status] ?? 'قيد المراجعة',
})

export const mapFlag = (f: ApiRedFlag): RedFlag => ({
  id: f.id,
  patientId: f.patient_id,
  canRevealContact: f.can_reveal_contact === true,
  type: f.type,
  source: f.source,
  priority: f.priority,
  status: f.status === 'resolved' ? 'resolved' : f.status === 'assigned' ? 'assigned' : 'open',
  assignedTo: f.assigned_to,
  assigneeName: f.assignee_name ?? null,
  therapistName: f.therapist_name ?? null,
  reason: f.description,
  assessmentScore: f.assessment_score ?? null,
  onHold: f.on_hold,
  allowedDecisions: f.allowed_decisions ?? [],
  holdSince: f.hold_since,
  reactivationRequestedAt: f.reactivation_requested_at,
  actionTaken: f.action_taken,
  detectedAt: f.created_at,
})

export const DOCUMENT_TYPES = {
  license: 'رخصة مزاولة', identity: 'إثبات هوية', certificate: 'شهادة',
  payment_proof: 'إثبات دفع', support_file: 'ملف داعم', other: 'مستند آخر',
} as const
const DOC_TYPE: Record<string, string> = { ...DOCUMENT_TYPES, id: DOCUMENT_TYPES.identity }
const documentDownloadPath = (url: string | null | undefined) => {
  if (!url) return undefined
  try {
    const { pathname } = new URL(url, 'https://sakina.invalid')
    if (/^\/api\/v1\/files\/download\/uploads\/[\da-f-]{36}\/document_requests\/[\w.-]+$/i.test(pathname)) return pathname
  } catch { return undefined }
}
const mapDoc = (d: ApiDocument): DocRequest => ({
  id: d.id,
  subject: DOC_TYPE[d.doc_type] ?? d.doc_type ?? 'مستند',
  reason: d.reason ?? '',
  requestedBy: d.requested_by_name ?? '—',
  recipient: d.user_name ?? undefined,
  date: d.requested_at,
  status: d.status === 'requested' || d.status === 'submitted' || d.status === 'approved' || d.status === 'rejected'
    ? d.status : 'unknown',
  downloadPath: d.has_file ? documentDownloadPath(d.download_url) : undefined,
  hasFile: d.has_file,
  filename: d.original_name ?? undefined,
  reviewNote: d.review_note ?? undefined,
})

const TICKET_STATUS = { open: 'مفتوحة', in_progress: 'قيد المعالجة', resolved: 'مغلقة', closed: 'مغلقة' } as const
// الباك اند لا يملك priority؛ نشتقّ الأولوية من نوع التذكرة (سريري أعلى، تقني/مالي أوسط)
const TICKET_TYPE_PRIO: Record<string, Ticket['priority']> = {
  clinical: 'عالية', billing: 'متوسطة', technical: 'متوسطة', other: 'منخفضة',
}
const mapTicket = (t: ApiSupportTicket): Ticket => ({
  id: t.id,
  title: t.subject,
  openedBy: t.user?.name ?? '—',
  priority: TICKET_TYPE_PRIO[t.type] ?? 'متوسطة',
  status: TICKET_STATUS[t.status as keyof typeof TICKET_STATUS] ?? 'مفتوحة',
  date: t.created_at,
})

const auditDetails = (d: unknown): string => {
  if (d == null) return ''
  if (typeof d === 'string') return d
  try { return JSON.stringify(d) } catch { return String(d) }
}
const mapAudit = (a: ApiAuditEntry): AuditEntry => ({
  time: a.timestamp ?? '',
  user: a.actor?.name ?? 'SYSTEM',
  userRole: a.actor?.role ?? 'System',
  action: a.action,
  target: a.entity_id ?? '—',
  details: a.action === 'file.downloaded' && typeof a.details === 'object' && a.details !== null && 'path' in a.details
    ? auditDetails(Object.fromEntries(Object.entries(a.details).filter(([key]) => key !== 'path')))
    : auditDetails(a.details),
  ip: '—',
})

export interface Withdrawal {
  id: string
  therapist: string
  amount: number
  currency?: string
  status: WithdrawalStatus
  date: string
  payout: ApiWithdrawal['payout_details']
  note?: string | null
}
const mapWithdrawal = (w: ApiWithdrawal): Withdrawal => ({
  id: w.id, therapist: w.therapist_id,
  amount: Number(w.amount), currency: w.currency?.trim(), status: w.status, date: w.created_at,
  payout: w.payout_details, note: w.note,
})

/* ---------- القراءات ---------- */

const fetchPages = async <T>(
  fetch: (page: number) => Promise<{ data: T[]; pagination?: { current_page: number; last_page: number } }>,
): Promise<T[]> => {
  const records: T[] = []
  let lastPage = 1

  for (let page = 1; page <= lastPage; page++) {
    const response = await fetch(page)
    const pagination = response.pagination
    if (!Array.isArray(response.data) || !pagination || !Number.isInteger(pagination.current_page)
      || !Number.isInteger(pagination.last_page)
      || pagination.last_page < 1 || pagination.last_page > 1000
      || pagination.current_page !== page) {
      throw new Error('تعذّر تحميل البيانات بسبب ترقيم صفحات غير صالح.')
    }
    if (page === 1) lastPage = pagination.last_page
    else if (pagination.last_page !== lastPage) throw new Error('تعذّر تحميل البيانات بسبب ترقيم صفحات غير متّسق.')
    records.push(...response.data)
  }

  return records
}

const fetchTicketPages = async (): Promise<ApiSupportTicket[]> => {
  const records: ApiSupportTicket[] = []
  let lastPage = 1

  for (let page = 1; page <= lastPage; page++) {
    const paginator = (await adminApi.tickets({ page })).data
    if (!paginator || !Array.isArray(paginator.data) || !Number.isInteger(paginator.current_page)
      || !Number.isInteger(paginator.last_page)
      || paginator.last_page < 1 || paginator.last_page > 1000
      || paginator.current_page !== page) {
      throw new Error('تعذّر تحميل البيانات بسبب ترقيم صفحات غير صالح.')
    }
    if (page === 1) lastPage = paginator.last_page
    else if (paginator.last_page !== lastPage) throw new Error('تعذّر تحميل البيانات بسبب ترقيم صفحات غير متّسق.')
    records.push(...paginator.data)
  }

  return records
}

export interface PageResult<T> { rows: T[]; page: number; lastPage: number; total: number }

/** صفحة واحدة من الخادم؛ يُرفض الرد إن لم يطابق الصفحة المطلوبة حتى لا تُعرض صفحة مكان أخرى. */
const onePage = <T,>(response: { data: T[]; pagination?: { current_page: number; last_page: number; total: number } }, page: number): PageResult<T> => {
  const pagination = response.pagination
  if (!Array.isArray(response.data) || !pagination || pagination.current_page !== page
    || !Number.isInteger(pagination.last_page) || pagination.last_page < 1
    || !Number.isInteger(pagination.total) || pagination.total < 0) {
    throw new Error('تعذّر تحميل البيانات بسبب ترقيم صفحات غير صالح.')
  }
  return { rows: response.data, page, lastPage: pagination.last_page, total: pagination.total }
}

export type PatientStatusFilter = '' | 'risk' | 'active' | 'inactive'
export type ComplianceFilter = '' | 'high' | 'medium' | 'low'
export interface PatientQuery { search: string; status: PatientStatusFilter; compliance: ComplianceFilter; unassigned: boolean; page: number }
export const PATIENTS_PER_PAGE = 15

const patientFilters = ({ search, status, compliance, unassigned }: Omit<PatientQuery, 'page'>) => ({
  search: search.trim() || undefined,
  safety_flag: status === 'risk' ? true : undefined,
  is_active: status === 'active' ? true : status === 'inactive' ? false : undefined,
  compliance_level: compliance || undefined,
  unassigned: unassigned || undefined,
})

/** وضع العرض: يشتق مستوى/درجة الالتزام من حقل compliance في البيانات التجريبية. */
const withDemoCompliance = <T extends { compliance?: number | null }>(p: T): T & { complianceScore: number | null; complianceLevel: 'high' | 'medium' | 'low' | null } => ({
  ...p,
  complianceScore: p.compliance ?? null,
  complianceLevel: p.compliance == null ? null : p.compliance >= 70 ? 'high' : p.compliance >= 50 ? 'medium' : 'low',
})

const mockPatientRows = ({ search, status, compliance, unassigned }: Omit<PatientQuery, 'page'>) => {
  const term = search.trim().toLowerCase()
  const level = (value: number) => (value >= 70 ? 'high' : value >= 50 ? 'medium' : 'low')
  return mock.patients.filter(p =>
    (!term || p.name.toLowerCase().includes(term))
    && (!status || (status === 'risk' ? p.status === 'في خطر' : status === 'inactive' ? p.status === 'مجمّد' : p.status !== 'مجمّد'))
    && (!compliance || level(p.compliance ?? 100) === compliance)
    && (!unassigned || !p.therapistId))
}

/** صفحة مرضى واحدة بمعاملات الخادم الفعلية (search والفلاتر والصفحة). */
export async function listPatientsPage(query: PatientQuery): Promise<PageResult<Patient>> {
  if (API_MOCK) {
    const rows = mockPatientRows(query).map(withDemoCompliance)
    return wait({
      rows: rows.slice((query.page - 1) * PATIENTS_PER_PAGE, query.page * PATIENTS_PER_PAGE),
      page: query.page,
      lastPage: Math.max(1, Math.ceil(rows.length / PATIENTS_PER_PAGE)),
      total: rows.length,
    })
  }
  const page = onePage(await adminApi.patients({ ...patientFilters(query), page: query.page, per_page: PATIENTS_PER_PAGE }), query.page)
  return { ...page, rows: page.rows.map(mapPatient) }
}

/** أعداد المؤشرات من إجمالي الخادم، لا من الصفحة المعروضة. */
export async function patientCounts(clinical = true): Promise<{ lowCompliance: number; atRisk: number }> {
  if (API_MOCK) {
    return wait({
      lowCompliance: mock.patients.filter(p => (p.compliance ?? 100) < 50).length,
      atRisk: mock.patients.filter(p => p.status === 'في خطر').length,
    })
  }
  const total = async (filters: Parameters<typeof adminApi.patients>[0]) =>
    onePage(await adminApi.patients({ ...filters, page: 1, per_page: 1 }), 1).total
  // الخادم يرفض تصفية الالتزام لمن لا يقرأ المقاييس السريرية
  const [lowCompliance, atRisk] = await Promise.all([clinical ? total({ compliance_level: 'low' }) : 0, total({ safety_flag: true })])
  return { lowCompliance, atRisk }
}

export async function listTherapists(f: Parameters<typeof adminApi.therapists>[0], mockRole?: Role | null) {
  if (!API_MOCK) return adminApi.therapists(f)
  const { lifecycle_state, q, page, per_page = 15 } = f
  const query = q?.trim().toLowerCase()
  const rows = mock.therapists.filter(t => {
    const matchesStatus = !lifecycle_state || t.lifecycle_state === lifecycle_state
    return matchesStatus && (!query || t.application_ref?.toLowerCase() === query
      || t.full_name.toLowerCase().includes(query) || t.whatsapp_number?.includes(query))
  })
  const data = rows.slice((page - 1) * per_page, page * per_page)
    .map(({ published: _published, last_review: _lastReview, last_rejected_revision: _rejected, pending_revision: revision, ...row }): ApiAdminTherapist => ({
      ...row,
      pending_revision: revision ? { id: revision.id, kind: revision.kind, submitted_at: revision.submitted_at } : null,
    }))
  return {
    data,
    meta: { can_invite: mockRole === 'super_admin' || mockRole === 'clinical_supervisor' },
    pagination: { current_page: page, last_page: Math.max(1, Math.ceil(rows.length / per_page)), total: rows.length },
  }
}

const listTherapistDirectory = () =>
  API_MOCK ? wait(mock.therapists) : fetchPages(page => listTherapists({ page }))

export const listTherapistNames = () =>
  listTherapistDirectory()
    .then(rows => rows.map(({ id, full_name }) => ({ id, name: full_name })))

export async function listDocumentRecipients() {
  const rows = await listTherapistDirectory()
  const used = new Set<string>()
  return rows.map(({ id, full_name, application_ref, whatsapp_number }) => {
    const reference = application_ref?.trim()
    const digits = whatsapp_number?.replace(/\D/g, '') ?? ''
    const base = reference ? `${full_name} — رقم الطلب: ${reference}`
      : digits.length >= 4 ? `${full_name} — واتساب: ••••${digits.slice(-4)}`
      : full_name
    let label = base
    for (let index = 2; used.has(label); index++) label = `${base} (${index})`
    used.add(label)
    return { id, label }
  })
}

function getMockTherapist(id: string): ApiAdminTherapistDetail {
  const row = mock.therapists.find(t => t.id === id)
  if (!row) throw new ApiError(404, 'المعالج غير موجود.')
  return row
}

export const getTherapist = async (id: string) =>
  API_MOCK ? getMockTherapist(id) : (await adminApi.therapist(id)).data

export async function getTherapistOptions() {
  if (!API_MOCK) {
    try { return (await adminApi.therapistOptions()).data }
    catch { return THERAPIST_OPTIONS }
  }
  return THERAPIST_OPTIONS
}

export const listPayments = () =>
  API_MOCK ? wait(mock.payments) : fetchPages(page => adminApi.payments({ page })).then(rows => rows.map(mapPayment))

export type PaymentStatusFilter = 'pending' | 'approved' | 'rejected' | 'all'
export const PAYMENTS_PER_PAGE = 5
export interface PaymentQuery { status: PaymentStatusFilter; page: number }

/** صفحة واحدة من مراجعة/سجل المدفوعات. الوضع الافتراضي pending يستدعي المسار بلا status حتى يبقى نفس طابور العمل FIFO في الخادم. */
export async function listPaymentsPage(query: PaymentQuery): Promise<PageResult<Payment>> {
  if (API_MOCK) {
    const rows = mock.payments
    return wait({
      rows: rows.slice((query.page - 1) * PAYMENTS_PER_PAGE, query.page * PAYMENTS_PER_PAGE),
      page: query.page,
      lastPage: Math.max(1, Math.ceil(rows.length / PAYMENTS_PER_PAGE)),
      total: rows.length,
    })
  }
  const response = await adminApi.payments({
    page: query.page,
    per_page: PAYMENTS_PER_PAGE,
    status: query.status === 'pending' ? undefined : query.status,
  })
  const page = onePage(response, query.page)
  return { ...page, rows: page.rows.map(mapPayment) }
}

export const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const demoCsv = () =>
  new Blob([`\uFEFFملاحظة,هذا تصدير تجريبي في وضع العرض (demo) ولا يحتوي بيانات فعلية\n`], { type: 'text/csv;charset=utf-8' })

export const exportFinanceCsv = async (period: ReportPeriod) =>
  downloadBlob(API_MOCK ? demoCsv() : await adminApi.exportFinanceCsv(period), `finance-report-${period.from ?? 'all'}-${period.to ?? 'all'}.csv`)
export const exportClinicalCsv = async (period: ReportPeriod) =>
  downloadBlob(API_MOCK ? demoCsv() : await adminApi.exportClinicalCsv(period), `clinical-report-${period.from ?? 'all'}-${period.to ?? 'all'}.csv`)
export const exportAuditCsv = async (filters: { action?: string; from?: string; to?: string }) =>
  downloadBlob(API_MOCK ? demoCsv() : await adminApi.exportAuditCsv(filters), `audit-log-${filters.from ?? 'all'}-${filters.to ?? 'all'}.csv`)

export const getPaymentProof = (path: string) => api.getBlob(`/api/v1/files/download/${path}`)

export const listWithdrawals = (status: WithdrawalStatus): Promise<Withdrawal[]> =>
  API_MOCK ? wait([]) : fetchPages(page => adminApi.withdrawals(page, status)).then(rows => rows.map(mapWithdrawal))

export const reviewWithdrawal = (id: string, action: WithdrawalAction, note?: string) =>
  API_MOCK ? wait(undefined) : adminApi.reviewWithdrawal(id, action, note)

// الشريك المالي لا يستلم إلا مجاميع الإيراد حتى في العرض التجريبي
const revenueOnly = ({ currency, period, revenue, daily, monthly }: ApiFinanceSummary): ApiFinanceSummary =>
  ({ currency, period, revenue, daily, monthly })

export const getFinanceSummary = (period: ReportPeriod = {}, operational = true) =>
  API_MOCK ? wait(operational ? mock.financeSummary : revenueOnly(mock.financeSummary))
    : adminApi.financeSummary(period).then(response => response.data)


export type AdminNotification = { title?: string; body?: string; message?: string; is_read?: boolean; created_at?: string | null; sent_at?: string | null }

export const listNotifications = (): Promise<AdminNotification[]> =>
  API_MOCK
    ? wait([
      { title: 'حوالة جديدة بانتظار المراجعة', body: 'حوالة تجريبية تحتاج مراجعة الإدارة.', is_read: false, created_at: new Date().toISOString() },
      { title: 'تنبيه سريري مفتوح', body: 'توجد حالة خطر تحتاج إشرافاً.', is_read: false, created_at: new Date().toISOString() },
    ])
    : adminApi.notifications().then(response => (response.data ?? []) as AdminNotification[])

const reportTime = (value: string) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00.000Z` : value
  return Date.parse(date)
}
const inReportPeriod = (value: string, period: ReportPeriod) => {
  const time = reportTime(value)
  if (!Number.isFinite(time)) return false
  if (period.from && time < reportTime(period.from)) return false
  if (period.to && time > reportTime(period.to) + 24 * 60 * 60 * 1000 - 1) return false
  return true
}
const demoClinicalEvents = {
  sessions: ['2026-04-14T10:00:00.000Z', '2026-04-16T10:00:00.000Z', '2026-04-17T10:00:00.000Z', '2026-04-18T10:00:00.000Z'],
  assessments: ['2026-04-15T10:00:00.000Z', '2026-04-17T11:00:00.000Z', '2026-04-18T11:00:00.000Z'],
  modules: ['2026-04-13T10:00:00.000Z', '2026-04-14T10:00:00.000Z', '2026-04-15T10:00:00.000Z', '2026-04-16T10:00:00.000Z', '2026-04-17T10:00:00.000Z', '2026-04-17T12:00:00.000Z', '2026-04-18T10:00:00.000Z', '2026-04-18T12:00:00.000Z'],
}
const countInPeriod = (dates: string[], period: ReportPeriod) => dates.filter(value => inReportPeriod(value, period)).length

const demoClinicalReport = (period: ReportPeriod): ApiClinicalReport => ({
  period: { from: period.from ?? null, to: period.to ?? null },
  red_flags: {
    open_by_priority: {
      high: mock.redFlags.filter(flag => flag.status !== 'resolved' && flag.priority === 'high').length,
      medium: mock.redFlags.filter(flag => flag.status !== 'resolved' && flag.priority === 'medium').length,
      low: mock.redFlags.filter(flag => flag.status !== 'resolved' && flag.priority === 'low').length,
    },
    open_unassigned: mock.redFlags.filter(flag => flag.status !== 'resolved' && !flag.assignedTo).length,
    opened_in_period: mock.redFlags.filter(flag => inReportPeriod(flag.detectedAt, period)).length,
    resolved_in_period: mock.redFlags.filter(flag => flag.resolvedAt && inReportPeriod(flag.resolvedAt, period)).length,
  },
  sessions: { completed_in_period: countInPeriod(demoClinicalEvents.sessions, period) },
  assessments: { completed_in_period: countInPeriod(demoClinicalEvents.assessments, period) },
  modules: { completed_in_period: countInPeriod(demoClinicalEvents.modules, period) },
  patients: {
    by_compliance: {
      high: mock.patients.filter(patient => (patient.compliance ?? 0) >= 70).length,
      medium: mock.patients.filter(patient => (patient.compliance ?? 0) >= 50 && (patient.compliance ?? 0) < 70).length,
      low: mock.patients.filter(patient => (patient.compliance ?? 100) < 50).length,
    },
  },
  pending_therapist_switches: 0,
})

export const getClinicalReport = (period: ReportPeriod = {}): Promise<ApiClinicalReport | null> =>
  API_MOCK ? wait(demoClinicalReport(period)) : adminApi.clinicalReport(period).then(response => response.data)

export const listRedFlags = (status?: 'open' | 'resolved') =>
  API_MOCK ? wait(mock.redFlags
    .filter(flag => !status || (status === 'open' ? flag.status !== 'resolved' : flag.status === 'resolved'))
    // العرض التجريبي بلا مستخدم حقيقي: كل حالة نشطة مسندة تُعامل كأنها مسندة للمشاهد
    .map(flag => ({ ...flag, canRevealContact: flag.status !== 'resolved' && !!flag.assignedTo })))
    : fetchPages(page => adminApi.redFlags({ page, status })).then(rows => rows.map(mapFlag))

export const countOpenRedFlags = () =>
  API_MOCK ? wait(mock.redFlags.filter(f => f.status !== 'resolved').length)
    : adminApi.redFlagCounts().then(r => Object.values(r.data.open).reduce((sum, count) => sum + count, 0))

const demoRedFlagAssignees = [
  { id: 'staff-1', name: 'د. سارة أحمد' },
  { id: 'U-02', name: 'د. سالم المشرف' },
]

export interface RedFlagContact { name: string | null; whatsapp: string | null }

/** كشف اسم المريض وواتسابه لحالة نشطة بعينها؛ الخادم يتحقق من التكليف ويسجّل الاطلاع. */
export async function revealRedFlagContact(id: string): Promise<RedFlagContact> {
  if (!API_MOCK) {
    const { data } = await adminApi.redFlagContact(id)
    return { name: data.patient_name, whatsapp: data.patient_whatsapp }
  }
  const flag = mock.redFlags.find(item => item.id === id && item.status !== 'resolved')
  if (!flag) throw new ApiError(403, 'غير مصرح.')
  return wait({ name: flag.patientName ?? null, whatsapp: flag.patientWhatsapp ?? null })
}

export const listRedFlagAssignees = () =>
  API_MOCK ? wait(demoRedFlagAssignees) : adminApi.redFlagAssignees().then(response => response.data)

export async function assignRedFlag(id: string, userId: string) {
  if (!API_MOCK) return void await adminApi.assignRedFlag(id, userId)
  const flag = mock.redFlags.find(item => item.id === id && item.status !== 'resolved')
  const assignee = demoRedFlagAssignees.find(item => item.id === userId)
  if (!flag || !assignee) throw new ApiError(422, 'تعذّر تغيير المكلّف.')
  flag.assignedTo = assignee.id
  flag.assigneeName = assignee.name
}

export const listDocRequests = () =>
  API_MOCK ? wait(mock.docRequests) : fetchPages(page => adminApi.documents(page)).then(rows => rows.map(mapDoc))

// مسار الدعم يرجع paginator لارافيل خام داخل data (الصفوف في data.data)
export const listTickets = () =>
  API_MOCK ? wait(mock.tickets) : fetchTicketPages().then(rows => rows.map(mapTicket))

export const listEmergencyResources = (): Promise<ApiEmergencyResources> =>
  API_MOCK ? wait({}) : adminApi.emergencyResources().then(response => response.data)

// الباك اند لا يملك حالة نشر للبرامج؛ كل برنامج مُعاد من /admin/programs منشور فعلياً
const mapProgram = (p: ApiProgram): Program => ({
  id: p.id,
  title: p.name,
  kind: p.is_core ? 'أساسي' : 'اختياري',
  modules: p.modules_count ?? 0,
  therapeutic: true,
  status: 'منشور',
})

/** مكتبة البرامج بوحداتها كما يحفظها الخادم — مصدر المعاينة والتحرير */
export const listProgramLibrary = (): Promise<ApiProgram[]> =>
  API_MOCK
    ? wait(demoProgramLibrary.filter(program => !program.archived_at).map(program => ({ ...program, modules: program.modules?.map(module => ({ ...module })) })))
    : fetchPages(page => adminApi.programs({ page }))

export const listPrograms = () =>
  API_MOCK ? wait(mock.programs) : fetchPages(page => adminApi.programs({ page })).then(rows => rows.map(mapProgram))

let demoPackages: ApiPackage[] = [
  { id: 'demo-package-1', code: 'demo_starter', name: 'باقة تجريبية قصيرة', description: 'عرض تجريبي محلي فقط', price: '100.00', number_of_sessions: 4, duration_days: 30, daily_sessions_quota: 1, is_published: true, published_at: '2026-01-01T00:00:00Z' },
  { id: 'demo-package-2', code: 'demo_draft', name: 'مسودة باقة تجريبية', description: null, price: '180.00', number_of_sessions: 8, duration_days: 60, daily_sessions_quota: 1, is_published: false, published_at: null },
]

/** كتالوج الباقات الإداري كما يحفظه الخادم؛ الحالة تنبع من is_published فقط. */
export const listPackageLibrary = (): Promise<ApiPackage[]> =>
  API_MOCK ? wait(demoPackages.map(p => ({ ...p }))) : fetchPages(page => adminApi.packages({ page }))

const demoOverview = (): ApiOverview => ({
  generated_at: new Date().toISOString(),
  users: { total: 0, active: 0, pending_deletion: 0, by_role: {} as ApiOverview['users']['by_role'] },
  patients: {
    total: mock.patients.length,
    with_therapist: mock.patients.filter(p => p.therapistId).length,
    safety_flagged: mock.patients.filter(p => p.status === 'في خطر').length,
    by_compliance: { high: mock.patients.filter(p => (p.compliance ?? 0) >= 70).length, medium: mock.patients.filter(p => (p.compliance ?? 0) >= 50 && (p.compliance ?? 0) < 70).length, low: mock.patients.filter(p => (p.compliance ?? 100) < 50).length },
  },
  therapists: {
    by_approval: {
      pending: mock.therapists.filter(t => t.lifecycle_state === 'pending_review' || t.lifecycle_state === 'update_pending').length,
      approved: mock.therapists.filter(t => t.lifecycle_state === 'approved').length,
      rejected: mock.therapists.filter(t => t.lifecycle_state === 'needs_changes').length,
    },
    at_capacity: 0,
  },
  sessions: {
    today: { pending: 0, confirmed: 1, completed: 1, cancelled: 0 },
    next_7_days: 2,
    awaiting_confirmation: 1,
    reschedule_requests: 0,
    completed_last_30_days: 4,
  },
  clinical: {
    open_red_flags: { high: mock.redFlags.filter(f => f.priority === 'high' && f.status !== 'resolved').length, medium: mock.redFlags.filter(f => f.priority === 'medium' && f.status !== 'resolved').length, low: mock.redFlags.filter(f => f.priority === 'low' && f.status !== 'resolved').length },
    unassigned_red_flags: mock.redFlags.filter(f => f.status !== 'resolved' && !f.assignedTo).length,
    pending_therapist_switches: 0,
  },
  billing: {
    pending_payments: mock.payments.filter(p => p.status === 'قيد المراجعة').length,
    pending_payments_amount: mock.payments.filter(p => p.status === 'قيد المراجعة').reduce((sum, p) => sum + p.amount, 0).toFixed(2),
    approved_last_30_days_amount: mock.payments.filter(p => p.status === 'تمت الموافقة').reduce((sum, p) => sum + p.amount, 0).toFixed(2),
    active_subscriptions: mock.patients.length,
    pending_withdrawals: 0,
    pending_withdrawals_amount: '0.00',
  },
  notifications_last_24h: { by_status: { queued: 0, sent: 0, failed: 0, skipped: 0 }, whatsapp_failed: 0 },
})

export const getOverview = (): Promise<ApiOverview | null> =>
  API_MOCK ? wait(demoOverview()) : adminApi.overview().then(r => r.data)

export interface AuditQuery { action: string; from: string; to: string; page: number; snapshot?: string }
export interface AuditPage extends PageResult<AuditEntry & { id: string }> { actions: string[]; snapshot?: string }
export const AUDIT_PER_PAGE = 25

/** حدّا اليوم بتوقيت المنصة (دمشق، UTC+3 ثابت) — نفس التوقيت الذي تُعرض به السجلات. */
const dayBound = (date: string, end: boolean) => {
  if (!date) return undefined
  const at = new Date(`${date}T${end ? '23:59:59' : '00:00:00'}+03:00`)
  return Number.isNaN(at.getTime()) ? undefined : at.toISOString()
}

/** صفحة واحدة من سجل التدقيق. الصفحات التالية تُطلب بحدّ لقطة الصفحة الأولى فلا تتحرك الصفوف. */
export async function listAuditPage(query: AuditQuery): Promise<AuditPage> {
  if (API_MOCK) {
    const rows = mock.auditLog
      .filter(e => (!query.action || e.action === query.action)
        && (!query.from || e.time.slice(0, 10) >= query.from) && (!query.to || e.time.slice(0, 10) <= query.to))
      .map((e, index) => ({ ...e, id: `mock-${index}` }))
    return wait({
      rows: rows.slice((query.page - 1) * AUDIT_PER_PAGE, query.page * AUDIT_PER_PAGE),
      page: query.page,
      lastPage: Math.max(1, Math.ceil(rows.length / AUDIT_PER_PAGE)),
      total: rows.length,
      actions: [...new Set(mock.auditLog.map(e => e.action))],
    })
  }
  const response = await adminApi.audit({
    action: query.action || undefined,
    from: dayBound(query.from, false),
    to: dayBound(query.to, true),
    snapshot: query.snapshot,
    page: query.page,
    per_page: AUDIT_PER_PAGE,
  })
  const page = onePage(response, query.page)
  return {
    ...page,
    rows: page.rows.map(row => ({ ...mapAudit(row), id: row.id })),
    actions: Array.isArray(response.actions) ? response.actions : [],
    snapshot: typeof response.snapshot === 'string' ? response.snapshot : undefined,
  }
}

export const listFaqs = (): Promise<ApiFaq[]> =>
  API_MOCK ? wait(demoFaqs.map(faq => ({ ...faq }))) : fetchPages(page => adminApi.faqs({ page }))

export const getPatient = (id?: string | null): Promise<(Patient & { therapistName?: string | null }) | null> => {
  if (!id) return wait(null)
  if (API_MOCK) {
    const patient = mock.patients.find(patient => patient.id === id)
    if (!patient) return wait(null)
    return wait({ ...withDemoCompliance(patient), therapistName: mock.therapists.find(therapist => therapist.id === patient.therapistId)?.full_name })
  }
  return adminApi.patient(id).then(({ data }) => {
    // لا يُعرض ملف غير المطلوب: معرّف الرد يجب أن يطابق المعرّف المطلوب.
    if (data?.id !== id) throw new Error('تعذّر تحميل ملف المريض: الرد لا يطابق المعرّف المطلوب.')
    return {
      ...mapPatient(data),
      therapistName: data.therapist === null ? null : data.therapist?.full_name?.trim() || undefined,
    }
  }, (cause: unknown) => {
    if (cause instanceof ApiError && cause.status === 404) return null
    throw cause
  })
}

export interface FeedItem { text: string; by: string; at: string; dot: string }

export const activityFeed = (): Promise<FeedItem[]> =>
  API_MOCK
    ? wait(mock.activityFeed)
    : adminApi.audit({ page: 1 }).then(({ data }) => data.slice(0, 8).map(mapAudit).map(a => ({
        text: a.action,
        by: a.user,
        at: a.time,
        dot: '#1d919e',
      })))

let demoProgramLibrary: ApiProgram[] = mock.programs.map((program) => ({
  id: program.id,
  name: program.title,
  description: `${program.title} — محتوى تجريبي يحاكي عقد مكتبة البرامج.`,
  is_core: program.kind === 'أساسي',
  modules_count: program.modules,
  modules: Array.from({ length: program.modules }, (_, moduleIndex) => ({
    id: `${program.id}-module-${moduleIndex + 1}`,
    program_id: program.id,
    title: `الوحدة ${moduleIndex + 1}`,
    description: `وصف تجريبي للوحدة ${moduleIndex + 1} من ${program.title}.`,
    content_type: 'text' as const,
    body: `نص تعليمي تجريبي للوحدة ${moduleIndex + 1}.`,
    order: moduleIndex + 1,
  })),
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  archived_at: null,
}))

const syncProgramCounts = (program: ApiProgram): ApiProgram => ({
  ...program,
  modules_count: program.modules?.length ?? program.modules_count ?? 0,
})

/* ---------- العمليات (mutations) ---------- */

export async function createProgram(body: { name: string; description: string; is_core?: boolean }) {
  if (!API_MOCK) return adminApi.createProgram(body)
  const program: ApiProgram = {
    id: crypto.randomUUID(), name: body.name, description: body.description, is_core: body.is_core === true,
    modules_count: 0, modules: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString(), archived_at: null,
  }
  demoProgramLibrary = [program, ...demoProgramLibrary]
  return wait({ message: 'created', program })
}

export async function updateProgram(id: string, body: Partial<{ name: string; description: string; is_core: boolean }>) {
  if (!API_MOCK) return adminApi.updateProgram(id, body)
  const current = demoProgramLibrary.find(program => program.id === id)
  if (!current) throw new ApiError(404, 'البرنامج غير موجود.')
  const program = syncProgramCounts({ ...current, ...body, updated_at: new Date().toISOString() })
  demoProgramLibrary = demoProgramLibrary.map(row => row.id === id ? program : row)
  return wait({ message: 'updated', program })
}

export async function archiveProgram(id: string) {
  if (!API_MOCK) return adminApi.archiveProgram(id)
  const current = demoProgramLibrary.find(program => program.id === id)
  if (!current) throw new ApiError(404, 'البرنامج غير موجود.')
  const program = { ...current, archived_at: new Date().toISOString() }
  demoProgramLibrary = demoProgramLibrary.map(row => row.id === id ? program : row)
  return wait({ message: 'archived', program })
}

export async function unarchiveProgram(id: string) {
  if (!API_MOCK) return adminApi.unarchiveProgram(id)
  const current = demoProgramLibrary.find(program => program.id === id)
  if (!current) throw new ApiError(404, 'البرنامج غير موجود.')
  const program = { ...current, archived_at: null }
  demoProgramLibrary = demoProgramLibrary.map(row => row.id === id ? program : row)
  return wait({ message: 'unarchived', program })
}

export async function createProgramModule(programId: string, body: { title: string; description: string; content_type: 'text' | 'video'; body?: string }) {
  if (!API_MOCK) return adminApi.createProgramModule(programId, body)
  const current = demoProgramLibrary.find(program => program.id === programId)
  if (!current) throw new ApiError(404, 'البرنامج غير موجود.')
  const module: ApiProgramModule = {
    id: crypto.randomUUID(), program_id: programId, title: body.title, description: body.description,
    content_type: body.content_type, body: body.body ?? null, order: (current.modules?.length ?? 0) + 1,
  }
  const program = syncProgramCounts({ ...current, modules: [...current.modules ?? [], module], updated_at: new Date().toISOString() })
  demoProgramLibrary = demoProgramLibrary.map(row => row.id === programId ? program : row)
  return wait({ message: 'created', module })
}

export async function updateProgramModule(programId: string, moduleId: string, body: Partial<{ title: string; description: string; body: string }>) {
  if (!API_MOCK) return adminApi.updateProgramModule(programId, moduleId, body)
  const current = demoProgramLibrary.find(program => program.id === programId)
  const existing = current?.modules?.find(module => module.id === moduleId)
  if (!current || !existing) throw new ApiError(404, 'الوحدة غير موجودة.')
  const module = { ...existing, ...body }
  const program = syncProgramCounts({
    ...current,
    modules: current.modules?.map(row => row.id === moduleId ? module : row),
    updated_at: new Date().toISOString(),
  })
  demoProgramLibrary = demoProgramLibrary.map(row => row.id === programId ? program : row)
  return wait({ message: 'updated', module })
}

export async function createPackage(body: Required<PackageWriteBody>) {
  if (!API_MOCK) return adminApi.createPackage(body)
  if (demoPackages.some(pkg => pkg.code === body.code)) throw new ApiError(409, 'A package with this code already exists.')
  const pkg: ApiPackage = {
    id: crypto.randomUUID(), code: body.code, name: body.name, description: body.description ?? null,
    price: body.price, number_of_sessions: body.number_of_sessions, duration_days: body.duration_days,
    daily_sessions_quota: body.daily_sessions_quota, is_published: false, published_at: null, created_at: new Date().toISOString(),
  }
  demoPackages = [pkg, ...demoPackages]
  return wait({ message: 'created', package: pkg })
}

export async function updatePackage(id: string, body: Partial<Omit<PackageWriteBody, 'code'>>) {
  if (!API_MOCK) return adminApi.updatePackage(id, body)
  const current = demoPackages.find(pkg => pkg.id === id)
  if (!current) throw new ApiError(404, 'الباقة غير موجودة.')
  const pkg = { ...current, ...body }
  demoPackages = demoPackages.map(row => row.id === id ? pkg : row)
  return wait({ message: 'updated', package: pkg })
}

export async function publishPackage(id: string) {
  if (!API_MOCK) return adminApi.publishPackage(id)
  const current = demoPackages.find(pkg => pkg.id === id)
  if (!current) throw new ApiError(404, 'الباقة غير موجودة.')
  const pkg = { ...current, is_published: true, published_at: current.published_at ?? new Date().toISOString() }
  demoPackages = demoPackages.map(row => row.id === id ? pkg : row)
  return wait({ message: 'published', package: pkg })
}

export async function unpublishPackage(id: string) {
  if (!API_MOCK) return adminApi.unpublishPackage(id)
  const current = demoPackages.find(pkg => pkg.id === id)
  if (!current) throw new ApiError(404, 'الباقة غير موجودة.')
  const pkg = { ...current, is_published: false }
  demoPackages = demoPackages.map(row => row.id === id ? pkg : row)
  return wait({ message: 'unpublished', package: pkg })
}

let demoFaqs: ApiFaq[] = [
  { id: 'F-1', question: 'كيف أرفع إيصال الحوالة؟', answer: 'من صفحة الاشتراك اختر رفع الإيصال.', is_published: true },
  { id: 'F-2', question: 'متى تُفعّل الباقة؟', answer: 'بعد مراجعة الإيصال خلال 24 ساعة.', is_published: false },
]

export async function createFaq(body: { question: string; answer: string; is_published: boolean; sort_order?: number }) {
  if (!API_MOCK) return adminApi.createFaq(body)
  const faq = { id: crypto.randomUUID(), ...body }
  demoFaqs = [...demoFaqs, faq]
  return wait({ message: 'created', faq })
}

export async function updateFaq(id: string, body: Partial<{ question: string; answer: string; is_published: boolean; sort_order: number }>) {
  if (!API_MOCK) return adminApi.updateFaq(id, body)
  const current = demoFaqs.find(faq => faq.id === id)
  if (!current) throw new ApiError(404, 'السؤال غير موجود.')
  const faq = { ...current, ...body }
  demoFaqs = demoFaqs.map(row => row.id === id ? faq : row)
  return wait({ message: 'updated', faq })
}

export async function reviewPayment(id: string, action: 'approve' | 'reject', note?: string) {
  if (!API_MOCK) return adminApi.reviewPayment(id, action, note)
  const payment = mock.payments.find(row => row.id === id)
  if (!payment || payment.status === 'تمت الموافقة' || payment.status === 'مرفوض') throw new ApiError(404, 'الحوالة غير موجودة أو رُوجعت مسبقاً.')
  payment.status = action === 'approve' ? 'تمت الموافقة' : 'مرفوض'
  return wait(undefined)
}

export async function decideTherapist(id: string, revision_id: string, action: 'approve' | 'reject', note: string) {
  if (!API_MOCK) {
    if (action === 'approve') return adminApi.approveTherapist(id, { revision_id, ...(note ? { note } : {}) })
    return adminApi.rejectTherapist(id, { revision_id, note })
  }
  const row = getMockTherapist(id)
  const revision = row.pending_revision
  if (row.last_review?.revision_id === revision_id) throw new ApiError(409, '', undefined, 'already_decided')
  if (revision?.id !== revision_id) throw new ApiError(404, '')
  if (revision.status === 'superseded') throw new ApiError(409, '', undefined, 'revision_superseded')
  if (revision.status !== 'pending') throw new ApiError(409, '', undefined, 'already_decided')
  requireMockAction(row, action)
  const approved = action === 'approve'
  const published = approved ? revision.data : row.published
  if (approved && published.email && mock.therapists.some(t => t.id !== id && t.email?.toLowerCase() === published.email?.toLowerCase())) {
    throw new ApiError(422, '', { email: ['البريد الإلكتروني مستخدم.'] })
  }
  const status = approved ? 'approved' : 'rejected'
  const lifecycle = approved || revision.kind === 'update' ? 'approved' : 'needs_changes'
  const reviewed_at = new Date().toISOString()
  mock.therapists[mock.therapists.indexOf(row)] = {
    ...row, ...published, published, full_name: published.full_name ?? row.full_name, pending_revision: null,
    approval_status: revision.kind === 'initial' ? status : row.approval_status,
    approval_note: revision.kind === 'initial' ? (approved ? null : note) : row.approval_note,
    lifecycle_state: lifecycle, allowed_actions: mock.mockLifecycleActions[lifecycle],
    last_review: { revision_id, kind: revision.kind, status, note: note || null, reviewed_at },
    last_rejected_revision: approved ? row.last_rejected_revision : { ...revision, status, review_note: note, reviewed_at },
  }
}

export async function setTherapistActive(id: string, active: boolean) {
  if (!API_MOCK) return adminApi.setUserActive(id, active)
  const row = getMockTherapist(id)
  requireMockAction(row, active ? 'reactivate' : 'suspend')
  const lifecycle = !active ? 'suspended' : row.pending_revision
    ? row.pending_revision.kind === 'update' ? 'update_pending' : 'pending_review'
    : row.approval_status === 'approved' ? 'approved'
      : row.approval_status === 'rejected' ? 'needs_changes' : 'awaiting_profile'
  mock.therapists[mock.therapists.indexOf(row)] = {
    ...row, is_active: active, lifecycle_state: lifecycle, allowed_actions: mock.mockLifecycleActions[lifecycle],
  }
}

function requireMockAction(row: ApiAdminTherapist, action: TherapistActionCode) {
  if (!row.allowed_actions?.includes(action)) throw new ApiError(409, '', undefined, 'action_not_allowed')
}

export async function manageTherapistInvitation(id: string, action: 'resend_invite' | 'cancel_invite') {
  if (!API_MOCK) return action === 'resend_invite' ? adminApi.resendInvitation(id) : adminApi.cancelInvitation(id)
  const row = getMockTherapist(id)
  requireMockAction(row, action)
  if (action === 'cancel_invite') mock.therapists.splice(mock.therapists.indexOf(row), 1)
}

export async function inviteUser(body: CreateUserBody) {
  if (!API_MOCK) return adminApi.createUser(body)
  if (body.role === 'therapist') {
    const { application_ref } = body.therapist
    if (mock.therapists.some(t => t.application_ref === application_ref)) {
      throw new ApiError(422, APPLICATION_REF_TAKEN, { 'therapist.application_ref': [APPLICATION_REF_TAKEN] })
    }
    mock.therapists.unshift(mock.mockTherapist({
      id: crypto.randomUUID(), full_name: body.name, approval_status: null, created_at: new Date().toISOString(),
      whatsapp_number: body.whatsapp_number, application_ref, lifecycle_state: 'invited', is_active: false, availability: [],
    }))
  } else mockStaff.invite(body)
}

export const listStaff = (page: number, role: Role | null, userId: string | null) =>
  API_MOCK ? mockStaff.list(role, userId, page) : adminApi.users({ page })

export async function changeStaff(id: string, action: StaffAction, role: Role | null, userId: string | null): Promise<void> {
  if (API_MOCK) return mockStaff.change(id, action, role, userId)
  if (action === 'resend_invite') await adminApi.resendInvitation(id)
  else if (action === 'cancel_invite') await adminApi.cancelInvitation(id)
  else await adminApi.setUserActive(id, action === 'reactivate')
}

export async function requestDocument(userId: string, type: keyof typeof DOCUMENT_TYPES, reason?: string) {
  if (!API_MOCK) return void await adminApi.requestDocument(userId, type, reason)
  const therapist = getMockTherapist(userId)
  mock.docRequests.unshift({
    id: crypto.randomUUID(), subject: DOCUMENT_TYPES[type], reason: reason ?? '', requestedBy: 'عرض تجريبي', recipient: therapist.full_name,
    date: new Date().toISOString(), status: 'requested',
  })
}

export async function reviewDocument(id: string, action: 'approve' | 'reject', note?: string) {
  if (!API_MOCK) return void await adminApi.reviewDocument(id, action, note)
  const row = mock.docRequests.find(d => d.id === id)
  if (!row || row.status !== 'submitted') throw new ApiError(409, 'الطلب ليس بانتظار المراجعة.')
  row.status = action === 'approve' ? 'approved' : 'rejected'
  row.reviewNote = note
}

export async function downloadDocument(doc: DocRequest) {
  if (!doc.downloadPath) return
  const blob = await api.getBlob(doc.downloadPath)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = doc.filename ?? 'مستند'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const mockTicketDetail = (id: string): ApiSupportTicket => ({
  id, user_id: 'P-1', type: 'technical', subject: mock.tickets.find(t => t.id === id)?.title ?? '', description: '',
  has_attachment: false, status: 'open', assigned_to: null, created_at: '', updated_at: '', replies: [],
})

export const getTicket = (id: string): Promise<ApiSupportTicket> =>
  API_MOCK ? wait(mockTicketDetail(id)) : adminApi.ticket(id).then(response => response.data)

export async function assignTicket(id: string, userId: string) {
  if (!API_MOCK) return adminApi.assignTicket(id, userId).then(() => undefined)
  if (!mock.tickets.some(ticket => ticket.id === id)) throw new ApiError(404, 'التذكرة غير موجودة.')
  return wait(undefined)
}

export async function replyTicket(id: string, body: string) {
  if (!API_MOCK) return adminApi.replyTicket(id, body).then(() => undefined)
  if (!mock.tickets.some(ticket => ticket.id === id)) throw new ApiError(404, 'التذكرة غير موجودة.')
  return wait(undefined)
}

export async function setTicketStatus(id: string, status: string) {
  if (!API_MOCK) return adminApi.setTicketStatus(id, status)
  const ticket = mock.tickets.find(row => row.id === id)
  if (!ticket) throw new ApiError(404, 'التذكرة غير موجودة.')
  ticket.status = status === 'in_progress' ? 'قيد المعالجة' : status === 'resolved' || status === 'closed' ? 'مغلقة' : 'مفتوحة'
  return wait(undefined)
}

export const decideRedFlag = (
  id: string,
  decision: 'reactivate' | 'keep_hold' | 'close',
  note: string,
) =>
  API_MOCK
    ? wait(mock.applyRedFlagDecision(id, decision, note))
    : adminApi.decideRedFlag(id, { decision, note }).then(response => response.data)

export const listTherapistSwitches = (status: ApiTherapistSwitch['status']): Promise<ApiTherapistSwitch[]> =>
  API_MOCK ? wait([]) : fetchPages(page => adminApi.therapistSwitches({ status, page }))

export const reviewTherapistSwitch = (id: string, action: 'approve' | 'reject') =>
  API_MOCK ? wait(undefined) : adminApi.reviewSwitch(id, action).then(() => undefined)

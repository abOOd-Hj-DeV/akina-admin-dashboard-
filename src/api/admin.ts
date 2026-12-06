/** دوال endpoints الإدارة — /api/v1/admin/* حسب مرجعية الـAPI */
import { api } from './client'
import type { LaravelPaginator, Page } from './client'
import type {
  ApiAdminPatient, ApiAdminPatientDetail, ApiAdminTherapist, ApiAdminTherapistDetail, ApiAdminUser,
  ApiAuditEntry, ApiClinicalReport, ApiDocument, ApiFaq, ApiFinanceSummary, ApiOverview, ApiPayment, ReportPeriod,
  ApiCareLifecycle, ApiEmergencyResources, ApiPackage, ApiPaymentReviewResponse, ApiProgram, ApiProgramModule, ApiRedFlag, ApiRedFlagAssignee, ApiRedFlagCounts, ApiRedFlagStats, ApiSupportTicket, ApiTherapeuticCategory, ApiTherapistSwitch, ApiWithdrawal, CreateUserBody,
  PackageWriteBody, TherapistLifecycle, TherapistOptions, WithdrawalAction, WithdrawalStatus,
} from './types'

/** ProgramController::moduleRules */
export interface ProgramModuleBody {
  title: string
  description: string
  content_type: 'text' | 'video'
  body?: string | null
  media_url?: string | null
  exercise?: string | null
  homework_prompt?: string | null
  tracking_tools?: string[]
  order?: number
  is_hideable?: boolean
}

const qs = (params: Record<string, string | number | boolean | undefined>) => {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') {
    // الخادم يقبل القيم المنطقية 1/0 فقط؛ «true» تُرفض بـ422
    q.set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v))
  }
  const s = q.toString()
  return s ? `?${s}` : ''
}

const periodQuery = ({ from, to }: ReportPeriod) => {
  const query = new URLSearchParams()
  if (from) query.set('from', from)
  if (to) query.set('to', to)
  return query.size ? `?${query}` : ''
}

export const adminApi = {
  // نظرة عامة — admin, super_admin
  overview: () => api.get<{ data: ApiOverview }>('/api/v1/admin/overview'),
  notifications: () => api.get<Page<unknown>>('/api/v1/admin/notifications'),

  // المرضى — admin, super_admin, clinical_supervisor
  patients: (f: { search?: string; therapist_id?: string; unassigned?: boolean; safety_flag?: boolean; compliance_level?: string; is_active?: boolean; page?: number; per_page?: number } = {}) =>
    api.get<Page<ApiAdminPatient>>(`/api/v1/admin/patients${qs(f)}`),
  patient: (id: string) => api.get<{ data: ApiAdminPatientDetail }>(`/api/v1/admin/patients/${id}`),
  patientCareLifecycle: (id: string) => api.get<ApiCareLifecycle | { data?: ApiCareLifecycle | null }>(`/api/v1/admin/patients/${id}/care-lifecycle`),

  therapists: (f: { lifecycle_state?: TherapistLifecycle; q?: string; page: number; per_page?: number }) =>
    api.get<Required<Page<ApiAdminTherapist>> & { meta?: { can_invite?: boolean } }>(`/api/v1/admin/therapists${qs(f)}`),
  therapist: (id: string) => api.get<{ data: ApiAdminTherapistDetail }>(`/api/v1/admin/therapists/${id}`),
  therapistOptions: () => api.get<{ data: TherapistOptions }>('/api/v1/meta/therapist-options'),
  approveTherapist: (id: string, body: { revision_id: string; note?: string }) =>
    api.post(`/api/v1/admin/therapists/${id}/approve`, body, false),
  rejectTherapist: (id: string, body: { revision_id: string; note: string }) =>
    api.post(`/api/v1/admin/therapists/${id}/reject`, body, false),
  setClientsLimit: (id: string, clients_limit: number) =>
    api.put(`/api/v1/admin/therapists/${id}/clients-limit`, { clients_limit }),

  // المدفوعات — المدير والمدير الرئيسي
  payments: (f: { page?: number; status?: 'pending' | 'approved' | 'rejected' | 'all'; per_page?: number } = {}) =>
    api.get<Page<ApiPayment>>(`/api/v1/admin/payments${qs(f)}`),
  reviewPayment: (id: string, action: 'approve' | 'reject', note?: string) =>
    api.post<ApiPaymentReviewResponse>(`/api/v1/admin/payments/${id}/review`, { action, note }, true),

  // السحوبات — المدير والمدير الرئيسي
  withdrawals: (page?: number, status?: WithdrawalStatus) =>
    api.get<Page<ApiWithdrawal>>(`/api/v1/admin/withdrawals${qs({ page, status })}`),
  reviewWithdrawal: (id: string, action: WithdrawalAction, note?: string) =>
    api.post(`/api/v1/admin/withdrawals/${id}/review`, { action, note }, true),

  financeSummary: (period: ReportPeriod = {}) =>
    api.get<{ data: ApiFinanceSummary }>(`/api/v1/admin/finance/summary${periodQuery(period)}`),
  exportFinanceCsv: (period: ReportPeriod = {}) => api.getBlob(`/api/v1/admin/reports/finance/export${periodQuery(period)}`),
  exportClinicalCsv: (period: ReportPeriod = {}) => api.getBlob(`/api/v1/admin/reports/clinical/export${periodQuery(period)}`),
  exportAuditCsv: (f: { action?: string; from?: string; to?: string } = {}) => api.getBlob(`/api/v1/admin/audit/export${qs(f)}`),
  // مؤشرات سريرية مجمّعة — super_admin, clinical_supervisor
  clinicalReport: (period: ReportPeriod = {}) =>
    api.get<{ data: ApiClinicalReport }>(`/api/v1/admin/reports/clinical${periodQuery(period)}`),

  // الرايات الحمراء — + clinical_supervisor
  redFlags: (f: { status?: string; priority?: string; type?: string; page?: number } = {}) =>
    api.get<Page<ApiRedFlag> & { stats?: ApiRedFlagStats }>(`/api/v1/admin/red-flags${qs(f)}`),
  redFlag: (id: string) => api.get<{ data: ApiRedFlag }>(`/api/v1/admin/red-flags/${id}`),
  redFlagContact: (id: string) =>
    api.post<{ data: { patient_name: string | null; patient_whatsapp: string | null } }>(`/api/v1/admin/red-flags/${id}/contact`, {}),
  redFlagCounts: () => api.get<{ data: ApiRedFlagCounts }>('/api/v1/admin/red-flags/stats'),
  redFlagAssignees: () => api.get<{ data: ApiRedFlagAssignee[] }>('/api/v1/admin/red-flags/assignees'),
  assignRedFlag: (id: string, user_id: string) =>
    api.post<{ data: ApiRedFlag }>(`/api/v1/admin/red-flags/${id}/assign`, { user_id }),
  decideRedFlag: (
    id: string,
    body: { decision: 'reactivate' | 'keep_hold' | 'close'; note: string },
  ) => api.post<{ message: string; data: ApiRedFlag }>(`/api/v1/admin/red-flags/${id}/decision`, body),

  // التصنيفات العلاجية — وفق عقد دورة الرعاية
  therapeuticCategories: (f: { include_inactive?: boolean } = {}) =>
    api.get<{ data: ApiTherapeuticCategory[] }>(`/api/v1/admin/therapeutic-categories${qs(f)}`),
  createTherapeuticCategory: (body: { key: string; name_ar: string; name_en?: string | null }) =>
    api.post<{ message: string; data: ApiTherapeuticCategory }>('/api/v1/admin/therapeutic-categories', body, true),
  updateTherapeuticCategory: (id: string, body: Partial<{ name_ar: string; name_en: string | null; is_active: boolean }>) =>
    api.put<{ message: string; data: ApiTherapeuticCategory }>(`/api/v1/admin/therapeutic-categories/${id}`, body),

  // البرامج — + clinical_supervisor
  programs: (f: { page?: number; archived?: boolean } = {}) => api.get<Page<ApiProgram>>(`/api/v1/admin/programs${qs(f)}`),
  createProgram: (body: { name: string; description: string; is_core?: boolean; therapeutic_category_id: string }) =>
    api.post<{ message: string; program: ApiProgram }>('/api/v1/admin/programs', body, true),
  updateProgram: (id: string, body: Partial<{ name: string; description: string; is_core: boolean; therapeutic_category_id: string }>) =>
    api.put<{ message: string; program: ApiProgram }>(`/api/v1/admin/programs/${id}`, body),
  archiveProgram: (id: string) =>
    api.post<{ message: string; program: ApiProgram }>(`/api/v1/admin/programs/${id}/archive`, {}),
  unarchiveProgram: (id: string) =>
    api.post<{ message: string; program: ApiProgram }>(`/api/v1/admin/programs/${id}/unarchive`, {}),
  deleteProgram: (id: string) => api.del<{ message: string }>(`/api/v1/admin/programs/${id}`),
  createProgramModule: (programId: string, body: ProgramModuleBody) =>
    api.post<{ message: string; module: ApiProgramModule }>(`/api/v1/admin/programs/${programId}/modules`, body, true),
  updateProgramModule: (programId: string, moduleId: string, body: Partial<ProgramModuleBody>) =>
    api.put<{ message: string; module: ApiProgramModule }>(`/api/v1/admin/programs/${programId}/modules/${moduleId}`, body),
  deleteProgramModule: (programId: string, moduleId: string) =>
    api.del<{ message: string }>(`/api/v1/admin/programs/${programId}/modules/${moduleId}`),
  // باقات الاشتراك — admin/super_admin/clinical_supervisor حسب عقد الخادم
  packages: (f: { page?: number; per_page?: number } = {}) => api.get<Page<ApiPackage>>(`/api/v1/admin/packages${qs(f)}`),
  createPackage: (body: Required<PackageWriteBody>) =>
    api.post<{ message: string; package: ApiPackage }>('/api/v1/admin/packages', body, true),
  updatePackage: (id: string, body: Partial<Omit<PackageWriteBody, 'code'>>) =>
    api.put<{ message: string; package: ApiPackage }>(`/api/v1/admin/packages/${id}`, body),
  publishPackage: (id: string) =>
    api.post<{ message: string; package: ApiPackage }>(`/api/v1/admin/packages/${id}/publish`, {}),
  unpublishPackage: (id: string) =>
    api.post<{ message: string; package: ApiPackage }>(`/api/v1/admin/packages/${id}/unpublish`, {}),

  // طلبات الملفات — admin, super_admin فقط
  documents: (page?: number) => api.get<Page<ApiDocument>>(`/api/v1/admin/documents${qs({ page })}`),
  document: (id: string) => api.get<{ data: ApiDocument }>(`/api/v1/admin/documents/${id}`),
  requestDocument: (user_id: string, doc_type: string, reason?: string) =>
    api.post<{ data: ApiDocument }>('/api/v1/admin/documents', { user_id, doc_type, reason }, true),
  reviewDocument: (id: string, action: 'approve' | 'reject', note?: string) =>
    api.post(`/api/v1/admin/documents/${id}/review`, { action, note }, true),

  // الدعم — + clinical_supervisor, support_agent
  // الباك اند يرجع paginator لارافيل كامل داخل data (data.data = الصفوف)
  tickets: (f: { status?: string; page?: number } = {}) =>
    api.get<{ data: LaravelPaginator<ApiSupportTicket> }>(`/api/v1/admin/support${qs(f)}`),
  ticket: (id: string) => api.get<{ data: ApiSupportTicket }>(`/api/v1/admin/support/${id}`),
  emergencyResources: () => api.get<{ data: ApiEmergencyResources }>('/api/v1/admin/support/emergency-resources'),
  assignTicket: (id: string, assigned_to: string) =>
    api.post(`/api/v1/admin/support/${id}/assign`, { assigned_to }, true),
  replyTicket: (id: string, body: string) =>
    api.post(`/api/v1/admin/support/${id}/replies`, { body }, true),
  setTicketStatus: (id: string, status: string) =>
    api.post(`/api/v1/admin/support/${id}/status`, { status }),

  // تبديل المعالج — + clinical_supervisor
  therapistSwitches: (f: { status?: ApiTherapistSwitch['status']; page?: number } = {}) =>
    api.get<Page<ApiTherapistSwitch>>(`/api/v1/admin/therapist-switches${qs(f)}`),
  reviewSwitch: (id: string, action: 'approve' | 'reject', note?: string) =>
    api.post<{ data: ApiTherapistSwitch }>(`/api/v1/admin/therapist-switches/${id}/review`, { action, note }, true),

  // الأسئلة الشائعة — + content_manager
  faqs: (f: { page?: number } = {}) => api.get<Page<ApiFaq>>(`/api/v1/admin/faqs${qs(f)}`),
  createFaq: (body: { question: string; answer: string; is_published: boolean; sort_order?: number }) => api.post('/api/v1/admin/faqs', body, true),
  updateFaq: (id: string, body: Partial<{ question: string; answer: string; is_published: boolean; sort_order: number }>) =>
    api.put(`/api/v1/admin/faqs/${id}`, body),

  // المستخدمون — + clinical_supervisor
  users: (f: { role?: string; search?: string; page?: number } = {}) =>
    api.get<LaravelPaginator<ApiAdminUser>>(`/api/v1/admin/users${qs(f)}`),
  createUser: (body: CreateUserBody) =>
    api.post<{ message: string; user: ApiAdminUser; invitation_expires_at: string }>('/api/v1/admin/users', body, true),
  setUserActive: (id: string, is_active: boolean) =>
    api.patch(`/api/v1/admin/users/${id}/active`, { is_active }),
  resendInvitation: (id: string) => api.post(`/api/v1/admin/users/${id}/invitation/resend`),
  cancelInvitation: (id: string) => api.del(`/api/v1/admin/users/${id}/invitation`),

  // السجل — admin, super_admin
  audit: (f: { action?: string; user_id?: string; from?: string; to?: string; snapshot?: string; page?: number; per_page?: number } = {}) =>
    api.get<Page<ApiAuditEntry> & { actions?: string[]; snapshot?: string }>(`/api/v1/admin/audit${qs(f)}`),
}

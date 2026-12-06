/** أنواع عقد الباك اند حسب sakina-api-reference (Laravel API v1) — snake_case كما يرد */

export type ApiRole =
  | 'patient' | 'therapist' | 'super_admin' | 'admin'
  | 'clinical_supervisor' | 'finance_partner' | 'support_agent' | 'content_manager'

export interface ApiUser {
  id: string
  name: string
  email: string
  role: ApiRole
  whatsapp_number: string
  is_active: boolean
  last_login: string | null
  created_at: string
}

export interface AuthResponse {
  message: string
  user: ApiUser
  access_token: string
  token_type: 'Bearer'
  expires_at: string
  refresh_token: string
  refresh_expires_at: string
}

/** ردّ /auth/login لحسابات الإدارة: يُرسل رمز 2FA عبر واتساب بدل التوكن */
export interface TwoFactorChallenge {
  requires_2fa: true
  message: string
  /** رمز التحدي الذي يربط الباك اند الـOTP به — مطلوب في /login/2fa و/login/2fa/resend */
  login_challenge: string
  challenge_expires_at?: string
  request_reference?: string
}

export interface ApiOverview {
  generated_at: string
  users: { total: number; active: number; pending_deletion: number; by_role: Record<ApiRole, number> }
  patients: { total: number; with_therapist: number; safety_flagged: number; by_compliance: Record<'high' | 'medium' | 'low', number> }
  therapists: { by_approval: Record<'pending' | 'approved' | 'rejected', number>; at_capacity: number }
  sessions: {
    today: Record<'pending' | 'confirmed' | 'completed' | 'cancelled', number> & { missed?: number }
    next_7_days: number; awaiting_confirmation: number; reschedule_requests: number; completed_last_30_days: number
  }
  clinical: { open_red_flags: Record<'high' | 'medium' | 'low', number>; unassigned_red_flags: number; pending_therapist_switches: number }
  billing: {
    pending_payments: number; pending_payments_amount: string; approved_last_30_days_amount: string
    active_subscriptions: number; pending_withdrawals: number; pending_withdrawals_amount: string
  }
  notifications_last_24h: { by_status: Record<'queued' | 'sent' | 'failed' | 'skipped', number>; whatsapp_failed: number }
}

export interface ApiAdminPatient {
  id: string
  // الخادم يرسل null لما لا يحق للدور قراءته (الهوية للمشرف السريري، المقاييس السريرية للمدير)
  full_name: string | null
  email: string | null
  whatsapp_number: string | null
  is_active: boolean
  deletion_scheduled_at: string | null
  last_login: string | null
  joined_at: string
  safety_flag: boolean
  compliance_level: 'high' | 'medium' | 'low' | null
  compliance_score?: number | null
  compliance_computed_at?: string | null
  therapist: { id: string; full_name: string } | null
  upcoming_sessions_count: number
}

export interface ApiAdminPatientDetail extends ApiAdminPatient {
  // يتوسع حسب رد GET /admin/patients/{id} — بدون المحتوى السريري حسب اختبار المرجعية
  sessions_count?: number
  subscription?: { status: string; package?: string } | null
}

export interface ApiTherapeuticCategory {
  id: string
  key: string
  name_ar: string
  name_en?: string | null
  is_active: boolean
}

/** مرجع مختصر كما تعيده read-models دورة الرعاية */
export interface ApiCareEntityRef {
  id?: string
  name?: string | null
  key?: string | null
  name_ar?: string | null
}

export interface ApiCarePackageRef extends ApiCareEntityRef {
  code?: string | null
  price?: string | number | null
  number_of_sessions?: number | null
  duration_days?: number | null
  daily_sessions_quota?: number | null
  is_published?: boolean | null
}

export type ApiCareCategoryRef = ApiCareEntityRef | ApiTherapeuticCategory

export interface ApiCareLifecycleSubscription {
  id?: string
  type?: string | null
  status?: string | null
  verification_status?: string | null
  payment_status?: string | null
  is_active?: boolean | null
  package_id?: string | null
  recommendation_id?: string | null
  program_id?: string | null
  therapeutic_category_id?: string | null
  program_name?: string | null
  category_key?: string | null
  enrollment_id?: string | null
  start_date?: string | null
  end_date?: string | null
  price?: string | number | null
  sessions_total?: number | null
  sessions_used?: number | null
  sessions_remaining?: number | null
  duration_days?: number | null
  daily_sessions_quota?: number | null
  package?: ApiCarePackageRef | null
  program?: ApiCareEntityRef | null
  therapeutic_category?: ApiCareCategoryRef | null
}

export interface ApiCareLifecycleProgress {
  percent?: number | null
  completed_modules?: number | null
  total_modules?: number | null
  completed_at?: string | null
}

export interface ApiCareLifecycleEnrollment {
  id?: string
  status?: 'active' | 'completed' | 'cancelled' | 'expired' | string
  patient_id?: string | null
  program_id?: string | null
  therapeutic_category_id?: string | null
  program_name?: string | null
  subscription_id?: string | null
  package_id?: string | null
  package_name?: string | null
  recommendation_id?: string | null
  started_at?: string | null
  completed_at?: string | null
  expires_at?: string | null
  sessions_total?: number | null
  sessions_used?: number | null
  sessions_remaining?: number | null
  progress_percent?: number | null
  modules_completed?: number | null
  modules_total?: number | null
  package?: ApiCarePackageRef | null
  program?: ApiCareEntityRef | null
  therapeutic_category?: ApiCareCategoryRef | null
  subscription?: ApiCareLifecycleSubscription | null
  modules?: { started?: number | null; completed?: number | null } | null
  progress?: ApiCareLifecycleProgress | null
}

export interface ApiCareLifecycleRecommendation {
  id?: string
  status?: 'pending' | 'accepted' | 'rejected' | 'alternative_selected' | 'superseded' | 'expired' | string
  decision_reason?: string | null
  /** مرفوضة ولا توجد باقة بديلة قابلة للشراء: تنتظر توصية جديدة من المعالج. */
  needs_new_recommendation?: boolean | null
  created_at?: string | null
  decided_at?: string | null
  package?: ApiCarePackageRef | null
  selected_package?: ApiCarePackageRef | null
  program?: ApiCareEntityRef | null
  therapeutic_category?: ApiCareCategoryRef | null
}

export interface ApiCareLifecycleDiagnosis {
  id?: string
  status?: string | null
  severity_text?: string | null
  created_at?: string | null
  therapeutic_category_id?: string | null
  therapeutic_category?: ApiCareCategoryRef | null
  category?: ApiCareCategoryRef | null
}

export interface ApiCareLifecycle {
  patient?: {
    id?: string
    full_name?: string | null
    safety_flag?: boolean | null
    therapist?: { id?: string; full_name?: string | null } | null
  } | null
  therapist?: { id?: string; full_name?: string | null } | null
  diagnosis?: ApiCareLifecycleDiagnosis | null
  latest_diagnosis?: ApiCareLifecycleDiagnosis | null
  recommendations?: ApiCareLifecycleRecommendation[]
  current_recommendation?: ApiCareLifecycleRecommendation | null
  subscriptions?: ApiCareLifecycleSubscription[]
  current_subscription?: ApiCareLifecycleSubscription | null
  enrollments?: ApiCareLifecycleEnrollment[]
  active_enrollment?: ApiCareLifecycleEnrollment | null
  sessions?: {
    total?: number | null
    completed?: number | null
    cancelled?: number | null
    /** جلسات مؤكدة لم تنعقد (status = missed): نهائية، ليست قادمة ولا مستخدمة. */
    missed?: number | null
    upcoming?: number | null
    used?: number | null
    remaining?: number | null
  } | null
  modules?: {
    started?: number | null
    completed?: number | null
  } | null
  progress?: ApiCareLifecycleProgress | null
  red_flags?: {
    open?: number | null
    total?: number | null
    resolved?: number | null
    safety_flag?: boolean | null
    on_hold?: boolean | null
  } | null
  payment?: {
    status?: string | null
    verification_status?: string | null
    latest_payment_id?: string | null
    enrollment_id?: string | null
  } | null
}

export interface ApiPayment {
  id: string
  subscription_id: string
  enrollment_id?: string | null
  therapy_session_id: string | null
  patient_id: string
  patient_name: string
  amount: string
  currency?: string
  status: 'pending' | 'approved' | 'rejected'
  note: string | null
  reviewer_id: string | null
  reviewed_at: string | null
  proof_file_path: string | null
  created_at: string
  package?: ApiCarePackageRef | null
  program?: ApiCareEntityRef | null
  therapeutic_category?: ApiTherapeuticCategory | null
  subscription?: ApiCareLifecycleSubscription | null
  enrollment?: ApiCareLifecycleEnrollment | null
}

export interface ApiPaymentReviewPaymentEnvelope {
  payment?: ApiPayment | null
  data?: ApiPayment | null
}

export interface ApiPaymentReviewResponse {
  message?: string
  payment?: ApiPayment | ApiPaymentReviewPaymentEnvelope | null
  enrollment_id?: string | null
}

export interface ApiEmergencyResources {
  ambulance?: string | null
  police?: string | null
  hotlines?: Array<{ label: string; phones: string[] }> | null
  notice?: string | null
}

export interface ApiRedFlag {
  id: string
  patient_id: string
  // لا هوية في القائمة ولا في البلاغ؛ تُكشف من مسار contact للمكلّف بالحالة النشطة فقط
  can_reveal_contact?: boolean
  type: string
  source?: string | null
  priority: string
  status: 'open' | 'assigned' | 'resolved' | string
  description: string
  action_taken: string | null
  assigned_to: string | null
  assignee_name?: string | null
  therapist_name?: string | null
  assessment_id: string | null
  assessment_score?: number | null
  on_hold: boolean
  allowed_decisions?: Array<'reactivate' | 'keep_hold' | 'close'>
  hold_since: string | null
  reactivation_requested_at: string | null
  previous_flag_id: string | null
  created_at: string
  updated_at: string
}

export interface ApiRedFlagStats {
  total: number; open: number; resolved: number; high_priority: number; by_type: Record<string, number>
}

export interface ApiRedFlagAssignee {
  id: string
  name: string
}

export type ApiRedFlagCounts = Record<'open' | 'resolved', Record<'high' | 'medium' | 'low', number>>

export type TherapistApproval = 'pending' | 'approved' | 'rejected'
export type TherapistLifecycle = 'invited' | 'awaiting_profile' | 'pending_review' | 'needs_changes' | 'approved' | 'update_pending' | 'suspended'
export type TherapistActionCode = 'resend_invite' | 'cancel_invite' | 'approve' | 'reject' | 'suspend' | 'reactivate'

export interface TherapistProfile {
  full_name: string | null
  job_title: string | null
  specialty: string | null
  bio: string | null
  email: string | null
  city: string | null
  country: string | null
  languages: string[] | null
  years_of_experience: number | null
}

export interface TherapistRevisionSummary {
  id: string
  kind: 'initial' | 'update'
  submitted_at: string
}

export type TherapistProfileChanges = {
  [Field in keyof TherapistProfile]?: { old: TherapistProfile[Field]; new: TherapistProfile[Field] }
}

export interface TherapistRevision extends TherapistRevisionSummary {
  status: 'pending' | 'approved' | 'rejected' | 'superseded'
  data: TherapistProfile
  changes?: TherapistProfileChanges
  review_note?: string | null
  reviewed_at?: string | null
}

export interface TherapistLastReview {
  revision_id: string
  kind: TherapistRevisionSummary['kind']
  status: 'approved' | 'rejected'
  note: string | null
  reviewed_at: string
}

export interface ApiAdminTherapist extends TherapistProfile {
  id: string
  full_name: string
  application_ref: string | null
  lifecycle_state?: string | null
  allowed_actions?: string[] | null
  review_count: number
  activated?: boolean | null
  phone_verified_at?: string | null
  pending_revision: TherapistRevisionSummary | null
  rating: number | string | null
  approval_status: TherapistApproval | null
  can_accept_new_clients: boolean
  availability: unknown
  clients_count: number
  clients_limit: number | null
  is_active: boolean
  whatsapp_number: string | null
  created_at: string
  approval_note: string | null
  submitted_at: string | null
}

export interface ApiAdminTherapistDetail extends ApiAdminTherapist {
  published: TherapistProfile
  pending_revision: TherapistRevision | null
  last_review: TherapistLastReview | null
  last_rejected_revision?: TherapistRevision | null
}

export interface TherapistOption {
  code: string
  name_ar: string
}

export interface TherapistOptions {
  countries: TherapistOption[]
  languages: TherapistOption[]
  specialties: TherapistOption[]
}

/** SupportService::toArray — لا priority ولا requester؛ النوع type والمُرسل user */
export interface ApiSupportTicket {
  id: string
  user_id: string
  type: 'technical' | 'billing' | 'clinical' | 'other' | string
  subject: string
  description: string
  has_attachment: boolean
  status: 'open' | 'in_progress' | 'resolved' | 'closed' | string
  assigned_to: string | null
  created_at: string
  updated_at: string
  user?: { id: string; name?: string | null; email?: string | null; whatsapp_number?: string | null; role?: ApiRole } | null
  /** SupportService::replyToArray — تُعاد في مسار التفاصيل فقط */
  replies?: { id: string; user_id: string; from_staff: boolean; author_name: string | null; body: string; created_at: string }[] | null
}

/** DocumentRequestService::toArray (staff view) */
export interface ApiDocument {
  id: string
  doc_type: string
  status: 'requested' | 'submitted' | 'approved' | 'rejected' | string
  reason?: string | null
  review_note?: string | null
  has_file: boolean
  original_name?: string | null
  download_url?: string | null
  requested_at: string
  submitted_at?: string | null
  reviewed_at?: string | null
  user_id: string
  user_name?: string | null
  requested_by?: string | null
  requested_by_name?: string | null
}

export interface ApiFaq {
  id: string
  question: string
  answer: string
  sort_order?: number
  /** المنشور فقط يظهر في تطبيق المريض؛ المخفي يبقى في الإدارة */
  is_published: boolean
}

/** WalletService::serializeWithdrawal — يرجع therapist_id فقط بدون كائن معالج */
export type WithdrawalStatus = 'pending' | 'approved' | 'rejected' | 'paid'
export type WithdrawalAction = 'approve' | 'reject' | 'paid'

export interface FinanceTotal {
  count: number
  amount: string
}

export interface ApiFinanceSummary {
  currency: string
  period: { from: string | null; to: string | null }
  /** الإيراد = مجموع الحوالات المعتمدة ضمن الفترة (حسب تاريخ الاعتماد) */
  revenue: { approved_count: number; approved_amount: string }
  /** التفاصيل التشغيلية تُعاد للمدير والمدير الرئيسي فقط — لا تصل للشريك المالي */
  payments?: Record<ApiPayment['status'], FinanceTotal>
  subscriptions?: Record<string, number>
  withdrawals?: Record<WithdrawalStatus | 'total', FinanceTotal>
  daily: { date: string; approved_amount: string }[]
  monthly: { month: string; approved_amount: string }[]
}

export interface ReportPeriod { from?: string; to?: string }

/** ClinicalReportService — أعداد مجمّعة بلا هوية */
export interface ApiClinicalReport {
  period: { from: string | null; to: string | null }
  red_flags: {
    open_by_priority: Record<'high' | 'medium' | 'low', number>
    open_unassigned: number
    opened_in_period: number
    resolved_in_period: number
  }
  sessions: { completed_in_period: number }
  assessments: { completed_in_period: number }
  modules: { completed_in_period: number }
  patients: { by_compliance: Record<'high' | 'medium' | 'low', number> }
  pending_therapist_switches: number
}

export interface ApiWithdrawal {
  id: string
  therapist_id: string
  amount: number
  currency?: string
  status: WithdrawalStatus
  payout_details?: { method?: string; account?: string; holder_name?: string | null } | null
  note?: string | null
  reviewed_at?: string | null
  created_at: string
}

/** AuditLogController — timestamp/entity_id/details/actor */
export interface ApiAuditEntry {
  id: string
  action: string
  entity_id?: string | null
  details?: unknown
  timestamp: string | null
  actor?: { id: string | null; name: string | null; role: ApiRole | null }
}

/** ProgramService::moduleToArray */
export interface ApiProgramModule {
  id: string
  program_id: string
  title: string
  description: string
  content_type: 'text' | 'video'
  body: string | null
  media_url?: string | null
  exercise?: string | null
  homework_prompt?: string | null
  tracking_tools?: string[] | null
  order: number
  is_hideable?: boolean
}

/** ProgramService::toArray — البرنامج العلاجي مرتبط بوسم واحد وفق عقد دورة الرعاية */
export interface ApiProgram {
  id: string
  name: string
  description?: string
  is_core: boolean
  therapeutic_category_id: string
  therapeutic_category?: ApiTherapeuticCategory | null
  modules_count?: number
  modules?: ApiProgramModule[]
  created_at?: string
  updated_at?: string
  archived_at?: string | null
}

/** PackageService::toArray(admin=true) — الباقة = برنامج + وسم + 0..N جلسات */
export interface ApiPackage {
  id: string
  code: string
  name: string
  description: string | null
  price: string | number
  program_id: string
  therapeutic_category_id: string
  program?: Pick<ApiProgram, 'id' | 'name' | 'therapeutic_category_id' | 'archived_at'> | null
  therapeutic_category?: ApiTherapeuticCategory | null
  number_of_sessions: number
  duration_days: number
  daily_sessions_quota: number | null
  is_published: boolean
  published_at: string | null
  created_at?: string | null
}

export type PackageWriteBody = {
  code?: string
  name: string
  description?: string | null
  price: number
  program_id: string
  therapeutic_category_id: string
  number_of_sessions: number
  duration_days: number
  daily_sessions_quota: number | null
}

export type StaffAction = 'deactivate' | 'reactivate' | 'resend_invite' | 'cancel_invite'

export interface ApiAdminUser {
  id: string
  name: string
  email: string | null
  /** رقم واتساب بصيغة E.164 — معرّف تسجيل الدخول */
  whatsapp_number?: string
  role: ApiRole
  is_active: boolean
  activated?: boolean
  pending_invitation?: boolean
  allowed_staff_actions?: StaffAction[]
  invitation?: { retry_after: number; resend_available_at: string; code_usable: boolean } | null
  last_login?: string | null
  created_at: string
}

/** POST /admin/users — UserAccountController::store */
export type CreateUserBody = {
  name: string
  whatsapp_number: string
} & (
  | { role: 'therapist'; therapist: { application_ref: string } }
  | { role: Exclude<ApiRole, 'therapist'>; email: string }
)

/** TherapistSwitchService::withNames — patient_name فارغ للمشرف السريري */
export interface ApiTherapistSwitch {
  id: string
  patient_id: string
  reason: string
  status: 'requested' | 'approved' | 'rejected'
  therapist_decision: 'accepted' | 'declined' | null
  requested_at: string | null
  decided_at: string | null
  cancelled_session_ids: string[]
  patient_name: string | null
  old_therapist_name: string | null
  new_therapist_name: string | null
}

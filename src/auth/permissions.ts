import type { Role, Screen } from '../types'

// مستويات الوصول حسب مصفوفة صلاحيات لوحة الإدارة في وثيقة المنتج:
//   full    — عرض وإجراءات كاملة
//   read    — قراءة فقط
//   limited — وصول مع حجب حقول/إجراءات (القناع في mask)
//   denied  — الشاشة مخفية تماماً (تظهر صفحة غير مصرح)
export type AccessLevel = 'full' | 'read' | 'limited' | 'denied'

export interface Access {
  level: AccessLevel
  /** قناع البيانات عند level=limited أو read: لا يعرض إلا هذا النطاق */
  mask?:
    | 'no-clinical'   // admin: مرضى بدون بيانات سريرية
    | 'no-identity'   // supervisor: بدون هوية المريض
    | 'status-only'   // support: حالة الحساب فقط
    | 'non-therapeutic' // content: المحتوى غير العلاجي فقط
    | 'ops'           // admin: تشغيل فقط
    | 'alert'         // support: يرى التنبيه فقط
    | 'escalate'      // support: رفع للمدير
    | 'clinical'      // supervisor: التقارير السريرية فقط
    | 'earnings'      // finance: تقارير مالية مجمعة فقط
}

type Matrix = Record<Role, Partial<Record<Screen, Access>>>

const m = (level: AccessLevel, mask?: Access['mask']): Access => ({ level, mask })

// مصفوفة التذاكر المعتمدة بعد قرار المالك: super_admin/admin/support_agent معالجة كاملة
// (رد/إسناد/إغلاق/إعادة فتح)، clinical_supervisor قراءة فقط وبلا هوية مقدّم البلاغ.
// بقية المصفوفة مطابقة لعقد الباك اند (مرجعية API — الأدوار المسموحة لكل endpoint)
// مع قناع الـPDF للحقول المخفية (مثل هوية المريض للمشرف) على مستوى الواجهة.
export const MATRIX: Matrix = {
  super_admin: {
    dashboard: m('full'), patients: m('full'), 'patient-profile': m('full'),
    therapists: m('full'), clinical: m('read'), payments: m('full'), withdrawals: m('full'),
    programs: m('full'), packages: m('full'), 'doc-requests': m('full'), 'red-flags': m('full'),
    reports: m('full'), audit: m('full'), settings: m('full'), tickets: m('full'),
    faqs: m('full'), users: m('full'), 'therapist-switches': m('full'),
  },
  admin: {
    dashboard: m('limited', 'ops'),
    patients: m('limited', 'no-clinical'), 'patient-profile': m('limited', 'no-clinical'),
    therapists: m('read'),
    payments: m('full'), withdrawals: m('full'), programs: m('read'), packages: m('full'), 'doc-requests': m('full'),
    'red-flags': m('limited', 'alert'), reports: m('limited', 'ops'),
    audit: m('read'), tickets: m('full'), faqs: m('full'), users: m('full'),
    'therapist-switches': m('full'),
  },
  clinical_supervisor: {
    dashboard: m('limited', 'clinical'),
    patients: m('limited', 'no-identity'), 'patient-profile': m('limited', 'no-identity'),
    // لا هوية في قائمة حالات الخطر ولا في الملف. الاسم والواتساب يُكشفان من الخادم
    // للمكلّف بحالة نشطة بعينها فقط، وكل اطلاع يُسجَّل في التدقيق.
    clinical: m('full'), programs: m('full'), packages: m('full'), 'red-flags': m('full'),
    reports: m('limited', 'clinical'), tickets: m('read'), users: m('full'),
    therapists: m('full'), 'therapist-switches': m('limited', 'no-identity'),
  },
  finance_partner: {
    dashboard: m('limited', 'earnings'),
    reports: m('limited', 'earnings'),
  },
  support_agent: {
    dashboard: m('limited', 'status-only'),
    'red-flags': m('limited', 'alert'), tickets: m('full'),
    // الـAPI يمنع: المرضى، طلبات الملفات، المعالجون → denied
  },
  content_manager: {
    faqs: m('full'),
    // الـAPI يمنحه الأسئلة الشائعة فقط — مكتبة البرامج ممنوعة عنه
  },
}

export const access = (role: Role, screen: Screen): Access =>
  MATRIX[role][screen] ?? { level: 'denied' }

export const canView = (role: Role, screen: Screen) => access(role, screen).level !== 'denied'

/** أول شاشة متاحة للدور — وجهة إعادة التوجيه بعد الدخول ولصفحة غير مصرح */
export const homeFor = (role: Role): Screen => {
  if (role === 'content_manager') return 'faqs'
  return 'dashboard'
}

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: 'المدير الرئيسي',
  admin: 'المدير',
  clinical_supervisor: 'المشرف الإكلينيكي',
  finance_partner: 'الشريك المالي',
  support_agent: 'موظف الدعم',
  content_manager: 'مدير المحتوى',
}

export const NAV: { screen: Screen; label: string; icon: string }[] = [
  { screen: 'dashboard', label: 'لوحة التحكم', icon: 'dashboard' },
  { screen: 'patients', label: 'إدارة المرضى', icon: 'users' },
  { screen: 'therapists', label: 'إدارة المعالجين', icon: 'stetho' },
  { screen: 'payments', label: 'مراجعة المدفوعات', icon: 'card' },
  { screen: 'withdrawals', label: 'مراجعة طلبات السحب', icon: 'money' },
  { screen: 'clinical', label: 'الإشراف الإكلينيكي', icon: 'clinical' },
  { screen: 'red-flags', label: 'حالات الخطر', icon: 'flag' },
  { screen: 'therapist-switches', label: 'طلبات تحويل المعالج', icon: 'users' },
  { screen: 'programs', label: 'مكتبة البرامج', icon: 'book' },
  { screen: 'packages', label: 'باقات الاشتراك', icon: 'card' },
  { screen: 'doc-requests', label: 'طلبات الملفات', icon: 'file' },
  { screen: 'reports', label: 'التقارير', icon: 'chart' },
  { screen: 'tickets', label: 'الدعم الفني', icon: 'ticket' },
  { screen: 'faqs', label: 'الأسئلة الشائعة', icon: 'list' },
  { screen: 'users', label: 'إدارة المستخدمين', icon: 'users' },
  { screen: 'audit', label: 'سجل التدقيق', icon: 'shield' },
  { screen: 'settings', label: 'الإعدادات', icon: 'gear' },
]

/** أدوار فريق الإدارة التي يسمح الباك اند لكل فاعل بدعوتها (StaffAccountService::CREATABLE_ROLES، بدون المعالج) */
export const INVITABLE_STAFF_ROLES: Partial<Record<Role, Role[]>> = {
  super_admin: ['admin', 'clinical_supervisor', 'finance_partner', 'support_agent', 'content_manager'],
  admin: ['clinical_supervisor', 'finance_partner', 'support_agent', 'content_manager'],
}

export const canDecideTherapist = (role: Role | null) => role === 'super_admin' || role === 'clinical_supervisor'

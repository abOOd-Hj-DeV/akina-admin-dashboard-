import type { ReactNode } from 'react'
import type { ApiCareLifecycle } from '../api/types'
import {
  countLabel,
  currentEnrollment,
  currentRecommendation,
  currentSubscription,
  enrollmentStatusLabel,
  entityLabel,
  isProgramOnlyPackage,
  packageLabel,
  percentLabel,
  recommendationStatusLabel,
  subscriptionStatusLabel,
} from '../lib/care-lifecycle'
import { formatAdminDate } from '../lib/format-date'
import { Badge, ProgressBar } from './ui'

function Item({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl bg-[#f7f7f7] px-4 py-3">
      <div className="text-[12px] text-[#657381]">{label}</div>
      <div className="mt-1 text-[14px] font-bold text-[#0a0a0a]">{value}</div>
    </div>
  )
}

const yesNo = (value?: boolean | null) => value == null ? null : value ? 'نعم' : 'لا'
const hasValue = (value: ReactNode) => typeof value === 'string'
  ? value.trim() !== '' && value.trim() !== '—'
  : value !== null && value !== undefined && value !== false
const textOrNull = (value: string) => value.trim() === '' || value.trim() === '—' ? null : value

/** عرض read-only لدورة الرعاية كما يوفرها endpoint الإدارة؛ لا يعرض رسائل أو محتوى سريري حر. */
export function CareLifecycleSummary({ lifecycle }: { lifecycle: ApiCareLifecycle }) {
  const diagnosis = lifecycle.diagnosis ?? lifecycle.latest_diagnosis
  const recommendation = currentRecommendation(lifecycle)
  const subscription = currentSubscription(lifecycle)
  const enrollment = currentEnrollment(lifecycle)
  const pkg = enrollment?.package ?? subscription?.package ?? recommendation?.selected_package ?? recommendation?.package
  const program = enrollment?.program ?? subscription?.program ?? recommendation?.program
  const category = enrollment?.therapeutic_category ?? subscription?.therapeutic_category
    ?? recommendation?.therapeutic_category ?? diagnosis?.therapeutic_category ?? diagnosis?.category
  const sessionsTotal = enrollment?.sessions_total ?? subscription?.sessions_total ?? pkg?.number_of_sessions
  const sessionsRegistryTotal = lifecycle.sessions?.total
  const sessionsUsed = enrollment?.sessions_used ?? subscription?.sessions_used ?? lifecycle.sessions?.used
  const sessionsRemaining = enrollment?.sessions_remaining ?? subscription?.sessions_remaining ?? lifecycle.sessions?.remaining
  const sessionsCompleted = lifecycle.sessions?.completed
  const sessionsCancelled = lifecycle.sessions?.cancelled
  const sessionsMissed = lifecycle.sessions?.missed
  const sessionsUpcoming = lifecycle.sessions?.upcoming
  const progressPercent = lifecycle.progress?.percent ?? enrollment?.progress_percent
  const modulesCompleted = lifecycle.progress?.completed_modules ?? enrollment?.modules_completed
  const modulesTotal = lifecycle.progress?.total_modules ?? enrollment?.modules_total
  const completedAt = enrollment?.completed_at ?? lifecycle.progress?.completed_at
  const paymentStatus = lifecycle.payment?.verification_status ?? lifecycle.payment?.status
    ?? subscription?.verification_status ?? subscription?.payment_status ?? subscription?.status
  const price = subscription?.price ?? pkg?.price
  const flags = lifecycle.red_flags
  // المستبدلة تحمل حالة superseded، فأي توصية مرفوضة بهذه العلامة ما زالت تنتظر توصية جديدة.
  const awaitingNewRecommendation = [recommendation, ...(lifecycle.recommendations ?? [])]
    .some(item => item?.status === 'rejected' && item.needs_new_recommendation === true)
  const programOnly = isProgramOnlyPackage(pkg?.number_of_sessions)

  const diagnosisText = [
    textOrNull(entityLabel(category)),
    diagnosis?.severity_text?.trim() || null,
  ].filter(Boolean).join(' — ')
  const recommendationText = [
    recommendation ? textOrNull(recommendationStatusLabel(recommendation.status)) : null,
    recommendation?.selected_package || recommendation?.package ? textOrNull(packageLabel(recommendation.selected_package ?? recommendation.package)) : null,
  ].filter(Boolean).join(' — ')
  const packageText = [
    pkg ? textOrNull(packageLabel(pkg)) : null,
    pkg?.number_of_sessions != null ? `${pkg.number_of_sessions} جلسة` : null,
  ].filter(Boolean).join(' — ')
  const paymentText = [
    paymentStatus ? textOrNull(subscriptionStatusLabel(paymentStatus)) : null,
    price != null ? String(price) : null,
  ].filter(Boolean).join(' — ')
  const enrollmentText = [
    enrollment?.status ? textOrNull(enrollmentStatusLabel(enrollment.status)) : null,
    enrollment?.id ?? null,
  ].filter(Boolean).join(' — ')
  const sessionParts = [
    sessionsUsed != null ? `المستخدمة/غير الملغاة ${countLabel(sessionsUsed)}` : null,
    sessionsTotal != null ? `المخصصة ${countLabel(sessionsTotal)}` : null,
    sessionsRegistryTotal != null ? `إجمالي السجل ${countLabel(sessionsRegistryTotal)}` : null,
    sessionsRemaining != null ? `المتبقي ${countLabel(sessionsRemaining)}` : null,
    sessionsCompleted != null ? `المكتملة ${countLabel(sessionsCompleted)}` : null,
    sessionsCancelled != null ? `الملغاة ${countLabel(sessionsCancelled)}` : null,
    sessionsMissed != null ? `لم تنعقد ${countLabel(sessionsMissed)}` : null,
    sessionsUpcoming != null ? `القادمة ${countLabel(sessionsUpcoming)}` : null,
  ].filter(Boolean).join(' — ')
  const modulesValue = progressPercent != null || modulesCompleted != null || modulesTotal != null
    ? <span className="inline-flex items-center gap-2"><ProgressBar value={progressPercent ?? 0} /> {countLabel(modulesCompleted)}/{countLabel(modulesTotal)}</span>
    : null
  const flagsText = [
    flags?.open != null ? `مفتوحة ${countLabel(flags.open)}` : null,
    flags?.resolved != null ? `محلولة ${countLabel(flags.resolved)}` : null,
    yesNo(flags?.safety_flag) != null ? `safety flag: ${yesNo(flags?.safety_flag)}` : null,
  ].filter(Boolean).join(' — ')
  const completionText = completedAt ? formatAdminDate(completedAt) : enrollment?.status ? textOrNull(enrollmentStatusLabel(enrollment.status)) : null

  const items: Array<{ label: string; value: ReactNode }> = [
    { label: 'الوسم العلاجي/التشخيص', value: diagnosisText },
    { label: 'التوصية الحالية', value: recommendationText },
    { label: 'البرنامج', value: textOrNull(entityLabel(program)) },
    { label: 'الباقة', value: packageText },
    { label: 'الاشتراك/الدفع', value: paymentText },
    { label: 'حالة enrollment', value: enrollmentText },
    { label: 'الجلسات', value: sessionParts },
    { label: 'تقدم الوحدات', value: modulesValue },
    { label: 'اكتمال البرنامج', value: completionText },
    { label: 'التحذيرات/الأمان', value: flagsText },
    { label: 'المعالج', value: lifecycle.therapist?.full_name?.trim() || lifecycle.patient?.therapist?.full_name?.trim() || null },
    { label: 'نسبة التقدم', value: progressPercent != null ? percentLabel(progressPercent) : null },
  ].filter(item => hasValue(item.value))

  return (
    <div data-care-lifecycle className="space-y-3">
      <div className="flex flex-wrap gap-2 text-[12px]">
        {programOnly && <Badge tone="purple">برنامج فقط — بلا جلسات</Badge>}
        {awaitingNewRecommendation
          && <Badge tone="amber">توصية مرفوضة بلا بديل — بانتظار توصية جديدة من المعالج</Badge>}
        {enrollment?.status === 'completed' && <Badge tone="green">البرنامج مكتمل</Badge>}
        {flags?.on_hold && <Badge tone="red">إيقاف أمان فعال</Badge>}
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {items.map(item => <Item key={item.label} label={item.label} value={item.value} />)}
      </div>
    </div>
  )
}

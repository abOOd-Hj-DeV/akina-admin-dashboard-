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

const yesNo = (value?: boolean | null) => value == null ? '—' : value ? 'نعم' : 'لا'

/** عرض read-only لدورة الرعاية كما يوفرها endpoint الإدارة؛ لا يعرض رسائل أو محتوى سريري حر. */
export function CareLifecycleSummary({ lifecycle }: { lifecycle: ApiCareLifecycle }) {
  const diagnosis = lifecycle.diagnosis
  const recommendation = currentRecommendation(lifecycle)
  const subscription = currentSubscription(lifecycle)
  const enrollment = currentEnrollment(lifecycle)
  const pkg = enrollment?.package ?? subscription?.package ?? recommendation?.selected_package ?? recommendation?.package
  const program = enrollment?.program ?? subscription?.program ?? recommendation?.program
  const category = enrollment?.therapeutic_category ?? subscription?.therapeutic_category
    ?? recommendation?.therapeutic_category ?? diagnosis?.therapeutic_category
  const sessionsTotal = enrollment?.sessions_total ?? subscription?.sessions_total ?? pkg?.number_of_sessions
  const sessionsUsed = enrollment?.sessions_used ?? subscription?.sessions_used ?? lifecycle.sessions?.used
  const sessionsRemaining = enrollment?.sessions_remaining ?? subscription?.sessions_remaining ?? lifecycle.sessions?.remaining
  const sessionsCancelled = lifecycle.sessions?.cancelled
  const progressPercent = enrollment?.progress_percent ?? lifecycle.progress?.percent
  const modulesCompleted = enrollment?.modules_completed ?? lifecycle.progress?.completed_modules
  const modulesTotal = enrollment?.modules_total ?? lifecycle.progress?.total_modules
  const completedAt = enrollment?.completed_at ?? lifecycle.progress?.completed_at
  const paymentStatus = lifecycle.payment?.verification_status ?? lifecycle.payment?.status
    ?? subscription?.verification_status ?? subscription?.payment_status ?? subscription?.status
  const price = subscription?.price ?? pkg?.price
  const flags = lifecycle.red_flags
  const programOnly = isProgramOnlyPackage(pkg?.number_of_sessions)

  return (
    <div data-care-lifecycle className="space-y-3">
      <div className="flex flex-wrap gap-2 text-[12px]">
        {programOnly && <Badge tone="purple">برنامج فقط — بلا جلسات</Badge>}
        {enrollment?.status === 'completed' && <Badge tone="green">البرنامج مكتمل</Badge>}
        {flags?.on_hold && <Badge tone="red">إيقاف أمان فعال</Badge>}
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Item label="الوسم العلاجي/التشخيص" value={`${entityLabel(category)}${diagnosis?.severity_text ? ` — ${diagnosis.severity_text}` : ''}`} />
        <Item label="التوصية الحالية" value={`${recommendationStatusLabel(recommendation?.status)}${recommendation?.selected_package || recommendation?.package ? ` — ${packageLabel(recommendation?.selected_package ?? recommendation?.package)}` : ''}`} />
        <Item label="البرنامج" value={entityLabel(program)} />
        <Item label="الباقة" value={`${packageLabel(pkg)}${pkg?.number_of_sessions != null ? ` — ${pkg.number_of_sessions} جلسة` : ''}`} />
        <Item label="الاشتراك/الدفع" value={`${subscriptionStatusLabel(paymentStatus)}${price != null ? ` — ${price}` : ''}`} />
        <Item label="حالة enrollment" value={`${enrollmentStatusLabel(enrollment?.status)}${enrollment?.id ? ` — ${enrollment.id}` : ''}`} />
        <Item
          label="الجلسات"
          value={`المستخدمة ${countLabel(sessionsUsed)} / الإجمالي ${countLabel(sessionsTotal)} — المتبقي ${countLabel(sessionsRemaining)} — الملغاة ${countLabel(sessionsCancelled)}`}
        />
        <Item
          label="تقدم الوحدات"
          value={progressPercent == null && modulesCompleted == null
            ? '—'
            : <span className="inline-flex items-center gap-2"><ProgressBar value={progressPercent ?? 0} /> {countLabel(modulesCompleted)}/{countLabel(modulesTotal)}</span>}
        />
        <Item label="اكتمال البرنامج" value={completedAt ? formatAdminDate(completedAt) : enrollmentStatusLabel(enrollment?.status)} />
        <Item label="التحذيرات/الأمان" value={`مفتوحة ${countLabel(flags?.open)} — محلولة ${countLabel(flags?.resolved)} — safety flag: ${yesNo(flags?.safety_flag)}`} />
        <Item label="المعالج" value={lifecycle.therapist?.full_name?.trim() || '—'} />
        <Item label="نسبة التقدم" value={percentLabel(progressPercent)} />
      </div>
    </div>
  )
}

import type {
  ApiCareEntityRef,
  ApiCareLifecycle,
  ApiCareLifecycleEnrollment,
  ApiCareLifecycleRecommendation,
  ApiCareLifecycleSubscription,
  ApiCarePackageRef,
  ApiProgram,
  ApiTherapeuticCategory,
} from '../api/types'

export const LEGACY_CATEGORY_KEY = 'legacy_unmapped'

export const entityLabel = (entity?: ApiCareEntityRef | ApiTherapeuticCategory | null): string =>
  entity?.name_ar?.trim() || (entity && 'name' in entity ? entity.name?.trim() : undefined) || entity?.key?.trim() || '—'

export const packageLabel = (pkg?: ApiCarePackageRef | null): string =>
  pkg?.name?.trim() || pkg?.name_ar?.trim() || pkg?.code?.trim() || '—'

export const isLegacyCategoryKey = (key?: string | null) => key === LEGACY_CATEGORY_KEY

export const isLegacyProgram = (program?: Pick<ApiProgram, 'therapeutic_category_id' | 'therapeutic_category'> | null) =>
  !program?.therapeutic_category_id || isLegacyCategoryKey(program.therapeutic_category?.key)

export const isProgramOnlyPackage = (sessions?: number | null) => sessions === 0

export const recommendationStatusLabel = (status?: string | null) => ({
  pending: 'بانتظار قرار المريض',
  accepted: 'مقبولة',
  rejected: 'مرفوضة',
  alternative_selected: 'تم اختيار بديل',
  superseded: 'مستبدلة بتوصية أحدث',
  expired: 'منتهية',
}[status ?? ''] ?? status ?? '—')

export const enrollmentStatusLabel = (status?: string | null) => ({
  active: 'نشطة',
  completed: 'مكتملة',
  cancelled: 'ملغاة',
  expired: 'منتهية',
}[status ?? ''] ?? status ?? '—')

export const subscriptionStatusLabel = (status?: string | null) => ({
  pending: 'بانتظار مراجعة الدفع',
  approved: 'معتمد',
  rejected: 'مرفوض',
  active: 'نشط',
  cancelled: 'ملغى',
  expired: 'منتهي',
  free: 'مجاني/معتمد',
}[status ?? ''] ?? status ?? '—')

const firstPresent = <T,>(items: Array<T | null | undefined>): T | null => {
  for (const item of items) if (item) return item
  return null
}

export const currentRecommendation = (lifecycle?: ApiCareLifecycle | null): ApiCareLifecycleRecommendation | null =>
  firstPresent([
    lifecycle?.current_recommendation,
    lifecycle?.recommendations?.find(item => item.status === 'pending'),
    lifecycle?.recommendations?.[0],
  ])

export const currentSubscription = (lifecycle?: ApiCareLifecycle | null): ApiCareLifecycleSubscription | null =>
  firstPresent([
    lifecycle?.current_subscription,
    lifecycle?.subscriptions?.find(item => ['active', 'approved', 'pending'].includes(item.status ?? item.verification_status ?? '')),
    lifecycle?.subscriptions?.[0],
  ])

export const currentEnrollment = (lifecycle?: ApiCareLifecycle | null): ApiCareLifecycleEnrollment | null =>
  firstPresent([
    lifecycle?.active_enrollment,
    lifecycle?.enrollments?.find(item => item.status === 'active'),
    lifecycle?.enrollments?.[0],
  ])

export const countLabel = (value?: number | null) => value == null ? '—' : String(value)

export const percentLabel = (value?: number | null) => value == null ? '—' : `${Math.max(0, Math.min(100, Math.round(value)))}%`

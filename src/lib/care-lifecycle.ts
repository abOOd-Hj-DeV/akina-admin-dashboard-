import type {
  ApiCareCategoryRef,
  ApiCareEntityRef,
  ApiCareLifecycle,
  ApiCareLifecycleEnrollment,
  ApiCareLifecycleRecommendation,
  ApiCareLifecycleSubscription,
  ApiCarePackageRef,
  ApiPayment,
  ApiPaymentReviewResponse,
  ApiProgram,
  ApiTherapeuticCategory,
} from '../api/types'

export const LEGACY_CATEGORY_KEY = 'legacy_unmapped'

export const entityLabel = (entity?: ApiCareEntityRef | ApiTherapeuticCategory | null): string =>
  entity?.name_ar?.trim() || (entity && 'name' in entity ? entity.name?.trim() : undefined) || entity?.key?.trim() || entity?.id || '—'

export const packageLabel = (pkg?: ApiCarePackageRef | null): string =>
  pkg?.name?.trim() || pkg?.name_ar?.trim() || pkg?.code?.trim() || pkg?.id || '—'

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
    lifecycle?.recommendations?.find(item => item.status === 'alternative_selected'),
    lifecycle?.recommendations?.find(item => item.status === 'accepted'),
    lifecycle?.recommendations?.[0],
  ])

export const currentSubscription = (lifecycle?: ApiCareLifecycle | null): ApiCareLifecycleSubscription | null =>
  firstPresent([
    lifecycle?.current_subscription,
    lifecycle?.subscriptions?.find(item => item.is_active === true),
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

const hasContent = (value: object) => Object.values(value).some(item => item !== undefined && item !== null && item !== '')

const mergeEntity = (
  primary?: ApiCareCategoryRef | ApiCareEntityRef | null,
  fallback?: ApiCareCategoryRef | ApiCareEntityRef | null,
): ApiCareCategoryRef | null => {
  const merged: ApiCareEntityRef = {}
  for (const source of [fallback, primary]) {
    if (!source) continue
    for (const [key, value] of Object.entries(source)) {
      if (value !== undefined && value !== null) (merged as Record<string, unknown>)[key] = value
    }
  }
  return hasContent(merged) ? merged : null
}

const mergePackage = (
  primary?: ApiCarePackageRef | null,
  fallback?: ApiCarePackageRef | null,
): ApiCarePackageRef | null => {
  const merged: ApiCarePackageRef = {}
  for (const source of [fallback, primary]) {
    if (!source) continue
    for (const [key, value] of Object.entries(source)) {
      if (value !== undefined && value !== null) (merged as Record<string, unknown>)[key] = value
    }
  }
  return hasContent(merged) ? merged : null
}

const entityRef = (id?: string | null, name?: string | null, key?: string | null, nameAr?: string | null) =>
  mergeEntity({ id: id ?? undefined, name: name ?? undefined, key: key ?? undefined, name_ar: nameAr ?? undefined })

const normalizeRecommendation = (recommendation: ApiCareLifecycleRecommendation): ApiCareLifecycleRecommendation => ({
  ...recommendation,
  package: mergePackage(recommendation.package),
  selected_package: mergePackage(recommendation.selected_package),
  program: mergeEntity(recommendation.program),
  therapeutic_category: mergeEntity(recommendation.therapeutic_category),
})

const packagesFromRecommendations = (recommendations: ApiCareLifecycleRecommendation[]) =>
  recommendations.flatMap(recommendation => [recommendation.package, recommendation.selected_package])
    .filter((pkg): pkg is ApiCarePackageRef => !!pkg)

const findRecommendedPackage = (recommendations: ApiCareLifecycleRecommendation[], id?: string | null) =>
  id ? packagesFromRecommendations(recommendations).find(pkg => pkg.id === id) ?? null : null

const findRecommendedCategory = (recommendations: ApiCareLifecycleRecommendation[], id?: string | null) =>
  id ? recommendations.find(recommendation => recommendation.therapeutic_category?.id === id)?.therapeutic_category ?? null : null

const numberOrNull = (value?: number | null) => typeof value === 'number' && Number.isFinite(value) ? value : null

/** يحوّل read-model الفعلي (latest_diagnosis وpatient.therapist والقوائم scalar/nested) إلى شكل موحد للعرض، دون اختلاق محتوى. */
export const normalizeCareLifecycle = (raw?: ApiCareLifecycle | null): ApiCareLifecycle | null => {
  if (!raw) return null

  const rawRecommendations = raw.recommendations ?? (raw.current_recommendation ? [raw.current_recommendation] : [])
  const recommendations = rawRecommendations.map(normalizeRecommendation)

  const rawEnrollments = raw.enrollments ?? (raw.active_enrollment ? [raw.active_enrollment] : [])
  const enrollmentsWithoutSubscriptionLinks = rawEnrollments.map(enrollment => {
    const scalarPackage = enrollment.package_id || enrollment.package_name
      ? { id: enrollment.package_id ?? undefined, name: enrollment.package_name ?? undefined }
      : null
    const recommendedPackage = findRecommendedPackage(recommendations, enrollment.package_id)
    return {
      ...enrollment,
      package: mergePackage(enrollment.package, mergePackage(recommendedPackage, scalarPackage)),
      program: mergeEntity(enrollment.program, entityRef(enrollment.program_id, enrollment.program_name)),
      therapeutic_category: mergeEntity(enrollment.therapeutic_category, entityRef(enrollment.therapeutic_category_id)),
    }
  })

  const rawSubscriptions = raw.subscriptions ?? (raw.current_subscription ? [raw.current_subscription] : [])
  const subscriptions = rawSubscriptions.map(subscription => {
    const linkedEnrollment = enrollmentsWithoutSubscriptionLinks.find(enrollment =>
      enrollment.id === subscription.enrollment_id || (!!subscription.id && enrollment.subscription_id === subscription.id))
    const recommendedPackage = findRecommendedPackage(recommendations, subscription.package_id)
    const scalarPackage = subscription.package_id
      ? {
          id: subscription.package_id,
          price: subscription.price ?? undefined,
          number_of_sessions: subscription.sessions_total ?? undefined,
          duration_days: subscription.duration_days ?? undefined,
          daily_sessions_quota: subscription.daily_sessions_quota ?? undefined,
        }
      : null
    const sessionsTotal = numberOrNull(subscription.sessions_total)
    const sessionsUsed = numberOrNull(subscription.sessions_used)
    return {
      ...subscription,
      sessions_remaining: subscription.sessions_remaining ?? (sessionsTotal != null && sessionsUsed != null ? Math.max(0, sessionsTotal - sessionsUsed) : null),
      package: mergePackage(subscription.package, mergePackage(recommendedPackage, mergePackage(linkedEnrollment?.package, scalarPackage))),
      program: mergeEntity(subscription.program, mergeEntity(linkedEnrollment?.program, entityRef(subscription.program_id, subscription.program_name))),
      therapeutic_category: mergeEntity(
        subscription.therapeutic_category,
        mergeEntity(
          linkedEnrollment?.therapeutic_category,
          mergeEntity(findRecommendedCategory(recommendations, subscription.therapeutic_category_id), entityRef(subscription.therapeutic_category_id, undefined, subscription.category_key)),
        ),
      ),
    }
  })

  const enrollments = enrollmentsWithoutSubscriptionLinks.map(enrollment => {
    const linkedSubscription = subscriptions.find(subscription =>
      subscription.enrollment_id === enrollment.id || (!!enrollment.subscription_id && subscription.id === enrollment.subscription_id))
    return {
      ...enrollment,
      package: mergePackage(enrollment.package, linkedSubscription?.package),
      program: mergeEntity(enrollment.program, linkedSubscription?.program),
      therapeutic_category: mergeEntity(enrollment.therapeutic_category, linkedSubscription?.therapeutic_category),
      sessions_total: enrollment.sessions_total ?? linkedSubscription?.sessions_total ?? null,
      sessions_used: enrollment.sessions_used ?? linkedSubscription?.sessions_used ?? null,
      sessions_remaining: enrollment.sessions_remaining ?? linkedSubscription?.sessions_remaining ?? null,
    }
  })

  const diagnosisInput = raw.diagnosis ?? raw.latest_diagnosis ?? null
  const diagnosis = diagnosisInput
    ? {
        ...diagnosisInput,
        therapeutic_category: mergeEntity(
          diagnosisInput.therapeutic_category,
          mergeEntity(diagnosisInput.category, entityRef(diagnosisInput.therapeutic_category_id)),
        ),
      }
    : null

  const partial: ApiCareLifecycle = {
    ...raw,
    therapist: raw.therapist ?? raw.patient?.therapist ?? null,
    diagnosis,
    recommendations,
    subscriptions,
    enrollments,
  }
  const recommendation = raw.current_recommendation
    ? normalizeRecommendation(raw.current_recommendation)
    : currentRecommendation(partial)
  const subscription = currentSubscription({ ...partial, current_subscription: raw.current_subscription ?? undefined })
  const enrollment = currentEnrollment({ ...partial, active_enrollment: raw.active_enrollment ?? undefined })

  const sessionsInput = raw.sessions
  const totalSessions = numberOrNull(sessionsInput?.total)
  const cancelledSessions = numberOrNull(sessionsInput?.cancelled)
  const completedSessions = numberOrNull(sessionsInput?.completed)
  const missedSessions = numberOrNull(sessionsInput?.missed) ?? 0
  const sessions = sessionsInput || enrollment || subscription
    ? {
        ...sessionsInput,
        used: sessionsInput?.used ?? enrollment?.sessions_used ?? subscription?.sessions_used
          ?? (totalSessions != null && cancelledSessions != null ? Math.max(0, totalSessions - cancelledSessions - missedSessions) : null),
        remaining: sessionsInput?.remaining ?? enrollment?.sessions_remaining ?? subscription?.sessions_remaining ?? null,
        upcoming: sessionsInput?.upcoming
          ?? (totalSessions != null && completedSessions != null && cancelledSessions != null
            ? Math.max(0, totalSessions - completedSessions - cancelledSessions - missedSessions)
            : null),
      }
    : null

  // progress (إجمالي وحدات البرنامج) يتقدم على العرض القديم started/completed عند توفره.
  const sourceProgress = raw.progress ?? enrollment?.progress ?? null
  const startedModules = enrollment?.modules ?? raw.modules
  const completedModules = sourceProgress?.completed_modules ?? enrollment?.modules_completed ?? startedModules?.completed ?? null
  const totalModules = sourceProgress?.total_modules ?? enrollment?.modules_total ?? startedModules?.started ?? null
  const progressPercent = sourceProgress?.percent ?? enrollment?.progress_percent
    ?? (totalModules ? Math.round((completedModules ?? 0) / totalModules * 100) : null)
  const progress = sourceProgress || startedModules || completedModules != null || totalModules != null
    ? {
        ...sourceProgress,
        percent: progressPercent,
        completed_modules: completedModules,
        total_modules: totalModules,
        completed_at: sourceProgress?.completed_at ?? enrollment?.completed_at ?? null,
      }
    : null

  const flagsInput = raw.red_flags
  const openFlags = numberOrNull(flagsInput?.open)
  const totalFlags = numberOrNull(flagsInput?.total)
  const safetyFlag = flagsInput?.safety_flag ?? raw.patient?.safety_flag ?? null
  const redFlags = flagsInput || safetyFlag != null
    ? {
        ...flagsInput,
        resolved: flagsInput?.resolved ?? (totalFlags != null && openFlags != null ? Math.max(0, totalFlags - openFlags) : null),
        safety_flag: safetyFlag,
        on_hold: flagsInput?.on_hold ?? safetyFlag,
      }
    : null

  return {
    ...partial,
    current_recommendation: recommendation,
    current_subscription: subscription,
    active_enrollment: enrollment,
    sessions,
    progress,
    red_flags: redFlags,
    payment: raw.payment ?? (subscription
      ? {
          verification_status: subscription.verification_status ?? subscription.payment_status ?? subscription.status ?? null,
          enrollment_id: subscription.enrollment_id ?? enrollment?.id ?? null,
        }
      : null),
  }
}

const isApiPayment = (payment: unknown): payment is ApiPayment =>
  !!payment && typeof payment === 'object' && 'id' in payment

/** يقرأ enrollment_id من الشكلين: top-level أو داخل payment كما يرجعه backend الفعلي. */
export const paymentReviewEnrollmentId = (response?: ApiPaymentReviewResponse | null): string | null => {
  const envelope = response?.payment
  const payment = isApiPayment(envelope) ? envelope : envelope?.payment ?? envelope?.data ?? null
  return response?.enrollment_id ?? payment?.enrollment_id ?? payment?.enrollment?.id ?? null
}

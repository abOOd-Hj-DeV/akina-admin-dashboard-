import { formatAdminDate, localizeAdminTimestamps } from './format-date'

export function redFlagPriority(priority: string) {
  switch (priority) {
    case 'high': return { label: 'عالية', tone: 'red' } as const
    case 'medium': return { label: 'متوسطة', tone: 'amber' } as const
    case 'low': return { label: 'منخفضة', tone: 'blue' } as const
    default: return { label: 'غير معروفة', tone: 'gray' } as const
  }
}
const typeLabels: Record<string, string> = {
  low_mood: 'تنبيه مزاجي يحتاج إلى مراجعة',
  non_compliance: 'عدم التزام بالخطة العلاجية',
}

export function redFlagLabel(type: string, source?: string | null): string {
  if (type === 'low_mood' && source === 'assessment') return 'درجة مرتفعة في التقييم'
  if (type !== 'safety') return typeLabels[type] ?? 'تنبيه سريري'
  switch (source) {
    case 'assessment': return 'إشارة سلامة من تقييم'
    case 'manual_support': return 'طلب دعم عاجل من التطبيق'
    default: return 'بلاغ سلامة يحتاج إلى مراجعة'
  }
}

export const omitFlagIds = (text: string) =>
  text.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '')

export function localizedFlagReason(reason: string | null | undefined): string {
  if (!reason) return ''
  return omitFlagIds(reason).split('\n').map(line => {
    const mood = /Mood score ≤ (\d+) for (\d+) consecutive days \(latest (\d+)\/10 on (\d{4}-\d{2}-\d{2})\)\./
    const compliance = /Weekly compliance dropped to LOW \(score (\d+)\/100: (\d+\/\d+) mood check-ins, (\d+\/\d+) modules completed\)\./
    return line
      .replace(mood, (_, threshold, days, score, date) =>
        `درجة المزاج ${threshold} أو أقل لمدة ${days} أيام متتالية (آخر درجة: ${score}/10 في ${formatAdminDate(date)}).`)
      .replace(compliance, (_, score, moodDays, modules) =>
        `انخفض الالتزام الأسبوعي: ${score}/100 (تسجيلات المزاج: ${moodDays}، الوحدات المكتملة: ${modules}).`)
      .trim()
  }).filter(Boolean).map(localizeAdminTimestamps).join('\n')
}

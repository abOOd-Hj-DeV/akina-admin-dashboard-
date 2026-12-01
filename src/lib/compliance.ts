import type { Patient } from '../types'

const LEVELS = { high: 'مرتفع', medium: 'متوسط', low: 'منخفض' } as const

/** يعرض مستوى/درجة الالتزام كما يصلان من الخادم فقط؛ لا نسبة افتراضية عند null. */
export function complianceDisplay(p: Pick<Patient, 'complianceLevel' | 'complianceScore'>): { text: string; className: string } {
  const level = p.complianceLevel ? LEVELS[p.complianceLevel] : null
  const score = p.complianceScore ?? null
  if (score !== null) {
    return { text: level ? `${score}% · ${level}` : `${score}%`, className: score < 50 ? 'text-[#fd4438]' : 'text-emerald-600' }
  }
  if (level) {
    return { text: level, className: p.complianceLevel === 'low' ? 'text-[#fd4438]' : p.complianceLevel === 'high' ? 'text-emerald-600' : 'text-amber-600' }
  }
  return { text: 'لم يُحسب', className: 'text-[#657381]' }
}

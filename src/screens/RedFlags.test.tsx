import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { applyRedFlagDecision, redFlags } from '../data/mock'
import { RedFlagCard, RedFlagDecisionForm } from './RedFlags'
import { mapFlag } from '../services/data'
import type { ApiRedFlag } from '../api/types'
import type { RedFlag } from '../types'

const heldFlag: RedFlag = {
  id: 'flag-private-id',
  patientId: 'patient-private-id',
  patientName: 'مريم الاختبار',
  patientWhatsapp: '+963944123456',
  type: 'safety',
  source: 'assessment',
  priority: 'high',
  status: 'open',
  assignedTo: 'assignee-id',
  assigneeName: 'د. سارة',
  therapistName: 'د. ليلى',
  reason: 'أشار المريض إلى أفكار لإيذاء النفس.',
  assessmentScore: 27,
  onHold: true,
  allowedDecisions: ['reactivate', 'keep_hold'],
  holdSince: '2026-04-18T07:10:00.000Z',
  reactivationRequestedAt: '2026-04-18T07:32:00.000Z',
  actionTaken: 'تمت مراجعة الحالة.\nتواصل الفريق مع المريض.',
  detectedAt: '2026-04-18T07:00:00.000Z',
}

describe('واجهة حالات الخطر', () => {
  it.each([
    ['manual_support', 'طلب دعم عاجل من التطبيق'],
    ['assessment', 'إشارة سلامة من تقييم'],
    [undefined, 'بلاغ سلامة يحتاج إلى مراجعة'],
    ['future_source', 'بلاغ سلامة يحتاج إلى مراجعة'],
  ])('labels safety flags from the source contract (%s), not the type', (source, label) => {
    const flag = mapFlag({
      id: 'test', patient_id: 'test-patient', type: 'safety', source,
      priority: 'high', status: 'open', description: 'تفاصيل للمراجعة',
    } as ApiRedFlag)
    const markup = renderToStaticMarkup(<RedFlagCard flag={flag} full onDecision={vi.fn()} />)
    expect(markup).toContain(label)
    expect(markup).not.toContain('أفكار لإيذاء النفس')
  })

  it('يعرض بطاقة التعليق وطلب إعادة التفعيل دون معرّفات المريض', () => {
    const markup = renderToStaticMarkup(
      <RedFlagCard flag={heldFlag} full onDecision={vi.fn(async () => undefined)} />,
    )

    expect(markup).not.toContain('مريم الاختبار')
    expect(markup).not.toContain('963944123456')
    expect(markup).toContain('بيانات التواصل تظهر للمكلّف بالحالة فقط.')
    expect(markup).toContain('أفكار لإيذاء النفس')
    expect(markup).toContain('الحساب معلّق')
    expect(markup).toContain('طلب إعادة تفعيل')
    expect(markup).toContain('الدرجة: 27')
    expect(markup).toContain('د. ليلى')
    expect(markup).toContain('المكلّف: د. سارة')
    expect(markup).toContain('18 نيسان 2026')
    expect(markup).not.toContain('تواصل عبر واتساب')
    expect(markup).not.toContain('wa.me')
    expect(markup).not.toContain(heldFlag.id)
    expect(markup).not.toContain(heldFlag.patientId)
    expect(markup).toContain('whitespace-pre-wrap')
  })

  it.each([
    ['Mood score ≤ 3 for 5 consecutive days (latest 2/10 on 2026-04-18).', 'درجة المزاج 3 أو أقل لمدة 5 أيام متتالية'],
    ['Weekly compliance dropped to LOW (score 10/100: 1/7 mood check-ins, 0/3 modules completed).', 'انخفض الالتزام الأسبوعي: 10/100'],
  ])('localizes generated reasons and omits identifiers in the visible details', (reason, arabic) => {
    const uuid = '1a111111-1111-4111-8111-111111111111'
    const flag = { ...heldFlag, reason: reason + '\n' + uuid, actionTaken: `ملاحظة متابعة ${uuid}` }
    const markup = renderToStaticMarkup(<RedFlagCard flag={flag} full onDecision={vi.fn()} />)
    expect(markup).toContain(arabic)
    expect(markup).not.toContain(reason)
    expect(markup).not.toContain(uuid)
  })

  it('retains unfamiliar reasons returned by the server after removing identifiers', () => {
    const uuid = '1a111111-1111-4111-8111-111111111111'
    const flag = { ...heldFlag, reason: `طلب متابعة\nMissed the follow-up call. ${uuid}` }
    const markup = renderToStaticMarkup(<RedFlagCard flag={flag} full onDecision={vi.fn()} />)
    expect(markup).toContain('طلب متابعة\nMissed the follow-up call.')
    expect(markup).not.toContain(uuid)
  })

  it('يعرض قراري إعادة التفعيل والإبقاء وملاحظة مطلوبة قبل الإرسال', () => {
    const markup = renderToStaticMarkup(
      <RedFlagDecisionForm allowedDecisions={['reactivate', 'keep_hold']} onSubmit={vi.fn(async () => undefined)} onCancel={vi.fn()} />,
    )

    expect(markup).toContain('إعادة تفعيل الحساب')
    expect(markup).toContain('إبقاء الحساب معلّقًا')
    expect(markup).toContain('سجّل ما تم في التواصل مع المريض. تُحفظ الملاحظة في السجل.')
    expect(markup).toContain('disabled=""')
  })

  it('يعرض سجل الحالة المحلولة ويخفي إجراءات القرار', () => {
    const resolvedFlag = {
      ...heldFlag,
      status: 'resolved' as const,
      onHold: false,
      allowedDecisions: [],
      actionTaken: 'ملاحظة اختبار سابقة.\nتمت إعادة تفعيل الحساب بعد المراجعة.',
    }
    const markup = renderToStaticMarkup(
      <RedFlagCard flag={resolvedFlag} full onDecision={vi.fn(async () => undefined)} />,
    )

    expect(markup).toContain('إشارة سلامة من تقييم')
    expect(markup).toContain('ملاحظة اختبار سابقة.')
    expect(markup).toContain('تمت إعادة تفعيل الحساب بعد المراجعة.')
    expect(markup).not.toContain('تسجيل قرار المراجعة')
    expect(markup).not.toContain('تواصل عبر واتساب')
    expect(markup).not.toContain('<form')
  })

  it('does not offer hold decisions for a held patient when this row has no capabilities', () => {
    const unrelated = { ...heldFlag, type: 'low_mood', allowedDecisions: [] }
    const markup = renderToStaticMarkup(<RedFlagCard flag={unrelated} full onDecision={vi.fn()} />)
    expect(markup).toContain('الحساب معلّق')
    expect(markup).not.toContain('تسجيل قرار المراجعة')
  })

  it('rejects mock decisions for resolved flags with a conflict', () => {
    const resolvedFlag = {
      ...redFlags[0],
      id: 'resolved-mock-test',
      status: 'resolved' as const,
    }
    redFlags.push(resolvedFlag)
    try {
      let error: unknown
      try {
        applyRedFlagDecision(resolvedFlag.id, 'close', 'ملاحظة')
      } catch (cause) {
        error = cause
      }
      expect(error).toBeInstanceOf(ApiError)
      expect(error).toMatchObject({ status: 409, code: 'decision_not_applicable' })
    } finally {
      redFlags.pop()
    }
  })
})

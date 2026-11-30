import { describe, expect, it } from 'vitest'
import { access, canView, homeFor, INVITABLE_STAFF_ROLES, NAV } from './permissions'
import type { Role, Screen } from '../types'

const roles: Role[] = ['super_admin', 'admin', 'clinical_supervisor', 'finance_partner', 'support_agent', 'content_manager']
const screens: Screen[] = ['dashboard', 'patients', 'patient-profile', 'therapists', 'clinical', 'payments', 'programs', 'doc-requests', 'red-flags', 'therapist-switches', 'reports', 'audit', 'settings', 'tickets', 'faqs', 'users']

describe('مصفوفة الصلاحيات', () => {
  it('قرار تحويل المعالج للأدوار التي يسمح بها الخادم فقط', () => {
    for (const r of roles) expect(canView(r, 'therapist-switches')).toBe(['super_admin', 'admin', 'clinical_supervisor'].includes(r))
  })
  it('كل دور يملك تعريفاً وكل شاشة لها مستوى صالح', () => {
    for (const r of roles) for (const s of screens) {
      expect(['full', 'read', 'limited', 'denied']).toContain(access(r, s).level)
    }
  })
  it('Super Admin يشوف كل شيء', () => {
    for (const s of screens) expect(access('super_admin', s).level).not.toBe('denied')
  })
  it('Audit والإعدادات للمدير الرئيسي فقط (المدير: قراءة للسجل)', () => {
    expect(access('admin', 'audit').level).toBe('read')
    expect(access('admin', 'settings').level).toBe('denied')
    for (const r of roles.filter((x) => x !== 'super_admin' && x !== 'admin'))
      expect(access(r, 'audit').level).toBe('denied')
  })
  it('المشرف بدون هوية وبدون مال', () => {
    expect(access('clinical_supervisor', 'patients').mask).toBe('no-identity')
    expect(access('clinical_supervisor', 'payments').level).toBe('denied')
    expect(access('clinical_supervisor', 'clinical').level).toBe('full')
  })
  it('الشريك المالي يرى التقارير دون مراجعة الحوالات', () => {
    expect(access('finance_partner', 'payments').level).toBe('denied')
    expect(access('finance_partner', 'reports').mask).toBe('earnings')
    expect(access('admin', 'payments').level).toBe('full')
    expect(access('finance_partner', 'patients').level).toBe('denied')
    expect(access('finance_partner', 'clinical').level).toBe('denied')
  })
  it('مراجعة السحب للمدير والمدير الرئيسي فقط', () => {
    const screen = 'withdrawals'
    expect(NAV.some(item => item.screen === screen)).toBe(true)
    for (const role of roles) {
      expect(access(role, screen).level).toBe(role === 'admin' || role === 'super_admin' ? 'full' : 'denied')
    }
  })
  it('الدعم بلا علاج ومال ومدير المحتوى بلا مرضى', () => {
    expect(access('support_agent', 'clinical').level).toBe('denied')
    expect(access('support_agent', 'payments').level).toBe('denied')
    expect(access('support_agent', 'tickets').level).toBe('full')
    expect(access('content_manager', 'patients').level).toBe('denied')
    expect(access('content_manager', 'dashboard').level).toBe('denied')
    expect(canView('content_manager', 'faqs')).toBe(true)
    // حسب عقد الـAPI: البرامج ممنوعة على مدير المحتوى، والدعم ممنوع من المرضى/الملفات/المعالجين
    expect(access('content_manager', 'programs').level).toBe('denied')
    expect(access('support_agent', 'patients').level).toBe('denied')
    expect(access('support_agent', 'doc-requests').level).toBe('denied')
    expect(access('clinical_supervisor', 'therapists').level).toBe('full')
    expect(access('admin', 'therapists').level).toBe('read')
    expect(access('clinical_supervisor', 'doc-requests').level).toBe('denied')
  })
  it('وجهة الدخول لكل دور شاشة مسموحة', () => {
    for (const r of roles) expect(canView(r, homeFor(r))).toBe(true)
  })
  it('المدير لا يرى سريرياً والدعم يرى التنبيه فقط', () => {
    expect(access('admin', 'patients').mask).toBe('no-clinical')
    expect(access('admin', 'clinical').level).toBe('denied')
    expect(access('support_agent', 'red-flags').mask).toBe('alert')
  })

  it('أدوار الدعوة: الدعم ومدير المحتوى للرئيسي والمدير فقط (عقد §4)', () => {
    expect(INVITABLE_STAFF_ROLES.super_admin).toEqual(['admin', 'clinical_supervisor', 'finance_partner', 'support_agent', 'content_manager'])
    expect(INVITABLE_STAFF_ROLES.admin).toEqual(['clinical_supervisor', 'finance_partner', 'support_agent', 'content_manager'])
    expect(INVITABLE_STAFF_ROLES.clinical_supervisor).toBeUndefined()
    expect(INVITABLE_STAFF_ROLES.admin).not.toContain('admin')
  })
})

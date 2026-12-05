import { useSearchParams } from 'react-router-dom'
import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { getPatient, getPatientCareLifecycle, listRedFlags } from '../services/data'
import { useAsync } from '../hooks/useAsync'
import { API_MOCK } from '../api/client'
import { Badge, Btn, Card, DataState, PageHeader, ProgressBar } from '../components/ui'
import Icon from '../components/Icon'
import { formatAdminDate } from '../lib/format-date'
import { complianceDisplay } from '../lib/compliance'
import { CareLifecycleSummary } from '../components/CareLifecycleSummary'
import { redFlagPriority } from '../lib/red-flag-label'

const TABS = ['بيانات الحساب', 'دورة الرعاية', 'المعالج والبرنامج', 'التقدم العلاجي', 'سجل المزاج', 'الجلسات', 'التحذيرات', 'المستندات']
/** تبويبات سريرية — مخفية عن Admin */
const CLINICAL_TABS = new Set(['التقدم العلاجي', 'سجل المزاج', 'الجلسات', 'التحذيرات'])

const moodLog = [
  { day: 'اليوم', score: 4, note: 'توتر متوسط' },
  { day: 'أمس', score: 3, note: 'قلق قبل الجلسة' },
  { day: 'قبل يومين', score: 5, note: 'مستقر' },
  { day: 'قبل 3 أيام', score: 2, note: 'انخفاض حاد — تنبيه تلقائي' },
]
const sessions = [
  { n: 'الجلسة 5', date: '2025-11-16', status: 'مكتملة', notes: 'تمت مراجعة الواجب وخطة الأسبوع' },
  { n: 'الجلسة 4', date: '2025-11-09', status: 'مكتملة', notes: 'تقنية التنفس + إعادة هيكلة' },
  { n: 'الجلسة 6', date: '2025-11-23', status: 'مجدولة', notes: '—' },
]

export default function PatientProfile() {
  const { role } = useAuth()
  const [params] = useSearchParams()
  const patientId = params.get('id')
  const { data: loaded, loading: loadingPatient, error: patientError, reload: reloadPatient } = useAsync(
    () => getPatient(patientId).then(patient => ({ patient, patientId })),
    [patientId],
  )
  // أثناء تبديل المعرّف لا يُعرض الملف السابق: النتيجة تُقبل فقط إن كانت للمعرّف الحالي.
  const current = loaded?.patientId === patientId ? loaded : undefined
  const p = current?.patient
  const patientLoading = loadingPatient || (loaded !== undefined && current === undefined && !patientError)
  const { data: lifecycle, loading: lifecycleLoading, error: lifecycleError, reload: reloadLifecycle } = useAsync(
    () => patientId && !API_MOCK ? getPatientCareLifecycle(patientId) : Promise.resolve(null),
    [patientId],
    { interval: 0 },
  )
  const redFlagAccess = role ? access(role, 'red-flags') : { level: 'denied' as const }
  const canListRedFlags = redFlagAccess.level === 'full'
  const { data: flagData, loading: flagsLoading, error: flagsError, reload: reloadFlags } = useAsync(
    canListRedFlags ? listRedFlags : () => Promise.resolve([]),
    [role, patientId, canListRedFlags],
    { interval: 15_000 },
  )
  const redFlags = flagData ?? []
  const a = role ? access(role, 'patient-profile') : { level: 'denied' as const }
  const anon = a.mask === 'no-identity'
  const limited = a.mask === 'no-clinical'
  const full = a.level === 'full'
  const [tab, setTab] = useState(0)
  if (!p) return (
    <DataState
      loading={patientLoading}
      error={patientError}
      hasData={p !== undefined}
      empty={p === null}
      emptyMessage="لم يتم العثور على المريض"
      onRetry={reloadPatient}
    />
  )

  const tabs = TABS.filter((t) => !(limited && CLINICAL_TABS.has(t)))
  const flags = redFlags.filter((r) => r.patientId === p.id)

  return (
    <>
      <PageHeader
        back
        title={anon ? `ملف المريض ${p.id}` : `ملف المريض — ${p.name}`}
        sub={
          <span className="flex items-center gap-2">
            <Badge tone={p.status === 'في خطر' ? 'red' : 'green'}>{p.status}</Badge>
            <span>{p.subscription}</span>
            {anon && <Badge tone="purple">بدون هوية</Badge>}
            {limited && <Badge tone="blue">عرض محدود</Badge>}
          </span>
        }
      />
      {patientError && <DataState loading={false} error={patientError} hasData onRetry={reloadPatient} />}

      {full && (
        <div className="mb-4 flex flex-wrap gap-2">
          <Btn tone="danger-soft">تجميد الحساب</Btn>
          <Btn tone="outline">تعديل حالة البرنامج</Btn>
          <Btn tone="outline">تصدير PDF</Btn>
          <Btn tone="ghost">+ ملاحظة إدارية</Btn>
        </div>
      )}

      <Card className="p-0">
        <div className="flex gap-1 border-b border-[#eff0f0] px-4 pt-3">
          {tabs.map((t, i) => (
            <button
              key={t}
              onClick={() => setTab(i)}
              className={`rounded-t-lg px-4 py-2.5 text-[14px] font-bold transition ${
                tab === i ? 'bg-[#c7e4e7]/50 text-[#135e66]' : 'text-[#657381] hover:text-[#0a0a0a]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="p-6">
          {tabs[tab] === 'بيانات الحساب' && (
            <div className="grid grid-cols-2 gap-4 text-[14px] md:grid-cols-4">
              <Field k="رقم الملف" v={p.id} />
              <Field k="الاسم" v={anon ? '— (مخفي)' : p.name} />
              <Field k="الحالة" v={p.status} />
              <Field k="الاشتراك" v={p.subscription} />
              <Field k="آخر نشاط" v={formatAdminDate(p.lastActivity)} />
              {!limited && <Field k="الالتزام" v={complianceDisplay(p).text} />}
            </div>
          )}
          {tabs[tab] === 'دورة الرعاية' && (
            <div className="space-y-3">
              {API_MOCK
                ? <p className="text-[14px] text-[#657381]">دورة الرعاية الحقيقية غير متاحة في وضع العرض التجريبي؛ لا يُستخدم mock كبديل في live mode.</p>
                : (
                  <>
                    <DataState loading={lifecycleLoading} error={lifecycleError} hasData={lifecycle !== undefined} empty={lifecycle === null} emptyMessage="لا توجد دورة رعاية لهذا المريض بعد." onRetry={reloadLifecycle} />
                    {lifecycle && <CareLifecycleSummary lifecycle={lifecycle} />}
                  </>
                )}
            </div>
          )}
          {tabs[tab] === 'المعالج والبرنامج' && (
            <div className="grid grid-cols-2 gap-4 text-[14px] md:grid-cols-4">
              <Field k="المعالج الحالي" v={p.therapistName === null ? 'لا يوجد معالج معيّن' : p.therapistName ?? 'اسم المعالج غير متاح'} />
              {API_MOCK && <Field k="البرنامج" v="برنامج إدارة القلق العام" />}
              {API_MOCK && <Field k="الوحدة الحالية" v="الوحدة 3 — إدارة الأفكار" />}
              {API_MOCK && <Field k="الجلسة القادمة" v={formatAdminDate("2025-11-23")} />}
            </div>
          )}
          {tabs[tab] === 'التقدم العلاجي' && (
            <div className="space-y-3">
              <div className="text-[14px]">إجمالي التقدم: <ProgressBar value={p.progress} /></div>
              {API_MOCK
                ? <div className="text-[14px] text-[#657381]">الوحدات المكتملة: 3 من 8 — آخر تقييم: PHQ-9 = 12 (تحسّن طفيف)</div>
                : <div className="text-[14px] text-[#657381]">لا تتوفر بيانات تقدم علاجي عبر الواجهة الإدارية.</div>}
            </div>
          )}
          {tabs[tab] === 'سجل المزاج' && (
            <div className="space-y-2">
              {!API_MOCK && <p className="text-[14px] text-[#657381]">سجل المزاج متاح في السجل السريري للمريض، وليس عبر الواجهة الإدارية.</p>}
              {API_MOCK && moodLog.map((m) => (
                <div key={m.day} className="flex items-center gap-4 rounded-xl bg-[#f7f7f7] px-4 py-3">
                  <span className="w-20 text-[12px] text-[#657381]">{m.day}</span>
                  <span className={`text-[18px] font-bold ${m.score <= 2 ? 'text-[#fd4438]' : 'text-[#135e66]'}`}>{m.score}/10</span>
                  <span className="text-[14px] text-[#657381]">{m.note}</span>
                </div>
              ))}
            </div>
          )}
          {tabs[tab] === 'الجلسات' && (
            <div className="space-y-2">
              {!API_MOCK && <p className="text-[14px] text-[#657381]">لا تتوفر جلسات المريض عبر الواجهة الإدارية.</p>}
              {API_MOCK && sessions.map((s) => (
                <div key={s.n} className="flex items-center gap-4 rounded-xl bg-[#f7f7f7] px-4 py-3">
                  <span className="font-bold text-[#0a0a0a]">{s.n}</span>
                  <span className="text-[12px] text-[#657381]">{formatAdminDate(s.date)}</span>
                  <Badge tone={s.status === 'مكتملة' ? 'green' : 'blue'}>{s.status}</Badge>
                  <span className="flex-1 text-[14px] text-[#657381]">{s.notes}</span>
                </div>
              ))}
            </div>
          )}
          {tabs[tab] === 'التحذيرات' && (
            <div className="space-y-2">
              {canListRedFlags && <DataState loading={flagsLoading} error={flagsError} hasData={flagData !== undefined} empty={flagData !== undefined && flags.length === 0} emptyMessage="لا تحذيرات مسجلة." onRetry={reloadFlags} />}
              {flags.map((f) => {
                const priority = redFlagPriority(f.priority)
                return (
                <div key={f.id} className="rounded-xl border border-red-100 bg-red-50/50 px-4 py-3">
                  <div className="flex items-center gap-2 font-bold text-[#0a0a0a]">
                    <Icon name="flag" size={14} className="inline" /> {f.id} <Badge tone={priority.tone}>{priority.label}</Badge>
                  </div>
                  <p className="mt-1 text-[14px] text-[#657381]">{f.reason}</p>
                  <p className="mt-1 text-[12px] text-[#657381]">تم الرصد: {formatAdminDate(f.detectedAt)}</p>
                </div>
                )
              })}
            </div>
          )}
          {tabs[tab] === 'المستندات' && (
            <div className="space-y-2">
              {!API_MOCK && <p className="text-[14px] text-[#657381]">لا توجد مستندات مرفوعة لهذا المريض.</p>}
              {API_MOCK && ['إيصال التحويل البنكي.pdf', 'نموذج الموافقة الموقّع.pdf'].map((d) => (
                <div key={d} className="flex items-center gap-3 rounded-xl bg-[#f7f7f7] px-4 py-3 text-[14px]">
                  <Icon name="doc" size={18} className="text-[#135e66]" /> {d}
                  <Btn tone="ghost" className="ms-auto px-3 py-1.5 text-[12px]">عرض</Btn>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
    </>
  )
}

function Field({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-xl bg-[#f7f7f7] px-4 py-3">
      <div className="text-[12px] text-[#657381]">{k}</div>
      <div className="mt-1 font-bold text-[#0a0a0a]">{v}</div>
    </div>
  )
}

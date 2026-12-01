import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { Btn, Card, DataState, PageHeader, StatCard } from '../components/ui'
import Icon from '../components/Icon'
import { API_MOCK } from '../api/client'
import { useState } from 'react'
import { exportClinicalCsv, exportFinanceCsv, getClinicalReport, getFinanceSummary, getOverview } from '../services/data'
import { useAsync } from '../hooks/useAsync'
import type { ApiClinicalReport, ApiFinanceSummary, ApiOverview, ReportPeriod } from '../api/types'
import { formatAdminDate } from '../lib/format-date'

/** مؤشرات العرض التجريبي فقط */
const DEMO_REPORTS = {
  ops: [
    { icon: <Icon name="chart" size={22} />, label: 'الالتزام بالبرنامج', value: '74%', sub: 'متوسط كل المرضى' },
    { icon: <Icon name="stetho" size={22} />, label: 'أداء المعالجين', value: '4.7/5', sub: 'متوسط التقييم' },
    { icon: <Icon name="list" size={22} />, label: 'مؤشر الامتثال', value: '96%', sub: 'السياسات والإجراءات' },
  ],
  clinical: [
    { icon: <Icon name="brain" size={22} />, label: 'تحسّن PHQ-9', value: '-38%', sub: 'متوسط التحسن خلال 8 أسابيع' },
    { icon: <Icon name="flag" size={22} />, label: 'تنبيهات معالجة', value: '41/43', sub: 'خلال 24 ساعة' },
    { icon: <Icon name="mail" size={22} />, label: 'رضا عن الجلسات', value: '4.8/5', sub: 'تقييم المرضى' },
  ],
}

type Kind = 'ops' | 'clinical' | 'earnings'

function overviewReports(kind: Exclude<Kind, 'earnings'>, ov: ApiOverview | null) {
  if (kind === 'ops') {
    const compliancePct = ov && ov.patients.total > 0
      ? Math.round((100 * (ov.patients.by_compliance.high ?? 0)) / ov.patients.total) : null
    return [
      { icon: <Icon name="list" size={22} />, label: 'مؤشر الامتثال', value: compliancePct !== null ? `${compliancePct}%` : '—', sub: 'مرضى بالتزام مرتفع' },
      { icon: <Icon name="chart" size={22} />, label: 'اشتراكات نشطة', value: ov ? String(ov.billing.active_subscriptions) : '—', sub: '' },
    ]
  }
  const open = ov ? Object.values(ov.clinical.open_red_flags).reduce((a, b) => a + b, 0) : null
  return [
    { icon: <Icon name="flag" size={22} />, label: 'تنبيهات مفتوحة', value: open !== null ? String(open) : '—', sub: ov ? `${ov.clinical.open_red_flags.high ?? 0} حرجة` : '' },
    { icon: <Icon name="users" size={22} />, label: 'تنبيهات بلا مسؤول', value: ov ? String(ov.clinical.unassigned_red_flags) : '—', sub: '' },
    { icon: <Icon name="send" size={22} />, label: 'طلبات تغيير معالج', value: ov ? String(ov.clinical.pending_therapist_switches) : '—', sub: '' },
    { icon: <Icon name="calendar" size={22} />, label: 'جلسات مكتملة (30 يوم)', value: ov ? String(ov.sessions.completed_last_30_days) : '—', sub: '' },
  ]
}

const statusLabels = {
  pending: 'قيد المراجعة',
  approved: 'معتمدة',
  rejected: 'مرفوضة',
  paid: 'مدفوعة',
} as const
const withdrawalStatuses = ['pending', 'approved', 'rejected', 'paid'] as const
const monthFormat = new Intl.DateTimeFormat('ar-SY-u-nu-latn', { year: 'numeric', month: 'long', timeZone: 'UTC' })

function RevenueTable({ title, rows, currency }: {
  title: string; rows: { key: string; label: string; amount: string }[]; currency: string
}) {
  return (
    <Card>
      <h3 className="mb-3 font-semibold">{title}</h3>
      {rows.length ? (
        <table aria-label={title} className="w-full text-sm">
          <thead><tr className="text-start text-muted"><th scope="col" className="py-2 text-start">الفترة</th><th scope="col" className="py-2 text-start">الإيرادات المعتمدة</th></tr></thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.key} className="border-t border-line-strong">
                <td className="py-2">{row.label}</td>
                <td className="py-2"><bdi>{row.amount} {currency}</bdi></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="text-sm text-muted">لا توجد إيرادات مسجلة.</p>}
    </Card>
  )
}

function clinicalReports(report: ApiClinicalReport | null) {
  const flags = report?.red_flags
  const open = flags ? Object.values(flags.open_by_priority).reduce((sum, count) => sum + count, 0) : null
  const n = (value: number | undefined) => value === undefined ? '—' : String(value)
  return [
    { icon: <Icon name="flag" size={22} />, label: 'تنبيهات مفتوحة', value: open !== null ? String(open) : '—', sub: flags ? `${flags.open_by_priority.high} حرجة · ${flags.open_unassigned} بلا مسؤول` : '' },
    { icon: <Icon name="flag" size={22} />, label: 'تنبيهات فُتحت في الفترة', value: n(flags?.opened_in_period), sub: flags ? `${flags.resolved_in_period} أُغلقت في الفترة` : '' },
    { icon: <Icon name="calendar" size={22} />, label: 'جلسات مكتملة في الفترة', value: n(report?.sessions.completed_in_period), sub: '' },
    { icon: <Icon name="brain" size={22} />, label: 'تقييمات مكتملة في الفترة', value: n(report?.assessments.completed_in_period), sub: '' },
    { icon: <Icon name="book" size={22} />, label: 'وحدات مكتملة في الفترة', value: n(report?.modules.completed_in_period), sub: '' },
    { icon: <Icon name="list" size={22} />, label: 'مرضى بالتزام مرتفع', value: n(report?.patients.by_compliance.high), sub: report ? `متوسط ${report.patients.by_compliance.medium} · منخفض ${report.patients.by_compliance.low}` : '' },
    { icon: <Icon name="send" size={22} />, label: 'طلبات تغيير معالج معلّقة', value: n(report?.pending_therapist_switches), sub: '' },
  ]
}

function FinanceReport({ summary, loading, error, reload }: {
  summary?: ApiFinanceSummary; loading: boolean; error: Error | null; reload: () => Promise<void>
}) {
  const money = (amount: string) => <bdi>{amount} {summary?.currency}</bdi>
  const { payments, withdrawals, subscriptions } = summary ?? {}
  return (
    <section aria-label="الملخص المالي" className="mt-4 space-y-4">
      <h2 className="font-semibold">الملخص المالي</h2>
      <DataState loading={loading} error={error} hasData={!!summary} empty={!summary} onRetry={reload} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <StatCard icon={<Icon name="receipt" size={22} />} label="الإيرادات المعتمدة في الفترة" loading={loading} error={error}
          value={summary ? money(summary.revenue.approved_amount) : '—'}
          sub={summary && !error && (summary.revenue.approved_count
            ? `${summary.revenue.approved_count} حوالة معتمدة` : 'لا توجد إيرادات معتمدة في هذه الفترة')} />
        {payments && (['pending', 'rejected'] as const).map(status => (
          <StatCard key={status} icon={<Icon name="receipt" size={22} />} label={`حوالات ${statusLabels[status]}`}
            loading={loading} error={error} value={money(payments[status].amount)}
            sub={!error && `${payments[status].count} عملية`} />
        ))}
        {withdrawals && <>
          <StatCard icon={<Icon name="money" size={22} />} label="إجمالي السحوبات" loading={loading} error={error}
            value={money(withdrawals.total.amount)} sub={!error && `${withdrawals.total.count} طلب (بدون المرفوضة)`} />
          <StatCard icon={<Icon name="money" size={22} />} label="سحوبات معلّقة" loading={loading} error={error}
            value={money(withdrawals.pending.amount)} sub={!error && `${withdrawals.pending.count} طلب`} />
        </>}
      </div>
      {summary && !error && (
        <div className="grid gap-4 md:grid-cols-2">
          {withdrawals && (
            <Card>
              <h3 className="mb-3 font-semibold">طلبات السحب حسب الحالة</h3>
              <dl className="space-y-2 text-sm">
                {withdrawalStatuses.map(status => (
                  <div key={status} className="flex justify-between gap-3">
                    <dt>{statusLabels[status]}</dt>
                    <dd>{withdrawals[status].count} عملية · {money(withdrawals[status].amount)}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}
          {subscriptions && (
            <Card>
              <h3 className="mb-3 font-semibold">الاشتراكات حسب حالة التحقق</h3>
              {Object.keys(subscriptions).length ? (
                <dl className="space-y-2 text-sm">
                  {Object.entries(subscriptions).map(([status, count]) => (
                    <div key={status} className="flex justify-between gap-3">
                      <dt>{Object.hasOwn(statusLabels, status) ? statusLabels[status as keyof typeof statusLabels] : 'حالة أخرى'}</dt>
                      <dd>{count}</dd>
                    </div>
                  ))}
                </dl>
              ) : <p className="text-sm text-muted">لا توجد اشتراكات.</p>}
            </Card>
          )}
          <RevenueTable title="الإيرادات اليومية" currency={summary.currency} rows={summary.daily.map(row => ({
            key: row.date, label: formatAdminDate(row.date), amount: row.approved_amount,
          }))} />
          <RevenueTable title="الإيرادات الشهرية" currency={summary.currency} rows={summary.monthly.map(row => ({
            key: row.month, label: monthFormat.format(new Date(`${row.month}-01T00:00:00Z`)), amount: row.approved_amount,
          }))} />
        </div>
      )}
    </section>
  )
}

export default function Reports() {
  const { role } = useAuth()
  const a = role ? access(role, 'reports') : { level: 'denied' as const }
  const kind: Kind = a.mask === 'clinical' || a.mask === 'earnings' ? a.mask : 'ops'
  const canReadFinance = role === 'finance_partner' || role === 'admin' || role === 'super_admin'
  const [draft, setDraft] = useState<ReportPeriod>({})
  const [period, setPeriod] = useState<ReportPeriod>({})
  const invalidPeriod = !!draft.from && !!draft.to && draft.from > draft.to
  // المشرف السريري لا يملك الملخص الإداري العام: يقرأ المؤشرات السريرية المجمّعة فقط
  const overviewState = useAsync<ApiOverview | ApiClinicalReport | null>(
    API_MOCK || a.level === 'denied' || kind === 'earnings' ? () => Promise.resolve(null)
      : kind === 'clinical' ? () => getClinicalReport(period) : getOverview,
    [role, kind, period.from, period.to],
  )
  const financeState = useAsync(
    canReadFinance ? () => getFinanceSummary(period, role !== 'finance_partner') : () => Promise.resolve(undefined),
    [role, kind, period.from, period.to],
  )
  const list = kind === 'earnings' ? [] : API_MOCK ? DEMO_REPORTS[kind]
    : kind === 'clinical' ? clinicalReports(overviewState.data as ApiClinicalReport | null ?? null)
    : overviewReports(kind, overviewState.data as ApiOverview | null ?? null)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const exportCsv = async () => {
    if (exporting) return
    setExporting(true); setExportError(null)
    try {
      if (kind === 'clinical') await exportClinicalCsv(period)
      else await exportFinanceCsv(period)
    } catch {
      setExportError('تعذّر تنزيل ملف CSV من الخادم. لم يُنشأ ملف بديل.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
      <PageHeader
        title="التقارير"
        sub={
          kind === 'clinical' ? 'تقارير سريرية فقط حسب صلاحياتك'
          : kind === 'earnings' ? 'تقارير مالية مجمعة فقط'
          : 'مؤشرات الأداء والتشغيل'
        }
      />
      {(canReadFinance || kind === 'clinical') && (
        <form aria-label="فترة التقرير" className="mb-4 flex flex-wrap items-end gap-3"
          onSubmit={event => { event.preventDefault(); if (!invalidPeriod) setPeriod(draft) }}>
          <label className="text-[13px] text-[#657381]">من
            <input type="date" aria-label="من تاريخ" value={draft.from ?? ''} className="ms-2 rounded-lg border border-line-strong px-2 py-1.5"
              onChange={event => setDraft(current => ({ ...current, from: event.target.value || undefined }))} />
          </label>
          <label className="text-[13px] text-[#657381]">إلى
            <input type="date" aria-label="إلى تاريخ" value={draft.to ?? ''} className="ms-2 rounded-lg border border-line-strong px-2 py-1.5"
              onChange={event => setDraft(current => ({ ...current, to: event.target.value || undefined }))} />
          </label>
          <Btn type="submit" disabled={invalidPeriod}>تطبيق الفترة</Btn>
          {(period.from || period.to) && <Btn type="button" tone="outline" onClick={() => { setDraft({}); setPeriod({}) }}>كل الفترات</Btn>}
          {invalidPeriod && <p role="alert" className="text-[13px] text-red-600">تاريخ البداية بعد تاريخ النهاية.</p>}
        </form>
      )}
      {kind === 'clinical' && !API_MOCK && overviewState.error && (
        <DataState loading={false} error={overviewState.error} hasData={false} onRetry={overviewState.reload} />
      )}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {list.map((r) => (
          <StatCard
            key={r.label}
            {...r}
            loading={!API_MOCK && overviewState.loading}
            error={!API_MOCK ? overviewState.error : null}
          />
        ))}
      </div>
      {canReadFinance && <FinanceReport summary={financeState.data} loading={financeState.loading}
        error={financeState.error} reload={financeState.reload} />}
      <Card className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[16px] font-semibold text-[#0a0a0a]">تصدير التقرير</h3>
            <p className="text-[12px] text-[#657381]">CSV حقيقي من الخادم بالفترة المطبقة نفسها؛ يُسجل في سجل التدقيق. لا يتوفر تصدير PDF أو تقرير مخصص حالياً.</p>
            {exportError && <p role="alert" className="mt-1 text-[12px] text-red-700">{exportError}</p>}
          </div>
          <div className="flex gap-2">
            <Btn tone="outline" disabled={exporting || (!canReadFinance && kind !== 'clinical')} onClick={() => void exportCsv()}>تصدير CSV</Btn>
          </div>
        </div>
      </Card>
      {API_MOCK && kind === 'ops' && (
        <Card className="mt-4">
          <h3 className="text-[16px] font-semibold text-[#0a0a0a]">مقارنة شهرية</h3>
          <div className="mt-4 flex items-end gap-3" dir="ltr">
            {[62, 74, 58, 80, 91, 74].map((h, i) => (
              <div key={i} className="flex-1 text-center">
                <div className="rounded-t-lg bg-[#abd6db] hover:bg-[#1d919e]" style={{ height: `${h * 2}px` }} />
                <div className="mt-1 text-[12px] text-[#657381]">{['يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر'][i]}</div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </>
  )
}

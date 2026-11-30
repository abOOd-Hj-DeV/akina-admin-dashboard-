import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { Btn, Card, DataState, PageHeader, StatCard } from '../components/ui'
import Icon from '../components/Icon'
import { API_MOCK } from '../api/client'
import { getFinanceSummary, getOverview } from '../services/data'
import { useAsync } from '../hooks/useAsync'
import type { ApiFinanceSummary, ApiOverview } from '../api/types'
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
const paymentStatuses = ['approved', 'pending', 'rejected'] as const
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

function FinanceReport({ summary, loading, error, reload }: {
  summary?: ApiFinanceSummary; loading: boolean; error: Error | null; reload: () => Promise<void>
}) {
  return (
    <section aria-label="الملخص المالي" className="mt-4 space-y-4">
      <h2 className="font-semibold">الملخص المالي</h2>
      <DataState loading={loading} error={error} hasData={!!summary} empty={!summary} onRetry={reload} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {paymentStatuses.map(status => (
          <StatCard key={status} icon={<Icon name="receipt" size={22} />} label={`حوالات ${statusLabels[status]}`}
            loading={loading} error={error}
            value={summary ? <bdi>{summary.payments[status].amount} {summary.currency}</bdi> : '—'}
            sub={summary && !error && `${summary.payments[status].count} عملية`} />
        ))}
      </div>
      {summary && !error && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <h3 className="mb-3 font-semibold">طلبات السحب</h3>
            <dl className="space-y-2 text-sm">
              {withdrawalStatuses.map(status => (
                <div key={status} className="flex justify-between gap-3">
                  <dt>{statusLabels[status]}</dt>
                  <dd>{summary.withdrawals[status].count} عملية · <bdi>{summary.withdrawals[status].amount} {summary.currency}</bdi></dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card>
            <h3 className="mb-3 font-semibold">الاشتراكات حسب حالة التحقق</h3>
            {Object.keys(summary.subscriptions).length ? (
              <dl className="space-y-2 text-sm">
                {Object.entries(summary.subscriptions).map(([status, count]) => (
                  <div key={status} className="flex justify-between gap-3">
                    <dt>{Object.hasOwn(statusLabels, status) ? statusLabels[status as keyof typeof statusLabels] : 'حالة أخرى'}</dt>
                    <dd>{count}</dd>
                  </div>
                ))}
              </dl>
            ) : <p className="text-sm text-muted">لا توجد اشتراكات.</p>}
          </Card>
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
  const overviewState = useAsync(
    !API_MOCK && a.level !== 'denied' && kind !== 'earnings' ? getOverview : () => Promise.resolve(null),
    [role, kind],
  )
  const financeState = useAsync(
    !API_MOCK && canReadFinance ? getFinanceSummary : () => Promise.resolve(undefined),
    [role, kind],
  )
  const list = kind === 'earnings' ? [] : API_MOCK ? DEMO_REPORTS[kind] : overviewReports(kind, overviewState.data ?? null)
  const full = a.level === 'full'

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
      {canReadFinance && <FinanceReport summary={financeState.data} loading={!API_MOCK && financeState.loading}
        error={financeState.error} reload={financeState.reload} />}
      <Card className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[16px] font-semibold text-[#0a0a0a]">تصدير التقرير</h3>
            <p className="text-[12px] text-[#657381]">التصدير يُسجل في سجل التدقيق</p>
          </div>
          <div className="flex gap-2">
            <Btn tone="outline">تصدير PDF</Btn>
            <Btn tone="outline">تصدير CSV</Btn>
            {full && <Btn>تقرير مخصص</Btn>}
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

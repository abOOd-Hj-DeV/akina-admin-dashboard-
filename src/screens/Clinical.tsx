import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { listRedFlags } from '../services/data'
import { useAsync } from '../hooks/useAsync'
import { Badge, Banner, Card, DataState, PageHeader } from '../components/ui'
import Icon from '../components/Icon'
import { formatAdminDate } from '../lib/format-date'
import { redFlagLabel, redFlagPriority } from '../lib/red-flag-label'

/** الإشراف الإكلينيكي: المشرف كامل، المدير الرئيسي قراءة فقط */
export default function Clinical() {
  const { role } = useAuth()
  const a = role ? access(role, 'clinical') : { level: 'denied' as const }
  const redFlagAccess = role ? access(role, 'red-flags') : { level: 'denied' as const }
  const canListRedFlags = redFlagAccess.level === 'full'
  const { data, loading, error, reload } = useAsync(
    canListRedFlags ? listRedFlags : () => Promise.resolve([]),
    [role, canListRedFlags],
    { interval: 15_000 },
  )
  const redFlags = data ?? []
  const full = a.level === 'full'
  const highCount = redFlags.filter(flag => flag.status !== 'resolved' && flag.priority === 'high').length

  return (
    <>
      <PageHeader
        title="الإشراف الإكلينيكي"
        sub={!full ? 'عرض للقراءة فقط' : 'مراجعة الحالات المحالة والخطط العلاجية — بيانات بدون هوية حسب السياسة'}
      />
      {!error && highCount > 0 && <Banner tone="red"><Icon name="warn" size={14} className="ms-1 inline" /> هناك {highCount} حالة مفتوحة ذات أولوية عالية</Banner>}

      <div className="space-y-4">
        <DataState loading={loading} error={error} hasData={data !== undefined} empty={data !== undefined && redFlags.length === 0} onRetry={reload} />
        {redFlags.map((f) => {
          const priority = redFlagPriority(f.priority)
          return (
            <Card key={f.id} className="flex items-start gap-4">
              <span className="mt-1 text-red-500"><Icon name="flag" size={20} /></span>
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-[16px] font-bold text-[#0a0a0a]">
                    بلاغ سريري — مريض
                  </h3>
                  <Badge tone={priority.tone}>الأولوية: {priority.label}</Badge>
                  {f.status === 'resolved' && <Badge tone="green">تم الحل</Badge>}
                </div>
                <p className="mt-1 text-[14px] text-[#657381]">
                  <strong>{redFlagLabel(f.type, f.source)}</strong>
                  {f.reason && <> · {f.reason}</>}
                </p>
                <p className="mt-1 text-[12px] text-[#657381]">المعالج: {f.therapistName} · تم الرصد: {formatAdminDate(f.detectedAt)}</p>
              </div>
            </Card>
          )
        })}
      </div>

    </>
  )
}

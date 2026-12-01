import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { listPatientsPage, listTherapistNames, patientCounts } from '../services/data'
import type { ComplianceFilter, PatientStatusFilter } from '../services/data'
import { useAsync } from '../hooks/useAsync'
import { Badge, Card, Chip, DataState, DataValue, PageHeader, Pager, ProgressBar, SearchBar, Table } from '../components/ui'
import Icon from '../components/Icon'
import { formatAdminDate } from '../lib/format-date'
import { complianceDisplay } from '../lib/compliance'

const tName = (ts: { id: string; name: string }[], id: string) => ts.find((t) => t.id === id || t.name === id)?.name ?? (id.startsWith('د.') ? id : '—')
const statusTone = (s: string) => (s === 'نشط' ? 'green' : s === 'في خطر' ? 'red' : s === 'مجمّد' ? 'gray' : 'amber') as 'green' | 'red' | 'gray' | 'amber'

const selectClass = 'rounded-xl border border-[#ebebeb] bg-white px-3 py-2.5 text-[14px] text-[#0a0a0a] outline-none focus:border-[#1d919e]'

export default function Patients() {
  const { role } = useAuth()
  const a = role ? access(role, 'patients') : { level: 'denied' as const }
  const canListTherapists = role === 'admin' || role === 'super_admin'
  const [term, setTerm] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<PatientStatusFilter>('')
  const [compliance, setCompliance] = useState<ComplianceFilter>('')
  const [unassigned, setUnassigned] = useState(false)
  const [page, setPage] = useState(1)
  // أي تغيير في شرط البحث أو التصفية يعيد الترقيم إلى الصفحة الأولى.
  const condition = <T,>(set: (value: T) => void) => (value: T) => { set(value); setPage(1) }
  useEffect(() => {
    // لا مؤقّت عندما لا يتغير النص؛ وإلا أعاد ضبط الصفحة بعد 300ms حتى أثناء التنقل.
    if (term.trim() === search) return undefined
    const timer = window.setTimeout(() => condition(setSearch)(term.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [term, search])
  const queryKey = JSON.stringify([search, status, compliance, unassigned, page])
  const { data: loaded, loading: pageLoading, error, reload } = useAsync(
    () => listPatientsPage({ search, status, compliance, unassigned, page }).then(result => ({ ...result, queryKey })),
    [queryKey],
  )
  // لا تُعرض صفوف طلب سابق تحت شرط أحدث.
  const patientData = loaded?.queryKey === queryKey ? loaded : undefined
  const loading = pageLoading || (loaded !== undefined && patientData === undefined && !error)
  const lastPage = patientData?.lastPage
  if (!error && lastPage !== undefined && page > lastPage) setPage(lastPage)
  const { data: therapistData, loading: therapistsLoading, error: therapistsError, reload: reloadTherapists } = useAsync(
    canListTherapists ? listTherapistNames : () => Promise.resolve([]),
    [role, canListTherapists],
  )
  const patients = patientData?.rows ?? []
  const therapists = therapistData ?? []
  const hideClinical = a.mask === 'no-clinical' || a.mask === 'status-only'
  const anon = a.mask === 'no-identity'
  const statusOnly = a.mask === 'status-only'
  const { data: counts, loading: countsLoading, error: countsError } = useAsync(() => patientCounts(!hideClinical), [hideClinical])

  const cols = statusOnly
    ? ['رقم الملف', 'حالة الحساب', 'آخر نشاط', 'إجراءات']
    : hideClinical
      ? ['رقم الملف', 'الاسم', 'المعالج', 'الحالة', 'الاشتراك', 'آخر نشاط', 'إجراءات']
      : ['رقم الملف', 'الاسم', 'المعالج', 'الحالة', 'الاشتراك', 'التقدم', 'الالتزام', 'إجراءات']

  return (
    <>
      <PageHeader
        title="إدارة المرضى"
        sub={anon ? 'وضع بدون هوية — الأسماء مخفية حسب صلاحيات المشرف الإكلينيكي' : statusOnly ? 'عرض حالة الحساب فقط' : undefined}
      />
      {!statusOnly && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {!hideClinical && <Chip icon={<Icon name="doc" size={14} />} label="بحاجة لتقرير" count={<DataValue loading={countsLoading} error={countsError} value={counts?.lowCompliance} />} tone="blue" />}
          {!hideClinical && <Chip icon={<Icon name="warn" size={14} />} label="غير ملتزم" count={<DataValue loading={countsLoading} error={countsError} value={counts?.lowCompliance} />} tone="amber" />}
          <Chip icon={<Icon name="alert" size={14} />} label="في خطر" count={<DataValue loading={countsLoading} error={countsError} value={counts?.atRisk} />} tone="red" />
        </div>
      )}
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          {!anon && !statusOnly && (
            <div className="min-w-64 flex-1">
              <SearchBar placeholder="ابحث بالاسم أو البريد أو رقم واتساب..." value={term} onChange={setTerm} />
            </div>
          )}
          <select aria-label="تصفية حسب الحالة" className={selectClass} value={status} onChange={e => condition(setStatus)(e.target.value as PatientStatusFilter)}>
            <option value="">كل الحالات</option>
            {!statusOnly && <option value="risk">في خطر</option>}
            <option value="active">نشط</option>
            <option value="inactive">مجمّد</option>
          </select>
          {!statusOnly && (
            <>
              {!hideClinical && <select aria-label="تصفية حسب الالتزام" className={selectClass} value={compliance} onChange={e => condition(setCompliance)(e.target.value as ComplianceFilter)}>
                <option value="">كل مستويات الالتزام</option>
                <option value="high">التزام مرتفع</option>
                <option value="medium">التزام متوسط</option>
                <option value="low">التزام منخفض</option>
              </select>}
              <label className="flex items-center gap-2 text-[13px] text-[#657381]">
                <input type="checkbox" checked={unassigned} onChange={e => condition(setUnassigned)(e.target.checked)} />
                بلا معالج
              </label>
            </>
          )}
        </div>
        <div className="mt-4">
          <DataState loading={loading} error={error} hasData={patientData !== undefined} empty={patientData !== undefined && patients.length === 0}
            emptyMessage={search || status || compliance || unassigned ? 'لا توجد نتائج مطابقة.' : undefined} onRetry={reload} />
          {canListTherapists && <DataState loading={therapistsLoading} error={therapistsError} hasData={therapistData !== undefined} onRetry={reloadTherapists} />}
          <Table cols={cols}>
            {patients.map((p) => (
              <tr key={p.id} className="border-b border-gray-50 last:border-0 hover:bg-[#f7f7f7]/60">
                <td className="px-3 py-3 font-bold text-[#0a0a0a]">
                  {p.status === 'في خطر' && <span className="me-1">⚠️</span>}
                  {p.id}
                </td>
                {!statusOnly && (
                  <td className="px-3 py-3 text-[#0a0a0a]">{anon ? `مريض ${p.id}` : p.name}</td>
                )}
                {!statusOnly && !hideClinical && (
                  <>
                    <td className="px-3 py-3 text-[#657381]">{tName(therapists, p.therapistId)}</td>
                    <td className="px-3 py-3"><Badge tone={statusTone(p.status)}>{p.status}</Badge></td>
                    <td className="px-3 py-3 text-[#657381]">{p.subscription}</td>
                    <td className="px-3 py-3"><ProgressBar value={p.progress} /></td>
                    <td className={`px-3 py-3 font-medium ${complianceDisplay(p).className}`}>{complianceDisplay(p).text}</td>
                  </>
                )}
                {hideClinical && !statusOnly && (
                  <>
                    <td className="px-3 py-3 text-[#657381]">{tName(therapists, p.therapistId)}</td>
                    <td className="px-3 py-3"><Badge tone={statusTone(p.status)}>{p.status}</Badge></td>
                    <td className="px-3 py-3 text-[#657381]">{p.subscription}</td>
                    <td className="px-3 py-3 text-[#657381]">{formatAdminDate(p.lastActivity)}</td>
                  </>
                )}
                {statusOnly && (
                  <>
                    <td className="px-3 py-3"><Badge tone={statusTone(p.status)}>{p.status}</Badge></td>
                    <td className="px-3 py-3 text-[#657381]">{formatAdminDate(p.lastActivity)}</td>
                  </>
                )}
                <td className="px-3 py-3">
                  <Link to={`/patient-profile?id=${encodeURIComponent(p.id)}`} className="text-[14px] font-bold text-[#1d919e] no-underline">
                    عرض التفاصيل
                  </Link>
                </td>
              </tr>
            ))}
          </Table>
          {patientData && (
            <Pager label="صفحات المرضى" totalLabel="إجمالي النتائج" page={patientData.page} lastPage={patientData.lastPage} total={patientData.total} onPage={setPage} />
          )}
        </div>
      </Card>
    </>
  )
}

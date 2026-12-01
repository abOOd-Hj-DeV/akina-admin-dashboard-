import { useRef, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { exportAuditCsv, listAuditPage } from '../services/data'
import { useAsync } from '../hooks/useAsync'
import { Badge, Banner, Btn, Card, DataState, PageHeader, Pager, Table } from '../components/ui'
import Icon from '../components/Icon'
import { formatAdminDate, localizeAdminTimestamps } from '../lib/format-date'

const fieldClass = 'rounded-xl border border-[#ebebeb] bg-white px-3 py-2 text-[14px] text-[#0a0a0a] outline-none focus:border-[#1d919e]'

/** سجل التدقيق: Super Admin كامل، Admin قراءة فقط */
export default function Audit() {
  const { role } = useAuth()
  const a = role ? access(role, 'audit') : { level: 'denied' as const }
  const [action, setAction] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  // حدّ اللقطة يأتي من أول قراءة ويُرسل مع كل صفحة لنفس الشرط، حتى عند العودة للصفحة الأولى؛ «تحديث» يبدأ لقطة جديدة.
  const snapshot = useRef<{ key: string; token?: string }>({ key: '' })
  const condition = (set: (value: string) => void) => (value: string) => { set(value); setPage(1) }
  const invalidRange = from !== '' && to !== '' && to < from
  const [refresh, setRefresh] = useState(0)
  const filterKey = JSON.stringify([action, from, to, refresh])
  const queryKey = `${filterKey}:${page}`
  const { data: loaded, loading: pageLoading, error, reload } = useAsync(
    async () => {
      if (invalidRange) return { rows: [], page: 1, lastPage: 1, total: 0, actions: undefined, queryKey }
      const result = await listAuditPage({
        action, from, to, page,
        snapshot: snapshot.current.key === filterKey ? snapshot.current.token : undefined,
      })
      if (snapshot.current.key !== filterKey) snapshot.current = { key: filterKey, token: result.snapshot }
      return { ...result, queryKey }
    },
    [queryKey],
    // كل قراءة تُدوَّن في السجل؛ لا تحديث دوري حتى لا تملأه الشاشة بقراءاتها.
    { interval: 0 },
  )
  const current = loaded?.queryKey === queryKey ? loaded : undefined
  const loading = pageLoading || (loaded !== undefined && current === undefined && !error)
  const [knownActions, setKnownActions] = useState<string[]>([])
  if (current?.actions && current.actions.length > 0 && current.actions.join() !== knownActions.join()) setKnownActions(current.actions)
  if (!error && current && page > current.lastPage) setPage(current.lastPage)
  const auditLog = current?.rows ?? []
  const full = a.level === 'full'
  const filtered = action !== '' || from !== '' || to !== ''
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const canExport = role === 'admin' || role === 'super_admin'
  const exportCsv = async () => {
    if (exporting || invalidRange) return
    setExporting(true); setExportError(null)
    try {
      await exportAuditCsv({ action: action || undefined, from: from || undefined, to: to || undefined })
    } catch {
      setExportError('تعذّر تنزيل ملف CSV من الخادم. لم يُنشأ ملف بديل.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
      <PageHeader title="سجل التدقيق — Audit Log" sub={!full ? 'قراءة فقط' : 'Super Admin — سجل شامل'} />
      <Banner tone="purple"><Icon name="lock" size={14} className="ms-1 inline" /> سجل شامل لجميع العمليات الحساسة — لا يمكن حذف أو تعديل السجلات</Banner>
      <Card className="p-4">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3 text-[12px] text-[#657381]">
            <label className="flex flex-col gap-1">
              الإجراء
              <select aria-label="تصفية حسب الإجراء" className={fieldClass} dir="ltr" value={action} onChange={e => condition(setAction)(e.target.value)}>
                <option value="">كل الأحداث</option>
                {[...new Set([...knownActions, ...(action ? [action] : [])])].map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              من تاريخ
              <input type="date" aria-label="من تاريخ" className={fieldClass} value={from} max={to || undefined} onChange={e => condition(setFrom)(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">
              إلى تاريخ
              <input type="date" aria-label="إلى تاريخ" className={fieldClass} value={to} min={from || undefined} onChange={e => condition(setTo)(e.target.value)} />
            </label>
            {filtered && (
              <Btn tone="ghost" className="px-3 py-2 text-[12px]" onClick={() => { setAction(''); setFrom(''); setTo(''); setPage(1) }}>إزالة التصفية</Btn>
            )}
            <Btn tone="outline" className="px-3 py-2 text-[12px]" onClick={() => { setRefresh(value => value + 1); setPage(1) }}>تحديث</Btn>
          </div>
          {canExport && <Btn tone="outline" disabled={exporting || invalidRange} className="px-3 py-1.5 text-[12px]" onClick={() => void exportCsv()}>تصدير CSV</Btn>}
        </div>
        {invalidRange && <p role="alert" className="mb-3 text-[13px] text-red-700">تاريخ النهاية يجب ألا يسبق تاريخ البداية.</p>}
        {exportError && <p role="alert" className="mb-3 text-[13px] text-red-700">{exportError}</p>}
        <DataState loading={loading} error={error} hasData={current !== undefined} empty={current !== undefined && auditLog.length === 0}
          emptyMessage={filtered ? 'لا توجد سجلات مطابقة للتصفية.' : undefined} onRetry={reload} />
        <Table cols={['الوقت', 'المستخدم', 'الإجراء', 'الهدف', 'التفاصيل', 'IP']}>
          {auditLog.map((e) => (
            <tr key={e.id} className="border-b border-gray-50 last:border-0 hover:bg-[#f7f7f7]/60">
              <td className="whitespace-nowrap px-3 py-3 text-[12px] text-[#657381]" dir="rtl">{formatAdminDate(e.time)}</td>
              <td className="px-3 py-3">
                <div className="text-[14px] font-medium text-[#0a0a0a]" dir="ltr">{e.user}</div>
                <div className="text-[12px] text-[#657381]">{e.userRole}</div>
              </td>
              <td className="px-3 py-3">
                <Badge tone={e.action === 'تنبيه تلقائي' ? 'red' : e.action.includes('دفعة') ? 'green' : e.action.includes('صلاحيات') ? 'purple' : 'blue'}>
                  {e.action}
                </Badge>
              </td>
              <td className="px-3 py-3 text-[12px] text-[#657381]" dir="ltr">{e.target}</td>
              <td className="max-w-56 px-3 py-3 text-[14px] text-[#657381]">{localizeAdminTimestamps(e.details)}</td>
              <td className="px-3 py-3 text-[12px] text-[#657381]" dir="ltr">{e.ip}</td>
            </tr>
          ))}
        </Table>
        {current && !invalidRange && (
          <Pager label="صفحات سجل التدقيق" totalLabel="إجمالي السجلات" page={current.page} lastPage={current.lastPage} total={current.total} onPage={setPage} />
        )}
      </Card>
    </>
  )
}

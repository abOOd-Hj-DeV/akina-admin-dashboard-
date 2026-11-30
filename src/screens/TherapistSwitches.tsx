import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import type { ApiTherapistSwitch } from '../api/types'
import { listTherapistSwitches, reviewTherapistSwitch } from '../services/data'
import { useAsync } from '../hooks/useAsync'
import { Badge, Btn, Card, DataState, PageHeader } from '../components/ui'
import { formatAdminDate } from '../lib/format-date'

const STATUS = { requested: 'بانتظار القرار', approved: 'معتمدة', rejected: 'مرفوضة' } as const

/** القرار النهائي لتحويل المعالج: لا يتاح قبل قبول المعالج البديل، والاعتماد وحده ينقل الإسناد */
export default function TherapistSwitches() {
  const { role } = useAuth()
  const allowed = !!role && access(role, 'therapist-switches').level !== 'denied'
  const [status, setStatus] = useState<ApiTherapistSwitch['status']>('requested')
  const { data, loading, error, reload } = useAsync(() => listTherapistSwitches(status), [status])
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const rows = data ?? []

  const review = async (row: ApiTherapistSwitch, action: 'approve' | 'reject') => {
    if (busy) return
    setBusy(row.id); setMessage(null)
    try {
      await reviewTherapistSwitch(row.id, action)
      setMessage({ tone: 'ok', text: action === 'approve'
        ? 'اعتُمد التحويل: أُسند المريض إلى المعالج البديل وأُلغيت مواعيده المفتوحة مع المعالج السابق.'
        : 'رُفض الطلب: بقي المريض مع معالجه الحالي ولم تتغير مواعيده.' })
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error && e.message ? e.message : 'تعذّر حفظ القرار.' })
    } finally {
      await reload()
      setBusy(null)
    }
  }

  if (!allowed) return null
  return (
    <>
      <PageHeader title="طلبات تحويل المعالج" sub="المعالج البديل يقبل أولاً، ثم تعتمد الإدارة أو ترفض" />
      <div className="mb-3 flex gap-2" role="group" aria-label="حالة الطلبات">
        {(Object.keys(STATUS) as ApiTherapistSwitch['status'][]).map(key => (
          <Btn key={key} tone={status === key ? 'primary' : 'ghost'} aria-pressed={status === key} onClick={() => setStatus(key)}>{STATUS[key]}</Btn>
        ))}
      </div>
      {message && (
        <p role={message.tone === 'error' ? 'alert' : 'status'}
          className={`mb-3 rounded-xl border px-4 py-2 text-[13px] ${message.tone === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-800'}`}>
          {message.text}
        </p>
      )}
      <div className="space-y-3">
        <DataState loading={loading} error={error} hasData={data !== undefined} empty={data !== undefined && rows.length === 0} onRetry={reload} />
        {rows.map(row => {
          const accepted = row.therapist_decision === 'accepted'
          return (
            <Card key={row.id}>
              <article aria-label={`طلب ${row.id}`} className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[16px] font-bold text-[#0a0a0a]">{row.patient_name ?? 'مريض (الهوية محجوبة)'}</span>
                  <Badge tone={row.status === 'approved' ? 'green' : row.status === 'rejected' ? 'red' : 'amber'}>{STATUS[row.status]}</Badge>
                  <Badge tone={accepted ? 'green' : row.therapist_decision === 'declined' ? 'red' : 'gray'}>
                    {accepted ? 'المعالج البديل قبِل' : row.therapist_decision === 'declined' ? 'المعالج البديل رفض' : 'بانتظار رد المعالج البديل'}
                  </Badge>
                </div>
                <p className="text-[14px] text-[#657381]">
                  من: {row.old_therapist_name ?? 'غير معيّن'} ← إلى: {row.new_therapist_name ?? '—'} · {row.requested_at ? formatAdminDate(row.requested_at) : '—'}
                </p>
                <p className="whitespace-pre-wrap text-[14px] leading-6">{row.reason}</p>
                {row.status === 'approved' && <p className="text-[13px] text-[#657381]">مواعيد أُلغيت مع المعالج السابق: {row.cancelled_session_ids.length}</p>}
                {row.status === 'requested' && (accepted ? (
                  <div className="flex gap-2">
                    <Btn tone="green" disabled={busy !== null} onClick={() => void review(row, 'approve')}>اعتماد التحويل</Btn>
                    <Btn tone="danger-soft" disabled={busy !== null} onClick={() => void review(row, 'reject')}>رفض الطلب</Btn>
                  </div>
                ) : <p className="text-[13px] text-[#657381]">لا يمكن اتخاذ القرار قبل قبول المعالج البديل.</p>)}
              </article>
            </Card>
          )
        })}
      </div>
    </>
  )
}

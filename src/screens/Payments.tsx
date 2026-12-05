import { useCallback, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { getFinanceSummary, getPatientCareLifecycle, getPaymentProof, listPaymentsPage, reviewPayment } from '../services/data'
import { useAsync } from '../hooks/useAsync'
import { ApiError } from '../api/client'
import { Badge, Banner, Btn, Card, DataState, DataValue, PageHeader, Pager } from '../components/ui'
import Icon from '../components/Icon'
import { paymentReviewEnrollmentId } from '../lib/care-lifecycle'
import { formatAdminDate } from '../lib/format-date'
import type { ApiCareLifecycle } from '../api/types'
import { CareLifecycleSummary } from '../components/CareLifecycleSummary'
import { enrollmentStatusLabel, subscriptionStatusLabel } from '../lib/care-lifecycle'

export default function Payments() {
  const { role } = useAuth()
  return role && access(role, 'payments').level === 'full' ? <PaymentReview /> : null
}

function ProofPreview({ blob, paymentId, patientName, onClose }: {
  blob: Blob; paymentId: string; patientName: string; onClose: () => void
}) {
  const attachPreview = useCallback((element: HTMLImageElement | HTMLIFrameElement | null) => {
    if (!element) return
    const url = URL.createObjectURL(blob)
    element.src = url
    return () => URL.revokeObjectURL(url)
  }, [blob])
  return (
    <section aria-label={`إيصال الحوالة ${paymentId} — ${patientName}`} className="w-full space-y-2 border-t border-line-strong pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">إيصال الحوالة <bdi>{paymentId}</bdi> — {patientName}</h3>
        <Btn tone="ghost" onClick={onClose}>إغلاق الإيصال</Btn>
      </div>
      {blob.type === 'application/pdf'
        ? <iframe ref={attachPreview} title="إيصال الدفع" className="h-96 w-full" />
        : <img ref={attachPreview} alt="إيصال الدفع" className="max-h-96 max-w-full" />}
    </section>
  )
}

function PaymentReview() {
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending')
  const [page, setPage] = useState(1)
  const queryKey = `${status}:${page}`
  const { data: loaded, loading, error, reload } = useAsync(
    () => listPaymentsPage({ status, page }).then(result => ({ ...result, queryKey })),
    [queryKey],
    { interval: 0 },
  )
  const current = loaded?.queryKey === queryKey ? loaded : undefined
  if (!error && current && page > current.lastPage) setPage(current.lastPage)
  const list = current?.rows ?? []
  const needsCurrency = list.some(payment => !payment.currency)
  const { data: financeSummary } = useAsync(
    () => needsCurrency ? getFinanceSummary() : Promise.resolve(undefined),
    [needsCurrency],
    { interval: 0 },
  )
  const [done, setDone] = useState<Record<string, 'approved' | 'rejected'>>({})
  const [err, setErr] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [lifecyclePanel, setLifecyclePanel] = useState<{ patientId: string; loading: boolean; data?: ApiCareLifecycle | null; error?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [rejecting, setRejecting] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [proof, setProof] = useState<{ paymentId: string; blob: Blob } | null>(null)

  const startRejection = (id: string) => {
    setProof(current => current?.paymentId === id ? current : null)
    setRejecting(id)
    setNote('')
  }

  const act = async (id: string, action: 'approve' | 'reject') => {
    const reason = action === 'reject' ? note.trim() : undefined
    if (busy || (action === 'reject' && (!reason || reason.length > 500))) return
    setProof(current => current?.paymentId === id ? current : null)
    setErr(null)
    setBusy(true)
    try {
      const result = await reviewPayment(id, action, reason)
      const enrollmentId = paymentReviewEnrollmentId(result)
      setProof(null)
      setNotice(action === 'approve'
        ? enrollmentId
          ? `تمت الموافقة وأُنشئت enrollment (${enrollmentId}) ضمن استجابة الخادم.`
          : 'تمت الموافقة؛ لم يرجع الخادم enrollment_id في هذه الاستجابة.'
        : 'تم تسجيل رفض الحوالة.')
      setDone((d) => ({ ...d, [id]: action === 'approve' ? 'approved' : 'rejected' }))
      setRejecting(null)
      setNote('')
      await reload()
    } catch (cause) {
      setNotice(null)
      if (cause instanceof ApiError) {
        const details = Object.values(cause.errors ?? {}).flat()
        setErr(details[0] ?? cause.message ?? (cause.status === 409
          ? 'تعارض في حالة الحوالة؛ أعد تحميل الطابور قبل القرار.'
          : 'رفض الخادم مراجعة الحوالة.'))
      } else {
        setErr('تعذّرت مراجعة الحوالة. تحقق من حالتها قبل إعادة المحاولة.')
      }
    } finally {
      setBusy(false)
    }
  }
  const showProof = async (paymentId: string, path: string) => {
    setErr(null)
    setProof(null)
    setBusy(true)
    try {
      const blob = await getPaymentProof(path)
      if (!['image/jpeg', 'image/png', 'application/pdf'].includes(blob.type)) {
        setErr('نوع ملف الإيصال غير مدعوم.')
        return
      }
      setProof({ paymentId, blob })
    } catch {
      setErr('تعذّر عرض الإيصال.')
    } finally {
      setBusy(false)
    }
  }

  const toggleLifecycle = async (patientId: string) => {
    if (lifecyclePanel?.patientId === patientId) {
      setLifecyclePanel(null)
      return
    }
    setLifecyclePanel({ patientId, loading: true })
    try {
      const data = await getPatientCareLifecycle(patientId)
      setLifecyclePanel(current => current?.patientId === patientId ? { patientId, loading: false, data } : current)
    } catch {
      setLifecyclePanel(current => current?.patientId === patientId
        ? { patientId, loading: false, error: 'تعذّر تحميل دورة الرعاية لهذا المريض.' }
        : current)
    }
  }

  const pending = list.filter((p) => p.status !== 'تمت الموافقة' && p.status !== 'مرفوض' && !done[p.id])

  return (
    <>
      <PageHeader title="مراجعة الحوالات" />
      {notice && <p role="status" className="mb-3 rounded-xl border border-green-200 bg-green-50 px-4 py-2 text-[13px] text-green-800">{notice}</p>}
      {err && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-[13px] text-red-700">{err}</p>}
      <Banner tone="amber"><Icon name="clock" size={14} className="ms-1 inline" /> طابور المراجعة اليدوية — <DataValue loading={loading} error={error} value={status === 'pending' ? (current?.total ?? 0) : pending.length} /> حوالة بانتظار المراجعة</Banner>

      <div className="mb-4 flex flex-wrap items-center gap-3 text-[13px] text-[#657381]">
        <label>حالة الدفع
          <select aria-label="تصفية حسب حالة الدفع" className="ms-2 rounded-xl border border-[#ebebeb] bg-white px-3 py-2" value={status}
            onChange={event => { setStatus(event.target.value as typeof status); setPage(1) }}>
            <option value="pending">قيد المراجعة — طابور العمل</option>
            <option value="approved">تمت الموافقة</option>
            <option value="rejected">مرفوض</option>
            <option value="all">الكل</option>
          </select>
        </label>
        {status !== 'pending' && <span>سجل تاريخي للقراءة؛ تُتخذ إجراءات المراجعة من قائمة العمل (قيد المراجعة) فقط.</span>}
      </div>

      <div className="space-y-4">
        <DataState loading={loading} error={error} hasData={current !== undefined} empty={current !== undefined && list.length === 0} onRetry={reload} />
        {list.map((p) => {
          const state = done[p.id]
          const receipt = p.receipt
          return (
            <Card key={p.id} className="flex flex-wrap items-center gap-4">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#c7e4e7] text-[#135e66]"><Icon name="receipt" size={22} /></div>
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[16px] font-bold text-[#0a0a0a]">{p.id} — {p.patientName}</span>
                  <Badge tone={state === 'approved' || p.status === 'تمت الموافقة' ? 'green' : state === 'rejected' || p.status === 'مرفوض' ? 'red' : p.status === 'تحت المراجعة' ? 'blue' : 'amber'}>
                    {state === 'approved' ? 'تمت الموافقة' : state === 'rejected' ? 'مرفوض' : p.status}
                  </Badge>
                </div>
                <div className="mt-1 flex flex-wrap gap-4 text-[14px] text-[#657381]">
                  <bdi className="font-bold text-[#135e66]">{p.amount}{' '}{p.currency || financeSummary?.currency}</bdi>
                  <span>{p.plan}</span>
                  <span>{formatAdminDate(p.date)}</span>
                  {p.packageName && <span>الباقة: {p.packageName}</span>}
                  {p.programName && <span>البرنامج: {p.programName}</span>}
                  {p.categoryName && <span>الوسم: {p.categoryName}</span>}
                  {p.subscriptionStatus && <span>الاشتراك: {subscriptionStatusLabel(p.subscriptionStatus)}</span>}
                  {p.enrollmentStatus && <span>enrollment: {enrollmentStatusLabel(p.enrollmentStatus)}</span>}
                  {p.sessionsTotal != null && <span>الجلسات: {p.sessionsUsed ?? 0}/{p.sessionsTotal}{p.sessionsRemaining != null ? ` — المتبقي ${p.sessionsRemaining}` : ''}</span>}
                  {receipt && <Btn tone="ghost" disabled={busy} onClick={() => void showProof(p.id, receipt)}>عرض الإيصال</Btn>}
                  <Btn tone="ghost" disabled={busy} onClick={() => void toggleLifecycle(p.patientId)}>دورة الرعاية</Btn>
                </div>
              </div>
              {status === 'pending' && !state && p.status !== 'تمت الموافقة' && p.status !== 'مرفوض' && (
                <div className="flex gap-2">
                  <Btn tone="green" disabled={busy || rejecting === p.id} onClick={() => void act(p.id, 'approve')} className="px-3 py-2 text-[12px]">
                    الموافقة وتفعيل الاشتراك
                  </Btn>
                  <Btn tone="danger-soft" disabled={busy || rejecting === p.id} onClick={() => startRejection(p.id)} className="px-3 py-2 text-[12px]">
                    رفض
                  </Btn>
                </div>
              )}
              {proof?.paymentId === p.id && (
                <ProofPreview blob={proof.blob} paymentId={p.id} patientName={p.patientName} onClose={() => setProof(null)} />
              )}
              {lifecyclePanel && lifecyclePanel.patientId === p.patientId && (
                <section aria-label={`دورة الرعاية — ${p.patientName}`} className="w-full space-y-2 border-t border-line-strong pt-3">
                  {lifecyclePanel.loading && <p className="text-[13px] text-[#657381]">جار تحميل دورة الرعاية…</p>}
                  {lifecyclePanel.error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{lifecyclePanel.error}</p>}
                  {lifecyclePanel.data && <CareLifecycleSummary lifecycle={lifecyclePanel.data} />}
                </section>
              )}
              {rejecting === p.id && (
                <form className="w-full space-y-2" onSubmit={e => { e.preventDefault(); void act(p.id, 'reject') }}>
                  <label className="block text-sm">
                    سبب الرفض
                    <textarea required maxLength={500} disabled={busy} value={note} onChange={e => setNote(e.target.value)} className="mt-1 block w-full rounded-xl border border-line-strong p-2" />
                  </label>
                  <div className="flex gap-2">
                    <Btn tone="danger-soft" type="submit" disabled={busy || !note.trim()}>تأكيد الرفض</Btn>
                    <Btn tone="ghost" disabled={busy} onClick={() => setRejecting(null)}>إلغاء</Btn>
                  </div>
                </form>
              )}
            </Card>
          )
        })}
      </div>
      {current && <Pager label="صفحات المدفوعات" totalLabel="إجمالي الحوالات" page={current.page} lastPage={current.lastPage} total={current.total} onPage={setPage} />}
      <p className="mt-4 text-[12px] text-[#657381]">عند الرفض تُرسل ملاحظة للمريض لإعادة رفع الإيصال. كل قرار يُسجل في سجل التدقيق.</p>
    </>
  )
}

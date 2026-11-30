import { useCallback, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { getFinanceSummary, getPaymentProof, listPayments, reviewPayment } from '../services/data'
import { useAsync } from '../hooks/useAsync'
import { Badge, Banner, Btn, Card, DataState, DataValue, PageHeader } from '../components/ui'
import Icon from '../components/Icon'
import { formatAdminDate } from '../lib/format-date'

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
  const { data, loading, error, reload } = useAsync(listPayments)
  const list = data ?? []
  const needsCurrency = list.some(payment => !payment.currency)
  const { data: financeSummary } = useAsync(
    () => needsCurrency ? getFinanceSummary() : Promise.resolve(undefined),
    [needsCurrency],
    { interval: 0 },
  )
  const [done, setDone] = useState<Record<string, 'approved' | 'rejected'>>({})
  const [err, setErr] = useState<string | null>(null)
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
      await reviewPayment(id, action, reason)
      setProof(null)
      setDone((d) => ({ ...d, [id]: action === 'approve' ? 'approved' : 'rejected' }))
      setRejecting(null)
      setNote('')
    } catch {
      setErr('تعذّرت مراجعة الحوالة. تحقق من حالتها قبل إعادة المحاولة.')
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

  const pending = list.filter((p) => p.status !== 'تمت الموافقة' && p.status !== 'مرفوض' && !done[p.id])

  return (
    <>
      <PageHeader title="مراجعة الحوالات" />
      {err && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-[13px] text-red-700">{err}</p>}
      <Banner tone="amber"><Icon name="clock" size={14} className="ms-1 inline" /> متوسط وقت التحقق: 12 ساعة — <DataValue loading={loading} error={error} value={pending.length} /> حوالة بانتظار المراجعة</Banner>

      <div className="space-y-4">
        <DataState loading={loading} error={error} hasData={data !== undefined} empty={data !== undefined && list.length === 0} onRetry={reload} />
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
                <div className="mt-1 flex gap-4 text-[14px] text-[#657381]">
                  <bdi className="font-bold text-[#135e66]">{p.amount}{' '}{p.currency || financeSummary?.currency}</bdi>
                  <span>{p.plan}</span>
                  <span>{formatAdminDate(p.date)}</span>
                  {receipt && <Btn tone="ghost" disabled={busy} onClick={() => void showProof(p.id, receipt)}>عرض الإيصال</Btn>}
                </div>
              </div>
              {!state && p.status !== 'تمت الموافقة' && p.status !== 'مرفوض' && (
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
      <p className="mt-4 text-[12px] text-[#657381]">عند الرفض تُرسل ملاحظة للمريض لإعادة رفع الإيصال. كل قرار يُسجل في سجل التدقيق.</p>
    </>
  )
}

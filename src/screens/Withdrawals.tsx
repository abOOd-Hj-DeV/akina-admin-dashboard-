import { useId, useState } from 'react'
import { ApiError } from '../api/client'
import type { WithdrawalAction, WithdrawalStatus } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { Badge, Btn, Card, DataState, PageHeader } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { formatAdminDate } from '../lib/format-date'
import { getFinanceSummary, listWithdrawals, reviewWithdrawal } from '../services/data'

const statuses = {
  pending: { label: 'قيد المراجعة', tone: 'amber' },
  approved: { label: 'معتمدة بانتظار الدفع', tone: 'blue' },
  rejected: { label: 'مرفوضة', tone: 'red' },
  paid: { label: 'مدفوعة', tone: 'green' },
} as const

const methods: Record<string, string> = {
  bank_transfer: 'تحويل مصرفي',
  paypal: 'PayPal',
  wise: 'Wise',
  other: 'طريقة أخرى',
}

const actions = { approve: 'موافقة', reject: 'رفض', paid: 'تسجيل الدفع' } as const

function maskAccount(account: string | undefined) {
  const value = account?.trim().replace(/[\s-]/g, '')
  if (!value) return '—'
  const suffix = value.match(/\p{Decimal_Number}{4}$/u)?.[0]
  return suffix && value !== suffix ? `•••• ${suffix}` : '••••'
}

export default function Withdrawals() {
  const { role } = useAuth()
  return role && access(role, 'withdrawals').level === 'full' ? <WithdrawalReview /> : null
}

function WithdrawalReview() {
  const [status, setStatus] = useState<WithdrawalStatus>('pending')
  const { data, loading, error, reload } = useAsync(() => listWithdrawals(status), [status])
  const list = data?.filter(row => row.status === status) ?? []
  const [selected, setSelected] = useState<{ id: string; action: WithdrawalAction; showPayout: boolean } | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [noteError, setNoteError] = useState('')
  const noteErrorId = useId()
  const [updated, setUpdated] = useState<string[]>([])
  const current = list.filter(row => !updated.includes(row.id))
  const needsCurrency = current.some(row => !row.currency)
  const { data: financeSummary } = useAsync(
    () => needsCurrency ? getFinanceSummary() : Promise.resolve(undefined),
    [needsCurrency],
    { interval: 0 },
  )

  const start = (id: string, action: WithdrawalAction) => {
    setSelected({ id, action, showPayout: false })
    setNote('')
    setErrorMessage('')
    setNoteError('')
  }
  const submit = async () => {
    const reason = note.trim()
    if (busy || !selected || (selected.action === 'reject' && !reason) || reason.length > 1000) return
    setBusy(true)
    setErrorMessage('')
    setNoteError('')
    try {
      await reviewWithdrawal(selected.id, selected.action, reason || undefined)
      setUpdated(current => [...current, selected.id])
      setSelected(null)
      await reload()
    } catch (cause) {
      const message = cause instanceof ApiError && cause.status === 422 ? cause.errors?.note?.[0] : undefined
      if (message) setNoteError(message)
      else setErrorMessage('تعذّرت مراجعة طلب السحب. تحقق من حالته قبل إعادة المحاولة.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader title="مراجعة طلبات السحب" />
      <label className="mb-4 flex items-center gap-2 text-sm">
        حالة طلب السحب
        <select aria-label="حالة طلب السحب" value={status} disabled={busy} onChange={e => {
          setStatus(e.target.value as WithdrawalStatus)
          setSelected(null)
          setErrorMessage('')
          setUpdated([])
        }} className="rounded-xl border border-line-strong p-2">
          {Object.entries(statuses).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {errorMessage && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-red-700">{errorMessage}</p>}
      <DataState loading={loading} error={error} hasData={data !== undefined} empty={!current.length} onRetry={reload} />
      <div className="space-y-4">
        {current.map(row => (
          <Card key={row.id} className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone={statuses[row.status].tone}>{statuses[row.status].label}</Badge>
              <strong><bdi>{row.amount.toLocaleString('ar', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{' '}{row.currency || financeSummary?.currency}</bdi></strong>
              <time dateTime={row.date}>{formatAdminDate(row.date)}</time>
            </div>
            <dl className="grid gap-2 break-words text-sm sm:grid-cols-2">
              <div><dt>مرجع المعالج</dt><dd dir="ltr" className="text-start">{row.therapist}</dd></div>
              <div><dt>طريقة الدفع</dt><dd>{methods[row.payout?.method ?? ''] ?? 'غير محددة'}</dd></div>
              <div><dt>الحساب</dt><dd><bdi>{maskAccount(row.payout?.account)}</bdi></dd></div>
              {row.note && <div><dt>ملاحظة المراجعة</dt><dd>{row.note}</dd></div>}
            </dl>
            {selected?.id === row.id ? (
              <form className="space-y-2" onSubmit={e => { e.preventDefault(); void submit() }}>
                {row.payout && (
                  <>
                    <Btn tone="outline" disabled={busy} onClick={() => setSelected({ ...selected, showPayout: !selected.showPayout })}>
                      {selected.showPayout ? 'إخفاء بيانات الدفع' : 'إظهار بيانات الدفع'}
                    </Btn>
                    {selected.showPayout && (
                      <dl className="grid gap-2 break-words rounded-xl border border-line-strong p-3 text-sm sm:grid-cols-2">
                        <div><dt>طريقة الدفع</dt><dd>{methods[row.payout.method ?? ''] ?? 'غير محددة'}</dd></div>
                        <div><dt>الحساب</dt><dd><bdi>{row.payout.account || '—'}</bdi></dd></div>
                        <div><dt>صاحب الحساب</dt><dd>{row.payout.holder_name || '—'}</dd></div>
                      </dl>
                    )}
                  </>
                )}
                <label className="block text-sm">
                  {selected.action === 'reject' ? 'سبب الرفض' : 'ملاحظة المراجعة (اختيارية)'}
                  <textarea value={note} disabled={busy} required={selected.action === 'reject'} maxLength={1000}
                    aria-invalid={noteError ? true : undefined} aria-describedby={noteError ? noteErrorId : undefined}
                    onChange={e => { setNote(e.target.value); setNoteError('') }} className="mt-1 block w-full rounded-xl border border-line-strong p-2" />
                </label>
                {noteError && <p id={noteErrorId} role="alert" className="text-sm text-red-700">{noteError}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm">{actions[selected.action]}</span>
                  <Btn type="submit" tone={selected.action === 'reject' ? 'danger-soft' : 'green'}
                    disabled={busy || (selected.action === 'reject' && !note.trim())}>تأكيد</Btn>
                  <Btn tone="ghost" disabled={busy} onClick={() => setSelected(null)}>إلغاء</Btn>
                </div>
              </form>
            ) : row.status === 'pending' ? (
              <div className="flex gap-2">
                <Btn tone="green" disabled={busy} onClick={() => start(row.id, 'approve')}>{actions.approve}</Btn>
                <Btn tone="danger-soft" disabled={busy} onClick={() => start(row.id, 'reject')}>{actions.reject}</Btn>
              </div>
            ) : row.status === 'approved' && (
              <Btn tone="green" disabled={busy} onClick={() => start(row.id, 'paid')}>{actions.paid}</Btn>
            )}
          </Card>
        ))}
      </div>
    </>
  )
}

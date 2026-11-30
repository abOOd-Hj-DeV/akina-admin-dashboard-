import { useState, type FormEvent } from 'react'
import { ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { assignRedFlag, decideRedFlag, countOpenRedFlags, listRedFlagAssignees, listRedFlags, revealRedFlagContact, type RedFlagContact } from '../services/data'
import { useAsync } from '../hooks/useAsync'
import { Badge, Banner, Btn, Card, DataState, PageHeader } from '../components/ui'
import Icon from '../components/Icon'
import { formatAdminDate, localizeAdminTimestamps } from '../lib/format-date'
import { localizedFlagReason, omitFlagIds, redFlagLabel, redFlagPriority } from '../lib/red-flag-label'
import type { RedFlag } from '../types'

type Decision = RedFlag['allowedDecisions'][number]

const decisionLabels: Record<Decision, string> = {
  reactivate: 'إعادة تفعيل الحساب',
  keep_hold: 'إبقاء الحساب معلّقًا',
  close: 'إغلاق الحالة',
}

export default function RedFlags() {
  const { role } = useAuth()
  const a = role ? access(role, 'red-flags') : { level: 'denied' as const }
  const alertOnly = a.mask === 'alert'
  const full = a.level === 'full'
  const canList = a.level === 'full'
  const [status, setStatus] = useState<'open' | 'resolved'>('open')
  const [revision, setRevision] = useState(0)
  const { data, loading, error, reload } = useAsync(
    () => canList ? listRedFlags(status) : Promise.resolve([]),
    [role, revision, status],
    { interval: 15_000 },
  )
  const redFlags = data?.filter(flag => status === 'open' ? flag.status !== 'resolved' : flag.status === 'resolved') ?? []
  const { data: openCount, loading: countsLoading, error: countsError } = useAsync(
    a.level !== 'denied' ? countOpenRedFlags : () => Promise.resolve(undefined),
    [role, revision],
    { interval: 15_000 },
  )

  const countNotice = countsLoading
    ? 'جارٍ تحميل عدد الحالات المفتوحة…'
    : countsError || openCount === undefined
      ? 'تعذّر تحميل عدد الحالات المفتوحة.'
      : `${openCount} حالة مفتوحة`

  if (alertOnly) {
    return (
      <>
        <PageHeader title="تنبيهات التصعيد" sub="عرض عدد الحالات فقط" />
        <Banner tone="red"><Icon name="warn" size={14} className="ms-1 inline" /> {countNotice}</Banner>
        <Card>
          <p className="text-[14px] text-[#657381]">
            لا يتيح هذا العرض تفاصيل الحالات السريرية. للمتابعة تواصل مع المشرف الإكلينيكي.
          </p>
        </Card>
      </>
    )
  }

  return (
    <>
      <PageHeader title="حالات الخطر" sub={!full ? 'عرض فقط — الإجراءات متاحة للمشرف الإكلينيكي والمدير الرئيسي' : undefined} />
      {(countsLoading || countsError || !!openCount) && (
        <Banner tone="red"><Icon name="warn" size={14} className="ms-1 inline" /> {countNotice}</Banner>
      )}
      {canList && (
        <label className="mb-4 flex items-center gap-2 text-[14px] font-medium">
          حالة البلاغ
          <select
            className="min-h-9 rounded-xl border border-line-strong px-3 py-2"
            value={status}
            onChange={(event) => setStatus(event.target.value === 'resolved' ? 'resolved' : 'open')}
          >
            <option value="open">مفتوحة</option>
            <option value="resolved">مغلقة</option>
          </select>
        </label>
      )}
      <DataState loading={loading} error={error} hasData={data !== undefined} empty={data !== undefined && redFlags.length === 0} onRetry={reload} />
      <div className="space-y-4">
        {redFlags.map((flag) => (
          <RedFlagCard
            key={flag.id}
            flag={flag}
            full={full}
            onAssign={async (assignee) => {
              await assignRedFlag(flag.id, assignee)
              setRevision(value => value + 1)
            }}
            onDecision={async (decision, note) => {
              try {
                await decideRedFlag(flag.id, decision, note)
              } catch (cause) {
                if (cause instanceof ApiError && cause.status === 409) reload()
                throw cause
              }
              setRevision((value) => value + 1)
            }}
          />
        ))}
      </div>
    </>
  )
}

export function RedFlagCard({
  flag,
  full,
  onDecision,
  onAssign,
}: {
  flag: RedFlag
  full: boolean
  onDecision: (decision: 'reactivate' | 'keep_hold' | 'close', note: string) => Promise<void>
  onAssign?: (assignee: string) => Promise<void>
}) {
  const [activeForm, setActiveForm] = useState<'decision' | 'assign' | null>(null)
  // بيانات التواصل تبقى في ذاكرة البطاقة فقط، وتُسقط فور زوال التكليف أو إغلاق الحالة.
  const [revealed, setRevealed] = useState<RedFlagContact | null>(null)
  const [revealing, setRevealing] = useState(false)
  const [revealError, setRevealError] = useState('')
  const mayReveal = full && flag.status !== 'resolved' && flag.canRevealContact === true
  // فقدان الصلاحية يمحو ما كُشف؛ عودتها تتطلب طلباً جديداً مسجَّلاً من الخادم.
  if (!mayReveal && revealed) setRevealed(null)
  const contact = mayReveal ? revealed : null
  const whatsapp = contact?.whatsapp?.replace(/\D/g, '')
  const reveal = async () => {
    setRevealing(true)
    setRevealError('')
    try {
      setRevealed(await revealRedFlagContact(flag.id))
    } catch (cause) {
      setRevealError(cause instanceof ApiError && cause.status === 403
        ? 'بيانات التواصل متاحة للمكلّف بالحالة النشطة فقط.'
        : 'تعذّر تحميل بيانات التواصل. حاول مرة أخرى.')
    } finally {
      setRevealing(false)
    }
  }
  const priority = redFlagPriority(flag.priority)
  const canAct = full && flag.status !== 'resolved'
  const canDecide = canAct && flag.allowedDecisions.length > 0
  const reason = localizedFlagReason(flag.reason)

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] font-bold text-[#1f1f21]">{contact?.name ?? 'مريض'}</h2>
            <Badge tone={priority.tone}>الأولوية: {priority.label}</Badge>
            {flag.status === 'resolved' && <Badge tone="green">تم الحل</Badge>}
            {flag.onHold && <Badge tone="red">الحساب معلّق</Badge>}
            {flag.reactivationRequestedAt && (
              <Badge tone="amber">طلب إعادة تفعيل · {formatAdminDate(flag.reactivationRequestedAt)}</Badge>
            )}
          </div>
          <p className="mt-2 text-[14px] text-[#657381]">
            <span className="font-bold">{redFlagLabel(flag.type, flag.source)}</span>
            {reason && <span className="whitespace-pre-line"> · {reason}</span>}
            {flag.assessmentScore !== null && <span> · الدرجة: {flag.assessmentScore}</span>}
          </p>
          <p className="mt-1 text-[12px] text-[#657381]">
            المعالج: {flag.therapistName ?? 'غير معيّن'} · المكلّف: {flag.assigneeName ?? 'غير معيّن'} · <time dateTime={flag.detectedAt}>{formatAdminDate(flag.detectedAt)}</time>
          </p>
          {flag.actionTaken && (
            <div className="mt-3 text-[12px] text-[#657381]">
              {flag.status === 'resolved' && <h3 className="font-bold">سجل الملاحظات</h3>}
              <pre className="whitespace-pre-wrap font-sans">{localizeAdminTimestamps(omitFlagIds(flag.actionTaken))}</pre>
            </div>
          )}
        </div>
        {canAct && (
          <div className="flex shrink-0 flex-col gap-2">
            {mayReveal && !contact && (
              <Btn tone="outline" disabled={revealing} onClick={() => void reveal()}>
                {revealing ? 'جارٍ التحميل…' : 'إظهار بيانات التواصل (يُسجَّل الاطلاع)'}
              </Btn>
            )}
            {!mayReveal && (
              <p className="max-w-48 text-[12px] text-[#657381]">بيانات التواصل تظهر للمكلّف بالحالة فقط.</p>
            )}
            {revealError && <p role="alert" className="max-w-48 text-[12px] text-[#fd4438]">{revealError}</p>}
            {contact && !whatsapp && <p className="max-w-48 text-[12px] text-[#657381]">لا يوجد رقم واتساب مسجّل.</p>}
            {whatsapp && (
              <a
                className="inline-flex items-center justify-center rounded-xl bg-[#1d919e] px-4 py-2.5 text-center text-[14px] font-bold text-white no-underline hover:bg-[#187a85]"
                href={`https://wa.me/${whatsapp}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                تواصل عبر واتساب
              </a>
            )}
            {canDecide && (
              <Btn tone="outline" onClick={() => setActiveForm(current => current === 'decision' ? null : 'decision')}>
                {activeForm === 'decision' ? 'إخفاء نموذج القرار' : 'تسجيل قرار المراجعة'}
              </Btn>
            )}
            {onAssign && (
              <Btn tone="outline" onClick={() => setActiveForm(current => current === 'assign' ? null : 'assign')}>
                {activeForm === 'assign' ? 'إخفاء نموذج التكليف' : 'تغيير المكلّف'}
              </Btn>
            )}
          </div>
        )}
      </div>
      {canDecide && activeForm === 'decision' && (
        <RedFlagDecisionForm
          allowedDecisions={flag.allowedDecisions}
          onSubmit={onDecision}
          onCancel={() => setActiveForm(null)}
        />
      )}
      {canAct && onAssign && activeForm === 'assign' && (
        <RedFlagAssignmentForm assignedTo={flag.assignedTo} onAssign={onAssign} onClose={() => setActiveForm(null)} />
      )}
    </Card>
  )
}

function RedFlagAssignmentForm({ assignedTo, onAssign, onClose }: {
  assignedTo?: string | null
  onAssign: (assignee: string) => Promise<void>
  onClose: () => void
}) {
  const { data, loading, error, reload } = useAsync(listRedFlagAssignees, [], { interval: 0 })
  const options = data?.filter(option => option.id !== assignedTo) ?? []
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const canSubmit = !busy && !error && options.some(option => option.id === selected)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit) return
    setBusy(true)
    setFailure('')
    try {
      await onAssign(selected)
      onClose()
    } catch {
      setFailure('تعذّر تغيير المكلّف. تحقق من حالة البلاغ وحاول مرة أخرى.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="space-y-3 border-t border-gray-100 pt-4" onSubmit={event => void submit(event)}>
      <DataState loading={loading} error={error} hasData={data !== undefined} empty={!options.length}
        emptyMessage="لا يوجد مكلّف بديل متاح." onRetry={reload} />
      {options.length > 0 && !error && (
        <label className="flex flex-wrap items-center gap-2 text-sm">
          المكلّف الجديد
          <select required value={selected} disabled={busy} onChange={event => setSelected(event.target.value)}
            className="rounded-xl border border-line-strong p-2">
            <option value="">اختر الاسم</option>
            {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>
        </label>
      )}
      {failure && <p role="alert" className="text-sm text-red-700">{failure}</p>}
      <Btn type="submit" disabled={!canSubmit}>حفظ التغيير</Btn>
      <Btn tone="ghost" disabled={busy} onClick={onClose}>إلغاء</Btn>
    </form>
  )
}

export function RedFlagDecisionForm({
  allowedDecisions,
  onSubmit,
  onCancel,
}: {
  allowedDecisions: Decision[]
  onSubmit: (decision: 'reactivate' | 'keep_hold' | 'close', note: string) => Promise<void>
  onCancel: () => void
}) {
  const [choice, setChoice] = useState<Decision>()
  const decision = choice && allowedDecisions.includes(choice) ? choice : allowedDecisions[0]
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!decision || note.trim().length < 3 || busy) return
    setBusy(true)
    setError('')
    try {
      await onSubmit(decision, note.trim())
      onCancel()
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : 'تعذّر حفظ القرار.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="space-y-3 border-t border-gray-100 pt-4" onSubmit={(event) => void submit(event)}>
      {allowedDecisions.length > 1 ? (
        <fieldset className="space-y-2 text-[14px] text-[#1f1f21]">
          <legend className="mb-2 font-bold">القرار</legend>
          {allowedDecisions.map(option => (
            <label key={option} className="flex items-center gap-2">
              <input type="radio" name="decision" value={option} checked={decision === option} onChange={() => setChoice(option)} />
              {decisionLabels[option]}
            </label>
          ))}
        </fieldset>
      ) : (
        decision && <p className="text-[14px] font-bold text-[#1f1f21]">القرار: {decisionLabels[decision]}</p>
      )}
      <label className="block text-[14px] font-medium text-[#1f1f21]">
        الملاحظة
        <textarea
          className="mt-1 block min-h-24 w-full rounded-xl border border-gray-200 p-3 text-[14px] outline-none focus:border-[#1d919e]"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          required
          minLength={3}
          maxLength={1900}
          disabled={busy}
        />
      </label>
      <p className="text-[12px] text-[#657381]">سجّل ما تم في التواصل مع المريض. تُحفظ الملاحظة في السجل.</p>
      {error && <p role="alert" className="text-[14px] text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={!decision || busy || note.trim().length < 3}
          className="inline-flex items-center justify-center rounded-xl bg-[#1d919e] px-4 py-2.5 text-[14px] font-bold text-white disabled:opacity-50"
        >
          {busy ? 'جارٍ الحفظ…' : 'حفظ القرار'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="rounded-xl px-4 py-2.5 text-[14px] font-bold text-[#1d919e] hover:bg-[#c7e4e7]/40 disabled:opacity-50"
        >
          إلغاء
        </button>
      </div>
    </form>
  )
}

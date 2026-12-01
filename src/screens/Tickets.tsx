import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { assignTicket, getTicket, listEmergencyResources, listTickets, replyTicket, setTicketStatus } from '../services/data'
import { API_MOCK } from '../api/client'
import { useAsync } from '../hooks/useAsync'
import { Badge, Btn, Card, DataState, PageHeader, SearchBar, Table } from '../components/ui'
import Icon from '../components/Icon'
import { formatAdminDate } from '../lib/format-date'

/** تفاصيل التذكرة: الوصف والردود والإسناد والرد والإغلاق — كل إجراء يعيد القراءة من الخادم */
function TicketDetail({ id, canProcess, userId, onChanged, onClose }: {
  id: string; canProcess: boolean; userId: string | null; onChanged: () => void | Promise<void>; onClose: () => void
}) {
  const { data: ticket, loading, error, reload } = useAsync(() => getTicket(id), [id])
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const open = ticket?.status === 'open'
  const act = async (action: () => Promise<unknown>, failure: string) => {
    if (busy) return
    setBusy(true); setErr(null)
    try {
      await action()
      await Promise.all([reload(), onChanged()])
    } catch (e) { setErr(e instanceof Error && e.message ? e.message : failure) }
    finally { setBusy(false) }
  }
  const assignee = !ticket?.assigned_to ? 'غير مسندة' : ticket.assigned_to === userId ? 'مسندة إليك' : 'مسندة إلى موظف آخر'

  return (
    <Card className="mt-4 space-y-3" >
      <section aria-label="تفاصيل التذكرة" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[16px] font-bold text-[#0a0a0a]">تفاصيل التذكرة</h3>
          <Btn tone="ghost" className="px-3 py-1.5 text-[12px]" onClick={onClose}>إغلاق اللوحة</Btn>
        </div>
        <DataState loading={loading} error={error} hasData={!!ticket} onRetry={reload} />
        {err && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-[13px] text-red-700">{err}</p>}
        {ticket && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <Badge tone={open ? 'blue' : 'green'}>{open ? 'مفتوحة' : 'مغلقة'}</Badge>
              <Badge tone={ticket.assigned_to ? 'amber' : 'gray'}>{assignee}</Badge>
              <span className="text-[#657381]">{formatAdminDate(ticket.created_at)}</span>
            </div>
            {ticket.subject && <div className="font-semibold">{ticket.subject}</div>}
            <p className="whitespace-pre-wrap text-[14px] leading-6">{ticket.description}</p>
            <ol aria-label="الردود" className="space-y-2">
              {(ticket.replies ?? []).map(reply => (
                <li key={reply.id} className={`rounded-xl px-4 py-2.5 text-[14px] ${reply.from_staff ? 'bg-[#e8f4f5]' : 'bg-[#f7f7f7]'}`}>
                  <div className="text-[12px] text-[#657381]">{reply.from_staff ? 'فريق الدعم' : 'مقدّم البلاغ'} · {formatAdminDate(reply.created_at)}</div>
                  <p className="whitespace-pre-wrap">{reply.body}</p>
                </li>
              ))}
              {ticket.replies?.length === 0 && <li className="text-[13px] text-[#657381]">لا توجد ردود بعد.</li>}
            </ol>
            {!open && <p className="text-[13px] text-[#657381]">التذكرة مغلقة: لا يمكن إضافة ردود جديدة. {canProcess ? 'يمكن إعادة فتحها عند الحاجة.' : ''}</p>}
            {canProcess && !open && (
              <Btn tone="outline" disabled={busy} onClick={() => void act(() => setTicketStatus(id, 'open'), 'تعذّرت إعادة فتح التذكرة.')}>إعادة فتح التذكرة</Btn>
            )}
            {canProcess && open && (
              <div className="space-y-2">
                <textarea aria-label="نص الرد" value={body} onChange={event => setBody(event.target.value)} rows={3} maxLength={2000}
                  placeholder="اكتب الرد لمقدّم البلاغ" className="w-full rounded-xl border border-[#ebebeb] px-4 py-2.5 text-[14px] outline-none focus:border-[#1d919e]" />
                <div className="flex flex-wrap gap-2">
                  <Btn disabled={busy || !body.trim()} onClick={() => void act(() => replyTicket(id, body.trim()).then(() => setBody('')), 'تعذّر إرسال الرد.')}>إرسال الرد</Btn>
                  {userId && ticket.assigned_to !== userId && (
                    <Btn tone="outline" disabled={busy} onClick={() => void act(() => assignTicket(id, userId), 'تعذّر إسناد التذكرة.')}>إسناد إليّ</Btn>
                  )}
                  <Btn tone="outline" disabled={busy} onClick={() => void act(() => setTicketStatus(id, 'closed'), 'تعذّر إغلاق التذكرة.')}>إغلاق التذكرة</Btn>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </Card>
  )
}

/** الدعم الفني: الدعم معالجة، المشرف عرض */
export default function Tickets() {
  const { role, userId } = useAuth()
  const [opened, setOpened] = useState<string | null>(null)
  const a = role ? access(role, 'tickets') : { level: 'denied' as const }
  const canProcess = a.level === 'full'
  const { data, loading, error, reload } = useAsync(listTickets)
  const { data: resources, loading: resourcesLoading, error: resourcesError, reload: reloadResources } = useAsync(listEmergencyResources)
  const contacts = [
    ...(resources?.ambulance ? [{ label: 'الإسعاف', phones: [resources.ambulance] }] : []),
    ...(resources?.police ? [{ label: 'الشرطة', phones: [resources.police] }] : []),
    ...(resources?.hotlines ?? []),
  ].filter(contact => contact.phones.length > 0)
  const tickets = data ?? []
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const [err, setErr] = useState<string | null>(null)
  const close = async (id: string) => {
    setErr(null)
    setClosed((c) => ({ ...c, [id]: true }))
    try {
      await setTicketStatus(id, 'closed')
      // The flag is only optimistic against the real backend: once its state is
      // reloaded it is the source of truth, so reopening from the detail view can
      // never be masked by a stale override. Demo mode has no persistent backend,
      // so there the flag itself is what keeps the ticket visibly closed.
      await reload()
      if (!API_MOCK) setClosed((c) => ({ ...c, [id]: false }))
    } catch (e: unknown) {
      setClosed((c) => ({ ...c, [id]: false }))
      setErr(e instanceof Error && e.message ? e.message : 'تعذّر إغلاق التذكرة.')
    }
  }

  return (
    <>
      <PageHeader title="الدعم الفني" sub={canProcess ? 'معالجة التذاكر واتصالات الطوارئ ومستندات SOP' : 'عرض فقط'} />
      {err && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-[13px] text-red-700">{err}</p>}
      <Card className="p-4">
        <SearchBar placeholder="ابحث برقم التذكرة أو العنوان..." />
        <div className="mt-4">
          <DataState loading={loading} error={error} hasData={data !== undefined} empty={data !== undefined && tickets.length === 0} onRetry={reload} />
          <Table cols={['رقم', 'العنوان', 'مقدم البلاغ', 'الأولوية', 'الحالة', 'التاريخ', 'إجراءات']}>
            {tickets.map((t) => {
              const st = closed[t.id] ? 'مغلقة' : t.status
              return (
                <tr key={t.id} className="border-b border-gray-50 last:border-0 hover:bg-[#f7f7f7]/60">
                  <td className="px-3 py-3 font-bold text-[#0a0a0a]">{t.id}</td>
                  <td className="px-3 py-3 text-[#0a0a0a]">{t.title}</td>
                  <td className="px-3 py-3 text-[#657381]">{t.openedBy}</td>
                  <td className="px-3 py-3">
                    <Badge tone={t.priority === 'عالية' ? 'red' : t.priority === 'متوسطة' ? 'amber' : 'gray'}>{t.priority}</Badge>
                  </td>
                  <td className="px-3 py-3">
                    <Badge tone={st === 'مفتوحة' ? 'blue' : st === 'قيد المعالجة' ? 'amber' : 'green'}>{st}</Badge>
                  </td>
                  <td className="px-3 py-3 text-[12px] text-[#657381]">{formatAdminDate(t.date)}</td>
                  <td className="px-3 py-3">
                    <div className="flex gap-1.5">
                      <Btn tone="ghost" className="px-3 py-1.5 text-[12px]" onClick={() => setOpened(t.id)}>فتح</Btn>
                      {canProcess && st !== 'مغلقة' && (
                        <Btn tone="outline" className="px-3 py-1.5 text-[12px]" onClick={() => void close(t.id)}>
                          إغلاق
                        </Btn>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </Table>
        </div>
      </Card>
      {opened && <TicketDetail key={opened} id={opened} canProcess={canProcess} userId={userId} onChanged={reload} onClose={() => setOpened(null)} />}
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <h3 className="text-[16px] font-bold text-[#0a0a0a]">اتصالات الطوارئ</h3>
          {resources?.notice && <p className="mt-1 text-[12px] text-[#657381]">{resources.notice}</p>}
          <p className="mt-1 text-[12px] text-[#657381]">لا تتوفر معلومات المناوبة.</p>
          {resourcesLoading && !resources && <p>جارٍ تحميل موارد الطوارئ…</p>}
          {resourcesError && <p role="alert">تعذّر تحميل موارد الطوارئ. <button type="button" onClick={reloadResources}>إعادة المحاولة</button></p>}
          {resources && contacts.length === 0 && <p>لا توجد أرقام طوارئ معتمدة للعرض.</p>}
          <div className="mt-3 space-y-2 text-[14px]">
            {contacts.map(({ label, phones }) => (
              <div key={label} className="flex justify-between rounded-xl bg-red-50 px-4 py-2.5">
                <span>{label}</span><b dir="ltr">{phones.join(' · ')}</b>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <h3 className="text-[16px] font-bold text-[#0a0a0a]">مستندات SOP</h3>
          <div className="mt-3 space-y-2 text-[14px]">
            {['دليل معالجة التذاكر.pdf', 'إجراءات التصعيد الطارئ.pdf', 'سياسة الرد خلال SLA.pdf'].map((d) => (
              <div key={d} className="flex items-center gap-2 rounded-xl bg-[#f7f7f7] px-4 py-2.5">
                <Icon name="doc" size={18} className="text-[#135e66]" /> {d}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </>
  )
}

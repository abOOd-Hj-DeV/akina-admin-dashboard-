import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { API_MOCK } from '../api/client'
import { adminApi } from '../api/admin'
import type { ApiFaq } from '../api/types'
import { listFaqs } from '../services/data'
import { useAsync } from '../hooks/useAsync'
import { Badge, Btn, Card, DataState, PageHeader } from '../components/ui'
import Icon from '../components/Icon'

type Draft = { id: string | null; question: string; answer: string; is_published: boolean }
const blank: Draft = { id: null, question: '', answer: '', is_published: true }
const field = 'w-full rounded-xl border border-[#ebebeb] px-4 py-2.5 text-[14px] outline-none focus:border-[#1d919e]'

/** الأسئلة الشائعة — المدير + الرئيسي + مدير المحتوى (حسب عقد الـAPI) */
export default function Faqs() {
  const { role } = useAuth()
  const a = role ? access(role, 'faqs') : { level: 'denied' as const }
  const { data, loading, error, reload } = useAsync(listFaqs)
  const faqs = data ?? []
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const canEdit = a.level === 'full'

  const run = async (action: () => Promise<unknown>, failure: string, closeDraft = false) => {
    if (busy) return
    setBusy(true); setErr(null)
    try {
      if (!API_MOCK) await action()
      if (closeDraft) setDraft(null)
      await reload()
    } catch (e) { setErr(e instanceof Error && e.message ? e.message : failure) }
    finally { setBusy(false) }
  }
  const save = () => {
    if (!draft || !draft.question.trim() || !draft.answer.trim()) return
    const body = { question: draft.question.trim(), answer: draft.answer.trim(), is_published: draft.is_published }
    const { id } = draft
    void run(() => id ? adminApi.updateFaq(id, body) : adminApi.createFaq(body), 'تعذّر حفظ السؤال.', true)
  }
  // الإخفاء يغيّر حالة النشر فقط: السجل يبقى في الإدارة ولا يُحذف
  const setPublished = (faq: ApiFaq, is_published: boolean) =>
    void run(async () => {
      await adminApi.updateFaq(faq.id, { is_published })
      // المسودة المفتوحة لنفس السؤال تتبع حالة النشر الجديدة حتى لا يعكسها الحفظ اللاحق
      setDraft(current => current?.id === faq.id ? { ...current, is_published } : current)
    }, 'تعذّر تغيير حالة النشر.')

  return (
    <>
      <PageHeader
        title="الأسئلة الشائعة"
        sub={canEdit ? 'إدارة محتوى الدعم العام — المنشور فقط يظهر في تطبيق المريض' : 'عرض فقط'}
        action={canEdit ? <Btn tone="primary" onClick={() => setDraft(draft?.id === null ? null : blank)}><Icon name="plus" size={14} /> إضافة سؤال</Btn> : undefined}
      />
      {err && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-[13px] text-red-700">{err}</p>}
      {draft && (
        <Card className="mb-4 space-y-3">
          <h2 className="font-semibold">{draft.id ? 'تعديل السؤال' : 'سؤال جديد'}</h2>
          <input aria-label="السؤال" value={draft.question} onChange={(e) => setDraft({ ...draft, question: e.target.value })} placeholder="السؤال" maxLength={500} className={field} />
          <textarea aria-label="الإجابة" value={draft.answer} onChange={(e) => setDraft({ ...draft, answer: e.target.value })} placeholder="الإجابة" rows={3} maxLength={5000} className={field} />
          <label className="flex items-center gap-2 text-[14px]">
            <input type="checkbox" aria-label="منشور للمرضى" checked={draft.is_published} onChange={(e) => setDraft({ ...draft, is_published: e.target.checked })} />
            منشور للمرضى
            <span className="text-[12px] text-[#657381]">{draft.is_published ? 'سيظهر في تطبيق المريض' : 'سيُحفظ مخفياً في الإدارة فقط'}</span>
          </label>
          <div className="flex gap-2">
            <Btn tone="green" disabled={busy || !draft.question.trim() || !draft.answer.trim()} onClick={save}>حفظ</Btn>
            <Btn tone="ghost" onClick={() => setDraft(null)}>إلغاء</Btn>
          </div>
        </Card>
      )}
      <div className="space-y-3">
        <DataState loading={loading} error={error} hasData={data !== undefined} empty={data !== undefined && faqs.length === 0} onRetry={reload} />
        {faqs.map((f) => (
          <Card key={f.id} className="flex items-start gap-4" >
            <span className="mt-1 text-[#135e66]"><Icon name="doc" size={20} /></span>
            <div className="flex-1" data-faq={f.id}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[16px] font-bold text-[#0a0a0a]">{f.question}</span>
                <Badge tone={f.is_published ? 'green' : 'gray'}>{f.is_published ? 'منشور' : 'مخفي'}</Badge>
              </div>
              <p className="mt-1 text-[14px] leading-6 text-[#657381]">{f.answer}</p>
            </div>
            {canEdit && (
              <div className="flex gap-2">
                <Btn tone="outline" className="px-3 py-1.5 text-[12px]" disabled={busy}
                  onClick={() => setDraft({ id: f.id, question: f.question, answer: f.answer, is_published: f.is_published })}>تعديل</Btn>
                <Btn tone={f.is_published ? 'danger-soft' : 'green'} className="px-3 py-1.5 text-[12px]" disabled={busy}
                  onClick={() => setPublished(f, !f.is_published)}>{f.is_published ? 'إخفاء' : 'نشر'}</Btn>
              </div>
            )}
          </Card>
        ))}
      </div>
    </>
  )
}

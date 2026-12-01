import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { API_MOCK, ApiError } from '../api/client'
import { adminApi } from '../api/admin'
import type { ApiPackage, PackageWriteBody } from '../api/types'
import { listPackageLibrary } from '../services/data'
import { useAsync } from '../hooks/useAsync'
import { Badge, Btn, Card, DataState, PageHeader } from '../components/ui'
import { formatAdminDate } from '../lib/format-date'

const field = 'w-full rounded-xl border border-[#ebebeb] px-4 py-2.5 text-[14px] outline-none focus:border-[#1d919e] disabled:bg-[#f7f7f7] disabled:text-[#657381]'
const label = 'block text-[12px] font-medium text-[#657381]'

type Draft = {
  code: string
  name: string
  description: string
  price: string
  number_of_sessions: string
  duration_days: string
  daily_sessions_quota: string
}

const emptyDraft: Draft = {
  code: '', name: '', description: '', price: '', number_of_sessions: '', duration_days: '', daily_sessions_quota: '1',
}

const asInt = (value: string) => /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN

function parseDraft(draft: Draft, creating: boolean): { body?: Required<PackageWriteBody>; error?: string } {
  const name = draft.name.trim()
  const code = draft.code.trim()
  const price = Number(draft.price)
  const sessions = asInt(draft.number_of_sessions)
  const days = asInt(draft.duration_days)
  const quota = asInt(draft.daily_sessions_quota)
  if (creating && !/^[a-z0-9_-]+$/.test(code)) return { error: 'رمز الباقة مطلوب ويقبل أحرفاً لاتينية صغيرة وأرقاماً وشرطات فقط.' }
  if (!name) return { error: 'اسم الباقة مطلوب.' }
  if (!draft.price.trim()) return { error: 'سعر الباقة مطلوب؛ أدخل 0 صراحة إن كانت مجانية.' }
  if (!Number.isFinite(price) || price < 0 || price > 999999.99) return { error: 'أدخل سعراً صحيحاً بين 0 و999999.99.' }
  if (!Number.isInteger(sessions) || sessions < 1 || sessions > 500) return { error: 'عدد الجلسات يجب أن يكون بين 1 و500.' }
  if (!Number.isInteger(days) || days < 1 || days > 730) return { error: 'مدة الباقة يجب أن تكون بين 1 و730 يوماً.' }
  if (!Number.isInteger(quota) || quota < 1 || quota > 10) return { error: 'الحصة اليومية يجب أن تكون بين 1 و10.' }
  return {
    body: {
      code,
      name,
      description: draft.description.trim() || null,
      price,
      number_of_sessions: sessions,
      duration_days: days,
      daily_sessions_quota: quota,
    },
  }
}

const failure = (e: unknown) => {
  if (e instanceof ApiError) {
    if (e.status === 403) return 'رفض الخادم العملية: لا تملك صلاحية إدارة الباقات.'
    if (e.status === 409) return e.message || 'تعارض مع الحالة الحالية للباقة؛ أعد تحميل القائمة.'
    const details = Object.values(e.errors ?? {}).flat()
    if (details.length) return details.join(' ')
    if (e.message) return e.message
  }
  return 'تعذّر الحفظ. لم يتغير شيء على الخادم.'
}

function draftFrom(p: ApiPackage): Draft {
  return {
    code: p.code,
    name: p.name,
    description: p.description ?? '',
    price: String(p.price),
    number_of_sessions: String(p.number_of_sessions),
    duration_days: String(p.duration_days),
    daily_sessions_quota: String(p.daily_sessions_quota),
  }
}

function PackageFields({ draft, setDraft, creating, locked }: {
  draft: Draft
  setDraft: (draft: Draft) => void
  creating: boolean
  locked: boolean
}) {
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch })
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <label className={label}>رمز الباقة
        <input aria-label="رمز الباقة" value={draft.code} disabled={!creating} maxLength={64} dir="ltr"
          onChange={e => set({ code: e.target.value })} placeholder="standard_8" className={`${field} mt-1`} />
      </label>
      <label className={label}>اسم الباقة
        <input aria-label="اسم الباقة" value={draft.name} maxLength={120}
          onChange={e => set({ name: e.target.value })} className={`${field} mt-1`} />
      </label>
      <label className={`${label} md:col-span-2`}>الوصف
        <textarea aria-label="وصف الباقة" value={draft.description} maxLength={2000} rows={2}
          onChange={e => set({ description: e.target.value })} className={`${field} mt-1`} />
      </label>
      <label className={label}>السعر
        <input aria-label="سعر الباقة" type="number" min="0" max="999999.99" step="0.01" dir="ltr" disabled={locked}
          value={draft.price} onChange={e => set({ price: e.target.value })} className={`${field} mt-1`} />
      </label>
      <label className={label}>عدد الجلسات
        <input aria-label="عدد الجلسات" type="number" min="1" max="500" step="1" dir="ltr" disabled={locked}
          value={draft.number_of_sessions} onChange={e => set({ number_of_sessions: e.target.value })} className={`${field} mt-1`} />
      </label>
      <label className={label}>المدة بالأيام
        <input aria-label="المدة بالأيام" type="number" min="1" max="730" step="1" dir="ltr" disabled={locked}
          value={draft.duration_days} onChange={e => set({ duration_days: e.target.value })} className={`${field} mt-1`} />
      </label>
      <label className={label}>الحصة اليومية
        <input aria-label="الحصة اليومية" type="number" min="1" max="10" step="1" dir="ltr" disabled={locked}
          value={draft.daily_sessions_quota} onChange={e => set({ daily_sessions_quota: e.target.value })} className={`${field} mt-1`} />
      </label>
    </div>
  )
}

/** كتالوج باقات الاشتراك: الإنشاء مسودة، ثم نشر/إخفاء صريحان. قواعد الشراء نفسها لا تتغير هنا. */
export default function Packages() {
  const { role } = useAuth()
  const a = role ? access(role, 'packages') : { level: 'denied' as const }
  const canWrite = a.level === 'full' && !API_MOCK
  const { data, loading, error, reload } = useAsync(listPackageLibrary)
  const packages = data ?? []
  const publishedCount = packages.filter(p => p.is_published).length

  const [creating, setCreating] = useState(false)
  const [createDraft, setCreateDraft] = useState<Draft>(emptyDraft)
  const [editing, setEditing] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState<Draft>(emptyDraft)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const run = async (action: () => Promise<unknown>, done: string, after?: () => void) => {
    if (saving) return
    setSaving(true); setErr(null); setNotice(null)
    try {
      await action()
      after?.()
      await reload()
      setNotice(done)
    } catch (e) {
      setErr(failure(e))
    } finally {
      setSaving(false)
    }
  }

  const create = () => {
    const parsed = parseDraft(createDraft, true)
    if (!parsed.body) return setErr(parsed.error ?? 'تحقق من الحقول.')
    void run(
      () => adminApi.createPackage(parsed.body!),
      'تم إنشاء الباقة كمسودة غير منشورة.',
      () => { setCreateDraft(emptyDraft); setCreating(false) },
    )
  }

  const openEdit = (p: ApiPackage) => {
    setErr(null); setNotice(null)
    if (editing === p.id) return setEditing(null)
    setEditDraft(draftFrom(p))
    setEditing(p.id)
  }

  const save = (p: ApiPackage) => {
    const parsed = parseDraft(editDraft, false)
    if (!parsed.body) return setErr(parsed.error ?? 'تحقق من الحقول.')
    const body = p.is_published
      ? { name: parsed.body.name, description: parsed.body.description }
      : {
          name: parsed.body.name,
          description: parsed.body.description,
          price: parsed.body.price,
          number_of_sessions: parsed.body.number_of_sessions,
          duration_days: parsed.body.duration_days,
          daily_sessions_quota: parsed.body.daily_sessions_quota,
        }
    void run(() => adminApi.updatePackage(p.id, body), 'تم حفظ بيانات الباقة على الخادم.')
  }

  const publish = (p: ApiPackage) =>
    void run(() => adminApi.publishPackage(p.id), 'تم نشر الباقة. أصبحت متاحة للشراء وفق قواعد الاشتراك الحالية.')
  const hide = (p: ApiPackage) =>
    void run(() => adminApi.unpublishPackage(p.id), 'تم إخفاء الباقة من كتالوج الشراء الجديد.')

  return (
    <>
      <PageHeader
        title="باقات الاشتراك"
        sub={canWrite ? 'إدارة الكتالوج: مسودة ثم نشر أو إخفاء — بدون تغيير قواعد شراء قائمة' : 'قراءة فقط'}
        action={canWrite ? <Btn onClick={() => { setCreating(v => !v); setErr(null); setNotice(null) }}>+ باقة جديدة</Btn> : undefined}
      />
      {notice && <p role="status" className="mb-3 rounded-xl border border-green-200 bg-green-50 px-4 py-2 text-[13px] text-green-800">{notice}</p>}
      {err && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-[13px] text-red-700">{err}</p>}

      {canWrite && creating && (
        <Card className="mb-4">
          <form aria-label="إنشاء باقة" className="space-y-3" onSubmit={e => { e.preventDefault(); create() }}>
            <PackageFields draft={createDraft} setDraft={setCreateDraft} creating locked={false} />
            <div className="flex gap-2">
              <Btn tone="green" type="submit" disabled={saving}>حفظ الباقة</Btn>
              <Btn tone="ghost" onClick={() => setCreating(false)}>إلغاء</Btn>
            </div>
          </form>
        </Card>
      )}

      <div className="mb-4 flex flex-wrap gap-2 text-[12px]">
        <Badge tone="green">منشورة: {publishedCount}</Badge>
        <Badge tone="amber">غير منشورة: {packages.length - publishedCount}</Badge>
      </div>

      <DataState loading={loading} error={error} hasData={data !== undefined} empty={data !== undefined && packages.length === 0} onRetry={reload} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {packages.map(p => {
          const open = editing === p.id
          return (
            <Card key={p.id}>
              <div data-package={p.id} className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[16px] font-bold text-[#0a0a0a]">{p.name}</h3>
                      <Badge tone={p.is_published ? 'green' : 'amber'}>{p.is_published ? 'منشورة' : 'غير منشورة'}</Badge>
                    </div>
                    <div className="mt-1 text-[12px] text-[#657381]" dir="ltr">{p.code}</div>
                  </div>
                  <bdi className="text-[16px] font-bold text-[#135e66]">{Number(p.price).toFixed(2)}</bdi>
                </div>
                {p.description && <p className="text-[13px] leading-6 text-[#657381]">{p.description}</p>}
                <dl className="grid grid-cols-3 gap-2 text-[12px] text-[#657381]">
                  <div><dt>الجلسات</dt><dd className="font-semibold text-[#0a0a0a]">{p.number_of_sessions}</dd></div>
                  <div><dt>المدة</dt><dd className="font-semibold text-[#0a0a0a]">{p.duration_days} يوم</dd></div>
                  <div><dt>الحصة اليومية</dt><dd className="font-semibold text-[#0a0a0a]">{p.daily_sessions_quota}</dd></div>
                </dl>
                <div className="text-[12px] text-[#657381]">
                  {p.published_at ? `نُشرت في ${formatAdminDate(p.published_at)}` : 'لم تُنشر بعد'}
                </div>
                {canWrite && (
                  <div className="flex flex-wrap gap-2 border-t border-[#ebebeb] pt-3">
                    <Btn tone="outline" className="px-3 py-1.5 text-[12px]" onClick={() => openEdit(p)}>{open ? 'إغلاق التحرير' : 'تحرير'}</Btn>
                    {p.is_published
                      ? <Btn tone="danger-soft" disabled={saving} className="px-3 py-1.5 text-[12px]" onClick={() => hide(p)}>إخفاء</Btn>
                      : <Btn tone="green" disabled={saving} className="px-3 py-1.5 text-[12px]" onClick={() => publish(p)}>نشر</Btn>}
                  </div>
                )}
                {canWrite && open && (
                  <form aria-label="تعديل باقة" className="space-y-3 rounded-xl bg-[#f7f9fa] p-3" onSubmit={e => { e.preventDefault(); save(p) }}>
                    {p.is_published && (
                      <p className="rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-700">
                        الباقة منشورة: الخادم يقبل تعديل الاسم والوصف فقط. أخفِ الباقة أولاً لتغيير السعر أو المدة أو عدد الجلسات.
                      </p>
                    )}
                    <PackageFields draft={editDraft} setDraft={setEditDraft} creating={false} locked={p.is_published} />
                    <div className="flex gap-2">
                      <Btn tone="green" type="submit" disabled={saving}>حفظ التعديل</Btn>
                      <Btn tone="ghost" onClick={() => setEditing(null)}>إلغاء</Btn>
                    </div>
                  </form>
                )}
              </div>
            </Card>
          )
        })}
      </div>
    </>
  )
}

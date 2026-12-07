import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { API_MOCK, ApiError } from '../api/client'
import { adminApi } from '../api/admin'
import type { ApiPackage, ApiProgram, ApiTherapeuticCategory, PackageWriteBody } from '../api/types'
import { listPackageLibrary, listProgramLibrary } from '../services/data'
import { entityLabel, isLegacyCategoryKey, isLegacyProgram, isProgramOnlyPackage } from '../lib/care-lifecycle'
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
  program_id: string
  therapeutic_category_id: string
  number_of_sessions: string
  duration_days: string
  daily_sessions_quota: string
}

const emptyDraft: Draft = {
  code: '', name: '', description: '', price: '', program_id: '', therapeutic_category_id: '',
  number_of_sessions: '', duration_days: '', daily_sessions_quota: '1',
}

const asInt = (value: string) => /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN

const findProgram = (programs: ApiProgram[], id: string) => programs.find(program => program.id === id) ?? null

function categoryIsAssignable(category?: ApiTherapeuticCategory | null) {
  return !!category && category.is_active !== false && !isLegacyCategoryKey(category.key)
}

function parseDraft(
  draft: Draft,
  creating: boolean,
  programs: ApiProgram[],
  categories: ApiTherapeuticCategory[],
  existing: ApiPackage[] = [],
  editingId?: string,
): { body?: Required<PackageWriteBody>; error?: string } {
  const name = draft.name.trim()
  const code = draft.code.trim()
  const price = Number(draft.price)
  const sessions = asInt(draft.number_of_sessions)
  const days = asInt(draft.duration_days)
  const quota = asInt(draft.daily_sessions_quota)
  const program = findProgram(programs, draft.program_id)
  const category = categories.find(item => item.id === draft.therapeutic_category_id)
    ?? (program?.therapeutic_category?.id === draft.therapeutic_category_id ? program.therapeutic_category : null)

  if (creating && !/^[a-z0-9_-]+$/.test(code)) return { error: 'رمز الباقة مطلوب ويقبل أحرفاً لاتينية صغيرة وأرقاماً وشرطات فقط.' }
  if (!name) return { error: 'اسم الباقة مطلوب.' }
  if (!draft.program_id) return { error: 'اختر البرنامج العلاجي المرتبط بالباقة.' }
  if (!program) return { error: 'البرنامج المحدد غير موجود في البرامج الفعالة؛ لا تنشئ باقة من legacy_unmapped.' }
  if (program.archived_at) return { error: 'لا يمكن إنشاء أو تعديل باقة لبرنامج مؤرشف.' }
  if (isLegacyProgram(program)) return { error: 'لا يمكن إنشاء باقة لبرنامج مصنف legacy_unmapped؛ عيّن وسمًا علاجيًا حقيقيًا أولاً.' }
  if (!draft.therapeutic_category_id) return { error: 'اختر الوسم العلاجي للباقة.' }
  if (!categoryIsAssignable(category)) return { error: 'الوسم العلاجي يجب أن يكون فعالًا وليس legacy_unmapped.' }
  if (draft.therapeutic_category_id !== program.therapeutic_category_id) {
    return { error: 'وسم الباقة يجب أن يطابق وسم البرنامج المحدد؛ لا يمكن الإرسال عبر وسم مختلف.' }
  }
  if (!draft.price.trim()) return { error: 'سعر الباقة مطلوب؛ أدخل 0 صراحة إن كانت مجانية.' }
  if (!Number.isFinite(price) || price < 0 || price > 999999.99) return { error: 'أدخل سعراً صحيحاً بين 0 و999999.99.' }
  if (!Number.isInteger(sessions) || sessions < 0 || sessions > 500) return { error: 'عدد الجلسات يجب أن يكون بين 0 و500؛ صفر يعني برنامجاً فقط.' }
  if (!Number.isInteger(days) || days < 1 || days > 730) return { error: 'مدة الباقة يجب أن تكون بين 1 و730 يوماً.' }
  if (sessions === 0 && draft.daily_sessions_quota.trim() && quota !== 0) return { error: 'باقة برنامج فقط لا تملك حصة جلسات يومية؛ اترك الحصة فارغة أو صفراً.' }
  if (sessions > 0 && (!Number.isInteger(quota) || quota < 1 || quota > 10)) return { error: 'الحصة اليومية يجب أن تكون بين 1 و10 عندما يكون عدد الجلسات أكبر من صفر.' }
  if (existing.some(item => item.id !== editingId && item.program_id === program.id && item.number_of_sessions === sessions)) {
    return { error: 'توجد باقة أخرى لنفس البرنامج ونفس عدد الجلسات؛ اختر عدداً مختلفاً أو عدّل الباقة الموجودة.' }
  }

  return {
    body: {
      code,
      name,
      description: draft.description.trim() || null,
      price,
      program_id: program.id,
      therapeutic_category_id: draft.therapeutic_category_id,
      number_of_sessions: sessions,
      duration_days: days,
      daily_sessions_quota: sessions === 0 ? null : quota,
    },
  }
}

function packageContractIssue(p: ApiPackage, programs: ApiProgram[], categories: ApiTherapeuticCategory[] = []): string | null {
  const program = findProgram(programs, p.program_id) ?? (p.program ? programs.find(item => item.id === p.program!.id) ?? null : null)
  // مرجع الوسم المضمَّن في الباقة لا يحمل is_active؛ قائمة الأوسمة هي المرجع.
  const category = categories.find(item => item.id === (p.therapeutic_category_id || program?.therapeutic_category_id))
    ?? p.therapeutic_category ?? program?.therapeutic_category ?? null
  if (!p.program_id || !program) return 'legacy_unmapped: الباقة غير مرتبطة ببرنامج فعال معروف.'
  if (program.archived_at) return 'البرنامج المرتبط مؤرشف؛ لا يمكن نشر هذه الباقة.'
  if (!program.therapeutic_category_id || isLegacyProgram(program) || isLegacyCategoryKey(category?.key)) return 'legacy_unmapped: يجب تعيين وسم حقيقي للبرنامج قبل النشر.'
  if (!p.therapeutic_category_id || p.therapeutic_category_id !== program.therapeutic_category_id) return 'وسم الباقة لا يطابق وسم برنامجها.'
  if (!Number.isInteger(p.number_of_sessions) || p.number_of_sessions < 0 || p.number_of_sessions > 500) return 'عدد الجلسات خارج المدى 0..500.'
  if (p.number_of_sessions === 0 && p.daily_sessions_quota != null && p.daily_sessions_quota !== 0) return 'باقة برنامج فقط لا يجوز أن تملك حصة جلسات يومية.'
  if (p.number_of_sessions > 0 && (p.daily_sessions_quota == null || p.daily_sessions_quota < 1 || p.daily_sessions_quota > 10)) return 'الحصة اليومية غير صالحة لباقة تحتوي جلسات.'
  if (!categoryIsAssignable(category)) return 'وسم الباقة غير فعال أو legacy_unmapped.'
  return null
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
    program_id: p.program_id ?? '',
    therapeutic_category_id: p.therapeutic_category_id ?? '',
    number_of_sessions: String(p.number_of_sessions),
    duration_days: String(p.duration_days),
    daily_sessions_quota: p.daily_sessions_quota == null ? '' : String(p.daily_sessions_quota),
  }
}

function PackageFields({ draft, setDraft, creating, locked, programs, categories }: {
  draft: Draft
  setDraft: (draft: Draft) => void
  creating: boolean
  locked: boolean
  programs: ApiProgram[]
  categories: ApiTherapeuticCategory[]
}) {
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch })
  const selectedProgram = findProgram(programs, draft.program_id)
  const missingProgram = draft.program_id !== '' && !selectedProgram
  const programOnly = asInt(draft.number_of_sessions) === 0
  const setProgram = (program_id: string) => {
    const program = findProgram(programs, program_id)
    set({ program_id, therapeutic_category_id: program?.therapeutic_category_id ?? '' })
  }
  const setSessions = (number_of_sessions: string) => {
    const zero = asInt(number_of_sessions) === 0
    set({
      number_of_sessions,
      daily_sessions_quota: zero ? '' : draft.daily_sessions_quota || '1',
    })
  }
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
      <label className={label}>البرنامج العلاجي
        <select aria-label="البرنامج العلاجي" value={draft.program_id} disabled={locked}
          onChange={e => setProgram(e.target.value)} className={`${field} mt-1`}>
          <option value="">اختر البرنامج العلاجي</option>
          {missingProgram && <option value={draft.program_id}>البرنامج الحالي غير متاح — legacy</option>}
          {programs.map(program => (
            <option key={program.id} value={program.id} disabled={!!program.archived_at || isLegacyProgram(program)}>
              {program.name}{isLegacyProgram(program) ? ' — legacy_unmapped' : program.archived_at ? ' — مؤرشف' : ''}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>وسم الباقة العلاجي
        <select aria-label="وسم الباقة العلاجي" value={draft.therapeutic_category_id} disabled={locked}
          onChange={e => set({ therapeutic_category_id: e.target.value })} className={`${field} mt-1`}>
          <option value="">اختر الوسم العلاجي</option>
          {categories.map(category => {
            const mismatched = !!selectedProgram && category.id !== selectedProgram.therapeutic_category_id
            return (
              <option key={category.id} value={category.id} disabled={!categoryIsAssignable(category) || mismatched}>
                {category.name_ar}{mismatched ? ' — لا يطابق البرنامج' : !category.is_active ? ' — غير فعال' : isLegacyCategoryKey(category.key) ? ' — legacy' : ''}
              </option>
            )
          })}
        </select>
      </label>
      <label className={label}>السعر
        <input aria-label="سعر الباقة" type="number" min="0" max="999999.99" step="0.01" dir="ltr" disabled={locked}
          value={draft.price} onChange={e => set({ price: e.target.value })} className={`${field} mt-1`} />
      </label>
      <label className={label}>عدد الجلسات
        <input aria-label="عدد الجلسات" type="number" min="0" max="500" step="1" dir="ltr" disabled={locked}
          value={draft.number_of_sessions} onChange={e => setSessions(e.target.value)} className={`${field} mt-1`} />
        <span className="mt-1 block text-[11px]">صفر يعني برنامجاً فقط بلا جلسات معالج.</span>
      </label>
      <label className={label}>المدة بالأيام
        <input aria-label="المدة بالأيام" type="number" min="1" max="730" step="1" dir="ltr" disabled={locked}
          value={draft.duration_days} onChange={e => set({ duration_days: e.target.value })} className={`${field} mt-1`} />
      </label>
      <label className={label}>الحصة اليومية
        <input aria-label="الحصة اليومية" type="number" min="0" max="10" step="1" dir="ltr" disabled={locked || programOnly}
          value={draft.daily_sessions_quota} onChange={e => set({ daily_sessions_quota: e.target.value })} className={`${field} mt-1`} />
        {programOnly && <span className="mt-1 block text-[11px]">لا تنطبق على برنامج فقط.</span>}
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
  const { data: programData, loading: programsLoading, error: programsError, reload: reloadPrograms } = useAsync(listProgramLibrary)
  const programs = programData ?? []
  const { data: categoryData, loading: categoriesLoading, error: categoriesError, reload: reloadCategories } = useAsync(
    () => canWrite ? adminApi.therapeuticCategories({ include_inactive: true }).then(response => response.data) : Promise.resolve([]),
    [canWrite],
    { interval: 0 },
  )
  const categories = categoryData ?? []
  const referencesReady = programData !== undefined && !programsLoading && !programsError
    && (!canWrite || (categoryData !== undefined && !categoriesLoading && !categoriesError))
  const publishedCount = packages.filter(p => p.is_published).length
  const programOnlyCount = packages.filter(p => isProgramOnlyPackage(p.number_of_sessions)).length
  const legacyCount = packages.filter(p => packageContractIssue(p, programs, categories)?.startsWith('legacy_unmapped')).length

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
    const parsed = parseDraft(createDraft, true, programs, categories, packages)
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
    // الباقة المنشورة: الخادم يقبل الاسم والوصف فقط ولا يعيد فحص الشروط المقفلة، فلا تمنع حالتها إعادة التسمية.
    if (p.is_published) {
      const name = editDraft.name.trim()
      if (!name) return setErr('اسم الباقة مطلوب.')
      return void run(
        () => adminApi.updatePackage(p.id, { name, description: editDraft.description.trim() || null }),
        'تم حفظ بيانات الباقة على الخادم.',
      )
    }
    const parsed = parseDraft(editDraft, false, programs, categories, packages, p.id)
    if (!parsed.body) return setErr(parsed.error ?? 'تحقق من الحقول.')
    const body = {
      name: parsed.body.name,
      description: parsed.body.description,
      price: parsed.body.price,
      program_id: parsed.body.program_id,
      therapeutic_category_id: parsed.body.therapeutic_category_id,
      number_of_sessions: parsed.body.number_of_sessions,
      duration_days: parsed.body.duration_days,
      daily_sessions_quota: parsed.body.daily_sessions_quota,
    }
    void run(() => adminApi.updatePackage(p.id, body), 'تم حفظ بيانات الباقة على الخادم.')
  }

  const publish = (p: ApiPackage) => {
    const issue = packageContractIssue(p, programs, categories)
    if (issue) {
      setErr(`لا يمكن نشر الباقة قبل إصلاح العقد: ${issue}`)
      return
    }
    void run(() => adminApi.publishPackage(p.id), 'تم نشر الباقة. أصبحت متاحة ضمن مسار التوصية/الشراء المطابق للوسم فقط.')
  }
  const hide = (p: ApiPackage) =>
    void run(() => adminApi.unpublishPackage(p.id), 'تم إخفاء الباقة من كتالوج الشراء الجديد.')

  return (
    <>
      <PageHeader
        title="باقات الاشتراك"
        sub={canWrite ? 'الباقة = برنامج علاجي واحد + وسم مطابق + 0..N جلسات؛ legacy_unmapped غير قابل للشراء' : 'قراءة فقط'}
        action={canWrite ? <Btn onClick={() => { setCreating(v => !v); setErr(null); setNotice(null) }}>+ باقة جديدة</Btn> : undefined}
      />
      {notice && <p role="status" className="mb-3 rounded-xl border border-green-200 bg-green-50 px-4 py-2 text-[13px] text-green-800">{notice}</p>}
      {err && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-[13px] text-red-700">{err}</p>}
      <DataState loading={programsLoading} error={programsError} hasData={programData !== undefined} onRetry={reloadPrograms} />
      {canWrite && <DataState loading={categoriesLoading} error={categoriesError} hasData={categoryData !== undefined} onRetry={reloadCategories} />}

      {canWrite && creating && (
        <Card className="mb-4">
          <form aria-label="إنشاء باقة" className="space-y-3" onSubmit={e => { e.preventDefault(); create() }}>
            <PackageFields draft={createDraft} setDraft={setCreateDraft} creating locked={false} programs={programs} categories={categories} />
            <div className="flex gap-2">
              <Btn tone="green" type="submit" disabled={saving}>حفظ الباقة</Btn>
              <Btn tone="ghost" onClick={() => setCreating(false)}>إلغاء</Btn>
            </div>
          </form>
        </Card>
      )}

      {referencesReady && (
        <div className="mb-4 flex flex-wrap gap-2 text-[12px]">
          <Badge tone="green">منشورة: {publishedCount}</Badge>
          <Badge tone="amber">غير منشورة: {packages.length - publishedCount}</Badge>
          <Badge tone="purple">برنامج فقط: {programOnlyCount}</Badge>
          <Badge tone="red">legacy/غير قابلة للشراء: {legacyCount}</Badge>
        </div>
      )}

      <DataState loading={loading} error={error} hasData={data !== undefined} empty={data !== undefined && packages.length === 0} onRetry={reload} />
      {referencesReady && <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {packages.map(p => {
          const open = editing === p.id
          const issue = packageContractIssue(p, programs, categories)
          const program = findProgram(programs, p.program_id)
          const category = p.therapeutic_category ?? program?.therapeutic_category ?? categories.find(item => item.id === p.therapeutic_category_id) ?? null
          return (
            <Card key={p.id}>
              <div data-package={p.id} className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[16px] font-bold text-[#0a0a0a]">{p.name}</h3>
                      {issue
                        ? <Badge tone="red">غير قابلة للشراء</Badge>
                        : <Badge tone={p.is_published ? 'green' : 'amber'}>{p.is_published ? 'منشورة' : 'غير منشورة'}</Badge>}
                      {isProgramOnlyPackage(p.number_of_sessions) && <Badge tone="purple">برنامج فقط</Badge>}
                      {issue?.startsWith('legacy_unmapped') && <Badge tone="red">legacy_unmapped</Badge>}
                    </div>
                    <div className="mt-1 text-[12px] text-[#657381]" dir="ltr">{p.code}</div>
                  </div>
                  <bdi className="text-[16px] font-bold text-[#135e66]">{Number(p.price).toFixed(2)}</bdi>
                </div>
                {p.description && <p className="text-[13px] leading-6 text-[#657381]">{p.description}</p>}
                <dl className="grid grid-cols-3 gap-2 text-[12px] text-[#657381]">
                  <div><dt>البرنامج</dt><dd className="font-semibold text-[#0a0a0a]">{entityLabel(program ?? p.program)}</dd></div>
                  <div><dt>الوسم</dt><dd className="font-semibold text-[#0a0a0a]">{entityLabel(category)}</dd></div>
                  <div><dt>الجلسات</dt><dd className="font-semibold text-[#0a0a0a]">{p.number_of_sessions === 0 ? '0 — برنامج فقط' : p.number_of_sessions}</dd></div>
                  <div><dt>المدة</dt><dd className="font-semibold text-[#0a0a0a]">{p.duration_days} يوم</dd></div>
                  <div><dt>الحصة اليومية</dt><dd className="font-semibold text-[#0a0a0a]">{p.number_of_sessions === 0 ? '—' : p.daily_sessions_quota ?? '—'}</dd></div>
                </dl>
                {issue && <p role="note" className="rounded-xl bg-red-50 px-3 py-2 text-[12px] text-red-700">{issue}</p>}
                <div className="text-[12px] text-[#657381]">
                  {p.published_at ? `نُشرت في ${formatAdminDate(p.published_at)}` : 'لم تُنشر بعد'}
                </div>
                {canWrite && (
                  <div className="flex flex-wrap gap-2 border-t border-[#ebebeb] pt-3">
                    <Btn tone="outline" className="px-3 py-1.5 text-[12px]" onClick={() => openEdit(p)}>{open ? 'إغلاق التحرير' : 'تحرير'}</Btn>
                    {p.is_published
                      ? <Btn tone="danger-soft" disabled={saving} className="px-3 py-1.5 text-[12px]" onClick={() => hide(p)}>إخفاء</Btn>
                      : <Btn tone="green" disabled={saving || !!issue} className="px-3 py-1.5 text-[12px]" onClick={() => publish(p)}>نشر</Btn>}
                  </div>
                )}
                {canWrite && open && (
                  <form aria-label="تعديل باقة" className="space-y-3 rounded-xl bg-[#f7f9fa] p-3" onSubmit={e => { e.preventDefault(); save(p) }}>
                    {p.is_published && (
                      <p className="rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-700">
                        الباقة منشورة: الخادم يقبل تعديل الاسم والوصف فقط. أخفِ الباقة أولاً لتغيير السعر أو المدة أو عدد الجلسات.
                      </p>
                    )}
                    <PackageFields draft={editDraft} setDraft={setEditDraft} creating={false} locked={p.is_published} programs={programs} categories={categories} />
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
      </div>}
    </>
  )
}

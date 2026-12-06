import { useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { access } from '../auth/permissions'
import { API_MOCK, ApiError } from '../api/client'
import { adminApi } from '../api/admin'
import type { ProgramModuleBody } from '../api/admin'
import type { ApiProgram, ApiProgramModule, ApiTherapeuticCategory } from '../api/types'
import { listArchivedPrograms, listProgramLibrary } from '../services/data'
import { entityLabel, isLegacyCategoryKey, isLegacyProgram } from '../lib/care-lifecycle'
import { useAsync } from '../hooks/useAsync'
import { Badge, Btn, Card, DataState, PageHeader } from '../components/ui'

const field = 'w-full rounded-xl border border-[#ebebeb] px-4 py-2.5 text-[14px] outline-none focus:border-[#1d919e]'

const reason = (e: unknown) => {
  if (e instanceof ApiError) {
    if (e.status === 403) return 'رفض الخادم العملية: لا تملك صلاحية تعديل البرامج.'
    const details = Object.values(e.errors ?? {}).flat()
    if (details.length) return details.join(' ')
    if (e.message) return e.message
  }
  return 'تعذّر الحفظ. لم يتغير شيء على الخادم.'
}

type Panel = { id: string; mode: 'preview' | 'edit' } | null
type ModuleDraft = {
  title: string; description: string; content_type: 'text' | 'video'; body: string; media_url: string
  exercise: string; homework_prompt: string; tracking_tools: string; order: string; is_hideable: boolean
}
type DeleteTarget = { program: ApiProgram; module?: ApiProgramModule }
type ProgramDraft = { name: string; description: string; is_core: boolean; therapeutic_category_id: string }
const emptyModule: ModuleDraft = {
  title: '', description: '', content_type: 'text', body: '', media_url: '',
  exercise: '', homework_prompt: '', tracking_tools: '', order: '', is_hideable: false,
}
const draftOf = (m: ApiProgramModule): ModuleDraft => ({
  title: m.title, description: m.description, content_type: m.content_type, body: m.body ?? '', media_url: m.media_url ?? '',
  exercise: m.exercise ?? '', homework_prompt: m.homework_prompt ?? '', tracking_tools: (m.tracking_tools ?? []).join('\n'),
  order: String(m.order), is_hideable: !!m.is_hideable,
})

const isHttpUrl = (value: string) => {
  try { return ['http:', 'https:'].includes(new URL(value).protocol) } catch { return false }
}

/** يطابق ProgramController::moduleRules؛ يعيد رسالة الخطأ نصاً إن كانت المسودة غير صالحة */
const moduleBody = (d: ModuleDraft): ProgramModuleBody | string => {
  if (!d.title.trim() || !d.description.trim()) return 'عنوان الوحدة ووصفها مطلوبان.'
  const media = d.media_url.trim()
  if (d.content_type === 'video' && !media) return 'رابط الفيديو مطلوب عندما يكون نوع المحتوى فيديو.'
  if (media && (!isHttpUrl(media) || media.length > 2000)) return 'رابط الفيديو غير صالح. أدخل رابطاً كاملاً يبدأ بـ http أو https.'
  const tools = d.tracking_tools.split(/[\n,،]/).map(tool => tool.trim()).filter(Boolean)
  if (tools.length > 20 || tools.some(tool => tool.length > 80)) return 'أدوات المتابعة: 20 أداة كحد أقصى و80 حرفاً لكل أداة.'
  const order = d.order.trim()
  if (order && (!/^\d+$/.test(order) || Number(order) > 1000)) return 'ترتيب الوحدة يجب أن يكون رقماً صحيحاً بين 0 و1000.'
  return {
    title: d.title.trim(), description: d.description.trim(), content_type: d.content_type, body: d.body,
    media_url: media || null, exercise: d.exercise.trim() || null, homework_prompt: d.homework_prompt.trim() || null,
    tracking_tools: tools, ...(order ? { order: Number(order) } : {}), is_hideable: d.is_hideable,
  }
}
const emptyProgramDraft: ProgramDraft = { name: '', description: '', is_core: false, therapeutic_category_id: '' }

const categoryIsAssignable = (category?: ApiTherapeuticCategory) =>
  !!category?.is_active && !isLegacyCategoryKey(category.key)

const programCategory = (program: ApiProgram, categories: ApiTherapeuticCategory[]) =>
  program.therapeutic_category ?? categories.find(category => category.id === program.therapeutic_category_id) ?? null

function CategorySelect({ value, categories, onChange }: {
  value: string
  categories: ApiTherapeuticCategory[]
  onChange: (value: string) => void
}) {
  return (
    <label className="block text-[12px] font-medium text-[#657381]">الوسم العلاجي
      <select
        aria-label="الوسم العلاجي"
        value={value}
        onChange={event => onChange(event.target.value)}
        className={`${field} mt-1`}
      >
        <option value="">اختر الوسم العلاجي</option>
        {categories.map(category => (
          <option key={category.id} value={category.id} disabled={!categoryIsAssignable(category)}>
            {category.name_ar}{!category.is_active ? ' — غير فعال' : isLegacyCategoryKey(category.key) ? ' — legacy غير قابل للتعيين' : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

function ModuleFields({ draft, suffix, onChange }: {
  draft: ModuleDraft
  suffix: string
  onChange: (patch: Partial<ModuleDraft>) => void
}) {
  const ph = (text: string) => suffix ? text : undefined
  return (
    <>
      <input aria-label={`عنوان الوحدة${suffix}`} value={draft.title} onChange={e => onChange({ title: e.target.value })} placeholder={ph('عنوان الوحدة')} maxLength={160} className={field} />
      <input aria-label={`وصف الوحدة${suffix}`} value={draft.description} onChange={e => onChange({ description: e.target.value })} placeholder={ph('وصف الوحدة')} className={field} />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="block text-[12px] font-medium text-[#657381]">نوع المحتوى
          <select aria-label={`نوع محتوى الوحدة${suffix}`} value={draft.content_type} onChange={e => onChange({ content_type: e.target.value as ModuleDraft['content_type'] })} className={`${field} mt-1`}>
            <option value="text">نص</option>
            <option value="video">فيديو</option>
          </select>
        </label>
        <label className="block text-[12px] font-medium text-[#657381]">الترتيب
          <input aria-label={`ترتيب الوحدة${suffix}`} type="number" min={0} max={1000} value={draft.order} onChange={e => onChange({ order: e.target.value })} placeholder={ph('تلقائي')} className={`${field} mt-1`} />
        </label>
      </div>
      <label className="block text-[12px] font-medium text-[#657381]">رابط الفيديو{draft.content_type === 'video' ? ' (مطلوب)' : ' (اختياري)'}
        <input aria-label={`رابط فيديو الوحدة${suffix}`} type="url" dir="ltr" value={draft.media_url} onChange={e => onChange({ media_url: e.target.value })} placeholder="https://" maxLength={2000} className={`${field} mt-1`} />
      </label>
      <textarea aria-label={`نص الوحدة${suffix}`} value={draft.body} onChange={e => onChange({ body: e.target.value })} placeholder={ph('نص الوحدة')} rows={suffix ? 3 : 4} className={field} />
      <textarea aria-label={`تمرين الوحدة${suffix}`} value={draft.exercise} onChange={e => onChange({ exercise: e.target.value })} placeholder="التمرين (اختياري)" rows={2} className={field} />
      <textarea aria-label={`واجب الوحدة${suffix}`} value={draft.homework_prompt} onChange={e => onChange({ homework_prompt: e.target.value })} placeholder="سؤال الواجب المنزلي (اختياري)" rows={2} className={field} />
      <textarea aria-label={`أدوات متابعة الوحدة${suffix}`} value={draft.tracking_tools} onChange={e => onChange({ tracking_tools: e.target.value })} placeholder="أدوات المتابعة — أداة في كل سطر (اختياري)" rows={2} dir="auto" className={field} />
      <label className="flex items-center gap-2 text-[13px] text-[#657381]">
        <input aria-label={`إخفاء الوحدة${suffix}`} type="checkbox" checked={draft.is_hideable} onChange={e => onChange({ is_hideable: e.target.checked })} /> يمكن للمعالج إخفاء هذه الوحدة عن المريض
      </label>
    </>
  )
}

/** مكتبة البرامج: المشرف السريري + المدير الرئيسي كتابة، المدير قراءة فقط (والخادم يفرض ذلك) */
export default function Programs() {
  const { role } = useAuth()
  const a = role ? access(role, 'programs') : { level: 'denied' as const }
  const canWrite = a.level === 'full' && !API_MOCK
  const { data, loading, error, reload } = useAsync(listProgramLibrary)
  const programs = data ?? []
  const { data: categoryData, loading: categoriesLoading, error: categoriesError, reload: reloadCategories } = useAsync(
    () => canWrite ? adminApi.therapeuticCategories({ include_inactive: true }).then(response => response.data) : Promise.resolve([]),
    [canWrite],
    { interval: 0 },
  )
  const categories = categoryData ?? []
  const { data: archivedData, error: archivedError, reload: reloadArchived } = useAsync(
    () => canWrite ? listArchivedPrograms() : Promise.resolve([]),
    [canWrite],
    { interval: 0 },
  )

  const [panel, setPanel] = useState<Panel>(null)
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState<ProgramDraft>(emptyProgramDraft)
  const [programDraft, setProgramDraft] = useState<ProgramDraft>(emptyProgramDraft)
  const [moduleDrafts, setModuleDrafts] = useState<Record<string, ModuleDraft>>({})
  const [newModule, setNewModule] = useState<ModuleDraft>(emptyModule)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [confirmArchive, setConfirmArchive] = useState<ApiProgram | null>(null)
  const [archivedSession, setArchivedSession] = useState<ApiProgram[]>([])
  const [showArchived, setShowArchived] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<DeleteTarget | null>(null)
  // أرشيف الخادم + ما أُرشف في هذه الجلسة (يبقى متاحاً حتى لو لم يدعم الخادم فلتر archived بعد)
  const sessionOnly = archivedSession.filter(a => !programs.some(p => p.id === a.id) && !(archivedData ?? []).some(p => p.id === a.id))
  const archivedPrograms = [...(archivedData ?? []).filter(a => !programs.some(p => p.id === a.id)), ...sessionOnly]

  const run = async (action: () => Promise<unknown>, done: string, after?: () => void, conflict?: string) => {
    if (saving) return
    setSaving(true); setErr(null); setNotice(null)
    try {
      await action()
      after?.()
      await Promise.all([reload(), reloadArchived()])
      setNotice(done)
    } catch (e) {
      setErr(conflict && e instanceof ApiError && e.status === 409 ? conflict : reason(e))
    } finally {
      setSaving(false)
    }
  }

  const validCategory = (id: string) => categories.some(category => category.id === id && categoryIsAssignable(category))

  const openEdit = (p: ApiProgram) => {
    setProgramDraft({ name: p.name, description: p.description ?? '', is_core: p.is_core, therapeutic_category_id: p.therapeutic_category_id ?? '' })
    setModuleDrafts({})
    setNewModule(emptyModule)
    setPanel({ id: p.id, mode: 'edit' })
  }
  const toggle = (p: ApiProgram, mode: 'preview' | 'edit') => {
    if (panel?.id === p.id && panel.mode === mode) return setPanel(null)
    if (mode === 'edit') return openEdit(p)
    setPanel({ id: p.id, mode })
  }
  const moduleDraft = (m: ApiProgramModule): ModuleDraft =>
    moduleDrafts[m.id] ?? draftOf(m)
  const setModuleDraft = (m: ApiProgramModule, patch: Partial<ModuleDraft>) =>
    setModuleDrafts(all => ({ ...all, [m.id]: { ...moduleDraft(m), ...patch } }))

  const create = () => {
    if (!draft.name.trim() || !draft.description.trim()) return setErr('اسم البرنامج ووصفه مطلوبان.')
    if (!validCategory(draft.therapeutic_category_id)) return setErr('اختر وسمًا علاجيًا فعالًا؛ لا يمكن إنشاء برنامج بوسم legacy_unmapped أو غير فعال.')
    void run(
      () => adminApi.createProgram({
        name: draft.name.trim(),
        description: draft.description.trim(),
        is_core: draft.is_core,
        therapeutic_category_id: draft.therapeutic_category_id,
      }),
      'تم إنشاء البرنامج وحفظه على الخادم.',
      () => { setDraft(emptyProgramDraft); setCreating(false) },
    )
  }
  const saveProgram = (p: ApiProgram) => {
    if (!programDraft.name.trim() || !programDraft.description.trim()) return setErr('اسم البرنامج ووصفه مطلوبان.')
    if (!validCategory(programDraft.therapeutic_category_id)) return setErr('اختر وسمًا علاجيًا فعالًا قبل حفظ البرنامج.')
    void run(
      () => adminApi.updateProgram(p.id, {
        name: programDraft.name.trim(),
        description: programDraft.description.trim(),
        therapeutic_category_id: programDraft.therapeutic_category_id,
      }),
      'تم حفظ بيانات البرنامج على الخادم.',
    )
  }
  const addModule = (p: ApiProgram) => {
    const body = moduleBody(newModule)
    if (typeof body === 'string') return setErr(body)
    void run(
      () => adminApi.createProgramModule(p.id, body),
      'تمت إضافة الوحدة وحفظها على الخادم.',
      () => setNewModule(emptyModule),
    )
  }
  const archive = (p: ApiProgram) => {
    void run(
      () => adminApi.archiveProgram(p.id),
      'تمت أرشفة البرنامج. لم يعد يظهر في الاختيارات الجديدة، وبقي سجل المرضى الحالي مقروءاً.',
      () => { setConfirmArchive(null); setArchivedSession(rows => [...rows.filter(row => row.id !== p.id), p]); setPanel(panel => panel?.id === p.id ? null : panel) },
    )
  }
  const unarchive = (p: ApiProgram) => {
    void run(
      () => adminApi.unarchiveProgram(p.id),
      'تمت استعادة البرنامج من الأرشيف.',
      () => setArchivedSession(rows => rows.filter(row => row.id !== p.id)),
    )
  }

  const saveModule = (p: ApiProgram, m: ApiProgramModule) => {
    const body = moduleBody(moduleDraft(m))
    if (typeof body === 'string') return setErr(body)
    // الحقول الإضافية تُرسل فقط إذا غيّرها المحرر، كي لا يُستبدل ما حفظه غيره ولا تُعاد كتابة قيم لم تُلمس.
    const stored = moduleBody(draftOf(m))
    const changes: Partial<ProgramModuleBody> = typeof stored === 'string' ? body : Object.fromEntries(
      Object.entries(body).filter(([key, value]) =>
        ['title', 'description', 'body'].includes(key) || JSON.stringify(value) !== JSON.stringify(stored[key as keyof ProgramModuleBody])),
    )
    void run(
      () => adminApi.updateProgramModule(p.id, m.id, changes),
      'تم حفظ نص الوحدة على الخادم.',
      () => setModuleDrafts(({ [m.id]: _saved, ...rest }) => rest),
    )
  }
  const remove = ({ program, module }: DeleteTarget) => {
    setConfirmDelete(null)
    if (module) {
      return void run(
        () => adminApi.deleteProgramModule(program.id, module.id),
        'تم حذف الوحدة نهائياً من الخادم.',
        () => setModuleDrafts(({ [module.id]: _deleted, ...rest }) => rest),
        'لا يمكن حذف هذه الوحدة لأن لدى مرضى تقدماً مسجلاً فيها. أرشف البرنامج بدلاً من الحذف ليبقى سجل المرضى مقروءاً.',
      )
    }
    void run(
      () => adminApi.deleteProgram(program.id),
      'تم حذف البرنامج نهائياً من الخادم.',
      () => { setArchivedSession(rows => rows.filter(row => row.id !== program.id)); setPanel(panel => panel?.id === program.id ? null : panel) },
      'لا يمكن حذف هذا البرنامج لأن لدى مرضى تقدماً مسجلاً فيه. استخدم «أرشفة» بدلاً من الحذف ليبقى سجل المرضى مقروءاً.',
    )
  }

  return (
    <>
      <PageHeader
        title="مكتبة البرامج"
        sub={canWrite ? 'البرامج الأساسية (Core) والاختيارية (Optional)' : 'قراءة فقط'}
        action={canWrite ? <Btn onClick={() => { setCreating(v => !v); setErr(null); setNotice(null) }}>+ برنامج جديد</Btn> : undefined}
      />
      {notice && <p role="status" className="mb-3 rounded-xl border border-green-200 bg-green-50 px-4 py-2 text-[13px] text-green-800">{notice}</p>}
      {err && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-[13px] text-red-700">{err}</p>}
      {canWrite && <DataState loading={categoriesLoading} error={categoriesError} hasData={categoryData !== undefined} onRetry={reloadCategories} />}
      {canWrite && archivedPrograms.filter(a => showArchived || archivedSession.some(row => row.id === a.id)).map(a => (
        <div key={a.id} data-archived={a.id} className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-[13px] text-amber-800">
          <span>«{a.name}» مؤرشف: لا يظهر في الاختيارات الجديدة، وسجل المرضى الحالي باقٍ مقروءاً.</span>
          <Btn tone="outline" disabled={saving} className="px-3 py-1.5 text-[12px]" onClick={() => unarchive(a)}>استعادة من الأرشيف</Btn>
        </div>
      ))}
      {canWrite && showArchived && archivedError && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-[13px] text-red-700">تعذّر تحميل قائمة البرامج المؤرشفة من الخادم.</p>}
      {canWrite && showArchived && !archivedError && archivedPrograms.length === 0 && <p className="mb-3 text-[13px] text-[#657381]">لا توجد برامج مؤرشفة.</p>}
      {canWrite && creating && (
        <Card className="mb-4 space-y-3">
          <input aria-label="اسم البرنامج" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="اسم البرنامج" maxLength={120} className={field} />
          <textarea aria-label="وصف البرنامج" value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} placeholder="وصف البرنامج" rows={3} className={field} />
          <CategorySelect value={draft.therapeutic_category_id} categories={categories} onChange={therapeutic_category_id => setDraft({ ...draft, therapeutic_category_id })} />
          <label className="flex items-center gap-2 text-[13px] text-[#657381]">
            <input type="checkbox" checked={draft.is_core} onChange={e => setDraft({ ...draft, is_core: e.target.checked })} /> برنامج أساسي (Core)
          </label>
          <div className="flex gap-2">
            <Btn tone="green" disabled={saving} onClick={create}>حفظ البرنامج</Btn>
            <Btn tone="ghost" onClick={() => setCreating(false)}>إلغاء</Btn>
          </div>
        </Card>
      )}
      <div className="mb-4 flex gap-2 text-[12px]">
        <Badge tone="teal">Core — ثابت لا يُعدّل إلا باعتماد</Badge>
        <Badge tone="purple">Optional — يضبطه المشرف فقط</Badge>
        {canWrite && (
          <Btn tone="ghost" className="mr-auto px-3 py-1.5 text-[12px]" onClick={() => setShowArchived(v => !v)}>
            {showArchived ? 'إخفاء البرامج المؤرشفة' : `عرض البرامج المؤرشفة${archivedData ? ` (${archivedPrograms.length})` : ''}`}
          </Btn>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <DataState loading={loading} error={error} hasData={data !== undefined} empty={data !== undefined && programs.length === 0} onRetry={reload} />
        {programs.map((p) => {
          const modules = p.modules ?? []
          const open = panel?.id === p.id ? panel.mode : null
          return (
            <Card key={p.id}>
              <div data-program={p.id}>
                <div className="flex items-center gap-2">
                  <span className="text-[16px] font-bold text-[#0a0a0a]">{p.name}</span>
                  <Badge tone={p.is_core ? 'teal' : 'purple'}>{p.is_core ? 'أساسي' : 'اختياري'}</Badge>
                </div>
                <div className="mt-1 text-[12px] text-[#657381]">
                  {p.modules_count ?? modules.length} وحدة — الوسم: {entityLabel(programCategory(p, categories))}
                  {isLegacyProgram({ therapeutic_category_id: p.therapeutic_category_id, therapeutic_category: programCategory(p, categories) }) && <Badge tone="amber">legacy_unmapped</Badge>}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Btn tone="ghost" className="px-3 py-1.5 text-[12px]" onClick={() => toggle(p, 'preview')}>معاينة الوحدات</Btn>
                  {canWrite && (
                    <>
                      <Btn tone="outline" className="px-3 py-1.5 text-[12px]" onClick={() => toggle(p, 'edit')}>تحرير</Btn>
                      <Btn tone="danger-soft" disabled={saving} className="px-3 py-1.5 text-[12px]" onClick={() => setConfirmArchive(p)}>أرشفة</Btn>
                      <Btn tone="danger-soft" disabled={saving} className="px-3 py-1.5 text-[12px]" onClick={() => setConfirmDelete({ program: p })}>حذف</Btn>
                    </>
                  )}
                </div>

                {open === 'preview' && (
                  <div data-preview className="mt-4 space-y-3 border-t border-[#ebebeb] pt-4">
                    {p.description && <p className="text-[13px] leading-6 text-[#657381]">{p.description}</p>}
                    {modules.length === 0 && <p className="text-[13px] text-[#657381]">لا توجد وحدات في هذا البرنامج.</p>}
                    {modules.map((m, i) => (
                      <div key={m.id} className="rounded-xl bg-[#f7f9fa] p-3">
                        <div className="text-[14px] font-bold text-[#0a0a0a]">{i + 1}. {m.title}</div>
                        <p className="mt-1 text-[12px] text-[#657381]">{m.description}</p>
                        {m.media_url && <a href={m.media_url} target="_blank" rel="noreferrer" dir="ltr" className="mt-2 block break-all text-[12px] text-[#1d919e] underline">{m.media_url}</a>}
                        {m.body && <p className="mt-2 whitespace-pre-wrap text-[13px] leading-6 text-[#0a0a0a]">{m.body}</p>}
                        {m.exercise && <p className="mt-2 whitespace-pre-wrap text-[12px] leading-6 text-[#657381]">التمرين: {m.exercise}</p>}
                        {m.homework_prompt && <p className="mt-2 whitespace-pre-wrap text-[12px] leading-6 text-[#657381]">الواجب: {m.homework_prompt}</p>}
                        {!!m.tracking_tools?.length && <p className="mt-2 text-[12px] text-[#657381]">أدوات المتابعة: {m.tracking_tools.join('، ')}</p>}
                      </div>
                    ))}
                  </div>
                )}

                {canWrite && open === 'edit' && (
                  <div data-editor className="mt-4 space-y-4 border-t border-[#ebebeb] pt-4">
                    <div className="space-y-2">
                      <input aria-label="اسم البرنامج" value={programDraft.name} onChange={e => setProgramDraft({ ...programDraft, name: e.target.value })} maxLength={120} className={field} />
                      <textarea aria-label="وصف البرنامج" value={programDraft.description} onChange={e => setProgramDraft({ ...programDraft, description: e.target.value })} rows={2} className={field} />
                      <CategorySelect value={programDraft.therapeutic_category_id} categories={categories} onChange={therapeutic_category_id => setProgramDraft({ ...programDraft, therapeutic_category_id })} />
                      <Btn tone="green" disabled={saving} className="px-3 py-1.5 text-[12px]" onClick={() => saveProgram(p)}>حفظ بيانات البرنامج</Btn>
                    </div>
                    {modules.map((m, i) => {
                      const d = moduleDraft(m)
                      return (
                        <div key={m.id} data-module={m.id} className="space-y-2 rounded-xl bg-[#f7f9fa] p-3">
                          <div className="text-[12px] font-bold text-[#657381]">الوحدة {i + 1}</div>
                          <ModuleFields draft={d} suffix="" onChange={patch => setModuleDraft(m, patch)} />
                          <div className="flex flex-wrap gap-2">
                            <Btn tone="green" disabled={saving} className="px-3 py-1.5 text-[12px]" onClick={() => saveModule(p, m)}>حفظ الوحدة</Btn>
                            <Btn tone="danger-soft" disabled={saving} className="px-3 py-1.5 text-[12px]" onClick={() => setConfirmDelete({ program: p, module: m })}>حذف الوحدة</Btn>
                          </div>
                        </div>
                      )
                    })}
                    <div data-new-module className="space-y-2 rounded-xl border border-dashed border-[#cfd8dc] p-3">
                      <div className="text-[12px] font-bold text-[#657381]">وحدة جديدة</div>
                      <ModuleFields draft={newModule} suffix=" الجديدة" onChange={patch => setNewModule(current => ({ ...current, ...patch }))} />
                      <Btn tone="outline" disabled={saving} className="px-3 py-1.5 text-[12px]" onClick={() => addModule(p)}>+ إضافة وحدة</Btn>
                    </div>
                  </div>
                )}
              </div>
            </Card>
          )
        })}
      </div>
      {confirmArchive && (
        <div role="dialog" aria-modal="true" aria-label="تأكيد أرشفة البرنامج" ref={node => { const btns = node?.querySelectorAll<HTMLElement>('button'); btns?.[btns.length - 1]?.focus() }} className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <Card className="max-w-lg space-y-4">
            <h2 className="text-[18px] font-bold">تأكيد أرشفة «{confirmArchive.name}»</h2>
            <p className="text-[14px] leading-7 text-[#657381]">هذه ليست عملية حذف. سيختفي البرنامج من القوائم والاختيارات الجديدة وفق قواعد الخادم، وسيبقى تقدم المرضى الحاليين مقروءاً. يمكن استعادته لاحقاً من «عرض البرامج المؤرشفة».</p>
            <div className="flex gap-2">
              <Btn tone="danger-soft" disabled={saving} onClick={() => archive(confirmArchive)}>تأكيد الأرشفة</Btn>
              <Btn tone="ghost" disabled={saving} onClick={() => setConfirmArchive(null)}>إلغاء</Btn>
            </div>
          </Card>
        </div>
      )}
      {confirmDelete && (
        <div role="dialog" aria-modal="true" aria-label={confirmDelete.module ? 'تأكيد حذف الوحدة' : 'تأكيد حذف البرنامج'} ref={node => { const btns = node?.querySelectorAll<HTMLElement>('button'); btns?.[btns.length - 1]?.focus() }} className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <Card className="max-w-lg space-y-4">
            <h2 className="text-[18px] font-bold">تأكيد حذف «{confirmDelete.module ? confirmDelete.module.title : confirmDelete.program.name}»</h2>
            <p className="text-[14px] leading-7 text-[#657381]">
              {confirmDelete.module
                ? `ستُحذف هذه الوحدة نهائياً من برنامج «${confirmDelete.program.name}» ولا يمكن التراجع. إن كان لدى مرضى تقدم فيها سيرفض الخادم الحذف.`
                : 'سيُحذف البرنامج بكل وحداته نهائياً ولا يمكن التراجع. إن كان لدى مرضى تقدم فيه سيرفض الخادم الحذف وعليك أرشفته بدلاً من ذلك.'}
            </p>
            <div className="flex gap-2">
              <Btn tone="danger-soft" disabled={saving} onClick={() => remove(confirmDelete)}>تأكيد الحذف</Btn>
              <Btn tone="ghost" disabled={saving} onClick={() => setConfirmDelete(null)}>إلغاء</Btn>
            </div>
          </Card>
        </div>
      )}
    </>
  )
}

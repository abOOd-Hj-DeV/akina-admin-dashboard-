// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import type { Role } from '../types'
import type { ApiPackage, ApiProgram, ApiTherapeuticCategory } from '../api/types'
import { installDom, mount } from '../test/dom'

const server = vi.hoisted(() => ({ packages: [] as ApiPackage[], seq: 0 }))
const adminApi = vi.hoisted(() => ({
  packages: vi.fn(), createPackage: vi.fn(), updatePackage: vi.fn(), publishPackage: vi.fn(), unpublishPackage: vi.fn(),
  programs: vi.fn(), therapeuticCategories: vi.fn(),
}))
const auth = vi.hoisted(() => ({ role: 'super_admin' as Role | null }))
vi.mock('../api/admin', () => ({ adminApi }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ role: auth.role }) }))

const clone = () => structuredClone(server.packages)
const category: ApiTherapeuticCategory = { id: 'cat-anxiety', key: 'anxiety', name_ar: 'القلق', is_active: true }
const otherCategory: ApiTherapeuticCategory = { id: 'cat-addiction', key: 'addiction', name_ar: 'الإدمان', is_active: true }
const program: ApiProgram = {
  id: 'prog-anxiety', name: 'برنامج القلق', description: 'برنامج علاجي', is_core: false, modules_count: 0, modules: [],
  therapeutic_category_id: category.id, therapeutic_category: category,
}
const packageFields = {
  program_id: program.id,
  therapeutic_category_id: category.id,
  program: { id: program.id, name: program.name, therapeutic_category_id: category.id, archived_at: null },
  // الخادم يضمّن مرجع الوسم داخل الباقة بلا is_active
  therapeutic_category: { id: category.id, key: category.key, name_ar: category.name_ar } as ApiTherapeuticCategory,
}
const seed = (): ApiPackage[] => [
  { id: 'pkg-published', code: 'published_12', name: 'باقة منشورة', description: 'وصف', price: '100.00', number_of_sessions: 12, duration_days: 30, daily_sessions_quota: 1, is_published: true, published_at: '2026-01-01T00:00:00Z', ...packageFields },
  { id: 'pkg-draft', code: 'draft_8', name: 'مسودة باقة', description: null, price: '180.00', number_of_sessions: 8, duration_days: 60, daily_sessions_quota: 1, is_published: false, published_at: null, ...packageFields },
]

beforeEach(() => {
  vi.resetModules(); vi.stubEnv('VITE_API_URL', ''); vi.stubEnv('VITE_API_MOCK', 'false'); installDom()
  auth.role = 'super_admin'; server.seq = 0; server.packages = seed()
  adminApi.packages.mockReset().mockImplementation(async () => ({ data: clone(), pagination: { current_page: 1, last_page: 1, total: server.packages.length } }))
  adminApi.programs.mockReset().mockImplementation(async () => ({ data: [structuredClone(program)], pagination: { current_page: 1, last_page: 1 } }))
  adminApi.therapeuticCategories.mockReset().mockImplementation(async () => ({ data: [structuredClone(category), structuredClone(otherCategory)] }))
  adminApi.createPackage.mockReset().mockImplementation(async body => {
    const row = { id: `pkg-new-${++server.seq}`, ...body, is_published: false, published_at: null }
    server.packages.push(row); return { message: 'created', package: row }
  })
  adminApi.updatePackage.mockReset().mockImplementation(async (id, body) => {
    const row = server.packages.find(p => p.id === id)!; Object.assign(row, body); return { message: 'updated', package: row }
  })
  adminApi.publishPackage.mockReset().mockImplementation(async id => {
    const row = server.packages.find(p => p.id === id)!; row.is_published = true; row.published_at = '2026-01-02T00:00:00Z'; return { message: 'published', package: row }
  })
  adminApi.unpublishPackage.mockReset().mockImplementation(async id => {
    const row = server.packages.find(p => p.id === id)!; row.is_published = false; return { message: 'hidden', package: row }
  })
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
async function open() {
  const { default: Packages } = await import('./Packages')
  const view = mount(); await view.render(<MemoryRouter><Packages /></MemoryRouter>); await settle(); return view
}
const button = (root: ParentNode, label: string) => [...root.querySelectorAll('button')].find(b => b.textContent?.trim() === label) as HTMLButtonElement | undefined
const click = async (el: HTMLElement | undefined) => { expect(el).toBeTruthy(); await act(async () => { el!.click() }); await settle() }
// jsdom does not implement form activation behavior, so programmatic clicks on
// type=submit buttons never reach onSubmit; fire the submit event the browser
// would have fired instead.
const submit = async (el: HTMLElement | undefined) => {
  expect(el).toBeTruthy()
  const form = el!.closest('form')
  expect(form).toBeTruthy()
  await act(async () => { form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  await settle()
}
const select = async (root: ParentNode, label: string, value: string) => {
  const el = root.querySelector(`[aria-label="${label}"]`) as HTMLSelectElement
  expect(el).toBeTruthy()
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
}
const type = async (root: ParentNode, label: string, value: string) => {
  const el = root.querySelector(`[aria-label="${label}"]`) as HTMLInputElement | HTMLTextAreaElement
  expect(el).toBeTruthy()
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })) })
}
const card = (view: { container: HTMLElement }, id: string) => view.container.querySelector(`[data-package="${id}"]`) as HTMLElement
const fillCreate = async (view: { container: HTMLElement }, overrides: { code?: string; sessions?: string } = {}) => {
  const form = view.container.querySelector('[aria-label="إنشاء باقة"]')!
  await type(form, 'رمز الباقة', overrides.code ?? 'qa_browser_pkg')
  await type(form, 'اسم الباقة', 'باقة QA اصطناعية')
  await type(form, 'وصف الباقة', 'وصف اصطناعي')
  await select(form, 'البرنامج العلاجي', program.id)
  await type(form, 'سعر الباقة', '120')
  await type(form, 'عدد الجلسات', '6')
  await type(form, 'المدة بالأيام', '42')
  await type(form, 'الحصة اليومية', '2')
  if (overrides.sessions !== undefined) await type(form, 'عدد الجلسات', overrides.sessions)
}

it('ينشئ مسودة ثم ينشرها ثم يخفيها، وتبقى الحالة بعد إعادة فتح الشاشة', async () => {
  let view = await open()
  await click(button(view.container, '+ باقة جديدة'))
  await fillCreate(view)
  await submit(button(view.container, 'حفظ الباقة'))
  expect(adminApi.createPackage).toHaveBeenCalledWith({
    code: 'qa_browser_pkg', name: 'باقة QA اصطناعية', description: 'وصف اصطناعي', price: 120,
    program_id: program.id, therapeutic_category_id: category.id,
    number_of_sessions: 6, duration_days: 42, daily_sessions_quota: 2,
  })
  const created = () => card(view, 'pkg-new-1')
  expect(created().textContent).toContain('غير منشورة')

  await click(button(created(), 'نشر'))
  expect(adminApi.publishPackage).toHaveBeenCalledWith('pkg-new-1')
  expect(created().textContent).toContain('منشورة')

  await click(button(created(), 'إخفاء'))
  expect(adminApi.unpublishPackage).toHaveBeenCalledWith('pkg-new-1')
  expect(created().textContent).toContain('غير منشورة')
  await view.unmount()

  view = await open()
  expect(card(view, 'pkg-new-1').textContent).toContain('غير منشورة')
  expect(card(view, 'pkg-new-1').textContent).toContain('باقة QA اصطناعية')
  await view.unmount()
})

it('يقفل شروط الباقة المنشورة ويرسل الاسم والوصف فقط، ويسمح بتعديل الشروط بعد الإخفاء', async () => {
  const view = await open()
  await click(button(card(view, 'pkg-published'), 'تحرير'))
  const locked = card(view, 'pkg-published')
  expect((locked.querySelector('[aria-label="سعر الباقة"]') as HTMLInputElement).disabled).toBe(true)
  await type(locked, 'اسم الباقة', 'اسم معدل')
  await submit(button(locked, 'حفظ التعديل'))
  expect(adminApi.updatePackage).toHaveBeenLastCalledWith('pkg-published', { name: 'اسم معدل', description: 'وصف' })

  await click(button(card(view, 'pkg-draft'), 'تحرير'))
  const draft = card(view, 'pkg-draft')
  expect((draft.querySelector('[aria-label="سعر الباقة"]') as HTMLInputElement).disabled).toBe(false)
  await type(draft, 'سعر الباقة', '190')
  await type(draft, 'عدد الجلسات', '9')
  await submit(button(draft, 'حفظ التعديل'))
  expect(adminApi.updatePackage).toHaveBeenLastCalledWith('pkg-draft', {
    name: 'مسودة باقة', description: null, price: 190,
    program_id: program.id, therapeutic_category_id: category.id,
    number_of_sessions: 9, duration_days: 60, daily_sessions_quota: 1,
  })
  await view.unmount()
})

it('يسمح بإعادة تسمية باقة منشورة حتى لو أُرشف برنامجها، كما يقبل الخادم', async () => {
  adminApi.programs.mockImplementation(async () => ({ data: [], pagination: { current_page: 1, last_page: 1 } }))
  const view = await open()
  await click(button(card(view, 'pkg-published'), 'تحرير'))
  await type(card(view, 'pkg-published'), 'اسم الباقة', 'اسم بعد الأرشفة')
  await submit(button(card(view, 'pkg-published'), 'حفظ التعديل'))
  expect(view.container.querySelector('[role="alert"]')).toBeNull()
  expect(adminApi.updatePackage).toHaveBeenLastCalledWith('pkg-published', { name: 'اسم بعد الأرشفة', description: 'وصف' })
  await view.unmount()
})

it('يرفض الإدخال الناقص محلياً ويعرض فشل الخادم بلا نجاح زائف', async () => {
  const { ApiError } = await import('../api/client')
  const view = await open()
  await click(button(view.container, '+ باقة جديدة'))
  await submit(button(view.container, 'حفظ الباقة'))
  expect(adminApi.createPackage).not.toHaveBeenCalled()
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('رمز الباقة')

  await fillCreate(view)
  adminApi.createPackage.mockRejectedValueOnce(new ApiError(409, 'A package with this code already exists.'))
  await submit(button(view.container, 'حفظ الباقة'))
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('already exists')
  expect(view.container.querySelector('[role="status"]')).toBeNull()
  expect(server.packages).toHaveLength(2)
  await view.unmount()
})

it('AT-01 ينشئ باقة برنامج فقط sessions=0 وينشرها بوصفها program-only', async () => {
  const view = await open()
  await click(button(view.container, '+ باقة جديدة'))
  await fillCreate(view, { code: 'at01_zero', sessions: '0' })
  await submit(button(view.container, 'حفظ الباقة'))

  expect(adminApi.createPackage).toHaveBeenCalledWith(expect.objectContaining({
    program_id: program.id,
    therapeutic_category_id: category.id,
    number_of_sessions: 0,
    daily_sessions_quota: null,
  }))
  const created = card(view, 'pkg-new-1')
  expect(created.textContent).toContain('برنامج فقط')
  await click(button(created, 'نشر'))
  expect(adminApi.publishPackage).toHaveBeenCalledWith('pkg-new-1')
  expect(card(view, 'pkg-new-1').textContent).toContain('منشورة')
  expect(card(view, 'pkg-new-1').textContent).not.toContain('غير قابلة للشراء')
  await view.unmount()
})

it('AT-02 يمنع عدم تطابق وسم الباقة مع وسم البرنامج قبل إرسال الطلب', async () => {
  const view = await open()
  await click(button(view.container, '+ باقة جديدة'))
  await fillCreate(view, { code: 'at02_mismatch' })
  const form = view.container.querySelector('[aria-label="إنشاء باقة"]')!
  expect((form.querySelector(`option[value="${otherCategory.id}"]`) as HTMLOptionElement).disabled).toBe(true)
  await select(form, 'وسم الباقة العلاجي', otherCategory.id)
  await submit(button(view.container, 'حفظ الباقة'))

  expect(adminApi.createPackage).not.toHaveBeenCalled()
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('وسم الباقة يجب أن يطابق وسم البرنامج')
  expect(server.packages).toHaveLength(2)
  await view.unmount()
})

it('AT-03 يمنع تكرار نفس البرنامج مع نفس عدد الجلسات قبل الإنشاء', async () => {
  const view = await open()
  await click(button(view.container, '+ باقة جديدة'))
  await fillCreate(view, { code: 'at03_duplicate', sessions: '12' })
  await submit(button(view.container, 'حفظ الباقة'))

  expect(adminApi.createPackage).not.toHaveBeenCalled()
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('نفس البرنامج ونفس عدد الجلسات')
  expect(server.packages).toHaveLength(2)
  await view.unmount()
})

it('AT-04 يقبل باقات 0/1/2/4 جلسات لنفس البرنامج لأن أعدادها مختلفة', async () => {
  const view = await open()
  for (const [index, sessions] of [0, 1, 2, 4].entries()) {
    await click(button(view.container, '+ باقة جديدة'))
    await fillCreate(view, { code: `at04_${sessions}`, sessions: String(sessions) })
    await submit(button(view.container, 'حفظ الباقة'))
    expect(server.packages).toHaveLength(3 + index)
  }

  expect(adminApi.createPackage).toHaveBeenCalledTimes(4)
  const created = server.packages.slice(2)
  expect(created.map(item => item.number_of_sessions)).toEqual([0, 1, 2, 4])
  expect(created.every(item => item.program_id === program.id && item.therapeutic_category_id === category.id)).toBe(true)
  expect(created[0].daily_sessions_quota).toBeNull()
  await view.unmount()
})

it('يعرض الباقة legacy_unmapped كغير قابلة للشراء ويعطّل نشرها', async () => {
  server.packages.push({
    id: 'pkg-legacy', code: 'legacy_placeholder', name: 'باقة قديمة بلا برنامج', description: null, price: '50.00',
    program_id: '', therapeutic_category_id: '', program: null, therapeutic_category: null,
    number_of_sessions: 0, duration_days: 30, daily_sessions_quota: null, is_published: false, published_at: null,
  })
  const view = await open()
  const legacy = card(view, 'pkg-legacy')

  expect(legacy.textContent).toContain('legacy_unmapped')
  expect(legacy.textContent).toContain('غير قابلة للشراء')
  expect(legacy.textContent).toContain('برنامج فقط')
  expect((button(legacy, 'نشر') as HTMLButtonElement).disabled).toBe(true)
  expect(view.container.textContent).toContain('legacy/غير قابلة للشراء: 1')
  await view.unmount()
})

it('يقتصر ظهور الشاشة وكتابتها على الأدوار التي يسمح لها الخادم', async () => {
  const { access, canView, NAV } = await import('../auth/permissions')
  for (const role of ['super_admin', 'admin', 'clinical_supervisor'] as Role[]) {
    expect(access(role, 'packages').level).toBe('full')
    expect(canView(role, 'packages')).toBe(true)
  }
  for (const role of ['finance_partner', 'support_agent', 'content_manager'] as Role[]) {
    expect(access(role, 'packages').level).toBe('denied')
    expect(canView(role, 'packages')).toBe(false)
  }
  expect(NAV.some(item => item.screen === 'packages' && item.label === 'باقات الاشتراك')).toBe(true)
})

it('ينشر باقة يضمّن الخادم وسمها بلا is_active اعتماداً على قائمة الأوسمة', async () => {
  const view = await open()
  const draft = () => card(view, 'pkg-draft')
  expect(button(draft(), 'نشر')!.disabled).toBe(false)
  await click(button(draft(), 'نشر'))
  expect(adminApi.publishPackage).toHaveBeenCalledWith('pkg-draft')
  await view.unmount()
})

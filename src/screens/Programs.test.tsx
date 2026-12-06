// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import type { Role } from '../types'
import type { ApiProgram, ApiTherapeuticCategory } from '../api/types'
import { installDom, mount } from '../test/dom'

/** خادم اصطناعي في الذاكرة: الشاشة تُختبر عبر adminApi نفسه، لا عبر بيانات mock */
const server = vi.hoisted(() => ({ programs: [] as ApiProgram[], archived: [] as ApiProgram[], seq: 0 }))
const adminApi = vi.hoisted(() => ({
  programs: vi.fn(),
  createProgram: vi.fn(),
  updateProgram: vi.fn(),
  archiveProgram: vi.fn(),
  unarchiveProgram: vi.fn(),
  deleteProgram: vi.fn(),
  deleteProgramModule: vi.fn(),
  createProgramModule: vi.fn(),
  updateProgramModule: vi.fn(),
  therapeuticCategories: vi.fn(),
}))
const auth = vi.hoisted(() => ({ role: 'super_admin' as Role | null }))

vi.mock('../api/admin', () => ({ adminApi }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ role: auth.role }) }))

const snapshot = () => structuredClone(server.programs)
const category: ApiTherapeuticCategory = { id: 'cat-1', key: 'anxiety', name_ar: 'القلق', is_active: true }
const seed = (): ApiProgram[] => [
  {
    id: 'prog-a', name: 'برنامج أ', description: 'وصف أ', is_core: true, modules_count: 1,
    therapeutic_category_id: category.id, therapeutic_category: category,
    modules: [{ id: 'mod-a1', program_id: 'prog-a', title: 'وحدة أ١', description: 'وصف', content_type: 'text', body: 'نص أصلي', order: 0 }],
  },
  { id: 'prog-b', name: 'برنامج ب', description: 'وصف ب', is_core: false, modules_count: 0, modules: [], therapeutic_category_id: category.id, therapeutic_category: category },
]

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', '')
  vi.stubEnv('VITE_API_MOCK', 'false')
  installDom()
  auth.role = 'super_admin'
  server.programs = seed()
  server.archived = []
  server.seq = 0
  adminApi.programs.mockReset().mockImplementation(async (f?: { archived?: boolean }) => ({ data: f?.archived ? structuredClone(server.archived) : snapshot(), pagination: { current_page: 1, last_page: 1 } }))
  adminApi.therapeuticCategories.mockReset().mockImplementation(async () => ({ data: [category] }))
  adminApi.createProgram.mockReset().mockImplementation(async (body) => {
    const program = { id: `prog-new-${++server.seq}`, ...body, modules_count: 0, modules: [] }
    server.programs.push(program)
    return { message: 'ok', program }
  })
  adminApi.updateProgram.mockReset().mockImplementation(async (id, body) => {
    const program = server.programs.find(p => p.id === id)!
    Object.assign(program, body)
    return { message: 'ok', program }
  })
  adminApi.createProgramModule.mockReset().mockImplementation(async (programId, body) => {
    const program = server.programs.find(p => p.id === programId)!
    const module = { id: `mod-new-${++server.seq}`, program_id: programId, order: program.modules!.length, ...body }
    program.modules!.push(module)
    program.modules_count = program.modules!.length
    return { message: 'ok', module }
  })
  adminApi.updateProgramModule.mockReset().mockImplementation(async (programId, moduleId, body) => {
    const module = server.programs.find(p => p.id === programId)!.modules!.find(m => m.id === moduleId)!
    Object.assign(module, body)
    return { message: 'ok', module }
  })
  adminApi.archiveProgram.mockReset().mockImplementation(async id => {
    const index = server.programs.findIndex(p => p.id === id)
    const program = server.programs[index]
    server.programs.splice(index, 1)
    const archived = { ...program, archived_at: '2026-01-02T00:00:00Z' }
    server.archived.push(archived)
    return { message: 'archived', program: archived }
  })
  adminApi.deleteProgram.mockReset().mockImplementation(async id => {
    server.programs = server.programs.filter(p => p.id !== id)
    return { message: 'Program deleted.' }
  })
  adminApi.deleteProgramModule.mockReset().mockImplementation(async (programId, moduleId) => {
    const program = server.programs.find(p => p.id === programId)!
    program.modules = program.modules!.filter(m => m.id !== moduleId)
    program.modules_count = program.modules.length
    return { message: 'Module deleted.' }
  })
  adminApi.unarchiveProgram.mockReset().mockImplementation(async id => {
    const program = { ...server.archived.find(p => p.id === id)!, archived_at: null }
    server.archived = server.archived.filter(p => p.id !== id)
    server.programs.push(program)
    return { message: 'restored', program }
  })
})

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

async function open() {
  const { default: Programs } = await import('./Programs')
  const view = mount()
  await view.render(<MemoryRouter><Programs /></MemoryRouter>)
  await settle()
  return view
}
const button = (root: ParentNode, label: string) =>
  [...root.querySelectorAll('button')].find(b => b.textContent?.trim() === label) as HTMLButtonElement | undefined
const click = async (el: HTMLElement | undefined) => {
  expect(el).toBeTruthy()
  await act(async () => { el!.click() })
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
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const card = (view: { container: HTMLElement }, id: string) => view.container.querySelector(`[data-program="${id}"]`) as HTMLElement

it('السوبر ينشئ برنامجاً ويضيف وحدة ويعاينه، والمشرف يعدّل نص الوحدة ويظهر بعد إعادة الفتح', async () => {
  let view = await open()
  await click(button(view.container, '+ برنامج جديد'))
  await type(view.container, 'اسم البرنامج', 'برنامج اصطناعي')
  await type(view.container, 'وصف البرنامج', 'وصف اصطناعي')
  await select(view.container, 'الوسم العلاجي', category.id)
  await click(button(view.container, 'حفظ البرنامج'))

  expect(adminApi.createProgram).toHaveBeenCalledTimes(1)
  expect(adminApi.createProgram).toHaveBeenCalledWith({ name: 'برنامج اصطناعي', description: 'وصف اصطناعي', is_core: false, therapeutic_category_id: category.id })
  expect(view.container.querySelector('[role="status"]')?.textContent).toContain('تم إنشاء البرنامج')
  expect(server.programs).toHaveLength(3)

  const created = card(view, 'prog-new-1')
  await click(button(created, 'تحرير'))
  await type(created, 'عنوان الوحدة الجديدة', 'وحدة ١')
  await type(created, 'وصف الوحدة الجديدة', 'وصف الوحدة')
  await type(created, 'نص الوحدة الجديدة', 'النص الأول')
  await click(button(created, '+ إضافة وحدة'))
  expect(adminApi.createProgramModule).toHaveBeenCalledTimes(1)
  expect(adminApi.createProgramModule).toHaveBeenCalledWith('prog-new-1', {
    title: 'وحدة ١', description: 'وصف الوحدة', content_type: 'text', body: 'النص الأول',
    media_url: null, exercise: null, homework_prompt: null, tracking_tools: [], is_hideable: false,
  })

  // المعاينة للقراءة فقط: لا حقول ولا أزرار حفظ.
  await click(button(card(view, 'prog-new-1'), 'معاينة الوحدات'))
  const preview = card(view, 'prog-new-1').querySelector('[data-preview]') as HTMLElement
  expect(preview.textContent).toContain('النص الأول')
  expect(preview.querySelectorAll('input, textarea, button')).toHaveLength(0)
  await view.unmount()

  // المشرف السريري يعدّل نص الوحدة.
  auth.role = 'clinical_supervisor'
  view = await open()
  await click(button(card(view, 'prog-new-1'), 'تحرير'))
  await type(card(view, 'prog-new-1'), 'نص الوحدة', 'النص المعدّل')
  await click(button(card(view, 'prog-new-1'), 'حفظ الوحدة'))
  expect(adminApi.updateProgramModule).toHaveBeenCalledTimes(1)
  expect(adminApi.updateProgramModule).toHaveBeenCalledWith('prog-new-1', 'mod-new-2', {
    title: 'وحدة ١', description: 'وصف الوحدة', content_type: 'text', body: 'النص المعدّل',
    media_url: null, exercise: null, homework_prompt: null, tracking_tools: [], order: 0, is_hideable: false,
  })
  expect(view.container.querySelector('[role="status"]')?.textContent).toContain('تم حفظ نص الوحدة')
  await view.unmount()

  // إعادة فتح اللوحة: النص الجديد في البرنامج الصحيح فقط، ومطابق للخادم، دون صف مكرر.
  view = await open()
  await click(button(card(view, 'prog-new-1'), 'معاينة الوحدات'))
  expect(card(view, 'prog-new-1').textContent).toContain('النص المعدّل')
  expect(card(view, 'prog-new-1').textContent).not.toContain('النص الأول')
  expect(card(view, 'prog-a').textContent).not.toContain('النص المعدّل')
  expect(view.container.querySelectorAll('[data-program]')).toHaveLength(3)
  expect(server.programs.find(p => p.id === 'prog-new-1')!.modules).toHaveLength(1)
  expect(server.programs.find(p => p.id === 'prog-a')!.modules![0].body).toBe('نص أصلي')
  expect(adminApi.archiveProgram).not.toHaveBeenCalled()
  await view.unmount()
})

it('يعرض سبب رفض الخادم ولا يدّعي الحفظ', async () => {
  const { ApiError } = await import('../api/client')
  adminApi.updateProgramModule.mockRejectedValueOnce(new ApiError(403, 'This action is unauthorized.'))
  adminApi.createProgram.mockRejectedValueOnce(new ApiError(422, 'invalid', { name: ['حقل الاسم طويل جداً.'] }))
  const view = await open()

  await click(button(card(view, 'prog-a'), 'تحرير'))
  await type(card(view, 'prog-a'), 'نص الوحدة', 'محاولة')
  await click(button(card(view, 'prog-a'), 'حفظ الوحدة'))
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('رفض الخادم العملية')
  expect(view.container.querySelector('[role="status"]')).toBeNull()
  expect(server.programs[0].modules![0].body).toBe('نص أصلي')

  await click(button(view.container, '+ برنامج جديد'))
  await type(view.container, 'اسم البرنامج', 'س')
  await type(view.container, 'وصف البرنامج', 'ص')
  await select(view.container, 'الوسم العلاجي', category.id)
  await click(button(view.container, 'حفظ البرنامج'))
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('حقل الاسم طويل جداً.')
  expect(server.programs).toHaveLength(2)
  await view.unmount()
})

it('يمنع إنشاء برنامج بلا وسم علاجي فعال قبل إرسال الطلب', async () => {
  const view = await open()
  await click(button(view.container, '+ برنامج جديد'))
  await type(view.container, 'اسم البرنامج', 'برنامج بلا وسم')
  await type(view.container, 'وصف البرنامج', 'وصف')
  await click(button(view.container, 'حفظ البرنامج'))

  expect(adminApi.createProgram).not.toHaveBeenCalled()
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('اختر وسمًا علاجيًا فعالًا')
  expect(server.programs).toHaveLength(2)
  await view.unmount()
})

it('لا يرسل طلباً ناقصاً ولا يكرر الإنشاء عند النقر المزدوج', async () => {
  let release!: () => void
  adminApi.createProgram.mockImplementationOnce(() => new Promise(resolve => {
    release = () => resolve({ message: 'ok', program: {} })
  }))
  const view = await open()
  await click(button(view.container, '+ برنامج جديد'))
  await click(button(view.container, 'حفظ البرنامج'))
  expect(adminApi.createProgram).not.toHaveBeenCalled()
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('مطلوبان')

  await type(view.container, 'اسم البرنامج', 'برنامج')
  await type(view.container, 'وصف البرنامج', 'وصف')
  await select(view.container, 'الوسم العلاجي', category.id)
  const save = button(view.container, 'حفظ البرنامج')!
  await click(save)
  expect(save.disabled).toBe(true)
  await click(save)
  expect(adminApi.createProgram).toHaveBeenCalledTimes(1)
  await act(async () => { release() })
  await view.unmount()
})

it.each(['admin'] as Role[])('حساب القراءة (%s) يعاين فقط ولا يرى أدوات كتابة', async (role) => {
  auth.role = role
  const view = await open()
  expect(view.container.textContent).toContain('قراءة فقط')
  for (const label of ['+ برنامج جديد', 'تحرير', 'حفظ الوحدة', '+ إضافة وحدة', 'أرشفة', 'حذف', 'حذف الوحدة', 'عرض البرامج المؤرشفة (0)']) {
    expect(button(view.container, label)).toBeUndefined()
  }
  await click(button(card(view, 'prog-a'), 'معاينة الوحدات'))
  expect(card(view, 'prog-a').textContent).toContain('نص أصلي')
  expect(view.container.querySelectorAll('input, textarea')).toHaveLength(0)
  expect(view.container.querySelector('[data-editor]')).toBeNull()
  expect(adminApi.programs).not.toHaveBeenCalledWith(expect.objectContaining({ archived: true }))
  await view.unmount()
})

it('يطلب تأكيداً ثم يؤرشف عبر POST فقط ويخفي البرنامج مع إتاحة استعادة الجلسة', async () => {
  const view = await open()
  await click(button(card(view, 'prog-a'), 'أرشفة'))
  expect(view.container.querySelector('[role="dialog"]')?.textContent).toContain('ليست عملية حذف')
  expect(adminApi.archiveProgram).not.toHaveBeenCalled()
  await click(button(view.container, 'إلغاء'))
  expect(card(view, 'prog-a')).toBeTruthy()

  await click(button(card(view, 'prog-a'), 'أرشفة'))
  await click(button(view.container, 'تأكيد الأرشفة'))
  expect(adminApi.archiveProgram).toHaveBeenCalledWith('prog-a')
  expect(view.container.querySelector('[data-program="prog-a"]')).toBeNull()
  expect(view.container.textContent).toContain('استعادة من الأرشيف')

  await click(button(view.container, 'استعادة من الأرشيف'))
  expect(adminApi.unarchiveProgram).toHaveBeenCalledWith('prog-a')
  expect(card(view, 'prog-a')).toBeTruthy()
  expect(view.container.textContent).not.toContain('استعادة من الأرشيف')
  await view.unmount()
})

it('لا يدّعي نجاح الأرشفة عند رفض الخادم ولا يزيل البرنامج', async () => {
  const { ApiError } = await import('../api/client')
  adminApi.archiveProgram.mockRejectedValueOnce(new ApiError(403, 'This action is unauthorized.'))
  const view = await open()
  await click(button(card(view, 'prog-a'), 'أرشفة'))
  await click(button(view.container, 'تأكيد الأرشفة'))
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('رفض الخادم العملية')
  expect(view.container.querySelector('[role="status"]')).toBeNull()
  expect(card(view, 'prog-a')).toBeTruthy()
  await view.unmount()
})

const check = async (root: ParentNode, label: string) => {
  const el = root.querySelector(`[aria-label="${label}"]`) as HTMLInputElement
  expect(el).toBeTruthy()
  await act(async () => { el.click() })
}

it('نموذج الوحدة يرسل النوع والرابط والتمرين والواجب وأدوات المتابعة والترتيب وقابلية الإخفاء عند الإنشاء والتعديل', async () => {
  const view = await open()
  const b = () => card(view, 'prog-b')
  await click(button(b(), 'تحرير'))
  await type(b(), 'عنوان الوحدة الجديدة', 'وحدة فيديو')
  await type(b(), 'وصف الوحدة الجديدة', 'وصف')
  await select(b(), 'نوع محتوى الوحدة الجديدة', 'video')

  // الفيديو بلا رابط أو برابط غير صالح لا يُرسل.
  await click(button(b(), '+ إضافة وحدة'))
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('رابط الفيديو مطلوب')
  await type(b(), 'رابط فيديو الوحدة الجديدة', 'ليس رابطاً')
  await click(button(b(), '+ إضافة وحدة'))
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('رابط الفيديو غير صالح')
  expect(adminApi.createProgramModule).not.toHaveBeenCalled()

  await type(b(), 'رابط فيديو الوحدة الجديدة', 'https://cdn.example.test/v.mp4')
  await type(b(), 'تمرين الوحدة الجديدة', 'تنفس عميق')
  await type(b(), 'واجب الوحدة الجديدة', 'ماذا لاحظت؟')
  await type(b(), 'أدوات متابعة الوحدة الجديدة', 'mood_log\nsleep_log, journal')
  await type(b(), 'ترتيب الوحدة الجديدة', '3')
  await check(b(), 'إخفاء الوحدة الجديدة')
  await click(button(b(), '+ إضافة وحدة'))
  expect(adminApi.createProgramModule).toHaveBeenCalledTimes(1)
  expect(adminApi.createProgramModule).toHaveBeenCalledWith('prog-b', {
    title: 'وحدة فيديو', description: 'وصف', content_type: 'video', body: '',
    media_url: 'https://cdn.example.test/v.mp4', exercise: 'تنفس عميق', homework_prompt: 'ماذا لاحظت؟',
    tracking_tools: ['mood_log', 'sleep_log', 'journal'], order: 3, is_hideable: true,
  })

  // التعديل يعبّئ الحقول من الخادم ويرسل الحقول الجديدة.
  const module = b().querySelector('[data-module="mod-new-1"]') as HTMLElement
  expect((module.querySelector('[aria-label="رابط فيديو الوحدة"]') as HTMLInputElement).value).toBe('https://cdn.example.test/v.mp4')
  expect((module.querySelector('[aria-label="إخفاء الوحدة"]') as HTMLInputElement).checked).toBe(true)
  await select(module, 'نوع محتوى الوحدة', 'text')
  await type(module, 'رابط فيديو الوحدة', '')
  await type(module, 'ترتيب الوحدة', '2000')
  await click(button(module, 'حفظ الوحدة'))
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('بين 0 و1000')
  expect(adminApi.updateProgramModule).not.toHaveBeenCalled()
  await type(module, 'ترتيب الوحدة', '5')
  await click(button(module, 'حفظ الوحدة'))
  expect(adminApi.updateProgramModule).toHaveBeenCalledWith('prog-b', 'mod-new-1', {
    title: 'وحدة فيديو', description: 'وصف', content_type: 'text', body: '',
    media_url: null, exercise: 'تنفس عميق', homework_prompt: 'ماذا لاحظت؟',
    tracking_tools: ['mood_log', 'sleep_log', 'journal'], order: 5, is_hideable: true,
  })
  await view.unmount()
})

it('حذف البرنامج والوحدة يتطلب تأكيداً، وعند 409 يطلب الأرشفة بدلاً من الحذف', async () => {
  const { ApiError } = await import('../api/client')
  const view = await open()

  await click(button(card(view, 'prog-b'), 'حذف'))
  expect(view.container.querySelector('[role="dialog"]')?.textContent).toContain('نهائياً')
  expect(adminApi.deleteProgram).not.toHaveBeenCalled()
  await click(button(view.container, 'إلغاء'))
  expect(adminApi.deleteProgram).not.toHaveBeenCalled()

  await click(button(card(view, 'prog-b'), 'حذف'))
  await click(button(view.container, 'تأكيد الحذف'))
  expect(adminApi.deleteProgram).toHaveBeenCalledWith('prog-b')
  expect(view.container.querySelector('[data-program="prog-b"]')).toBeNull()
  expect(view.container.querySelector('[role="status"]')?.textContent).toContain('تم حذف البرنامج')

  adminApi.deleteProgram.mockRejectedValueOnce(new ApiError(409, 'Patients have progress in this program; it cannot be deleted.'))
  await click(button(card(view, 'prog-a'), 'حذف'))
  await click(button(view.container, 'تأكيد الحذف'))
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('استخدم «أرشفة» بدلاً من الحذف')
  expect(view.container.querySelector('[role="status"]')).toBeNull()
  expect(view.container.querySelector('[role="dialog"]')).toBeNull()
  expect(card(view, 'prog-a')).toBeTruthy()

  await click(button(card(view, 'prog-a'), 'تحرير'))
  adminApi.deleteProgramModule.mockRejectedValueOnce(new ApiError(409, 'Patients have progress in this module; it cannot be deleted.'))
  await click(button(card(view, 'prog-a'), 'حذف الوحدة'))
  expect(adminApi.deleteProgramModule).not.toHaveBeenCalled()
  await click(button(view.container, 'تأكيد الحذف'))
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('أرشف البرنامج بدلاً من الحذف')
  expect(card(view, 'prog-a').querySelector('[data-module="mod-a1"]')).toBeTruthy()

  await click(button(card(view, 'prog-a'), 'حذف الوحدة'))
  await click(button(view.container, 'تأكيد الحذف'))
  expect(adminApi.deleteProgramModule).toHaveBeenLastCalledWith('prog-a', 'mod-a1')
  expect(card(view, 'prog-a').querySelector('[data-module="mod-a1"]')).toBeNull()
  expect(server.programs[0].modules).toHaveLength(0)
  await view.unmount()
})

it('يعرض البرامج المؤرشفة من الخادم بعد إعادة التحميل ويستعيدها', async () => {
  server.archived = [{ id: 'prog-old', name: 'برنامج قديم', description: '', is_core: false, modules_count: 0, modules: [], therapeutic_category_id: category.id, therapeutic_category: category, archived_at: '2026-01-01T00:00:00Z' }]
  const view = await open()
  expect(adminApi.programs).toHaveBeenCalledWith({ page: 1, archived: true })
  expect(view.container.querySelector('[data-archived]')).toBeNull()

  await click(button(view.container, 'عرض البرامج المؤرشفة (1)'))
  expect(view.container.querySelector('[data-archived="prog-old"]')?.textContent).toContain('برنامج قديم')
  await click(button(view.container, 'استعادة من الأرشيف'))
  expect(adminApi.unarchiveProgram).toHaveBeenCalledWith('prog-old')
  expect(card(view, 'prog-old')).toBeTruthy()
  expect(view.container.querySelector('[data-archived]')).toBeNull()
  expect(view.container.textContent).toContain('لا توجد برامج مؤرشفة')
  await view.unmount()
})

it('لا يعرض برنامجاً غير مؤرشف كمؤرشف إن تجاهل الخادم فلتر archived', async () => {
  adminApi.programs.mockImplementation(async () => ({ data: snapshot(), pagination: { current_page: 1, last_page: 1 } }))
  const view = await open()
  await click(button(view.container, 'عرض البرامج المؤرشفة (0)'))
  expect(view.container.querySelector('[data-archived]')).toBeNull()
  await view.unmount()
})

it('مدير المحتوى لا يملك صلاحية البرامج في المصفوفة', async () => {
  const { access, canView } = await import('../auth/permissions')
  expect(access('content_manager', 'programs').level).toBe('denied')
  expect(canView('content_manager', 'programs')).toBe(false)
  expect(access('admin', 'programs').level).toBe('read')
})

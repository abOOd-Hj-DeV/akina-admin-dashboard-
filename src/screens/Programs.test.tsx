// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import type { Role } from '../types'
import type { ApiProgram } from '../api/types'
import { installDom, mount } from '../test/dom'

/** خادم اصطناعي في الذاكرة: الشاشة تُختبر عبر adminApi نفسه، لا عبر بيانات mock */
const server = vi.hoisted(() => ({ programs: [] as ApiProgram[], seq: 0 }))
const adminApi = vi.hoisted(() => ({
  programs: vi.fn(),
  createProgram: vi.fn(),
  updateProgram: vi.fn(),
  deleteProgram: vi.fn(),
  createProgramModule: vi.fn(),
  updateProgramModule: vi.fn(),
}))
const auth = vi.hoisted(() => ({ role: 'super_admin' as Role | null }))

vi.mock('../api/admin', () => ({ adminApi }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ role: auth.role }) }))

const snapshot = () => structuredClone(server.programs)
const seed = (): ApiProgram[] => [
  {
    id: 'prog-a', name: 'برنامج أ', description: 'وصف أ', is_core: true, modules_count: 1,
    modules: [{ id: 'mod-a1', program_id: 'prog-a', title: 'وحدة أ١', description: 'وصف', content_type: 'text', body: 'نص أصلي', order: 0 }],
  },
  { id: 'prog-b', name: 'برنامج ب', description: 'وصف ب', is_core: false, modules_count: 0, modules: [] },
]

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', '')
  vi.stubEnv('VITE_API_MOCK', 'false')
  installDom()
  auth.role = 'super_admin'
  server.programs = seed()
  server.seq = 0
  adminApi.programs.mockReset().mockImplementation(async () => ({ data: snapshot(), pagination: { current_page: 1, last_page: 1 } }))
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
  adminApi.deleteProgram.mockReset()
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
  await click(button(view.container, 'حفظ البرنامج'))

  expect(adminApi.createProgram).toHaveBeenCalledTimes(1)
  expect(adminApi.createProgram).toHaveBeenCalledWith({ name: 'برنامج اصطناعي', description: 'وصف اصطناعي', is_core: false })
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
    title: 'وحدة ١', description: 'وصف الوحدة', body: 'النص المعدّل',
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
  expect(adminApi.deleteProgram).not.toHaveBeenCalled()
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
  await click(button(view.container, 'حفظ البرنامج'))
  expect(view.container.querySelector('[role="alert"]')?.textContent).toContain('حقل الاسم طويل جداً.')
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
  for (const label of ['+ برنامج جديد', 'تحرير', 'حفظ الوحدة', '+ إضافة وحدة', 'أرشفة (غير متاحة)']) {
    expect(button(view.container, label)).toBeUndefined()
  }
  await click(button(card(view, 'prog-a'), 'معاينة الوحدات'))
  expect(card(view, 'prog-a').textContent).toContain('نص أصلي')
  expect(view.container.querySelectorAll('input, textarea')).toHaveLength(0)
  expect(view.container.querySelector('[data-editor]')).toBeNull()
  await view.unmount()
})

it('الأرشفة معطّلة بوضوح ولا تستدعي الحذف', async () => {
  const view = await open()
  const archive = button(card(view, 'prog-a'), 'أرشفة (غير متاحة)')!
  expect(archive.disabled).toBe(true)
  expect(archive.parentElement?.getAttribute('title')).toContain('لا توجد سياسة أرشفة معتمدة')
  await click(archive)
  expect(adminApi.deleteProgram).not.toHaveBeenCalled()
  expect(button(view.container, 'نشر')).toBeUndefined()
  await view.unmount()
})

it('مدير المحتوى لا يملك صلاحية البرامج في المصفوفة', async () => {
  const { access, canView } = await import('../auth/permissions')
  expect(access('content_manager', 'programs').level).toBe('denied')
  expect(canView('content_manager', 'programs')).toBe(false)
  expect(access('admin', 'programs').level).toBe('read')
})

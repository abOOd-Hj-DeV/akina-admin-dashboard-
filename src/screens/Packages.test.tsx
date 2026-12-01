// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import type { Role } from '../types'
import type { ApiPackage } from '../api/types'
import { installDom, mount } from '../test/dom'

const server = vi.hoisted(() => ({ packages: [] as ApiPackage[], seq: 0 }))
const adminApi = vi.hoisted(() => ({
  packages: vi.fn(), createPackage: vi.fn(), updatePackage: vi.fn(), publishPackage: vi.fn(), unpublishPackage: vi.fn(),
}))
const auth = vi.hoisted(() => ({ role: 'super_admin' as Role | null }))
vi.mock('../api/admin', () => ({ adminApi }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ role: auth.role }) }))

const clone = () => structuredClone(server.packages)
const seed = (): ApiPackage[] => [
  { id: 'pkg-published', code: 'published_4', name: 'باقة منشورة', description: 'وصف', price: '100.00', number_of_sessions: 4, duration_days: 30, daily_sessions_quota: 1, is_published: true, published_at: '2026-01-01T00:00:00Z' },
  { id: 'pkg-draft', code: 'draft_8', name: 'مسودة باقة', description: null, price: '180.00', number_of_sessions: 8, duration_days: 60, daily_sessions_quota: 1, is_published: false, published_at: null },
]

beforeEach(() => {
  vi.resetModules(); vi.stubEnv('VITE_API_URL', ''); vi.stubEnv('VITE_API_MOCK', 'false'); installDom()
  auth.role = 'super_admin'; server.seq = 0; server.packages = seed()
  adminApi.packages.mockReset().mockImplementation(async () => ({ data: clone(), pagination: { current_page: 1, last_page: 1, total: server.packages.length } }))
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
const type = async (root: ParentNode, label: string, value: string) => {
  const el = root.querySelector(`[aria-label="${label}"]`) as HTMLInputElement | HTMLTextAreaElement
  expect(el).toBeTruthy()
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })) })
}
const card = (view: { container: HTMLElement }, id: string) => view.container.querySelector(`[data-package="${id}"]`) as HTMLElement
const fillCreate = async (view: { container: HTMLElement }) => {
  const form = view.container.querySelector('[aria-label="إنشاء باقة"]')!
  await type(form, 'رمز الباقة', 'qa_browser_pkg')
  await type(form, 'اسم الباقة', 'باقة QA اصطناعية')
  await type(form, 'وصف الباقة', 'وصف اصطناعي')
  await type(form, 'سعر الباقة', '120')
  await type(form, 'عدد الجلسات', '6')
  await type(form, 'المدة بالأيام', '42')
  await type(form, 'الحصة اليومية', '2')
}

it('ينشئ مسودة ثم ينشرها ثم يخفيها، وتبقى الحالة بعد إعادة فتح الشاشة', async () => {
  let view = await open()
  await click(button(view.container, '+ باقة جديدة'))
  await fillCreate(view)
  await submit(button(view.container, 'حفظ الباقة'))
  expect(adminApi.createPackage).toHaveBeenCalledWith({ code: 'qa_browser_pkg', name: 'باقة QA اصطناعية', description: 'وصف اصطناعي', price: 120, number_of_sessions: 6, duration_days: 42, daily_sessions_quota: 2 })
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
  expect(adminApi.updatePackage).toHaveBeenLastCalledWith('pkg-draft', { name: 'مسودة باقة', description: null, price: 190, number_of_sessions: 9, duration_days: 60, daily_sessions_quota: 1 })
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

// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import type { Role } from '../types'
import { installDom, mount } from '../test/dom'

const auth = vi.hoisted(() => ({ role: 'content_manager' as Role }))
const fetchApi = vi.fn()
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ role: auth.role }) }))

let rows: { id: string; question: string; answer: string; is_published: boolean }[]
const requests = () => fetchApi.mock.calls
  .map(([url, init]) => ({ url: String(url), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(init.body) : undefined }))
  .filter(request => request.method !== 'GET')

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', '')
  vi.stubEnv('VITE_API_MOCK', 'false')
  installDom()
  auth.role = 'content_manager'
  rows = [
    { id: 'faq-1', question: 'سؤال منشور', answer: 'جواب أول', is_published: true },
    { id: 'faq-2', question: 'سؤال مخفي', answer: 'جواب ثان', is_published: false },
  ]
  fetchApi.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    if (init?.method === 'POST') rows.push({ id: 'faq-3', ...body })
    if (init?.method === 'PUT') rows = rows.map(row => url.endsWith(row.id) ? { ...row, ...body } : row)
    if (init?.method && init.method !== 'GET') return Response.json({ faq: {} })
    return Response.json({ data: rows, pagination: { current_page: 1, last_page: 1, per_page: 50, total: rows.length } })
  })
  vi.stubGlobal('fetch', fetchApi)
})

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

async function open() {
  const { default: Faqs } = await import('./Faqs')
  const view = mount()
  await view.render(<MemoryRouter><Faqs /></MemoryRouter>)
  const button = (label: string, within: ParentNode = view.container) =>
    [...within.querySelectorAll('button')].find(item => item.textContent?.trim().endsWith(label))!
  const click = (element: Element) => act(async () => { element.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  const type = async (label: string, value: string) => {
    const input = view.container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[aria-label="${label}"]`)!
    const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  const card = (id: string) => view.container.querySelector(`[data-faq="${id}"]`)!.parentElement!
  return { view, button, click, type, card }
}

it('shows the shared error state when a list screen fails to load', async () => {
  fetchApi.mockImplementation(async () => Response.json({ message: 'failed' }, { status: 500 }))
  const { view } = await open()
  expect(view.container.textContent).toContain('تعذّر التحميل')
  expect(view.container.textContent).toContain('إعادة المحاولة')
  expect(view.container.textContent).not.toContain('لا توجد بيانات.')
  await view.unmount()
})

it('keeps hidden questions visible to staff with an explicit publication state', async () => {
  const { view, card } = await open()
  expect(card('faq-1').textContent).toContain('منشور')
  expect(card('faq-2').textContent).toContain('سؤال مخفي')
  expect(card('faq-2').textContent).toContain('مخفي')
  await view.unmount()
})

it('creates a question with the chosen publication state', async () => {
  const { view, button, click, type } = await open()
  await click(button('إضافة سؤال'))
  await type('السؤال', ' سؤال جديد ')
  await type('الإجابة', 'جواب جديد')
  await click(view.container.querySelector('[aria-label="منشور للمرضى"]')!)
  await click(button('حفظ'))
  expect(requests()).toEqual([{ url: '/api/v1/admin/faqs', method: 'POST', body: { question: 'سؤال جديد', answer: 'جواب جديد', is_published: false } }])
  expect(view.container.querySelector('[data-faq="faq-3"]')?.parentElement?.textContent).toContain('مخفي')
  await view.unmount()
})

it('edits the question and answer in place', async () => {
  const { view, button, click, type, card } = await open()
  await click(button('تعديل', card('faq-1')))
  expect(view.container.querySelector<HTMLInputElement>('[aria-label="السؤال"]')!.value).toBe('سؤال منشور')
  await type('الإجابة', 'جواب معدّل')
  await click(button('حفظ'))
  expect(requests()).toEqual([{ url: '/api/v1/admin/faqs/faq-1', method: 'PUT', body: { question: 'سؤال منشور', answer: 'جواب معدّل', is_published: true } }])
  expect(card('faq-1').textContent).toContain('جواب معدّل')
  await view.unmount()
})

it('hides and republishes without ever deleting the record', async () => {
  const { view, button, click, card } = await open()
  expect(view.container.textContent).not.toContain('حذف')
  await click(button('إخفاء', card('faq-1')))
  expect(card('faq-1').textContent).toContain('مخفي')
  await click(button('نشر', card('faq-1')))
  expect(requests()).toEqual([
    { url: '/api/v1/admin/faqs/faq-1', method: 'PUT', body: { is_published: false } },
    { url: '/api/v1/admin/faqs/faq-1', method: 'PUT', body: { is_published: true } },
  ])
  expect(requests().some(request => request.method === 'DELETE')).toBe(false)
  expect(rows).toHaveLength(2)
  await view.unmount()
})

it('gives a read-only role no editing controls', async () => {
  auth.role = 'support_agent'
  const { view } = await open()
  for (const label of ['إضافة سؤال', 'تعديل', 'إخفاء']) {
    expect([...view.container.querySelectorAll('button')].some(item => item.textContent?.includes(label))).toBe(false)
  }
  await view.unmount()
})

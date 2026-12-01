// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Role } from '../types'
import { installDom, mount } from '../test/dom'

const auth = vi.hoisted(() => ({ role: 'support_agent' as Role, userId: 'agent-1' }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }))

const fetchApi = vi.fn()
let ticket: Record<string, unknown> & { replies: unknown[]; status: string; assigned_to: string | null }
const writes = () => fetchApi.mock.calls
  .filter(([, init]) => init?.method && init.method !== 'GET')
  .map(([url, init]) => ({ url: String(url), body: JSON.parse(String(init.body)) }))

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', '')
  vi.stubEnv('VITE_API_MOCK', 'false')
  installDom()
  auth.role = 'support_agent'
  ticket = {
    id: 't-1', user_id: 'p-1', type: 'technical', subject: 'تعذّر فتح الرابط', description: 'وصف البلاغ الاصطناعي',
    has_attachment: false, status: 'open', assigned_to: null, created_at: '2026-10-01T08:00:00Z', updated_at: '2026-10-01T08:00:00Z',
    user: { id: 'p-1', name: 'مريض اصطناعي' },
    replies: [{ id: 'r-1', user_id: 'p-1', from_staff: false, author_name: 'مريض اصطناعي', body: 'ما زالت المشكلة', created_at: '2026-10-01T09:00:00Z' }],
  }
  fetchApi.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    if (url.endsWith('/emergency-resources')) return Response.json({ data: { hotlines: [] } })
    if (url.endsWith('/assign')) ticket.assigned_to = body.assigned_to
    if (url.endsWith('/status')) ticket.status = body.status
    if (url.endsWith('/replies')) {
      if (ticket.status !== 'open') return Response.json({ message: 'التذكرة مغلقة.' }, { status: 409 })
      ticket.replies = [...ticket.replies, { id: 'r-2', user_id: 'agent-1', from_staff: true, author_name: 'دعم', body: body.body, created_at: '2026-10-01T10:00:00Z' }]
    }
    if (url.endsWith('/t-1') || init?.method === 'POST') return Response.json({ data: ticket }, { status: url.endsWith('/replies') ? 201 : 200 })
    const { replies: _replies, ...row } = ticket
    return Response.json({ data: { data: [row], current_page: 1, last_page: 1 } })
  })
  vi.stubGlobal('fetch', fetchApi)
})

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

async function open() {
  const { default: Tickets } = await import('./Tickets')
  const view = mount()
  await view.render(<Tickets />)
  const button = (label: string) => [...view.container.querySelectorAll('button')].find(item => item.textContent?.trim() === label)
  const click = (element: Element) => act(async () => { element.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  await click(button('فتح')!)
  const detail = () => view.container.querySelector('[aria-label="تفاصيل التذكرة"]')!
  return { view, button, click, detail }
}

it('opens the ticket, assigns it, replies and closes it, reading each result back from the server', async () => {
  const { view, button, click, detail } = await open()
  expect(detail().textContent).toContain('وصف البلاغ الاصطناعي')
  expect(detail().textContent).toContain('ما زالت المشكلة')
  expect(detail().textContent).toContain('غير مسندة')

  await click(button('إسناد إليّ')!)
  expect(detail().textContent).toContain('مسندة إليك')
  expect(button('إسناد إليّ')).toBeUndefined()

  const input = view.container.querySelector<HTMLTextAreaElement>('[aria-label="نص الرد"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, ' جرّب تحديث التطبيق ')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(button('إرسال الرد')!)
  expect(detail().querySelectorAll('[aria-label="الردود"] li')).toHaveLength(2)
  expect(detail().textContent).toContain('جرّب تحديث التطبيق')

  await click(button('إغلاق التذكرة')!)
  expect(detail().textContent).toContain('لا يمكن إضافة ردود جديدة')
  expect(view.container.querySelector('[aria-label="نص الرد"]')).toBeNull()
  expect(button('إرسال الرد')).toBeUndefined()
  expect(writes()).toEqual([
    { url: '/api/v1/admin/support/t-1/assign', body: { assigned_to: 'agent-1' } },
    { url: '/api/v1/admin/support/t-1/replies', body: { body: 'جرّب تحديث التطبيق' } },
    { url: '/api/v1/admin/support/t-1/status', body: { status: 'closed' } },
  ])
  await view.unmount()
})

it('lets a read-only role read the thread without any processing control', async () => {
  auth.role = 'clinical_supervisor'
  const { view, button, detail } = await open()
  expect(detail().textContent).toContain('ما زالت المشكلة')
  for (const label of ['إرسال الرد', 'إسناد إليّ', 'إغلاق التذكرة', 'إغلاق']) expect(button(label)).toBeUndefined()
  expect(writes()).toEqual([])
  await view.unmount()
})

it('lets the admin role process tickets and reopen a closed ticket without fake local state', async () => {
  auth.role = 'admin'
  const { view, button, click, detail } = await open()
  expect(button('إرسال الرد')).toBeTruthy()
  expect(button('إغلاق التذكرة')).toBeTruthy()
  await click(button('إغلاق التذكرة')!)
  expect(detail().textContent).toContain('مغلقة')
  await click(button('إعادة فتح التذكرة')!)
  expect(detail().textContent).toContain('مفتوحة')
  expect(view.container.querySelector('[aria-label="نص الرد"]')).toBeTruthy()
  expect(writes()).toEqual([
    { url: '/api/v1/admin/support/t-1/status', body: { status: 'closed' } },
    { url: '/api/v1/admin/support/t-1/status', body: { status: 'open' } },
  ])
  await view.unmount()
})

it('hides submitter identity from clinical_supervisor while support_agent retains the operational name', async () => {
  const { view } = await open()
  expect(view.container.textContent).toContain('مريض اصطناعي')
  await view.unmount()

  auth.role = 'clinical_supervisor'
  ticket.user = { id: 'p-1' }
  ticket.replies = [{ id: 'r-1', user_id: 'p-1', from_staff: false, author_name: null, body: 'بلاغ سريري محتمل', created_at: '2026-10-01T09:00:00Z' }]
  const view2 = await open()
  expect(view2.view.container.textContent).not.toContain('مريض اصطناعي')
  expect(view2.view.container.textContent).not.toContain('whatsapp')
  expect(view2.detail().textContent).toContain('بلاغ سريري محتمل')
  expect(view2.detail().textContent).toContain('مقدّم البلاغ')
  expect(view2.button('إعادة فتح التذكرة')).toBeUndefined()
  await view2.view.unmount()
})

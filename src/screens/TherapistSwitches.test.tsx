// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Role } from '../types'
import { installDom, mount } from '../test/dom'

const auth = vi.hoisted(() => ({ role: 'admin' as Role }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }))

const fetchApi = vi.fn()
const base = { patient_id: 'p', reason: 'سبب اصطناعي للتحويل', status: 'requested', requested_at: '2026-10-01T08:00:00Z', decided_at: null, cancelled_session_ids: [], patient_name: 'مريض اصطناعي', old_therapist_name: 'معالج سابق', new_therapist_name: 'معالج بديل' }
let rows: (typeof base & { id: string; therapist_decision: string | null })[]
const writes = () => fetchApi.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url, init]) => ({ url: String(url), body: JSON.parse(String(init.body)) }))

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_URL', '')
  vi.stubEnv('VITE_API_MOCK', 'false')
  installDom()
  auth.role = 'admin'
  rows = [{ ...base, id: 'waiting', therapist_decision: null }, { ...base, id: 'accepted', therapist_decision: 'accepted' }]
  fetchApi.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const id = url.split('/').at(-2)
      const row = rows.find(item => item.id === id)!
      if (row.status !== 'requested') return Response.json({ message: 'سبق اتخاذ القرار.' }, { status: 409 })
      row.status = JSON.parse(String(init.body)).action === 'approve' ? 'approved' : 'rejected'
      return Response.json({ data: row })
    }
    const status = new URL(url, 'http://x').searchParams.get('status')
    const data = rows.filter(row => row.status === status)
    return Response.json({ data, pagination: { current_page: 1, last_page: 1, total: data.length } })
  })
  vi.stubGlobal('fetch', fetchApi)
})

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

async function open() {
  const { default: Screen } = await import('./TherapistSwitches')
  const view = mount()
  await view.render(<Screen />)
  const card = (id: string) => view.container.querySelector(`[aria-label="طلب ${id}"]`)
  const button = (label: string, within: ParentNode = view.container) => [...within.querySelectorAll('button')].find(item => item.textContent?.trim() === label)
  const click = (element: Element) => act(async () => { element.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  return { view, card, button, click }
}

it('offers no decision until the alternative therapist has accepted', async () => {
  const { view, card, button } = await open()
  expect(card('waiting')!.textContent).toContain('بانتظار رد المعالج البديل')
  expect(card('waiting')!.textContent).toContain('لا يمكن اتخاذ القرار قبل قبول المعالج البديل')
  expect(button('اعتماد التحويل', card('waiting')!)).toBeUndefined()
  expect(button('اعتماد التحويل', card('accepted')!)).toBeDefined()
  await view.unmount()
})

it.each([
  ['اعتماد التحويل', 'approve', 'أُسند المريض إلى المعالج البديل'],
  ['رفض الطلب', 'reject', 'بقي المريض مع معالجه الحالي'],
] as const)('%s sends one final decision and removes the request from the queue', async (label, action, text) => {
  const { view, card, button, click } = await open()
  await click(button(label, card('accepted')!)!)
  expect(writes()).toEqual([{ url: '/api/v1/admin/therapist-switches/accepted/review', body: { action } }])
  expect(view.container.querySelector('[role="status"]')!.textContent).toContain(text)
  expect(card('accepted')).toBeNull()
  expect(card('waiting')).not.toBeNull()
  await view.unmount()
})

it('shows the server refusal when the request was already decided elsewhere', async () => {
  const { view, card, button, click } = await open()
  rows[1].status = 'rejected'
  await click(button('اعتماد التحويل', card('accepted')!)!)
  expect(view.container.querySelector('[role="alert"]')!.textContent).toContain('سبق اتخاذ القرار')
  expect(view.container.querySelector('[role="status"]')).toBeNull()
  expect(card('accepted')).toBeNull()
  await view.unmount()
})

it('renders nothing for a role the server denies', async () => {
  auth.role = 'support_agent'
  const { view } = await open()
  expect(view.container.textContent).toBe('')
  await view.unmount()
})

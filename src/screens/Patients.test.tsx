// @vitest-environment happy-dom
import { act } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installDom, mount } from '../test/dom'

type Filters = { search?: string; safety_flag?: boolean; is_active?: boolean; compliance_level?: string; unassigned?: boolean; page?: number; per_page?: number }
const { patients, therapists } = vi.hoisted(() => ({ patients: vi.fn(), therapists: vi.fn() }))
const session = vi.hoisted(() => ({ role: 'admin' }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => session }))
vi.mock('../api/admin', () => ({ adminApi: { patients, therapists } }))

/** 40 مريضاً اصطناعياً: 18 «أحمد»، 17 «باسل»، 5 «جود» في خطر. */
const roster = Array.from({ length: 40 }, (_, index) => {
  const group = index < 18 ? 'أحمد' : index < 35 ? 'باسل' : 'جود'
  return {
    id: `synthetic-${String(index + 1).padStart(2, '0')}`, full_name: `${group} ${index + 1}`, therapist: null, is_active: true,
    safety_flag: group === 'جود', upcoming_sessions_count: 0, compliance_level: group === 'جود' ? 'low' : 'high', last_login: null,
  }
})
const serve = (f: Filters) => {
  const rows = roster.filter(row => (!f.search || row.full_name.includes(f.search))
    && (f.safety_flag === undefined || row.safety_flag === f.safety_flag)
    && (!f.compliance_level || row.compliance_level === f.compliance_level))
  const perPage = f.per_page ?? 15
  const page = f.page ?? 1
  return {
    data: rows.slice((page - 1) * perPage, page * perPage),
    pagination: { current_page: page, last_page: Math.max(1, Math.ceil(rows.length / perPage)), total: rows.length },
  }
}
const listCalls = () => patients.mock.calls.map(([f]) => f as Filters).filter(f => f.per_page !== 1)

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_MOCK', 'false')
  installDom()
  patients.mockReset().mockImplementation(async (f: Filters) => serve(f))
  therapists.mockReset().mockResolvedValue({ data: [], pagination: { current_page: 1, last_page: 1, total: 0 } })
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

const settle = (ms = 0) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)) })
async function open() {
  const { default: Patients } = await import('./Patients')
  const view = mount()
  await view.render(<MemoryRouter><Patients /></MemoryRouter>)
  await settle()
  const ids = () => [...view.container.querySelectorAll('tbody tr')].map(row => row.querySelector('td')?.textContent?.replace('⚠️', '').trim())
  const type = async (value: string) => {
    const input = view.container.querySelector('input[type="search"]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle(350)
  }
  const choose = async (label: string, value: string) => {
    const select = view.container.querySelector(`select[aria-label="${label}"]`) as HTMLSelectElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(select, value)
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await settle()
  }
  const press = async (text: string) => {
    const before = view.container.textContent?.match(/الصفحة \d+ من \d+/)?.[0]
    const button = [...view.container.querySelectorAll('button')].find(b => b.textContent === text)
    await act(async () => button?.click())
    // Never sample the stale previous page: wait until the server-backed page label changes.
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await settle(10)
      const now = view.container.textContent?.match(/الصفحة \d+ من \d+/)?.[0]
      if (now && now !== before) return
    }
  }
  return { view, ids, type, choose, press, text: () => view.container.textContent ?? '' }
}

it('searches on the server, resets to the first page, and shows zero rows for an unknown name', async () => {
  const { view, ids, type, press, text } = await open()
  try {
    expect(text()).toContain('إجمالي النتائج: 40')
    expect(text()).toContain('الصفحة 1 من 3')

    await type('أحمد')
    expect(text()).toContain('إجمالي النتائج: 18')
    const firstPage = ids()
    expect(firstPage).toHaveLength(15)
    await press('التالي')
    expect(text()).toContain('الصفحة 2 من 2')
    expect(ids()).toHaveLength(3)
    expect(ids().filter(id => firstPage.includes(id))).toEqual([])
    expect(text()).not.toMatch(/باسل|جود/)

    await type('باسل')
    expect(listCalls().at(-1)).toMatchObject({ search: 'باسل', page: 1 })
    expect(text()).toContain('إجمالي النتائج: 17')
    expect(text()).toContain('الصفحة 1 من 2')
    expect(text()).not.toMatch(/أحمد|جود/)

    await type('اسم غير موجود')
    expect(ids()).toEqual([])
    expect(text()).toContain('لا توجد نتائج مطابقة.')
    expect(text()).toContain('إجمالي النتائج: 0')
    expect(text()).not.toMatch(/أحمد \d|باسل \d|جود \d/)
  } finally {
    await view.unmount()
  }
})

it('never shows a late response in place of the newest search', async () => {
  const { view, type, text } = await open()
  let releaseSlow: () => void = () => {}
  patients.mockImplementation((f: Filters) => f.search === 'أحمد'
    ? new Promise(resolve => { releaseSlow = () => resolve(serve(f)) })
    : Promise.resolve(serve(f)))
  try {
    await type('أحمد')
    expect(text()).not.toMatch(/باسل \d|جود \d/)
    await type('باسل')
    expect(text()).toContain('إجمالي النتائج: 17')
    await act(async () => { releaseSlow() })
    await settle()
    expect(text()).toContain('إجمالي النتائج: 17')
    expect(text()).not.toMatch(/أحمد \d/)
  } finally {
    await view.unmount()
  }
})

it('applies and removes a filter with the expected ids and pages through every row exactly once', async () => {
  const { view, ids, choose, press, text } = await open()
  try {
    await press('التالي')
    expect(text()).toContain('الصفحة 2 من 3')

    await choose('تصفية حسب الحالة', 'risk')
    expect(listCalls().at(-1)).toMatchObject({ safety_flag: true, page: 1 })
    expect(text()).toContain('إجمالي النتائج: 5')
    expect(ids()).toEqual(roster.filter(row => row.safety_flag).map(row => row.id))

    await choose('تصفية حسب الحالة', '')
    expect(listCalls().at(-1)?.safety_flag).toBeUndefined()
    expect(text()).toContain('إجمالي النتائج: 40')
    const seen = [...ids()]
    await press('التالي')
    seen.push(...ids())
    await press('التالي')
    seen.push(...ids())
    expect(seen).toEqual(roster.map(row => row.id))
    expect([...view.container.querySelectorAll('button')].find(b => b.textContent === 'التالي')?.disabled).toBe(true)
  } finally {
    await view.unmount()
  }
})

it('never asks the server for compliance when the role cannot read clinical measures', async () => {
  const { view, text } = await open()
  try {
    expect(text()).toContain('في خطر (5)')
    expect(text()).not.toContain('غير ملتزم')
    expect(view.container.querySelector('[aria-label="تصفية حسب الالتزام"]')).toBeNull()
    expect(listCalls().some(call => call.compliance_level !== undefined)).toBe(false)
  } finally {
    await view.unmount()
  }
})

it('shows chip counts from server totals rather than the visible page', async () => {
  session.role = 'super_admin'
  const { view, text } = await open()
  try {
    expect(text()).toContain('في خطر (5)')
    expect(text()).toContain('غير ملتزم (5)')
    expect(view.container.querySelector('[aria-label="تصفية حسب الالتزام"]')).not.toBeNull()
  } finally {
    session.role = 'admin'
    await view.unmount()
  }
})

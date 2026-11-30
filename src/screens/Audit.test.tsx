// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installDom, mount } from '../test/dom'

type Filters = { action?: string; from?: string; to?: string; snapshot?: string; page?: number; per_page?: number }
const { audit } = vi.hoisted(() => ({ audit: vi.fn() }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ role: 'super_admin' }) }))
vi.mock('../api/admin', () => ({ adminApi: { audit } }))

const VIEWED = 'patient.record_viewed'
const QUERIED = 'audit.queried'
/** سجل اصطناعي يكبر مع كل قراءة كما يفعل الخادم، ويحترم حدّ اللقطة. */
let log: { id: string; action: string; timestamp: string; seq: number }[]
const append = (action: string, timestamp = '2026-03-10T12:30:00Z') =>
  log.unshift({ id: `row-${log.length + 1}`, action, timestamp, seq: log.length + 1 })
const serve = (f: Filters) => {
  const bound = f.snapshot ? Number(f.snapshot.replace('snap-', '')) : log.length
  const rows = log.filter(row => row.seq <= bound && (!f.action || row.action === f.action)
    && (!f.from || row.timestamp >= f.from) && (!f.to || row.timestamp <= f.to))
  const perPage = f.per_page ?? 25
  const page = f.page ?? 1
  const response = {
    data: rows.slice((page - 1) * perPage, page * perPage).map(row => ({
      id: row.id, action: row.action, timestamp: row.timestamp, entity_id: 'target-entity',
      actor: { id: 'actor', name: 'مشرف اصطناعي', role: 'admin' }, details: { result: 'ok' },
    })),
    actions: [VIEWED, QUERIED, 'document.approved'],
    snapshot: `snap-${bound}`,
    pagination: { current_page: page, last_page: Math.max(1, Math.ceil(rows.length / perPage)), per_page: perPage, total: rows.length },
  }
  append(QUERIED)
  return response
}

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_MOCK', 'false')
  installDom()
  log = []
  for (let i = 0; i < 59; i++) append(QUERIED, '2026-03-09T08:00:00Z')
  append(VIEWED, new Date(2026, 2, 10, 9, 0, 0).toISOString())
  audit.mockReset().mockImplementation(async (f: Filters) => serve(f))
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
async function open() {
  const { default: Audit } = await import('./Audit')
  const view = mount()
  await view.render(<Audit />)
  await settle()
  const change = async (label: string, value: string) => {
    const field = view.container.querySelector(`[aria-label="${label}"]`) as HTMLInputElement | HTMLSelectElement
    const proto = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, value)
      field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
    })
    await settle()
  }
  const press = async (text: string) => {
    const button = [...view.container.querySelectorAll('button')].find(b => b.textContent === text)
    await act(async () => button?.click())
    await settle()
  }
  const rows = () => [...view.container.querySelectorAll('tbody tr')]
  return { view, change, press, rows, text: () => view.container.textContent ?? '' }
}
const calls = () => audit.mock.calls.map(([f]) => f as Filters)

it('loads a single page and pages inside the first-page snapshot while the log keeps growing', async () => {
  const { view, press, rows, text } = await open()
  try {
    expect(calls()).toEqual([{ action: undefined, from: undefined, to: undefined, snapshot: undefined, page: 1, per_page: 25 }])
    expect(text()).toContain('إجمالي السجلات: 60')
    expect(text()).toContain('الصفحة 1 من 3')
    expect(text()).not.toContain('تعذّر التحميل')
    const seen = rows().map(row => row.textContent)

    await press('التالي')
    expect(calls().at(-1)).toMatchObject({ page: 2, snapshot: 'snap-60' })
    seen.push(...rows().map(row => row.textContent))
    await press('التالي')
    expect(calls().at(-1)).toMatchObject({ page: 3, snapshot: 'snap-60' })
    seen.push(...rows().map(row => row.textContent))

    // 60 صفاً من اللقطة بلا تكرار ولا فقد، رغم أن كل قراءة أضافت صفاً جديداً.
    expect(seen).toHaveLength(60)
    expect(text()).toContain('إجمالي السجلات: 60')
    expect(text()).not.toContain('تعذّر التحميل')
    expect(audit).toHaveBeenCalledTimes(3)
    expect(text()).not.toContain('1,247')

    await press('تحديث')
    expect(calls().at(-1)).toMatchObject({ page: 1, snapshot: undefined })
    expect(text()).toContain('إجمالي السجلات: 63')
  } finally {
    await view.unmount()
  }
})

it('finds a known action by action and period and shows the empty state when it is excluded', async () => {
  const { view, change, press, rows, text } = await open()
  try {
    await press('التالي')
    await change('تصفية حسب الإجراء', VIEWED)
    expect(calls().at(-1)).toMatchObject({ action: VIEWED, page: 1, snapshot: undefined })
    await change('من تاريخ', '2026-03-10')
    await change('إلى تاريخ', '2026-03-10')
    expect(calls().at(-1)).toMatchObject({
      action: VIEWED, page: 1, from: new Date(2026, 2, 10).toISOString(), to: new Date(2026, 2, 10, 23, 59, 59).toISOString(),
    })
    expect(rows()).toHaveLength(1)
    expect(rows()[0].textContent).toContain('مشرف اصطناعي')
    expect(rows()[0].textContent).toContain('target-entity')
    expect(rows()[0].textContent).toContain(VIEWED)
    expect(rows()[0].textContent).toContain('ok')

    await change('من تاريخ', '2026-03-11')
    await change('إلى تاريخ', '2026-03-12')
    expect(rows()).toHaveLength(0)
    expect(text()).toContain('لا توجد سجلات مطابقة للتصفية.')

    await change('تصفية حسب الإجراء', 'document.approved')
    expect(rows()).toHaveLength(0)

    await press('إزالة التصفية')
    expect(calls().at(-1)).toEqual({ action: undefined, from: undefined, to: undefined, snapshot: undefined, page: 1, per_page: 25 })
    expect(rows()).toHaveLength(25)
  } finally {
    await view.unmount()
  }
})

it('does not query the server for an inverted period', async () => {
  const { view, change, rows, text } = await open()
  try {
    await change('إلى تاريخ', '2026-03-01')
    const before = audit.mock.calls.length
    await change('من تاريخ', '2026-03-05')
    expect(audit.mock.calls.length).toBe(before)
    expect(text()).toContain('تاريخ النهاية يجب ألا يسبق تاريخ البداية.')
    expect(rows()).toHaveLength(0)
  } finally {
    await view.unmount()
  }
})

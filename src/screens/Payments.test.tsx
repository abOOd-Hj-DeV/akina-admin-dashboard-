// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installDom, mount } from '../test/dom'

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ role: 'admin' }) }))

const id = '1a111111-1111-4111-8111-111111111111'
const path = `payment-proofs/${id}/example.png`
const payments = '/api/v1/admin/payments'
const fetchApi = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

beforeEach(() => {
  vi.resetModules()
  installDom()
  vi.stubEnv('VITE_API_URL', '')
  vi.stubEnv('VITE_API_MOCK', 'false')
  fetchApi.mockReset().mockImplementation(async url => {
    if (url === `${payments}?page=1`) return Response.json({ data: [{
      id, status: 'pending', patient_name: 'مريض تجريبي', amount: '23.00',
      proof_file_path: path, created_at: '2026-01-01T00:00:00Z',
    }], pagination: { current_page: 1, last_page: 1, total: 1 } })
    if (url === `/api/v1/files/download/${path}`) return new Response('preview', { headers: { 'Content-Type': 'image/png' } })
    if (url === `${payments}/${id}/review`) return Response.json({})
    throw new Error('Unexpected request')
  })
  vi.stubGlobal('fetch', fetchApi)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

async function mountPayments() {
  const { tokenStore } = await import('../api/client')
  tokenStore.set('synthetic-token')
  const { default: Payments } = await import('./Payments')
  const view = mount()
  await view.render(<Payments />)
  const click = (label: string) => act(async () => {
    view.container.querySelectorAll('button').forEach(button => {
      if (button.textContent?.trim() === label) button.click()
    })
  })
  return { ...view, click }
}

it('previews the protected proof without displaying its path', async () => {
  const makeUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
  const view = await mountPayments()
  try {
    expect(view.container.textContent).not.toContain(path)
    await view.click('عرض الإيصال')
    expect(fetchApi).toHaveBeenCalledWith(`/api/v1/files/download/${path}`, expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer synthetic-token' }),
    }))
    expect(makeUrl).toHaveBeenCalled()
    expect(view.container.querySelector('img')?.getAttribute('src')).toBe('blob:preview')
  } finally {
    await view.unmount()
  }
})

it('requires a nonblank reason and sends it in the rejection request', async () => {
  const view = await mountPayments()
  try {
    await view.click('رفض')
    const note = view.container.querySelector('textarea')!
    expect(note).not.toBeNull()
    expect(note.maxLength).toBe(500)
    await view.click('تأكيد الرفض')
    expect(fetchApi).toHaveBeenCalledTimes(1)
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, '  الإيصال لا يطابق المبلغ  ')
      note.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await view.click('تأكيد الرفض')
    expect(fetchApi).toHaveBeenCalledWith(`${payments}/${id}/review`, expect.objectContaining({
      method: 'POST', body: JSON.stringify({ action: 'reject', note: 'الإيصال لا يطابق المبلغ' }),
    }))
    expect(view.container.textContent).toContain('مرفوض')
  } finally {
    await view.unmount()
  }
})

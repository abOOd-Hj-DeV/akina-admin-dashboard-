// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { installDom, mount } from '../test/dom'
import type { Role } from '../types'
import Shell from './Shell'

const auth = vi.hoisted(() => ({ role: 'admin' as Role, ready: true }))
const notifications = vi.hoisted(() => vi.fn())
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../api/admin', () => ({ adminApi: { notifications } }))
vi.mock('../api/client', () => ({ API_MOCK: false }))

beforeEach(() => {
  installDom()
  notifications.mockReset().mockResolvedValue({ data: [{ title: 'إشعار تجريبي', is_read: false }] })
})
afterEach(() => vi.unstubAllGlobals())

it.each(['finance_partner', 'support_agent', 'content_manager', 'clinical_supervisor'] as const)('does not render or request notifications for %s', async role => {
  auth.role = role
  const view = mount()
  try {
    await view.render(<MemoryRouter><Shell /></MemoryRouter>)
    expect(notifications).not.toHaveBeenCalled()
    expect(view.container.querySelector('[aria-label="الإشعارات"]')).toBeNull()
  } finally {
    await view.unmount()
  }
})

it.each(['admin', 'super_admin'] as const)('loads and displays notifications for %s', async role => {
  auth.role = role
  const view = mount()
  try {
    await view.render(<MemoryRouter><Shell /></MemoryRouter>)
    const bell = view.container.querySelector<HTMLButtonElement>('button[aria-label="الإشعارات"]')!
    expect(notifications).toHaveBeenCalledTimes(1)
    await act(async () => bell.click())
    expect(view.container.querySelector('[role=dialog]')?.textContent).toContain('إشعار تجريبي')
  } finally {
    await view.unmount()
  }
})

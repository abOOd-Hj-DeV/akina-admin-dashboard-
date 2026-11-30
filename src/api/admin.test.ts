import { expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn(async () => ({ data: [] })))
vi.mock('./client', () => ({ api: { get } }))

it('sends boolean filters as 1/0, the only form the server validates', async () => {
  const { adminApi } = await import('./admin')
  await adminApi.patients({ safety_flag: true, unassigned: false, page: 1, per_page: 1 })
  expect(get).toHaveBeenCalledWith('/api/v1/admin/patients?safety_flag=1&unassigned=0&page=1&per_page=1')
})

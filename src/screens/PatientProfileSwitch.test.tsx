// @vitest-environment happy-dom
import { act, useEffect } from 'react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installDom, mount } from '../test/dom'

const { patient, redFlags } = vi.hoisted(() => ({ patient: vi.fn(), redFlags: vi.fn() }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ role: 'admin' }) }))
vi.mock('../api/admin', () => ({ adminApi: { patient, redFlags } }))

const record = (id: string, name: string) => ({
  data: { id, full_name: name, therapist: null, is_active: true, safety_flag: false, upcoming_sessions_count: 0, compliance_level: 'high', last_login: null },
})
let go: (to: string) => void = () => {}
function Navigator() {
  const navigate = useNavigate()
  useEffect(() => { go = navigate }, [navigate])
  return null
}

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('VITE_API_MOCK', 'false')
  installDom()
  patient.mockReset()
  redFlags.mockReset().mockResolvedValue({ data: [], pagination: { current_page: 1, last_page: 1, total: 0 } })
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
async function open(id: string) {
  const { default: PatientProfile } = await import('./PatientProfile')
  const view = mount()
  await view.render(<MemoryRouter initialEntries={[`/patient-profile?id=${id}`]}><Navigator /><PatientProfile /></MemoryRouter>)
  await settle()
  const visit = async (next: string) => {
    await act(async () => go(`/patient-profile?id=${next}`))
    await settle()
  }
  return { view, visit, text: () => view.container.textContent ?? '' }
}

it('opens two profiles in turn and never shows another record for an unknown id', async () => {
  const { ApiError } = await import('../api/client')
  patient.mockImplementation(async (id: string) => {
    if (id === 'patient-a') return record('patient-a', 'مريض اصطناعي أ')
    if (id === 'patient-b') return record('patient-b', 'مريض اصطناعي ب')
    throw new ApiError(404, 'Patient not found.')
  })
  const { view, visit, text } = await open('patient-a')
  try {
    expect(text()).toContain('مريض اصطناعي أ')
    await visit('patient-b')
    expect(text()).toContain('مريض اصطناعي ب')
    expect(text()).not.toContain('مريض اصطناعي أ')
    await visit('00000000-0000-4000-8000-000000000000')
    expect(text()).toContain('لم يتم العثور على المريض')
    expect(text()).not.toMatch(/مريض اصطناعي/)
    expect(patient.mock.calls.map(([id]) => id)).toEqual(['patient-a', 'patient-b', '00000000-0000-4000-8000-000000000000'])
  } finally {
    await view.unmount()
  }
})

it('hides the previous profile while the next id loads and ignores its late response', async () => {
  let releaseA: () => void = () => {}
  let releaseB: () => void = () => {}
  patient.mockImplementation((id: string) => new Promise(resolve => {
    if (id === 'patient-a') releaseA = () => resolve(record('patient-a', 'مريض اصطناعي أ'))
    else releaseB = () => resolve(record('patient-b', 'مريض اصطناعي ب'))
  }))
  const { view, visit, text } = await open('patient-a')
  try {
    await visit('patient-b')
    await act(async () => { releaseA() })
    await settle()
    expect(text()).not.toContain('مريض اصطناعي أ')
    expect(text()).toContain('جارٍ التحميل')
    await act(async () => { releaseB() })
    await settle()
    expect(text()).toContain('مريض اصطناعي ب')

    await visit('patient-a')
    expect(text()).not.toContain('مريض اصطناعي ب')
    expect(text()).toContain('جارٍ التحميل')
  } finally {
    await view.unmount()
  }
})

it('refuses a response whose id is not the requested one', async () => {
  patient.mockResolvedValue(record('patient-b', 'مريض اصطناعي ب'))
  const { view, text } = await open('patient-a')
  try {
    expect(text()).toContain('تعذّر التحميل')
    expect(text()).not.toContain('مريض اصطناعي ب')
  } finally {
    await view.unmount()
  }
})

// @vitest-environment happy-dom
import { act, createElement, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import './hookHarness'
import { noteDashboardProfiles, setDashboardProfilesHost } from '../src/renderer/src/state/dashboardProfile'
import { voiceMode, type Billing } from '../src/renderer/src/state/gptLive'
import { useVoiceModeChoices, type VoiceModeChoices } from '../src/renderer/src/state/voiceModeAvailability'

let ChatHeader: ComponentType<Record<string, unknown>>
let VoiceModeCapsule: ComponentType<Record<string, unknown>>
let VoiceModeSettings: ComponentType<Record<string, unknown>>
const roots: ReturnType<typeof createRoot>[] = []

beforeAll(async () => {
  const headerPath = '../src/renderer/src/components/ChatHeader.tsx'
  const capsulePath = '../src/renderer/src/components/VoiceModeCapsule.tsx'
  const settingsPath = '../src/renderer/src/components/VoiceModeSettings.tsx'
  ;({ ChatHeader } = await import(/* @vite-ignore */ headerPath))
  ;({ VoiceModeCapsule } = await import(/* @vite-ignore */ capsulePath))
  ;({ VoiceModeSettings } = await import(/* @vite-ignore */ settingsPath))
})

afterEach(() => {
  act(() => roots.splice(0).forEach(root => root.unmount()))
  document.body.replaceChildren()
  localStorage.clear()
  vi.unstubAllGlobals()
  setDashboardProfilesHost('')
})

function render(component: ComponentType<Record<string, unknown>>, props: Record<string, unknown>) {
  const element = document.createElement('div')
  document.body.append(element)
  const root = createRoot(element)
  roots.push(root)
  act(() => root.render(createElement(component, props)))
  return element
}

const choices = { modes: ['classic', 'gemini', 'gpt'], checking: false, failed: false, refresh: () => undefined }

describe('voice mode pickers', () => {
  it('offers only Classic, Gemini Live and GPT-Live in the header when those are available', () => {
    const header = render(ChatHeader, {
      title: 'Chat',
      call: {
        calling: false,
        mode: 'gpt',
        disabled: false,
        choices,
        onToggle: () => undefined,
        onMode: () => undefined
      }
    })
    const trigger = header.querySelector<HTMLButtonElement>('[aria-label="Voice mode"]')
    expect(trigger).not.toBeNull()
    act(() => trigger?.click())
    expect([...document.querySelectorAll('[role="option"]')].map(row => row.textContent?.trim())).toEqual(['Classic', 'Gemini Live', 'GPT-Live'])
  })

  it('offers the same choices in an active call', () => {
    const capsule = render(VoiceModeCapsule, { mode: 'gpt', choices, onPick: () => undefined })
    act(() => capsule.querySelector('button')?.click())
    expect([...capsule.querySelectorAll('[role="menuitemradio"]')].map(row => row.textContent?.trim())).toEqual(['Classic', 'Gemini Live', 'GPT-Live'])
  })

  it('keeps unconfigured setup in Settings without selecting it for calls', async () => {
    vi.stubGlobal('conduit', {
      httpOutcome: vi.fn(async (_method: string, path: string) => {
        const available = path.includes('gemini-live') || path.includes('gpt-live')
        return { ok: true, result: { ok: true, available, auth: 'subscription' } }
      })
    })
    const settings = render(VoiceModeSettings, { host: 'https://voice-settings.example', speaksWith: '', onOpen: () => undefined })
    await act(async () => undefined)
    const modes = settings.querySelector('[data-setting="voice.mode"]')
    expect([...modes!.querySelectorAll('button')].map(button => button.textContent)).toEqual(['Classic', 'Gemini Live', 'GPT-Live'])
    const qwen = [...settings.querySelectorAll('details button')].find(button => button.textContent === 'Qwen Live') as HTMLButtonElement
    expect(qwen).toBeDefined()
    await act(async () => qwen.click())
    expect(voiceMode()).toBe('classic')
    expect(settings.textContent).toContain('Qwen Live is not available on this Hermes server.')
  })
})

function mountChecks(host: string, profile: string, billing: Billing = 'subscription') {
  let choices: VoiceModeChoices
  const Probe = ({ dashboard }: { dashboard: string }) => {
    choices = useVoiceModeChoices(dashboard, profile, billing)
    return null
  }
  const root = createRoot(document.createElement('div'))
  roots.push(root)
  const draw = (dashboard: string) => root.render(createElement(Probe, { dashboard }))
  act(() => draw(host))
  return { choices: () => choices, draw }
}

describe('voice readiness checks', () => {
  const host = 'https://voice.example'
  const profile = 'work'

  it('uses the selected profile and billing and shares probes between pickers', async () => {
    const http = vi.fn(async (_method: string, path: string) => {
      const available = /\/(gemini|gpt)-live\//.test(path)
      return { ok: true, result: { ok: true, available, auth: 'subscription', api: { available: false } } }
    })
    vi.stubGlobal('conduit', { httpOutcome: http })
    setDashboardProfilesHost(host)
    noteDashboardProfiles(host, ['dashboard-profiles'])

    const a = mountChecks(host, profile)
    const b = mountChecks(host, profile)
    expect(http).not.toHaveBeenCalled()
    await act(async () => {
      a.choices().refresh()
      b.choices().refresh()
    })

    expect(http).toHaveBeenCalledTimes(5)
    expect(http).toHaveBeenCalledWith('GET', '/api/plugins/conduit_push/local-live/status?conduit_profile=work', undefined, 30_000, host)
    expect(http).toHaveBeenCalledWith('GET', '/api/plugins/conduit_push/gpt-live/status?profile=work', undefined, 12_000, host)
    expect(a.choices().modes).toEqual(['classic', 'gemini', 'gpt'])
    expect(b.choices().modes).toEqual(a.choices().modes)
    expect(a.choices().failed).toBe(false)

    const api = mountChecks(host, profile, 'api')
    await act(async () => api.choices().refresh())
    expect(api.choices().modes).toEqual(['classic', 'gemini'])
  })

  it('keeps available engines when another probe fails, and scopes results to the dashboard', async () => {
    const otherHost = 'https://other.example'
    vi.stubGlobal('conduit', {
      httpOutcome: vi.fn(async (_method: string, path: string, _body: unknown, _timeout: number, dashboard: string) => {
        if (path.includes('grok-live')) return { ok: false, code: 503, error: 'gateway restarting' }
        if (path.includes('local-live')) return { ok: false, code: 404, error: 'missing' }
        const available = dashboard === otherHost && path.includes('qwen-live')
        return { ok: true, result: { ok: true, available } }
      })
    })
    const { choices, draw } = mountChecks(host, 'another-profile')
    await act(async () => choices().refresh())
    expect(choices().modes).toEqual(['classic'])
    expect(choices().failed).toBe(true)
    await act(async () => draw(otherHost))
    expect(choices().modes).toEqual(['classic', 'qwen'])
    expect(choices().failed).toBe(true)
  })
})

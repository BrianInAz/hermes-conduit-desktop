// @vitest-environment happy-dom
import { act, createElement, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'

/** Dialogs focus their first control once, on open: a rerender with a new close callback leaves focus where the user put it (desktop#918). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let NewGroupChat: ComponentType<any>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let ProviderConsentSheet: ComponentType<any>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let sheets: Record<string, ComponentType<any>>

vi.mock('../src/renderer/src/gateway', () => ({ gateway: { http: vi.fn(async () => null) } }))
vi.mock('../src/renderer/src/state/voiceCalls', async original => ({
  ...(await original<object>()),
  loadCallTranscript: vi.fn(async () => null)
}))

beforeAll(async () => {
  ;(window as unknown as { conduit: unknown }).conduit = {
    platform: 'linux',
    hotkey: vi.fn(async () => ({ accelerator: null, registered: false }))
  }
  const shortcuts = '../src/renderer/src/components/ShortcutsSheet.tsx'
  const preview = '../src/renderer/src/components/LivePreviewSheet.tsx'
  const transcript = '../src/renderer/src/components/CallTranscriptSheet.tsx'
  sheets = {
    Shortcuts: (await import(/* @vite-ignore */ shortcuts)).ShortcutsSheet,
    'Live preview': (await import(/* @vite-ignore */ preview)).LivePreviewSheet,
    'Call transcript': (await import(/* @vite-ignore */ transcript)).CallTranscriptSheet
  }
  // Renderer TSX is checked separately from the node test project.
  const group = '../src/renderer/src/components/NewGroupChat.tsx'
  const consent = '../src/renderer/src/components/ProviderConsent.tsx'
  ;({ NewGroupChat } = await import(/* @vite-ignore */ group))
  ;({ ProviderConsentSheet } = await import(/* @vite-ignore */ consent))
})

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  cleanup = undefined
  vi.unstubAllGlobals()
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mount(component: ComponentType<any>, props: Record<string, unknown>) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  cleanup = () => {
    act(() => root.unmount())
    host.remove()
  }
  const draw = (extra: Record<string, unknown> = {}) => act(() => root.render(createElement(component, { ...props, ...extra })))
  draw()
  return { draw, host }
}

it('New Group Chat keeps focus on a picked bot when it rerenders with a new close callback', () => {
  const { draw, host } = mount(NewGroupChat, {
    bots: [{ name: 'alpha' }, { name: 'beta' }],
    people: [],
    peopleOffered: false,
    startsUnavailable: false,
    canLink: false,
    onCreateRoom: vi.fn(),
    onCreateDraft: vi.fn(),
    onOpenRoom: vi.fn(),
    onClose: vi.fn()
  })
  const name = host.querySelector<HTMLInputElement>('input:not([type="checkbox"])')!
  expect(document.activeElement).toBe(name)
  const box = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!
  box.focus()
  expect(document.activeElement).toBe(box)

  draw({ onClose: vi.fn() })

  expect(document.activeElement).toBe(box)
})

it('the voice consent sheet keeps focus where the user moved it when it rerenders with a new cancel callback', () => {
  const { draw, host } = mount(ProviderConsentSheet, { mode: 'gpt', onAllow: vi.fn(), onCancel: vi.fn() })
  const buttons = [...host.querySelectorAll<HTMLButtonElement>('button')]
  expect(buttons.length).toBeGreaterThan(1)
  const other = buttons.find(b => b !== document.activeElement)!
  other.focus()

  const latest = vi.fn()
  draw({ onCancel: latest })

  expect(document.activeElement).toBe(other)
  act(() => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  expect(latest).toHaveBeenCalledTimes(1)
})

it.each([
  { sheet: 'Shortcuts', props: {} },
  { sheet: 'Live preview', props: { mode: 'gpt' } },
  { sheet: 'Call transcript', props: { chatId: 'chat', callId: 'call' } }
])('the $sheet sheet leaves focus alone when it rerenders with a new close callback', async ({ sheet, props }) => {
  const { draw, host } = mount(sheets[sheet], { ...props, onClose: vi.fn() })
  await act(async () => {})
  const done = document.activeElement as HTMLElement
  expect(host.contains(done)).toBe(true)
  done.blur()
  expect(document.activeElement).not.toBe(done)

  const latest = vi.fn()
  draw({ onClose: latest })

  expect(document.activeElement).not.toBe(done)
  act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  expect(latest).toHaveBeenCalledTimes(1)
})

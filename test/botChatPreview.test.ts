// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { botsFromProfiles } from '../src/renderer/src/state/bots'

it.each([
  ['filtered', '[SILENT]', null],
  ['available', 'The seedlings are labeled.', 'The seedlings are labeled.']
])('opens the same Bot Chat from the Bots sidebar when its preview is %s', async (_state, preview, expectedSubtitle) => {
  localStorage.clear()
  ;(window as unknown as { conduit: unknown }).conduit = new Proxy(
    { platform: 'linux' } as Record<string, unknown>,
    { get: (target, key: string) => (key in target ? target[key] : () => () => {}) }
  )
  // Keep the renderer import out of the Node typecheck, as in botsHomeRender.test.ts.
  const path = '../src/renderer/src/components/BotsHome.tsx'
  const { BotsHome } = (await import(/* @vite-ignore */ path)) as { BotsHome: unknown }
  const bots = botsFromProfiles({ profiles: [{
    name: 'default',
    canonical_session: { id: 'chat-root', resolved_id: 'chat-tip', preview },
    last_session: { id: 'cron-run', preview: 'The greenhouse cron report is ready.' }
  }] })
  const onOpen = vi.fn()
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    act(() => root.render(createElement(BotsHome as never, {
      bots, error: null, runningProfiles: new Set(), rooms: [], canStartRooms: true,
      onOpen, onOpenRoom: () => {}, onCreateRoom: async () => ({}), side: {}
    } as never)))
    const row = host.querySelector<HTMLButtonElement>('button.bot-side-bot')!
    expect(row.querySelector('.row-title')?.textContent).toBe('Hermes')
    act(() => row.click())
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ name: 'default', botChatId: 'chat-tip' }))
    expect(row.querySelector('.meta')?.textContent ?? null).toBe(expectedSubtitle)
  } finally {
    act(() => root.unmount())
    host.remove()
  }
})

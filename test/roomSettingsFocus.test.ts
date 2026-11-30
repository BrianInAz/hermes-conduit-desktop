// @vitest-environment happy-dom
import { act, createElement, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import type { Room, RoomContext, Routing } from '../src/renderer/src/state/groups'

interface Props {
  room: Room
  context: RoomContext
  modes: Routing[]
  mainBot: string
  onSave: (save: Record<string, unknown>) => Promise<void>
  onClose: () => void
}

let RoomSettings: ComponentType<Props>
beforeAll(async () => {
  // Renderer TSX is checked separately from the node test project.
  const path = '../src/renderer/src/components/RoomSettings.tsx'
  ;({ RoomSettings } = await import(/* @vite-ignore */ path))
})

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  cleanup = undefined
  vi.unstubAllGlobals()
})

function openSettings() {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const props: Props = {
    room: { roomId: 'synthetic', name: 'Test room', members: [], disbanded: false, linked: false },
    context: { purpose: 'Initial purpose', notes: 'Example room notes', routing: 'everyone', leadMemberId: '', newerRouting: '' },
    modes: ['everyone'],
    mainBot: 'Hermes',
    onSave: vi.fn(async () => {}),
    onClose: vi.fn()
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  cleanup = () => {
    act(() => root.unmount())
    host.remove()
  }
  const draw = (onClose = props.onClose) => act(() => root.render(createElement(RoomSettings, { ...props, onClose })))
  draw()
  return { draw, host, onClose: props.onClose }
}

it.each([
  { label: 'the same close callback', replaceClose: false },
  { label: 'a new close callback', replaceClose: true }
])('keeps focus in Shared Notes on a rerender with $label', ({ replaceClose }) => {
  const { draw, host, onClose } = openSettings()
  const purpose = host.querySelector<HTMLInputElement>('input[aria-label="Purpose"]')!
  const notes = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Shared notes"]')!
  expect(document.activeElement).toBe(purpose)
  notes.focus()
  notes.setSelectionRange(7, 7)
  expect(document.activeElement).toBe(notes)

  draw(replaceClose ? vi.fn() : onClose)

  expect(host.querySelector('textarea')).toBe(notes)
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Shared notes')
  expect(notes.selectionStart).toBe(7)
  expect(notes.selectionEnd).toBe(7)
})

it('uses the latest close callback when Escape is pressed after a rerender', () => {
  const { draw, onClose } = openSettings()
  const latestClose = vi.fn()
  draw(latestClose)

  act(() => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))

  expect(latestClose).toHaveBeenCalledTimes(1)
  expect(onClose).not.toHaveBeenCalled()
})

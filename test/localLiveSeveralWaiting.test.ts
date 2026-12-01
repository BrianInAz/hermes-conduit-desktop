// @vitest-environment happy-dom
// Local Live's plain spoken answers while two approvals or two questions wait (#957): the
// speech server's turn reaches runTurn through the plugin's `conduit.turn` frame.
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PendingRequest } from '../src/shared/ipc'
import { NEEDS_INPUT_LINE } from '../src/renderer/src/state/localLive'
import { settle } from './hookHarness'

const locks: unknown[][] = []
vi.mock('../src/renderer/src/gateway', () => ({
  gateway: {
    http: async () => ({}),
    rpc: async (...args: unknown[]) => {
      locks.push(args)
      return { status: 'ok', remaining: [] }
    }
  },
  keptGateway: () => ({ http: async () => ({}) }),
  dashboardHttp: () => async () => ({}),
  GatewayError: class extends Error {}
}))
vi.mock('../src/renderer/src/state/voiceSave', async original => ({
  ...(await original<typeof import('../src/renderer/src/state/voiceSave')>()),
  saveCall: async () => undefined
}))

const approval = (id: string): PendingRequest => ({ id, method: 'approval', sessionId: 's', params: { description: `Approval ${id}`, command: '' }, receivedAt: 0 })
const question = (id: string): PendingRequest => ({
  id,
  method: 'clarify',
  sessionId: 's',
  params: { questions: [{ qid: 'one', question: `Question ${id}?`, choices: ['Paris', 'Rome'] }] },
  receivedAt: 0
})
// A held shared-browser press asks with Hermes' approval shape, beside Hermes' own approval.
const press = approval('conduit-ask-guard1')
const command = approval('authority-1')

beforeEach(() => {
  localStorage.clear()
  locks.length = 0
  const track = { stop() {}, getSettings: () => ({}), label: 'mic', enabled: true }
  ;(navigator as unknown as { mediaDevices: unknown }).mediaDevices = {
    getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] })
  }
  class Context {
    sampleRate = 16000
    currentTime = 0
    destination = {}
    baseLatency = 0
    outputLatency = 0
    createMediaStreamSource() {
      return { connect() {} }
    }
    createScriptProcessor() {
      return { connect() {}, disconnect() {}, bufferSize: 1024 }
    }
    close() {
      return Promise.resolve()
    }
  }
  ;(globalThis as unknown as { AudioContext: unknown }).AudioContext = Context
})

/** One call: the user says `words` while `requests` wait. What was answered, sent to the chat and said. */
async function turn(requests: PendingRequest[], words: string, arriving?: PendingRequest[]) {
  let listener: ((event: { id: string; type: string; data?: string }) => void) | null = null
  let frames: string[] = []
  const answerRequest = vi.fn(async (_id: string, _result: unknown) => true)
  ;(window as unknown as { conduit: unknown }).conduit = {
    liveOpen: async () => ({ ok: true, id: 'live-1' }),
    liveClose: () => {},
    liveSend: (_id: string, frame: string) => void frames.push(frame),
    onLive: (fn: typeof listener) => {
      listener = fn
      return () => {}
    },
    onEvent: () => () => {},
    httpOutcome: async () => ({ ok: true, result: {} }),
    answerRequest,
    dismissRequest: async () => undefined
  }
  const toChat: string[] = []
  // A path, not a static import: the node tsconfig the tests type-check under has no JSX.
  const path = '../src/renderer/src/components/LocalLiveCall.tsx'
  const { LocalLiveCall } = (await import(/* @vite-ignore */ path)) as Record<string, (props: unknown) => null>
  const host = document.createElement('div')
  const root = createRoot(host)
  const props = { chatId: 'c1', liveId: 's', items: [], onSay: (text: string) => void toChat.push(text), running: false, turnsDone: 0, lastReply: '', onEnd: () => {}, requests }
  act(() => root.render(createElement(LocalLiveCall as never, props)))
  for (let i = 0; i < 6; i++) await settle()
  frames = []
  await act(async () => listener!({ id: 'live-1', type: 'message', data: JSON.stringify({ type: 'conduit.turn', turn_id: 't1', text: words }) }))
  for (let i = 0; i < 6; i++) await settle()
  // What Hermes asks while the turn is still open, read out in it.
  if (arriving) {
    act(() => root.render(createElement(LocalLiveCall as never, { ...props, running: true, requests: arriving })))
    for (let i = 0; i < 6; i++) await settle()
  }
  const said = frames
    .map(frame => JSON.parse(frame) as { type: string; text?: string })
    .filter(frame => frame.type === 'conduit.turn.delta')
    .map(frame => frame.text)
    .join('')
  act(() => root.unmount())
  host.remove()
  return { answered: answerRequest.mock.calls, locked: [...locks], toChat, said }
}

describe("Local Live's plain answer while several things wait (#957)", () => {
  it('answers a lone open question (the path the fence guards)', async () => {
    const result = await turn([question('q1')], '2')
    expect(result.locked).toHaveLength(1)
    expect(result.toChat).toEqual([])
  })

  it('answers neither of two approvals, and the yes never reaches the chat', async () => {
    const result = await turn([press, command], 'yes')
    expect(result.answered).toEqual([])
    expect(result.toChat).toEqual([])
    expect(result.said).toBe(NEEDS_INPUT_LINE())
  })

  it('answers neither of two open questions, and the choice never reaches the chat', async () => {
    const result = await turn([question('q2'), question('q3')], '2')
    expect(result.locked).toEqual([])
    expect(result.toChat).toEqual([])
    expect(result.said).toBe(NEEDS_INPUT_LINE())
  })

  it('answers nothing with two approvals beside a question', async () => {
    const result = await turn([press, command, question('q4')], '2')
    expect(result.answered).toEqual([])
    expect(result.locked).toEqual([])
    expect(result.toChat).toEqual([])
    expect(result.said).toBe(NEEDS_INPUT_LINE())
  })

  it('reads out a lone approval that arrives mid-turn, and asks for a yes', async () => {
    const result = await turn([], 'clean up the build', [command])
    expect(result.said).toContain('Approval authority-1')
    expect(result.said).not.toContain(NEEDS_INPUT_LINE())
  })

  it('names the cards, not a yes, when two approvals arrive mid-turn', async () => {
    const result = await turn([], 'clean up the build', [press, command])
    expect(result.said).toBe(NEEDS_INPUT_LINE())
  })

  it('names the cards, not the question, when two questions arrive mid-turn', async () => {
    const result = await turn([], 'clean up the build', [question('q7'), question('q8')])
    expect(result.said).toBe(NEEDS_INPUT_LINE())
  })

  it('still takes a yes for a lone approval beside two questions', async () => {
    const result = await turn([command, question('q5'), question('q6')], 'yes')
    expect(result.answered).toEqual([['authority-1', { choice: 'once' }]])
    expect(result.locked).toEqual([])
    expect(result.toChat).toEqual([])
  })
})

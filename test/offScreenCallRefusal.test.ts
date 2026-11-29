import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const source = (name: string) => readFileSync(new URL(`../src/renderer/src/${name}`, import.meta.url), 'utf8')

it('re-derives a call’s bot chat from the loaded roster', () => {
  const app = source('App.tsx')
  expect(app).toContain('roster.bots?.some(bot => bot.botChatId === callTarget.id)')
})

it('restores a refused send’s picture and skips the generic line', () => {
  const call = source('components/ChatCall.tsx')
  const body = call.match(/const sayToChat[\s\S]*?return sent !== false/)?.[0] ?? ''
  expect(body).toContain('if (sent === SEND_REFUSED)')
  expect(body).toContain('restorePicture()')
  expect(body).not.toMatch(/if \(sent === false\) tell\(/)
})

it('uses the shared reset rule at all three send sites', () => {
  for (const file of ['App.tsx', 'components/ChatWindow.tsx'])
    expect(source(file)).toContain('botChatResetRefused(')
  expect(source('App.tsx')).toContain('return SEND_REFUSED')
})

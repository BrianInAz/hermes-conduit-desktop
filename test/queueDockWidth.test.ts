import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const css = readFileSync(new URL('../src/renderer/src/styles/app.css', import.meta.url), 'utf8')
const rule = (selector: string) => css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`))?.[1] ?? ''

it('keeps the queued-message panel as wide as the composer and centered with it (desktop 811)', () => {
  expect(rule('.composer')).toMatch(/max-width:\s*var\(--composer-max-width\)/)
  expect(rule('.composer-wrap')).toMatch(/padding:\s*10px var\(--composer-inline-padding\) 20px/)
  const dock = rule('.queue-dock')
  expect(dock).toMatch(/max-width:\s*var\(--composer-max-width\)/)
  expect(dock).toMatch(/width:\s*calc\(100% - 2 \* var\(--composer-inline-padding\)\)/)
  expect(dock).toMatch(/margin:\s*0 auto 6px/)
})

it('lets a long queued message wrap so Remove from queue stays inside the panel', () => {
  expect(rule('.queue-row')).toMatch(/flex-wrap:\s*wrap/)
  expect(rule('.queue-text')).toMatch(/overflow-wrap:\s*anywhere/)
})

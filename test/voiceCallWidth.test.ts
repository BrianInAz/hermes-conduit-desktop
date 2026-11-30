import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const css = readFileSync(new URL('../src/renderer/src/styles/app.css', import.meta.url), 'utf8')

it('sizes and centers the in-chat voice call using the composer’s width and gutters', () => {
  const call = css.match(/(?:^|\n)\.voice-call\s*\{([^}]*)\}/)?.[1] ?? ''
  expect(call).toMatch(/width:\s*calc\(100% - 2 \* var\(--composer-inline-padding\)\)/)
  expect(call).toMatch(/max-width:\s*var\(--composer-max-width\)/)
  expect(call).toMatch(/margin:\s*0 auto 10px/)
})

it('sizes the "call in another chat" strip like the call panel and the composer', () => {
  const strip = css.match(/(?:^|\n)\.call-elsewhere\s*\{([^}]*)\}/)?.[1] ?? ''
  expect(strip).toMatch(/width:\s*calc\(100% - 2 \* var\(--composer-inline-padding\)\)/)
  expect(strip).toMatch(/max-width:\s*var\(--composer-max-width\)/)
  expect(strip).toMatch(/margin:\s*0 auto 6px/)
})

it("sizes a Live call's on-screen cards like the call panel and the composer", () => {
  const cards = css.match(/(?:^|\n)\.screen-cards\s*\{([^}]*)\}/)?.[1] ?? ''
  expect(cards).toMatch(/width:\s*calc\(100% - 2 \* var\(--composer-inline-padding\)\)/)
  expect(cards).toMatch(/max-width:\s*var\(--composer-max-width\)/)
  expect(cards).toMatch(/margin:\s*0 auto 8px/)
})

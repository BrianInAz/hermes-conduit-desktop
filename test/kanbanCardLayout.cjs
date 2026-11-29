// Run after pnpm build: pnpm exec electron test/kanbanCardLayout.cjs
// On headless Linux, prefix with xvfb-run -a. Pass an optional PNG path to capture the board.
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { app, BrowserWindow, nativeTheme } = require('electron')
const userData = mkdtempSync(join(tmpdir(), 'conduit-kanban-layout-'))
app.setPath('userData', userData)

// Only the desktop preload/dashboard boundary is mocked; the built app owns the UI.
function mockDashboard() {
  const board = {
    columns: [
      { name: 'blocked', tasks: [
        { id: 'moon', title: 'Check the lunar greenhouse manifest', status: 'blocked', latest_summary: 'Waiting on sample ID: ' + 'MOONBASE0248'.repeat(12) },
        { id: 'fern', title: 'Inspect the seed trays', status: 'blocked', latest_summary: 'Waiting for the fictional botany team to label the trays.' }
      ] },
      { name: 'done', tasks: [
        { id: 'beacon', title: 'Archive the practice beacon receipt', status: 'done', latest_summary: 'Filed mock receipt: ' + '7b1d4e2c8a90'.repeat(12) },
        { id: 'signs', title: 'Print signs for the observatory', status: 'done', latest_summary: 'Printed a set of fictional labels for the observatory, including the east entrance, the model rocket gallery, and the spare telescope cabinet.' }
      ] }
    ]
  }
  const noop = () => {}
  const unsubscribe = () => noop
  const empty = async () => []
  const unsupported = async () => ({ ok: false, code: 404, error: 'Not supplied by the layout test' })
  window.conduit = new Proxy({
    platform: 'linux',
    language: { choice: 'en', resolved: 'en' },
    theme: 'dark',
    status: async () => ({ phase: 'open', url: 'https://layout-test.invalid' }),
    keptHosts: empty,
    chatWindows: empty,
    screenWindows: empty,
    requests: empty,
    deviceReports: async () => ({ reports: [], offered: [] }),
    takeLinkUrl: async () => null,
    window: { show: noop },
    wake: { listen: noop, onHeard: unsubscribe },
    pcControl: { state: async () => null, onState: unsubscribe, onStopped: unsubscribe },
    updates: { state: async () => null, onState: unsubscribe },
    rpcOutcome: unsupported,
    httpOutcome: async (method, path) => {
      if (method === 'GET' && path === '/api/plugins/kanban/board') return { ok: true, result: board }
      if (method === 'GET' && path === '/api/plugins/kanban/boards') {
        return { ok: true, result: { boards: [{ slug: 'demo', name: 'Orbital Garden (demo)', is_current: true }] } }
      }
      return unsupported()
    }
  }, {
    get(target, key) {
      if (key in target) return target[key]
      if (typeof key !== 'string') return undefined
      if (/^on[A-Z]/.test(key)) return unsubscribe
      if (/^set[A-Z]/.test(key)) return noop
    }
  })
}

async function waitFor(read, label) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await read()
    if (result) return result
    await delay(50)
  }
  throw new Error(`Timed out waiting for ${label}`)
}

async function run() {
  nativeTheme.themeSource = 'dark'
  const win = new BrowserWindow({
    width: 1024, height: 620, useContentSize: true,
    webPreferences: { partition: 'kanban-layout-test' }
  })
  // In-memory partition, no real preload, no live connections.
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_request, done) => done({ cancel: true }))
  // Give DevTools an initialized page before registering the test-only bridge.
  await win.loadURL('about:blank')
  const { debugger: devtools } = win.webContents
  win.webContents.on('console-message', event => {
    if (event.level === 'error') console.error(event.message)
  })
  devtools.attach()
  await devtools.sendCommand('Page.enable')
  await devtools.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: `(${mockDashboard})()` })
  await win.loadFile(join(__dirname, '../out/renderer/index.html'))
  const evaluate = script => win.webContents.executeJavaScript(script)
  await waitFor(() => evaluate(`(() => {
    const tab = document.querySelector('button[aria-label="Tasks"], button[title="Tasks"]')
    if (!tab) return false
    tab.click()
    return true
  })()`), 'the Tasks tab')
  await waitFor(() => evaluate(`document.querySelectorAll('.lane .card-summary').length === 4`), 'four board summaries')

  // React's DOM is ready before the compositor has necessarily presented it.
  await evaluate('document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))')
  if (process.argv[2]) await writeFile(process.argv[2], (await win.webContents.capturePage()).toPNG(), { mode: 0o600 })

  const cards = await evaluate(`Array.from(document.querySelectorAll('.lane .card-summary'), summary => {
    const card = summary.closest('.card').getBoundingClientRect()
    const box = summary.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(summary)
    const lines = [...range.getClientRects()]
    const lane = summary.closest('.lane').querySelector('.lane-title').textContent
    const lineHeight = parseFloat(getComputedStyle(summary).lineHeight)
    return {
      lane,
      title: summary.closest('.card').querySelector('.card-title').textContent,
      boxOverflow: Math.max(0, card.left - box.left, box.right - card.right),
      textOverflow: Math.max(0, ...lines.flatMap(line => [box.left - line.left, line.right - box.right])),
      visibleLines: box.height / lineHeight,
      laidOutLines: new Set(lines.map(line => line.top)).size
    }
  })`)
  console.table(cards)
  const findCard = title => {
    const card = cards.find(card => card.title === title)
    assert.ok(card, `Missing fixture card: ${title}`)
    return card
  }
  const long = [findCard('Check the lunar greenhouse manifest'), findCard('Archive the practice beacon receipt')]
  assert.deepEqual(long.map(card => card.lane), ['Blocked', 'Done'])
  assert.ok(cards.every(card => card.boxOverflow <= 1 && card.textOverflow <= 1), 'Summary text must stay inside the card')
  for (const card of long) {
    assert.equal(card.visibleLines, 3, `${card.lane} summary must show three lines`)
    assert.ok(card.laidOutLines > 3, `${card.lane} summary must actually be truncated`)
  }
  const shortProse = findCard('Inspect the seed trays')
  assert.equal(shortProse.visibleLines, shortProse.laidOutLines, 'Short prose keeps its natural height')
  assert.ok(shortProse.visibleLines < 3, 'Short prose is not padded to three lines')
  const longProse = findCard('Print signs for the observatory')
  assert.equal(longProse.visibleLines, 3, 'Long prose keeps the three-line clamp')
  assert.ok(longProse.laidOutLines > 3, 'Long prose must actually be truncated')
}

function finish(code) {
  for (const win of BrowserWindow.getAllWindows()) win.destroy()
  rmSync(userData, { recursive: true, force: true })
  app.exit(code)
}

app.whenReady().then(run).then(() => finish(0), error => {
  console.error(error)
  finish(1)
})

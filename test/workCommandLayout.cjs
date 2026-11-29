// After pnpm build: pnpm exec electron test/workCommandLayout.cjs [--screenshot]
// On headless Linux, prefix with xvfb-run -a. --screenshot prints a new temporary PNG path.
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { app, BrowserWindow, nativeTheme } = require('electron')
// Electron may leave launcher flags before the script in argv.
const scriptIndex = process.argv.findIndex(arg => resolve(arg) === __filename)
const args = process.argv.slice(scriptIndex + 1)
if (scriptIndex === -1 || (args.length !== 0 && (args.length !== 1 || args[0] !== '--screenshot'))) {
  console.error('Usage: electron test/workCommandLayout.cjs [--screenshot]')
  process.exit(2)
}
const capture = args.length === 1
const userData = mkdtempSync(join(tmpdir(), 'conduit-work-layout-'))
app.setPath('userData', userData)
app.setPath('sessionData', userData)

// Mock the desktop bridge only; the built renderer draws the Bot Chat and Work sidebar.
function mockDashboard() {
  const command = 'terminal: command: orbit-survey --sector ' + 'MOONBASE0248'.repeat(10)
  const work = [
    { ref: 'W21', title: 'Review the lunar greenhouse map', step: command, result: 'Fictional greenhouse report.', session_id: 'layout-long' },
    { ref: 'W22', title: 'Scan the seed trays', step: 'Scan', session_id: 'layout-short' },
    { ref: 'W23', title: 'Archive the practice beacon', session_id: 'layout-idle' },
    { ref: 'W24', title: 'Inspect the observatory', checklist: [{ text: command, state: 'doing' }], pinned: true, session_id: 'layout-pinned' },
    { ref: 'W25', title: 'Scan the spare trays', step: 'Scan', pinned: true, session_id: 'layout-pinned-short' }
  ].map(item => ({ ...item, kind: 'workstream', status: 'running' }))
  const noop = () => {}
  const unsubscribe = () => noop
  const empty = async () => []
  const unsupported = async () => ({ ok: false, code: 404, error: 'Not supplied by the layout test' })
  window.layoutChatOpens = []
  if (location.protocol === 'file:') localStorage.setItem('conduit.panelWidth', '540')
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
    chatWindowOnTop: async () => false,
    openChat: request => { window.layoutChatOpens.push(request) },
    window: { show: noop },
    wake: { listen: noop, onHeard: unsubscribe },
    pcControl: { state: async () => null, onState: unsubscribe, onStopped: unsubscribe },
    updates: { state: async () => null, onState: unsubscribe },
    rpcOutcome: unsupported,
    httpOutcome: async (method, path) => {
      const [route, query] = path.split('?')
      if (method === 'GET' && route === '/api/plugins/conduit_push/workstreams') {
        if (new URLSearchParams(query).has('resolved')) return { ok: true, result: { work: [] } }
        return { ok: true, result: { work, counts: { working: work.length } } }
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

function measureRows() {
  const panel = document.querySelector('.work-panel')
  const rect = element => element.getBoundingClientRect().toJSON()
  const text = element => element && ({
    ...rect(element), content: element.textContent, title: element.title, client: element.clientWidth, scroll: element.scrollWidth,
    overflow: getComputedStyle(element).overflowX, ellipsis: getComputedStyle(element).textOverflow
  })
  return {
    panel: rect(panel),
    rows: Array.from(panel.querySelectorAll('.work-card-head'), head => {
      const card = head.closest('.work-card')
      const details = card.querySelector('.work-card-more')
      const disclosure = rect(details)
      const pin = head.querySelector('[aria-label="Pinned"]')
      return {
        ref: text(head.querySelector('.work-ref')), card: rect(card), head: rect(head),
        line: rect(head.querySelector('.work-card-line')), section: card.closest('section').querySelector('h3').textContent,
        preview: text(head.querySelector('.work-card-line .meta:not([aria-label])')), pin: pin && rect(pin),
        chip: rect(head.querySelector('.status-chip')), status: text(head.querySelector('.status-chip-text')),
        disclosure, hit: details.contains(document.elementFromPoint(disclosure.left + disclosure.width / 2, disclosure.top + disclosure.height / 2))
      }
    })
  }
}

async function run() {
  nativeTheme.themeSource = 'dark'
  const win = new BrowserWindow({
    width: 730, height: 700, useContentSize: true,
    webPreferences: { partition: 'work-layout-test' }
  })
  // In-memory partition, no real preload, no live connections.
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_request, done) => done({ cancel: true }))
  await win.loadURL('about:blank')
  const { debugger: devtools } = win.webContents
  win.webContents.on('console-message', event => {
    if (event.level === 'error') console.error(event.message)
  })
  devtools.attach()
  await devtools.sendCommand('Page.enable')
  await devtools.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: `(${mockDashboard})()` })
  const chat = { id: 'layout-bot-chat', botChat: true, title: 'Orbital Garden', author: 'Demo Bot' }
  await win.loadFile(join(__dirname, '../out/renderer/index.html'), { hash: `chat=${encodeURIComponent(JSON.stringify(chat))}` })
  const evaluate = script => win.webContents.executeJavaScript(script)
  await waitFor(() => evaluate(`(() => {
    const toggle = document.querySelector('button[aria-label="Show side panel"]')
    if (!toggle?.querySelector('.chat-head-dot')) return false
    toggle.click()
    return true
  })()`), 'the Bot Chat side panel toggle')
  await waitFor(() => evaluate(`document.querySelectorAll('.work-panel .work-card-head').length === 5`), 'five work cards')

  const layouts = []
  for (const [width, panelWidth] of [[730, 300], [1100, 540]]) {
    win.setContentSize(width, 700)
    await waitFor(() => evaluate(`innerWidth === ${width} && Math.abs(document.querySelector('.work-panel').getBoundingClientRect().width - ${panelWidth}) <= 2`), `${panelWidth}px Work sidebar`)
    await evaluate('document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))')
    const { panel, rows } = await evaluate(`(${measureRows})()`)
    layouts.push(rows)
    console.table(rows.map(row => ({
      ref: row.ref.content, panel: panel.width, preview: row.preview?.client, textWidth: row.preview?.scroll,
      pastHead: Math.round(row.line.right - row.head.right),
      pastDetails: row.preview ? Math.round(row.preview.right - row.disclosure.left) : null,
      status: row.status.client, details: row.disclosure.width, hit: row.hit
    })))
    if (width === 1100 && capture) {
      const { left, top, width: w, height } = panel
      const image = await win.webContents.capturePage({ x: Math.floor(left), y: Math.floor(top), width: Math.floor(w), height: Math.floor(height) })
      const screenshot = join(mkdtempSync(join(tmpdir(), 'conduit-work-screenshot-')), 'work-sidebar.png')
      await writeFile(screenshot, image.toPNG(), { flag: 'wx', mode: 0o600 })
      console.log(`Screenshot: ${screenshot}`)
    }
  }

  for (const rows of layouts) {
    const [long, short, idle, pinned, pinnedShort] = ['W21', 'W22', 'W23', 'W24', 'W25'].map(ref => rows.find(row => row.ref.content === ref))
    assert.equal(long.section, 'Active')
    assert.equal(pinned.section, 'Pinned')
    assert.equal(pinnedShort.section, 'Pinned')
    for (const row of [long, short, idle, pinned, pinnedShort]) {
      assert.ok(row.line.right <= row.head.right + 1, `${row.ref.content} metadata must fit the card head`)
      assert.ok(row.disclosure.right <= row.card.right && row.hit, `${row.ref.content} disclosure must stay inside the card and be clickable`)
      assert.equal(row.disclosure.width, idle.disclosure.width)
      assert.ok(Math.abs(row.disclosure.right - idle.disclosure.right) <= 1, 'Disclosure position must not depend on activity text')
      assert.equal(row.status.content, 'Working')
      assert.ok(row.status.scroll <= row.status.client + 1, 'The normal Working chip must remain readable')
      assert.ok(Math.abs(row.chip.right - idle.chip.right) <= 1, 'Status position must not depend on activity text')
      assert.ok(row.chip.right <= row.disclosure.left, 'Status and disclosure must not overlap')
    }
    for (const row of [long, pinned]) {
      assert.ok(row.preview.client > 0 && row.preview.scroll > row.preview.client, 'Long activity must be constrained')
      assert.equal(row.preview.overflow, 'hidden')
      assert.equal(row.preview.ellipsis, 'ellipsis')
      assert.equal(row.preview.title, row.preview.content, 'The preview tooltip exposes the full activity')
      assert.ok(row.preview.right <= (row.pin ?? row.chip).left, 'Activity must not overlap trailing controls')
    }
    assert.ok(pinned.pin.width >= 12 && pinned.pin.right <= pinned.chip.left, 'Pin stays visible before the status chip')
    for (const row of [short, pinnedShort]) {
      assert.equal(row.preview.content, 'Scan')
      assert.ok(row.preview.scroll <= row.preview.client + 1,
        `${row.ref.content} short activity needs ${row.preview.scroll}px, got ${row.preview.client}px`)
    }
    assert.equal(idle.preview, null)
  }
  assert.ok(layouts[1].find(row => row.ref.content === 'W21').preview.client > layouts[0].find(row => row.ref.content === 'W21').preview.client,
    'A wider sidebar gives the preview more room')

  const click = async selector => {
    const { x, y } = await evaluate(`(() => {
      const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()
      return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) }
    })()`)
    win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
    win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
  }
  win.setContentSize(730, 700)
  await waitFor(() => evaluate('innerWidth === 730 && document.querySelector(".work-panel").getBoundingClientRect().width === 300'), 'narrow sidebar for pointer interaction')
  win.webContents.focus()
  const key = async (key, code, windowsVirtualKeyCode) => {
    const data = { key, code, windowsVirtualKeyCode }
    await devtools.sendCommand('Input.dispatchKeyEvent', { ...data, type: 'rawKeyDown' })
    if (key === 'Enter') await devtools.sendCommand('Input.dispatchKeyEvent', { ...data, type: 'char', text: '\r' })
    await devtools.sendCommand('Input.dispatchKeyEvent', { ...data, type: 'keyUp' })
  }
  const openWithKeyboard = async ref => {
    await evaluate(`document.querySelector('[data-work-ref="${ref}"]').focus()`)
    await key('Tab', 'Tab', 9)
    await waitFor(() => evaluate(`document.activeElement.matches('[aria-label="${ref}: Details"]')`), `${ref} Details in keyboard tab order`)
    await key('Enter', 'Enter', 13)
    await waitFor(() => evaluate(`document.activeElement.matches('[aria-expanded="true"][aria-controls="work-details-${ref}"]') &&
      !!document.getElementById('work-details-${ref}')`), `expanded ${ref} details`)
    assert.ok(await evaluate(`(() => {
      const preview = document.querySelector('[data-work-ref="${ref}"] .work-card-activity')
      const full = [...document.querySelectorAll('#work-details-${ref} *')].find(e => !e.children.length && e.textContent === preview.textContent)
      return full && full.getBoundingClientRect().height > 0 && full.scrollWidth <= full.clientWidth + 1
    })()`), `${ref} keyboard disclosure shows the entire command without horizontal clipping`)
  }
  await openWithKeyboard('W24')
  await key('Enter', 'Enter', 13)
  await waitFor(() => evaluate(`!document.getElementById('work-details-W24')`), 'keyboard collapse of pinned details')
  await openWithKeyboard('W21')
  assert.ok(await evaluate(`document.getElementById('work-details-W21').textContent.includes('Fictional greenhouse report.')`))
  assert.deepEqual(await evaluate('window.layoutChatOpens'), [], 'Disclosure does not open the chat')
  await click('button[aria-label="W21: Details"]')
  await waitFor(() => evaluate(`document.querySelector('[aria-label="W21: Details"][aria-expanded="false"]') !== null &&
    !document.getElementById('work-details-W21')`), 'collapsed work details')
  await click('button[data-work-ref="W21"]')
  await waitFor(() => evaluate(`window.layoutChatOpens.some(request => request.storedId === 'layout-long' && request.workstream)`), 'workstream chat request from card head')
  console.log('Work card layout and interaction assertions passed')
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

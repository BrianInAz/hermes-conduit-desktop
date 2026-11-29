// After pnpm build: pnpm exec electron test/chatQueueLayout.cjs
// Optional captures (new files only): --wide-png=wide.png --narrow-png=narrow.png
// On headless Linux use xvfb-run -a -s '-screen 0 1600x900x24'.
const assert = require('node:assert/strict')
const { mkdtemp, rm, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { app, BrowserWindow, nativeTheme } = require('electron')

// Keep Electron alive to finish cleaning its temporary profile and return the test result.
app.on('window-all-closed', () => {})

// Serve fictional replies at the preload boundary; mount the ordinary built Bot Chat renderer.
function mockDashboard() {
  const noop = () => {}
  const events = new Set()
  const sessionId = 'demo-orbital-garden'
  const emit = (type, payload) => events.forEach(fn => fn({ session_id: sessionId, type, payload }))
  const success = result => ({ ok: true, result })
  const unsupported = async () => ({ ok: false, code: 404, error: 'Not supplied by the layout test' })
  const empty = async () => []
  window.cancelled = []
  window.conduit = new Proxy({
    platform: 'linux',
    language: { choice: 'en', resolved: 'en' },
    theme: 'dark',
    status: async () => ({ phase: 'open', url: 'https://layout-test.invalid', sessionAuthority: true }),
    keptHosts: empty,
    requests: empty,
    chatWindows: empty,
    chatWindowOnTop: async () => false,
    screenWindows: empty,
    window: { show: noop },
    pcControl: { state: async () => null, onState: () => noop, onStopped: () => noop },
    onEvent: fn => { events.add(fn); return () => events.delete(fn) },
    httpOutcome: unsupported,
    rpcOutcome: async (method, params) => {
      if (method === 'session.resume') return success({
        session_id: sessionId, stored_session_id: sessionId, running: true, pending: [],
        messages: [
          { role: 'user', content: 'Review the fictional lunar greenhouse checklist.' }
        ]
      })
      if (method === 'prompt.submit') {
        const admission_id = 'demo-follow-up'
        setTimeout(() => emit('session.info', { pending: [{
          admission_id, text: params.text, status: 'queued', sequence: 1, controls: ['replace', 'steer']
        }] }), 25)
        return success({ status: 'queued', admission_id })
      }
      if (method === 'prompt.cancel') {
        window.cancelled.push(params)
        return success({ status: 'cancelled' })
      }
      return unsupported()
    }
  }, {
    get(target, key) {
      if (key in target) return target[key]
      if (typeof key !== 'string') return undefined
      if (/^on[A-Z]/.test(key)) return () => noop
      if (/^set[A-Z]/.test(key)) return noop
    }
  })
}

async function waitFor(read, label) {
  for (let i = 0; i < 100; i++) {
    const result = await read()
    if (result) return result
    await delay(50)
  }
  throw new Error(`Timed out waiting for ${label}`)
}

function screenshotPath(name) {
  // Electron flags can shift the script's position in argv. Never use positional paths.
  const prefix = `--${name}-png=`
  const options = process.argv.slice(1).filter(arg => arg === prefix.slice(0, -1) || arg.startsWith(prefix))
  if (!options.length) return undefined
  const path = options[0].slice(prefix.length)
  if (options.length !== 1 || !/\.png$/i.test(path)) {
    throw new Error(`Use ${prefix}<new file.png> at most once`)
  }
  return path
}

async function run() {
  const widePath = screenshotPath('wide')
  const narrowPath = screenshotPath('narrow')
  nativeTheme.themeSource = 'dark'
  const win = new BrowserWindow({ width: 1400, height: 720, useContentSize: true,
    webPreferences: { partition: 'queue-layout-test' } })
  const contents = win.webContents
  contents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_request, done) => done({ cancel: true }))
  contents.on('console-message', event => { if (event.level === 'error') console.error(event.message) })
  await win.loadURL('about:blank')
  const devtools = contents.debugger
  devtools.attach()
  await devtools.sendCommand('Page.enable')
  await devtools.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: `(${mockDashboard})()` })
  await win.loadFile(join(__dirname, '../out/renderer/index.html'), { hash: `chat=${encodeURIComponent(JSON.stringify({
    id: 'demo-orbital-garden', author: 'Orbital Garden (demo)', botChat: true
  }))}` })
  const evaluate = script => contents.executeJavaScript(script)
  await waitFor(() => evaluate(`document.body.innerText.includes('Review the fictional lunar greenhouse checklist.') && !!document.querySelector('.composer textarea:not(:disabled)')`), 'a busy Bot Chat and its composer')
  await evaluate(`document.querySelector('.composer textarea').focus()`)
  const message = 'Also check sample ID ' + 'LUNAR-'.repeat(3) + 'GREENHOUSE042'.repeat(17) + ' before packing the seed trays.'
  await contents.insertText(message)
  contents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' })
  contents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' })
  await waitFor(() => evaluate(`document.querySelector('.queue-row .queue-text')?.textContent === ${JSON.stringify(message)}`), 'the submitted follow-up in the queue')
  assert.equal(await evaluate(`document.querySelector('.composer textarea').value`), '')
  const measure = () => evaluate(`(() => {
    const row = document.querySelector('.queue-row');
    const text = row.querySelector('.queue-text');
    const remove = row.querySelector('button.danger');
    const rect = el => el.getBoundingClientRect().toJSON();
    const b = rect(remove);
    const preview = rect(text);
    const range = document.createRange();
    range.selectNodeContents(text);
    const visibleLines = [...range.getClientRects()].filter(r => r.top < preview.bottom);
    return {
      viewport: [innerWidth, innerHeight],
      dock: rect(row.closest('.queue-dock')), row: rect(row), composer: rect(document.querySelector('.composer')),
      text: preview, remove: b, visibleLines: new Set(visibleLines.map(r => r.top)).size,
      textFits: visibleLines.every(r => r.left >= preview.left - 1 && r.right <= preview.right + 1),
      canClickRemove: document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === remove
    };
  })()`)
  const capture = async path => {
    if (!path) return
    await evaluate('document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))')
    await writeFile(path, (await contents.capturePage()).toPNG(), { flag: 'wx', mode: 0o600 })
  }
  await capture(widePath)
  const wide = await measure()
  win.setContentSize(360, 720)
  await waitFor(() => evaluate('innerWidth === 360'), 'narrow viewport')
  await capture(narrowPath)
  const narrow = await measure()
  const { x, y, width, height } = narrow.remove
  const point = { x: Math.round(x + width / 2), y: Math.round(y + height / 2), button: 'left', clickCount: 1 }
  contents.sendInputEvent({ type: 'mouseDown', ...point })
  contents.sendInputEvent({ type: 'mouseUp', ...point })
  await waitFor(() => evaluate(`!document.querySelector('.queue-dock')`), 'Remove from queue to clear the dock')
  assert.deepEqual(await evaluate('window.cancelled'), [{ session_id: 'demo-orbital-garden', admission_id: 'demo-follow-up' }])
  assert.ok(await evaluate(`!!document.querySelector('.composer textarea:not(:disabled)')`))
  for (const m of [wide, narrow]) console.log(JSON.stringify({ viewport: m.viewport,
    queue: [m.dock.left, m.dock.right], row: [m.row.left, m.row.right], composer: [m.composer.left, m.composer.right],
    textWidth: m.text.width, visibleLines: m.visibleLines, textFits: m.textFits, canClickRemove: m.canClickRemove }))
  for (const m of [wide, narrow]) {
    for (const edge of ['left', 'right']) {
      assert.ok(Math.abs(m.dock[edge] - m.composer[edge]) <= 1, `Queue and composer ${edge} edges align at ${m.viewport[0]} px`)
      assert.ok(Math.abs(m.row[edge] - m.composer[edge]) <= 1, `Queue row and composer ${edge} edges align at ${m.viewport[0]} px`)
    }
    assert.ok(m.canClickRemove && m.remove.left >= m.row.left && m.remove.right <= m.row.right,
      `Remove from queue stays usable at ${m.viewport[0]} px`)
    assert.ok(m.visibleLines === 2 && m.textFits && m.text.width >= 120,
      `Long queued text has a usable, wrapped two-line preview at ${m.viewport[0]} px`)
  }
}

;(async () => {
  const userData = await mkdtemp(join(tmpdir(), 'conduit-queue-layout-'))
  app.setPath('userData', userData)
  let code = 0
  try {
    await app.whenReady()
    await run()
  } catch (error) {
    console.error(error)
    code = 1
  } finally {
    for (const win of BrowserWindow.getAllWindows()) win.destroy()
    await rm(userData, { recursive: true, force: true })
    app.exit(code)
  }
})()

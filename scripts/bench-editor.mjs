// Run after npm run build. Linux RSS uses /proc and Chromium CDP renderer process IDs.
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, writeFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir, cpus } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'

const mib = 1024 ** 2
const now = () => performance.now()
const round = n => Number(n.toFixed(2))
const quantile = (samples, q = 0.5) => {
  assert.ok(samples.length)
  const sorted = [...samples].sort((a, b) => a - b)
  return round(sorted[Math.ceil(q * sorted.length) - 1])
}

if (process.send && process.argv[2] === '--server') {
  const { default: Database } = await import('better-sqlite3')
  const entry = pathToFileURL(resolve('server/dist/index.js'))
  const { OfflineVault } = await import(new URL('./persistence/vault-crypto.js', entry))
  const spans = []
  for (const [obj, method] of [[Database.prototype, 'serialize'], [OfflineVault.prototype, 'saveDatabase']]) {
    const original = obj[method]
    obj[method] = function (...args) {
      const start = now()
      const value = original.apply(this, args)
      spans.push({ method, ms: now() - start, bytes: (value ?? args[0]).length })
      return value
    }
  }
  process.on('message', () => {
    const { user, system } = process.cpuUsage()
    process.send({ spans: spans.splice(0), cpu: (user + system) / 1000, rss: process.memoryUsage().rss / mib })
  })
  await import(entry)
} else {
  await benchmark()
}

async function benchmark() {
  const socket = createServer().listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const port = String(socket.address().port)
  await new Promise(resolve => socket.close(resolve))
  const origin = 'http://127.0.0.1:' + port
  const root = mkdtempSync(join(tmpdir(), 'cathub-profile-'))
  const server = fork(process.argv[1], ['--server'], {
    cwd: process.env.BENCH_BUILD || process.cwd(), stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    env: { ...process.env, HOME: root, USERPROFILE: root, DATA_DIR: root, UPLOAD_DIR: join(root, 'uploads'),
      CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '', PORT: port, HOST: '127.0.0.1', PUBLIC_ORIGIN: origin }
  })
  const stats = async () => {
    const result = once(server, 'message')
    server.send('sample')
    return (await result)[0]
  }
  const api = async (path, method = 'GET', data) => {
    const response = await fetch(origin + '/api' + path, {
      method, headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(data)
    })
    if (!response.ok) throw Error(path + ' ' + response.status + ' ' + (await response.text()).slice(0, 200))
    return (await response.json()).page
  }
  let browser
  try {
    for (let i = 0; i < 150; i++) {
      if (await fetch(origin + '/api/health').then(r => r.ok).catch(() => false)) break
      await wait(100)
    }
    const paragraph = 'Estudo de história e cultura. The book is on the table. '.repeat(10).slice(0, 499) + ' '
    const create = (size, title) => api('/pages', 'POST', { title, content: {
      type: 'doc', content: Array.from({ length: size / 500 }, () => ({
        type: 'paragraph', content: [{ type: 'text', text: paragraph }]
      }))
    } })
    const notes = []
    for (const size of [10000, 100000, 1000000]) notes.push((await create(size, String(size))).id)
    const small = []
    for (let i = 0; i < 16; i++) small.push((await create(10000, 'Switch ' + i)).id)
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const chrome = await browser.newBrowserCDPSession()
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Performance.enable')
    await page.addInitScript(() => {
      window.editors = []
      const samples = window.samples = { input: [], patches: [], drafts: [], cleanup: [], workers: 0, words: 0, blocks: 0 }
      document.addEventListener('beforeinput', () => {
        const start = performance.now()
        samples.last = start
        requestAnimationFrame(() => samples.input.push(performance.now() - start))
      }, true)
      const send = Worker.prototype.postMessage
      Worker.prototype.postMessage = function (data, ...args) {
        if (data?.kind === 'check') { samples.workers++; samples.words += data.words?.length ?? 0; samples.blocks = (samples.blocks || 0) + (data.texts?.length ?? 0) }
        return send.call(this, data, ...args)
      }
      const fetch = window.fetch.bind(window)
      window.fetch = async (url, opts) => {
        const started = performance.now()
        const result = await fetch(url, opts)
        if (result.ok && typeof url === 'string' && url.startsWith('/api/pages/')) {
          const end = performance.now()
          if (opts?.method === 'PATCH') samples.patches.push([end - samples.last, end - started])
          if (opts?.method === 'POST' && url.endsWith('/drafts')) {
            if (opts.body.includes('"remove":true')) samples.cleanup.push(end - samples.last)
            else samples.drafts.push(end - started)
          }
        }
        return result
      }
    })
    const snapshot = async (gc = false) => {
      if (gc) {
        await cdp.send('HeapProfiler.collectGarbage')
        await cdp.send('HeapProfiler.collectGarbage')
      }
      const { processInfo } = await chrome.send('SystemInfo.getProcessInfo')
      const renderers = processInfo.filter(p => p.type === 'renderer')
      const { usedSize } = await cdp.send('Runtime.getHeapUsage')
      const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters')
      const { metrics } = await cdp.send('Performance.getMetrics')
      const s = await stats()
      let rss = 0
      for (const { id } of renderers) {
        try { rss += +readFileSync('/proc/' + id + '/status', 'utf8').match(/VmRSS:\s+(\d+)/)[1] / 1024 } catch {}
      }
      const oldEditors = await page.evaluate(() => window.editors.filter(ref => ref.deref()?.isDestroyed).length)
      return { oldEditors, heap: round(usedSize / mib), rss: round(rss), serverRss: round(s.rss), nodes, jsEventListeners,
        workers: page.workers().length, cpu: round(renderers.reduce((n, p) => n + p.cpuTime * 1000, 0)),
        main: round(metrics.find(m => m.name === 'TaskDuration').value * 1000), serverCpu: round(s.cpu) }
    }
    const result = { cpu: cpus()[0].model, node: process.version, browser: browser.version(), sizes: [], switches: [] }
    const open = async (id, title) => {
      await page.evaluate(id => {
        const old = document.querySelector('.ProseMirror')?.editor
        if (old) {
          old.__cathubBenchEditor = window.editors.length
          window.editors.push(new WeakRef(old))
        }
        location.hash = 'document=' + id }, id)
      await page.waitForFunction(title => document.querySelector('[aria-label="Título da página"]')?.value === title &&
        document.querySelector('.ProseMirror')?.editor?.isDestroyed === false, title)
    }
    await page.goto(origin + '/#document=' + small[0])
    const editor = page.locator('.ProseMirror').first()
    await editor.waitFor()
    await page.getByRole('button', { name: 'Depois', exact: true }).click({ timeout: 1400 }).catch(() => {})
    await page.waitForFunction(() => window.samples.workers > 0)
    await wait(2500)
    for (const id of notes) {
      const size = +(await api('/pages/' + id)).title
      await open(id, String(size))
      await editor.press('Control+End')
      await wait(2500)
      const json = await page.evaluate(size => {
        const doc = document.querySelector('.ProseMirror').editor.state.doc
        const times = []
        const reps = Math.max(1, Math.ceil(500000 / size))
        for (let i = 0; i < 11; i++) {
          const start = performance.now()
          let data
          for (let j = 0; j < reps; j++) data = doc.toJSON()
          const mid = performance.now()
          for (let j = 0; j < reps; j++) JSON.stringify(data)
          times.push([(mid - start) / reps, (performance.now() - mid) / reps])
        }
        return times
      }, size)
      await page.evaluate(() => Object.assign(window.samples, { input: [], patches: [], drafts: [], cleanup: [], workers: 0, words: 0, blocks: 0 }))
      const before = await snapshot(true)
      const start = now()
      let peakHeap = 0
      for (let i = 0; i < 4; i++) {
        for (const ch of ' new text.') {
          await page.keyboard.insertText(ch)
          await wait(32)
        }
        await page.waitForFunction(n => window.samples.cleanup.length >= n, i + 1)
        await wait(350)
        peakHeap = Math.max(peakHeap, (await cdp.send('Runtime.getHeapUsage')).usedSize / mib)
      }
      const wall = now() - start
      const after = await snapshot()
      const s = await page.evaluate(() => window.samples)
      const stored = await api('/pages/' + id)
      assert.ok(stored.plainText.trim().endsWith(' new text.'.repeat(4)))
      assert.equal(s.input.length, 40)
      const row = { size, wall: round(wall), cpu: round(after.cpu - before.cpu), main: round(after.main - before.main),
        serverCpu: round(after.serverCpu - before.serverCpu), input50: quantile(s.input), input95: quantile(s.input, .95),
        patch: quantile(s.patches.map(x => x[1])), saved: quantile(s.patches.map(x => x[0])),
        cleanup: quantile(s.cleanup), draft: quantile(s.drafts), writes: s.patches.length, checks: s.workers, words: s.words, blocks: s.blocks,
        toJSON: quantile(json.map(x => x[0])), stringify: quantile(json.map(x => x[1])),
        peakHeap: round(peakHeap), before, after: await snapshot(true) }
      result.sizes.push(row)
      console.error(JSON.stringify(row))
    }
    await open(small[0], 'Switch 0')
    await wait(1000)
    const start = now()
    for (let i = 0; i <= 100; i++) {
      if (i) await open(small[i % 16], 'Switch ' + (i % 16))
      if (i % 25 === 0) {
        await wait(800)
        const point = { i, elapsed: round(now() - start), raw: await snapshot(), gc: await snapshot(true) }
        result.switches.push(point)
        console.error(JSON.stringify(point))
      }
    }
    await page.evaluate(() => {
      const old = document.querySelector('.ProseMirror').editor
      old.__cathubBenchEditor = window.editors.length
      window.editors.push(new WeakRef(old))
      location.hash = '/library'
    })
    await editor.waitFor({ state: 'detached' })
    await wait(12000)
    result.idle = await snapshot(true)
    if (process.env.BENCH_HEAP) {
      writeFileSync(process.env.BENCH_HEAP, '', { flag: 'wx', mode: 0o600 })
      cdp.on('HeapProfiler.addHeapSnapshotChunk', ({ chunk }) =>
        appendFileSync(process.env.BENCH_HEAP, chunk, { mode: 0o600 }))
      await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false })
    }
    assert.deepEqual(errors, [])
    await browser.close()
    browser = null
    await api('/local-vault/enable', 'POST', { password: 'temporary-profile-only-2026' })
    await stats()
    const writes = []
    for (let i = 0; i < 6; i++) {
      const start = now()
      await api('/pages/' + notes[2], 'PATCH', { title: 'Encrypted ' + i })
      writes.push(now() - start)
    }
    const { spans, rss } = await stats()
    const serial = spans.filter(s => s.method === 'serialize')
    const encrypted = spans.filter(s => s.method === 'saveDatabase')
    assert.ok(serial.length >= 6 && encrypted.length >= 6, JSON.stringify(spans))
    result.vault = { writes: writes.length, images: serial.length, mib: round(serial.at(-1).bytes / mib),
      serialize: quantile(serial.map(s => s.ms)), encryptWrite: quantile(encrypted.map(s => s.ms)),
      total: quantile(writes), serverRss: round(rss) }
    console.log(JSON.stringify(result, null, 2))
  } finally {
    await browser?.close()
    if (server.exitCode === null) {
      const exited = once(server, 'exit')
      server.kill()
      await exited
    }
    rmSync(root, { recursive: true, force: true })
  }
}

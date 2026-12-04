import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT_DIR = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const SERVER_DIST_ENTRY = join(ROOT_DIR, 'server', 'dist', 'index.js')
const SERVER_SRC_ENTRY = join(ROOT_DIR, 'server', 'src', 'index.ts')
const SERVER_ARGS = existsSync(SERVER_DIST_ENTRY)
  ? [SERVER_DIST_ENTRY]
  : ['--import', 'tsx', SERVER_SRC_ENTRY]

function getFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const srv = createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => resolvePort(port))
    })
  })
}

async function waitForHealth(port: number, timeoutMs = 10000): Promise<{ ok: boolean; app: string; version: string }> {
  const deadline = Date.now() + timeoutMs
  let lastError: unknown = null
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`)
      if (res.ok) {
        return (await res.json()) as { ok: boolean; app: string; version: string }
      }
      lastError = new Error(`HTTP ${res.status}`)
    } catch (err) {
      lastError = err
    }
    await new Promise((r) => setTimeout(r, 150))
  }
  throw new Error(`Healthcheck timed out on port ${port}: ${String(lastError)}`)
}

describe('Docker container startup & healthcheck', () => {
  it('Dockerfile and docker-compose.yml configure AUTHENTICATED mode with HOST=0.0.0.0 and healthcheck', () => {
    const dockerfile = readFileSync(join(ROOT_DIR, 'Dockerfile'), 'utf8')
    const compose = readFileSync(join(ROOT_DIR, 'docker-compose.yml'), 'utf8')

    assert.match(dockerfile, /CATSTUDY_MODE=AUTHENTICATED/)
    assert.match(dockerfile, /HOST=0\.0\.0\.0/)
    assert.match(dockerfile, /HEALTHCHECK[\s\S]*\/api\/health/)

    assert.match(compose, /CATSTUDY_MODE:\s*'\$\{CATSTUDY_MODE:-AUTHENTICATED\}'/)
    assert.match(compose, /HOST:\s*'0\.0\.0\.0'/)
    assert.match(compose, /healthcheck:[\s\S]*\/api\/health/)
  })

  it('boots server with Docker env (HOST=0.0.0.0, CATSTUDY_MODE=AUTHENTICATED) and passes /api/health', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'cathub-docker-boot-'))
    const port = await getFreePort()
    const child = spawn(process.execPath, SERVER_ARGS, {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        CATSTUDY_MODE: 'AUTHENTICATED',
        CATSTUDY_LOCAL_OWNER_ID: '',
        HOST: '0.0.0.0',
        PORT: String(port),
        DATA_DIR: dataDir,
        PUBLIC_ORIGIN: `http://localhost:${port}`
      },
      stdio: ['ignore', 'pipe', 'pipe']
    })

    let stderr = ''
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })

    try {
      const health = await waitForHealth(port, 10000)
      assert.equal(health.ok, true)
      assert.equal(health.app, 'LM Study Hub')
      assert.equal(typeof health.version, 'string')
    } finally {
      child.kill('SIGTERM')
      await new Promise<void>((resolveExit) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL')
          resolveExit()
        }, 3000)
        child.once('exit', () => {
          clearTimeout(timer)
          resolveExit()
        })
      })
      rmSync(dataDir, { recursive: true, force: true })
    }
    assert.equal(stderr.includes('requires HOST=127.0.0.1'), false)
  })

  it('rejects incompatible PERSONAL_LOCAL mode with HOST=0.0.0.0', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'cathub-docker-fail-'))
    const port = await getFreePort()
    const child = spawn(process.execPath, SERVER_ARGS, {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        CATSTUDY_MODE: 'PERSONAL_LOCAL',
        CATSTUDY_LOCAL_OWNER_ID: '',
        HOST: '0.0.0.0',
        PORT: String(port),
        DATA_DIR: dataDir
      },
      stdio: ['ignore', 'pipe', 'pipe']
    })

    let stderr = ''
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
    })

    try {
      const code = await new Promise<number | null>((resolveExit) => {
        child.once('exit', (exitCode) => resolveExit(exitCode))
      })
      assert.notEqual(code, 0)
      assert.match(stderr, /PERSONAL_LOCAL requires HOST=127\.0\.0\.1 or ::1/)
    } finally {
      rmSync(dataDir, { recursive: true, force: true })
    }
  })
})

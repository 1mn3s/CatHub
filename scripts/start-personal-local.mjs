import { spawn } from 'node:child_process'
import { config as dotenv } from 'dotenv'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
dotenv({ path: join(root, '.env'), quiet: true })
const port = process.env.PORT || '8787'
// Explicit launcher: never inherits a LAN bind or public origin from .env.
const child = spawn(process.execPath, ['server/dist/index.js'], {
  cwd: root,
  env: {
    ...process.env,
    CATSTUDY_MODE:
      process.env.CATSTUDY_MODE === 'PERSONAL_PASSWORD' ? 'PERSONAL_PASSWORD' : 'PERSONAL_LOCAL',
    HOST: '127.0.0.1',
    PUBLIC_ORIGIN: `http://127.0.0.1:${port}`
  },
  stdio: 'inherit',
  windowsHide: true
})
child.on('error', (error) => {
  console.error(error.message)
  process.exitCode = 1
})
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))

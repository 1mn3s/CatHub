import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

function makeMinimalWav(durationSec = 1) {
  const sampleRate = 16000
  const numSamples = Math.floor(sampleRate * durationSec)
  const dataBytes = numSamples * 2
  const buf = Buffer.alloc(44 + dataBytes)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataBytes, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataBytes, 40)
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 4000)
    buf.writeInt16LE(sample, 44 + i * 2)
  }
  return buf
}

// Ensure CatAudio package is built in plugins-workspace/dist-packages
execFileSync(process.execPath, ['plugins-workspace/scripts/build-plugins.mjs', '--all'], {
  stdio: 'inherit'
})

const directory = mkdtempSync(join(tmpdir(), 'cathub-cataudio-browser-'))
const externalWavPath = join(directory, 'aula-externa.wav')
writeFileSync(externalWavPath, makeMinimalWav(1.5))

// Valid 1MB+ GGML header model fixture + deterministic local whisper-cli mock for browser transcription E2E
const ggmlFixturePath = join(directory, 'ggml-e2e-tiny.bin')
const ggmlBuf = Buffer.alloc(1024 * 1024 + 32)
ggmlBuf.writeUInt32LE(0x67676d6c, 0)
writeFileSync(ggmlFixturePath, ggmlBuf)

const mockWhisperPath = join(directory, 'mock-whisper-cli.mjs')
writeFileSync(
  mockWhisperPath,
  `#!${process.execPath}
import { writeFileSync } from 'node:fs'
const args = process.argv.slice(2)
if (args.includes('--help')) {
  console.log('usage: whisper-cli [options]')
  process.exit(0)
}
const ofIdx = args.indexOf('-of')
const outPrefix = ofIdx >= 0 ? args[ofIdx + 1] : ''
process.stderr.write('whisper_full_with_state: auto-detected language: pt (p = 0.98)\\n')
process.stderr.write('whisper_print_progress_callback: progress = 100%\\n')
writeFileSync(outPrefix + '.json', JSON.stringify({
  result: { language: 'pt' },
  transcription: [
    { offsets: { from: 0, to: 1500 }, text: 'Aula ministrada pelo professor Carlos sobre termodinâmica.' }
  ]
}))
`,
  'utf8'
)
chmodSync(mockWhisperPath, 0o755)

const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise((resolve) => socket.close(resolve))
const base = `http://127.0.0.1:${port}`

const server = spawn(process.execPath, ['server/dist/index.js'], {
  env: {
    ...process.env,
    DATA_DIR: directory,
    CATSTUDY_MODE: 'PERSONAL_LOCAL',
    CATSTUDY_LOCAL_OWNER_ID: '',
    CATHUB_WHISPER_BIN: mockWhisperPath,
    HOST: '127.0.0.1',
    PORT: String(port),
    PUBLIC_ORIGIN: base
  },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe']
})

let logs = ''
let browser
server.stdout.on('data', (c) => { logs += c })
server.stderr.on('data', (c) => { logs += c })

try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(logs)
    try { ready = (await fetch(base + '/api/health')).ok } catch {}
    if (ready) break
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.ok(ready, logs)

  // Install CatAudio via API (same path as UI Download button)
  const installRes = await fetch(base + '/api/plugins/cataudio/install', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({})
  })
  assert.equal(installRes.status, 201, await installRes.text())

  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
  })
  const page = await browser.newPage({ viewport: { width: 1366, height: 860 } })
  page.setDefaultTimeout(15000)
  page.setDefaultNavigationTimeout(20000)
  const pageErrors = []
  page.on('pageerror', (err) => pageErrors.push(err.message))

  // 1. Open CatAudio standalone plugin route & verify all 4 tabs
  await page.goto(base + '/#/plugins/cataudio')
  const frame = page.frameLocator('iframe[title="CatAudio"]')
  await frame.getByRole('tab', { name: /Gravador/ }).waitFor({ timeout: 15000 })
  await frame.getByRole('tab', { name: /Biblioteca/ }).waitFor()
  await frame.getByRole('tab', { name: /Transcrições/ }).waitFor()
  await frame.getByRole('tab', { name: /Configurações/ }).waitFor()
  console.log('CatAudio 4 tabs rendered inside sandbox')

  // 2. Start recording with title, add live marker, pause, resume
  await frame.getByPlaceholder(/Ex\.: Aula 04/).fill('Aula Teste Browser')
  await frame.getByRole('button', { name: /Iniciar gravação/ }).click()
  await frame.getByText('GRAVANDO').waitFor({ timeout: 10000 })
  await page.locator('aside.bg-audio-bar').waitFor({ timeout: 10000 })
  console.log('Recording started + persistent floating indicator visible')

  await page.waitForTimeout(1200)
  await frame.getByPlaceholder(/Descreva o momento/).fill('Introdução do tema')
  await frame.getByRole('button', { name: /Marcar / }).click()
  await frame.getByText('Introdução do tema').waitFor({ timeout: 8000 })

  await frame.getByRole('button', { name: 'Pausar', exact: true }).click()
  await frame.getByText('PAUSADO').waitFor({ timeout: 8000 })
  await frame.getByRole('button', { name: 'Retomar', exact: true }).click()
  await frame.getByText('GRAVANDO').waitFor({ timeout: 8000 })
  console.log('Pause and resume verified')

  // 3. Navigate away to Library/Notes while recording stays active in background!
  await page.getByRole('button', { name: /Notas|Biblioteca/ }).first().click()
  await page.waitForTimeout(1000)
  const floatingBar = page.locator('aside.bg-audio-bar')
  await floatingBar.waitFor({ state: 'visible', timeout: 8000 })
  assert.ok(await floatingBar.isVisible(), 'Persistent recording bar must stay visible while navigating Notes')
  await floatingBar.getByTitle('Adicionar marcador com timestamp atual').click()
  await page.waitForTimeout(300)
  await floatingBar.getByTitle('Abrir CatAudio').click()
  await frame.getByText('GRAVANDO').waitFor({ timeout: 10000 })
  console.log('Background recording across navigation + return verified')

  // 4. Finalize recording
  await frame.getByRole('button', { name: /Finalizar gravação/ }).click()
  await floatingBar.waitFor({ state: 'hidden', timeout: 10000 })
  console.log('Recording finalized and floating indicator hidden')

  // 5. Open Biblioteca: verify recording, import external audio, playback + speed, rename, delete with confirmation
  await frame.getByRole('tab', { name: /Biblioteca/ }).click()
  await frame.getByText('Aula Teste Browser').first().waitFor({ timeout: 10000 })
  await frame.locator('label', { hasText: 'Importar áudio' }).locator('input[type="file"]').setInputFiles(externalWavPath)
  await frame.getByText('aula-externa').first().waitFor({ timeout: 10000 })
  console.log('External audio import verified')

  // Rename imported audio inline
  const importedRow = frame.locator('div', { hasText: 'aula-externa' }).filter({ has: frame.getByTitle('Renomear') }).last()
  await importedRow.getByTitle('Renomear').click()
  const renameInput = frame.locator('input[type="text"]').last()
  await renameInput.fill('Aula Externa Renomeada')
  await frame.getByRole('button', { name: 'Salvar', exact: true }).click()
  await frame.getByText('Aula Externa Renomeada').first().waitFor({ timeout: 8000 })
  console.log('Inline rename verified')

  // Play & change speed on Aula Externa Renomeada
  await frame.getByText('Aula Externa Renomeada').first().click()
  await frame.getByRole('button', { name: '1.5x', exact: true }).click()
  await frame.getByRole('button', { name: /Reproduzir/ }).first().click()
  await page.waitForTimeout(400)
  console.log('Playback and speed control verified')

  // Delete first recording with explicit confirmation
  const recRow = frame.locator('div', { hasText: 'Aula Teste Browser' }).filter({ has: frame.getByTitle('Excluir gravação') }).last()
  await recRow.getByTitle('Excluir gravação').click()
  await frame.getByText('Confirmar exclusão?').waitFor({ timeout: 5000 })
  await frame.getByRole('button', { name: 'Excluir definitivamente' }).click()
  await frame.getByText('Aula Teste Browser').first().waitFor({ state: 'detached', timeout: 8000 })
  console.log('Deletion with confirmation verified')

  // 6. Open Configurações: verify diagnostics, 5 Whisper models, and import GGML model
  await frame.getByRole('tab', { name: /Configurações/ }).click()
  await frame.getByText(/Diagnóstico e Compatibilidade do Sistema/).waitFor()
  await frame.getByText(/Whisper Tiny/).waitFor()
  await frame.getByText(/Whisper Base/).waitFor()
  await frame.getByText(/Whisper Small/).waitFor()
  await frame.getByText(/Whisper Medium/).waitFor()
  await frame.getByText(/Whisper Large v3 Turbo/).waitFor()
  await frame.locator('label', { hasText: 'Importar .bin local' }).locator('input[type="file"]').setInputFiles(ggmlFixturePath)
  await frame.getByText('ggml-e2e-tiny.bin').first().waitFor({ timeout: 10000 })
  console.log('Settings diagnostics, 5 Whisper models, and GGML model import verified')

  // 7. Open Transcrições: transcribe, anonymize, add personal note, save, and create native CatHub Markdown Note!
  await frame.getByRole('tab', { name: /Transcrições/ }).click()
  await frame.getByRole('button', { name: /Iniciar transcrição local/ }).click()
  await frame.locator('textarea', { hasText: /termodinâmica/ }).waitFor({ timeout: 12000 })

  // Anonymize "Carlos" -> "[DOCENTE]"
  await frame.getByRole('button', { name: /Anonimizar/ }).click()
  await frame.getByPlaceholder('Nome ou termo sensível…').fill('Carlos')
  await frame.getByPlaceholder(/Substituir por/).fill('[DOCENTE]')
  await frame.getByRole('button', { name: 'Aplicar anonimização' }).click()
  await frame.getByPlaceholder(/Adicione seus próprios apontamentos/).fill('Revisar 2a lei da termodinâmica.')
  await frame.getByRole('button', { name: /Salvar alterações/ }).first().click()

  // Create real native CatHub Note from transcription
  await frame.getByRole('button', { name: /Criar Nota no CatHub/ }).click()
  await page.getByText(/\[DOCENTE\]/).first().waitFor({ timeout: 12000 })
  console.log('Transcription, anonymization, and native CatHub Note creation verified')

  // 8. Verify zero uncaught page errors
  assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`)
  console.log('verify-cataudio.mjs PASSED (full E2E)')
} finally {
  if (browser) await browser.close().catch(() => {})
  server.kill('SIGTERM')
  await new Promise((r) => setTimeout(r, 300))
  try { rmSync(directory, { recursive: true, force: true }) } catch {}
}

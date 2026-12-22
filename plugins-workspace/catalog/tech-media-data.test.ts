import { test } from 'node:test'
import assert from 'node:assert/strict'
import git from 'isomorphic-git'
import { runCyberRecipe, shannonEntropy } from './catcyber/service.js'
import { calculateIpv4Subnet, explainCronExpression, hexToRgbHsl, jsonArrayToCsv } from './catit/service.js'
import { evaluateRegex, explainRegexTokens } from './catregex/service.js'
import { buildCurlSnippet, parseHeadersText } from './catapi/service.js'
import { runVirtualShellCommand } from './catterminal/service.js'
import { initSandboxRepo } from './catgit/service.js'
import { buildFfmpegCommand, formatMediaDuration } from './catmedia/service.js'
import { processPixelBuffer } from './catimage/service.js'
import { createPdfFromText, extractPdfPageRange, mergePdfBuffers } from './catpdf/service.js'
import { flattenToc } from './catreader/service.js'
import { anonymizeSegments, formatAudioHms, formatAudioTime, markersToMarkdown } from './cataudio/service.js'
import { parseBcbSeriesResponse } from './cateconomy/service.js'
import { convertCurrency, parseFrankfurterLatest } from './catcurrency/service.js'
import { inspectColumnarBinaryHeader, parseCsvTable } from './catdata/service.js'
import { buildEChartsOption, parseChartCsv } from './catcharts/service.js'

test('CatCyber, CatIT, CatRegex, CatAPI, CatTerminal, and CatGit core logic', async () => {
  const b64 = await runCyberRecipe('CatHub', ['to_base64'])
  assert.equal(b64, 'Q2F0SHVi')
  assert.equal(await runCyberRecipe(b64, ['from_base64']), 'CatHub')
  const sha = await runCyberRecipe('abc', ['sha256'])
  assert.equal(sha, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assert.ok(shannonEntropy('abcdef') > shannonEntropy('aaaaaa'))

  const sub = calculateIpv4Subnet('192.168.1.50/24')
  assert.equal(sub.network, '192.168.1.0')
  assert.equal(sub.broadcast, '192.168.1.255')
  assert.equal(sub.usableHosts, 254)
  assert.match(explainCronExpression('0 9 * * 1-5'), /Hora: 9/)
  assert.equal(hexToRgbHsl('#ffffff').rgb, 'rgb(255, 255, 255)')
  assert.equal(jsonArrayToCsv('[{"a":1,"b":"x"}]'), 'a,b\n1,x')

  const rx = evaluateRegex('(\\w+)@(\\w+)', 'g', 'a@b c@d', '$1[$2]')
  assert.equal(rx.matches.length, 2)
  assert.equal(rx.replaced, 'a[b] c[d]')
  assert.ok(explainRegexTokens('^\\d+$').length >= 3)

  const hdrs = parseHeadersText('Accept: application/json\nX-Test: 1')
  assert.equal(hdrs.Accept, 'application/json')
  assert.match(buildCurlSnippet('GET', 'https://example.com', hdrs), /curl -X GET/)

  assert.equal(runVirtualShellCommand('calc 6 * 7').output, '42')

  // Real isomorphic-git offline repository commit & log
  const { fs, dir } = await initSandboxRepo('Tester', 'test@cathub.local')
  const log = await git.log({ fs, dir })
  assert.equal(log.length, 1)
  assert.match(log[0].commit.message, /initial commit/)
})

test('CatMedia, CatImage, CatPDF, CatReader, and CatAudio core engines', async () => {
  assert.match(buildFfmpegCommand({ inputName: 'aula.mp4', outputFormat: 'mp3', startSec: '00:01:00' }), /ffmpeg -y -ss 00:01:00/)
  assert.equal(formatMediaDuration(125), '02:05')

  const pixels = new Uint8ClampedArray([200, 100, 50, 255, 10, 20, 30, 255])
  const { output, histogram } = processPixelBuffer(pixels, 2, 1, { filter: 'grayscale', brightness: 0, contrast: 0, threshold: 128 })
  assert.equal(output[0], output[1])
  assert.equal(histogram.reduce((a, b) => a + b, 0), 2)

  // Real pdf-lib create, merge, and extract
  const pdf1 = await createPdfFromText('Doc 1', 'Hello CatHub PDF 1')
  const pdf2 = await createPdfFromText('Doc 2', 'Hello CatHub PDF 2')
  const merged = await mergePdfBuffers([pdf1.buffer as ArrayBuffer, pdf2.buffer as ArrayBuffer])
  assert.ok(merged.byteLength > pdf1.byteLength)
  const split = await extractPdfPageRange(merged.buffer as ArrayBuffer, 1, 1, 90)
  assert.ok(split.byteLength > 100)

  assert.equal(flattenToc([{ label: 'Cap 1', href: 'c1.xhtml', subitems: [{ label: '1.1', href: 'c1_1.xhtml' }] }]).length, 2)
  assert.equal(formatAudioTime(65), '01:05')
  assert.equal(formatAudioHms(3665), '01:01:05')
  assert.match(markersToMarkdown('aula.mp3', [{ id: '1', timeSec: 65, label: 'Resumo' }]), /\*\*\[01:05\]\*\* Resumo/)
  const anon = anonymizeSegments([{ id: 's1', startSec: 0, endSec: 5, text: 'Professor Maria falou com Maria.' }], 'maria', '[DOCENTE]')
  assert.equal(anon.count, 2)
  assert.equal(anon.segments[0].text, 'Professor [DOCENTE] falou com [DOCENTE].')
})

test('CatEconomy, CatCurrency, CatData, and CatCharts engines', () => {
  const bcb = parseBcbSeriesResponse('[{"data":"01/11/2026","valor":"11.25"}]')
  assert.equal(bcb[0].value, 11.25)

  const snap = parseFrankfurterLatest('{"base":"EUR","date":"2026-12-01","rates":{"USD":1.1,"BRL":6.0}}')
  const brl = convertCurrency(10, 'USD', 'BRL', snap)
  assert.ok(Math.abs(brl - (10 / 1.1) * 6.0) < 1e-6)

  const tbl = parseCsvTable('nome,valor\nA,10\nB,20.5')
  assert.equal(tbl.types.valor, 'REAL')
  const arrowBytes = new TextEncoder().encode('ARROW10000')
  assert.equal(inspectColumnarBinaryHeader(arrowBytes.buffer).format, 'Apache Arrow IPC')

  const chartData = parseChartCsv('Mes,Horas\nJan,10\nFev,15')
  const opt = buildEChartsOption('Teste', 'bar', chartData, false)
  assert.ok(Array.isArray(opt.series))
})

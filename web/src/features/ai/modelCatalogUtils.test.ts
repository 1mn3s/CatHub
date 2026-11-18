import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  compatibilityTone,
  describeHFReason,
  estimateClientHardware,
  formatBytes,
  inferModelMetadata,
  matchesCatalogFilters,
  sizeBucket
} from './modelCatalogUtils'

test('inferModelMetadata extracts author, quantization, type and origin for Ollama and Hugging Face models', () => {
  const ollamaMeta = inferModelMetadata({
    identifier: 'qwen3:0.6b',
    origin: 'ollama'
  })
  assert.equal(ollamaMeta.author, 'Alibaba / Qwen')
  assert.equal(ollamaMeta.originLabel, 'Ollama Library')
  assert.equal(ollamaMeta.taskCategory, 'chat')
  assert.equal(ollamaMeta.quantizationLabel, 'Tag 0.6b')

  const hfMeta = inferModelMetadata({
    identifier: 'hf.co/fixture/Tiny-Chat-GGUF:Tiny-Q4_K_M.gguf',
    origin: 'hugging-face'
  })
  assert.equal(hfMeta.author, 'fixture')
  assert.equal(hfMeta.originLabel, 'Hugging Face')
  assert.equal(hfMeta.quantizationLabel, 'Q4_K_M')
})

test('estimateClientHardware and matchesCatalogFilters classify compatibility and filter accurately', () => {
  const oneGiB = 1024 ** 3
  const good = estimateClientHardware(oneGiB, { ramGiB: 8, vramGiB: 4, freeDiskGiB: 10 })
  assert.equal(good.classification, 'Provavelmente adequado')
  assert.equal(good.diskSufficient, true)
  assert.equal(compatibilityTone(good.classification), 'good')

  const offload = estimateClientHardware(oneGiB * 3, { ramGiB: 8, vramGiB: 2 })
  assert.equal(offload.classification, 'Pode exigir RAM/offload')
  assert.equal(compatibilityTone(offload.classification), 'warn')

  const heavy = estimateClientHardware(oneGiB * 8, { ramGiB: 4, vramGiB: 2 })
  assert.equal(heavy.classification, 'Provavelmente pesado')
  assert.equal(compatibilityTone(heavy.classification), 'heavy')

  assert.equal(sizeBucket(523_000_000), 'small')
  assert.equal(sizeBucket(1_400_000_000), 'medium')
  assert.equal(sizeBucket(8_000_000_000), 'large')

  assert.equal(
    matchesCatalogFilters(
      {
        searchText: 'qwen3:0.6b Alibaba / Qwen Apache-2.0',
        bytes: 523_000_000,
        taskCategory: 'chat',
        compatibility: 'Provavelmente adequado'
      },
      {
        query: 'qwen',
        task: 'chat',
        size: 'small',
        compatibility: 'Provavelmente adequado'
      }
    ),
    true
  )
  assert.equal(
    matchesCatalogFilters(
      {
        searchText: 'qwen3:0.6b',
        bytes: 523_000_000,
        taskCategory: 'chat',
        compatibility: 'Provavelmente adequado'
      },
      {
        query: 'qwen',
        task: 'chat',
        size: 'large',
        compatibility: 'all'
      }
    ),
    false
  )

  assert.match(describeHFReason('license_missing'), /Licença ausente/)
  assert.match(formatBytes(523_000_000), /523/)
})

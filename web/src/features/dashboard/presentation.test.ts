import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { donutData, dashboardMetrics, formatNumber, percentage } from './presentation'
import { DonutChart } from './DonutChart'
import { Chart } from './Chart'

test('six main and ten secondary indicators preserve all values and declared record counts', () => {
  const counts = {
    performedHours: 3.5,
    mastered: 2,
    accuracy: 0,
    reviewsPending: 4,
    courses: 5,
    topics: 6,
    subjects: 7,
    modules: 8,
    studying: 9,
    pending: 10,
    plannedHours: 11,
    answered: 12,
    incorrectQuestions: 13,
    reviewsOverdue: 14
  }
  const metrics = dashboardMetrics(counts, [
    { kind: 'project' },
    { kind: 'certification' },
    { kind: 'project' }
  ])
  assert.deepEqual(
    metrics.summary.map((row) => row.value),
    [3.5, 2, 0, 4, 5, 6]
  )
  assert.deepEqual(
    metrics.detail.map((row) => row.value),
    [7, 8, 9, 10, 11, 12, 13, 14, 2, 1]
  )
  assert.equal(new Set([...metrics.summary, ...metrics.detail].map((row) => row.label)).size, 16)
  assert.equal(dashboardMetrics({ accuracy: null }, []).summary[2].value, null)
  assert.equal(dashboardMetrics({ accuracy: 101 }, []).summary[2].value, null)
})

test('numbers distinguish missing data from zero and percentages avoid zero, overflow and invalid ranges', () => {
  for (const value of [null, undefined, NaN, Infinity, -Infinity, -1, '3'])
    assert.equal(formatNumber(value), '—')
  assert.equal(formatNumber(0), '0')
  assert.equal(formatNumber(1.5), '1,5')
  assert.equal(percentage(1, 0), null)
  assert.equal(percentage(2, 1), null)
  assert.equal(percentage(null, 1), null)
  assert.equal(percentage(0, 1), 0)
  assert.equal(percentage(1, 4), 25)
  assert.equal(percentage(Number.MAX_VALUE, Number.MAX_VALUE), 100)
})

test('donut grouping preserves input, total and ratios; empty, invalid and overflowing totals stay safe', () => {
  const rows = Array.from({ length: 9 }, (_, i) => ({ label: `Disciplina ${i}`, value: i }))
  const snapshot = structuredClone(rows)
  const result = donutData(rows)
  assert.equal(result.total, 36)
  assert.equal(result.segments.length, 7)
  assert.equal(result.segments.at(-1)?.value, 3)
  assert.equal(
    result.segments.reduce((sum, row) => sum + row.value, 0),
    result.total
  )
  assert.deepEqual(rows, snapshot)
  assert.deepEqual(donutData([]), { total: 0, segments: [] })
  assert.deepEqual(
    donutData([
      { label: 'nulo', value: null },
      { label: 'inválido', value: NaN },
      { label: 'negativo', value: -1 },
      { label: 'infinito', value: Infinity }
    ]),
    { total: 0, segments: [] }
  )
  assert.equal(
    donutData([
      { label: 'A', value: Number.MAX_VALUE },
      { label: 'B', value: Number.MAX_VALUE }
    ]).total,
    null
  )
})

test('rendered charts keep every table row accessible and never emit invalid SVG geometry or widths', () => {
  const invalidPercent = renderToStaticMarkup(
    createElement(Chart, {
      title: 'Percentual',
      unit: '%',
      rows: [{ label: 'Valor fora do intervalo', value: 101 }]
    })
  )
  assert.doesNotMatch(invalidPercent, /101/)
  assert.match(invalidPercent, /Sem registro válido/)
  for (const rows of [
    [],
    [{ label: 'Uma disciplina', value: 1 }],
    Array.from({ length: 9 }, (_, i) => ({ label: `Disciplina ${i}`, value: i + 0.25 })),
    [{ label: 'Grande', value: Number.MAX_VALUE }],
    [
      { label: 'Nulo', value: null },
      { label: 'Inválido', value: NaN },
      { label: 'Infinito', value: Infinity },
      { label: 'Negativo', value: -2 },
      { label: 'Pequeno', value: 0.001 }
    ]
  ]) {
    for (const Component of [DonutChart, Chart]) {
      const html = renderToStaticMarkup(createElement(Component, { title: 'Dados reais', rows }))
      assert.doesNotMatch(html, /NaN|Infinity|undefined/)
      assert.equal((html.match(/scope="row"/g) || []).length, rows.length)
      assert.match(html, /<caption>Dados reais<\/caption>/)
      assert.match(html, /scope="col"/)
      for (const match of html.matchAll(/stroke-dasharray="([^"]+)"/g))
        assert.ok(
          match[1].split(' ').every((value) => Number.isFinite(Number(value)) && Number(value) >= 0)
        )
    }
  }
})

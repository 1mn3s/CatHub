import { test } from 'node:test'
import assert from 'node:assert/strict'
import Matter from 'matter-js'
import { haversineDistanceKm } from './catmaps/service.js'
import { buildGpxXml, computeOfflineRoute } from './catnavigation/service.js'
import { OFFLINE_COUNTRIES } from './catcountries/service.js'
import { describeWmoCode } from './catweather/service.js'
import { computeAstronomySnapshot } from './catastronomy/service.js'
import { parseNasaApod } from './catspace/service.js'
import { evaluateMathExpression, symbolicDerivative } from './catcalculator/service.js'
import { findNumericalRoots, numericalIntegralSimpson } from './catmath/service.js'
import { ELEMENTS_118, calculateMolarMass } from './catchemistry/service.js'
import { convertUnitValue } from './catconverter/service.js'
import { computeDescriptiveStats, computeLinearRegression } from './catstatistics/service.js'
import { buildPhysicsScene } from './catphysics/service.js'

test('CatMaps, CatNavigation, CatCountries, CatWeather, CatAstronomy, and CatSpace logic', () => {
  // SP to RJ ~357 km
  const dist = haversineDistanceKm({ lat: -23.5505, lon: -46.6333 }, { lat: -22.9068, lon: -43.1729 })
  assert.ok(dist > 340 && dist < 380)

  const route = computeOfflineRoute(
    [
      { name: 'SP', lat: -23.55, lon: -46.63 },
      { name: 'RJ', lat: -22.91, lon: -43.17 }
    ],
    80
  )
  assert.equal(route.legs.length, 1)
  assert.match(buildGpxXml([{ name: 'SP', lat: -23.55, lon: -46.63 }]), /<gpx version="1.1"/)

  assert.ok(OFFLINE_COUNTRIES.some((c) => c.code === 'BR' && c.capital === 'Brasília'))
  assert.equal(describeWmoCode(0), 'Céu limpo')

  const sky = computeAstronomySnapshot(new Date('2026-06-21T12:00:00Z'), -23.55, -46.63)
  assert.equal(sky.bodies.length, 9)
  assert.ok(sky.moonIlluminationPct >= 0 && sky.moonIlluminationPct <= 100)

  const apod = parseNasaApod('{"title":"Nebula","date":"2026-01-01","explanation":"Space","url":"https://apod.nasa.gov/x.jpg","media_type":"image"}')
  assert.equal(apod.title, 'Nebula')
})

test('CatCalculator, CatMath, CatChemistry, CatConverter, CatStatistics, and CatPhysics offline engines', () => {
  assert.equal(evaluateMathExpression('2^10').result, '1024')
  assert.match(symbolicDerivative('x^3', 'x'), /3 \* x \^ 2/)

  // Integral of x^2 from 0 to 3 is 9
  const area = numericalIntegralSimpson('x^2', 0, 3)
  assert.ok(Math.abs(area - 9) < 1e-4)
  const roots = findNumericalRoots('x^2 - 4', -5, 5)
  assert.equal(roots.length, 2)

  assert.equal(ELEMENTS_118.length, 118)
  const water = calculateMolarMass('H2O')
  assert.ok(Math.abs(water.totalMass - 18.015) < 0.01)
  const caoh2 = calculateMolarMass('Ca(OH)2')
  assert.ok(Math.abs(caoh2.totalMass - 74.093) < 0.05)

  assert.ok(Math.abs(convertUnitValue('temperature', 'C', 'F', 100) - 212) < 1e-6)
  assert.ok(Math.abs(convertUnitValue('length', 'km', 'm', 2.5) - 2500) < 1e-6)

  const stats = computeDescriptiveStats([10, 20, 30, 40, 50])
  assert.equal(stats.mean, 30)
  assert.equal(stats.median, 30)

  const reg = computeLinearRegression('1, 2\n2, 4\n3, 6')
  assert.ok(Math.abs(reg.m - 2) < 1e-6)
  assert.ok(Math.abs(reg.rSquared - 1) < 1e-6)

  const eng = Matter.Engine.create()
  buildPhysicsScene(eng, 'gravity', 600, 300, 0.5, 0.2)
  assert.ok(Matter.Composite.allBodies(eng.world).length > 5)
})

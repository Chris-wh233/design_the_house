// Synthetic geometry only. Measures CPU time, excluding WebGL and storage.
import assert from 'node:assert/strict'
import { PerspectiveCamera } from 'three'
import { blank } from '../geometry.js'
import { modelGroup, contours, fitDraft } from '../model.js'
import * as snap from '../studio/snap.js'
import { validCurves } from '../studio/curves.js'
const cam = new PerspectiveCamera(50, 1.5, 1, 100000)
cam.position.z = 3500
function fixture(count, n) {
  const m = { ...blank(), version: 2, curves: [] }
  for (let i = 0; i < count; i++) {
    const x = (i % 40) * 100 - 1950,
      y = Math.floor(i / 40) * 100 - 1200
    const start = m.points.push([x, y, 0], [x + 70, y, 0]) - 2
    m.curves.push({
      type: 'quadraticBezier',
      id: 'b' + i,
      start,
      end: start + 1,
      control: [x + 35, y + 90, 30],
    })
  }
  if (n) {
    const samples = Array.from({ length: n }, (_, i) => [
      (i / (n - 1)) * 4000 - 2000,
      Math.sin(i * 0.004) * 500,
      Math.sin(i * 0.01) * 150,
    ])
    const start = m.points.push(samples[0], samples.at(-1)) - 2
    m.curves.push({
      type: 'freehand',
      id: 'path',
      start,
      end: start + 1,
      samples,
      pinned: [],
      smoothing: 0.3,
      pixelLengths: Array(n).fill(1),
    })
  }
  return m
}
for (const [count, n] of [
  [1000, 0],
  [0, 20000],
  [1000, 20000],
]) {
  const m = fixture(count, n),
    raw = JSON.stringify(m)
  assert.ok(validCurves(m))
  const t = performance.now()
  const index = snap.curveIndex?.(m)
  const g = modelGroup(m, true, null, index)
  fitDraft(m, index)
  assert.equal(contours(m).length, 0)
  const init = performance.now() - t
  const lines = g.children.filter((o) => o.isLineSegments)
  assert.equal(lines.length, 1)
  assert.equal(
    lines[0].geometry.attributes.position.count,
    2 * (48 * count + Math.max(0, n - 1)),
  )
  const times = [],
    results = []
  let hits = 0
  for (let i = -10; i < 100; i++) {
    const start = performance.now()
    const result = snap.candidatesAt(
      m,
      cam,
      1200,
      800,
      600 + (((i * 67) % 801) - 400),
      400 + (((i * 37) % 501) - 250),
      index,
    )
    if (i >= 0) {
      times.push(performance.now() - start)
      hits += result.length
      results.push(result)
    }
  }
  if (process.argv.includes('--compare')) {
    const baseline = []
    for (let i = -10; i < 100; i++) {
      const start = performance.now()
      const result = snap.candidatesAt(
        m,
        cam,
        1200,
        800,
        600 + (((i * 67) % 801) - 400),
        400 + (((i * 37) % 501) - 250),
      )
      if (i >= 0) {
        baseline.push(performance.now() - start)
        assert.deepEqual(result, results[i])
      }
    }
    baseline.sort((a, b) => a - b)
    console.log(
      'linear scan median / p95 ms',
      baseline[49].toFixed(3),
      baseline[94].toFixed(3),
      '100/100 equivalent',
    )
  }
  assert.equal(JSON.stringify(m), raw)
  times.sort((a, b) => a - b)
  console.log({
    count,
    n,
    segments: lines[0].geometry.attributes.position.count / 2,
    hits,
    initMs: +init.toFixed(2),
    medianMs: +times[49].toFixed(3),
    p95Ms: +times[94].toFixed(3),
  })
}

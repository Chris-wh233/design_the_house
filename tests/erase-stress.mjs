import assert from 'node:assert/strict'
import { PerspectiveCamera } from 'three'
import { indexErase, contained, eraseDraft } from '../studio/erase.js'
import { validCurves } from '../studio/curves.js'
const draft = { version: 2, points: [], edges: [], curves: [], faces: [] }
for (let i = 0; i < 10000; i++) {
  const x = (i % 100) - 50,
    y = Math.floor(i / 100) - 50
  draft.points.push([x, y, -80], [x + 0.5, y, -80])
  if (i < 8000) draft.edges.push([i * 2, i * 2 + 1])
  else
    draft.curves.push({
      id: String(i),
      type: 'quadraticBezier',
      start: i * 2,
      end: i * 2 + 1,
      control: [x + 0.25, y + 0.5, -80],
    })
}
const start = performance.now()
const units = indexErase(draft, new PerspectiveCamera(90, 1, 1, 500), 800, 800)
const indexMs = performance.now() - start
assert.equal(units.length, 10000)
const times = []
let hits
for (let i = 0; i < 500; i++) {
  const t = performance.now()
  hits = contained(units, { left: 0, top: 0, right: 155 + i, bottom: 800 })
  times.push(performance.now() - t)
}
assert.equal(hits.length, 10000)
const t = performance.now()
const empty = eraseDraft(draft, hits)
assert.equal(empty.points.length, 0)
assert.ok(validCurves(empty))
console.log({
  indexMs,
  deleteMs: performance.now() - t,
  p95Ms: times.sort((a, b) => a - b)[475],
})

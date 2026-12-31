import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { curveIndex } from '../studio/snap.js'
import { crossingIndex } from '../studio/crossings.js'
const m = { points: [], edges: [], curves: [] }
for (let i = 0; i < 10000; i++) {
  const x = i * 5
  m.points.push([x, -1, 0], [x, 1, 0])
  if (i < 8000) m.edges.push([2 * i, 2 * i + 1])
  else
    m.curves.push({
      id: String(i),
      type: 'quadraticBezier',
      start: 2 * i,
      end: 2 * i + 1,
      control: [x + 1, 0, 0],
    })
}
const history = Array.from({ length: 20000 }, (_, i) => [i, 50, 5])
const t = performance.now(),
  index = crossingIndex(m, curveIndex(m))
const built = performance.now() - t
const times = []
for (let i = 0; i < 5000; i++) {
  const x = ((i * 97) % 9999) * 5,
    a = new Vector3(x - 1, 0, 0),
    b = new Vector3(x + 1, 0, 0)
  const start = performance.now()
  const hits = index.scan(a, b, history)
  times.push(performance.now() - start)
  assert.equal(hits.length, 1)
}
times.sort((a, b) => a - b)
console.log({ built, median: times[2500], p95: times[4750], max: times.at(-1) })

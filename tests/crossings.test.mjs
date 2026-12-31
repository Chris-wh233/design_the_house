import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, Quaternion } from 'three'
import { crossingIndex } from '../studio/crossings.js'
import { curveIndex } from '../studio/snap.js'
import { Flight } from '../studio/flight.js'
import { SpatialAnchor } from '../studio/anchor.js'
import { Stroke } from '../studio/brushes/freehand.js'
const v = (...a) => new Vector3(...a)
function build(points = [], edges = [], curves = []) {
  const m = { points, edges, curves }
  return crossingIndex(m, curveIndex(m))
}
function make(index) {
  const anchor = new SpatialAnchor(),
    stroke = new Stroke()
  anchor.locate(v())
  stroke.append(v(), 0.1)
  const f = new Flight(
    anchor,
    stroke,
    new Quaternion(),
    0.1,
    { rate: 30 },
    assert.fail,
  )
  f.crossings = index
  return f
}
test('整段检测按前进顺序合并端点与共点边，排除异面投影和起点', () => {
  const detector = build(
    [
      [0, 0, -80],
      [0, 0, -30],
      [0, 0, 0],
      [-10, 0, -30],
      [10, 0, -30],
      [-1, 1, -10],
      [1, 1, -10],
      [0, 0, -100],
      [0, 0, 10],
    ],
    [
      [3, 4],
      [3, 1],
      [5, 6],
    ],
  )
  assert.deepEqual(
    detector.scan(v(), v(0, 0, -100)).map((p) => p.z),
    [-30, -80, -100],
  )
})
test('参数圆弧和二次贝塞尔检测双根与切点', () => {
  for (const type of ['arc', 'quadraticBezier']) {
    const d = build(
      [
        [-10, 0, 0],
        [10, 0, 0],
      ],
      [],
      [{ type, start: 0, end: 1, control: [0, type === 'arc' ? 10 : 20, 0] }],
    )
    const hits = (y) => d.scan(v(-20, y, 0), v(20, y, 0))
    assert.equal(hits(5).length, 2)
    assert.equal(hits(10).length, 1)
    assert.equal(hits(11).length, 0)
    assert.equal(d.scan(v(0, 10, 1), v(0, 10, -1)).length, 1)
  }
})
test('已提交自由曲线的稀疏跨度和历史段均能命中，直接相邻段除外', () => {
  const samples = [
    [-50, 0, -20],
    [50, 0, -20],
    [0, 0, 0],
  ]
  const d = build(
    [samples[0], samples[2]],
    [],
    [{ type: 'freehand', start: 0, end: 1, samples, pinned: [], smoothing: 0 }],
  )
  assert.equal(d.scan(v(), v(0, 0, -100)).length, 1)
  const h = build()
  assert.equal(h.scan(v(), v(0, 0, -100), samples).length, 1)
  assert.equal(h.scan(v(), v(50, 0, -20), samples).length, 1)
  h.reset()
  assert.equal(h.scan(v(), v(50, 0, -20), samples.slice(1)).length, 0)
})
test('默认仅提示，自动暂停只截断首个交点，继续前进与回撤不会重复触发', () => {
  const f = make(
    build([
      [0, 0, -3],
      [0, 0, -8],
    ]),
  )
  f.travel(10)
  assert.equal(f.stroke.tip.z, -10)
  assert.equal(f.contacts.length, 2)
  assert.equal(f.stroke.samples.length, 2)
  f.seek(0)
  assert.equal(f.contacts.length, 0)
  f.settings.pauseOnCrossing = true
  f.down('enter', 0)
  f.tick(5000)
  assert.equal(f.stroke.tip.z, -3)
  assert.equal(f.keys.has('enter'), false)
  f.travel(10)
  assert.equal(f.stroke.tip.z, -8)
  f.seek(0)
  f.seek(8)
  assert.equal(f.contacts.length, 0)
})
test('低帧率跨越长段时停在交点，回撤重画移除旧轨迹索引', () => {
  const f = make(build([[0, 0, -93]]))
  f.settings.pauseOnCrossing = true
  f.down('enter', 0)
  f.tick(1250)
  assert.equal(f.stroke.tip.z, -93)
  f.seek(0)
  f.appendStep(v(-20, 0, -5))
  f.appendStep(v(20, 0, -5))
  f.appendStep(v(20, 0, 0))
  f.seek(0)
  f.travel(10)
  assert.equal(f.stroke.tip.z, -10)
})
test('恒定曲率在实际弦段中途相交后停止，不追加后续采样', () => {
  const f = make(
    build(
      [
        [-50, 0, -1],
        [50, 0, -1],
      ],
      [[0, 1]],
    ),
  )
  f.settings.pauseOnCrossing = true
  f.radius = 100
  f.travel(100)
  assert.ok(Math.abs(f.stroke.tip.z + 1) < 1e-6)
  assert.equal(f.stroke.samples.length, 2)
})

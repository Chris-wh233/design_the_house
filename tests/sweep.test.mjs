import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { sample, blank } from '../geometry.js'
import { read } from '../project.js'
import { triangles, polygonVertices } from '../model.js'
import { sweep, helix } from '../studio/sweep.js'
const v = (...p) => new Vector3(...p)
const section = polygonVertices([4, 6, 4, 6])
function manifold({ indices }) {
  const edges = new Map()
  for (let i = 0; i < indices.length; i++) {
    const a = indices[i],
      b = indices[i % 3 === 2 ? i - 2 : i + 1]
    const key = a + ':' + b
    assert.ok(!edges.has(key))
    edges.set(key, true)
  }
  for (const k of edges.keys())
    assert.ok(edges.has(k.split(':').reverse().join(':')))
}
const coil = (turns = 2, pitch = 20, left = false) => [
  v(),
  ...helix(v(), v(0, 1, 0), { radius: 40, turns, pitch, left }),
]
test('螺旋圈数、旋向、负螺距与任意轴', () => {
  const a = coil(1.25, -10),
    b = coil(1.25, -10, true)
  assert.equal(a.at(-1).y, -12.5)
  assert.equal(a.at(-1).z, -b.at(-1).z)
  const end = helix(v(), v(1, 2, 3), { radius: 10, pitch: 30, turns: 2 }).at(-1)
  assert.ok(end.distanceTo(v(1, 2, 3).setLength(60)) < 1e-6)
  assert.throws(() => coil(2, 0))
})
test('开放、封口及闭合环每条边均配对，无反向重复面', () => {
  const line = [v(), v(), v(0, 0, 100)]
  assert.equal(sweep(line, section, false).indices.length, 24)
  manifold(sweep(line, section))
  manifold(sweep(coil(), section))
  manifold(sweep(coil(1, 0), section, false))
})
test('退化、穿越、相邻圈碰撞及超限拒绝', () => {
  for (const path of [
    [v(), v()],
    [v(), v(10, 0, 0), v()],
    [v(), v(100, 100, 0), v(0, 100, 0), v(100, 0, 0)],
    coil(2, 3),
    coil(15),
  ])
    assert.throws(() => sweep(path, section))
})
test('扫掠网格入库及损坏索引校验', () => {
  const d = sample()
  d.draft = {
    ...blank(),
    faces: [{ ids: [], color: '#bb6688', sweep: sweep(coil(), section) }],
  }
  d.assets = [{ ...d.draft, id: 'coil' }]
  const restored = read(JSON.parse(JSON.stringify(d)))
  assert.equal(
    triangles(restored.assets[0], restored.assets[0].faces[0]).length,
    d.draft.faces[0].sweep.indices.length,
  )
  d.draft.faces[0].sweep.indices[1] = -1
  assert.throws(() => read(d))
})
test('十二圈 769 截面、12304 顶点网格', () => {
  const profile = Array.from({ length: 16 }, (_, i) => [
    3 * Math.cos((i * Math.PI) / 8),
    3 * Math.sin((i * Math.PI) / 8),
  ])
  const mesh = sweep(coil(12), profile)
  assert.equal(mesh.vertices.length, 12304)
  assert.equal(mesh.indices.length, 24604 * 3)
})

import { sweepPath } from '../studio/sweep.js'
test('13 圈和 100 圈螺旋可适配单次扫掠，端点与螺距保持', () => {
  for (const turns of [13, 100]) {
    const p = [
      v(),
      ...helix(v(), v(0, 1, 0), { turns, radius: 50, pitch: 40, fit: true }),
    ]
    assert.equal(p.length, 801)
    assert.ok(p.at(-1).distanceTo(v(0, turns * 40, 0)) < 1e-6)
    manifold(sweep(p, section))
  }
})
test('简化仅影响网格输入，保留关键点和闭合点', () => {
  const p = Array.from({ length: 2001 }, (_, i) =>
    v(
      100 * Math.cos((i * Math.PI) / 1000),
      100 * Math.sin((i * Math.PI) / 1000),
      0,
    ),
  )
  const copy = sweepPath(p, [123])
  assert.equal(p.length, 2001)
  assert.ok(
    copy.length < 801 && copy.includes(p[123]) && copy.at(-1) === p.at(-1),
  )
  manifold(sweep(copy, section))
  assert.throws(() =>
    sweepPath(
      p,
      p.map((_, i) => i),
    ),
  )
})

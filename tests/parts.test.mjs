import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, base } from '../geometry.js'
import { primitive, contours, triangles, V, table } from '../model.js'
import { read } from '../project.js'
import { eraseUnits, eraseDraft } from '../studio/erase.js'
import { confirmVertex } from '../studio/topology.js'
import {
  addPart,
  transform,
  contact,
  connectionPlan,
  connect,
  group,
  expand,
  unitFor,
  prune,
  validParts,
  separate,
  upgrade,
} from '../studio/parts.js'
const box = (m, x) => primitive(m, 'box', [x, 0, 0], [100, 100, 100], '#abcdef')
function roundtrip(m) {
  const d = { ...base(), draft: m, assets: [{ ...m, id: 'test' }] }
  assert.deepEqual(read(JSON.parse(JSON.stringify(d))), d)
}
test('贴面方体 16 点 24 边，独立移动与删除，拒绝整面连接', () => {
  const m = blank(),
    a = box(m, 0),
    b = box(m, 100)
  assert.deepEqual(
    [m.points.length, m.edges.length, eraseUnits(m).length],
    [16, 24, 2],
  )
  const before = structuredClone(m)
  assert.throws(() => contact(m, new Set([a, b])))
  assert.deepEqual(m, before)
  transform(m, new Set([a]), [10, 0, 0], false)
  assert.deepEqual(m.points.slice(8), before.points.slice(8))
  const next = eraseDraft(m, [unitFor(m, new Set([a]))])
  prune(next, new Set([a]))
  assert.deepEqual(next.points, before.points.slice(8))
  assert.equal(next.parts[0].id, b)
  roundtrip(next)
})
test('桌腿复制到三个角、编组、解组，桌面与源腿不受影响', () => {
  const m = blank()
  primitive(m, 'box', [0, 500, 0], [800, 40, 600], '#f0aaaa')
  const leg = primitive(m, 'box', [-300, 0, -200], [50, 500, 50], '#aaaaaa')
  const original = structuredClone(m.points)
  for (const d of [
    [600, 0, 0],
    [0, 0, 400],
    [600, 0, 400],
  ])
    transform(m, new Set([leg]), d, true)
  const ids = new Set(m.parts.slice(1).map((p) => p.id))
  assert.equal(ids.size, 4)
  group(m, ids, true)
  assert.deepEqual(expand(m, new Set([leg])), ids)
  transform(m, ids, [0, 0, 10], false)
  group(m, ids, false)
  assert.equal(expand(m, new Set([leg])).size, 1)
  transform(m, new Set([leg]), [0, 0, -10], false)
  assert.deepEqual(m.points.slice(0, 16), original)
  assert.equal(m.points[16][2], original[8][2] + 10)
  roundtrip(m)
})
test('跨物体只对齐，明确连接后共享顶点与分割边界，保留面定义', () => {
  const m = blank(),
    a = box(m, 0),
    b = addPart(m, '连线')
  const pt = V([0, 0, -50])
  const j = confirmVertex(m, pt, false, b)
  m.edges.push([j, confirmVertex(m, V([0, 0, -90]), false, b)])
  assert.equal(m.edges.length, 13)
  const old = m.faces.map((f) => triangles(m, f))
  connect(m, new Set([a, b]))
  assert.equal(m.edges.length, 14)
  assert.equal(m.points.length, 10)
  assert.deepEqual(
    m.faces.map((f) => triangles(m, f)),
    old,
  )
  roundtrip(m)
})
test('两条线只在真实交点连接，投影相交无效', () => {
  const m = blank(),
    a = addPart(m, '横'),
    b = addPart(m, '纵')
  for (const [id, p, q] of [
    [a, [-10, 0, 0], [10, 0, 0]],
    [b, [0, -10, 1], [0, 10, 1]],
  ])
    m.edges.push([p, q].map((v) => confirmVertex(m, V(v), false, id)))
  const ids = new Set([a, b])
  assert.throws(() => connect(m, ids))
  transform(m, new Set([b]), [0, 0, -1], false)
  connect(m, ids)
  assert.equal(m.points.length, 5)
  assert.equal(m.edges.filter((e) => e.includes(4)).length, 4)
  roundtrip(m)
})
test('旧共边矩形整理时保留闭环，分离支线只复制共用端点', () => {
  const m = {
    ...blank(),
    points: [
      [0, 0, 0],
      [10, 0, 0],
      [10, 10, 0],
      [0, 10, 0],
      [20, 0, 0],
      [20, 10, 0],
      [-5, 0, 0],
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [1, 4],
      [4, 5],
      [5, 2],
      [0, 6],
    ],
  }
  const old = structuredClone(m)
  roundtrip(m)
  assert.deepEqual(m, old)
  const units = eraseUnits(m)
  assert.deepEqual(units.map((u) => u.edges.length).sort(), [1, 7])
  const id = separate(
    m,
    units.filter((u) => u.edges.length === 1),
    '分支',
  )
  transform(m, new Set([id]), [0, 0, 20], false)
  assert.deepEqual(m.points.slice(0, 6), old.points.slice(0, 6))
  assert.equal(m.points.length, 8)
  roundtrip(m)
})
test('圆面副本独立重映射参数、边界及曲线 ID', () => {
  const m = blank(),
    a = primitive(m, 'circle', [0, 0, 0], [120], '#abcdef')
  transform(m, new Set([a]), [100, 0, 0], true)
  assert.equal(new Set(m.faces.flatMap((f) => f.sides)).size, 4)
  assert.equal(m.curves[2].control[0] - m.curves[0].control[0], 100)
  roundtrip(m)
})
test('版本、重复身份、悬空及跨对象引用不能降级载入', () => {
  const d = table()
  assert.ok(validParts(d))
  for (const mutate of [
    (m) => (m.parts[0].id = m.parts[1].id),
    (m) => m.owners.pop(),
    (m) => (m.owners[0] = 'missing'),
    (m) => (m.owners[0] = m.parts[1].id),
    (m) => (m.version = 2),
    (m) => (m.version = 4),
  ]) {
    const copy = structuredClone(d)
    mutate(copy)
    assert.throws(() => read({ ...base(), draft: copy }))
  }
})
import { PerspectiveCamera } from 'three'
import { candidatesAt } from '../studio/snap.js'
test('重合点内部拾取优先归属，跨物体仍可吸附定位', () => {
  const m = blank(),
    a = addPart(m, '甲'),
    b = addPart(m, '乙')
  const cam = new PerspectiveCamera(45, 1, 1, 1000)
  const p = V([0, 0, -100])
  for (const id of [a, b]) confirmVertex(m, p, false, id)
  assert.equal(candidatesAt(m, cam, 400, 400, 200, 200, null, b)[0].id, 1)
  assert.equal(candidatesAt(m, cam, 400, 400, 200, 200)[0].id, 0)
})
test('已接触端点合并时不改变旁边物体的归属，曲线引用随索引一起更新', () => {
  const m = blank(),
    a = addPart(m, '甲'),
    b = addPart(m, '乙')
  for (const id of [b, a]) confirmVertex(m, V([0, 0, 0]), false, id)
  const other = primitive(m, 'circle', [200, 0, 0], [100], '#abcdef')
  connect(m, new Set([a, b]))
  assert.deepEqual(m.owners, [a, other, other])
  roundtrip(m)
})

function curvedSides() {
  const m = blank(),
    a = addPart(m, 'A'),
    b = addPart(m, 'B')
  for (const [part, height] of [
    [a, 0],
    [b, 100],
    [a, 100],
  ]) {
    for (const [x, z] of [
      [0, 0],
      [300, 0],
      [300, 200],
      [0, 200],
    ]) {
      m.points.push([x, height + x / 10, z])
      m.owners.push(part)
    }
  }
  for (const n of [0, 4]) {
    for (let i = 0; i < 4; i++) m.edges.push([n + i, n + ((i + 1) % 4)])
    m.faces.push({ ids: [n, n + 1, n + 2, n + 3], color: '#abcdef', method: 0 })
  }
  for (let i = 0; i < 4; i++) {
    const [x, y, z] = m.points[i]
    m.curves.push({
      id: 'c' + i,
      type: 'quadraticBezier',
      start: i + 8,
      end: i,
      control: [x * 0.8 + 30, y + 50, z * 0.8 + 20],
    })
  }
  return { m, a, b }
}
test('曲线侧壁跨物体显式连接，双向选择都能填四面并重载', () => {
  for (const reverse of [true, false]) {
    const { m, a, b } = curvedSides(),
      ids = new Set(reverse ? [b, a] : [a, b])
    const before = structuredClone(m)
    assert.equal(contours(m).length, 0)
    assert.equal(connectionPlan(m, ids).points.length, 4)
    assert.deepEqual(m, before)
    connect(m, ids)
    assert.equal(m.points.length, 8)
    assert.equal(m.parts.length, 1)
    assert.deepEqual(
      m.curves.map((c) => c.control),
      before.curves.map((c) => c.control),
    )
    for (let i = 4; i > 0; i--) {
      const options = contours(m)
      assert.equal(options.length, i)
      m.faces.push({ ...options[0], method: 0, color: '#abcdef' })
    }
    assert.ok(m.faces.every((f) => triangles(m, f).length))
    assert.equal(contours(m).length, 0)
    roundtrip(m)
  }
})
test('拒绝近似接触及多义端点，保留原模型', () => {
  for (const offset of [0, 0.001]) {
    const { m, a, b } = curvedSides()
    if (offset) for (const p of m.points.slice(8)) p[1] += offset
    else {
      m.points.push([...m.points[8]])
      m.owners.push(a)
    }
    const before = structuredClone(m)
    assert.throws(() => connect(m, new Set([a, b])))
    assert.deepEqual(m, before)
  }
})

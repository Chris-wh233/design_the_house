import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, OrthographicCamera, PerspectiveCamera } from 'three'
import { confirmVertex } from '../studio/topology.js'
import { candidatesAt } from '../studio/snap.js'
import { triangles, primitive, candidates } from '../model.js'
import { blank } from '../geometry.js'
const v = (...xyz) => new Vector3(...xyz)
const cam = new OrthographicCamera(-100, 100, 100, -100, 1, 1000)
cam.position.z = 100
const hit = (m, x = 0, y = 0) =>
  candidatesAt(m, cam, 200, 200, x + 100, 100 - y)
function cross(z = 0) {
  return {
    ...blank(),
    points: [
      [-60, 0, 0],
      [60, 0, 0],
      [0, -60, z],
      [0, 60, z],
    ],
    edges: [
      [0, 1],
      [2, 3],
    ],
  }
}
test('悬停不修改模型，端点、交点、中点、线段按半径与优先级排序', () => {
  const m = cross()
  m.points.push([12, 0, 0])
  const old = structuredClone(m)
  assert.deepEqual(
    hit(m, 0, 0).map((q) => q.rank),
    [0, 1],
  )
  assert.equal(hit(m, -1, 0)[0].rank, 1)
  assert.equal(hit(m, -10, 0)[0].rank, 1)
  assert.equal(hit(m, -11, 0)[0].rank, 3)
  assert.deepEqual(m, old)
  m.edges.pop()
  m.points.pop()
  assert.equal(hit(m, 0, 8)[0].rank, 2)
  assert.equal(hit(m, 0, 9).length, 0)
  assert.equal(hit(m, 20, 6)[0].rank, 3)
  assert.equal(hit(m, 20, 7).length, 0)
})
test('投影交叉不合并不同深度的线段，重叠候选先近后远', () => {
  const m = cross(10)
  const hits = hit(m)
  assert.deepEqual(
    hits.map((h) => h.rank),
    [2, 2],
  )
  assert.equal(hits[0].position.z, 10)
  confirmVertex(m, hits[0].position)
  assert.deepEqual(m.edges, [
    [0, 1],
    [2, 4],
    [4, 3],
  ])
})
test('透视下任意位置吸附回投到原屏幕位置', () => {
  const c = new PerspectiveCamera(90, 1, 1, 1000)
  const m = {
    points: [
      [-50, 0, -100],
      [100, 0, -200],
    ],
    edges: [[0, 1]],
  }
  const [h] = candidatesAt(m, c, 200, 200, 100, 100)
  assert.equal(h.rank, 3)
  assert.ok(h.position.distanceTo(v(0, 0, -400 / 3)) < 1e-7)
})
test('三条空间线共用同一交点，重复确认无变化', () => {
  const m = cross()
  m.points.push([0, 0, -20], [0, 0, 20])
  m.edges.push([4, 5])
  const id = confirmVertex(m, v(0, 0, 0))
  assert.equal(m.edges.length, 6)
  assert.ok(m.edges.every((e) => e.includes(id)))
  const before = structuredClone(m)
  assert.equal(confirmVertex(m, v(0, 0, 0)), id)
  assert.deepEqual(m, before)
})
test('独立点保存后可复用并拆分经过它的边', () => {
  let m = blank()
  confirmVertex(m, v(0, 0, 0))
  m = JSON.parse(JSON.stringify(m))
  m.points.push([-1, 0, 0], [1, 0, 0])
  m.edges.push([1, 2])
  assert.equal(confirmVertex(m, v(0, 0, 0)), 0)
  assert.deepEqual(m.edges, [
    [1, 0],
    [0, 2],
  ])
})
for (const method of [0, 1, 2])
  test('非共面四边形重复拆边及重载保持三角网和颜色 ' + method, () => {
    const m = cross()
    m.points = [
      [0, 0, 0],
      [100, 0, 0],
      [100, 20, 100],
      [0, 0, 100],
    ]
    m.edges.push([1, 2], [3, 0])
    m.faces.push({ ids: [0, 1, 2, 3], method, color: '#aabbcc' })
    const original = triangles(m, m.faces[0])
    assert.ok(original.length)
    confirmVertex(m, v(50, 0, 0))
    confirmVertex(m, v(25, 0, 0))
    confirmVertex(m, v(0, 0, 50))
    const copy = JSON.parse(JSON.stringify(m)),
      f = copy.faces[0]
    assert.deepEqual(f.ids, [0, 5, 4, 1, 2, 3, 6])
    assert.deepEqual(triangles(copy, f), original)
    assert.equal(f.color, '#aabbcc')
    assert.deepEqual(candidates(copy), [])
  })
test('共享边的两侧同步更新', () => {
  const m = blank()
  primitive(m, 'box', [0, 0, 0], [100, 100, 100], '#abcdef')
  const id = confirmVertex(m, v(0, 0, -50))
  assert.equal(m.faces.filter((f) => f.ids.includes(id)).length, 2)
})

import { moveVertex } from '../model.js'
test('拆边后共线移动保持面定义，移出原边同步重建平面', () => {
  const m = blank()
  primitive(m, 'quad', [0, 0, 0], [400, 400, 400, 400], '#123456', 'XY')
  const id = confirmVertex(m, v(0, -200, 0))
  assert.ok(moveVertex(m, id, 0, 10.25))
  assert.equal(m.faces[0].corners.length, 4)
  assert.ok(moveVertex(m, id, 1, -300))
  assert.equal(m.faces[0].corners, undefined)
  assert.ok(triangles(m, m.faces[0]).some((p) => p.x === 10.25 && p.y === -300))
})
test('拆边后阻止破坏非共面曲面的移动', () => {
  const m = blank()
  primitive(m, 'quad', [0, 0, 0], [400, 400, 400, 400], '#123456', 'XY')
  m.points[2][2] = 50
  m.faces[0].method = 2
  const id = confirmVertex(m, v(0, -200, 0))
  const before = structuredClone(m)
  assert.equal(moveVertex(m, id, 1, -300), false)
  assert.deepEqual(m, before)
})

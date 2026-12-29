import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, OrthographicCamera } from 'three'
import { blank } from '../geometry.js'
import { contours, triangles, centred } from '../model.js'
import {
  addCurve,
  constrain,
  evaluate,
  evaluator,
  validCurves,
} from '../studio/curves.js'
import { confirmVertex } from '../studio/topology.js'
import { candidatesAt } from '../studio/snap.js'
const v = (...args) => new Vector3(...args)
function shape(type) {
  const m = blank()
  m.points = [
    [-60, 0, 0],
    [60, 0, 0],
  ]
  addCurve(m, type, 0, 1, v(0, 60, 0))
  return m
}
test('世界轴锁定只投影一个坐标，不移动起点', () => {
  const a = v(1, 2, 3),
    b = v(4, 5, 6)
  for (const [axis, expected] of [
    ['x', [4, 2, 3]],
    ['y', [1, 5, 3]],
    ['z', [1, 2, 6]],
    [null, [4, 5, 6]],
  ])
    assert.deepEqual(constrain(a, b, axis).toArray(), expected)
  assert.deepEqual(a.toArray(), [1, 2, 3])
})
test('任意平面的优弧经过指定点，圆心半径稳定', () => {
  const origin = v(10, 30, -20),
    u = v(1, 1, 1).normalize(),
    w = v(0, 1, -1).normalize()
  const a = origin.clone().add(u),
    b = origin.clone().sub(u),
    c = origin.clone().add(w)
  const fn = evaluator('arc', a, b, c)
  assert.ok(fn(2 / 3).distanceTo(b) < 1e-9)
  for (let i = 0; i <= 100; i++)
    assert.ok(Math.abs(fn(i / 100).distanceTo(origin) - 1) < 1e-9)
})
test('共线或重合圆弧无损拒绝', () => {
  const m = blank()
  m.points = [
    [0, 0, 0],
    [1, 1, 1],
  ]
  const old = structuredClone(m)
  for (const p of [v(0, 0, 0), v(1, 1, 1), v(2, 2, 2)]) {
    assert.throws(() => addCurve(m, 'arc', 0, 1, p))
    assert.deepEqual(m, old)
  }
})
for (const type of ['arc', 'quadraticBezier']) {
  test(type + ' 精确吸附、拆分、重载不改变参数轨迹', () => {
    const m = shape(type),
      original = evaluate(m, m.curves[0])
    const cam = new OrthographicCamera(-100, 100, 100, -100, 1, 1000)
    cam.position.z = 100
    const t = 0.314159,
      p = original(t)
    const hits = candidatesAt(m, cam, 200, 200, 100 + p.x, 100 - p.y)
    assert.equal(hits[0].rank, 3)
    assert.ok(hits[0].position.distanceTo(p) < 1e-7)
    assert.equal(
      candidatesAt(m, cam, 200, 200, 100, 100 - original(0.5).y)[0].rank,
      2,
    )
    assert.equal(candidatesAt(m, cam, 200, 200, 40, 100)[0].rank, 0)
    assert.equal(confirmVertex(m, hits[0].position), 2)
    assert.equal(m.points.length, 3)
    const copy = JSON.parse(JSON.stringify(m))
    assert.ok(validCurves(copy))
    const [l, r] = copy.curves.map((c) => evaluate(copy, c))
    for (let i = 0; i <= 100; i++) {
      const s = i / 100
      assert.ok(l(s).distanceTo(original(t * s)) < 1e-6)
      assert.ok(r(s).distanceTo(original(t + s * (1 - t))) < 1e-6)
    }
  })
  test(type + ' 与弦闭合、填面、双向拆分与编辑', () => {
    const m = shape(type)
    m.edges.push([0, 1])
    const [f] = contours(m)
    assert.ok(f && triangles(m, f).length)
    m.faces.push({ ...f, color: '#ffaa22' })
    assert.equal(contours(m).length, 0)
    confirmVertex(m, v(0, 0, 0))
    confirmVertex(m, evaluate(m, m.curves[0])(0.3))
    assert.ok(validCurves(m))
    assert.ok(triangles(m, m.faces[0]).length)
    assert.equal(m.faces[0].ids.length, 4)
    const before = triangles(m, m.faces[0])
    m.curves[0].control[1] += 5
    assert.notDeepEqual(triangles(m, m.faces[0]), before)
    assert.equal(centred(m).children[0].children.length, 1)
  })
}
test('两条曲线共享端点形成闭合透镜', () => {
  const m = shape('arc')
  addCurve(m, 'quadraticBezier', 0, 1, v(0, -60, 0))
  assert.equal(contours(m).length, 1)
})
test('旧折线保留，失效引用和非法参数拒绝', () => {
  const m = {
    ...blank(),
    points: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
    ],
    edges: [
      [0, 1],
      [1, 2],
    ],
  }
  const old = structuredClone(m)
  assert.ok(validCurves(m))
  assert.deepEqual(m, old)
  const c = addCurve(m, 'arc', 0, 2, v(1, 0, 0))
  assert.deepEqual(m.edges, old.edges)
  c.end = 88
  assert.ok(!validCurves(m))
  c.end = 2
  c.control[1] = NaN
  assert.ok(!validCurves(m))
})
test('曲线与直线的真交点优先于中点，投影交点不拆分', () => {
  const m = shape('quadraticBezier')
  m.points.push([0, -40, 0], [0, 80, 0])
  m.edges.push([2, 3])
  const cam = new OrthographicCamera(-100, 100, 100, -100, 1, 1000)
  cam.position.z = 100
  const hit = () => candidatesAt(m, cam, 200, 200, 103, 68)
  assert.equal(hit()[0].rank, 1)
  const copy = structuredClone(m)
  confirmVertex(copy, hit()[0].position)
  assert.equal(copy.points.length, 5)
  assert.equal(copy.curves.length, 2)
  assert.equal(copy.edges.length, 2)
  m.points[2][2] = m.points[3][2] = 1
  assert.ok(!hit().some((h) => h.rank === 1))
})

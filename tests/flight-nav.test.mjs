import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3, Quaternion } from 'three'
import { blank } from '../geometry.js'
import { primitive, modelGroup } from '../model.js'
import { curveIndex } from '../studio/snap.js'
import { addCurve } from '../studio/curves.js'
import { Stroke } from '../studio/brushes/freehand.js'
import { SpatialAnchor } from '../studio/anchor.js'
import { Flight } from '../studio/flight.js'
import { advance, distanceValue, navigation } from '../studio/flight-nav.js'
const v = (...p) => new Vector3(...p)
const close = (p, q) =>
  assert.ok(p.distanceTo(q) < 1e-6, JSON.stringify([p, q]))
function make() {
  const s = new Stroke(),
    c = new SpatialAnchor()
  c.locate(v())
  s.append(v(), 0.5)
  return new Flight(
    c,
    s,
    new Quaternion(),
    2,
    { angle: 90, rate: 30 },
    assert.fail,
  )
}
test('精确前进只接受正数和有限四则表达式', () => {
  for (const [expr, n] of [
    ['1200/3', 400],
    ['(3 + 12.5) * 2', 31],
    ['10-2*3', 4],
    ['.25', 0.25],
    ['-(-500)', 500],
  ])
    assert.equal(distanceValue(expr), n)
  for (const bad of [
    '',
    ' ',
    '1+',
    '0',
    '-3',
    '5/0',
    '5/0+1',
    '1+2)',
    'abc',
    '1;2',
    '1 2',
    '1/0*0',
    'Math.abs(4)',
  ])
    assert.ok(Number.isNaN(distanceValue(bad)), bad)
})
test('按毫米截断后按原路径恢复采样、像素比例及关键点，转向不清空恢复路径', () => {
  const f = make()
  f.travel(100)
  f.rotate(0, -1, 90)
  f.pixel = 3
  f.travel(100)
  const s = f.stroke
  const orig = structuredClone(s.samples)
  f.travel(-125)
  close(s.tip, v(0, 0, -75))
  f.rotate(1, 0, 45)
  f.move('i', 65)
  close(s.tip, v(40, 0, -100))
  f.move('i', 80)
  assert.deepEqual(s.samples, orig)
  assert.deepEqual(s.pixelLengths, [0.5, 2, 3])
  f.travel(-140)
  f.travel(10)
  assert.equal(f.path.remaining, 0)
  assert.equal(f.path.length, 70)
  assert.equal(s.samples.length, 3)
  f.move('i', 5)
  assert.equal(f.path.length, 70)
})
test('回撤跨越已有第三人称轨迹后可恢复固定点', () => {
  const s = new Stroke()
  s.append(v(), 4)
  s.append(v(40, 0, 0), 3)
  s.append(v(40, 0, 20), 2)
  s.pinned.add(1)
  s.pinned.add(2)
  const c = new SpatialAnchor()
  c.locate(s.tip)
  const f = new Flight(c, s, new Quaternion(), 1, {}, assert.fail)
  f.travel(-35)
  assert.equal(s.pinned.size, 0)
  f.down('i', 0)
  f.up('i', 600)
  assert.deepEqual([...s.pinned], [1, 2])
  assert.deepEqual(s.pixelLengths, [4, 3, 2])
  close(s.tip, v(40, 0, 20))
})
test('检查点支持按顺序跳转、移除和可选朝向恢复，不增加模型端点', () => {
  const f = make()
  f.travel(15)
  f.path.mark(f.orientation, f.cursor)
  f.setAngles(0, 90)
  f.travel(30)
  f.path.mark(f.orientation, f.cursor)
  f.setAngles(90, 0)
  f.travel(20)
  assert.equal(f.path.stats().segment, 20)
  assert.equal(f.path.stats().length, 65)
  assert.equal(f.path.stats().height, 30)
  assert.ok(f.jump())
  close(f.forward(), v(1, 0, 0))
  assert.equal(f.path.length, 45)
  f.settings.restoreDirection = true
  assert.ok(f.jump())
  close(f.forward(), v(0, 0, -1))
  assert.equal(f.path.stats().height, 0)
  f.move('i', 50)
  assert.equal(f.path.activeMarks.length, 2)
  f.path.removeMark()
  assert.ok(f.jump())
  assert.equal(f.path.length, 15)
  assert.equal(f.stroke.samples.length, 2)
})
test('转向精度、水平和还原保持位置，锁定目标跨帧减速不穿越', () => {
  const f = make()
  f.setAngles(90, 30)
  f.home(false)
  close(f.forward(), v(1, 0, 0))
  f.home(true)
  close(f.forward(), v(0, 0, -1))
  const p = v(3, 4, 12)
  f.warning = (message) => assert.equal(message, '已精确停靠')
  assert.ok(f.lock({ point: p }))
  f.down('enter', 0)
  f.tick(2000)
  close(f.cursor.position, p)
  assert.equal(f.keys.size, 0)
  assert.equal(f.target, null)
  assert.equal(f.lock({ point: p }), false)
  assert.equal(f.lock({ point: v(1000000, 0, 0) }), false)
  f.lock({ point: v() })
  f.rotate(1, 0, 2)
  assert.equal(f.target, null)
})
test('不同帧率跨多个刹车区间的减速距离相同', () => {
  assert.equal(advance(100, 8, 'free'), 100)
  assert.equal(advance(100, 8, 'stop'), 8)
  assert.equal(advance(100, 8, 'slow'), 5)
  for (const hz of [10, 30, 60, 144]) {
    let remaining = 300
    for (let i = 0; i < hz; i++)
      remaining -= advance(600 / hz, remaining, 'slow')
    assert.ok(Math.abs(remaining - 10) < 1e-6)
  }
})
test('预测命中线和面，锁定端点、中点、真实交点，避免投影伪交点', () => {
  const m = blank(),
    cam = new PerspectiveCamera(75, 1, 0.05, 1e5)
  m.points = [
    [-10, 0, -50],
    [10, 0, -50],
    [0, -10, -50],
    [0, 10, -50],
    [0, 0, -100],
  ]
  m.edges = [
    [0, 1],
    [2, 3],
  ]
  const nav = navigation(m, curveIndex(m), [])
  const hit = nav.predict(v(), v(0, 0, -1))
  assert.equal(hit.distance, 50)
  close(nav.aim(cam, 500, 500, '0').point, v(0, 0, -100))
  close(nav.aim(cam, 500, 500, '1').point, v(0, 0, -50))
  m.points[2][2] = m.points[3][2] = -80
  const second = navigation(m, curveIndex(m), [])
  assert.equal(second.aim(cam, 500, 500, '1'), null)
  close(second.aim(cam, 500, 500, '2').point, v(0, 0, -50))
  primitive(m, 'box', [0, -5, -20], [10, 10, 10], '#333333')
  const scene = modelGroup(m)
  const face = navigation(m, curveIndex(m), scene.children).predict(
    v(),
    v(0, 0, -1),
  )
  assert.equal(face.label, '表面')
  assert.equal(face.distance, 15)
})
test('可预测弧线和贝塞尔曲线的真实命中，不把反向目标当作命中', () => {
  for (const type of ['arc', 'quadraticBezier']) {
    const m = blank()
    m.points = [
      [-100, 0, -200],
      [100, 0, -200],
    ]
    addCurve(m, type, 0, 1, v(0, 0, -100))
    const nav = navigation(m, curveIndex(m), [])
    close(
      nav.predict(v(), v(0, 0, -1)).point,
      v(0, 0, type === 'arc' ? -100 : -150),
    )
    assert.equal(nav.predict(v(), v(0, 0, 1)), null)
  }
})
test('退出再进入保留当前笔的检查点和恢复路径，第三人称续画只保留共同前缀上的检查点', () => {
  const f = make()
  f.travel(20)
  f.path.mark(f.orientation, f.cursor)
  f.travel(30)
  f.travel(-10)
  function reenter() {
    return new Flight(
      f.cursor,
      f.stroke,
      new Quaternion(),
      0.5,
      {},
      assert.fail,
    )
  }
  assert.equal(reenter().path.remaining, 10)
  f.stroke.append(v(0, 0, -60), 1)
  const changed = reenter()
  assert.equal(changed.path.activeMarks.length, 1)
  assert.equal(changed.path.remaining, 0)
  f.stroke.clear()
  f.stroke.append(v(), 1)
  assert.equal(reenter().path.activeMarks.length, 0)
})
test('同一曲线双交点选近端，眼睛处于近端时仍预测远端', () => {
  for (const type of ['arc', 'quadraticBezier']) {
    const m = blank()
    m.points = [
      [-100, 0, -200],
      [100, 0, -200],
    ]
    addCurve(m, type, 0, 1, v(0, 0, -100))
    const index = curveIndex(m),
      fn = index.entries.get(m.curves[0]).fn
    const a = fn(0.25),
      b = fn(0.75),
      dir = v(1, 0, 0)
    const nav = navigation(m, index, [])
    close(nav.predict(a.clone().addScaledVector(dir, -200), dir).point, a)
    close(nav.predict(a, dir).point, b)
    assert.equal(nav.predict(a.clone().add(v(0, 2, 0)), dir), null)
  }
})

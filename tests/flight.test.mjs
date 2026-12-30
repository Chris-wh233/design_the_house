import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { SpatialAnchor } from '../studio/anchor.js'
import { Flight } from '../studio/flight.js'
import { Stroke } from '../studio/brushes/freehand.js'
import { nearestIndex } from '../studio/nearest.js'
import { curveIndex } from '../studio/snap.js'
import { blank } from '../geometry.js'
import { addCurve } from '../studio/curves.js'
const v = (...p) => new Vector3(...p)
function make() {
  const c = new SpatialAnchor(),
    stroke = new Stroke()
  c.locate(v())
  stroke.append(c.position, 2)
  return new Flight(
    c,
    stroke,
    new Quaternion(),
    0.4,
    { angle: 90, rate: 30 },
    assert.fail,
  )
}
function close(p, q) {
  assert.ok(p.distanceTo(q) < 1e-6, JSON.stringify([p, q]))
}
test('视线前进，转向不落笔，回撤按毫米跨越折角且保留视线', () => {
  const f = make()
  function tap(key) {
    f.down(key, 0)
    f.up(key, 10)
  }
  tap('enter')
  tap('d')
  tap('enter')
  close(f.cursor.position, v(10, 0, -10))
  tap('w')
  close(f.forward(), v(0, 1, 0))
  assert.equal(f.stroke.samples.length, 3)
  f.cursor.step = 15
  tap('u')
  close(f.stroke.tip, v(0, 0, -5))
  close(f.forward(), v(0, 1, 0))
  tap('enter')
  close(f.stroke.tip, v(0, 15, -5))
  tap('u')
  tap('u')
  tap('u')
  assert.equal(f.stroke.samples.length, 1)
  close(f.stroke.tip, v())
})
test('长按按时间积分，释放与失焦后停止，旋转独立于回撤', () => {
  for (const hz of [24, 60, 144]) {
    const f = make()
    f.precision(2)
    f.down('enter', 0)
    f.down('enter', 50)
    for (let i = 1; i < hz; i++) f.tick((i * 1000) / hz)
    f.up('enter', 1000)
    close(f.stroke.tip, v(0, 0, -160))
    f.down('u', 1000)
    f.down('a', 1000)
    f.tick(1500)
    f.clear()
    f.tick(2000)
    close(f.stroke.tip, v(0, 0, -100))
    assert.ok(Math.abs(f.forward().x + Math.sin((8.5 * Math.PI) / 180)) < 1e-7)
  }
})
test('最近点包含视野外点、线内垂足和可选历史，排除末端', () => {
  const m = blank()
  const none = nearestIndex(m, curveIndex(m))
  assert.equal(none(v()), null)
  close(
    none(v(), [
      [0, 0, -40],
      [0, 0, -8],
      [0, 0, 0],
    ]),
    v(0, 0, -20),
  )
  m.points = [
    [-10, 0, 4],
    [10, 0, 4],
    [0, 0, 9],
  ]
  m.edges = [[0, 1]]
  const find = nearestIndex(m, curveIndex(m))
  close(find(v()), v(0, 0, 4))
  close(find(v(0, 0, 10)), v(0, 0, 9))
  close(find(v(15, 0, 3)), v(10, 0, 4))
})
test('圆弧和贝塞尔取世界空间极小值，包含端点', () => {
  for (const type of ['arc', 'quadraticBezier']) {
    const m = blank()
    m.points = [
      [-100, 0, 0],
      [100, 0, 0],
    ]
    addCurve(m, type, 0, 1, v(0, 100, 0))
    const index = curveIndex(m),
      find = nearestIndex(m, index)
    const p = index.entries.get(m.curves[0]).fn(0.3274)
    close(find(p.clone().add(v(0, 0, 15))), p)
    close(find(v(-101, -5, 0)), v(-100, 0, 0))
  }
})
test('自由曲线按显示轨迹逐段检测，跨分块搜索', () => {
  const m = blank(),
    s = new Stroke()
  for (let i = 0; i <= 300; i++) s.append(v(i, 0, i), 1)
  m.points = [s.samples[0], s.samples[300]]
  m.curves = [s.definition(0, 1)]
  close(nearestIndex(m, curveIndex(m))(v(175, 20, 176)), v(175.5, 0, 175.5))
})
test('锁轴、平面转向和目标锁定相互切换', () => {
  const f = make()
  for (const mode of ['X', '-X', 'Y', '-Y', 'Z', '-Z']) {
    f.constrain(mode)
    f.rotate(1, 0, 90)
    close(
      f.forward(),
      v().setComponent(
        'XYZ'.indexOf(mode.at(-1)),
        mode.startsWith('-') ? -1 : 1,
      ),
    )
  }
  f.constrain('pZ')
  f.rotate(0, 1, 30)
  assert.ok(Math.abs(f.forward().z) < 1e-8)
  f.lock({ point: v(1, 2, 3) })
  assert.equal(f.constraint, '')
})
test('恒定曲率左右四分之一圆、分帧、回撤恢复及关键点', () => {
  for (const sign of [-1, 1])
    for (const frames of [1, 60]) {
      const f = make()
      f.radius = sign * 100
      for (let i = 0; i < frames; i++) f.travel((50 * Math.PI) / frames)
      close(f.stroke.tip, v(-100 * sign, 0, -100))
      close(f.forward(), v(-sign, 0, 0))
      const n = f.stroke.samples.length
      f.seek(0)
      f.seek(1000)
      assert.equal(f.stroke.pinned.size, n - 1)
      close(f.stroke.tip, v(-100 * sign, 0, -100))
    }
})
test('大量采样的镜像保持原轨迹，平面内不重复', () => {
  const f = make()
  f.stroke.mirror = 0
  for (let i = 0; i < 19000; i++) f.travel(1)
  assert.equal(f.stroke.reflected(), null)
  f.stroke.mirror = 2
  assert.equal(f.stroke.reflected().at(-1)[2], 19000)
  assert.equal(f.stroke.tip.z, -19000)
  f.stroke.clear()
  assert.equal(f.stroke.mirror, null)
})

test('滚转保持前向、改变局部抬头方向，整圈与归零均可恢复', () => {
  const f = make()
  const tap = (k) => {
    f.down(k, 0)
    f.up(k, 20)
  }
  tap('q')
  assert.ok(Math.abs(f.rollAngle() - 90) < 1e-8)
  close(f.forward(), v(0, 0, -1))
  tap('w')
  close(f.forward(), v(-1, 0, 0))
  f.levelRoll()
  close(f.forward(), v(-1, 0, 0))
  assert.ok(Math.abs(f.rollAngle()) < 1e-8)
  const before = f.orientation.clone()
  for (let i = 0; i < 4; i++) tap('e')
  assert.ok(f.orientation.angleTo(before) < 1e-6)
  assert.equal(f.stroke.samples.length, 1)
})
test('垂直姿态及滚转独立灵敏度，长按与释放保持帧率无关', () => {
  for (const fps of [30, 60, 144]) {
    const f = make()
    f.setAngles(30, 60)
    f.rotate(1, 0, 30)
    const d = f.forward()
    f.settings.rollAngle = 7
    f.settings.rollRate = 50
    f.down('e', 0)
    for (let i = 1; i <= fps; i++) f.tick((1250 * i) / fps)
    f.up('e', 1250)
    f.tick(5000)
    assert.ok(Math.abs(f.rollAngle() + 57) < 1e-6)
    f.levelRoll()
    close(d, f.forward())
    assert.ok(Math.abs(f.rollAngle()) < 1e-6)
  }
})
test('同时俯仰偏航滚转的持续姿态与刷新率无关', () => {
  const run = (fps) => {
    const f = make()
    for (const k of ['w', 'a', 'q']) f.down(k, 0)
    for (let i = 1; i <= fps; i++) f.tick((1250 * i) / fps)
    assert.equal(f.stroke.samples.length, 1)
    return f.orientation
  }
  assert.ok(run(30).angleTo(run(144)) < 1e-6)
})

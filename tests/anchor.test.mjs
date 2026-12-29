import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {
  SpatialAnchor,
  cameraDirection,
  dockPoint,
  dockWorld,
  planePoint,
} from '../studio/anchor.js'
import { AnchorMotion, ConfirmGesture, movementKey } from '../studio/input.js'
const almost = (a, b, tol = 1e-7) =>
  assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`)
const camera = (pos = [600, 700, 1000]) => {
  const cam = new T.PerspectiveCamera(39, 2, 1, 300000)
  cam.position.set(...pos)
  cam.lookAt(0, 0, 0)
  cam.updateMatrixWorld()
  return cam
}
const k = (...keys) => new Set(keys)
test('停靠屏幕边距，首次键盘运动使用观察中心平面', () => {
  const cam = camera(),
    target = new T.Vector3(),
    a = new SpatialAnchor()
  assert.equal(a.docked, true)
  assert.deepEqual(dockPoint(800, 400).toArray(), [48, 352])
  const p = dockWorld(cam, target, 800, 400),
    screen = p.clone().project(cam)
  almost((screen.x + 1) * 400, 48)
  almost((1 - screen.y) * 200, 352)
  almost(p.clone().sub(target).dot(cam.getWorldDirection(new T.Vector3())), 0)
  a.undock(cam, target, 800, 400)
  assert.ok(a.position.distanceTo(p) < 1e-6)
})
test('旋转视角不会移动锚点，W/S 随任意相机方向改变', () => {
  const cam = camera(),
    a = new SpatialAnchor(),
    p = new T.Vector3(10, 20, 30)
  a.locate(p)
  for (const pos of [
    [600, 700, 1000],
    [-900, 500, 200],
    [0, -800, 20],
  ]) {
    cam.position.set(...pos)
    cam.lookAt(0, 0, 0)
    cam.updateMatrixWorld()
    almost(
      cameraDirection(cam, k('w')).dot(cam.getWorldDirection(new T.Vector3())),
      1,
    )
    almost(
      cameraDirection(cam, k('s')).dot(cam.getWorldDirection(new T.Vector3())),
      -1,
    )
    assert.deepEqual(a.position.toArray(), [10, 20, 30])
  }
})
test('左右与上下为相机局部轴，组合位移归一化且反向抵消', () => {
  const cam = camera()
  const right = cameraDirection(cam, k('d')),
    up = cameraDirection(cam, k('space'))
  almost(right.dot(up), 0)
  almost(cameraDirection(cam, k('a')).dot(right), -1)
  almost(cameraDirection(cam, k('space'), true).dot(up), -1)
  almost(cameraDirection(cam, k('w', 'd', 'space')).length(), 1)
  assert.equal(cameraDirection(cam, k('w', 's', 'a', 'd')).lengthSq(), 0)
})
test('鼠标固定平面保持当前锚点轴坐标，跟随视角保持锚点深度', () => {
  const cam = camera(),
    p = new T.Vector3(10, 20, 30),
    target = new T.Vector3(),
    ndc = new T.Vector2(0.1, -0.1)
  for (const [plane, axis] of [
    ['XZ', 'y'],
    ['XY', 'z'],
    ['YZ', 'x'],
  ])
    almost(planePoint(cam, target, ndc, plane, p)[axis], p[axis])
  const q = planePoint(cam, target, ndc, 'view', p)
  almost(q.clone().sub(p).dot(cam.getWorldDirection(new T.Vector3())), 0)
})
test('锚点定位克隆数据，移动解除吸附，档位及自定义参数', () => {
  const a = new SpatialAnchor(),
    p = new T.Vector3(1, 2, 3)
  a.locate(p, 0)
  p.x = 99
  assert.equal(a.position.x, 1)
  a.move(new T.Vector3(1, 0, 0))
  assert.equal(a.position.x, 2)
  assert.equal(a.snapTarget, null)
  a.precision(1)
  assert.equal(a.step, 1)
  assert.equal(a.speed, 30)
  a.precision(3)
  assert.equal(a.step, 100)
  assert.equal(a.speed, 1000)
  assert.equal(a.configure('speed', -1), false)
  assert.equal(a.configure('step', NaN), false)
  assert.ok(a.configure('speed', 500))
  assert.equal(a.speed, 500)
  assert.equal(a.locate(new T.Vector3(Infinity, 0, 0)), false)
  a.reset()
  assert.equal(a.docked, true)
})
test('短按只移动一个步长，浏览器 repeat 不追加步长，松开即停止', () => {
  const steps = []
  const m = new AnchorMotion((keys, shift, elapsed) =>
    steps.push({ keys: [...keys], shift, elapsed }),
  )
  assert.ok(m.down('w', false, 0))
  assert.equal(m.down('w', false, 100), false)
  m.tick(200)
  m.up('w', false, 240)
  m.tick(900)
  assert.equal(steps.length, 1)
  assert.equal(steps[0].elapsed, null)
  assert.equal(m.active, false)
})
test('长按在 30/60/144Hz 速度一致，先等250ms后连续位移', () => {
  for (const hz of [30, 60, 144]) {
    let displacement = 0
    const m = new AnchorMotion(
      (_, __, seconds) =>
        (displacement += seconds === null ? 10 : seconds * 200),
    )
    m.down('w', false, 0)
    for (let t = 1000 / hz; t < 1000; t += 1000 / hz) m.tick(t)
    m.up('w', false, 1000)
    almost(displacement, 160)
  }
})
test('组合方向键与 Shift 状态独立，失焦清除后不继续移动', () => {
  let captures = []
  const m = new AnchorMotion((keys, shift, seconds) =>
    captures.push({ keys: [...keys], shift, seconds }),
  )
  m.down('w', false, 0)
  m.down('space', true, 10)
  assert.deepEqual(captures.at(-1).keys, ['w', 'space'])
  assert.equal(captures.at(-1).shift, true)
  m.setShift(false, 20)
  m.up('w', false, 30)
  m.tick(200)
  m.tick(290)
  assert.equal(captures.at(-1).shift, false)
  assert.deepEqual(captures.at(-1).keys, ['space'])
  const n = captures.length
  m.clear()
  m.tick(500)
  assert.equal(captures.length, n)
})
test('点击只定位；双击只确认第一位置一次；移动取消双击', () => {
  const g = new ConfirmGesture()
  let positions = 0,
    commits = 0
  const locate = () => {
    positions++
  }
  const commit = () => {
    commits++
  }
  g.click(10, 10, 1, locate, commit)
  assert.equal(commits, 0)
  g.click(12, 10, 2, locate, commit)
  assert.equal(positions, 1)
  assert.equal(commits, 1)
  g.click(12, 10, 3, locate, commit)
  assert.equal(commits, 1)
  g.click(20, 20, 1, locate, commit)
  g.moved(100, 100)
  g.click(20, 20, 2, locate, commit)
  assert.equal(commits, 1)
  g.cancel()
  g.click(20, 20, 2, locate, commit)
  assert.equal(commits, 1)
})
test('物理键位及空格识别，与视角无关', () => {
  assert.equal(movementKey({ code: 'KeyW', key: 'W' }), 'w')
  assert.equal(movementKey({ code: 'Space', key: ' ' }), 'space')
  assert.equal(movementKey({ key: 'D' }), 'd')
  assert.equal(movementKey({ key: 'Escape' }), null)
})

test('绘制平面与坐标输入使用相同的逐轴范围', () => {
  const cam = camera([50000, 50000, 1000])
  const target = new T.Vector3(50000, 50000, 0)
  cam.lookAt(target)
  const p = planePoint(cam, target, new T.Vector2(), 'XY')
  assert.ok(p && p.distanceTo(target) < 1e-6)
  cam.position.x = 61000
  assert.equal(planePoint(cam, target, new T.Vector2(), 'XY'), null)
})

test('低帧率及松键前的余量按实际按住时间累计', () => {
  let distance = 0
  const motion = new AnchorMotion((_, __, dt) => {
    distance += dt === null ? 10 : dt * 200
  })
  motion.down('d', false, 0)
  motion.tick(350)
  motion.tick(660)
  motion.up('d', false, 1000)
  almost(distance, 160)
  motion.tick(2000)
  almost(distance, 160)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { Look, strokeTargets } from '../studio/look.js'
import { Stroke } from '../studio/brushes/freehand.js'
import { candidatesAt } from '../studio/snap.js'
import { Flight } from '../studio/flight.js'
import { SpatialAnchor } from '../studio/anchor.js'

test('自由观察独立于姿态，回头恢复偏移，回正保留滚转', () => {
  const look = new Look(),
    cam = new PerspectiveCamera()
  const pose = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1.2)
  const original = pose.clone()
  look.move(450, 120, 0.2, false)
  look.apply(cam, pose, false)
  const angled = cam.quaternion.clone()
  assert.ok(angled.angleTo(pose) > 1)
  look.apply(cam, pose, true)
  assert.ok(cam.getWorldDirection(new Vector3()).z > 0.999)
  look.apply(cam, pose, false)
  assert.ok(cam.quaternion.angleTo(angled) < 1e-6)
  look.reset()
  look.apply(cam, pose, false)
  assert.ok(cam.quaternion.equals(original) && pose.equals(original))
  look.move(0, 100, 0.1, true)
  assert.ok(look.pitch > 0)
})
test('未提交轨迹可选中内部位置，未增加正式端点或更改采样', () => {
  const stroke = new Stroke()
  for (const x of [-100, 0, 100]) stroke.append(new Vector3(x, 0, -200), 1)
  const before = JSON.stringify(stroke)
  const { model, index } = strokeTargets(stroke)
  const hits = candidatesAt(
    model,
    new PerspectiveCamera(90, 1, 0.05, 1000),
    400,
    400,
    250,
    200,
    index,
  )
  assert.ok(
    hits.some((h) => h.position.distanceTo(new Vector3(50, 0, -200)) < 0.001),
  )
  assert.equal(model.points.length, 2)
  assert.equal(JSON.stringify(stroke), before)
})
test('瞄准背后保持相机上向，重合拒绝，锁定独立于一次性瞄准', () => {
  const cursor = new SpatialAnchor(),
    stroke = new Stroke()
  cursor.locate(new Vector3(3, 4, 5))
  stroke.append(cursor.position, 1)
  const f = new Flight(cursor, stroke, new Quaternion(), 1, {}, assert.fail)
  f.roll(67)
  const up = () => new Vector3(0, 1, 0).applyQuaternion(f.orientation)
  const old = up()
  assert.equal(f.aim(cursor.position), false)
  assert.ok(f.aim(new Vector3(3, 4, 50)))
  assert.ok(up().distanceTo(old) < 1e-6)
  assert.equal(f.target, null)
  assert.ok(f.lock({ point: new Vector3(3, 40, 5), label: '选中点' }))
  assert.ok(f.forward().y > 0.999)
  assert.equal(f.target.label, '选中点')
  assert.equal(stroke.samples.length, 1)
})

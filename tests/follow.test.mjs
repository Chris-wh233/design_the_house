import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { followEye, zoomFollow, Look } from '../studio/look.js'

test('跟随相机在滚转、回头和自由观察中保持锚点位置，切回不改变航向', () => {
  const look = new Look(),
    tip = new Vector3(12, 25, -33)
  const q = new Quaternion().setFromAxisAngle(
    new Vector3(1, 2, 3).normalize(),
    2,
  )
  const original = q.clone()
  look.move(340, 260, 0.2, false)
  for (const rear of [true, false])
    for (const fov of [35, 75, 110]) {
      const eye = new PerspectiveCamera(fov, 1.5, 0.05, 4000000)
      look.apply(eye, q, rear)
      const direction = eye.quaternion.clone()
      for (const d of [30, 600, 10000]) {
        followEye(eye, tip, d)
        eye.updateMatrixWorld()
        const projected = tip.clone().project(eye)
        assert.ok(
          Math.abs(projected.x) < 1e-10 && Math.abs(projected.y + 0.24) < 1e-10,
        )
        assert.ok(Math.abs(eye.worldToLocal(tip.clone()).z + d) < 1e-8)
      }
      followEye(eye, tip, 0)
      assert.deepEqual(eye.position, new Vector3(12, 25, -33))
      assert.ok(eye.quaternion.equals(direction))
      assert.deepEqual(q, original)
    }
})
test('跟随距离有上下限，可反向缩放', () => {
  assert.equal(zoomFollow(30, -200), 30)
  assert.equal(zoomFollow(10000, 200), 10000)
  assert.ok(Math.abs(zoomFollow(zoomFollow(600, 120), -120) - 600) < 1e-8)
})

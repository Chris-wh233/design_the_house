import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3, Vector2 } from 'three'
import { directions, orient, changeProjection } from '../studio/views.js'
import { planePoint } from '../studio/anchor.js'
import { pixelSize, dragPoint, Stroke } from '../studio/brushes/freehand.js'
import { rewindStroke } from '../studio/rewind.js'
import { indexErase, contained } from '../studio/erase.js'
import { candidatesAt } from '../studio/snap.js'
const zero = new Vector3()
function camera() {
  const p = new PerspectiveCamera(39, 1, 1, 4000000)
  p.position.z = 1000
  p.updateMatrixWorld()
  return p
}
test('六向与等轴测保持中心，正交与透视切换保持目标平面比例', () => {
  for (const [id, [, x, y, z]] of Object.entries(directions)) {
    const c = camera()
    orient(c, zero, id)
    const q = changeProjection(c, zero)
    assert.ok(
      q.getWorldDirection(new Vector3()).dot(new Vector3(x, y, z).normalize()) <
        -0.99999,
    )
    const p = new Vector3(20, 35, 0).applyQuaternion(c.quaternion)
    assert.ok(
      new Vector2(...p.clone().project(c).toArray()).distanceTo(
        new Vector2(...p.clone().project(q).toArray()),
      ) < 1e-9,
    )
    q.zoom = 2
    q.updateProjectionMatrix()
    const back = changeProjection(q, zero)
    assert.ok(
      Math.abs(pixelSize(back, zero, 600) - pixelSize(q, zero, 600)) < 1e-8,
    )
  }
})
test('正交拖动、回撤与深度无关，固定平面侧视不误落笔', () => {
  const c = changeProjection(camera(), zero)
  const step = pixelSize(c, zero, 600)
  for (const z of [-10000, 2000]) {
    const p = new Vector3(0, 0, z)
    const end = dragPoint(c, 'XY', p, 10, 0, 600, 600)
    assert.ok(Math.abs(end.x - step * 10) < 1e-8)
    const line = new Stroke()
    line.append(p, step)
    line.append(end, step)
    rewindStroke(line, 2)
    assert.ok(Math.abs(line.tip.x - step * 8) < 1e-8)
  }
  assert.equal(planePoint(c, zero, new Vector2(), 'XZ'), null)
})
test('正交投影拾取与严格框擦覆盖不同深度，排除近裁面后的点', () => {
  const c = changeProjection(camera(), zero)
  const m = {
    points: [
      [0, 0, 0],
      [0, 0, 700],
      [0, 0, 160000],
    ],
    edges: [],
    faces: [],
  }
  const units = indexErase(m, c, 600, 600)
  assert.equal(
    contained(units, { left: 298, right: 302, top: 298, bottom: 302 }).length,
    2,
  )
  assert.equal(
    contained(units, { left: 300, right: 302, top: 298, bottom: 302 }).length,
    0,
  )
  assert.equal(candidatesAt(m, c, 600, 600, 300, 300).length, 2)
})

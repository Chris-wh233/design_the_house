import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import {
  Stroke,
  dragPoint,
  pixelSize,
  MAX_SAMPLES,
} from '../studio/brushes/freehand.js'
import { blank } from '../geometry.js'
import { evaluate, validCurves, samples } from '../studio/curves.js'
import { confirmVertex } from '../studio/topology.js'
import { contours, triangles } from '../model.js'
const v = (...p) => new Vector3(...p)
function model(s) {
  const m = blank()
  const a = confirmVertex(m, v(...s.samples[0])),
    b = confirmVertex(m, s.tip)
  return { ...m, version: 2, curves: [s.definition(a, b)] }
}
test('相机旋转、变焦和切换输入后从真实末端续画，保留原始深度步长', () => {
  const c = new PerspectiveCamera(45, 2, 1, 50000)
  c.position.z = 1000
  const s = new Stroke()
  s.append(v(), pixelSize(c, v(), 500))
  const p = dragPoint(c, 'view', s.tip, 10, 0, 1000, 500)
  s.append(p, pixelSize(c, p, 500))
  s.append(s.tip.add(v(0, 0, -50)), pixelSize(c, s.tip, 500))
  const before = structuredClone(s.samples),
    scale = s.pixelLengths[0]
  c.position.set(200, 800, 1600)
  c.lookAt(s.tip)
  const q = dragPoint(c, 'view', s.tip, 3, 4, 1000, 500)
  assert.ok(Math.abs(s.tip.distanceTo(q) - 5 * pixelSize(c, s.tip, 500)) < 1e-7)
  assert.equal(s.pixelLengths[0], scale)
  assert.deepEqual(s.samples, before)
  assert.equal(dragPoint(c, 'XZ', s.tip, 30, 20, 1000, 500).y, s.tip.y)
})
test('临时定位可替换及取消，连接两端在平滑后固定', () => {
  const s = new Stroke()
  s.append(v(), 1)
  s.append(v(10, 0, 0), 1)
  s.locate(v(100, 0, 0))
  s.locate(v(20, 40, 0))
  assert.equal(s.samples.length, 2)
  s.pending = null
  assert.ok(s.tip.equals(v(10, 0, 0)))
  s.locate(v(20, 50, 0))
  s.connect(3)
  s.append(v(30, 40, 10), 3)
  const m = model(s)
  const path = samples(evaluate(m, m.curves[0]))
  assert.deepEqual(
    path.map((p) => p.toArray()),
    s.samples,
  )
  s.clear()
  assert.equal(m.curves[0].samples.length, 4)
  assert.equal(s.active, false)
})
test('原始和平滑模式独立，保存重载后非共面轨迹不丢失', () => {
  const s = new Stroke()
  for (const p of [v(), v(2, 5, 0), v(8, 1, 0), v(9, 8, -7)]) s.append(p, 1)
  const m = JSON.parse(JSON.stringify(model(s))),
    c = m.curves[0]
  assert.ok(validCurves(m))
  const raw = structuredClone(c.samples)
  assert.notDeepEqual(evaluate(m, c).path[1].toArray(), raw[1])
  c.smoothing = 0
  assert.deepEqual(
    evaluate(m, c).path.map((p) => p.toArray()),
    raw,
  )
  assert.deepEqual(c.samples, raw)
})
test('大量采样仅创建首尾端点，拒绝超限和损坏的尺度或坐标', () => {
  const s = new Stroke()
  for (let i = 0; i < MAX_SAMPLES; i++) s.append(v(i, i % 2, 0), 1)
  assert.equal(s.append(v(-1, 1, 1), 1), false)
  const m = model(s)
  assert.equal(m.points.length, 2)
  assert.ok(validCurves(m))
  m.curves[0].pixelLengths[5] = 0
  assert.ok(!validCurves(m))
  m.curves[0].pixelLengths[5] = 1
  m.curves[0].samples[1][2] = NaN
  assert.ok(!validCurves(m))
})
test('闭合自由路径可填面，显式拆分后保持原有轮廓', () => {
  const s = new Stroke()
  for (const p of [v(), v(100, 0, 0), v(100, 100, 0), v(0, 100, 0), v()])
    s.append(p, 1)
  const m = model(s),
    [f] = contours(m)
  assert.ok(f && triangles(m, f).length)
  m.faces.push({ ...f, color: '#123456' })
  const fn = evaluate(m, m.curves[0])
  confirmVertex(m, fn(0.375))
  assert.equal(m.curves.length, 2)
  assert.ok(validCurves(m))
  assert.ok(triangles(m, m.faces[0]).length)
  assert.equal(contours(m).length, 0)
  assert.deepEqual(
    evaluate(m, m.curves[0]).path.slice(0, 2),
    fn.path.slice(0, 2),
  )
})
test('稀疏长段按透视深度吸附，内部采样不作为端点候选', async () => {
  const { candidatesAt } = await import('../studio/snap.js')
  const s = new Stroke()
  s.smoothing = 0
  for (const p of [v(-100, 0, -200), v(50, 0, -100), v(50, 40, -100)])
    s.append(p, 1)
  const m = model(s)
  const cam = new PerspectiveCamera(90, 1, 1, 5000)
  const [hit] = candidatesAt(m, cam, 200, 200, 100, 100)
  assert.equal(hit.rank, 3)
  assert.ok(hit.position.distanceTo(v(0, 0, -400 / 3)) < 1e-6)
  assert.ok(!candidatesAt(m, cam, 200, 200, 150, 100).some((h) => h.rank === 0))
})

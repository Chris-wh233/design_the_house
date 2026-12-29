import test from 'node:test'
import assert from 'node:assert/strict'
import { blank } from '../geometry.js'
import { primitive, triangles, V } from '../model.js'
import { validCurves } from '../studio/curves.js'

const origin = [30, 40, 50],
  color = '#302040'
for (const [shape, sizes] of [
  ['triangle', [300, 400, 500]],
  ['quad', [400, 400, 400, 400]],
  ['quad', [180, 350, 410, 280]],
]) {
  test(shape + ' ' + sizes + ' 保持各边尺寸且只生成一个二维面', () => {
    for (const plane of ['XY', 'XZ', 'YZ']) {
      const m = blank()
      primitive(m, shape, origin, sizes, color, plane)
      assert.equal(m.faces.length, 1)
      assert.equal(m.points.length, sizes.length)
      assert.equal(triangles(m, m.faces[0]).length, 3 * (sizes.length - 2))
      const fixed = [...'XYZ'].findIndex((c) => !plane.includes(c))
      m.points.forEach((p, i) => {
        assert.equal(p[fixed], origin[fixed])
        assert.ok(
          Math.abs(
            V(p).distanceTo(V(m.points[(i + 1) % sizes.length])) - sizes[i],
          ) < 1e-7,
        )
      })
      if (sizes.every((n) => n === 400))
        assert.ok(
          Math.abs(
            V(m.points[0]).distanceTo(V(m.points[2])) - 400 * Math.SQRT2,
          ) < 1e-7,
        )
    }
  })
}
test('无效边长不改变模型', () => {
  for (const sizes of [
    [10, 20, 30],
    [5, 5, 10, 25],
  ]) {
    const m = blank()
    assert.throws(() =>
      primitive(
        m,
        sizes.length === 3 ? 'triangle' : 'quad',
        origin,
        sizes,
        color,
      ),
    )
    assert.deepEqual(m, blank())
  }
})
test('二维圆面保留两条半圆弧和直径', () => {
  const m = blank()
  primitive(m, 'circle', origin, [600], color, 'YZ')
  assert.equal(m.faces.length, 1)
  assert.equal(m.curves.length, 2)
  assert.ok(validCurves(m))
  const vertices = triangles(m, m.faces[0])
  assert.ok(vertices.length > 0)
  for (const p of vertices) {
    assert.equal(p.x, 30)
    assert.ok(Math.abs(p.distanceTo(V(origin)) - 300) < 1e-6)
  }
})
test('球体闭合且顶点等距，方体与圆柱仍能生成有效面', () => {
  for (const [k, sizes, count] of [
    ['sphere', [600], 96],
    ['cube', [600, 400, 300], 6],
    ['cyl', [400, 300], 26],
  ]) {
    const m = blank()
    primitive(m, k === 'cube' ? 'box' : k, origin, sizes, color)
    assert.equal(m.faces.length, count)
    for (const f of m.faces) assert.ok(triangles(m, f).length > 0)
    assert.equal(m.points.length - m.edges.length + m.faces.length, 2)
    if (k === 'sphere')
      for (const p of m.points)
        assert.ok(Math.abs(V(p).distanceTo(V(origin)) - 300) < 1e-6)
  }
})

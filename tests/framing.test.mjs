import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, PerspectiveCamera, Vector3 } from 'three'
import { frameBox } from '../scene.js'

for (const [width, height, left, right, top, bottom] of [
  [730, 700, 108, 24, 88, 88],
  [510, 540, 110, 22, 86, 142],
  [990, 740, 110, 256, 86, 88],
  [390, 780, 86, 24, 88, 88],
]) {
  test(`适应画布在 ${width} × ${height} 时保留工具栏和浮窗空间`, () => {
    const camera = new PerspectiveCamera(43, width / height, 1, 300000)
    const ctrl = {
      target: new Vector3(),
      minDistance: 80,
      maxDistance: 160000,
      update: () => camera.updateMatrixWorld(),
    }
    for (const [w, h, d] of [
      [14000, 2800, 9000],
      [60000, 2200, 800],
      [900, 720, 300],
    ]) {
      const box = new Box3(new Vector3(-400, 0, -250), new Vector3(w, h, d))
      frameBox(camera, ctrl, box, new Vector3(0.3, 1.47, 1.07), width, height, [
        left,
        right,
        top,
        bottom,
      ])
      for (const x of [box.min.x, w])
        for (const y of [0, h])
          for (const z of [box.min.z, d]) {
            const p = new Vector3(x, y, z).project(camera)
            const u = ((1 + p.x) * width) / 2,
              v = ((1 - p.y) * height) / 2
            assert.ok(u >= left - 1e-6 && u <= width - right + 1e-6)
            assert.ok(v >= top - 1e-6 && v <= height - bottom + 1e-6)
            assert.ok(Math.abs(p.z) < 1)
          }
    }
  })
}

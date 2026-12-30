import { test } from 'node:test'
import assert from 'node:assert/strict'
import { measurement } from '../ruler.js'
import { placementWarning } from '../space.js'

test('量距使用世界坐标，保留轴差方向', () => {
  assert.deepEqual(measurement([8, 0], [5, 4]), { distance: 5, delta: [-3, 4] })
  assert.deepEqual(measurement([0, 4, 10], [3, 0, 22]), {
    distance: 13,
    delta: [3, -4, 12],
  })
})
const wall = { cx: 0, cz: 0, c: 1, s: 0, w: 4000, d: 160, low: 0, high: 2800 }
const warn = (z, angle = 0, piece = wall, y = 0) =>
  placementWarning([0, y, z], angle, [1200, 800, 400], 2800, [piece])
test('家具贴墙允许，旋转后按实际方向提示', () => {
  assert.equal(warn(280), '')
  assert.equal(warn(279), '可能碰墙')
  assert.equal(warn(300, Math.PI / 2), '可能碰墙')
  assert.equal(warn(300, Math.PI / 2, { ...wall, c: 0, s: 1, cx: 300 }), '')
})
test('门洞、窗台及层高按实际净空判定', () => {
  assert.equal(warn(0, 0, { ...wall, low: 2100 }), '')
  assert.equal(warn(0, 0, { ...wall, high: 850 }, 850), '')
  assert.equal(warn(0, 0, { ...wall, high: 850 }, 849), '可能碰墙')
  assert.equal(warn(300, 0, wall, 2001), '超出层高')
  assert.equal(warn(0, 0, wall, 2001), '可能碰墙 · 超出层高')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera } from 'three'
import { eraseUnits, indexErase, contained } from '../studio/erase.js'
const cam = new PerspectiveCamera(90, 1, 1, 100)
const index = (m) => indexErase({ edges: [], faces: [], ...m }, cam, 200, 200)
const box = { left: 50, right: 150, top: 50, bottom: 150 }
test('共边闭环受保护，共点环与开放分支分离', () => {
  const edges = [
    [0, 1],
    [1, 2],
    [2, 0],
    [1, 3],
    [3, 2],
    [3, 4],
    [4, 5],
    [5, 3],
    [5, 6],
  ]
  const m = {
    points: Array.from({ length: 8 }, () => [0, 0, -10]),
    edges,
    faces: [{ ids: [0, 1, 2] }, { ids: [1, 3, 2] }],
  }
  const units = eraseUnits(m)
  assert.deepEqual(units.map((u) => u.edges.length).sort(), [0, 1, 3, 5])
  assert.equal(units.find((u) => u.edges.length === 5).faces.length, 2)
})
test('严格包含，排除近裁剪与相机后方，保留遮挡和远处投影', () => {
  const units = index({
    points: [
      [0, 0, -2],
      [0, 0, -1],
      [0, 0, 10],
      [5, 0, -10],
      [0, 0, -500],
    ],
  })
  assert.equal(contained(units, box).length, 2)
})
test('曲线极值检查实际形状，非采样位置相切也排除', () => {
  const curve = {
    type: 'quadraticBezier',
    start: 0,
    end: 1,
    control: [0, 9, -10],
  }
  const m = {
    points: [
      [-2, 0, -10],
      [2, 0, -10],
    ],
    curves: [curve],
  }
  assert.equal(contained(index(m), box).length, 1)
  curve.control[1] = 11
  m.points[1][1] = -2.2
  assert.equal(contained(index(m), box).length, 0)
  curve.type = 'arc'
  curve.control = [0, 5, -10]
  m.points[1][1] = 0
  assert.equal(contained(index(m), box).length, 0)
})
test('长链不递归溢出', () => {
  const n = 20000
  assert.equal(
    eraseUnits({
      points: Array(n).fill([]),
      edges: Array.from({ length: n - 1 }, (_, i) => [i, i + 1]),
      faces: [],
    }).length,
    n - 1,
  )
})

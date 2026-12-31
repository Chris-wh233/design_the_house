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

import { eraseDraft } from '../studio/erase.js'
import { triangles, primitive } from '../model.js'
import { validCurves } from '../studio/curves.js'
test('删分支后共享顶点、独立点与非共面原始面片保持不变', () => {
  const m = {
    points: [
      [-9, 0, 0],
      [0, 0, 0],
      [5, 0, 0],
      [10, 0, 0],
      [10, 0, 10],
      [0, 4, 10],
      [8, 8, 8],
    ],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
      [5, 1],
    ],
    faces: [
      {
        ids: [1, 2, 3, 4, 5],
        corners: [1, 3, 4, 5],
        color: '#ffab33',
        method: 2,
      },
    ],
  }
  const before = structuredClone(m)
  const units = eraseUnits(m)
  const next = eraseDraft(
    m,
    units.filter((u) => u.edges.includes(0)),
  )
  assert.deepEqual(m, before)
  assert.deepEqual(next.points, m.points.slice(1))
  assert.deepEqual(next.faces[0].corners, [0, 2, 3, 4])
  assert.deepEqual(triangles(next, next.faces[0]), triangles(m, m.faces[0]))
  const branch = eraseDraft(
    m,
    units.filter((u) => u.faces.length),
  )
  assert.deepEqual(branch.edges, [[0, 1]])
  assert.deepEqual(branch.points, [m.points[0], m.points[1], m.points[6]])
  assert.equal(branch.curves, undefined)
})
test('圆面边界、控制参数与曲线 ID 经重排仍有效，球体作为整体', () => {
  const m = { points: [[-10, -10, -10]], edges: [], faces: [] }
  primitive(m, 'circle', [0, 0, 0], [40], '#3377aa')
  primitive(m, 'sphere', [500, 0, 0], [40], '#44cc11')
  const units = eraseUnits(m)
  assert.equal(units.length, 3)
  const circle = eraseDraft(
    m,
    units.filter((u) => !u.curves.length),
  )
  assert.ok(validCurves(circle))
  assert.deepEqual(circle.faces[0].sides, m.faces[0].sides)
  assert.deepEqual(
    circle.curves.map((c) => c.control),
    m.curves.map((c) => c.control),
  )
  assert.deepEqual(triangles(circle, circle.faces[0]), triangles(m, m.faces[0]))
})
test('闭合自由曲线与单边面整体删除，未关联点保留', () => {
  const m = {
    version: 2,
    points: [
      [0, 0, -10],
      [2, 0, -10],
    ],
    edges: [],
    curves: [
      {
        type: 'freehand',
        id: 'a',
        start: 0,
        end: 0,
        samples: [
          [0, 0, -10],
          [0, 1, -10],
          [1, 1, -10],
          [0, 0, -10],
        ],
        pixelLengths: [1, 1, 1, 1],
        pinned: [],
        smoothing: 0,
      },
    ],
    faces: [{ ids: [0], sides: ['a'], color: '#123456' }],
  }
  const next = eraseDraft(
    m,
    eraseUnits(m).filter((u) => u.curves.length),
  )
  assert.deepEqual(next.points, [[2, 0, -10]])
  assert.deepEqual(next.faces, [])
  assert.ok(validCurves(next))
})

import { sweep } from '../studio/sweep.js'
import { Vector3 } from 'three'
test('扫掠面按整张网格投影，前后遮挡不影响判断', () => {
  const mesh = sweep(
    [new Vector3(0, 0, -10), new Vector3(0, 0, -20)],
    [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ],
  )
  const m = {
    points: [[0, 0, -30]],
    edges: [],
    faces: [{ ids: [], color: '#ff9922', sweep: mesh }],
  }
  const units = index(m)
  assert.equal(contained(units, box).length, 2)
  const partial = contained(units, { ...box, right: 105 })
  assert.equal(partial.length, 1)
  assert.deepEqual(eraseDraft(m, partial).faces, m.faces)
})

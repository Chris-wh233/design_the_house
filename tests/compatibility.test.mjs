import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, PerspectiveCamera } from 'three'
import { sample, blank } from '../geometry.js'
import {
  key,
  read,
  loadProject,
  fitsBackup,
  projectLimit,
  recoveryLimit,
} from '../project.js'
import { triangles, modelGroup, contours, table } from '../model.js'
import { curveIndex, candidatesAt } from '../studio/snap.js'
import { Stroke } from '../studio/brushes/freehand.js'
import { addCurve } from '../studio/curves.js'
const v = (...p) => new Vector3(...p)
function legacy() {
  const d = sample()
  d.assets = [{ ...table(), id: 'old' }]
  d.items = [{ asset: 'old', id: 'first', angle: 45, pos: [120, 0, 400] }]
  d.draft = {
    ...blank(),
    points: Array.from({ length: 13 }, (_, i) => [
      10 * i,
      i * (12 - i),
      0 - 2 * i,
    ]),
    edges: Array.from({ length: 12 }, (_, i) => [i, i + 1]),
  }
  return d
}
test('旧版离散曲线和无面草稿不转换，仓库及摆放原样保留', () => {
  const d = legacy(),
    raw = JSON.stringify(d, null, 2)
  assert.deepEqual(read(JSON.parse(raw)), d)
  const state = loadProject({
    getItem: () => raw,
    setItem: () => assert.fail('unexpected write'),
  })
  assert.deepEqual(state.data.assets, d.assets)
  assert.deepEqual(state.data.items, d.items)
  assert.deepEqual(state.data.draft, d.draft)
  assert.equal(state.locked, undefined)
})
test('失败恢复保留原始字节，成功备份也不覆盖旧记录', () => {
  for (const fail of [false, true]) {
    const raw = '\n{ malformed  ',
      map = new Map([[key, raw]])
    const state = loadProject({
      getItem: (k) => map.get(k) ?? null,
      setItem(k, x) {
        if (fail) throw Error('quota')
        map.set(k, x)
      },
    })
    assert.equal(state.locked, true)
    assert.equal(state.backedUp, !fail)
    assert.equal(map.get(key), raw)
    assert.equal(map.size, fail ? 1 : 2)
    for (const value of map.values()) assert.equal(value, raw)
  }
})
test('读取被拒绝时不写示例，未知模型版本和悬空引用不导入', () => {
  let writes = 0
  assert.ok(
    loadProject({
      getItem() {
        throw Error('denied')
      },
      setItem() {
        writes++
      },
    }).locked,
  )
  assert.equal(writes, 0)
  for (const mutate of [
    (d) => (d.draft.version = 3),
    (d) => (d.items[0].asset = 'missing'),
    (d) => (d.assets[0].faces[0].ids[0] = -1),
  ]) {
    const d = legacy()
    mutate(d)
    assert.throws(() => read(d))
  }
})
test('曲线源数据和旧式四边形共存，序列化及渲染不改变定义', () => {
  const d = legacy(),
    m = d.assets[0]
  m.faces[0].method = 2
  m.points[1][1] += 18
  const before = triangles(m, m.faces[0])
  addCurve(m, 'arc', 0, 1, v(0, 630, 120))
  const original = structuredClone(d)
  const loaded = read(JSON.parse(JSON.stringify(d)))
  modelGroup(loaded.assets[0], true)
  assert.deepEqual(loaded, original)
  assert.deepEqual(triangles(loaded.assets[0], m.faces[0]), before)
  assert.equal(before.length, 384)
})
test('浮点精度下退化的面不会输出坏网格，正常面保持有效', () => {
  const m = blank()
  m.points = [
    [999999, 0, 0],
    [999999.001, 0, 0],
    [999999, 10, 0],
    [999990, 10, 0],
  ]
  assert.equal(triangles(m, { ids: [0, 1, 2] }).length, 0)
  assert.equal(triangles(m, { ids: [0, 2, 3] }).length, 3)
})
test('曲线分块索引与全量吸附在移动、缩放、旋转、改变视口后等价', () => {
  const m = blank(),
    s = new Stroke()
  for (let i = 0; i <= 500; i++)
    s.append(v(i - 250, Math.sin(i * 0.1) * 70, i * 0.1), 1)
  m.points = [s.samples[0], s.samples.at(-1), [-180, -50, 0], [180, 50, 0]]
  m.curves = [s.definition(0, 1)]
  addCurve(m, 'arc', 2, 3, v(100, 180, -50))
  addCurve(m, 'quadraticBezier', 2, 3, v(0, -260, 70))
  const index = curveIndex(m)
  const camera = new PerspectiveCamera(50, 1, 1, 5000)
  let hits = 0
  for (const [x, z, size] of [
    [0, 600, 640],
    [110, 500, 640],
    [-95, 380, 820],
    [0, 600, 480],
  ]) {
    camera.position.set(x, 90, z)
    camera.lookAt(0, 0, 0)
    for (let i = 0; i < 32; i++) {
      const p = v(...s.samples[i * 15]).project(camera)
      const args = [
        m,
        camera,
        size,
        size,
        ((1 + p.x) * size) / 2,
        ((1 - p.y) * size) / 2,
      ]
      const ref = candidatesAt(...args)
      hits += ref.length
      assert.deepEqual(candidatesAt(...args, index), ref)
    }
  }
  assert.ok(hits > 100)
})
test('圆弧和弦闭合填面后候选消失，读回时边界和材质保留', () => {
  const d = legacy(),
    m = (d.draft = blank())
  m.points = [
    [-100, 0, 0],
    [100, 0, 0],
  ]
  m.edges = [[0, 1]]
  addCurve(m, 'arc', 0, 1, v(0, 100, 0))
  const [f] = contours(m)
  m.faces.push({ ...f, color: '#bb8844' })
  const copy = read(JSON.parse(JSON.stringify(d))).draft
  assert.deepEqual(copy, m)
  assert.equal(contours(copy).length, 0)
  assert.equal(
    modelGroup(copy).children[0].material.color.getHexString(),
    'bb8844',
  )
})

test('摆放比例随副本保存，兼容旧副本并拒绝无效比例', () => {
  const d = legacy()
  d.items.push({ ...d.items[0], id: 'second', scale: 1.5 })
  const loaded = read(JSON.parse(JSON.stringify(d)))
  assert.deepEqual(loaded.items, d.items)
  assert.deepEqual(loaded.assets, d.assets)
  for (const scale of [0, -1, null, '2', Infinity, 11]) {
    d.items[1].scale = scale
    assert.throws(() => read(d))
  }
})

test('备份上限按 UTF-8 字节计算，兼容旧版 12 MB 以上项目', () => {
  assert.ok(fitsBackup('x'.repeat(12_500_000)))
  assert.ok(fitsBackup('家'.repeat(Math.floor(projectLimit / 3))))
  assert.equal(fitsBackup('家'.repeat(Math.ceil(projectLimit / 3))), false)
  assert.equal(fitsBackup('x'.repeat(projectLimit + 1)), false)
})

test('允许打开超出绘制上限的旧户型，拒绝超过恢复上限的文件', () => {
  const d = legacy()
  while (d.walls.length < recoveryLimit) {
    const i = d.walls.length
    d.walls.push({ id: 'w' + i, a: [i, 0], b: [i, 500], holes: [] })
  }
  assert.equal(read(d).walls.length, recoveryLimit)
  d.walls.push({ id: 'extra', a: [1, 0], b: [2, 0], holes: [] })
  assert.throws(() => read(d))
})

test('首次进入空白工坊，无户型的草稿和作品可独立重载', () => {
  const state = loadProject({ getItem: () => null })
  assert.ok(state.fresh)
  assert.deepEqual(state.rooms, [])
  const d = state.data
  assert.deepEqual(d.walls, [])
  assert.equal(d.confirmed, false)
  assert.deepEqual(d.draft, blank())
  d.draft.points.push([100, 200, 300])
  d.assets.push({ ...table(), id: 'desk' })
  const loaded = loadProject({ getItem: () => JSON.stringify(d) })
  assert.deepEqual(loaded.data, d)
  assert.deepEqual(loaded.rooms, [])
  assert.ok(!loaded.fresh && !loaded.locked)
})

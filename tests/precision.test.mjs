import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Vector3 } from 'three'
import { base, blank } from '../geometry.js'
import { primitive } from '../model.js'
import { read } from '../project.js'
import { group, expand, validParts } from '../studio/parts.js'
import {
  applyMatrix,
  arrange,
  bounds,
  pivot,
  subset,
} from '../studio/precision.js'
import { generator } from '../studio/form.js'
import { copyAsset } from '../versions.js'

function fleet() {
  const m = blank()
  const ids = [0, -400, 400].map((x) =>
    primitive(m, 'box', [x, 0, 0], [100, 50, 200], '#ffffff'),
  )
  return { m, ids }
}
test('中心、底部、锚点与单翼缩放不牵连其他零件', () => {
  const { m, ids } = fleet(),
    one = new Set([ids[1]]),
    before = structuredClone(m)
  const b = bounds(m, one)
  assert.deepEqual(pivot(b, 'bottom').toArray(), [-400, 0, 0])
  assert.deepEqual(pivot(b, 'center').toArray(), [-400, 25, 0])
  assert.deepEqual(
    pivot(b, 'anchor', new Vector3(1, 2, 3)).toArray(),
    [1, 2, 3],
  )
  applyMatrix(m, one, new Matrix4().makeScale(1, 2, 1))
  assert.deepEqual(m.parts[1].recipe.sizes, [100, 100, 200])
  assert.deepEqual(m.points.slice(16), before.points.slice(16))
  assert.equal(subset(m, one).points.length, 8)
  assert.ok(validParts(m))
})
test('以先选中的组为参考，贴合、间距、居中保持组内偏移', () => {
  const {
    m,
    ids: [a, b, c],
  } = fleet()
  group(m, new Set([a, b]), true)
  const ids = expand(m, new Set([c, a]))
  arrange(m, ids, 'x', 'gap', 12)
  assert.equal(bounds(m, new Set([b])).min.x, 462)
  arrange(m, ids, 'x', 'gap', 0)
  assert.equal(bounds(m, new Set([b])).min.x, 450)
  arrange(m, ids, 'x', 'center')
  assert.equal(bounds(m, new Set([a, b])).getCenter(new Vector3()).x, 400)
  assert.equal(m.points[0][0] - m.points[8][0], 400)
})
test('保留圆弧定义，拒绝单轴变形、零和负比例', () => {
  const m = blank(),
    id = primitive(m, 'circle', [0, 0, 0], [100], '#ffffff')
  const before = structuredClone(m)
  for (const x of [0, -1, 2])
    assert.throws(() =>
      applyMatrix(m, new Set([id]), new Matrix4().makeScale(x, 1, 1)),
    )
  assert.deepEqual(m, before)
  applyMatrix(m, new Set([id]), new Matrix4().makeRotationX(Math.PI / 2))
  assert.ok(Math.abs(m.curves[0].control[1]) > 49)
  assert.equal(m.parts[0].recipe, undefined)
})
test('管状线随整体缩放保留可编辑直径与路径', () => {
  const { m, ids } = fleet(),
    path = [
      [0, 0, 0],
      [10, 0, 0],
    ]
  m.faces.push({
    ids: [],
    color: '#ffffff',
    owner: ids[0],
    sweep: generator('tube', path)(4),
    form: { kind: 'tube', path, value: 4 },
  })
  applyMatrix(m, new Set([ids[0]]), new Matrix4().makeScale(2, 2, 2))
  const { form, sweep } = m.faces.at(-1)
  assert.equal(form.value, 8)
  assert.deepEqual(generator('tube', form.path)(8), sweep)
})
test('跨项目复用不改源文件、已有摆放或回收站，旧线稿可回读', () => {
  const { m } = fleet(),
    d = base()
  const a = { ...m, id: 'ship', category: '航天', trashed: true }
  d.assets.push(a)
  d.items.push({ asset: a.id, pos: [0, 0, 0], angle: 0, id: 'one' })
  const saved = JSON.stringify(d),
    next = base()
  const copy = copyAsset(next, a)
  copy.points[0][0] += 55
  assert.notEqual(a.id, copy.id)
  assert.equal(copy.trashed, undefined)
  assert.equal(JSON.stringify(d), saved)
  next.assets.push({ ...blank(), id: 'point', points: [[0, 0, 0]] })
  assert.deepEqual(read(JSON.parse(JSON.stringify(next))), next)
})

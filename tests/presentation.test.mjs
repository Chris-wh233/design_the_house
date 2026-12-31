import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { base, wall } from '../geometry.js'
import { table, centred } from '../model.js'
import { read, loadProject } from '../project.js'
import {
  wallFit,
  swap,
  decorate,
  clearance,
  finishes,
} from '../presentation.js'

const chair = { id: 'placed', asset: 'a', pos: [800, 0, 900], angle: 0 }
const size = new T.Vector3(500, 600, 400)
test('贴墙按背面深度和墙厚定位，越过端头或占用门窗时拒绝', () => {
  const d = { ...base(), walls: [wall([0, 0], [4000, 0])] }
  assert.deepEqual(wallFit(d, chair, size).pos, [800, 0, 280])
  assert.equal(wallFit(d, { pos: [10, 0, 50] }, size), undefined)
  d.walls[0].holes = [{ x: 800, w: 900, type: 'door' }]
  assert.equal(wallFit(d, chair, size), undefined)
  d.walls[0].holes[0].type = 'window'
  assert.ok(wallFit(d, chair, size))
  assert.equal(wallFit(d, chair, new T.Vector3(500, 1200, 400)), undefined)
})
test('斜墙两侧分别贴合，摆放朝向与墙平行', () => {
  const d = { ...base(), walls: [wall([0, 0], [4000, 4000])] }
  for (const pos of [
    [1000, 0, 1500],
    [1500, 0, 1000],
  ]) {
    const fit = wallFit(d, { pos }, size)
    assert.ok(
      Math.abs(Math.abs(fit.pos[0] - fit.pos[2]) / Math.SQRT2 - 280) < 1e-6,
    )
    assert.equal(fit.angle, pos[0] < pos[2] ? -45 : 135)
  }
})
test('三轴包围盒最短距离排除自身和高度错开的邻居', () => {
  const b = new T.Box3(new T.Vector3(), size)
  assert.equal(
    clearance(b, [b, b.clone().translate(new T.Vector3(503, 604, 0))], b),
    5,
  )
  assert.equal(clearance(b, [b], b), Infinity)
})
test('独立布局切换不共享位置、颜色、视角或资产引用', () => {
  const d = base()
  d.assets = [{ ...table(), id: 'a' }]
  d.freeScene = { items: [structuredClone(chair)], style: { preset: 'warm' } }
  swap(d.freeScene)
  d.freeScene.items[0].pos[0] = 300
  d.freeScene.style.preset = 'night'
  swap(d.freeScene)
  assert.equal(d.freeScene.items[0].pos[0], 800)
  assert.equal(d.freeScene.style.preset, 'warm')
  assert.equal(d.freeScene.compare.style.preset, 'night')
  assert.deepEqual(d.items, [])
  assert.deepEqual(read(JSON.parse(JSON.stringify(d))), d)
})
test('无效材质、视角和对照引用不能覆盖原项目', () => {
  for (const invalid of [
    { items: [], views: [{}] },
    { items: [], style: { background: 'bad' } },
    { items: [{ ...chair, finish: 'constructor' }] },
    { items: [], compare: { items: [{ ...chair, asset: 'x' }] } },
  ]) {
    const d = {
      ...base(),
      assets: [{ ...table(), id: 'a' }],
      freeScene: invalid,
    }
    const raw = JSON.stringify(d)
    let bytes = raw
    const result = loadProject({
      getItem: () => bytes,
      setItem: () => {
        throw Error('quota')
      },
    })
    assert.ok(result.locked)
    assert.equal(bytes, raw)
  }
})
test('各类材质仅改变场景副本，玻璃透明，灯罩发光', () => {
  const asset = table(),
    original = structuredClone(asset)
  for (const finish of Object.keys(finishes)) {
    const obj = centred(asset)
    obj.userData.size = size
    decorate(obj, { finish })
    const mat = obj.children[0].children[0].material
    assert.equal(mat.transparent, finish === 'glass')
    assert.equal(!!obj.children.find((o) => o.isLight), finish === 'lamp')
  }
  assert.deepEqual(asset, original)
})

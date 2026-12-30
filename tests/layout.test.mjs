import test from 'node:test'
import assert from 'node:assert/strict'
import {
  wall,
  rectangle,
  regions,
  roomsFor,
  sample,
  fits,
  base,
  inRoom,
  blank,
} from '../geometry.js'
import { table, candidates, primitive, triangles } from '../model.js'
const box = () => rectangle(0, 0, 7000, 4800)
test('7000 × 4800 毫米', () => assert.equal(regions(box())[0].area, 33.6))
test('示例户型与空间名称', () => {
  let r = roomsFor(sample())
  assert.equal(r.length, 6)
  assert.equal(r.reduce((s, f) => s + f.area, 0).toFixed(2), '95.20')
  assert.equal(r[0].meta.name, '客餐厅')
  for (let f of r) assert.ok(inRoom(f, f.center))
})
test('未闭合线框不生成房间', () =>
  assert.equal(regions(box().slice(0, 3)).length, 0))
test('悬空隔墙不生成额外地板', () =>
  assert.equal(regions([...box(), wall([2000, 0], [2000, 2500])]).length, 1))
test('隔墙与贯通十字交点', () => {
  let r = regions([
    ...box(),
    wall([2500, 0], [2500, 4800]),
    wall([0, 2400], [7000, 2400]),
  ])
  assert.deepEqual(
    r.map((f) => f.area),
    [6, 6, 10.8, 10.8],
  )
})
test('斜墙与 T 字交点', () =>
  assert.equal(
    regions([
      ...box(),
      wall([0, 0], [2400, 4800]),
      wall([0, 2400], [1200, 2400]),
    ]).length,
    3,
  ))
test('共边矩形无重复面积', () =>
  assert.equal(
    regions([...box(), ...rectangle(7000, 0, 2000, 4800)]).length,
    2,
  ))
test('嵌套区域的地板不重叠', () => {
  let rs = regions([...box(), ...rectangle(2000, 500, 1300, 2000)])
  assert.equal(rs.length, 2)
  assert.equal(rs[1].area, 31)
  assert.equal(inRoom(rs[1], [2500, 1200]), false)
})
test('洞口越界和重叠检查', () => {
  let w = wall([0, 0], [3200, 0], [['door', 1000, 900]])
  assert.equal(fits(w, { x: 1250, w: 600 }), false)
  assert.equal(fits(w, { x: 2400, w: 1000 }), true)
  assert.equal(fits(w, { x: 3100, w: 500 }), false)
})
test('隔墙保留原有房间属性', () => {
  let d = sample()
  roomsFor(d)
  d.walls.push(wall([1800, 3600], [1800, 7300]))
  let rs = roomsFor(d)
  assert.equal(rs.length, 7)
  assert.equal(rs[0].meta.name, '客餐厅')
})
test('三维不共面四边形可生成两种三角网和曲面', () => {
  let m = blank()
  m.points = [
    [0, 0, 0],
    [500, 0, 0],
    [500, 100, 400],
    [0, 0, 400],
  ]
  m.edges = [
    [0, 1],
    [1, 2],
    [2, 3],
  ]
  assert.equal(candidates(m).length, 0)
  m.edges.push([3, 0])
  let ids = candidates(m)[0]
  assert.equal(ids.length, 4)
  assert.deepEqual(
    [0, 1, 2].map((method) => triangles(m, { ids, method }).length),
    [6, 6, 384],
  )
  m.faces.push({ ids })
  assert.equal(candidates(m).length, 0)
})
test('边桌五个部件均有完整表面', () => {
  let m = table()
  assert.equal(m.faces.length, 30)
  assert.ok(m.faces.every((f) => triangles(m, f).length === 6))
  assert.equal(candidates(m).length, 0)
})
test('方体六个面的候选恢复', () => {
  let m = blank()
  primitive(m, 'box', [0, 0, 0], [300, 200, 500], '#ffffff')
  m.faces = []
  assert.equal(candidates(m).length, 6)
})
test('圆柱端面和侧面全部可三角化', () => {
  let m = blank()
  primitive(m, 'cyl', [0, 0, 0], [300, 200, 300], '#ffffff')
  assert.equal(m.faces.length, 26)
  assert.ok(m.faces.every((f) => triangles(m, f).length > 0))
})

import { canWalk } from '../space.js'
import { fitDraft } from '../model.js'
test('示例中的所有门窗都在对应墙段内', () => {
  for (let w of sample().walls) for (let h of w.holes) assert.ok(fits(w, h))
})
test('厨房门可穿行，厨房实墙不可穿行', () => {
  let d = sample(),
    rs = roomsFor(d)
  assert.ok(canWalk(d, rs, 9150, 6440, []))
  assert.ok(!canWalk(d, rs, 10600, 6440, []))
})
test('空白工坊与边桌的相机距离均为有效正数', () => {
  for (let draft of [blank(), table()]) {
    let { span, v } = fitDraft(draft)
    assert.ok(Number.isFinite(span) && span > 0)
    assert.ok(v.toArray().every(Number.isFinite))
  }
})
import { entryYaw } from '../space.js'
test('漫游初始朝向能看见客餐厅远端', () => {
  const room = roomsFor(sample())[0],
    [x, z] = room.center,
    yaw = entryYaw(room, x, z)
  assert.ok(inRoom(room, [x - 4800 * Math.sin(yaw), z - 4800 * Math.cos(yaw)]))
})

import { walkEntry } from '../space.js'
test('拆墙再补回原边界时恢复次卧名称与颜色', () => {
  const d = sample()
  roomsFor(d)
  d.rooms[2].name = '书房'
  d.rooms[2].color = 7
  const [divider] = d.walls.splice(4, 1)
  roomsFor(d)
  d.walls.push(divider)
  const r = roomsFor(d).find((f) => inRoom(f, [6100, 1800]))
  assert.equal(r.meta.name, '书房')
  assert.equal(r.meta.color, 7)
})
test('无站位时拒绝漫游，中心被占时另找合法位置', () => {
  const d = { ...base(), walls: rectangle(0, 0, 800, 800), thick: 600 }
  const rs = roomsFor(d)
  assert.equal(walkEntry(d, rs, rs[0], []), null)
  d.walls = box()
  const rooms = roomsFor(d)
  const boxes = [
    { min: { x: 3400, y: 0, z: 2200 }, max: { x: 3600, y: 900, z: 2600 } },
  ]
  const p = walkEntry(d, rooms, rooms[0], boxes)
  assert.ok(p && canWalk(d, rooms, ...p, boxes))
})

// Legacy-shaped project, without presentation or free-scene keys.
import { base, blank, rectangle } from '../geometry.js'
import { primitive } from '../model.js'
import { generator } from '../studio/form.js'
import { read } from '../project.js'
const d = base()
d.name = '旧卧室'
d.walls = rectangle(0, 0, 5100, 4100)
d.walls[0].holes.push({ id: 'win', type: 'window', x: 2700, w: 1400 })
d.walls[2].holes.push({ id: 'door', type: 'door', x: 715, w: 850 })
d.rooms = [{ p: [2500, 2000], color: 2, name: '卧室' }]
d.confirmed = true
function asset(id, name) {
  const a = { ...blank(), id, name }
  d.assets.push(a)
  return a
}
function box(a, at, size, color) {
  primitive(a, 'box', at, size, color)
}
const bed = asset('bed', '双人床')
box(bed, [0, 0, 0], [1800, 300, 2100], '#845738')
box(bed, [0, 300, 0], [1730, 220, 2070], '#f7f2ed')
box(bed, [0, 520, 320], [1740, 80, 1400], '#779494')
for (const x of [-400, 400])
  box(bed, [x, 520, -690], [690, 110, 380], '#eadfd1')
box(asset('cabinet', '床头柜'), [0, 0, 0], [520, 560, 510], '#966946')
box(asset('closet', '衣柜'), [0, 0, 0], [640, 2150, 1750], '#cab598')
const lamp = asset('lamp', '云朵灯')
const ring = [
  [-210, 300],
  [-240, 370],
  [-180, 450],
  [-110, 435],
  [-55, 510],
  [65, 510],
  [118, 430],
  [180, 455],
  [250, 370],
  [210, 300],
].map(([x, y]) => [x, y, -30])
for (const [kind, path, value] of [
  ['extrude', ring, 60],
  [
    'tube',
    [
      [0, 0, 0],
      [-25, 130, 0],
      [0, 330, 0],
    ],
    18,
  ],
]) {
  lamp.faces.push({
    color: '#ffdda1',
    ids: [],
    form: { kind, path, value },
    sweep: generator(kind, path)(value),
  })
}
primitive(lamp, 'cyl', [0, 0, 0], [180, 25], '#777777')
const ship = asset('ship', '小飞船')
box(ship, [0, 0, 0], [210, 150, 780], '#99b9d1')
for (const x of [-270, 270]) box(ship, [x, 50, 0], [330, 40, 255], '#496682')
d.items = [
  ['bed', 1750, 1230],
  ['cabinet', 3020, 470],
  ['closet', 4590, 1430],
].map(([asset, x, z], i) => ({
  id: 'placed' + i,
  asset,
  pos: [x, 0, z],
  angle: 0,
}))
console.log(JSON.stringify(read(d)))

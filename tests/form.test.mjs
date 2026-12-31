import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, base } from '../geometry.js'
import { read } from '../project.js'
import { primitive, triangles } from '../model.js'
import { generator, resizeShape, pathFor, profileFor } from '../studio/form.js'
import { transform, validParts } from '../studio/parts.js'

const cloud = [
  [0, 0, 0],
  [30, 0, 0],
  [30, 20, 0],
  [20, 30, 0],
  [15, 20, 0],
  [10, 30, 0],
  [0, 20, 0],
]
test('凹轮廓正反向拉伸封口，每条网格边由两个三角形反向使用', () => {
  for (const value of [-50, 30]) {
    const { vertices, indices } = generator('extrude', cloud)(value)
    assert.equal(vertices.at(-1)[2], value)
    const edges = new Set()
    for (let i = 0; i < indices.length; i++) {
      const a = indices[i],
        b = indices[i % 3 === 2 ? i - 2 : i + 1]
      assert.ok(!edges.has(a + ':' + b))
      edges.add(a + ':' + b)
    }
    for (const edge of edges)
      assert.ok(edges.has(edge.split(':').reverse().join(':')))
  }
})
test('拒绝自交、重复、非平面和零厚度，源轮廓不变', () => {
  const saved = structuredClone(cloud)
  for (const p of [
    [cloud[0], cloud[2], cloud[1], cloud[5]],
    [...cloud, cloud[0]],
    [...cloud, [1, 2, 3]],
  ])
    assert.throws(() => generator('extrude', p))
  assert.throws(() => generator('extrude', cloud)(0))
  assert.deepEqual(cloud, saved)
})
for (const [shape, sizes] of Object.entries({
  circle: [100],
  box: [100, 120, 100],
  triangle: [80, 80, 80],
  quad: [80, 80, 80, 80],
  sphere: [100],
  cyl: [100, 150],
})) {
  test(shape + ' 移动复制后改尺寸保留颜色与引用，阻止覆盖自由编辑', () => {
    const m = blank(),
      id = primitive(m, shape, [0, 0, 0], sizes, '#abcdef', 'YZ')
    transform(m, new Set([id]), [10, 0, 0], true)
    const part = m.parts.at(-1)
    resizeShape(m, part, { ...part.recipe, sizes: sizes.map((x) => x * 2) })
    assert.equal(part.recipe.center[0], 10)
    assert.deepEqual(m.parts[0].recipe.sizes, sizes)
    assert.ok(
      m.faces.every((f) => f.color === '#abcdef' && triangles(m, f).length),
    )
    if (shape === 'circle')
      assert.ok(
        generator('extrude', profileFor(m, m.faces.at(-1)))(10).vertices
          .length > 10,
      )
    m.points.at(-1)[0] += 2
    assert.throws(() => resizeShape(m, part, part.recipe), /结构/)
  })
}
test('管径调整、保留线段、复制平移、项目与作品库往返', () => {
  const m = blank(),
    id = primitive(m, 'box', [0, 0, 0], [100, 100, 100], '#abcdef')
  const path = pathFor(m, m.edges[0]),
    build = generator('tube', path)
  assert.throws(() => build(0))
  assert.notDeepEqual(build(12), build(30))
  m.faces.push({
    color: '#abcdef',
    ids: [],
    owner: id,
    sweep: build(12),
    form: { kind: 'tube', value: 12, path },
  })
  transform(m, new Set([id]), [50, 0, 0], true)
  const f = m.faces.at(-1)
  assert.equal(f.form.path[0][0], path[0][0] + 50)
  assert.deepEqual(generator('tube', f.form.path)(12), f.sweep)
  assert.equal(m.edges.length, 24)
  const d = { ...base(), draft: m, assets: [{ ...m, id: 'test' }] }
  assert.deepEqual(read(JSON.parse(JSON.stringify(d))), d)
  f.form.path[0] = null
  assert.equal(validParts(m), false)
})

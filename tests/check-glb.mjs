import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Box3, Vector3 } from 'three'
import { centred } from '../model.js'
// Parse the browser download independently and compare world-space bounds,
// per-face triangle counts and materials to the source design in millimetres.
const bytes = readFileSync(process.argv[2])
const { scene } = await new GLTFLoader().parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  '',
)
const draft = JSON.parse(readFileSync(0, 'utf8'))
const expected = centred(draft)
expected.scale.setScalar(0.001)
const meshes = (g) => {
  const out = []
  g.traverse((o) => {
    if (o.isMesh) out.push(o)
  })
  return out
}
const actual = meshes(scene),
  source = meshes(expected)
assert.ok(actual.length > 0)
assert.equal(actual.length, draft.faces.length)
const bounds = new Box3().setFromObject(scene),
  target = new Box3().setFromObject(expected)
for (const key of ['min', 'max'])
  assert.ok(bounds[key].distanceTo(target[key]) < 1e-5)
let total = 0
actual.forEach((o, i) => {
  const g = o.geometry
  const n = g.index?.count ?? g.attributes.position.count
  assert.equal(n, source[i].geometry.attributes.position.count)
  assert.equal(o.material.color.getHex(), source[i].material.color.getHex())
  for (const attr of [g.attributes.position, g.attributes.normal])
    assert.ok(attr.array.every(Number.isFinite))
  total += n / 3
})
console.log(
  'GLB round trip:',
  actual.length,
  'meshes,',
  total,
  'triangles, size (m)',
  bounds
    .getSize(new Vector3())
    .toArray()
    .map((n) => n.toFixed(3)),
)

import { boundary, evaluate, samples } from './studio/curves.js'
import * as T from 'three'
import { blank } from './geometry.js'
export const colors = [
  '#bc855c',
  '#824d37',
  '#edd5a7',
  '#f4f2e8',
  '#567d70',
  '#6385ab',
  '#d98466',
  '#333c46',
]
export const V = (p) => new T.Vector3(...p)
export const same = (a, b) => a.distanceToSquared(b) < 0.01
export function edge(m, a, b) {
  if (a === b || m.edges.some((e) => e.includes(a) && e.includes(b)))
    return false
  m.edges.push([a, b])
  return true
}
export function point(m, p) {
  let i = m.points.findIndex((q) => same(V(p), V(q)))
  return i < 0 ? m.points.push(p) - 1 : i
}
export const key = (ids) => [...ids].sort((a, b) => a - b).join('-')
// Enumerate local shortest cycles at either side of a new edge. Do not enumerate an exponential cycle set.
export function loops(m, from, to) {
  const adj = m.points.map(() => []),
    found = [],
    seen = new Set(m.faces.filter((f) => !f.sides).map((f) => key(f.ids)))
  for (const [a, b] of m.edges) {
    if ((a === from && b === to) || (b === from && a === to)) continue
    adj[a].push(b)
    adj[b].push(a)
  }
  for (let start of adj[from]) {
    let q = [[from, start]],
      visited = new Set([from, start])
    for (let i = 0; i < q.length && i < 3000; i++) {
      let path = q[i],
        v = path.at(-1)
      if (v === to) {
        if (!seen.has(key(path)) && triangles(m, { ids: path }).length) {
          found.push(path)
          seen.add(key(path))
        }
        break
      }
      for (let j of adj[v])
        if (!visited.has(j)) {
          visited.add(j)
          q.push([...path, j])
        }
    }
  }
  return found.sort((a, b) => a.length - b.length)
}
export function candidates(m) {
  let result = new Map()
  for (let [a, b] of m.edges.slice(-200).reverse()) {
    for (let ids of loops(m, a, b)) result.set(key(ids), ids)
    if (result.size >= 14) break
  }
  return [...result.values()].sort((a, b) => a.length - b.length)
}
// Trace alternate paths using actual edge identities. A chord and an arc
// may share both endpoints and still form a valid two-sided loop.
export function contours(m) {
  const options = candidates(m).map((ids) => ({ ids }))
  if (!m.curves?.length) return options
  const adj = m.points.map(() => [])
  function link(a, b, id) {
    adj[a].push([b, id])
    adj[b].push([a, id])
  }
  for (const [a, b] of m.edges) link(a, b, null)
  for (const c of m.curves) link(c.start, c.end, c.id)
  const signature = (f) =>
    JSON.stringify(
      f.sides
        .map((s, i) => {
          const a = f.ids[i],
            b = f.ids[(i + 1) % f.ids.length]
          return s ? 'c' + s : 'e' + Math.min(a, b) + ':' + Math.max(a, b)
        })
        .sort(),
    )
  const seen = new Set(m.faces.filter((f) => f.sides).map(signature))
  for (const c of m.curves.slice().reverse()) {
    if (c.start === c.end) {
      const f = { ids: [c.start], sides: [c.id] }
      if (!seen.has(signature(f)) && triangles(m, f).length) options.push(f)
      continue
    }
    for (const [first, side] of adj[c.start]) {
      if (first === c.start) continue
      if (side === c.id) continue
      const queue = [first],
        prev = new Map([[first, [c.start, side]]])
      for (let j = 0; j < queue.length && !prev.has(c.end); j++) {
        const a = queue[j]
        for (const [b, id] of adj[a]) {
          if (b === c.start || prev.has(b)) continue
          prev.set(b, [a, id])
          queue.push(b)
        }
      }
      if (!prev.has(c.end)) continue
      const ids = [c.end],
        sides = [c.id]
      for (let i = c.end; i !== c.start; ) {
        const [a, id] = prev.get(i)
        ids.push(a)
        sides.push(id)
        i = a
      }
      const f = { ids: ids.reverse(), sides: sides.reverse() },
        k = signature(f)
      if (!seen.has(k) && triangles(m, f).length) {
        seen.add(k)
        options.push(f)
      }
    }
  }
  return options
}
// Validate the triangles that will actually reach WebGL, including float32
// precision at large coordinates. Preserve original project arrays unchanged.
export function triangles(m, face) {
  const result = tessellate(m, face)
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3()
  const copy = (out, p) =>
    out.set(Math.fround(p.x), Math.fround(p.y), Math.fround(p.z))
  let written = 0
  for (let i = 0; i < result.length; i += 3) {
    copy(a, result[i])
    copy(b, result[i + 1])
    copy(c, result[i + 2])
    const area = b.sub(a).cross(c.sub(a)).lengthSq()
    if (!Number.isFinite(area)) return []
    // Straight runs of sampled points can generate redundant zero-area ears.
    if (area === 0) continue
    for (let j = 0; j < 3; j++) result[written++] = result[i + j]
  }
  result.length = written
  return result
}
function tessellate(m, { ids, corners, sides, method = 0 }) {
  if (sides) {
    const ps = boundary(m, { ids, sides })
    return tessellate(
      { points: ps.map((p) => p.toArray()) },
      { ids: ps.map((_, i) => i) },
    )
  }
  ids = corners ?? ids
  let ps = ids.map((i) => V(m.points[i])),
    n = new T.Vector3()
  for (let i = 0; i < ps.length; i++)
    n.add(new T.Vector3().crossVectors(ps[i], ps[(i + 1) % ps.length]))
  if (n.lengthSq() < 1e-6) return []
  n.normalize()
  let u = (
      Math.abs(n.y) > 0.9 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0)
    )
      .cross(n)
      .normalize(),
    v = new T.Vector3().crossVectors(n, u)
  const points = ps.map((p) => new T.Vector2(p.dot(u), p.dot(v)))
  if (points.length < 3) return []
  let ears = T.ShapeUtils.triangulateShape(points, [])
  if (ears.length !== ps.length - 2) return []
  if (ids.length === 4) {
    const turns = points.map((p, i) =>
      points[(i + 1) % 4]
        .clone()
        .sub(p)
        .cross(points[(i + 2) % 4].clone().sub(p)),
    )
    if (turns.every((t) => t > 0) || turns.every((t) => t < 0)) {
      if (method === 2) {
        let a = [],
          p = (x, y) =>
            ps[0].clone().lerp(ps[1], x).lerp(ps[3].clone().lerp(ps[2], x), y)
        for (let i = 0; i < 8; i++)
          for (let j = 0; j < 8; j++) {
            let x = i / 8,
              y = j / 8,
              l = 0.125
            a.push(
              p(x, y),
              p(x + l, y),
              p(x + l, y + l),
              p(x, y),
              p(x + l, y + l),
              p(x, y + l),
            )
          }
        return a
      }
      ears =
        method === 1
          ? [
              [0, 1, 3],
              [1, 2, 3],
            ]
          : [
              [0, 1, 2],
              [0, 2, 3],
            ]
    }
  }
  return ears.flat().map((i) => ps[i])
}
export function primitive(m, shape, [x, y, z], [w, h, d], color) {
  let ring =
    shape === 'box'
      ? [
          [-0.5, -0.5],
          [0.5, -0.5],
          [0.5, 0.5],
          [-0.5, 0.5],
        ]
      : Array.from({ length: 24 }, (_, i) => [
          Math.cos((i * Math.PI) / 12) / 2,
          Math.sin((i * Math.PI) / 12) / 2,
        ])
  let layer = (Y) => ring.map(([a, b]) => point(m, [x + w * a, Y, z + d * b])),
    base = layer(y),
    top = layer(y + h)
  let add = (ids) => {
    ids.forEach((a, i) => edge(m, a, ids[(i + 1) % ids.length]))
    m.faces.push({ ids, color })
  }
  add(base)
  add([...top].reverse())
  for (let i = 0; i < base.length; i++) {
    let j = (i + 1) % base.length
    add([base[i], top[i], top[j], base[j]])
  }
}
export function table() {
  let m = blank()
  m.name = '白蜡木边桌'
  primitive(m, 'box', [0, 540, 0], [800, 55, 560], colors[0])
  for (let x of [-325, 325])
    for (let z of [-205, 205])
      primitive(m, 'box', [x, 0, z], [50, 540, 50], colors[1])
  return m
}
export function modelGroup(m, lines = false, selected = null, index) {
  let g = new T.Group()
  m.faces.forEach((f, i) => {
    let vs = triangles(m, f)
    if (!vs.length) return
    let geo = new T.BufferGeometry().setFromPoints(vs)
    geo.computeVertexNormals()
    let mesh = new T.Mesh(
      geo,
      new T.MeshStandardMaterial({
        color: f.color,
        side: T.DoubleSide,
        roughness: 0.86,
        polygonOffset: true,
        polygonOffsetUnits: 1,
        polygonOffsetFactor: 1,
        emissive: i === selected ? 0x124b42 : 0,
      }),
    )
    mesh.userData.face = i
    g.add(mesh)
  })
  if (lines) {
    const paths = (m.curves ?? []).map(
      (c) => index?.entries.get(c)?.points ?? samples(evaluate(m, c)),
    )
    const segments = paths.reduce(
      (n, path) => n + path.length - 1,
      m.edges.length,
    )
    if (segments) {
      const positions = new Float32Array(segments * 6)
      let offset = 0
      for (const edge of m.edges)
        for (const id of edge) {
          positions.set(m.points[id], offset)
          offset += 3
        }
      for (const path of paths)
        for (let i = 1; i < path.length; i++) {
          path[i - 1].toArray(positions, offset)
          path[i].toArray(positions, offset + 3)
          offset += 6
        }
      g.add(
        new T.LineSegments(
          new T.BufferGeometry().setAttribute(
            'position',
            new T.BufferAttribute(positions, 3),
          ),
          new T.LineBasicMaterial({
            color: 0x223944,
            transparent: true,
            opacity: 0.9,
            depthTest: false,
          }),
        ),
      )
    }
  }
  return g
}
export function centred(m) {
  let g = modelGroup(m),
    b = new T.Box3().setFromObject(g),
    c = b.getCenter(new T.Vector3())
  if (!b.isEmpty()) g.position.set(-c.x, -b.min.y, -c.z)
  let root = new T.Group()
  root.add(g)
  return root
}

export function fitDraft(m, index) {
  let box = new T.Box3().setFromPoints(m.points.map(V))
  for (const c of m.curves ?? [])
    for (const p of index?.entries.get(c)?.points ?? samples(evaluate(m, c)))
      box.expandByPoint(p)
  let v = box.isEmpty()
      ? new T.Vector3(0, 250, 0)
      : box.getCenter(new T.Vector3()),
    span = Math.max(1120, box.getSize(new T.Vector3()).length())
  return { v, span }
}

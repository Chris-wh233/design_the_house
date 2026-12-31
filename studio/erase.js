import { Matrix4, Vector4 } from 'three'
import { evaluate, samples } from './curves.js'
import { triangles, V } from '../model.js'

// Edge blocks, not connected components: a cut vertex may outlive either loop.
// Iterate explicitly so a long chain cannot overflow the browser call stack.
export function eraseUnits(m) {
  const adj = m.points.map(() => []),
    units = [],
    links = []
  function unit() {
    return { points: new Set(), edges: [], curves: [], faces: [] }
  }
  const link = (a, b, kind, id) => {
    const e = { a, b, kind, id }
    adj[a].push(e)
    if (a !== b) adj[b].push(e)
    return e
  }
  m.edges.forEach(([a, b], i) => link(a, b, 'edges', i))
  const loops = new Map()
  ;(m.curves ?? []).forEach((c, i) => {
    const e = link(c.start, c.end, 'curves', i)
    if (c.start === c.end) loops.set(c.id, e)
  })
  // A virtual hub joins every facet to its perimeter, including legacy faces
  // that do not have explicit edges. Mesh-only sweeps stand alone.
  m.faces.forEach((f, i) => {
    if (f.sweep) {
      const u = unit()
      u.faces.push(i)
      units.push(u)
      return
    }
    if (f.ids.length === 1) {
      ;(loops.get(f.sides[0]).linked ??= []).push(i)
      return
    }
    const hub = adj.length
    adj.push([])
    f.ids.forEach((p, j) => link(p, hub, j === 0 ? 'faces' : null, i))
  })
  const seen = new Uint32Array(adj.length),
    low = seen.slice()
  let clock = 0
  function block(last) {
    const u = unit()
    let e
    do {
      e = links.pop()
      if (e.kind) u[e.kind].push(e.id)
      if (e.linked) u.faces.push(...e.linked)
      for (const i of [e.a, e.b]) if (i < m.points.length) u.points.add(i)
    } while (e !== last)
    units.push(u)
  }
  for (let root = 0; root < adj.length; root++) {
    if (seen[root]) continue
    if (!adj[root].length) {
      const u = unit()
      u.points.add(root)
      units.push(u)
      continue
    }
    const stack = [{ v: root, j: 0 }]
    seen[root] = low[root] = ++clock
    while (stack.length) {
      const frame = stack.at(-1),
        { v, parent, via } = frame
      const e = adj[v][frame.j++]
      if (!e) {
        stack.pop()
        if (via) {
          low[parent] = Math.min(low[parent], low[v])
          if (low[v] >= seen[parent]) block(via)
        }
        continue
      }
      if (e === via) continue
      const w = e.a === v ? e.b : e.a
      if (w === v) {
        links.push(e)
        block(e)
      } else if (!seen[w]) {
        links.push(e)
        seen[w] = low[w] = ++clock
        stack.push({ v: w, parent: v, via: e, j: 0 })
      } else if (seen[w] < seen[v]) {
        links.push(e)
        low[v] = Math.min(low[v], seen[w])
      }
    }
  }
  return units
}

// Interior extrema of a rational quadratic N(t)/D(t) after projection.
function roots(a, b, c, visit) {
  if (a === 0) {
    if (b) visit(-c / b)
    return
  }
  const disc = b * b - 4 * a * c
  if (disc < 0) return
  const q = -0.5 * (b + (b < 0 ? -1 : 1) * Math.sqrt(disc))
  if (q) {
    visit(q / a)
    visit(c / q)
  }
}
export function indexErase(m, cam, width, height) {
  cam.updateMatrixWorld()
  const matrix = new Matrix4().multiplyMatrices(
    cam.projectionMatrix,
    cam.matrixWorldInverse,
  )
  const clip = (p) => new Vector4(p.x, p.y, p.z, 1).applyMatrix4(matrix)
  const clipped = (q, den = 1) =>
    cam.isOrthographicCamera
      ? q.z <= -q.w + 1e-12 || q.z >= q.w
      : q.w / den <= cam.near + 1e-8
  return eraseUnits(m).map((u) => {
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity,
      valid = true
    function add(p) {
      const q = clip(p)
      if (clipped(q)) {
        valid = false
        return
      }
      const x = ((1 + q.x / q.w) * width) / 2,
        y = ((1 - q.y / q.w) * height) / 2
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
    function quadratic(fn, lo, hi, weight) {
      // Arc pieces span at most 90 degrees. Reconstruct homogeneous Bernstein
      // controls from endpoints and midpoint. Weight 1 is an ordinary Bezier.
      const c = clip(fn(lo)),
        end = clip(fn(hi)),
        mid = clip(fn((lo + hi) / 2))
      const b = mid
        .multiplyScalar(2 * (1 + weight))
        .sub(end)
        .addScaledVector(c, -3)
      const a = end.sub(c).sub(b)
      const visit = (t) => {
        if (!(t > 0 && t < 1)) return
        const den = 1 + 2 * (weight - 1) * t * (1 - t)
        const q = c
          .clone()
          .addScaledVector(b, t)
          .addScaledVector(a, t * t)
        if (clipped(q, den)) valid = false
        const x = ((1 + q.x / q.w) * width) / 2,
          y = ((1 - q.y / q.w) * height) / 2
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
      }
      // Near clipping is checked on true depth, before perspective division.
      function extrema(A, B, C, D, E, F) {
        roots(A * E - B * D, 2 * (A * F - C * D), B * F - C * E, visit)
      }
      if (cam.isOrthographicCamera) extrema(a.z, b.z, c.z, a.w, b.w, c.w)
      else extrema(a.w, b.w, c.w, 2 * (1 - weight), 2 * (weight - 1), 1)
      for (const k of ['x', 'y']) extrema(a[k], b[k], c[k], a.w, b.w, c.w)
      add(fn(hi))
    }
    const dots = [...u.points].map((i) => V(m.points[i]))
    dots.forEach(add)
    const paths = u.edges.map((i) => m.edges[i].map((j) => V(m.points[j])))
    for (const i of u.curves) {
      const fn = evaluate(m, m.curves[i]),
        path = samples(fn)
      paths.push(path)
      path.forEach(add)
      if (fn.path) continue
      const n = fn.angle ? Math.ceil(fn.angle / (Math.PI / 2)) : 1
      for (let j = 0; j < n; j++)
        quadratic(fn, j / n, (j + 1) / n, Math.cos((fn.angle || 0) / (2 * n)))
    }
    const faces = u.faces.map((i) => triangles(m, m.faces[i]))
    for (const face of faces) {
      if (!face.length) valid = false
      face.forEach(add)
    }
    return {
      ...u,
      dots,
      paths,
      faces3d: faces,
      left,
      right,
      top,
      bottom,
      valid,
    }
  })
}
export function contained(units, { left, right, top, bottom }) {
  const eps = 1e-7
  return units.filter(
    (u) =>
      u.valid &&
      u.left > left + eps &&
      u.right < right - eps &&
      u.top > top + eps &&
      u.bottom < bottom - eps,
  )
}

// Prepare an isolated replacement. Only orphan points touched by the deletion
// are removed; unrelated standalone points and surviving junctions stay put.
export function eraseDraft(m, selected) {
  const next = structuredClone(m)
  const drop = { edges: new Set(), faces: new Set(), curves: new Set() }
  const points = new Set()
  for (const u of selected) {
    for (const i of u.points) points.add(i)
    for (const kind of Object.keys(drop))
      for (const i of u[kind]) drop[kind].add(i)
  }
  for (const kind of Object.keys(drop)) {
    if (next[kind]) next[kind] = next[kind].filter((_, i) => !drop[kind].has(i))
  }
  for (const edge of next.edges) for (const i of edge) points.delete(i)
  for (const c of next.curves ?? []) {
    points.delete(c.start)
    points.delete(c.end)
  }
  for (const face of next.faces) for (const i of face.ids) points.delete(i)
  const map = new Map()
  next.points = next.points.filter((p, i) => {
    if (points.has(i)) return false
    map.set(i, map.size)
    return true
  })
  if (next.owners) next.owners = next.owners.filter((_, i) => map.has(i))
  function remap(i) {
    if (!map.has(i)) throw Error('Missing retained vertex')
    return map.get(i)
  }
  next.edges = next.edges.map((edge) => edge.map(remap))
  for (const c of next.curves ?? []) {
    c.start = remap(c.start)
    c.end = remap(c.end)
  }
  for (const face of next.faces) {
    face.ids = face.ids.map(remap)
    if (face.corners) face.corners = face.corners.map(remap)
  }
  return next
}

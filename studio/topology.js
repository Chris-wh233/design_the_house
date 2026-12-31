import { nearestPath } from './brushes/freehand.js'
import { evaluate, closest, splitCurve } from './curves.js'
import { Vector3 } from 'three'

// Numerical tolerance in millimetres, independent of the screen snap radius.
export const EPS = 1e-6
const vec = (p) => new Vector3(...p)
export function intersection(a, b, c, d) {
  const u = b.clone().sub(a),
    v = d.clone().sub(c),
    n = u.clone().cross(v)
  const square = n.lengthSq()
  if (!square) return null
  const w = c.clone().sub(a)
  const t = w.clone().cross(v).dot(n) / square,
    s = w.cross(u).dot(n) / square
  if (t <= 0 || t >= 1 || s <= 0 || s >= 1) return null
  const p = a.clone().lerp(b, t)
  return p.distanceTo(c.clone().lerp(d, s)) <= EPS ? p : null
}
const pair = (a, b) => (a < b ? a + ':' + b : b + ':' + a)
export function confirmVertex(m, p, splitOnly = false, scope = null) {
  if (scope === null && m.parts?.length === 1) scope = m.parts[0].id
  if (m.owners && !m.parts.some((p) => p.id === scope))
    throw Error('Missing editing scope')
  const inside = (i) => !m.owners || m.owners[i] === scope
  let id = m.points.findIndex(
    (q, i) => inside(i) && p.distanceToSquared(vec(q)) <= EPS * EPS,
  )
  const position = id < 0 ? p : vec(m.points[id]),
    splits = new Set()
  for (const [a, b] of m.edges) {
    if (!inside(a) || a === id || b === id) continue
    const from = vec(m.points[a]),
      to = vec(m.points[b]),
      dir = to.clone().sub(from)
    const t = position.clone().sub(from).dot(dir) / dir.lengthSq()
    if (t > 0 && t < 1 && from.lerp(to, t).distanceTo(position) <= EPS)
      splits.add(pair(a, b))
  }
  const cuts = []
  for (const c of m.curves ?? []) {
    if (!inside(c.start) || c.start === id || c.end === id) continue
    const fn = evaluate(m, c)
    const t = fn.path
      ? nearestPath(fn.path, position)
      : closest(fn, (q) => position.distanceToSquared(q))
    if (t > 0 && t < 1 && fn(t).distanceTo(position) <= EPS) cuts.push([c, t])
  }
  if (!cuts.length && !splits.size && splitOnly) return id
  if (id < 0) {
    if (m.points.length >= 20000) throw Error('vertex limit')
    m.owners?.push(scope)
    id = m.points.push(p.toArray()) - 1
  }
  for (const [c, t] of cuts) splitCurve(m, c, id, t)
  if (!splits.size) return id
  const seen = new Set()
  m.edges = m.edges
    .flatMap(([a, b]) =>
      splits.has(pair(a, b))
        ? [
            [a, id],
            [id, b],
          ]
        : [[a, b]],
    )
    .filter(([a, b]) => {
      const k = pair(a, b)
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
  for (const f of m.faces) {
    if (f.sides) {
      for (let i = f.ids.length - 1; i >= 0; i--) {
        if (
          !f.sides[i] &&
          splits.has(pair(f.ids[i], f.ids[(i + 1) % f.ids.length]))
        ) {
          f.ids.splice(i + 1, 0, id)
          f.sides.splice(i + 1, 0, null)
        }
      }
      continue
    }
    const ids = f.ids.flatMap((a, i, ring) =>
      splits.has(pair(a, ring[(i + 1) % ring.length])) ? [a, id] : [a],
    )
    if (ids.length !== f.ids.length) {
      // Keep the surface definition separate from the subdivided boundary.
      f.corners ??= f.ids
      f.ids = ids
    }
  }
  return id
}

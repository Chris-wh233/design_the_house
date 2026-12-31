import { validMesh } from './sweep.js'
import { pathFunction, splitStroke, validStroke } from './brushes/freehand.js'
import { Vector3, QuadraticBezierCurve3 } from 'three'
import { uid } from '../geometry.js'
const vec = (p) => new Vector3(...p)
export const STEPS = 48
export function constrain(start, p, axis) {
  if (!start || !axis) return p
  const result = start.clone()
  result[axis] = p[axis]
  return result
}

// Return a normalized parameterization. The oriented normal makes the sweep
// pass through b, including when the requested arc is longer than a semicircle.
export function evaluator(type, a, b, c) {
  if (a.distanceTo(c) < 1e-7) return null
  if (type === 'quadraticBezier') {
    const curve = new QuadraticBezierCurve3(a, b, c)
    return (t) => curve.getPoint(t)
  }
  if (type !== 'arc') return null
  const u = b.clone().sub(a),
    v = c.clone().sub(a),
    n = u.clone().cross(v)
  const nn = n.lengthSq()
  if (nn <= 1e-20 * u.lengthSq() * v.lengthSq()) return null
  const center = v
    .clone()
    .cross(n)
    .multiplyScalar(u.lengthSq())
    .addScaledVector(n.clone().cross(u), v.lengthSq())
    .multiplyScalar(0.5 / nn)
    .add(a)
  const x = a.clone().sub(center),
    y = n.normalize().cross(x),
    last = c.clone().sub(center)
  let angle = Math.atan2(last.dot(y), last.dot(x))
  if (angle <= 0) angle += 2 * Math.PI
  if (!Number.isFinite(angle) || x.length() > 1e10) return null
  const arc = (t) =>
    t === 0
      ? a.clone()
      : t === 1
        ? c.clone()
        : center
            .clone()
            .addScaledVector(x, Math.cos(angle * t))
            .addScaledVector(y, Math.sin(angle * t))
  // Endpoints are also checked by the world-space point index.
  arc.center = center
  arc.angle = angle
  arc.radialParameter = (p) => {
    const v = p.clone().sub(center)
    const theta = Math.atan2(v.dot(y), v.dot(x))
    return (theta < 0 ? theta + 2 * Math.PI : theta) / angle
  }
  return arc
}
export function evaluate(m, c) {
  if (c.type === 'freehand') return pathFunction(m, c)
  return evaluator(
    c.type,
    vec(m.points[c.start]),
    vec(c.control),
    vec(m.points[c.end]),
  )
}
export function samples(fn) {
  if (fn.path) return fn.path.slice()
  return Array.from({ length: STEPS + 1 }, (_, i) => fn(i / STEPS))
}
export function addCurve(m, type, start, end, control) {
  const curve = { id: uid(), type, start, end, control: control.toArray() }
  if (!evaluate(m, curve)) throw Error('invalid curve')
  if (m.version !== 3) m.version = 2
  m.curves ??= []
  m.curves.push(curve)
  return curve
}
// Refine local minima on the actual curve, never on a tessellation chord.
export function closest(fn, cost) {
  const values = samples(fn).map((p) => cost(p))
  let t = values[0] < values[STEPS] ? 0 : 1,
    best = values[t * STEPS]
  for (let i = 0; i <= STEPS; i++) {
    if (values[i] > values[i - 1] || values[i] > values[i + 1]) continue
    let l = Math.max(0, (i - 1) / STEPS),
      r = Math.min(1, (i + 1) / STEPS)
    for (let j = 0; j < 68; j++) {
      const a = (2 * l + r) / 3,
        b = (l + 2 * r) / 3
      if (cost(fn(a)) < cost(fn(b))) r = b
      else l = a
    }
    const mid = (l + r) / 2,
      d = cost(fn(mid))
    if (d < best) {
      best = d
      t = mid
    }
  }
  return t
}
export function splitCurve(m, c, id, t) {
  const fn = evaluate(m, c)
  let next
  if (fn.path) next = splitStroke(m, c, id, t, fn)
  else {
    const b = vec(c.control)
    const left =
      c.type === 'arc' ? fn(t / 2) : vec(m.points[c.start]).lerp(b, t)
    const right =
      c.type === 'arc' ? fn((1 + t) / 2) : b.lerp(vec(m.points[c.end]), t)
    next = addCurve(m, c.type, id, c.end, right)
    c.control = left.toArray()
  }
  for (const f of m.faces) {
    const i = f.sides?.indexOf(c.id) ?? -1
    if (i < 0) continue
    const order = f.ids[i] === c.start ? [c.id, next.id] : [next.id, c.id]
    f.ids.splice(i + 1, 0, id)
    f.sides.splice(i, 1, ...order)
  }
  c.end = id
}
export function validCurves(m) {
  let budget = 80000
  for (const f of m.faces)
    if (f.sweep !== undefined) {
      if (
        f.ids.length ||
        f.sides !== undefined ||
        f.corners !== undefined ||
        !validMesh(f.sweep)
      )
        return false
      budget -= f.sweep.vertices.length
      if (budget < 0) return false
    }
  if (m.curves === undefined)
    return (
      ![2, 3].includes(m.version) && !m.faces.some((f) => f.sides !== undefined)
    )
  if (
    ![2, 3].includes(m.version) ||
    !Array.isArray(m.curves) ||
    m.curves.length > 20000
  )
    return false
  const map = new Map()
  for (const c of m.curves) {
    if (
      !c ||
      typeof c.id !== 'string' ||
      !c.id ||
      map.has(c.id) ||
      ![c.start, c.end].every((i) => Number.isInteger(i) && m.points[i]) ||
      (c.type === 'freehand'
        ? !validStroke(c)
        : !Array.isArray(c.control) ||
          c.control.length !== 3 ||
          !c.control.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6) ||
          !evaluate(m, c))
    )
      return false
    map.set(c.id, c)
  }
  return m.faces.every(
    (f) =>
      f.sides === undefined ||
      (Array.isArray(f.sides) &&
        f.sides.length === f.ids.length &&
        f.sides.some(Boolean) &&
        f.sides.every((id, i) => {
          if (id === null) return true
          const c = map.get(id),
            a = f.ids[i],
            b = f.ids[(i + 1) % f.ids.length]
          return (
            c &&
            ((c.start === a && c.end === b) || (c.start === b && c.end === a))
          )
        })),
  )
}
export function boundary(m, f) {
  const byId = new Map(m.curves.map((c) => [c.id, c]))
  return f.ids.flatMap((id, i) => {
    const c = byId.get(f.sides[i])
    if (!c) return [vec(m.points[id])]
    const pts = samples(evaluate(m, c))
    if (c.start !== id) pts.reverse()
    return pts.slice(0, -1)
  })
}

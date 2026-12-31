import { Raycaster, Vector3 } from 'three'
import { candidatesAt } from './snap.js'

export const vector = (p) => new Vector3(...p)
// Deliberately small grammar: decimal millimetres, parentheses, + - * /.
export function distanceValue(source) {
  if (source.length > 100) return NaN
  let i = 0
  function peek() {
    while (/\s/.test(source[i] ?? '')) i++
    return source[i]
  }
  function atom() {
    const c = peek()
    if (c === '-' || c === '+') {
      i++
      return (c === '-' ? -1 : 1) * atom()
    }
    if (c === '(') {
      i++
      const n = sum()
      if (peek() !== ')') return NaN
      i++
      return n
    }
    const m = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(source.slice(i))
    if (!m) return NaN
    i += m[0].length
    return Number(m[0])
  }
  function product() {
    let n = atom()
    while (peek() === '*' || peek() === '/') {
      const op = source[i++],
        v = atom()
      if (op === '/' && v === 0) return NaN
      n = op === '*' ? n * v : n / v
    }
    return n
  }
  function sum() {
    let n = product()
    while (peek() === '+' || peek() === '-') {
      const op = source[i++],
        v = product()
      n = op === '+' ? n + v : n - v
    }
    return n
  }
  const result = sum()
  return !peek() && Number.isFinite(result) && result > 1e-6 ? result : NaN
}

// Integrate the distance budget across braking zones so slow frames cannot
// overshoot a selected point or skip the last few millimetres.
export function advance(budget, remaining, mode) {
  if (mode === 'free') return budget
  if (mode !== 'slow') return Math.min(budget, remaining)
  let left = remaining
  for (const [floor, factor] of [
    [200, 1],
    [50, 0.5],
    [10, 0.2],
    [0, 0.05],
  ]) {
    if (left <= floor) continue
    const d = Math.min(left - floor, budget * factor)
    budget -= d / factor
    left -= d
    if (budget <= 0) break
  }
  return remaining - left
}

// A ray may encounter two points on the same curve, including a point
// coincident with the eye. Offer both roots for forward-distance filtering.
export function predictCurve(ray, fn, offer) {
  const { origin, direction } = ray
  if (fn.radialParameter) {
    const delta = fn.center.clone().sub(origin)
    const along = delta.dot(direction)
    const radiusSq = fn.center.distanceToSquared(fn(0))
    const half = Math.sqrt(
      Math.max(
        0,
        radiusSq - delta.addScaledVector(direction, -along).lengthSq(),
      ),
    )
    for (const d of [along - half, along + half]) {
      if (d <= 0) continue
      const t = fn.radialParameter(ray.at(d, new Vector3()))
      if (t <= 1) offer(fn(t), '圆弧')
    }
    return
  }
  // Intersect the quadratic with a plane containing the ray. The full
  // 3D distance test rejects roots that only coincide in projection.
  const p = fn(0),
    q = fn(0.5),
    end = fn(1)
  const a = end.clone().add(p).addScaledVector(q, -2).multiplyScalar(2)
  const b = end.sub(p).sub(a)
  const u = a.clone().projectOnPlane(direction),
    v = b.clone().projectOnPlane(direction)
  const normal = (u.lengthSq() > v.lengthSq() ? u : v).normalize()
  const A = a.dot(normal),
    B = b.dot(normal),
    C = p.sub(origin).dot(normal)
  const test = (t) => {
    if (t > 0 && t < 1) offer(fn(t), '贝塞尔')
  }
  if (Math.abs(A) < 1e-12) {
    if (B) test(-C / B)
    return
  }
  const disc = Math.sqrt(Math.max(0, B * B - 4 * A * C))
  const k = -0.5 * (B + (B >= 0 ? disc : -disc))
  test(k / A)
  if (k) test(C / k)
}

export function navigation(m, index, meshes) {
  const points = m.points.map(vector)
  const caster = new Raycaster(),
    ray = caster.ray
  const hitPoint = new Vector3(),
    foot = new Vector3()
  // Prediction uses a world ray. Only the explicit F action uses screen
  // tolerances, which must not turn a projected crossing into a real one.
  function predict(origin, dir) {
    caster.set(origin, dir)
    caster.near = 0.001
    caster.far = Infinity
    let hit = null
    function offer(p, label) {
      if (ray.distanceSqToPoint(p) > 1e-10) return
      const d = origin.distanceTo(p)
      if (d >= caster.near && d < caster.far) {
        hit = { point: p.clone(), label, distance: d }
        caster.far = d
      }
    }
    for (const p of points) offer(p, '端点')
    function segment(a, b, label) {
      if (ray.distanceSqToSegment(a, b, foot, hitPoint) < 1e-10)
        offer(hitPoint, label)
    }
    for (const [a, b] of m.edges) segment(points[a], points[b], '线段')
    for (const { fn, blocks, points: path } of index.entries.values()) {
      for (const { box, start, end } of blocks) {
        if (!ray.intersectsBox(box)) continue
        if (!fn.path) {
          predictCurve(ray, fn, offer)
        } else
          for (let i = start; i < end; i++)
            segment(path[i], path[i + 1], '自由曲线')
      }
    }
    const face = caster.intersectObjects(meshes, false)[0]
    if (face && face.distance < caster.far - 1e-6)
      hit = { point: face.point, distance: face.distance, label: '表面' }
    return hit
  }
  function aim(eye, w, h, kind = 'aim') {
    const hits = candidatesAt(m, eye, w, h, w / 2, h / 2, index)
    const labels = ['端点', '交点', '中点', '线段']
    const hit = hits.find((c) => kind === 'aim' || Number(kind) === c.rank)
    if (hit)
      return {
        point: hit.position,
        label: hit.rank === 3 && hit.curve ? '曲线' : labels[hit.rank],
      }
    return null
  }
  return { predict, aim }
}

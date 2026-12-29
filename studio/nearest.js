import { Vector3 } from 'three'

// The distance derivative on a quadratic Bézier is cubic. Split it at
// its extrema and bracket every stationary point in the unit interval.
function bezier(a, b, c) {
  const u = b.clone().sub(a).multiplyScalar(2)
  const v = c.clone().sub(a).sub(u)
  const A = 2 * v.lengthSq(),
    B = 3 * u.dot(v)
  return (p, fn, test) => {
    const w = a.clone().sub(p)
    const C = u.lengthSq() + 2 * w.dot(v),
      D = w.dot(u)
    const f = (t) => ((A * t + B) * t + C) * t + D
    const roots = [0, 1]
    const disc = B * B - 3 * A * C
    if (A && disc > 0) {
      const q = -B - (B >= 0 ? 1 : -1) * Math.sqrt(disc)
      for (const t of [q / (3 * A), C / q]) if (t > 0 && t < 1) roots.push(t)
      roots.sort((a, b) => a - b)
    }
    for (let i = 1; i < roots.length; i++) {
      let lo = roots[i - 1],
        hi = roots[i]
      if (f(lo) > 0 || f(hi) < 0) continue
      for (let j = 0; j < 48; j++) {
        const t = (lo + hi) / 2
        if (f(t) < 0) lo = t
        else hi = t
      }
      test(fn((lo + hi) / 2))
    }
  }
}

// Query the whole draft independently of camera visibility and snap radius.
// Reuse cached world bounds, never the projected screen rectangles.
export function nearestIndex(m, index) {
  const points = m.points.map((p) => new Vector3(...p))
  const curves = [...index.entries].map(([curve, entry]) => ({
    ...entry,
    solve:
      curve.type === 'quadraticBezier'
        ? bezier(
            points[curve.start],
            new Vector3(...curve.control),
            points[curve.end],
          )
        : null,
  }))
  const temp = new Vector3(),
    dir = new Vector3(),
    relative = new Vector3()
  return (p, history = null) => {
    const result = new Vector3()
    let best = Infinity
    function test(q) {
      const d = p.distanceToSquared(q)
      if (d < best) {
        best = d
        result.copy(q)
      }
    }
    function segment(a, b) {
      dir.subVectors(b, a)
      const t = relative.subVectors(p, a).dot(dir) / (dir.lengthSq() || 1)
      test(temp.copy(a).addScaledVector(dir, Math.max(0, Math.min(1, t))))
    }
    for (const q of points) test(q)
    for (const [a, b] of m.edges) segment(points[a], points[b])
    for (const { points: path, fn, blocks, solve } of curves) {
      for (const { start, end, box } of blocks) {
        if (box.clampPoint(p, temp).distanceToSquared(p) >= best) continue
        if (fn.path) {
          for (let i = start; i < end; i++) segment(path[i], path[i + 1])
        } else if (solve) solve(p, fn, test)
        else {
          const t = fn.radialParameter(p)
          if (t <= 1) test(fn(t))
        }
      }
    }
    if (history) {
      // Exclude the last 20 mm of the in-progress raw path by arc length.
      let skip = 20
      const a = new Vector3(),
        b = new Vector3()
      for (let i = history.length - 1; i > 0; i--) {
        a.fromArray(history[i])
        b.fromArray(history[i - 1])
        const length = a.distanceTo(b)
        if (length <= skip) {
          skip -= length
          continue
        }
        if (skip) {
          a.lerp(b, skip / length)
          skip = 0
        }
        segment(a, b)
      }
    }
    return best === Infinity ? null : result
  }
}

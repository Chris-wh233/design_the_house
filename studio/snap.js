import { nearestPath } from './brushes/freehand.js'
import { evaluate, closest } from './curves.js'
import { Vector2, Vector3 } from 'three'
import { intersection, EPS } from './topology.js'

export function candidatesAt(m, cam, w, h, x, y) {
  cam.updateMatrixWorld()
  const mouse = new Vector2(x, y),
    hits = [],
    nearbyPaths = [],
    near = []
  const project = (p) => {
    const q = p.clone().applyMatrix4(cam.matrixWorldInverse)
    const depth = -q.z
    q.applyMatrix4(cam.projectionMatrix)
    return {
      screen: new Vector2(((1 + q.x) * w) / 2, ((1 - q.y) * h) / 2),
      depth,
    }
  }
  function add(rank, position, id, edges = [], curve = null, t = null) {
    const { screen, depth } = project(position),
      distance = mouse.distanceTo(screen)
    if (
      depth >= cam.near &&
      depth <= cam.far &&
      distance <= [12, 10, 8, 6][rank] + 1e-8
    )
      hits.push({ rank, position, id, edges, distance, depth, curve, t })
  }
  const points = m.points.map((p) => new Vector3(...p))
  points.forEach((p, i) => add(0, p, i))
  m.edges.forEach(([i, j], id) => {
    let a = points[i],
      b = points[j]
    let u = project(a),
      v = project(b)
    if (Math.max(u.depth, v.depth) < cam.near) return
    add(2, a.clone().lerp(b, 0.5), id, [id])
    // Clip against the near plane before perspective-correct interpolation.
    if (u.depth < cam.near) {
      a = a.clone().lerp(b, (cam.near - u.depth) / (v.depth - u.depth))
      u = project(a)
    }
    if (v.depth < cam.near) {
      b = b.clone().lerp(a, (cam.near - v.depth) / (u.depth - v.depth))
      v = project(b)
    }
    const axis = v.screen.clone().sub(u.screen)
    const t = Math.max(
      0,
      Math.min(
        1,
        mouse.clone().sub(u.screen).dot(axis) / (axis.lengthSq() || 1),
      ),
    )
    if (mouse.distanceTo(u.screen.clone().lerp(v.screen, t)) > 10 + 1e-8) return
    const fraction = cam.isPerspectiveCamera
      ? (t * u.depth) / ((1 - t) * v.depth + t * u.depth)
      : t
    add(3, a.clone().lerp(b, fraction), id, [id])
    // Only test pairs whose projections pass through the pointer neighbourhood.
    for (const k of near) {
      const [c, d] = m.edges[k]
      if (c === i || c === j || d === i || d === j) continue
      const p = intersection(points[i], points[j], points[c], points[d])
      if (p) add(1, p, id, [k, id])
    }
    nearbyPaths.push({
      fn: (r) => a.clone().lerp(b, r),
      t: fraction,
      edges: [id],
    })
    near.push(id)
  })
  for (const c of m.curves ?? []) {
    const fn = evaluate(m, c)
    add(2, fn(0.5), c.id, [], c, 0.5)
    const t = fn.path
      ? nearestPath(fn.path, mouse, project, cam)
      : closest(fn, (p) => mouse.distanceToSquared(project(p).screen))
    const p = fn(t)
    add(3, p, c.id, [], c, t)
    if (mouse.distanceTo(project(p).screen) > 10 + 1e-8) continue
    for (const other of nearbyPaths) {
      const hit = crossing(fn, other.fn, t, other.t)
      if (hit) add(1, hit.p, c.id, other.edges, c, hit.t)
    }
    nearbyPaths.push({ fn, t, edges: [] })
  }
  hits.sort(
    (a, b) => a.rank - b.rank || a.distance - b.distance || a.depth - b.depth,
  )
  const unique = []
  for (const hit of hits) {
    if (!unique.some((q) => q.position.distanceTo(hit.position) <= EPS))
      unique.push(hit)
  }
  return unique
}

// Starting at the nearest projected parameters, intersect the local tangents.
// Only accept convergence in world space, including for an edge-on camera.
function crossing(f, g, t, s) {
  const tangent = (fn, u) =>
    fn(u + 1e-5)
      .sub(fn(u - 1e-5))
      .multiplyScalar(50000)
  for (let i = 0; i < 24; i++) {
    const p = f(t),
      q = g(s),
      delta = q.sub(p)
    const a = tangent(f, t),
      b = tangent(g, s),
      n = a.clone().cross(b)
    const d = n.lengthSq()
    if (d === 0) return null
    if (delta.lengthSq() < (EPS * EPS) / 100)
      return t > 0 && t < 1 && s > 0 && s < 1 ? { p, t } : null
    t += delta.clone().cross(b).dot(n) / d
    s += delta.cross(a).dot(n) / d
    if (t < 0 || t > 1 || s < 0 || s > 1) return null
  }
  return null
}

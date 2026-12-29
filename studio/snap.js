import { Vector2, Vector3 } from 'three'
import { intersection, EPS } from './topology.js'

export function candidatesAt(m, cam, w, h, x, y) {
  cam.updateMatrixWorld()
  const mouse = new Vector2(x, y),
    hits = [],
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
  function add(rank, position, id, edges = []) {
    const { screen, depth } = project(position),
      distance = mouse.distanceTo(screen)
    if (
      depth >= cam.near &&
      depth <= cam.far &&
      distance <= [12, 10, 8, 6][rank] + 1e-8
    )
      hits.push({ rank, position, id, edges, distance, depth })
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
    near.push(id)
  })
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

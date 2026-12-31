import { Box3, Ray, Vector3 } from 'three'
import { predictCurve, vector } from './flight-nav.js'
import { EPS } from './topology.js'

// Static draft geometry is immutable during a flight. Reuse curve-index bounds.
function tree(items) {
  const box = new Box3()
  for (const item of items) box.union(item.box)
  if (items.length <= 12) return { box, items }
  const size = box.getSize(new Vector3())
  const k =
    size.x >= Math.max(size.y, size.z) ? 'x' : size.y >= size.z ? 'y' : 'z'
  items.sort(
    (a, b) => a.box.min[k] + a.box.max[k] - b.box.min[k] - b.box.max[k],
  )
  const mid = items.length >> 1
  return { box, left: tree(items.slice(0, mid)), right: tree(items.slice(mid)) }
}

export function crossingIndex(model, index) {
  const points = model.points.map(vector)
  const items = points.map((a) => ({ a, box: new Box3(a, a) }))
  for (const [i, j] of model.edges) {
    const a = points[i],
      b = points[j]
    items.push({ a, b, box: new Box3().setFromPoints([a, b]) })
  }
  for (const { fn, blocks, points: path } of index.entries.values()) {
    for (const { box, start, end } of blocks)
      items.push({ box, fn, path, start, end })
  }
  const root = tree(items)
  const blocks = []
  let count = 0
  function reset() {
    blocks.length = count = 0
  }
  // Only index completed, non-adjacent spans of the raw route. A seek invalidates the tail.
  function extend(samples) {
    const n = samples.length - 2
    while (count < n) {
      if (count % 64 === 0)
        blocks.push({ box: new Box3(), path: [vector(samples[count])] })
      const { box, path } = blocks.at(-1)
      box.expandByPoint(path.at(-1))
      path.push(vector(samples[++count]))
      box.expandByPoint(path.at(-1))
    }
  }
  const bounds = new Box3(),
    ray = new Ray(),
    axis = new Vector3(),
    normal = new Vector3(),
    tmp = new Vector3(),
    delta = new Vector3()
  function scan(a, b, history = []) {
    const distance = a.distanceTo(b)
    if (distance <= EPS) return []
    const hits = []
    bounds.setFromPoints([a, b]).expandByScalar(EPS)
    ray.set(a, delta.subVectors(b, a).normalize())
    // (start,end] excludes a repeated hit when leaving a contact.
    function offer(p) {
      const t = tmp.subVectors(p, a).dot(delta)
      if (
        t > EPS &&
        t <= distance + EPS &&
        ray.distanceSqToPoint(p) <= EPS * EPS
      )
        hits.push(Math.min(t, distance))
    }
    function segment(c, d) {
      axis.subVectors(d, c)
      normal.crossVectors(delta, axis)
      const sq = normal.lengthSq()
      if (!sq) {
        // Collinear spans have no unique crossing. Report entry only.
        const t = tmp.subVectors(c, a).dot(delta),
          u = tmp.subVectors(d, a).dot(delta)
        offer(t < u ? c : d)
        return
      }
      const u = tmp.subVectors(c, a).cross(delta).dot(normal) / sq
      const p = axis.multiplyScalar(Math.max(0, Math.min(1, u))).add(c)
      offer(p)
    }
    function visit(node) {
      if (!bounds.intersectsBox(node.box)) return
      if (!node.items) {
        visit(node.left)
        visit(node.right)
        return
      }
      for (const item of node.items) {
        if (!bounds.intersectsBox(item.box)) continue
        if (item.b) segment(item.a, item.b)
        else if (item.a) offer(item.a)
        else if (item.fn.path) {
          for (let i = item.start; i < item.end; i++)
            segment(item.path[i], item.path[i + 1])
        } else predictCurve(ray, item.fn, offer)
      }
    }
    visit(root)
    extend(history)
    for (const { box, path } of blocks) {
      if (!bounds.intersectsBox(box)) continue
      for (let i = 1; i < path.length; i++) segment(path[i - 1], path[i])
    }
    hits.sort((x, y) => x - y)
    return hits
      .filter((t, i) => !i || t - hits[i - 1] > EPS)
      .map((t) => ray.at(t, new Vector3()))
  }
  return { scan, reset }
}

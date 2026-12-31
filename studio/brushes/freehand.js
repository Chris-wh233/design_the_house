import {
  Vector2,
  Vector3,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  BufferGeometry,
  BufferAttribute,
} from 'three'
import { planePoint } from '../anchor.js'
import { uid } from '../../geometry.js'

export const MAX_SAMPLES = 20000
const vec = (p) => new Vector3(...p)
export function pixelSize(camera, p, height) {
  camera.updateMatrixWorld()
  const depth = -p.clone().applyMatrix4(camera.matrixWorldInverse).z
  return (
    (2 * (camera.isOrthographicCamera ? 1 : Math.max(camera.near, depth))) /
    (camera.projectionMatrix.elements[5] * Math.max(1, height))
  )
}
// Apply the pointer displacement at the current tip, independent of where
// the next drag begins. Reproject on every event after an orbit or zoom.
export function dragPoint(cam, plane, tip, dx, dy, width, height) {
  cam.updateMatrixWorld()
  const q = tip.clone().project(cam)
  return planePoint(
    cam,
    tip,
    new Vector2(q.x + (2 * dx) / width, q.y - (2 * dy) / height),
    plane,
    tip,
  )
}
export class Stroke {
  constructor() {
    this.smoothing = 0.3
    this.clear()
  }
  clear() {
    this.mirror = null
    this.samples = []
    this.pixelLengths = []
    this.pinned = new Set()
    this.pending = null
  }
  get active() {
    return !!this.samples.length
  }
  get tip() {
    return this.active ? vec(this.samples.at(-1)) : null
  }
  locate(p) {
    this.pending = this.tip.distanceTo(p) > 1e-6 ? p.clone() : null
  }
  append(p, pixel) {
    if (this.active && this.tip.distanceTo(p) <= 1e-6) return true
    if (this.samples.length >= MAX_SAMPLES) return false
    this.samples.push(p.toArray())
    this.pixelLengths.push(pixel)
    return true
  }
  connect(pixel) {
    if (!this.pending) return true
    const i = this.samples.length
    if (!this.append(this.pending, pixel)) return false
    this.pinned.add(i - 1)
    this.pinned.add(i)
    this.pending = null
    return true
  }
  reflected() {
    const axis = this.mirror
    if (axis == null || this.samples.every((p) => Math.abs(p[axis]) < 1e-7))
      return null
    return this.samples.map((p) => p.map((v, i) => (i === axis ? -v : v)))
  }
  definition(start, end) {
    return {
      id: uid(),
      type: 'freehand',
      start,
      end,
      samples: this.samples,
      pixelLengths: this.pixelLengths,
      smoothing: this.smoothing,
      pinned: [...this.pinned],
    }
  }
}
function smooth(ps, i, k, pinned) {
  const p = vec(ps[i])
  if (!k || i === 0 || i === ps.length - 1 || pinned.has(i)) return p
  return p.lerp(vec(ps[i - 1]).lerp(vec(ps[i + 1]), 0.5), k)
}
export function pathFunction(m, c) {
  const pinned = new Set(c.pinned)
  const path = c.frozen
    ? c.frozen.map(vec)
    : c.samples.map((_, i) => smooth(c.samples, i, c.smoothing, pinned))
  path[0] = vec(m.points[c.start])
  path[path.length - 1] = vec(m.points[c.end])
  const fn = (t) => {
    const u = Math.max(0, Math.min(1, t)) * (path.length - 1),
      i = Math.min(path.length - 2, Math.floor(u))
    return path[i].clone().lerp(path[i + 1], u - i)
  }
  fn.path = path
  return fn
}
export function validStroke(c) {
  const valid = (p) =>
    Array.isArray(p) &&
    p.length === 3 &&
    p.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e6)
  const n = c.samples?.length
  return (
    Array.isArray(c.samples) &&
    n >= 2 &&
    n <= MAX_SAMPLES &&
    c.samples.every(valid) &&
    Array.isArray(c.pixelLengths) &&
    c.pixelLengths.length === n &&
    c.pixelLengths.every((x) => Number.isFinite(x) && x > 0) &&
    Number.isFinite(c.smoothing) &&
    c.smoothing >= 0 &&
    c.smoothing <= 1 &&
    Array.isArray(c.pinned) &&
    c.pinned.every((i) => Number.isInteger(i) && i >= 0 && i < n) &&
    (c.frozen === undefined ||
      (Array.isArray(c.frozen) &&
        c.frozen.length === n &&
        c.frozen.every(valid)))
  )
}
// Splitting a smoothed polyline must not re-smooth its neighbouring points.
export function splitStroke(m, c, id, t, fn) {
  const u = t * (fn.path.length - 1),
    i = Math.floor(u),
    j = Math.ceil(u)
  const cut = m.points[id],
    path = fn.path.map((p) => p.toArray())
  const left = j,
    right = i + 1
  const next = {
    ...c,
    id: uid(),
    start: id,
    samples: [cut, ...c.samples.slice(right)],
    frozen: [cut, ...path.slice(right)],
    pixelLengths: [c.pixelLengths[j], ...c.pixelLengths.slice(right)],
    pinned: [],
  }
  c.samples = [...c.samples.slice(0, left), cut]
  c.frozen = [...path.slice(0, left), cut]
  c.pixelLengths = [...c.pixelLengths.slice(0, left), c.pixelLengths[j]]
  c.pinned = []
  m.curves.push(next)
  return next
}

export function strokeOverlay(world) {
  function make(n, material) {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3))
    const line = new Line(g, material)
    line.frustumCulled = false
    line.visible = false
    line.renderOrder = 4
    line.userData.stroke=true
    world.add(line)
    return line
  }
  const path = make(
    MAX_SAMPLES,
    new LineBasicMaterial({
      color: 0x087dba,
      depthTest: false,
      transparent: true,
    }),
  )
  const twin = new Line(
    path.geometry,
    new LineBasicMaterial({
      color: 0xb15ad1,
      depthTest: false,
      transparent: true,
    }),
  )
  twin.frustumCulled = false
  twin.visible = false
  twin.renderOrder = 4
  world.add(twin)
  const colors = new BufferAttribute(new Float32Array(MAX_SAMPLES * 3), 3)
  path.geometry.setAttribute('color', colors)
  const link = make(
    2,
    new LineDashedMaterial({
      color: 0xef7711,
      depthTest: false,
      transparent: true,
    }),
  )
  const distances = new BufferAttribute(new Float32Array(2), 1)
  link.geometry.setAttribute('lineDistance', distances)
  let count = 0,
    strength
  return (stroke, scale) => {
    const n = stroke.samples.length
    path.visible = n > 1
    twin.visible = path.visible && stroke.mirror != null
    if (twin.visible) twin.scale.set(1, 1, 1).setComponent(stroke.mirror, -1)
    if (path.material.vertexColors !== !!stroke.gradient) {
      path.material.vertexColors = !!stroke.gradient
      path.material.color.set(stroke.gradient ? 0xffffff : 0x087dba)
      path.material.needsUpdate = true
    }
    if (stroke.gradient && n > 1) {
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1)
        colors.setXYZ(i, t, 0.35 - 0.2 * t, 0.95 - 0.92 * t)
      }
      colors.clearUpdateRanges()
      colors.addUpdateRange(0, n * 3)
      colors.needsUpdate = true
    }
    link.visible = !!stroke.pending
    const attr = path.geometry.attributes.position
    const from =
      strength === stroke.smoothing ? Math.max(0, Math.min(count, n) - 2) : 0
    for (let i = from; i < n; i++) {
      const p = smooth(stroke.samples, i, stroke.smoothing, stroke.pinned)
      attr.setXYZ(i, p.x, p.y, p.z)
    }
    if (n > from) {
      attr.clearUpdateRanges()
      attr.addUpdateRange(from * 3, (n - from) * 3)
      attr.needsUpdate = true
    }
    path.geometry.setDrawRange(0, n)
    count = n
    strength = stroke.smoothing
    if (link.visible) {
      const a = stroke.tip,
        b = stroke.pending
      link.geometry.setFromPoints([a, b])
      distances.setX(1, a.distanceTo(b) / scale)
      distances.needsUpdate = true
      link.material.dashSize = 7
      link.material.gapSize = 5
    }
  }
}

// Search every polyline span, including long spans between sparse samples.
// Projected distances need perspective correction before returning a 3D t.
export function nearestPath(
  path,
  target,
  project = null,
  camera = null,
  blocks,
) {
  const n = path.length - 1
  let best = Infinity,
    t = 0
  for (const { start, end } of blocks ?? [{ start: 0, end: n }]) {
    let previous = project ? project(path[start]) : null
    for (let i = start; i < end; i++) {
      const next = project ? project(path[i + 1]) : null
      let a = path[i],
        b = path[i + 1],
        lo = 0,
        hi = 1,
        u = previous,
        v = next
      previous = next
      if (project) {
        if (Math.max(u.depth, v.depth) < camera.near) continue
        if (u.depth < camera.near) {
          lo = (camera.near - u.depth) / (v.depth - u.depth)
          u = project(a.clone().lerp(b, lo))
        } else if (v.depth < camera.near) {
          hi = (camera.near - u.depth) / (v.depth - u.depth)
          v = project(a.clone().lerp(b, hi))
        }
        a = u.screen
        b = v.screen
      }
      const axis = b.clone().sub(a)
      const r = Math.min(
        1,
        Math.max(0, target.clone().sub(a).dot(axis) / (axis.lengthSq() || 1)),
      )
      const d = target.distanceToSquared(a.clone().lerp(b, r))
      if (d >= best) continue
      best = d
      const fraction = camera?.isPerspectiveCamera
        ? (r * u.depth) / ((1 - r) * v.depth + r * u.depth)
        : r
      t = (i + lo + (hi - lo) * fraction) / n
    }
  }
  return t
}

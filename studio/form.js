import { Vector3, Vector2, ShapeUtils } from 'three'
import { sweep, sweepPath, validMesh } from './sweep.js'
import { boundary, evaluate, samples } from './curves.js'
import { shapeGeometry, V } from '../model.js'
import { blank } from '../geometry.js'
import { unitFor, faceOwner } from './parts.js'

function check(ok, msg) {
  if (!ok) throw Error(msg)
}
export function pathFor(m, line) {
  if (Array.isArray(line)) return line.map((i) => m.points[i].slice())
  return sweepPath(samples(evaluate(m, line)), line.pinned).map((p) =>
    p.toArray(),
  )
}
export function profileFor(m, f) {
  return f.sides
    ? boundary(m, f).map((p) => p.toArray())
    : f.ids.map((i) => m.points[i].slice())
}
function planar(path) {
  const pts = path.map(V)
  check(pts.length >= 3 && pts.length <= 1500, '仅支持 3～1500 个轮廓采样点')
  const o = pts[0],
    normal = new Vector3()
  for (let i = 0; i < pts.length; i++)
    normal.add(
      pts[i]
        .clone()
        .sub(o)
        .cross(pts[(i + 1) % pts.length].clone().sub(o)),
    )
  check(normal.length() > 1e-6, '轮廓退化或自交')
  normal.normalize()
  const x = pts[1].clone().sub(o).normalize(),
    y = normal.clone().cross(x)
  const ring = pts.map((p) => {
    const d = p.clone().sub(o)
    check(Math.abs(d.dot(normal)) < 1e-5, '仅支持平面轮廓，请检查深度')
    return new Vector2(d.dot(x), d.dot(y))
  })
  const n = ring.length
  const side = (a, b, p) =>
    (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
  for (let i = 0; i < n; i++) {
    const a = ring[i],
      b = ring[(i + 1) % n]
    check(a.distanceTo(b) > 1e-6, '边界点重复')
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const c = ring[j],
        d = ring[(j + 1) % n]
      if (
        ['x', 'y'].some(
          (k) =>
            Math.max(a[k], b[k]) < Math.min(c[k], d[k]) ||
            Math.max(c[k], d[k]) < Math.min(a[k], b[k]),
        )
      )
        continue
      check(
        side(a, b, c) * side(a, b, d) > 0 || side(c, d, a) * side(c, d, b) > 0,
        '轮廓自交或重叠，无法拉伸',
      )
    }
  }
  const cap = ShapeUtils.triangulateShape(ring, [])
  check(cap.length === n - 2, '轮廓无法完整封口')
  return { pts, cap, normal }
}
export function generator(kind, path) {
  if (kind === 'tube')
    return (value) => {
      check(value > 0, '直径必须大于零')
      return sweep(
        path.map(V),
        Array.from({ length: 16 }, (_, i) => [
          (Math.cos((i * Math.PI) / 8) * value) / 2,
          (Math.sin((i * Math.PI) / 8) * value) / 2,
        ]),
      )
    }
  const { pts, cap, normal } = planar(path),
    n = pts.length
  return (value) => {
    check(Math.abs(value) >= 0.1, '厚度不能为零')
    const vertices = [
      ...path,
      ...pts.map((p) => p.clone().addScaledVector(normal, value).toArray()),
    ]
    const indices = []
    for (const [a, b, c] of cap) indices.push(c, b, a, a + n, b + n, c + n)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      indices.push(i, j, j + n, i, j + n, i + n)
    }
    if (value < 0) indices.reverse()
    const mesh = { vertices, indices }
    check(validMesh(mesh), '拉伸超出可用范围')
    return mesh
  }
}

// Only regenerate primitives whose topology and positions still match their recipe.
export function resizeShape(m, part, next) {
  const unit = unitFor(m, new Set([part.id])),
    ids = [...unit.points]
  function build(spec) {
    const tmp = blank()
    shapeGeometry(
      tmp,
      spec.shape,
      spec.center,
      spec.sizes,
      '#ffffff',
      spec.plane,
    )
    return tmp
  }
  const old = build(part.recipe),
    fresh = next ? build(next) : old
  const same = (ps, qs) =>
    ps.length === qs.length && ps.every((v, i) => v === qs[i])
  const current = unit.curves.map((i) => m.curves[i])
  const matches =
    ids.length === old.points.length &&
    unit.faces.length === old.faces.length &&
    unit.edges.length === old.edges.length &&
    current.length === (old.curves?.length ?? 0) &&
    old.points.every((p, i) => V(p).distanceTo(V(m.points[ids[i]])) < 1e-6) &&
    old.edges.every((e, i) =>
      same(
        e.map((j) => ids[j]),
        m.edges[unit.edges[i]],
      ),
    ) &&
    old.faces.every((f, i) =>
      same(
        f.ids.map((j) => ids[j]),
        m.faces[unit.faces[i]].ids,
      ),
    ) &&
    current.every(
      (c, i) =>
        c.type === 'arc' &&
        c.start === ids[old.curves[i].start] &&
        c.end === ids[old.curves[i].end] &&
        V(c.control).distanceTo(V(old.curves[i].control)) < 1e-6,
    )
  check(
    matches &&
      fresh.points.length === ids.length &&
      (!next || part.recipe.shape === next.shape),
    '结构已修改，无法安全调整原始尺寸',
  )
  if (!next) return
  ids.forEach((id, i) => (m.points[id] = fresh.points[i]))
  current.forEach((c, i) => (c.control = fresh.curves[i].control))
  part.recipe = next
}

// A solid retains its source strokes. Don't offer a second cap over the same ring.
// Match cyclic shifts and reversed traversal, but not a different loop through the same points.
export function openProfiles(m, options, scope) {
  const paths = m.faces
    .filter((f) => f.form?.kind === 'extrude' && faceOwner(m, f) === scope)
    .map((f) => f.form.path)
  if (!paths.length) return options
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6)
  return options.filter((f) => {
    const ring = profileFor(m, f),
      n = ring.length
    return !paths.some((path) => {
      if (path.length !== n) return false
      const i = path.findIndex((p) => near(p, ring[0]))
      return (
        i >= 0 &&
        [1, -1].some((dir) =>
          ring.every((p, j) => near(p, path[(i + n + dir * j) % n])),
        )
      )
    })
  })
}

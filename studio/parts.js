import { uid } from '../geometry.js'
import { Vector3, Line3 } from 'three'
import { confirmVertex, intersection, EPS } from './topology.js'

// Keep legacy indices and face boundaries. Ownership follows the vertex, or
// the face itself for swept meshes, which have no topological vertices.
export const ROOT = 'base'
export const parts = (m) =>
  m.parts ??
  (m.points.length || m.faces.length ? [{ id: ROOT, name: '画笔' }] : [])
export const owner = (m, i) => m.owners?.[i] ?? ROOT
export const faceOwner = (m, f) =>
  f.sweep ? (f.owner ?? ROOT) : owner(m, f.ids[0])
const xyz = (p) =>
  Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
function validRecipe(r) {
  return (
    r &&
    typeof r.shape === 'string' &&
    xyz(r.center) &&
    ['XZ', 'XY', 'YZ'].includes(r.plane) &&
    Array.isArray(r.sizes) &&
    r.sizes.length ===
      { box: 3, cyl: 2, sphere: 1, triangle: 3, quad: 4, circle: 1 }[r.shape] &&
    r.sizes.every((v) => Number.isFinite(v) && v > 0)
  )
}
export function validParts(m) {
  for (const { form, sweep } of m.faces)
    if (
      form !== undefined &&
      (!sweep ||
        !form ||
        !['tube', 'extrude'].includes(form.kind) ||
        !Number.isFinite(form.value) ||
        !Array.isArray(form.path) ||
        form.path.length < 2 ||
        form.path.length > 1500 ||
        !form.path.every(xyz))
    )
      return false
  if (m.version !== 3)
    return (
      m.owners === undefined &&
      m.parts === undefined &&
      m.faces.every((f) => f.owner === undefined)
    )
  if (
    !Array.isArray(m.parts) ||
    !Array.isArray(m.owners) ||
    m.owners.length !== m.points.length ||
    m.parts.length > 20000
  )
    return false
  const ids = new Set()
  for (const p of m.parts) {
    if (
      !p ||
      (p.recipe !== undefined && !validRecipe(p.recipe)) ||
      typeof p.id !== 'string' ||
      !/^[a-z0-9]{1,32}$/.test(p.id) ||
      ids.has(p.id) ||
      typeof p.name !== 'string' ||
      !p.name.trim() ||
      p.name.length > 64 ||
      (p.group !== undefined &&
        (typeof p.group !== 'string' || !/^[a-z0-9]{1,32}$/.test(p.group)))
    )
      return false
    ids.add(p.id)
  }
  const same = (a, b) => ids.has(m.owners[a]) && m.owners[a] === m.owners[b]
  return (
    m.owners.every((id) => ids.has(id)) &&
    m.edges.every(([a, b]) => same(a, b)) &&
    m.curves?.every((c) => same(c.start, c.end)) &&
    m.faces.every((f) =>
      f.sweep
        ? ids.has(f.owner)
        : f.owner === undefined && f.ids.every((i) => same(i, f.ids[0])),
    )
  )
}
export function upgrade(m) {
  if (m.parts) return
  m.parts =
    m.points.length || m.faces.length ? [{ id: ROOT, name: '画笔' }] : []
  m.version = 3
  m.curves ??= []
  m.owners = m.points.map(() => ROOT)
  for (const f of m.faces) if (f.sweep) f.owner = ROOT
}
export function addPart(m, name, id = uid()) {
  upgrade(m)
  m.parts.push({ id, name })
  return id
}
export function expand(m, ids) {
  const groups = new Set(
    parts(m)
      .filter((p) => ids.has(p.id) && p.group)
      .map((p) => p.group),
  )
  const valid = new Set(parts(m).map((p) => p.id))
  return new Set(
    [...ids]
      .filter((id) => valid.has(id))
      .concat(
        parts(m)
          .filter((p) => groups.has(p.group))
          .map((p) => p.id),
      ),
  )
}
export function group(m, ids, join) {
  upgrade(m)
  const id = uid()
  for (const p of m.parts)
    if (ids.has(p.id)) {
      if (join) p.group = id
      else delete p.group
    }
}
export function prune(m, deleted) {
  if (!m.parts) return
  m.parts = m.parts.filter((p) => !deleted.has(p.id))
  const counts = new Map()
  for (const p of m.parts)
    if (p.group) counts.set(p.group, (counts.get(p.group) || 0) + 1)
  for (const p of m.parts) if (counts.get(p.group) === 1) delete p.group
}
export function unitFor(m, ids) {
  const points = new Set(),
    edges = [],
    curves = [],
    faces = []
  m.points.forEach((_, i) => {
    if (ids.has(owner(m, i))) points.add(i)
  })
  m.edges.forEach(([a], i) => {
    if (points.has(a)) edges.push(i)
  })
  m.curves?.forEach((c, i) => {
    if (points.has(c.start)) curves.push(i)
  })
  m.faces.forEach((f, i) => {
    if (ids.has(faceOwner(m, f))) faces.push(i)
  })
  return { points, edges, curves, faces }
}
export function unitOwner(m, u) {
  return u.points.size
    ? owner(m, u.points.values().next().value)
    : faceOwner(m, m.faces[u.faces[0]])
}
function reindex(f, map) {
  f.ids = f.ids.map(map)
  if (f.corners) f.corners = f.corners.map(map)
}
export function append(m, src, id) {
  const indices = new Map()
  const point = (i) => {
    if (!indices.has(i)) {
      indices.set(i, m.points.push(src.points[i]) - 1)
      m.owners.push(id)
    }
    return indices.get(i)
  }
  src.points.forEach((_, i) => point(i))
  for (const edge of src.edges) m.edges.push(edge.map(point))
  const curves = new Map()
  for (const c of src.curves ?? []) {
    curves.set(c.id, uid())
    m.curves.push({
      ...c,
      id: curves.get(c.id),
      start: point(c.start),
      end: point(c.end),
    })
  }
  for (const f of src.faces) {
    const face = { ...f }
    reindex(face, point)
    if (f.sweep) face.owner = id
    if (f.sides)
      face.sides = f.sides.map((s) => (s === null ? null : curves.get(s)))
    m.faces.push(face)
  }
}
export function transform(m, ids, delta, copy, affine = null) {
  upgrade(m)
  if (!delta.every(Number.isFinite)) throw Error('请输入有效位移')
  const translate =
    affine?.map ??
    ((p) =>
      p.map((v, i) => {
        const n = v + delta[i]
        if (!Number.isFinite(n) || Math.abs(n) > 1e6)
          throw Error('超出坐标范围')
        return n
      }))
  const unit = unitFor(m, ids),
    map = new Map(),
    dest = new Map(),
    groups = new Map()
  for (const p of [...m.parts])
    if (ids.has(p.id)) {
      const recipe = p.recipe && {
        ...structuredClone(p.recipe),
        center: translate(p.recipe.center),
      }
      if (!copy) {
        if (recipe && affine) {
          if (affine.aligned && (affine.uniform || recipe.shape === 'box')) {
            recipe.sizes = recipe.sizes.map(
              (v, i) => v * (affine.uniform ? affine.s[0] : affine.s[i]),
            )
            p.recipe = recipe
          } else delete p.recipe
        } else if (recipe) p.recipe = recipe
        dest.set(p.id, p.id)
        continue
      }
      const id = addPart(m, p.name.slice(0, 60) + ' 副本')
      if (recipe) m.parts.at(-1).recipe = recipe
      dest.set(p.id, id)
      if (p.group) {
        if (!groups.has(p.group)) groups.set(p.group, uid())
        m.parts.at(-1).group = groups.get(p.group)
      }
    }
  for (const i of unit.points) {
    const p = translate(m.points[i])
    if (copy) {
      map.set(i, m.points.push(p) - 1)
      m.owners.push(dest.get(owner(m, i)))
    } else m.points[i] = p
  }
  const remap = (i) => map.get(i)
  if (copy) for (const i of unit.edges) m.edges.push(m.edges[i].map(remap))
  const curves = new Map()
  for (const i of unit.curves) {
    const c = { ...m.curves[i] }
    if (c.control) c.control = translate(c.control)
    for (const key of ['samples', 'frozen'])
      if (c[key]) c[key] = c[key].map(translate)
    if (copy) {
      curves.set(c.id, uid())
      m.curves.push({
        ...structuredClone(c),
        id: curves.get(c.id),
        start: remap(c.start),
        end: remap(c.end),
      })
    } else m.curves[i] = c
  }
  for (const i of unit.faces) {
    const f = copy ? structuredClone(m.faces[i]) : m.faces[i]
    if (f.sweep) {
      f.owner = dest.get(f.owner)
      f.sweep.vertices = f.sweep.vertices.map(translate)
      if (f.form && affine && !affine.uniform) delete f.form
      if (f.form) {
        f.form.path = f.form.path.map(translate)
        if (affine) f.form.value *= affine.s[0]
      }
    }
    if (copy) {
      reindex(f, remap)
      if (f.sides)
        f.sides = f.sides.map((id) => (id === null ? null : curves.get(id)))
      m.faces.push(f)
    }
  }
  return new Set(dest.values())
}

// Separate only a protected selection. Duplicate junctions needed by the rest.
export function separate(m, units, name) {
  upgrade(m)
  const id = addPart(m, name)
  const points = new Set(units.flatMap((u) => [...u.points]))
  const shared = new Set()
  for (const kind of ['edges', 'curves', 'faces']) {
    const chosen = new Set(units.flatMap((u) => u[kind]))
    m[kind].forEach((v, i) => {
      if (chosen.has(i)) return
      for (const k of kind === 'edges'
        ? v
        : kind === 'faces'
          ? v.ids
          : [v.start, v.end])
        shared.add(k)
    })
  }
  const map = new Map()
  for (const i of points) {
    if (shared.has(i)) {
      map.set(i, m.points.push([...m.points[i]]) - 1)
      m.owners.push(id)
    } else m.owners[i] = id
  }
  const remap = (i) => map.get(i) ?? i
  for (const u of units) {
    for (const i of u.edges) m.edges[i] = m.edges[i].map(remap)
    for (const i of u.curves) {
      const c = m.curves[i]
      c.start = remap(c.start)
      c.end = remap(c.end)
    }
    for (const i of u.faces) {
      const f = m.faces[i]
      if (f.sweep) f.owner = id
      reindex(f, remap)
    }
  }
  return id
}
export function connectionPlan(m, ids) {
  if (ids.size !== 2 || parts(m).some((p) => ids.has(p.id) && p.group))
    throw Error('请选择两个未编组的物体')
  const [a, b] = [...ids].map((id) => unitFor(m, new Set([id])))
  if ([...a.faces, ...b.faces].some((i) => m.faces[i].sweep))
    throw Error('暂不连接含扫掠面的物体')
  if (
    (a.points.size + a.edges.length) * (b.points.size + b.edges.length) >
    500000
  )
    throw Error('物体过大，请先分离需要连接的部件')
  const vec = (i) => new Vector3(...m.points[i])
  // Match one-to-one across owners only. Never weld by screen proximity.
  const pairs = new Map(),
    targets = new Set()
  for (const i of a.points)
    for (const j of b.points) {
      if (vec(i).distanceTo(vec(j)) > EPS) continue
      if (pairs.has(j) || targets.has(i))
        throw Error('同一位置有多个端点，无法确定对应关系')
      pairs.set(j, i)
      targets.add(i)
    }
  if (pairs.size > 1 || a.curves.length || b.curves.length) {
    if (!pairs.size) throw Error('含曲线的物体需要重合端点才能连接')
    const key = (x, y) => Math.min(x, y) + ':' + Math.max(x, y)
    const edges = new Set(a.edges.map((k) => key(...m.edges[k])))
    for (const k of b.edges) {
      const [x, y] = m.edges[k].map((i) => pairs.get(i))
      if (x !== undefined && y !== undefined && edges.has(key(x, y)))
        throw Error('存在重叠边，请保留独立或使用编组')
    }
    for (const k of [...a.curves, ...b.curves]) {
      const { start, end } = m.curves[k]
      const matched = a.points.has(start) ? targets : pairs
      if (matched.has(start) && matched.has(end))
        throw Error('曲线两端均重合，请先排除重叠边')
    }
    return { pairs, points: Array.from(targets, vec) }
  }
  let point
  function hit(p) {
    if (point && point.distanceTo(p) > EPS)
      throw Error('存在多处接触或重叠，请保留独立或使用编组')
    point = p
  }
  for (const i of targets) hit(vec(i))
  for (const [u, v] of [
    [a, b],
    [b, a],
  ])
    for (const k of v.edges) {
      const [x, y] = m.edges[k].map(vec)
      const line = new Line3(x, y)
      for (const i of u.points) {
        const p = vec(i)
        if (
          line.closestPointToPoint(p, true, new Vector3()).distanceTo(p) <= EPS
        )
          hit(p)
      }
    }
  for (const i of a.edges)
    for (const j of b.edges) {
      const p = intersection(...m.edges[i].map(vec), ...m.edges[j].map(vec))
      if (p) hit(p)
    }
  if (!point) throw Error('未找到共同端点或真实线段交点')
  return { points: [point] }
}
export function contact(m, ids) {
  return connectionPlan(m, ids).points[0]
}
export function connect(m, ids) {
  const plan = connectionPlan(m, ids)
  const [a, b] = ids
  const pairs = plan.pairs ?? new Map()
  if (!plan.pairs) {
    const i = confirmVertex(m, plan.points[0], false, a)
    const j = confirmVertex(m, plan.points[0], false, b)
    pairs.set(j, i)
  }
  // Compact once, including when the retained indices follow removed ones.
  const indices = new Map()
  m.points = m.points.filter((_, i) => {
    if (pairs.has(i)) return false
    indices.set(i, indices.size)
    return true
  })
  const remap = (k) => indices.get(pairs.get(k) ?? k)
  m.owners = m.owners
    .filter((_, i) => !pairs.has(i))
    .map((k) => (k === b ? a : k))
  delete m.parts.find((p) => p.id === a).recipe
  m.edges = m.edges.map((e) => e.map(remap))
  for (const c of m.curves) {
    c.start = remap(c.start)
    c.end = remap(c.end)
  }
  for (const f of m.faces) reindex(f, remap)
  prune(m, new Set([b]))
  return a
}

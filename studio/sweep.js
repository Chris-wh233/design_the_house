import { Vector3, Quaternion, Ray, Line3 } from 'three'
import { LIMIT } from './anchor.js'

const tau = 2 * Math.PI
const safe = (p) => p.every((v) => Number.isFinite(v) && Math.abs(v) <= LIMIT)
function check(ok, msg) {
  if (!ok) throw Error(msg)
}
function perpendicular(t) {
  const v = Math.abs(t.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)
  return v.addScaledVector(t, -v.dot(t)).normalize()
}

// The anchor lies on the first ring, not on the axis.
export function helix(
  start,
  axis,
  { radius, pitch, turns, left, fit = false },
) {
  check(
    [radius, pitch, turns].every(Number.isFinite) &&
      radius >= 0.1 &&
      turns >= 0.01 &&
      turns <= 100 &&
      axis.lengthSq() > 0,
    '请检查半径、圈数和轴向',
  )
  check(Math.abs(pitch) >= 0.01 || turns <= 1, '零螺距最多一圈')
  const t = axis.clone().normalize(),
    u = perpendicular(t),
    v = t.clone().cross(u)
  const count = Math.min(fit ? 800 : Infinity, Math.ceil(64 * turns))
  return Array.from({ length: count }, (_, i) => {
    const f = (turns * (i + 1)) / count,
      a = f * tau * (left ? -1 : 1)
    const p = start
      .clone()
      .addScaledVector(t, pitch * f)
      .addScaledVector(u, radius * (Math.cos(a) - 1))
      .addScaledVector(v, radius * Math.sin(a))
    check(safe(p.toArray()), '螺旋超出绘制范围')
    return p
  })
}

export function validMesh(mesh) {
  if (!mesh) return false
  const { vertices, indices } = mesh
  return (
    Array.isArray(vertices) &&
    vertices.length >= 6 &&
    vertices.length <= 16000 &&
    vertices.every((p) => Array.isArray(p) && p.length === 3 && safe(p)) &&
    Array.isArray(indices) &&
    indices.length >= 12 &&
    indices.length % 3 === 0 &&
    indices.length <= 96000 &&
    indices.every((i) => Number.isInteger(i) && i >= 0 && i < vertices.length)
  )
}

// Limit the number of rings before looking for non-local collisions.
function guard(points, dirs, lengths, r, closed) {
  const ray = new Ray(),
    hit = new Vector3()
  const total = lengths.at(-1)
  for (let i = 0; i < dirs.length; i++) {
    ray.set(points[i], dirs[i])
    for (let j = i + 2; j < dirs.length; j++) {
      if (closed && i === 0 && j === dirs.length - 1) continue
      let d2 = ray.distanceSqToSegment(points[j], points[j + 1], hit)
      if (d2 > 4 * r * r) continue
      // Clamp the unbounded ray to the actual span before testing clearance.
      if (
        hit.distanceToSquared(points[i]) >
        points[i].distanceToSquared(points[i + 1])
      ) {
        new Line3(points[j], points[j + 1]).closestPointToPoint(
          points[i + 1],
          true,
          hit,
        )
        d2 = hit.distanceToSquared(points[i + 1])
        if (d2 > 4 * r * r) continue
      }
      const gap = lengths[j] - lengths[i + 1]
      if (
        d2 < 1e-10 ||
        Math.min(gap, closed ? total - lengths[j + 1] + lengths[i] : Infinity) >
          Math.PI * r
      )
        throw Error('轨迹自交或截面过宽，请缩小截面或调整路径')
    }
  }
}

export function sweep(path, profile, caps = true) {
  const ps = []
  for (const p of path)
    if (!ps.length || ps.at(-1).distanceTo(p) > 1e-5) ps.push(p)
  check(
    ps.length >= 2 && ps.length <= 801,
    '扫掠需要 2～801 个不同采样点，请缩短或分段绘制',
  )
  const closed = ps[0].distanceTo(ps.at(-1)) < 1e-4
  if (closed) ps[ps.length - 1] = ps[0]
  const n = profile?.length,
    k = ps.length - Number(closed)
  check(
    n >= 3 && n <= 48 && k * n <= 16000 && (!closed || k >= 3),
    '截面退化或网格过大',
  )
  const radius = Math.max(...profile.map(([x, y]) => Math.hypot(x, y)))
  const lengths = [0],
    dirs = ps.slice(1).map((p, i) => {
      const d = p.clone().sub(ps[i])
      lengths.push(lengths[i] + d.length())
      return d.normalize()
    })
  const tangents = ps.slice(0, k).map((p, i) => {
    const a = dirs[i - 1] ?? (closed ? dirs.at(-1) : dirs[0]),
      b = dirs[i] ?? (closed ? dirs[0] : dirs.at(-1))
    const sum = a.clone().add(b)
    check(sum.lengthSq() > 1e-6, '轨迹折返，无法建立截面')
    if ((i && i < dirs.length) || closed) {
      const prev = ps[i - 1] ?? ps.at(-2),
        next = ps[i + 1]
      check(
        radius * a.clone().cross(b).length() * 2 < prev.distanceTo(next),
        '弯道过紧，请缩小截面',
      )
    }
    return sum.normalize()
  })
  guard(ps, dirs, lengths, radius, closed)
  // Parallel transport and distribute the residual twist over closed loops.
  const q = new Quaternion(),
    u = [perpendicular(tangents[0])]
  for (let i = 1; i < k; i++)
    u.push(
      u[i - 1]
        .clone()
        .applyQuaternion(q.setFromUnitVectors(tangents[i - 1], tangents[i])),
    )
  let correction = 0
  if (closed) {
    const last = u
      .at(-1)
      .clone()
      .applyQuaternion(q.setFromUnitVectors(tangents.at(-1), tangents[0]))
    correction = Math.atan2(
      tangents[0].dot(last.clone().cross(u[0])),
      last.dot(u[0]),
    )
  }
  const vertices = [],
    indices = []
  for (let i = 0; i < k; i++) {
    const x = u[i].applyAxisAngle(
        tangents[i],
        (correction * lengths[i]) / lengths.at(-1),
      ),
      y = tangents[i].clone().cross(x)
    for (const [a, b] of profile)
      vertices.push(
        ps[i]
          .clone()
          .addScaledVector(x, a)
          .addScaledVector(y, b)
          .toArray()
          .map(Math.fround),
      )
    if (i === k - 1 && !closed) break
    for (let j = 0; j < n; j++) {
      const a = i * n + j,
        b = i * n + ((j + 1) % n),
        c = (a + n) % (k * n),
        d = (b + n) % (k * n)
      indices.push(a, b, c, b, d, c)
    }
  }
  if (caps && !closed)
    for (let j = 1, z = (k - 1) * n; j < n - 1; j++)
      indices.push(0, j + 1, j, z, z + j, z + j + 1)
  const mesh = { vertices, indices }
  check(validMesh(mesh), '截面超出绘制范围')
  const points = vertices.map((p) => new Vector3(...p))
  for (let i = 0; i < indices.length; i += 3) {
    const a = points[indices[i]],
      b = points[indices[i + 1]],
      c = points[indices[i + 2]]
    check(
      b.clone().sub(a).cross(c.clone().sub(a)).lengthSq() > 1e-16,
      '网格退化，请调整截面尺寸',
    )
  }
  return mesh
}

// Simplify only the mesh input. Stop early on noisy paths or tight tolerances.
export function sweepPath(path, pinned = [], tolerance = 0.5) {
  if (path.length <= 801) return path
  const keep = [...new Set([0, ...pinned, path.length - 1])].sort(
    (a, b) => a - b,
  )
  const spans = keep.slice(1).map((b, i) => [keep[i], b])
  const line = new Line3(),
    tmp = new Vector3()
  let budget = 2_000_000
  while (spans.length) {
    check(keep.length <= 801, '关键点或弯折过多，请分段扫掠')
    const [a, b] = spans.pop()
    line.set(path[a], path[b])
    let best = tolerance * tolerance,
      index = -1
    for (let i = a + 1; i < b; i++) {
      check(--budget >= 0, '轨迹复杂，请分段扫掠')
      const d = path[i].distanceToSquared(
        line.distanceSq()
          ? line.closestPointToPoint(path[i], true, tmp)
          : path[a],
      )
      if (d > best) {
        best = d
        index = i
      }
    }
    if (index >= 0) {
      keep.push(index)
      spans.push([a, index], [index, b])
    }
  }
  return keep.sort((a, b) => a - b).map((i) => path[i])
}

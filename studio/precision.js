import { Box3, Vector3 } from 'three'
import { unitFor, parts, transform, owner } from './parts.js'
import { evaluate, samples } from './curves.js'
import { eraseDraft } from './erase.js'

export function subset(m, ids) {
  const rest = parts(m)
    .filter((p) => !ids.has(p.id))
    .map((p) => p.id)
  return eraseDraft(m, [unitFor(m, new Set(rest))])
}
export function bounds(m, ids) {
  const unit = unitFor(m, ids),
    box = new Box3(),
    p = new Vector3()
  for (const i of unit.points) box.expandByPoint(p.fromArray(m.points[i]))
  for (const i of unit.curves)
    for (const v of samples(evaluate(m, m.curves[i]))) box.expandByPoint(v)
  for (const i of unit.faces)
    for (const v of m.faces[i].sweep?.vertices ?? [])
      box.expandByPoint(p.fromArray(v))
  if (box.isEmpty()) throw Error('空物体没有可调整的几何')
  return box
}
export function pivot(box, kind, anchor) {
  const c = box.getCenter(new Vector3())
  if (kind === 'anchor') return anchor.clone()
  if (kind === 'bottom') c.y = box.min.y
  if (kind === 'origin') c.set(0, 0, 0)
  return c
}
export function applyMatrix(m, ids, matrix) {
  const s = new Vector3().setFromMatrixScale(matrix)
  const uniform = Math.max(...s.toArray()) - Math.min(...s.toArray()) < 1e-9
  if (
    !uniform &&
    m.curves?.some((c) => c.type === 'arc' && ids.has(owner(m, c.start)))
  )
    throw Error('圆弧单轴缩放会变成椭圆，请改为等比缩放')
  if (!(matrix.determinant() > 0) || Math.min(...s.toArray()) < 0.001)
    throw Error('缩放比例须为正，最低 0.1%')
  const aligned =
    [1, 2, 4, 6, 8, 9].every((i) => Math.abs(matrix.elements[i]) < 1e-10) &&
    [0, 5, 10].every((i) => matrix.elements[i] > 0)
  const map = (p) => {
    const q = new Vector3(...p).applyMatrix4(matrix).toArray()
    if (q.some((x) => !Number.isFinite(x) || Math.abs(x) > 1e6))
      throw Error('超出坐标范围')
    return q
  }
  transform(m, ids, [0, 0, 0], false, { map, uniform, aligned, s: s.toArray() })
}
// The first selected group stays fixed. Additional groups follow selection order.
export function arrange(m, ids, axis, kind, gap = 0) {
  if (!Number.isFinite(gap)) throw Error('请输入有效间距')
  const groups = new Map(),
    byId = new Map(parts(m).map((p) => [p.id, p]))
  for (const id of ids) {
    const key = byId.get(id).group ?? 'part:' + id
    if (!groups.has(key)) groups.set(key, new Set())
    groups.get(key).add(id)
  }
  if (groups.size < 2) throw Error('请选择至少两个独立物体或组')
  const [first, ...rest] = groups.values()
  const base = bounds(m, first)
  let end = base.max[axis]
  for (const set of rest) {
    const b = bounds(m, set),
      delta = new Vector3()
    delta[axis] =
      kind === 'center'
        ? base.getCenter(new Vector3())[axis] - b.getCenter(new Vector3())[axis]
        : kind === 'gap'
          ? end + gap - b.min[axis]
          : base[kind][axis] - b[kind][axis]
    end = b.max[axis] + delta[axis]
    transform(m, set, delta.toArray(), false)
  }
}

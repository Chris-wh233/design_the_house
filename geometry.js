import polylabel from 'polylabel'
export const uid = () => Math.random().toString(36).slice(2, 12)
export const clamp = (n, a, b) => Math.max(a, Math.min(b, n))
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
export const mix = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
]
export const cross = (a, b) => a[0] * b[1] - a[1] * b[0]
export const length = (w) => dist(w.a, w.b)
export function nearest(w, p) {
  const [x, y] = sub(w.b, w.a),
    [u, v] = sub(p, w.a),
    t = clamp((x * u + y * v) / (x * x + y * y || 1), 0, 1),
    q = mix(w.a, w.b, t)
  return { t, q, d: dist(p, q) }
}
export function contains(ps, [x, y]) {
  let inside = false
  ps.forEach(([a, b], i) => {
    let [c, d] = ps[(i + 1) % ps.length]
    if (b > y != d > y && x < ((c - a) * (y - b)) / (d - b) + a)
      inside = !inside
  })
  return inside
}
export const inRoom = (r, p) =>
  contains(r.ps, p) && !r.holes.some((h) => contains(h, p))
function signed(ps) {
  return ps.reduce((s, p, i) => s + cross(p, ps[(i + 1) % ps.length]), 0) / 2
}
// Split centre lines at true intersections, endpoints and collinear overlaps.
export function graph(walls) {
  const points = new Map()
  function point(p) {
    let k = p.map((x) => Math.round(x * 100)).join(',')
    if (!points.has(k)) points.set(k, { p, next: new Set(), used: new Set() })
    return points.get(k)
  }
  walls.forEach((w, i) => {
    const a = w.a,
      b = w.b,
      v = sub(b, a),
      ts = [0, 1]
    if (length(w) < 1) return
    walls.forEach((u, j) => {
      if (i === j) return
      let h = sub(u.b, u.a),
        d = cross(v, h),
        s = sub(u.a, a)
      if (Math.abs(d) < 1e-7) {
        for (let p of [u.a, u.b]) {
          let f = nearest(w, p)
          if (f.d < 0.01) ts.push(f.t)
        }
        return
      }
      let t = cross(s, h) / d,
        k = cross(s, v) / d
      if (t >= -1e-8 && t <= 1.00000001 && k >= -1e-8 && k <= 1.00000001)
        ts.push(clamp(t, 0, 1))
    })
    ts.sort((x, y) => x - y)
    for (let j = 1; j < ts.length; j++) {
      const a1 = point(mix(a, b, ts[j - 1])),
        b1 = point(mix(a, b, ts[j]))
      if (a1 !== b1) {
        a1.next.add(b1)
        b1.next.add(a1)
      }
    }
  })
  return [...points.values()]
}
export function regions(walls) {
  const nodes = graph(walls)
  // Exclude bridges from face walks. A loose partition still exists as a 3D wall.
  let time = 0
  function visit(v, from) {
    v.num = v.low = ++time
    for (let u of v.next) {
      if (u === from) continue
      if (!u.num) {
        visit(u, v)
        v.low = Math.min(v.low, u.low)
        if (u.low > v.num) {
          v.next.delete(u)
          u.next.delete(v)
        }
      } else v.low = Math.min(v.low, u.num)
    }
  }
  for (let n of nodes) if (!n.num) visit(n)
  for (let n of nodes) {
    const angle = (v) => Math.atan2(v.p[1] - n.p[1], v.p[0] - n.p[0])
    n.adj = [...n.next].sort((a, b) => angle(a) - angle(b))
  }
  let faces = []
  for (let start of nodes)
    for (let second of start.adj) {
      let a = start,
        b = second,
        ps = []
      while (!a.used.has(b)) {
        a.used.add(b)
        ps.push(a.p)
        let ns = b.adj
        ;[a, b] = [b, ns[(ns.indexOf(a) - 1 + ns.length) % ns.length]]
      }
      let area = signed(ps)
      if (area > 10000) faces.push({ ps, area, holes: [] })
    }
  faces.sort((a, b) => a.area - b.area)
  for (let f of faces) {
    let parent = faces.find(
      (g) =>
        g.area > f.area &&
        f.ps.every((p) => contains(g.ps, p)) &&
        !g.ps.some((q) => f.ps.some((p) => dist(p, q) < 0.01)),
    )
    if (parent) parent.holes.push(f.ps)
  }
  return faces.map((f) => {
    f.area = (f.area - f.holes.reduce((a, ps) => a + signed(ps), 0)) / 1e6
    let p = polylabel([f.ps, ...f.holes], 10)
    let c = [0, 1].map(
      (i) =>
        (Math.max(...f.ps.map((v) => v[i])) +
          Math.min(...f.ps.map((v) => v[i]))) /
        2,
    )
    // Prefer the visual centre when clearance is comparable.
    let clearance = Math.min(
      ...f.ps.map(
        (a, i) => nearest({ a, b: f.ps[(i + 1) % f.ps.length] }, c).d,
      ),
    )
    f.center =
      inRoom(f, c) && !f.holes.length && clearance >= p.distance * 0.83
        ? c
        : p.slice(0, 2)
    return f
  })
}
export function wall(a, b, holes = []) {
  return {
    a,
    b,
    id: uid(),
    holes: holes.map(([type, x, w, flip = false, reverse = false]) => ({
      id: uid(),
      type,
      x,
      w,
      flip,
      reverse,
    })),
  }
}
export function fits(w, h) {
  return (
    h.w >= 200 &&
    h.x - h.w / 2 >= 30 &&
    h.x + h.w / 2 <= length(w) - 30 &&
    w.holes.every(
      (u) => u.id === h.id || Math.abs(h.x - u.x) >= (h.w + u.w) / 2 + 30,
    )
  )
}
export function rectangle(x, y, w, h) {
  const p = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]
  return p.map((a, i) => wall(a, p[(i + 1) % 4]))
}
export function base() {
  return {
    name: '未命名项目',
    walls: [],
    rooms: [],
    height: 2800,
    thick: 160,
    confirmed: false,
    items: [],
    assets: [],
    draft: blank(),
  }
}
export function blank() {
  return { name: '未命名作品', points: [], edges: [], faces: [] }
}
export function sample() {
  let d = base()
  d.name = '向阳居'
  d.walls = [
    wall(
      [0, 0],
      [11200, 0],
      [
        ['window', 2100, 2300],
        ['window', 6200, 2100],
        ['window', 9800, 1250],
      ],
    ),
    wall(
      [11200, 0],
      [11200, 8500],
      [
        ['window', 4900, 1450],
        ['door', 7520, 1000, false, true],
      ],
    ),
    wall([0, 8500], [11200, 8500], [['window', 4100, 6800]]),
    wall(
      [0, 0],
      [0, 8500],
      [
        ['window', 1900, 1450],
        ['window', 5550, 2000],
      ],
    ),
    wall([4200, 0], [4200, 3600]),
    wall([8200, 0], [8200, 6400]),
    wall(
      [0, 3600],
      [11200, 3600],
      [
        ['door', 3450, 900, true, true],
        ['door', 4960, 900, true],
        ['door', 8990, 850, true],
      ],
    ),
    wall([8200, 6400], [11200, 6400], [['door', 950, 950, true]]),
    wall([0, 7300], [8200, 7300], [['door', 4040, 2200, true]]),
    wall([8200, 7300], [8200, 8500]),
  ]
  d.rooms = [
    ['客餐厅', 0, 3800, 5450],
    ['主卧', 1, 2000, 1800],
    ['次卧', 2, 6100, 1800],
    ['厨房', 3, 9650, 5000],
    ['卫生间', 4, 9700, 1700],
    ['阳台', 5, 4050, 7900],
  ].map(([name, color, x, y]) => ({ name, color, p: [x, y] }))
  return d
}
// Remember exact boundaries only within this project session.
const roomHistory = new WeakMap()
function boundaryKey(f) {
  const ring = (ps) =>
    ps
      .map((p) => p.map((v) => Math.round(v * 100)).join(','))
      .map((a, i, points) =>
        [a, points[(i + 1) % points.length]].sort().join('/'),
      )
      .sort()
      .join(';')
  return [ring(f.ps), ...f.holes.map(ring).sort()].join('|')
}
export function roomsFor(d) {
  const memory = roomHistory.get(d) ?? { current: [], missing: new Map() }
  roomHistory.set(d, memory)
  memory.current.forEach((key, i) => {
    if (d.rooms[i]) memory.missing.set(key, d.rooms[i])
  })
  let rs = regions(d.walls),
    mapped = []
  for (const meta of d.rooms) {
    let f = rs.find((f) => !f.meta && inRoom(f, meta.p))
    if (f) {
      f.meta = meta
      mapped.push(f)
    }
  }
  for (const f of rs)
    if (!f.meta) {
      const previous = memory.missing.get(boundaryKey(f))
      if (previous && !mapped.some((r) => r.meta.name === previous.name)) {
        f.meta = previous
        mapped.push(f)
      }
    }
  let number = 1
  for (let f of rs)
    if (!f.meta) {
      while (d.rooms.some((m) => m.name === '房间 ' + number)) number++
      f.meta = {
        name: '房间 ' + number++,
        color: mapped.length % 6,
        p: f.center,
      }
      mapped.push(f)
    }
  memory.current = mapped.map(boundaryKey)
  for (const k of memory.current) memory.missing.delete(k)
  while (memory.missing.size > 100)
    memory.missing.delete(memory.missing.keys().next().value)
  d.rooms = mapped.map((f) => ({ ...f.meta, p: f.center }))
  return mapped
}

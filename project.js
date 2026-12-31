import { finishes, settings } from './presentation.js'
import { base, fits, length, roomsFor, sample } from './geometry.js'
import { validParts } from './studio/parts.js'
import { validCurves } from './studio/curves.js'

export const key = 'roomdraft.v1'
export const projectLimit = 64_000_000
export const wallLimit = 800
export const recoveryLimit = 1000
export function fitsBackup(raw) {
  return (
    raw.length <= projectLimit &&
    (raw.length <= projectLimit / 3 || new Blob([raw]).size <= projectLimit)
  )
}

// Never serialize the fallback over a failed read. Keep the exact input for
// recovery, including whitespace, and avoid rewriting old projects on load.
export function loadProject(storage) {
  let raw
  try {
    raw = storage.getItem(key)
    if (raw !== null) {
      const data = read(JSON.parse(raw))
      const rooms = roomsFor(data)
      return { data, rooms }
    }
  } catch {
    let backedUp = false
    if (typeof raw === 'string') {
      try {
        const target = key + '.recovery.' + Date.now()
        if (storage.getItem(target) === null) {
          storage.setItem(target, raw)
          backedUp = storage.getItem(target) === raw
        }
      } catch {
        /* The primary entry remains untouched. */
      }
    }
    const data = sample()
    return { data, rooms: roomsFor(data), locked: true, backedUp }
  }
  return { data: base(), rooms: [], fresh: true }
}

export function read(v) {
  const coords = (p, n) =>
    Array.isArray(p) &&
    p.length === n &&
    p.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e6)
  function ensure(test) {
    if (!test) throw Error('invalid')
  }
  ensure(
    v &&
      typeof v.name === 'string' &&
      v.walls.length <= recoveryLimit &&
      Number.isFinite(v.height) &&
      Number.isFinite(v.thick) &&
      v.height >= 2200 &&
      v.height <= 8000 &&
      v.thick >= 50 &&
      v.thick <= 600,
  )
  v.walls.forEach((w) => {
    ensure(
      coords(w.a, 2) &&
        coords(w.b, 2) &&
        length(w) > 0 &&
        /^[a-z0-9]+$/.test(w.id),
    )
    w.holes.forEach((h) =>
      ensure(
        ['window', 'door'].includes(h.type) &&
          Number.isFinite(h.x) &&
          Number.isFinite(h.w) &&
          fits(w, h) &&
          /^[a-z0-9]+$/.test(h.id),
      ),
    )
  })
  v.rooms.forEach((r) =>
    ensure(
      coords(r.p, 2) &&
        Number.isInteger(r.color) &&
        r.color >= 0 &&
        r.color < 8 &&
        typeof r.name === 'string',
    ),
  )
  for (let a of [...v.assets, v.draft]) {
    ensure(
      typeof a.name === 'string' &&
        a.points.length <= 20000 &&
        (!a.id || /^[a-z0-9]+$/.test(a.id)),
    )
    a.points.forEach((p) => ensure(coords(p, 3)))
    const valid = (k) => Number.isInteger(k) && a.points[k]
    a.edges.forEach((e) => ensure(e.length === 2 && e.every(valid)))
    ensure(
      [undefined, 1, 2, 3].includes(a.version) &&
        validCurves(a) &&
        validParts(a),
    )
    a.faces.forEach((f) =>
      ensure(
        (f.sweep ? f.ids.length === 0 : f.ids.length >= (f.sides ? 1 : 3)) &&
          f.ids.every(valid) &&
          (f.corners === undefined ||
            (Array.isArray(f.corners) &&
              f.corners.length >= 3 &&
              f.corners.every((k) => valid(k) && f.ids.includes(k)))) &&
          /^#[a-fA-F0-9]{6}$/.test(f.color),
      ),
    )
  }
  const color = (value) =>
    typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value)
  const range = (x, max) =>
    x === undefined || (Number.isFinite(x) && x >= 0 && x <= max)
  const models = new Set(v.assets.map((a) => a.id))
  function layout(data) {
    ensure(Array.isArray(data.items))
    if (data.style !== undefined) {
      const s = data.style
      ensure(
        s &&
          typeof s === 'object' &&
          !Array.isArray(s) &&
          (s.preset === undefined ||
            (typeof s.preset === 'string' &&
              Object.hasOwn(settings, s.preset))) &&
          [undefined, 'auto', 'wood', 'tile', 'plain'].includes(s.floor) &&
          [s.wall, s.ground, s.background].every(
            (x) => x === undefined || color(x),
          ) &&
          range(s.fill, 6) &&
          range(s.key, 8) &&
          (s.shadows === undefined || typeof s.shadows === 'boolean'),
      )
    }
    data.items.forEach((i) =>
      ensure(
        models.has(i.asset) &&
          (i.finish === undefined ||
            (typeof i.finish === 'string' &&
              Object.hasOwn(finishes, i.finish))) &&
          (i.tint === undefined || color(i.tint)) &&
          coords(i.pos, 3) &&
          Number.isFinite(i.angle) &&
          (i.scale === undefined ||
            (Number.isFinite(i.scale) && i.scale >= 0.01 && i.scale <= 10)) &&
          /^[a-z0-9]+$/.test(i.id),
      ),
    )
  }
  for (const scene of v.freeScene === undefined ? [v] : [v, v.freeScene]) {
    layout(scene)
    if (scene.compare !== undefined) layout(scene.compare)
    if (scene.views !== undefined)
      ensure(
        Array.isArray(scene.views) &&
          scene.views.length <= 8 &&
          scene.views.every(
            (p) =>
              p &&
              coords(p.position, 3) &&
              coords(p.target, 3) &&
              Number.isFinite(p.yaw) &&
              Number.isFinite(p.pitch) &&
              typeof p.walk === 'boolean' &&
              typeof p.cut === 'boolean',
          ),
      )
  }
  return v
}

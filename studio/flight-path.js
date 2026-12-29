import { Vector3 } from 'three'

const EPS = 1e-7
const sessions = new WeakMap()
const vec = (p) => new Vector3(...p)

// The route keeps the original destinations, not a new point on every
// rewind frame. Only the current partial span may have an interpolated tip.
export class FlightPath {
  static open(stroke) {
    const saved = sessions.get(stroke)
    if (
      saved &&
      saved.tip === stroke.samples.at(-1) &&
      saved.count === stroke.samples.length
    )
      return saved
    const path = new FlightPath(stroke)
    // Continuing in the ordinary view invalidates the old redo branch.
    // Keep checkpoints that still lie on the identical, unedited prefix.
    if (saved) {
      let common = -1
      while (
        common + 1 < Math.min(saved.count, path.count) &&
        saved.route[common + 1]?.p === path.route[common + 1].p
      )
        common++
      if (common >= 0)
        path.marks = saved.marks.filter(
          (m) => m.at <= path.route[common].at + EPS,
        )
    }
    sessions.set(stroke, path)
    return path
  }
  constructor(stroke) {
    this.stroke = stroke
    this.marks = []
    this.route = []
    this.length = 0
    this.version = 0
    stroke.samples.forEach((p, i) => this.record(p, i))
  }
  record(p, i) {
    const previous = this.route[i - 1]
    if (previous) this.length += vec(p).distanceTo(vec(previous.p))
    this.route[i] = {
      p,
      at: this.length,
      pixel: this.stroke.pixelLengths[i],
      pinned: this.stroke.pinned.has(i),
      maxY: Math.max(previous?.maxY ?? -Infinity, p[1]),
    }
    this.tip = p
    this.count = i + 1
    this.version++
  }
  get remaining() {
    return this.route.at(-1).at - this.length
  }
  get activeMarks() {
    return this.marks.filter((m) => m.at <= this.length + EPS)
  }
  append(p, pixel) {
    const s = this.stroke,
      n = s.samples.length
    if (!s.append(p, pixel)) return false
    if (s.samples.length === n) return true
    if (this.remaining > EPS) {
      this.route.length = n - 1
      this.length = this.route.at(-1)?.at ?? 0
      this.record(s.samples[n - 1], n - 1)
      this.marks = this.activeMarks
    }
    this.record(s.samples[n], n)
    return true
  }
  mark(orientation, cursor) {
    const existing = this.marks.findIndex(
      (m) => Math.abs(m.at - this.length) < EPS,
    )
    const mark = {
      at: this.length,
      point: this.tip,
      orientation: orientation.clone(),
      step: cursor.step,
      speed: cursor.speed,
      mode: cursor.mode,
    }
    if (existing >= 0) this.marks[existing] = mark
    else {
      this.marks.push(mark)
      this.marks.sort((a, b) => a.at - b.at)
    }
    this.version++
  }
  removeMark() {
    const mark = this.activeMarks.at(-1)
    if (!mark) return false
    this.marks.splice(this.marks.indexOf(mark), 1)
    this.version++
    return true
  }
  seek(distance) {
    const r = this.route,
      s = this.stroke
    const at = Math.min(r.at(-1).at, Math.max(0, distance))
    let lo = 0,
      hi = r.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (r[mid].at < at - EPS) lo = mid + 1
      else hi = mid
    }
    const i = lo
    // Replace the old fractional endpoint and any restored destinations.
    const from = Math.min(s.samples.length - 1, i)
    for (let k = from; k < s.samples.length; k++) s.pinned.delete(k)
    s.samples.length = s.pixelLengths.length = from
    for (let k = from; k <= i; k++) {
      s.samples.push(r[k].p)
      s.pixelLengths.push(r[k].pixel)
      if (r[k].pinned) s.pinned.add(k)
    }
    this.length = r[i].at
    if (i && at < r[i].at - EPS) {
      const a = r[i - 1],
        b = r[i]
      s.samples[i] = vec(a.p)
        .lerp(vec(b.p), (at - a.at) / (b.at - a.at))
        .toArray()
      s.pinned.delete(i)
      this.length = at
    }
    this.tip = s.samples[i]
    this.count = i + 1
    this.version++
  }
  stats() {
    const last = this.activeMarks.at(-1)
    return {
      length: this.length,
      chord: vec(this.tip).distanceTo(vec(this.route[0].p)),
      segment: this.length - (last?.at ?? 0),
      height: Math.max(
        this.tip[1],
        this.route[this.count - 2]?.maxY ?? -Infinity,
      ),
    }
  }
}

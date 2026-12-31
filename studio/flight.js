import { Vector3, Quaternion, MathUtils } from 'three'
import { FlightPath } from './flight-path.js'
import { advance } from './flight-nav.js'
import { MAX_SAMPLES } from './brushes/freehand.js'
import { LIMIT, PRECISION } from './anchor.js'

export const turns = { 1: [0.1, 5], 2: [1, 30], 3: [5, 90] }
const axes = {
  q: [0, 0, 1],
  e: [0, 0, -1],
  w: [1, 0],
  s: [-1, 0],
  a: [0, 1],
  d: [0, -1],
}

// All rotation is relative to the eye. The orientation never depends on
// the direction of the span being removed, even at a vertical tangent.
export class Flight {
  constructor(cursor, stroke, orientation, pixel, settings, warning) {
    this.cursor = cursor
    this.stroke = stroke
    this.orientation = orientation.clone()
    this.pixel = pixel
    this.settings = settings
    this.warning = warning
    this.keys = new Map()
    this.last = 0
    this.heading = 0
    this.entry = orientation.clone()
    this.path = FlightPath.open(stroke)
    this.target = null
    this.velocity = 0
    this.constraint = ''
    this.contacts = []
    this.radius = 0
    this.rear = false
    settings.brake ??= 'slow'
  }
  forward() {
    return new Vector3(0, 0, -1).applyQuaternion(this.orientation)
  }
  constrain(mode) {
    this.target = null
    this.radius = 0
    this.constraint = mode
    if (!mode) return
    const d = this.forward()
    const axis = 'XYZ'.indexOf(mode.at(-1))
    if (mode.startsWith('p')) {
      d.setComponent(axis, 0)
      if (d.lengthSq() < 1e-12) d.setComponent((axis + 1) % 3, 1)
    } else d.set(0, 0, 0).setComponent(axis, mode.startsWith('-') ? -1 : 1)
    this.orientation
      .premultiply(
        new Quaternion().setFromUnitVectors(this.forward(), d.normalize()),
      )
      .normalize()
  }
  pin() {
    const i = this.stroke.samples.length - 1
    this.stroke.pinned.add(i)
    const r = this.path.route[i]
    if (r.p === this.path.tip) r.pinned = true
    this.path.version++
  }
  appendStep(p) {
    const start = this.stroke.tip
    const hits = this.crossings?.scan(start, p, this.stroke.samples) ?? []
    const pause = this.settings.pauseOnCrossing && hits.length > 0
    const end = pause ? hits[0] : p
    if (!this.cursor.locate(end) || !this.path.append(end, this.pixel)) {
      this.cursor.locate(start)
      this.keys.delete('enter')
      this.warning('已到绘制范围或采样上限，请回撤或完成曲线')
      return null
    }
    if (hits.length) {
      const until = performance.now() + 1000
      for (const point of pause ? [end] : hits.slice(-32))
        this.contacts.push({ point, until, paused: !!pause })
      if (this.contacts.length > 32)
        this.contacts.splice(0, this.contacts.length - 32)
    }
    this.pausedAtCrossing = !!pause
    if (pause) {
      this.keys.delete('enter')
      this.target = null
      this.pin()
      return start.distanceTo(end) / start.distanceTo(p)
    }
    return 1
  }
  bend(distance) {
    const n = Math.ceil(Math.abs(distance / this.radius) / (Math.PI / 90))
    if (n + this.stroke.samples.length > MAX_SAMPLES) {
      this.warning('圆弧采样超限，请缩短距离')
      this.keys.delete('enter')
      return false
    }
    const angle = distance / this.radius / n
    const chord = 2 * this.radius * Math.sin(angle / 2)
    const half = new Quaternion().setFromAxisAngle(
      new Vector3(0, 1, 0),
      angle / 2,
    )
    for (let i = 0; i < n; i++) {
      const dir = new Vector3(0, 0, -1)
        .applyQuaternion(half)
        .applyQuaternion(this.orientation)
      const p = this.stroke.tip.addScaledVector(dir, chord)
      const fraction = this.appendStep(p)
      if (fraction === null) return false
      this.pin()
      if (fraction < 1)
        half.setFromAxisAngle(new Vector3(0, 1, 0), (angle * fraction) / 2)
      this.orientation.multiply(half).multiply(half).normalize()
      if (this.pausedAtCrossing) return true
    }
    return true
  }
  rotate(x, y, degrees) {
    if (!x && !y) return
    this.updateHeading()
    this.target = null
    if (this.constraint) {
      if (this.constraint.startsWith('p')) {
        const normal = new Vector3().setComponent(
          'XYZ'.indexOf(this.constraint[1]),
          1,
        )
        this.orientation
          .premultiply(
            new Quaternion().setFromAxisAngle(
              normal,
              Math.sign(y || x) * MathUtils.degToRad(degrees),
            ),
          )
          .normalize()
      }
      return
    }
    const axis = new Vector3(x, y, 0).normalize()
    this.orientation
      .multiply(
        new Quaternion().setFromAxisAngle(axis, MathUtils.degToRad(degrees)),
      )
      .normalize()
  }
  updateHeading(d = this.forward()) {
    if (Math.hypot(d.x, d.z) > 1e-8) this.heading = Math.atan2(d.x, -d.z)
  }
  rollAngle() {
    const d = this.forward()
    this.updateHeading(d)
    const right = new Vector3(Math.cos(this.heading), 0, Math.sin(this.heading))
    const up = right.clone().cross(d).normalize()
    const local = new Vector3(1, 0, 0).applyQuaternion(this.orientation)
    return (Math.atan2(local.dot(up), local.dot(right)) * 180) / Math.PI
  }
  roll(degrees) {
    this.orientation
      .multiply(
        new Quaternion().setFromAxisAngle(
          new Vector3(0, 0, 1),
          MathUtils.degToRad(degrees),
        ),
      )
      .normalize()
  }
  levelRoll() {
    this.roll(-this.rollAngle())
  }
  angles() {
    const d = this.forward()
    return [
      MathUtils.radToDeg(Math.atan2(d.x, -d.z)),
      MathUtils.radToDeg(Math.asin(MathUtils.clamp(d.y, -1, 1))),
    ]
  }
  setAngles(yaw, pitch, roll = this.rollAngle()) {
    this.heading = MathUtils.degToRad(yaw)
    this.constrain('')
    this.target = null
    this.orientation.setFromAxisAngle(
      new Vector3(0, 1, 0),
      -MathUtils.degToRad(yaw),
    )
    this.orientation.multiply(
      new Quaternion().setFromAxisAngle(
        new Vector3(1, 0, 0),
        MathUtils.degToRad(pitch),
      ),
    )
    this.roll(roll)
  }
  home(entry) {
    this.constrain('')
    this.target = null
    if (entry) this.orientation.copy(this.entry)
    else this.setAngles(this.angles()[0], 0, 0)
  }
  lock(hit) {
    if (!hit) return false
    if (!this.aim(hit.point)) return false
    this.target = { point: hit.point.clone(), label: hit.label }
    return true
  }
  aim(point) {
    const delta = point.clone().sub(this.cursor.position)
    if (
      delta.length() <= 1e-6 ||
      point.toArray().some((v) => !Number.isFinite(v) || Math.abs(v) > LIMIT)
    )
      return false
    this.constrain('')
    const to = delta.normalize()
    // A half-turn has no unique axis. Keep local up instead of an arbitrary flip.
    if (this.forward().dot(to) < -0.999999) {
      this.orientation.multiply(
        new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI),
      )
    }
    this.orientation
      .premultiply(new Quaternion().setFromUnitVectors(this.forward(), to))
      .normalize()
    return true
  }
  jump() {
    const mark = this.path.marks.findLast((m) => m.at < this.path.length - 1e-7)
    if (!mark) return false
    this.seek(mark.at)
    if (this.settings.restoreDirection) {
      this.constrain('')
      this.orientation.copy(mark.orientation)
    }
    return true
  }
  seek(length) {
    this.target = null
    this.crossings?.reset()
    this.contacts.length = 0
    this.pausedAtCrossing = false
    this.path.seek(length)
    this.cursor.locate(this.stroke.tip)
    if (this.path.length === 0) this.keys.delete('u')
    if (this.path.remaining === 0) this.keys.delete('i')
  }
  travel(distance, continuous = false) {
    if (distance < 0) {
      this.seek(this.path.length + distance)
      return true
    }
    if (this.radius && distance > 0) return this.bend(distance)
    const target = this.target?.point
    const remaining = target?.distanceTo(this.cursor.position)
    if (target)
      distance = advance(
        distance,
        remaining,
        continuous
          ? this.settings.brake
          : this.settings.brake === 'free'
            ? 'free'
            : 'stop',
      )
    const arrives = target && Math.abs(distance - remaining) < 1e-7
    const p = arrives
      ? target
      : this.stroke.tip.addScaledVector(this.forward(), distance)
    if (this.appendStep(p) === null) return false
    if (this.pausedAtCrossing) return true
    if (target && distance >= remaining - 1e-7) {
      this.target = null
      if (this.settings.brake !== 'free') {
        this.keys.delete('enter')
        this.warning('已精确停靠')
      }
    }
    return true
  }
  move(k, distance, dt = 0) {
    const before = this.path.length
    if (k === 'i') this.seek(before + distance)
    else this.travel(k === 'u' ? -distance : distance, dt > 0)
    this.velocity =
      dt && this.keys.has(k) ? Math.abs(this.path.length - before) / dt : 0
  }
  precision(n) {
    if (!PRECISION[n]) return
    this.cursor.precision(n)
    ;[this.settings.angle, this.settings.rate] = turns[n]
  }
  clear() {
    this.rear = false
    this.keys.clear()
    this.velocity = 0
  }
  down(k, now) {
    if (this.keys.has(k)) return
    this.tick(now)
    if (!axes[k]) for (const key of ['u', 'i', 'enter']) this.keys.delete(key)
    this.keys.set(k, now + 250)
    if (axes[k]?.[2])
      this.roll(axes[k][2] * (this.settings.rollAngle ?? this.settings.angle))
    else if (axes[k]) this.rotate(...axes[k], this.settings.angle)
    else this.move(k, this.cursor.step)
  }
  up(k, now) {
    this.tick(now)
    this.keys.delete(k)
    if (!axes[k]) this.velocity = 0
  }
  steer(x, y, z, dt) {
    const angle = this.settings.rate * dt
    const roll = z * (this.settings.rollRate ?? this.settings.rate) * dt
    if (!roll || this.constraint || (!x && !y)) {
      this.rotate(x, y, angle)
      if (roll) this.roll(roll)
      return
    }
    this.updateHeading()
    this.target = null
    const axis = new Vector3(x, y, 0).normalize().multiplyScalar(angle)
    axis.z = roll
    const degrees = axis.length()
    this.orientation
      .multiply(
        new Quaternion().setFromAxisAngle(
          axis.normalize(),
          MathUtils.degToRad(degrees),
        ),
      )
      .normalize()
  }
  tick(now) {
    // Integrate separately at every key's hold threshold. Split slow frames
    // for steering so a long frame doesn't cut across a bend.
    let t = this.last
    this.last = now
    while (this.keys.size && t < now) {
      let end = now,
        x = 0,
        y = 0,
        z = 0,
        move = 0
      for (const [k, start] of this.keys) {
        if (start > t) {
          end = Math.min(start, end)
          continue
        }
        if (axes[k]) {
          x += axes[k][0]
          y += axes[k][1]
          z += axes[k][2] || 0
        } else move = k
      }
      if (move === 'enter' && (x || y)) end = Math.min(end, t + 1000 / 60)
      const dt = (end - t) / 1000
      this.steer(x, y, z, dt / 2)
      if (move) this.move(move, this.cursor.speed * dt, dt)
      this.steer(x, y, z, dt / 2)
      t = end
    }
  }
}

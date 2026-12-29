import { Vector3, Quaternion, MathUtils } from 'three'
import { FlightPath } from './flight-path.js'
import { advance } from './flight-nav.js'
import { LIMIT, PRECISION } from './anchor.js'

export const turns = { 1: [0.1, 5], 2: [1, 30], 3: [5, 90] }
const axes = { w: [1, 0], s: [-1, 0], a: [0, 1], d: [0, -1] }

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
    this.entry = orientation.clone()
    this.path = FlightPath.open(stroke)
    this.target = null
    this.velocity = 0
    settings.brake ??= 'slow'
  }
  forward() {
    return new Vector3(0, 0, -1).applyQuaternion(this.orientation)
  }
  rotate(x, y, degrees) {
    if (!x && !y) return
    this.target = null
    const axis = new Vector3(x, y, 0).normalize()
    this.orientation
      .multiply(
        new Quaternion().setFromAxisAngle(axis, MathUtils.degToRad(degrees)),
      )
      .normalize()
  }
  angles() {
    const d = this.forward()
    return [
      MathUtils.radToDeg(Math.atan2(d.x, -d.z)),
      MathUtils.radToDeg(Math.asin(MathUtils.clamp(d.y, -1, 1))),
    ]
  }
  setAngles(yaw, pitch) {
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
  }
  home(entry) {
    this.target = null
    if (entry) this.orientation.copy(this.entry)
    else this.setAngles(this.angles()[0], 0)
  }
  lock(hit) {
    if (!hit) return false
    const delta = hit.point.clone().sub(this.cursor.position)
    if (
      delta.length() <= 1e-6 ||
      hit.point
        .toArray()
        .some((v) => !Number.isFinite(v) || Math.abs(v) > LIMIT)
    )
      return false
    this.orientation
      .premultiply(
        new Quaternion().setFromUnitVectors(this.forward(), delta.normalize()),
      )
      .normalize()
    this.target = { point: hit.point.clone(), label: hit.label }
    return true
  }
  jump() {
    const mark = this.path.marks.findLast((m) => m.at < this.path.length - 1e-7)
    if (!mark) return false
    this.seek(mark.at)
    if (this.settings.restoreDirection) this.orientation.copy(mark.orientation)
    return true
  }
  seek(length) {
    this.target = null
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
    if (!this.cursor.locate(p) || !this.path.append(p, this.pixel)) {
      this.cursor.locate(this.stroke.tip)
      this.keys.delete('enter')
      this.warning('已到绘制范围或采样上限，请回撤或完成曲线')
      return false
    }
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
    this.keys.clear()
    this.velocity = 0
  }
  down(k, now) {
    if (this.keys.has(k)) return
    this.tick(now)
    if (!axes[k]) for (const key of ['u', 'i', 'enter']) this.keys.delete(key)
    this.keys.set(k, now + 250)
    if (axes[k]) this.rotate(...axes[k], this.settings.angle)
    else this.move(k, this.cursor.step)
  }
  up(k, now) {
    this.tick(now)
    this.keys.delete(k)
    if (!axes[k]) this.velocity = 0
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
        move = 0
      for (const [k, start] of this.keys) {
        if (start > t) {
          end = Math.min(start, end)
          continue
        }
        if (axes[k]) {
          x += axes[k][0]
          y += axes[k][1]
        } else move = k
      }
      if (move === 'enter' && (x || y)) end = Math.min(end, t + 1000 / 60)
      const dt = (end - t) / 1000
      this.rotate(x, y, (this.settings.rate * dt) / 2)
      if (move) this.move(move, this.cursor.speed * dt, dt)
      this.rotate(x, y, (this.settings.rate * dt) / 2)
      t = end
    }
  }
}

import { Vector3, Quaternion, MathUtils } from 'three'
import { rewindStroke } from './rewind.js'
import { PRECISION } from './anchor.js'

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
  }
  forward() {
    return new Vector3(0, 0, -1).applyQuaternion(this.orientation)
  }
  rotate(x, y, degrees) {
    if (!x && !y) return
    const axis = new Vector3(x, y, 0).normalize()
    this.orientation
      .multiply(
        new Quaternion().setFromAxisAngle(axis, MathUtils.degToRad(degrees)),
      )
      .normalize()
  }
  travel(distance) {
    if (distance < 0) {
      rewindStroke(this.stroke, -distance, 'mm')
      this.cursor.locate(this.stroke.tip)
      if (this.stroke.samples.length === 1) this.keys.delete('u')
      return
    }
    const p = this.stroke.tip.addScaledVector(this.forward(), distance)
    if (!this.cursor.locate(p) || !this.stroke.append(p, this.pixel)) {
      this.cursor.locate(this.stroke.tip)
      this.keys.delete('enter')
      this.warning('已到绘制范围或采样上限，请回撤或完成曲线')
    }
  }
  precision(n) {
    if (!PRECISION[n]) return
    this.cursor.precision(n)
    ;[this.settings.angle, this.settings.rate] = turns[n]
  }
  clear() {
    this.keys.clear()
  }
  down(k, now) {
    if (this.keys.has(k)) return
    this.tick(now)
    if (k === 'u' || k === 'enter') this.keys.delete(k === 'u' ? 'enter' : 'u')
    this.keys.set(k, now + 250)
    if (axes[k]) this.rotate(...axes[k], this.settings.angle)
    else this.travel((k === 'u' ? -1 : 1) * this.cursor.step)
  }
  up(k, now) {
    this.tick(now)
    this.keys.delete(k)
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
        } else move = k === 'u' ? -1 : 1
      }
      if (move > 0 && (x || y)) end = Math.min(end, t + 1000 / 60)
      const dt = (end - t) / 1000
      this.rotate(x, y, (this.settings.rate * dt) / 2)
      if (move) this.travel(move * this.cursor.speed * dt)
      this.rotate(x, y, (this.settings.rate * dt) / 2)
      t = end
    }
  }
}

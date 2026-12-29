import { Vector3 } from 'three'

// Each destination sample owns the millimetres per CSS pixel of its incoming span.
export function rewindStroke(stroke, pixels, unit = 'px') {
  if (!stroke.active || !(pixels > 0) || !Number.isFinite(pixels)) return
  stroke.pending = null
  const { samples, pixelLengths, pinned } = stroke
  while (pixels > 0 && samples.length > 1) {
    const i = samples.length - 1
    const tip = new Vector3(...samples[i]),
      prev = new Vector3(...samples[i - 1])
    const cost = tip.distanceTo(prev) / (unit === 'mm' ? 1 : pixelLengths[i])
    if (cost > pixels + 1e-10) {
      samples[i] = tip.lerp(prev, pixels / cost).toArray()
      break
    }
    pixels -= cost
    samples.pop()
    pixelLengths.pop()
    pinned.delete(i)
  }
}

// Integrate the full hold interval so a frame spanning a speed threshold
// charges each portion at its own rate.
export function holdDistance(ms, rates) {
  return (
    (Math.max(0, Math.min(ms, 800) - 250) * rates[0] +
      Math.max(0, Math.min(ms, 2000) - 800) * rates[1] +
      Math.max(0, ms - 2000) * rates[2]) /
    1000
  )
}
export class Rewind {
  constructor(move) {
    this.move = move
    this.rates = [40, 100, 200]
    this.stop()
  }
  get active() {
    return this.start !== null
  }
  down(now) {
    if (this.active) return
    this.start = now
    this.distance = 0
    if (!this.move(1)) this.stop()
  }
  tick(now) {
    if (!this.active) return
    const total = holdDistance(now - this.start, this.rates)
    if (total <= this.distance) return
    const delta = total - this.distance
    this.distance = total
    if (!this.move(delta)) this.stop()
  }
  stop() {
    this.start = null
  }
  up(now) {
    this.tick(now)
    this.stop()
  }
}

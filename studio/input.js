// Use elapsed time rather than native key-repeat frequency. Only the first keydown steps.
export function movementKey(event) {
  const byCode = { KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', Space: 'space' }
  return (
    byCode[event.code] ||
    { w: 'w', a: 'a', s: 's', d: 'd', ' ': 'space', spacebar: 'space' }[
      event.key?.toLowerCase()
    ] ||
    null
  )
}

export class AnchorMotion {
  constructor(move, delay = 250) {
    this.move = move
    this.delay = delay
    this.keys = new Set()
    this.shift = false
    this.started = this.last = null
  }
  get active() {
    return this.keys.size > 0
  }
  tick(now) {
    if (!this.active || this.last === null) return
    const elapsed = Math.max(
      0,
      now - Math.max(this.last, this.started + this.delay),
    )
    // Blur and visibility changes clear input. Count slow foreground frames too.
    const seconds = elapsed / 1000
    this.last = now
    if (seconds) this.move(this.keys, this.shift, seconds)
  }
  down(key, shift, now) {
    this.tick(now)
    this.shift = shift
    if (this.keys.has(key)) return false
    if (!this.active) this.started = this.last = now
    this.keys.add(key)
    this.move(this.keys, this.shift, null)
    return true
  }
  up(key, shift, now) {
    this.tick(now)
    this.shift = shift
    this.keys.delete(key)
    if (!this.active) this.started = this.last = null
  }
  setShift(shift, now) {
    this.tick(now)
    this.shift = shift
  }
  clear() {
    this.keys.clear()
    this.shift = false
    this.started = this.last = null
  }
}

// Browser click.detail follows the system double-click interval. Confirm exactly once,
// only if the first click is still valid and the second click is within five CSS px.
export class ConfirmGesture {
  constructor(radius = 5) {
    this.radius = radius
    this.pending = null
  }
  cancel() {
    this.pending = null
  }
  moved(x, y) {
    if (
      this.pending &&
      Math.hypot(x - this.pending.x, y - this.pending.y) > this.radius
    )
      this.cancel()
  }
  click(x, y, detail, locate, confirm) {
    if (
      detail === 2 &&
      this.pending &&
      Math.hypot(x - this.pending.x, y - this.pending.y) <= this.radius
    ) {
      this.cancel()
      confirm()
      return 'confirmed'
    }
    this.cancel()
    if (locate() !== false) this.pending = { x, y }
    return 'positioned'
  }
}

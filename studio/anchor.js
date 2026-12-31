import * as T from 'three'

export const PRECISION = Object.freeze({
  1: { label: '精细', step: 1, speed: 30 },
  2: { label: '常规', step: 10, speed: 200 },
  3: { label: '快速', step: 100, speed: 1000 },
})
export const LIMIT = 60000

export function dockPoint(width, height) {
  return new T.Vector2(
    Math.min(48, width / 2),
    Math.max(height / 2, height - 48),
  )
}

// Mouse coordinates are on a plane through the anchor; keyboard motion is free in 3D.
export function planePoint(camera, target, ndc, plane, position = null) {
  camera.updateMatrixWorld()
  const normal =
    plane === 'view'
      ? camera.getWorldDirection(new T.Vector3())
      : new T.Vector3(
          ...(plane === 'XZ'
            ? [0, 1, 0]
            : plane === 'XY'
              ? [0, 0, 1]
              : [1, 0, 0]),
        )
  const base = position || (plane === 'view' ? target : new T.Vector3())
  const ray = new T.Raycaster()
  ray.setFromCamera(ndc, camera)
  if (Math.abs(normal.dot(ray.ray.direction)) < 1e-8) return null
  const p = ray.ray.intersectPlane(
    new T.Plane().setFromNormalAndCoplanarPoint(normal, base),
    new T.Vector3(),
  )
  return p && p.toArray().every((v) => Math.abs(v) <= LIMIT) ? p : null
}

export function dockWorld(camera, target, width, height) {
  if (width <= 0 || height <= 0) return target.clone()
  const p = dockPoint(width, height)
  return (
    planePoint(
      camera,
      target,
      new T.Vector2((p.x / width) * 2 - 1, 1 - (p.y / height) * 2),
      'view',
    ) || target.clone()
  )
}

export function cameraDirection(camera, keys, shift = false) {
  camera.updateMatrixWorld()
  const direction = new T.Vector3(
    Number(keys.has('d')) - Number(keys.has('a')),
    (keys.has('space') ? (shift ? -1 : 1) : 0) - Number(keys.has('down')),
    Number(keys.has('s')) - Number(keys.has('w')),
  )
  return direction
    .normalize()
    .applyQuaternion(camera.getWorldQuaternion(new T.Quaternion()))
}

export class SpatialAnchor {
  constructor() {
    this.position = null
    this.mode = 2
    this.step = PRECISION[2].step
    this.speed = PRECISION[2].speed
    this.snapTarget = null
  }
  get docked() {
    return this.position === null
  }
  reset() {
    this.position = null
    this.snapTarget = null
  }
  locate(p, snapTarget = null) {
    if (
      !p ||
      !p.toArray().every(Number.isFinite) ||
      p.toArray().some((v) => Math.abs(v) > LIMIT)
    )
      return false
    this.position = p.clone()
    this.snapTarget = snapTarget
    return true
  }
  undock(camera, target, width, height) {
    if (this.docked) this.locate(dockWorld(camera, target, width, height))
    if (this.docked) this.locate(new T.Vector3())
    return this.position.clone()
  }
  move(delta, initial) {
    if (!delta.lengthSq()) return false
    const next = (this.position || initial)
      .clone()
      .add(delta)
      .clampScalar(-LIMIT, LIMIT)
    return this.locate(next)
  }
  precision(mode) {
    const preset = PRECISION[mode]
    if (!preset) return false
    this.mode = +mode
    this.step = preset.step
    this.speed = preset.speed
    return true
  }
  configure(key, value) {
    if (
      !['step', 'speed'].includes(key) ||
      !Number.isFinite(value) ||
      value <= 0 ||
      value > 10000
    )
      return false
    this[key] = value
    return true
  }
}

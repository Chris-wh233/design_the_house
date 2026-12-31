import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'

export const directions = {
  front: ['正', 0, 0, 1],
  back: ['后', 0, 0, -1],
  left: ['左', -1, 0, 0],
  right: ['右', 1, 0, 0],
  top: ['顶', 0, 1, 0],
  bottom: ['底', 0, -1, 0],
  iso: ['等轴测', 1, 1, 1],
}
export function orient(camera, target, id) {
  const [, x, y, z] = directions[id]
  const distance = camera.position.distanceTo(target)
  camera.up.set(0, x || z ? 1 : 0, x || z ? 0 : -y)
  camera.position.set(x, y, z).setLength(distance).add(target)
  camera.lookAt(target)
  camera.updateMatrixWorld()
}

// Match the visible height on the orbit plane, including any wheel zoom.
export function changeProjection(camera, target) {
  const aspect = camera.aspect
  const depth = camera.position.distanceTo(target)
  const half =
    (camera.isPerspectiveCamera ? depth : 1) /
    camera.projectionMatrix.elements[5]
  const next = camera.isPerspectiveCamera
    ? new OrthographicCamera(
        -half * aspect,
        half * aspect,
        half,
        -half,
        1,
        4000000,
      )
    : new PerspectiveCamera(39, aspect, 1, 4000000)
  next.aspect = aspect
  next.up.copy(camera.up)
  next.quaternion.copy(camera.quaternion)
  const distance = next.isOrthographicCamera
    ? 150000
    : half * next.projectionMatrix.elements[5]
  next.position
    .copy(camera.position)
    .sub(target)
    .setLength(distance)
    .add(target)
  next.updateMatrixWorld()
  return next
}

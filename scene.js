import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TrackballControls } from 'three/addons/controls/TrackballControls.js'
import { $, toast } from './ui.js'
export function dispose(g) {
  g.traverse((o) => {
    o.geometry?.dispose()
    for (let mat of [o.material].flat()) {
      mat?.map?.dispose()
      mat?.dispose()
    }
  })
  g.removeFromParent()
}
export function scene(studio = false) {
  let stage = $('#stage'),
    renderer
  try {
    renderer = new T.WebGLRenderer({ antialias: true, alpha: false })
  } catch {
    toast('三维预览需要 WebGL 2，请开启浏览器硬件加速')
    return null
  }
  let canvas = renderer.domElement
  stage.append(canvas)
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const world = new T.Scene()
  let cam = new T.PerspectiveCamera(studio ? 39 : 43, 1, studio ? 1 : 8, 300000)
  world.background = new T.Color(studio ? 0xf2f6f6 : 0xe6ecee)
  world.add(new T.HemisphereLight(0xfffdfa, 0xc6c2ba, 1.96))
  let sun = new T.DirectionalLight(0xfff5df, 1.72)
  sun.position.set(3500, 8000, 5500)
  world.add(sun)
  let ctrl = studio
    ? new TrackballControls(cam, canvas)
    : new OrbitControls(cam, canvas)
  if (studio) {
    ctrl.mouseButtons.LEFT = null
    ctrl.mouseButtons.RIGHT = T.MOUSE.ROTATE
    ctrl.mouseButtons.MIDDLE = T.MOUSE.PAN
    ctrl.staticMoving = true
    ctrl.rotateSpeed = 3
    ctrl.keys = []
  } else {
    ctrl.maxPolarAngle = Math.PI * 0.495
    ctrl.minPolarAngle = 0.03
  }
  ctrl.minDistance = studio ? 80 : 500
  ctrl.maxDistance = 160000
  const panSpeed = ctrl.panSpeed
  function resize() {
    let w = stage.clientWidth,
      h = stage.clientHeight
    renderer.setSize(w, h, false)
    if (studio)
      ctrl.panSpeed = cam.isOrthographicCamera
        ? w / cam.position.distanceTo(ctrl.target)
        : panSpeed
    cam.aspect = w / Math.max(h, 1)
    if (cam.isOrthographicCamera) {
      cam.right = cam.top * cam.aspect
      cam.left = -cam.right
    }
    cam.updateProjectionMatrix()
    ctrl.handleResize?.()
  }
  let ro = new ResizeObserver(resize)
  ro.observe(stage)
  resize()
  let ray = new T.Raycaster()
  function ndc(e) {
    let b = canvas.getBoundingClientRect()
    return new T.Vector2(
      ((e.clientX - b.left) / b.width) * 2 - 1,
      1 - ((e.clientY - b.top) / b.height) * 2,
    )
  }
  function cast(e) {
    cam.updateMatrixWorld()
    ray.setFromCamera(ndc(e), cam)
    return ray
  }
  let s = {
    renderer,
    sun,
    world,
    cam,
    ctrl,
    canvas,
    cast,
    ndc,
    setCamera(next) {
      cam = s.cam = ctrl.object = next
      if (next.isOrthographicCamera) {
        ctrl.minZoom = next.top / 1000000
        ctrl.maxZoom = next.top / 10
      }
      resize()
      ctrl.update()
      cam.updateMatrixWorld()
    },
    zoom(f) {
      if (cam.isOrthographicCamera) {
        cam.zoom = T.MathUtils.clamp(cam.zoom / f, ctrl.minZoom, ctrl.maxZoom)
        cam.updateProjectionMatrix()
        return
      }
      cam.position.sub(ctrl.target).multiplyScalar(f).add(ctrl.target)
    },
    destroy() {
      renderer.setAnimationLoop(null)
      ctrl.dispose()
      ro.disconnect()
      dispose(world)
      sun.shadow.dispose()
      renderer.dispose()
      canvas.remove()
    },
  }
  let time = 0
  renderer.setAnimationLoop((t) => {
    if (ctrl.enabled) ctrl.update()
    s.frame?.(Math.min((t - time) / 1000, 0.055))
    time = t
    renderer.render(world, s.eye ?? cam)
  })
  return s
}
export const unavailable = (app) => {
  setTimeout(() => app.go('plan'), 0)
  return { dispose() {}, action() {}, reset() {}, input() {} }
}

// Fit the eight projected corners inside the usable canvas, including asymmetric rails.
export function frameBox(
  cam,
  ctrl,
  box,
  direction,
  width,
  height,
  margins,
  minimum = 0,
) {
  if (box.isEmpty() || width <= 0 || height <= 0) return
  const center = box.getCenter(new T.Vector3())
  const back = direction.clone().normalize()
  const right = new T.Vector3().crossVectors(cam.up, back).normalize()
  const up = new T.Vector3().crossVectors(back, right)
  const focal = height / (2 * Math.tan(T.MathUtils.degToRad(cam.fov / 2)))
  const [left, rightGap, top, bottom] = margins
  const dx = (left - rightGap) / 2,
    dy = (bottom - top) / 2
  const halfW = Math.max(1, (width - left - rightGap) / 2)
  const halfH = Math.max(1, (height - top - bottom) / 2)
  let distance = Math.max(minimum, ctrl.minDistance)
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z]) {
        const p = new T.Vector3(x, y, z).sub(center)
        const depth = p.dot(back)
        distance = Math.max(
          distance,
          depth + cam.near,
          depth + Math.abs(p.dot(right) * focal + dx * depth) / halfW,
          depth + Math.abs(p.dot(up) * focal + dy * depth) / halfH,
        )
      }
  ctrl.maxDistance = Math.max(ctrl.maxDistance, distance)
  cam.far = Math.max(cam.far, distance + box.getSize(new T.Vector3()).length())
  cam.updateProjectionMatrix()
  ctrl.target
    .copy(center)
    .addScaledVector(right, (-dx * distance) / focal)
    .addScaledVector(up, (-dy * distance) / focal)
  cam.position.copy(ctrl.target).addScaledVector(back, distance)
  cam.lookAt(ctrl.target)
  ctrl.update()
}

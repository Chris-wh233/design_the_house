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
  const world = new T.Scene(),
    cam = new T.PerspectiveCamera(studio ? 39 : 43, 1, studio ? 1 : 8, 300000)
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
  function resize() {
    let w = stage.clientWidth,
      h = stage.clientHeight
    renderer.setSize(w, h, false)
    cam.aspect = w / h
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
    world,
    cam,
    ctrl,
    canvas,
    cast,
    ndc,
    zoom(f) {
      cam.position.sub(ctrl.target).multiplyScalar(f).add(ctrl.target)
    },
    destroy() {
      renderer.setAnimationLoop(null)
      ctrl.dispose()
      ro.disconnect()
      dispose(world)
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

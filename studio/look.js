import { Euler, MathUtils, Quaternion, Raycaster, Vector3 } from 'three'
import { candidatesAt, curveIndex } from './snap.js'
import { toast } from '../ui.js'

export class Look {
  yaw = 0
  pitch = 0
  move(x, y, sensitivity, invert) {
    const step = MathUtils.degToRad(sensitivity)
    this.yaw = (this.yaw - x * step) % (2 * Math.PI)
    this.pitch = MathUtils.clamp(
      this.pitch + (invert ? y : -y) * step,
      -Math.PI / 2,
      Math.PI / 2,
    )
  }
  reset() {
    this.yaw = this.pitch = 0
  }
  apply(eye, orientation, rear) {
    eye.quaternion.copy(orientation)
    if (rear) eye.rotateY(Math.PI)
    else
      eye.quaternion.multiply(
        new Quaternion().setFromEuler(
          new Euler(this.pitch, this.yaw, 0, 'YXZ'),
        ),
      )
  }
}
// Use the same smoothed path as the visible stroke without touching the draft.
export function strokeTargets(stroke) {
  const points = [stroke.samples[0]]
  const curves = []
  if (stroke.samples.length > 1) {
    points.push(stroke.samples.at(-1))
    curves.push({
      type: 'freehand',
      start: 0,
      end: 1,
      samples: stroke.samples,
      smoothing: stroke.smoothing,
      pinned: stroke.pinned,
    })
  }
  const model = { points, edges: [], curves }
  return { model, index: curveIndex(model) }
}

export function flightLook({
  root,
  pilot,
  eye,
  draft,
  index,
  meshes,
  focus,
  dirty,
  stop,
}) {
  const { settings, stroke } = pilot
  const look = new Look()
  const el = (s) => root.querySelector(s)
  const button = el('[data-pointer]'),
    hint = el('.fp-offset'),
    arrow = el('.fp-forward'),
    hover = el('.fp-hover'),
    mark = el('.fp-selected')
  const locked = () => document.pointerLockElement === root
  let pending = false,
    disposed = false,
    ctrl = false,
    cancelled = false,
    selection = null,
    targets = [],
    choice = 0,
    last = null,
    cache,
    version = -1,
    raf
  const listeners = new AbortController()
  function on(node, type, fn) {
    node.addEventListener(type, fn, { signal: listeners.signal })
  }
  function clearHover() {
    targets = []
    choice = 0
    last = null
    hover.hidden = true
    cancelAnimationFrame(raf)
  }
  function sync() {
    pending = false
    button.setAttribute('aria-pressed', String(locked()))
    button.textContent = locked() ? '🔒 Ctrl 解锁鼠标' : '🔓 Ctrl 锁定观察'
    clearHover()
    ctrl = false
    if (locked()) {
      if (cancelled) document.exitPointerLock()
      else focus()
    }
  }
  function failed() {
    if (disposed || !pending) return
    sync()
    toast('无法锁定鼠标，请点击「锁定观察」重试，仍可用键盘控制')
  }
  function toggle() {
    if (locked()) {
      document.exitPointerLock()
      return
    }
    if (pending) return
    focus()
    cancelled = false
    pending = true
    try {
      root
        .requestPointerLock()
        ?.then(() => {
          if ((disposed || cancelled) && locked()) document.exitPointerLock()
        })
        .catch(failed)
    } catch {
      failed()
    }
  }
  function reset() {
    look.reset()
    clearHover()
    dirty()
  }
  function blur() {
    ctrl = false
    cancelled = true
    clearHover()
    if (locked()) document.exitPointerLock()
  }
  on(document, 'pointerlockchange', sync)
  on(document, 'pointerlockerror', failed)
  on(window, 'blur', blur)
  on(document, 'visibilitychange', () => {
    if (document.hidden) blur()
  })
  on(root, 'focusin', () => {
    ctrl = false
  })
  on(root, 'pointerdown', () => {
    ctrl = false
  })
  on(button, 'click', () => {
    toggle()
    focus()
  })
  sync()
  const ray = new Raycaster()
  function project(node, point) {
    if (!point) {
      node.hidden = true
      return
    }
    const q = point.clone().project(eye)
    node.hidden = !(
      Math.abs(q.x) <= 1 &&
      Math.abs(q.y) <= 1 &&
      Math.abs(q.z) <= 1
    )
    if (node.hidden) return
    node.style.left = (1 + q.x) * 50 + '%'
    node.style.top = (1 - q.y) * 50 + '%'
  }
  function pick(e) {
    const { width: w, height: h, left, top } = root.getBoundingClientRect()
    const x = e.clientX - left,
      y = e.clientY - top
    if (last && last.x === x && last.y === y) return
    last = { x, y }
    choice = 0
    if (version !== pilot.path.version) {
      version = pilot.path.version
      cache = strokeTargets(stroke)
    }
    const hits = candidatesAt(draft, eye, w, h, x, y, index)
    for (const hit of candidatesAt(cache.model, eye, w, h, x, y, cache.index)) {
      if (!hits.some((q) => q.position.distanceToSquared(hit.position) < 1e-10))
        hits.push(hit)
    }
    const solids = meshes.filter((m) => m.visible && !m.material.wireframe)
    for (const hit of hits) {
      const delta = hit.position.clone().sub(eye.position)
      ray.far = delta.length() - 0.001
      ray.set(eye.position, delta.normalize())
      hit.hidden = ray.intersectObjects(solids, false).length > 0
    }
    targets = hits.sort(
      (a, b) =>
        Number(a.hidden) - Number(b.hidden) ||
        a.distance - b.distance ||
        a.rank - b.rank ||
        a.depth - b.depth,
    )
    project(hover, targets[choice]?.position)
  }
  on(root, 'mousemove', (e) => {
    if (pilot.rear) return
    if (locked()) {
      look.move(e.movementX, e.movementY, settings.mouseSpeed, settings.invertY)
      dirty()
    } else if (e.target === root) {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => pick(e))
    } else clearHover()
  })
  on(root, 'mouseleave', clearHover)
  on(root, 'click', (e) => {
    if (e.target !== root || locked() || pilot.rear || e.button !== 0) return
    cancelAnimationFrame(raf)
    pick(e)
    selection = targets[choice]?.position.clone() ?? null
    project(mark, selection)
    hover.hidden = true
    focus()
  })
  on(root, 'dblclick', (e) => {
    if (e.target !== root || locked() || pilot.rear || !selection) return
    stop()
    if (pilot.aim(selection)) reset()
    else toast('目标与锚点重合或超出绘制范围')
  })
  function down(e) {
    if (e.key !== 'Control') ctrl = false
    if (e.target.matches('input,select,textarea')) return false
    if (e.key === 'Control') {
      if (!e.repeat)
        ctrl = !e.shiftKey && !e.altKey && !e.metaKey && !pilot.keys.size
      return true
    }
    if (e.key === 'Escape' && (locked() || pending)) {
      cancelled = true
      if (!e.repeat && locked()) document.exitPointerLock()
      return true
    }
    if (e.key === 'Escape' && e.repeat) return true
    if (pilot.rear || e.ctrlKey || e.altKey || e.metaKey) return false
    if (e.key === 'Tab' && !locked() && targets.length > 1) {
      choice =
        (choice + (e.shiftKey ? -1 : 1) + targets.length) % targets.length
      project(hover, targets[choice].position)
      return true
    }
    if (e.code === 'Space' && !e.target.matches('button')) {
      reset()
      return true
    }
    if (e.code === 'KeyF' && selection && !pilot.target) {
      if (!e.repeat) {
        stop()
        if (pilot.lock({ point: selection, label: '选中点' })) reset()
        else toast('目标与锚点重合或超出绘制范围')
      }
      return true
    }
    if (e.code === 'KeyL' && locked()) document.exitPointerLock()
    if (e.key === 'Tab' && locked()) return true
    return false
  }
  function up(e) {
    if (e.key === 'Control') {
      if (ctrl && !document.querySelector('dialog').open) toggle()
      ctrl = false
    }
  }
  function render(dir) {
    clearHover()
    project(mark, selection)
    const p = dir.clone().applyQuaternion(eye.quaternion.clone().invert())
    const angle = MathUtils.radToDeg(Math.acos(MathUtils.clamp(-p.z, -1, 1)))
    hint.hidden = arrow.hidden = angle < 0.001 || pilot.rear
    if (hint.hidden) return
    hint.textContent = '自由观察 · 偏离 ' + angle.toFixed(1) + '° · Space 回正'
    const h = root.clientHeight,
      w = root.clientWidth
    const focal = h / 2 / Math.tan(MathUtils.degToRad(eye.fov / 2))
    let x = p.x * focal,
      y = -p.y * focal
    if (Math.hypot(x, y) < 1e-6) x = w
    const outside =
      p.z >= 0 ||
      Math.abs(x) > -p.z * (w / 2 - 20) ||
      Math.abs(y) > -p.z * (h / 2 - 20)
    const scale = outside
      ? 1 / Math.max(Math.abs(x) / (w / 2 - 20), Math.abs(y) / (h / 2 - 20))
      : 1 / -p.z
    arrow.textContent = outside ? '➤' : ''
    arrow.classList.toggle('edge', outside)
    arrow.style.left = w / 2 + x * scale + 'px'
    arrow.style.top = h / 2 + y * scale + 'px'
    arrow.style.transform =
      'translate(-50%,-50%) rotate(' + Math.atan2(y, x) + 'rad)'
  }
  return {
    look,
    down,
    up,
    render,
    reset,
    toggle,
    dispose() {
      disposed = true
      blur()
      listeners.abort()
    },
  }
}

// Offset in the viewing frame so roll, rear view and free look orbit the tip.
export function followEye(eye, tip, distance) {
  eye.position.copy(tip)
  if (!distance) return
  eye.translateZ(distance)
  eye.translateY(distance * 0.24 * Math.tan(MathUtils.degToRad(eye.fov / 2)))
}

export function zoomFollow(distance, delta) {
  return MathUtils.clamp(
    distance * Math.exp(MathUtils.clamp(delta, -500, 500) * 0.002),
    30,
    10000,
  )
}

import { crossingIndex } from './crossings.js'
import { flightLook, followEye, zoomFollow } from './look.js'
import { Controls, configure } from './bindings.js'
import { helix } from './sweep.js'
import { MAX_SAMPLES } from './brushes/freehand.js'
import { flightPanels, flightTools } from './flight-tools.js'
import { GridHelper, PerspectiveCamera, Vector3, Raycaster } from 'three'
import { icon, toast } from '../ui.js'
import { Flight } from './flight.js'
import { nearestIndex } from './nearest.js'

const signed = (n) => (n >= 0.005 ? '+' : '') + fmt(n)
const fmt = (n) => (Math.abs(n) < 0.005 ? '0.00' : n.toFixed(2))
const axes = ['X', 'Y', 'Z']
const clamp = (n, min, max) => Math.max(min, Math.min(n, max))
const project = {
  X: ([, y, z]) => [-z, -y],
  Y: ([x, , z]) => [x, z],
  Z: ([x, y]) => [x, -y],
}

// Bound the rasterizer's work on dense or self-intersecting paths.
function trace(ctx, path, xy) {
  ctx.beginPath()
  ctx.moveTo(...xy(path[0]))
  for (let i = 1; i < path.length; i++) {
    const [x, y] = xy(path[i])
    ctx.lineTo(x, y)
    if (i % 256 === 0) {
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(x, y)
    }
  }
  ctx.stroke()
}

// Cache an overscanned orthographic image of the committed geometry. Panning
// inside the central half needs only a crop. Never bake in the live stroke.
function mapLayer(m, index) {
  const tile = document.createElement('canvas')
  const ink = tile.getContext('2d', { willReadFrequently: true })
  let cx, cy, previousAxis, previousSpan
  return (ctx, axis, x, y, span, width) => {
    if (
      axis !== previousAxis ||
      span !== previousSpan ||
      tile.width !== 2 * width ||
      Math.max(Math.abs(x - cx), Math.abs(y - cy)) > span / 2
    ) {
      cx = x
      cy = y
      previousAxis = axis
      previousSpan = span
      tile.width = tile.height = 2 * width
      const xy = project[axis],
        s = width / span
      ink.setTransform(s, 0, 0, s, width - cx * s, width - cy * s)
      ink.strokeStyle = '#475960'
      ink.lineWidth = (1.4 / ctx.canvas.clientWidth) * span
      const points = m.points.map(xy)
      for (const [a, b] of m.edges) {
        ink.beginPath()
        ink.moveTo(...points[a])
        ink.lineTo(...points[b])
        ink.stroke()
      }
      for (const { points: path } of index.entries.values())
        trace(ink, path, (p) => xy(p.toArray()))
      ink.fillStyle = '#226e64'
      const r = (1.6 / ctx.canvas.clientWidth) * span
      for (const [u, v] of points)
        if (Math.abs(u - cx) <= span && Math.abs(v - cy) <= span)
          ink.fillRect(u - r, v - r, 2 * r, 2 * r)
    }
    ctx.drawImage(tile, cx - span, cy - span, 2 * span, 2 * span)
  }
}
function miniMap(root, m, index, settings, focus, dirty) {
  const host = root.querySelector('.fp-map'),
    canvas = host.querySelector('canvas')
  const ctx = canvas.getContext('2d'),
    layer = mapLayer(m, index)
  let armed = false
  function setAxis(axis) {
    settings.axis = axis
    for (const el of host.querySelectorAll('[data-axis]'))
      el.setAttribute('aria-pressed', String(el.dataset.axis === axis))
    dirty()
  }
  function resize() {
    const max = Math.min(480, root.clientWidth * 0.48, root.clientHeight * 0.66)
    host.style.width = Math.min(settings.size, max) + 'px'
    dirty()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(root)
  root.addEventListener('pointerdown', (e) => {
    armed = host.contains(e.target)
    host.classList.toggle('armed', armed)
  })
  host.onclick = (e) => {
    const b = e.target.closest('button')
    if (b?.dataset.axis) setAxis(b.dataset.axis)
    if (b?.dataset.resize) {
      settings.size = clamp(settings.size + Number(b.dataset.resize), 160, 480)
      resize()
    }
    focus()
  }
  host.querySelector('output').ondblclick = () => {
    settings.span = 1000
    dirty()
  }
  host.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      if (!armed) return
      settings.span = clamp(
        settings.span * Math.exp(clamp(e.deltaY, -200, 200) * 0.002),
        10,
        240000,
      )
      dirty()
    },
    { passive: false },
  )
  setAxis(settings.axis)
  resize()
  function draw(p, dir, stroke, nearest, path, predicted, eye, contacts) {
    const size = canvas.clientWidth
    if (!size) return
    const ratio = Math.min(2, devicePixelRatio),
      width = Math.round(size * ratio)
    if (canvas.width !== width) canvas.width = canvas.height = width
    ctx.setTransform(width / size, 0, 0, width / size, 0, 0)
    ctx.clearRect(0, 0, size, size)
    const { axis, span } = settings,
      xy = project[axis]
    const [x, y] = xy(p.toArray()),
      s = size / span,
      c = size / 2

    const unit = 10 ** Math.floor(Math.log10(span / 4))
    const tick = [1, 2, 5, 10]
      .map((i) => unit * i)
      .find((t) => s * t >= size * 0.13)
    const bar = host.querySelector('output')
    bar.textContent = tick + ' mm'
    bar.style.setProperty('--bar', tick * s + 'px')
    ctx.save()
    ctx.translate(c, c)
    ctx.save()
    ctx.scale(s, s)
    ctx.translate(-x, -y)
    ctx.beginPath()
    for (
      let i = Math.ceil((x - span / 2) / tick);
      i * tick <= x + span / 2;
      i++
    ) {
      ctx.moveTo(i * tick, y - span / 2)
      ctx.lineTo(i * tick, y + span / 2)
    }
    for (
      let i = Math.ceil((y - span / 2) / tick);
      i * tick <= y + span / 2;
      i++
    ) {
      ctx.moveTo(x - span / 2, i * tick)
      ctx.lineTo(x + span / 2, i * tick)
    }
    ctx.strokeStyle = '#dbe5e4'
    ctx.lineWidth = 1 / s
    ctx.stroke()
    layer(ctx, axis, x, y, span, width)
    ctx.strokeStyle = '#1585d2'
    ctx.lineWidth = 2 / s
    if (stroke.gradient && stroke.samples.length > 1) {
      // Color by progress even when the projected endpoints coincide.
      const last = stroke.samples.length - 1
      const step = Math.ceil(last / 48)
      for (let i = 0; i < last; i += step) {
        const t = i / last
        ctx.strokeStyle =
          'rgb(' +
          Math.round(21 + 221 * t) +
          ', ' +
          Math.round(133 - 43 * t) +
          ', ' +
          Math.round(210 - 174 * t) +
          ')'
        trace(ctx, stroke.samples.slice(i, i + step + 1), xy)
      }
    } else trace(ctx, stroke.samples, xy)
    if (stroke.mirror != null) {
      ctx.strokeStyle = '#b15ad1'
      trace(ctx, stroke.samples, (p) => {
        const q = [...p]
        q[stroke.mirror] *= -1
        return xy(q)
      })
    }
    if (path.remaining) {
      ctx.beginPath()
      ctx.moveTo(...xy(path.tip))
      for (let i = path.count - 1; i < path.route.length; i++) {
        const r = path.route[i]
        if (r.at > path.length) ctx.lineTo(...xy(r.p))
      }
      ctx.strokeStyle = '#80909c'
      ctx.lineWidth = 1.5 / s
      ctx.setLineDash([4 / s, 4 / s])
      ctx.stroke()
      ctx.setLineDash([])
    }
    ctx.restore()
    function dot(a, b, r, color) {
      ctx.beginPath()
      ctx.arc(a, b, r, 0, Math.PI * 2)
      ctx.fillStyle = color
      ctx.fill()
      ctx.strokeStyle = 'white'
      ctx.lineWidth = 1.5
      ctx.stroke()
    }
    const [u, v] = xy(dir.toArray()),
      angle = Math.atan2(v, u)
    const vertical = Math.hypot(u, v) < 0.001
    const [fx, fy] = xy(eye.getWorldDirection(new Vector3()).toArray())
    if (Math.hypot(fx, fy) > 0.001) {
      ctx.save()
      ctx.rotate(Math.atan2(fy, fx))
      ctx.fillStyle = '#f6922833'
      ctx.beginPath()
      ctx.moveTo(0, 0)
      // Project the four frustum corner rays onto the current map plane.
      const half = Math.tan((eye.fov * Math.PI) / 360)
      const angles = [0]
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          const [dx, dy] = xy(
            new Vector3(a * half * eye.aspect, b * half, -1)
              .applyQuaternion(eye.quaternion)
              .toArray(),
          )
          angles.push(Math.atan2(fx * dy - fy * dx, fx * dx + fy * dy))
        }
      const lo = Math.min(...angles),
        hi = Math.max(...angles)
      if (hi - lo < Math.PI) ctx.arc(0, 0, c * 0.68, lo, hi)
      ctx.fill()
      ctx.restore()
    }
    if (!vertical) {
      ctx.save()
      ctx.rotate(angle)
      ctx.fillStyle = '#e27514'
      ctx.beginPath()
      ctx.moveTo(18, 0)
      ctx.lineTo(2, -6)
      ctx.lineTo(2, 6)
      ctx.fill()
      ctx.restore()
    }
    for (const mark of path.activeMarks) {
      const [mx, my] = xy(mark.point)
      dot((mx - x) * s, (my - y) * s, 5, '#8755cb')
    }
    if (!vertical) {
      const distance = Math.min(
        predicted?.distanceTo(p) ?? Infinity,
        span / Math.hypot(u, v),
      )
      ctx.save()
      ctx.rotate(angle)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(distance * s * Math.hypot(u, v), 0)
      ctx.strokeStyle = '#3983bf'
      ctx.setLineDash([4, 3])
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = '#994c08'
      ctx.font = '10px system-ui'
      let lastTick = 0
      for (const mm of [10, 50, 100, 500, 1000]) {
        const at = s * mm * Math.hypot(u, v)
        if (mm > distance || at - lastTick < 26 || at > c - 5) continue
        ctx.fillRect(at, -3, 1, 6)
        ctx.save()
        ctx.translate(at, 0)
        ctx.rotate(-angle)
        ctx.fillText(String(mm), 3, -5)
        ctx.restore()
        lastTick = at
      }
      ctx.restore()
    }
    if (predicted) {
      const [a, b] = xy(predicted.toArray())
      dot((a - x) * s, (b - y) * s, 5, '#00857d')
    }
    const [a, b] = xy(stroke.samples[0])
    dot((a - x) * s, (b - y) * s, 4, '#0b9272')
    if (nearest) {
      const [a, b] = xy(nearest.toArray()),
        dx = (a - x) * s,
        dy = (b - y) * s
      const k = Math.min(
        1,
        (c - 9) / (Math.max(Math.abs(dx), Math.abs(dy)) || 1),
      )
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(dx * k, dy * k)
      ctx.setLineDash([4, 4])
      ctx.strokeStyle = '#d54638'
      ctx.stroke()
      ctx.setLineDash([])
      if (k < 1) {
        ctx.save()
        ctx.translate(dx * k, dy * k)
        ctx.rotate(Math.atan2(dy, dx))
        ctx.fillStyle = '#d54638'
        ctx.beginPath()
        ctx.moveTo(6, 0)
        ctx.lineTo(-6, 5)
        ctx.lineTo(-6, -5)
        ctx.fill()
        ctx.restore()
      } else {
        ctx.beginPath()
        ctx.arc(dx, dy, Math.hypot(dx, dy) < 10 ? 11 : 7, 0, Math.PI * 2)
        ctx.lineWidth = 2.5
        ctx.strokeStyle = '#db4038'
        ctx.stroke()
      }
    }
    dot(0, 0, 6, '#f18a24')
    if (vertical) {
      ctx.fillStyle = 'white'
      ctx.textAlign = 'center'
      ctx.font = 'bold 12px sans-serif'
      ctx.fillText(dir[axis.toLowerCase()] > 0 ? '•' : '×', 0, 4)
    }
    for (const { point } of contacts) {
      const [cx, cy] = xy(point.toArray())
      dot((cx - x) * s, (cy - y) * s, 4, '#08a856')
    }
    ctx.restore()
  }
  return { draw, setAxis, dispose: () => observer.disconnect() }
}

export function flightView({
  s,
  model,
  draft,
  index,
  stroke,
  cursor,
  pixel,
  settings,
  refresh,
  leave,
  overview,
  openSweep,
}) {
  const { canvas, cam, ctrl } = s
  const eye = new PerspectiveCamera(75, cam.aspect, 0.05, 4000000)
  s.eye = eye
  ctrl.enabled = false
  const pilot = new Flight(
    cursor,
    stroke,
    cam.quaternion,
    pixel,
    settings,
    toast,
  )
  pilot.crossings = crossingIndex(draft, index)
  const query = nearestIndex(draft, index)
  const root = document.createElement('div')
  root.className = 'fp'
  root.tabIndex = 0
  root.setAttribute('aria-label', '锚点驾驶')
  const field = (key, label, min, max) =>
    `<label>${label}<input data-param="${key}" type="number" step="any" min="${min}" max="${max}" required></label>`
  root.innerHTML = `
    <button class="fp-switch fp-card" title="Ctrl 解锁后切换视角" data-camera>第三人称</button>
    <div class="fp-tip" hidden><i></i></div>
    <div class="fp-map fp-card" title="正交小地图">
      <canvas aria-label="以锚点为中心的正交小地图"></canvas>
      <div class="fp-axes">${axes.map((a) => '<button data-axis="' + a + '">' + a + '</button>').join('')}</div>
      <output></output><div class="fp-size"><button data-resize="-40" aria-label="缩小地图窗口">${icon('Minus', 15)}</button><button data-resize="40" aria-label="放大地图窗口">${icon('Plus', 15)}</button></div>
    </div>
    <canvas class="fp-compass fp-card" width="140" height="140" aria-label="世界方向罗盘"></canvas>
    <div class="fp-predict"></div>
    <div class="fp-hover" hidden></div><div class="fp-selected" hidden></div>
    <div class="fp-forward" hidden></div><div class="fp-offset" hidden></div>
    <div class="fp-aim"></div><div class="fp-marker" hidden></div>
    <button data-go="help" aria-label="使用帮助" title="使用帮助">${icon('CircleHelp')}</button>
    <section class="fp-near fp-card"><b>最近点</b><strong></strong><div></div><small></small><output hidden data-cross-info></output></section>
    <div class="fp-controls fp-card">
      <div class="fp-primary"><strong>锚点驾驶</strong><button data-exit>退出</button><button class="primary" data-finish>完成</button></div>
      <div class="fp-position"></div>
      <div class="fp-stats"></div>
      <div class="fp-actions">
        <button data-pointer title="单独轻按 Ctrl 切换鼠标锁定"></button>
        ${[1, 2, 3].map((n, i) => '<button data-level="' + n + '">' + n + ' ' + ['精细', '常规', '快速'][i] + '</button>').join('')}
        <button data-overview>全貌</button><button data-advanced aria-expanded="false">高级 ▾</button>
        <button data-settings data-tab="settings">灵敏度</button><button data-cmd="display">正常</button>
      </div>
      <div class="fp-actions" data-extra hidden>
        <button data-tab="coil">螺旋</button><button data-sweep>扫掠</button><button data-tab="assist">辅助</button>
        <button data-tab="precision">精确</button><button data-tab="target">目标</button>
        <button data-tab="track">轨迹</button><button data-bindings>快捷键</button>
      </div>
      ${flightPanels}
      <div class="fp-row" data-sheet="coil" hidden>
      <label>轴向<select data-coil-axis><option>视线</option><option>X</option><option>Y</option><option>Z</option></select></label>
      <label>半径 mm<input data-coil="radius" type="number" min=".1" max="60000" value="50" step="any" required></label>
      <label>螺距 mm / 圈<input data-coil="pitch" type="number" min="-60000" max="60000" value="40" step="any" required></label>
      <label>圈数<input data-coil="turns" type="number" min=".01" max="100" value="3" step="any" required></label>
      <label><input data-left type="checkbox">反向旋转</label><button data-coil-add>从锚点追加</button>
      </div>
      <div class="fp-row" data-sheet="assist" hidden>
      <label>方向<select data-direction><option value="">自由</option>${['X', 'Y', 'Z', '-X', '-Y', '-Z', 'pX', 'pY', 'pZ'].map((v, i) => '<option value="' + v + '">' + ['+X', '+Y', '+Z', '−X', '−Y', '−Z', 'YZ 面', 'XZ 面', 'XY 面'][i] + '</option>').join('')}</select></label>
      <label>半径 mm（正左负右）<input type="number" data-radius value="0" min="-60000" max="60000" step="any" required></label>
      <label>整笔镜像<select data-mirror><option value="">关闭</option><option value="0">YZ 面</option><option value="1">XZ 面</option><option value="2">XY 面</option></select></label>
      ${field('fov', '视场角 °', 30, 120)}
      <label>网格 100 mm<select data-grid><option value="">关闭</option><option>XZ</option><option>XY</option><option>YZ</option><option>三面</option></select></label>
      <label><input type="checkbox" data-gradient>轨迹渐变</label>
      <label><input type="checkbox" data-pause-cross>相交时自动暂停</label>
      <button data-pin>关键点 B</button>
      </div>
      <div class="fp-settings" data-sheet="settings" hidden>
        ${field('angle', '转向 °', 0.01, 180)}${field('rate', '转速 °/s', 0.1, 720)}${field('step', '步长 mm', 0.1, 10000)}${field('speed', '速度 mm/s', 0.1, 10000)}
        ${field('rollAngle', '滚转 °', 0.01, 180)}${field('rollRate', '滚转 °/s', 0.1, 720)}
        <button data-link-roll>跟随转向速度</button>
        ${field('mouseSpeed', '鼠标 °/像素', 0.01, 2)}
        <label><input type="checkbox" data-invert>反转鼠标 Y 轴</label>
        <label><input type="checkbox" data-history>计入当前原始轨迹，排除末端 20 mm</label>
      </div>
</div>`
  canvas.parentElement.append(root)
  document.body.classList.add('flying')
  const el = (q) => root.querySelector(q)
  const focus = () => root.focus({ preventScroll: true })
  settings.fov ??= 75
  settings.mouseSpeed ??= 0.16
  el('[data-pause-cross]').checked = !!settings.pauseOnCrossing
  el('[data-invert]').checked = !!settings.invertY
  el('[data-mirror]').value = stroke.mirror ?? ''
  el('[data-gradient]').checked = !!stroke.gradient
  const grids = ['XZ', 'XY', 'YZ'].map((plane, i) => {
    const grid = new GridHelper(4000, 40, 0x238778, 0x7a969b)
    grid.rotation.x = i === 1 ? Math.PI / 2 : 0
    grid.rotation.z = i === 2 ? Math.PI / 2 : 0
    grid.material.transparent = true
    grid.material.opacity = 0.32
    grid.material.depthWrite = false
    grid.visible = false
    grid.position.fromArray(stroke.samples[0])
    s.world.add(grid)
    return { grid, plane }
  })
  function pin() {
    pilot.pin()
    toast('已标记关键点，平滑时保留位置')
    focus()
  }
  const crossInfo = el('[data-cross-info]'),
    crossDots = []
  function showContacts(p) {
    const hits = pilot.contacts
    crossInfo.hidden = !hits.length
    if (hits.length)
      crossInfo.textContent = hits.at(-1).paused ? '已相交 · 已暂停' : '已相交'
    const aim = el('.fp-aim')
    aim.classList.toggle('crossed', !!hits.length)
    aim.classList.toggle(
      'coincident',
      !following &&
        !!nearest &&
        nearest.distanceTo(p) < 1e-6 &&
        hits.some((h) => h.point.distanceTo(p) < 1e-6),
    )
    tip.classList.toggle(
      'contact',
      following && hits.some((h) => h.point.distanceTo(p) < 1e-6),
    )
    marker.classList.toggle(
      'crossed',
      !!nearest && hits.some((h) => h.point.distanceTo(nearest) < 1e-6),
    )
    for (const dot of crossDots) dot.hidden = true
    let n = 0
    for (const { point } of hits) {
      if (nearest && point.distanceTo(nearest) < 1e-6) continue
      const q = point.clone().project(eye)
      if (!(Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1 && Math.abs(q.z) <= 1))
        continue
      if (!crossDots[n]) {
        const dot = document.createElement('div')
        dot.className = 'fp-crossing'
        root.append(dot)
        crossDots.push(dot)
      }
      const dot = crossDots[n++]
      dot.hidden = false
      dot.style.left = (1 + q.x) * 50 + '%'
      dot.style.top = (1 - q.y) * 50 + '%'
    }
  }
  const info = el('.fp-near'),
    marker = el('.fp-marker')
  const ray = new Raycaster()
  const meshes = model.children.filter((o) => o.isMesh)
  let dirty = true,
    nearest = null,
    history = false
  const map = miniMap(root, draft, index, settings, focus, () => (dirty = true))
  const view = flightLook({
    root,
    pilot,
    eye,
    draft,
    index,
    meshes,
    focus,
    stop,
    dirty: () => (dirty = true),
  })
  const tools = flightTools({
    recenter: view.reset,
    root,
    pilot,
    draft,
    index,
    meshes,
    eye,
    world: s.world,
    focus,
    dirty: () => (dirty = true),
  })
  let rear = false
  let lastVersion = -1,
    lastSpeed = -1
  const last = new Vector3(NaN, 0, 0),
    orientation = eye.quaternion.clone()
  function fields() {
    for (const input of root.querySelectorAll('[data-param]')) {
      const k = input.dataset.param
      input.value =
        settings[k] ??
        (k === 'rollAngle'
          ? settings.angle
          : k === 'rollRate'
            ? settings.rate
            : cursor[k])
    }
    for (const b of root.querySelectorAll('[data-level]'))
      b.classList.toggle('on', Number(b.dataset.level) === cursor.mode)
  }
  function level(n) {
    pilot.precision(n)
    fields()
    dirty = true
  }
  root.onchange = (e) => {
    const field = e.target,
      k = field.dataset.param
    if (k && field.checkValidity()) {
      if (k === 'step' || k === 'speed')
        cursor.configure(k, field.valueAsNumber)
      else settings[k] = field.valueAsNumber
    }
    if (field.matches('[data-pause-cross]'))
      settings.pauseOnCrossing = field.checked
    if (field.matches('[data-invert]')) settings.invertY = field.checked
    if (field.matches('[data-direction]')) pilot.constrain(field.value)
    if (field.matches('[data-radius]') && field.checkValidity()) {
      pilot.constrain('')
      pilot.radius = field.valueAsNumber
      if (Math.abs(pilot.radius) < 1) pilot.radius = 0
      if (pilot.radius) pilot.pin()
    }
    if (field.matches('[data-mirror]')) {
      stroke.mirror = field.value === '' ? null : Number(field.value)
      refresh()
    }
    if (field.matches('[data-gradient]')) {
      stroke.gradient = field.checked
      refresh()
    }
    if (field.matches('[data-grid]'))
      for (const { grid, plane } of grids)
        grid.visible = field.value === plane || field.value === '三面'
    if (field.hasAttribute('data-history')) {
      history = field.checked
      last.x = NaN
    }
    fields()
    dirty = true
  }
  const cameraButton = el('[data-camera]'),
    tip = el('.fp-tip')
  let following = false
  settings.followDistance ??= 600
  root.addEventListener(
    'wheel',
    (e) => {
      if (!following || e.defaultPrevented || e.ctrlKey || e.target !== root)
        return
      e.preventDefault()
      settings.followDistance = zoomFollow(
        settings.followDistance,
        e.deltaY *
          (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? root.clientHeight : 1),
      )
      dirty = true
    },
    { passive: false },
  )
  root.oncontextmenu = (e) => e.preventDefault()
  root.onclick = (e) => {
    const b = e.target.closest('button')
    if (b?.hasAttribute('data-overview')) return overview()
    if (b?.hasAttribute('data-advanced')) {
      const extra = el('[data-extra]')
      extra.hidden = !extra.hidden
      b.setAttribute('aria-expanded', String(!extra.hidden))
      b.textContent = extra.hidden ? '高级 ▾' : '高级 ▴'
      if (extra.hidden)
        for (const panel of root.querySelectorAll('[data-sheet]'))
          if (!panel.hidden) tools.sheet(panel.dataset.sheet)
      focus()
      return
    }
    if (b === cameraButton) {
      following = !following
      root.classList.toggle('following', following)
      cameraButton.textContent = following ? '第一人称' : '第三人称'
      tip.hidden = !following
      dirty = true
      frame()
      focus()
      return
    }
    if (b?.hasAttribute('data-link-roll')) {
      delete settings.rollAngle
      delete settings.rollRate
      fields()
      focus()
      return
    }
    if (b?.hasAttribute('data-bindings')) {
      stop()
      return configure('flight', () => {
        focus()
      })
    }
    if (b?.hasAttribute('data-sweep')) {
      pilot.clear()
      focus()
      return openSweep()
    }
    if (b?.hasAttribute('data-coil-add')) {
      const params = { fit: true, left: el('[data-left]').checked }
      for (const field of root.querySelectorAll('[data-coil]')) {
        if (!field.reportValidity()) return
        params[field.dataset.coil] = field.valueAsNumber
      }
      const i = 'XYZ'.indexOf(el('[data-coil-axis]').value)
      try {
        const points = helix(
          stroke.tip,
          i < 0 ? pilot.forward() : new Vector3().setComponent(i, 1),
          params,
        )
        if (points.length + stroke.samples.length > MAX_SAMPLES)
          throw Error('轨迹采样超限')
        pilot.clear()
        pilot.constrain('')
        pilot.pin()
        for (const p of points) {
          if (pilot.appendStep(p) === null) break
          pilot.pin()
          if (pilot.pausedAtCrossing) break
        }
        cursor.locate(stroke.tip)
        frame()
        focus()
      } catch (err) {
        toast(err.message)
      }
      return
    }
    if (b?.hasAttribute('data-pin')) return pin()
    if (b?.hasAttribute('data-exit')) return leave(false)
    if (b?.hasAttribute('data-finish')) return leave(true)
    if (b?.dataset.tab) return tools.sheet(b.dataset.tab)
    if (b?.dataset.cmd) {
      tools.command(b.dataset.cmd)
      frame()
      return
    }
    if (b?.dataset.level) level(+b.dataset.level)
    if (!e.target.closest('input,label,select')) focus()
  }
  root.onfocusin = (e) => {
    if (e.target !== root) stop()
  }
  const keys = new Controls('flight')
  function stop() {
    keys.clear()
    pilot.clear()
  }
  const key = (e) =>
    e.code?.startsWith('Key')
      ? e.code.slice(3).toLowerCase()
      : e.key.toLowerCase()
  function down(e) {
    if (view.down(e)) {
      e.preventDefault()
      frame()
      return
    }
    if (pilot.rear && e.key !== 'Escape') {
      e.preventDefault()
      return
    }
    if (tools.precise(e)) {
      frame()
      return
    }
    if (e.target.matches('input,select')) {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault()
        focus()
      }
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      if (!e.repeat) leave(false)
      return
    }
    if (e.target.matches('button') && ['Enter', ' '].includes(e.key)) return
    const k = key(e)
    if (e.ctrlKey || e.metaKey) {
      if (k === 'enter' && !e.repeat) {
        e.preventDefault()
        leave(true)
      } else if (['z', 'y', 's'].includes(k)) e.preventDefault()
      return
    }
    if (e.altKey) return
    if (k === 'r' || k === 'b') {
      e.preventDefault()
      if (e.repeat) return
      if (k === 'b') pin()
      else {
        pilot.clear()
        keys.clear()
        pilot.rear = true
      }
      frame()
      return
    }
    if (['h', 'k', 'f', 'm', 'l'].includes(k) || (k === 'u' && e.shiftKey)) {
      e.preventDefault()
      if (!e.repeat) {
        tools.shortcut(k, e.shiftKey)
        frame()
      }
      return
    }
    if (
      e.key === 'Tab' ||
      e.isComposing ||
      !/^Key[A-Z]$|^Digit[0-9]$|^Arrow(Up|Down|Left|Right)$|^Space$|^(Numpad)?Enter$/.test(
        e.code,
      )
    )
      return
    e.preventDefault()
    if (e.repeat) return
    if (['x', 'y', 'z'].includes(k)) map.setAxis(k.toUpperCase())
    else if (['1', '2', '3'].includes(k)) level(+k)
    else {
      const action = keys.down(e)
      if (action === 'level') {
        pilot.keys.delete('q')
        pilot.keys.delete('e')
        pilot.levelRoll()
      } else if (action) pilot.down(action, performance.now())
    }
    frame()
  }
  function up(e) {
    view.up(e)
    if (key(e) === 'r') {
      pilot.rear = false
      frame()
    }
    for (const action of keys.up(e)) {
      if (!pilot.keys.has(action)) continue
      pilot.up(action, performance.now())
      frame()
    }
  }
  function frame() {
    const now = performance.now()
    while (pilot.contacts.length && pilot.contacts[0].until <= now) {
      pilot.contacts.shift()
      dirty = true
    }
    pilot.tick(now)
    const p = cursor.position
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
    const moved = !last.equals(p) || lastVersion !== pilot.path.version
    lastVersion = pilot.path.version
    if (lastSpeed !== pilot.velocity) {
      dirty = true
      lastSpeed = pilot.velocity
    }
    if (
      rear === pilot.rear &&
      !dirty &&
      !moved &&
      orientation.equals(pilot.orientation) &&
      aspect === eye.aspect
    )
      return
    dirty = false
    if (moved) {
      last.copy(p)
      refresh()
      nearest = query(p, history ? stroke.samples : null)
      info.querySelector('strong').textContent = nearest
        ? fmt(nearest.distanceTo(p)) + ' mm'
        : '—'
      info.querySelector('div').innerHTML = nearest
        ? '<span>mm</span><span>坐标</span><span>差值</span>' +
          axes
            .map((a) => {
              const k = a.toLowerCase()
              return (
                '<b>' +
                a +
                '</b><span>' +
                fmt(nearest[k]) +
                '</span><span>' +
                signed(nearest[k] - p[k]) +
                '</span>'
              )
            })
            .join('')
        : '暂无点线'
    }
    rear = pilot.rear
    eye.fov = settings.fov
    if (document.activeElement !== el('[data-radius]'))
      el('[data-radius]').value = pilot.radius
    el('[data-direction]').value = pilot.constraint
    eye.aspect = aspect
    view.look.apply(eye, pilot.orientation, rear)
    followEye(eye, p, following ? settings.followDistance : 0)
    orientation.copy(pilot.orientation)
    eye.updateProjectionMatrix()
    eye.updateMatrixWorld()
    if (following) {
      const d = settings.followDistance
      const q = p
        .clone()
        .addScaledVector(pilot.forward(), d * 0.7)
        .project(eye)
      const x = (q.x * root.clientWidth) / 2,
        y = ((q.y + 0.24) * root.clientHeight) / 2
      const line = tip.firstElementChild
      line.hidden = q.z > 1 || q.z < -1 || Math.hypot(x, y) < 4
      line.style.width = Math.min(90, Math.hypot(x, y)) + 'px'
      line.style.transform = 'rotate(' + Math.atan2(-y, x) + 'rad)'
      ray.set(eye.position, p.clone().sub(eye.position).normalize())
      ray.far = eye.position.distanceTo(p) - 0.001
      const blocked = ray
        .intersectObjects(meshes, false)
        .some((h) => h.object.visible && !h.object.material.wireframe)
      tip.classList.toggle('blocked', blocked)
      tip.dataset.label =
        (blocked ? '锚点被遮挡 · ' : '') + Math.round(d) + ' mm'
    }
    marker.hidden = true
    if (nearest) {
      const q = nearest.clone().project(eye)
      let state = nearest.distanceTo(p) < 1e-6 ? '与锚点重合' : '视野外'
      if (Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1 && Math.abs(q.z) <= 1) {
        marker.hidden = false
        marker.style.left = (1 + q.x) * 50 + '%'
        marker.style.top = (1 - q.y) * 50 + '%'
        ray.set(eye.position, nearest.clone().sub(eye.position).normalize())
        ray.far = eye.position.distanceTo(nearest) - 0.001
        const hidden = ray.intersectObjects(meshes, false).length > 0
        if (nearest.distanceTo(p) >= 1e-6) state = hidden ? '被遮挡' : '视野内'
        marker.classList.toggle('occluded', hidden)
      }
      info.querySelector('small').textContent = state
    } else info.querySelector('small').textContent = ''
    const dir = pilot.forward()
    showContacts(p)
    view.render(dir)
    const predicted = tools.update(dir, nearest)
    map.draw(
      p,
      dir,
      stroke,
      nearest,
      pilot.path,
      predicted,
      eye,
      pilot.contacts,
    )
    el('.fp-position').textContent =
      (rear
        ? '回头观察 · '
        : pilot.radius
          ? '半径 ' + pilot.radius + ' mm · '
          : pilot.constraint
            ? '方向 ' + el('[data-direction]').selectedOptions[0].text + ' · '
            : '') +
      axes.map((a, i) => a + ' ' + fmt(p.getComponent(i))).join('   ') +
      ' mm   ·   ' +
      cursor.step +
      ' mm/步   ·   偏航 / 俯仰 ' +
      fmt((Math.atan2(dir.x, -dir.z) * 180) / Math.PI) +
      '° / ' +
      fmt((Math.asin(clamp(dir.y, -1, 1)) * 180) / Math.PI) +
      '° · 滚转 ' +
      fmt(pilot.rollAngle()) +
      '°'
  }
  fields()
  focus()
  frame()
  view.toggle()
  return {
    frame,
    resume() {
      dirty = true
      focus()
      frame()
    },
    down,
    up,
    stop,
    dispose() {
      view.dispose()
      pilot.clear()
      for (const { grid } of grids) {
        grid.removeFromParent()
        grid.dispose()
      }
      tools.dispose()
      map.dispose()
      root.remove()
      document.body.classList.remove('flying')
      s.eye = null
      ctrl.enabled = true
    },
  }
}

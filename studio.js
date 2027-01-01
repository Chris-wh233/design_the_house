import {
  openProfiles,
  generator,
  pathFor,
  profileFor,
  resizeShape,
} from './studio/form.js'
import { handles } from './studio/handles.js'
import { partPanel } from './studio/part-panel.js'
import { owner, faceOwner, unitFor, prune, unitOwner } from './studio/parts.js'
import { orient, directions, changeProjection } from './studio/views.js'
import { eraseDraft } from './studio/erase.js'
import { marquee } from './studio/marquee.js'
import { Controls, configure } from './studio/bindings.js'
import { ruler } from './ruler.js'
import { sweep, sweepPath } from './studio/sweep.js'
import { flightView } from './studio/flight-view.js'
import { turns } from './studio/flight.js'
import { Rewind, rewindStroke } from './studio/rewind.js'
import {
  Stroke,
  MAX_SAMPLES,
  pixelSize,
  dragPoint,
  strokeOverlay,
} from './studio/brushes/freehand.js'
import {
  addCurve,
  constrain,
  evaluate,
  evaluator,
  samples,
  STEPS,
} from './studio/curves.js'
import { candidatesAt, curveIndex } from './studio/snap.js'
import { confirmVertex } from './studio/topology.js'
import * as T from 'three'
import { frameBox, scene, unavailable, dispose } from './scene'
import { SpatialAnchor, cameraDirection, planePoint } from './studio/anchor.js'
import { AnchorMotion, ConfirmGesture, movementKey } from './studio/input.js'
import { anchorOverlay } from './studio/overlay.js'
import { blank, uid, clamp } from './geometry'
import {
  moveVertex,
  moveVertexTo,
  fitDraft,
  V,
  colors,
  same,
  edge,
  modelGroup,
  centred,
  contours,
  primitive,
  shapeGeometry,
  polygonVertices,
  table,
  triangles,
} from './model'
import {
  $,
  B,
  esc,
  icon,
  section,
  field,
  pair,
  panel,
  rail,
  nameField,
  swatches,
  controls,
  bottom,
  toast,
  modal,
  download,
} from './ui'
export function studio(app, edit) {
  let s = scene(true)
  if (!s) return unavailable(app)
  let { canvas, world, cam, ctrl, cast } = s
  let paused = null,
    stroke = new Stroke(),
    displayStroke = strokeOverlay(world)
  let dragging = false
  let axis = null,
    editing = null,
    mode = 'line3',
    start = null,
    control = null,
    col = colors[0],
    plane = 'view',
    selected = null,
    vertex = null,
    choice = 0,
    method = 0,
    options = [],
    snap = true,
    inspect = false,
    model,
    geometryIndex,
    guide,
    quick,
    pickedLine,
    pickedFace,
    lastLine,
    regions = [],
    regionHover = null,
    mouse,
    validClick = false
  const m = () => app.d.draft
  let outline = null
  const objects = partPanel(app, showContact, () => {
    pickedLine = pickedFace = null
    mode = 'pick'
    axis = editing = vertex = selected = origin = start = control = null
    choice = method = 0
    cursor.snapTarget = null
    stopInput()
    redraw()
    focusCanvas()
  })
  function showContact(points) {
    const dialog = $('dialog')
    dialog.classList.add('preview-form')
    const marker = new T.Points(
      new T.BufferGeometry().setFromPoints(points),
      new T.PointsMaterial({
        color: 0xff6a00,
        depthTest: false,
        transparent: true,
        size: 14,
        sizeAttenuation: false,
      }),
    )
    marker.renderOrder = 12
    world.add(marker)
    dialog.addEventListener(
      'close',
      () => {
        dispose(marker)
        dialog.classList.remove('preview-form')
      },
      { once: true },
    )
  }
  function confirmPoint(p, splitOnly = false) {
    if (
      splitOnly &&
      m().parts &&
      !m().parts.some((o) => o.id === objects.scope())
    )
      return -1
    return confirmVertex(m(), p, splitOnly, objects.scope(true))
  }
  function meshFace(mesh, id) {
    return {
      ids: [],
      color: col,
      sweep: mesh,
      ...(m().parts ? { owner: id } : {}),
    }
  }
  if (edit) {
    let copy = structuredClone(app.d.assets.find((a) => a.id === edit))
    if (copy) {
      delete copy.id
      copy.name += ' 副本'
      app.commit(() => (app.d.draft = copy))
    }
  }
  const grid = new T.GridHelper(4000, 40, 0x8fada8, 0xd6dfe0)
  world.add(grid)
  const axes = new T.AxesHelper(670)
  world.add(axes)
  const ring = document.createElement('span')
  ring.className = 'snap-ring'
  ring.hidden = true
  const probe = document.createElement('div')
  probe.className = 'point-probe'
  probe.hidden = true
  $('#stage').append(ring, probe)
  let measured = null
  function measure(hit) {
    measured = hit
    probe.hidden = !inspect || !hit || !pointer
    if (probe.hidden) return
    const xyz = hit.position.toArray()
    const base = cursor.position?.toArray()
    const fmt = (n) => (Math.round(n * 100) / 100).toFixed(2)
    probe.innerHTML =
      '<span>mm</span><span>坐标</span><span>相对锚点</span>' +
      xyz
        .map((n, i) => {
          const delta = base ? fmt(n - base[i]) : '—'
          return (
            '<b>' +
            'XYZ'[i] +
            '</b><span>' +
            fmt(n) +
            '</span><strong>' +
            (+delta > 0 ? '+' : '') +
            delta +
            '</strong>'
          )
        })
        .join('') +
      (base
        ? '<strong style="grid-column:1/-1">直距 ' +
          fmt(hit.position.distanceTo(cursor.position)) +
          ' mm</strong>'
        : '')
    const b = canvas.getBoundingClientRect()
    const place = (x, size, limit) =>
      Math.max(0, x + size + 20 <= limit ? x + 20 : x - size - 20) + 'px'
    probe.style.left = place(
      pointer.clientX - b.left,
      probe.offsetWidth,
      b.width,
    )
    probe.style.top = place(
      pointer.clientY - b.top,
      probe.offsetHeight,
      b.height,
    )
  }
  const highlight = new T.LineSegments(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({
      color: 0x00bc62,
      depthTest: false,
      transparent: true,
    }),
  )
  const buffer = new T.BufferAttribute(
    new Float32Array((MAX_SAMPLES + 1) * 6),
    3,
  )
  highlight.geometry.setAttribute('position', buffer)
  highlight.frustumCulled = false
  highlight.renderOrder = 6
  highlight.visible = false
  world.add(highlight)
  let pointer = null,
    hits = [],
    index = 0
  function clearHover() {
    measure(null)
    pointer = null
    hits = []
    index = 0
    ring.hidden = true
    highlight.visible = false
  }
  function showHit() {
    const hit = hits[index]
    // Prefer the actual projected point over a nearby midpoint magnet.
    const target =
      hit?.rank === 2
        ? (hits.find(
            (h) => h.rank === 3 && h.id === hit.id && h.curve === hit.curve,
          ) ?? hit)
        : hit
    measure(target)
    ring.hidden = !hit
    highlight.visible = !!hit?.edges.length || !!hit?.curve
    if (!hit) return
    const q = hit.position.clone().project(cam)
    ring.style.left = ((1 + q.x) * canvas.clientWidth) / 2 + 'px'
    ring.style.top = ((1 - q.y) * canvas.clientHeight) / 2 + 'px'
    ring.textContent =
      [
        stroke.active && hit.id === m().points.length ? '起点' : '端点',
        '交点',
        '中点',
        hit.curve ? '曲线' : '线段',
      ][hit.rank] +
      (hits.length > 1 ? ' ' + (index + 1) + '/' + hits.length : '')
    if (highlight.visible) {
      const pts = hit.edges.flatMap((k) =>
        m().edges[k].map((j) => V(m().points[j])),
      )
      if (hit.curve) {
        const ps =
          geometryIndex.entries.get(hit.curve)?.points ??
          samples(evaluate(m(), hit.curve))
        for (let i = 1; i < ps.length; i++) pts.push(ps[i - 1], ps[i])
      }
      pts.forEach((p, i) => buffer.setXYZ(i, p.x, p.y, p.z))
      buffer.needsUpdate = true
      highlight.geometry.setDrawRange(0, pts.length)
    }
  }
  function hover(e, disabled = e.altKey) {
    if (pointer?.clientX !== e.clientX || pointer?.clientY !== e.clientY)
      index = 0
    pointer = e
    const b = canvas.getBoundingClientRect()
    hits =
      (snap && !disabled) || inspect
        ? candidatesAt(
            stroke.active
              ? { ...m(), points: [...m().points, stroke.samples[0]] }
              : m(),
            cam,
            b.width,
            b.height,
            e.clientX - b.left,
            e.clientY - b.top,
            geometryIndex,
            mode === 'pick' ? objects.inside : null,
            objects.hidden,
          )
        : []
    if (hits.length > 1) {
      const ray = new T.Raycaster()
      const meshes = model.children.filter((o) => o.isMesh)
      for (const hit of hits) {
        ray.setFromCamera(hit.position.clone().project(cam), cam)
        ray.far = ray.ray.origin.distanceTo(hit.position) - 0.001
        hit.hidden = ray.intersectObjects(meshes, false).length > 0
      }
      hits.sort(
        (a, b) => a.rank - b.rank || Number(a.hidden) - Number(b.hidden),
      )
    }
    if (!snap || disabled) {
      const nearest = hits.find((h) => h.rank === 0 || h.rank === 3)
      hits = []
      index = 0
      showHit()
      measure(nearest)
      return
    }
    if (index >= hits.length) index = 0
    showHit()
    return hits[index]
  }
  let measuring = false
  const tape = ruler($('#stage'), (p) => {
    const v = new T.Vector3(...p).project(cam)
    return Math.abs(v.z) > 1
      ? null
      : [
          ((1 + v.x) * canvas.clientWidth) / 2,
          ((1 - v.y) * canvas.clientHeight) / 2,
        ]
  })
  const cursor = new SpatialAnchor(),
    gesture = new ConfirmGesture()
  canvas.tabIndex = 0
  canvas.setAttribute('aria-label', '三维工坊绘制画布')
  const focusCanvas = () => canvas.focus({ preventScroll: true })
  const drawing = () => ['line3', 'curve', 'arc'].includes(mode)
  const initial = () =>
    cursor.undock(cam, ctrl.target, canvas.clientWidth, canvas.clientHeight)
  const pixel = (p) => pixelSize(cam, p, canvas.clientHeight)
  const rewind = new Rewind((pixels) => {
    rewindStroke(stroke, pixels)
    cursor.locate(stroke.tip)
    changed()
    updateStroke()
    return stroke.samples.length > 1
  })
  const freeKeys = new Controls('free')
  function updateStroke() {
    displayStroke(stroke, stroke.pending ? pixel(stroke.pending) : 1)
    if (mode !== 'freehand') return
    const pipe = $('[data-go=tube]')
    if (pipe)
      pipe.disabled = stroke.active
        ? !!stroke.pending || stroke.samples.length < 2
        : !m().curves?.some((c) => c.id === lastStroke)
    const label = $('[data-stroke]')
    if (label)
      label.textContent = !stroke.active
        ? '等待起点'
        : stroke.pending
          ? '临时连接'
          : (rewind.active && stroke.samples.length > 1
              ? '回撤中'
              : dragging || motion.active
                ? '记录中'
                : '已暂停') +
            ' · ' +
            stroke.samples.length +
            ' 个采样点' +
            (stroke.mirror != null ? ' · 含镜像' : '')
  }
  function record(p) {
    if (!stroke.active) return
    if (
      !stroke.connect(pixel(stroke.pending || p)) ||
      !stroke.append(p, pixel(p))
    ) {
      motion.clear()
      cursor.locate(stroke.tip)
      stroke.pending = null
      toast('已达单条轨迹采样上限，请确认或取消')
    }
    updateStroke()
  }
  let lastStroke = null
  function confirmStroke(solid = null) {
    const p = initial()
    if (!stroke.active) {
      pickedFace = null
      stroke.append(p, pixel(p))
      menu()
    } else {
      if (!stroke.connect(pixel(p)))
        return toast('采样已满，按 Esc 取消临时定位')
      if (stroke.samples.length < 2) return toast('请拖动或按键绘制轨迹')
      if (
        !app.commit(() => {
          const a = confirmPoint(V(stroke.samples[0]))
          const b = confirmPoint(stroke.tip)
          if (!m().parts) m().version = 2
          m().curves ??= []
          m().curves.push(stroke.definition(a, b))
          lastStroke = m().curves.at(-1).id
          if (solid) {
            m().faces.push(meshFace(solid, objects.scope()))
          }
          const mirrored = stroke.reflected()
          if (mirrored) {
            const samples = mirrored
            if (solid) {
              const mesh = structuredClone(m().faces.at(-1).sweep)
              for (const p of mesh.vertices) p[stroke.mirror] *= -1
              mesh.indices.reverse()
              m().faces.push(meshFace(mesh, objects.scope()))
            }
            const start = confirmPoint(V(samples[0]))
            const end = confirmPoint(V(samples.at(-1)))
            m().curves.push({
              ...stroke.definition(start, end),
              samples,
              pixelLengths: [...stroke.pixelLengths],
            })
          }
        })
      )
        return
      stroke.clear()
      redraw()
    }
    updateStroke()
    overlay.updateFields()
  }
  const changed = () => {
    if (axis && start && cursor.position) {
      const p = constrain(start, cursor.position, axis)
      if (!p.equals(cursor.position)) cursor.locate(p)
    }
    preview()
    measure(measured)
    overlay.updateFields()
  }
  const motion = new AnchorMotion((keys, shift, seconds) => {
    gesture.cancel()
    if (!inspect) clearHover()
    const delta = cameraDirection(cam, keys, shift).multiplyScalar(
      seconds === null ? cursor.step : seconds * cursor.speed,
    )
    if (delta.lengthSq() && cursor.move(delta, initial())) {
      record(cursor.position)
      changed()
    }
  })
  const overlay = anchorOverlay({
    stage: $('#stage'),
    world,
    cam,
    canvas,
    anchor: cursor,
    onFocus: () => motion.clear(),
    onCoordinate(i, value, relative) {
      gesture.cancel()
      const p = relative
        ? (cursor.position?.clone() ?? new T.Vector3())
        : initial()
      p.setComponent(i, relative ? p.getComponent(i) + value : value)
      if (Math.abs(p.getComponent(i)) > 60000) return toast('超出锚点坐标范围')
      if (cursor.locate(p)) {
        if (stroke.active) {
          stroke.locate(p)
          updateStroke()
        }
        changed()
      }
    },
    onPrecision(i) {
      gesture.cancel()
      cursor.precision(i)
      ;[settings.angle, settings.rate] = turns[i]
      overlay.updateFields()
    },
    onConfigure(k, v) {
      gesture.cancel()
      cursor.configure(k, v)
      overlay.updateFields()
    },
  })
  let eraseSession = null
  let flight = null
  const settings = { axis: 'Y', span: 1000, size: 240, angle: 1, rate: 30 }
  function enterFlight() {
    if (mode !== 'freehand' || flight) return
    if (!stroke.active) return toast('先在画布上双击或按 Enter 确认起点')
    if (stroke.pending) {
      focusCanvas()
      return toast('请先按 Esc 取消临时连接，或续画到新位置')
    }
    stopInput()
    cursor.locate(stroke.tip)
    reference.visible = false
    overlay.hideGuides()
    if (quick) quick.visible = false
    flight = flightView({
      s,
      model,
      draft: m(),
      index: geometryIndex,
      stroke,
      cursor,
      pixel: pixel(stroke.tip),
      settings,
      refresh: updateStroke,
      leave: leaveFlight,
      overview: inspectWork,
      openSweep: () => sweepDialog(null),
    })
  }
  function leaveFlight(commit, solid = null) {
    flight.stop()
    if (commit) {
      confirmStroke(solid)
      if (stroke.active) return
    }
    flight.dispose()
    flight = null
    if (quick) quick.visible = true
    updateStroke()
    changed()
    focusCanvas()
  }
  const stopInput = () => {
    finishGrip()
    freeKeys.clear()
    flight?.stop()
    rewind.stop()
    dragging = false
    clearHover()
    motion.clear()
    gesture.cancel()
    mouse = null
    validClick = false
    if (stroke.active) updateStroke()
  }
  const releaseInput = (e) => {
    if (viewing) return
    if (flight) return flight.up(e)
    if (mode === 'freehand') {
      for (const id of freeKeys.up(e)) {
        if (id === 'u') {
          if (rewind.active) rewind.up(performance.now())
        } else motion.up(id, false, performance.now())
        updateStroke()
      }
      if (e.key === 'Alt' && pointer) hover(pointer, false)
      return
    }
    if (e.key === 'Alt' && pointer) hover(pointer, false)
    const k = movementKey(e)
    if (k) {
      motion.up(k, e.shiftKey, performance.now())
      if (stroke.active) updateStroke()
    } else if (e.key === 'Shift') motion.setShift(e.shiftKey, performance.now())
  }
  const focusChanged = (e) => {
    if (e.target !== canvas) stopInput()
  }
  const visibilityChanged = () => {
    if (document.hidden) stopInput()
  }
  document.addEventListener('keyup', releaseInput)
  document.addEventListener('focusin', focusChanged)
  document.addEventListener('visibilitychange', visibilityChanged)
  window.addEventListener('blur', stopInput)
  ctrl.addEventListener('change', () => {
    gesture.cancel()
    clearHover()
  })
  s.frame = () => {
    if (eraseSession || viewing) return
    if (flight) return flight.frame()
    if (
      document.hidden ||
      $('dialog').open ||
      document.activeElement?.matches(
        'input,textarea,select,[contenteditable=true]',
      )
    ) {
      motion.clear()
      if (rewind.active) {
        rewind.stop()
        updateStroke()
      }
    } else if (rewind.active) rewind.tick(performance.now())
    else motion.tick(performance.now())
    if (measuring) tape.draw()
    if (cube && !cam.quaternion.equals(cubePose)) {
      // Convert the inverse camera rotation to CSS's downward Y axis.
      cubePose.copy(cam.quaternion)
      const { x, y, z, w } = cubePose
      cube.style.transform =
        'matrix3d(' +
        new T.Matrix4()
          .makeRotationFromQuaternion(new T.Quaternion(x, -y, z, w))
          .elements.join(',') +
        ')'
    }
    planeReference()
    overlay.render(motion.active || rewind.active, model)
  }
  let cube
  const cubePose = new T.Quaternion()
  const previousViews = []
  let viewing = false
  function setCamera(next) {
    cam = next
    s.setCamera(cam)
    overlay.setCamera(cam)
  }
  function changeView(id) {
    stopInput()
    if (id === 'previous') {
      const prior = previousViews.pop()
      if (!prior) return
      ctrl.target.copy(prior.target)
      setCamera(prior.cam)
    } else {
      previousViews.push({ cam: cam.clone(), target: ctrl.target.clone() })
      if (previousViews.length > 16) previousViews.shift()
      if (id === 'projection') setCamera(changeProjection(cam, ctrl.target))
      else if (id === 'fit') fit()
      else orient(cam, ctrl.target, id)
    }
    ctrl.update()
    cam.updateMatrixWorld()
    preview()
    focusCanvas()
  }
  function viewMenu() {
    stopInput()
    modal(
      '视角',
      `<div class="view-directions">${Object.entries(directions)
        .map(([key, [name]]) => B('orient:' + key, null, name))
        .join('')}</div>
      <div class="actions">${B('orient:projection', 'Box', cam.isOrthographicCamera ? '切换透视' : '切换正交', 'line')}${B('orient:previous', 'Undo2', '上一视图', 'line', '上一视图', !previousViews.length)}</div>
      ${B('solo', 'Eye', '只看作品', 'primary wide')}`,
    )
  }
  function inspectWork() {
    stopInput()
    viewing = true
    const previousEye = s.eye
    let tipMarker
    const hidden = []
    const hide = (o) => {
      if (o.visible) {
        hidden.push(o)
        o.visible = false
      }
    }
    for (const obj of world.children) {
      if (obj === model || obj.isLight || (flight && obj.userData.stroke))
        continue
      hide(obj)
    }
    if (!flight) {
      const connected = new Set(m().edges.flat())
      for (const c of m().curves ?? []) {
        connected.add(c.start)
        connected.add(c.end)
      }
      if (connected.size === m().points.length)
        for (const obj of model.children) if (obj.isPoints) hide(obj)
    }
    if (flight) {
      const { box: bounds } = fitDraft(m(), geometryIndex)
      for (const p of stroke.samples) bounds.expandByPoint(V(p))
      for (const p of stroke.reflected() || []) bounds.expandByPoint(V(p))
      const eye = new T.PerspectiveCamera(
        39,
        canvas.clientWidth / canvas.clientHeight,
        0.1,
        4000000,
      )
      frameBox(
        eye,
        {
          target: new T.Vector3(),
          minDistance: 20,
          maxDistance: 4000000,
          update() {},
        },
        bounds,
        new T.Vector3(1, 1, 1),
        canvas.clientWidth,
        canvas.clientHeight,
        [48, 48, 48, 84],
        100,
      )
      tipMarker = new T.Points(
        new T.BufferGeometry().setFromPoints([cursor.position]),
        new T.PointsMaterial({
          color: 0xff8424,
          size: 10,
          sizeAttenuation: false,
          transparent: true,
          depthTest: false,
        }),
      )
      tipMarker.renderOrder = 10
      world.add(tipMarker)
      s.eye = eye
    }
    ctrl.enabled = false
    document.body.classList.add('view-only')
    modal(flight ? '全貌' : '只看作品', '')
    const dialog = $('dialog')
    dialog.innerHTML = B(
      'close',
      'Undo2',
      flight ? '返回驾驶' : '返回绘制',
      'primary',
    )
    dialog.querySelector('button').focus()
    dialog.addEventListener(
      'close',
      () => {
        viewing = false
        document.body.classList.remove('view-only')
        for (const obj of hidden) obj.visible = true
        if (tipMarker) dispose(tipMarker)
        s.eye = previousEye
        ctrl.enabled = !flight
        if (flight) flight.resume()
        else focusCanvas()
      },
      { once: true },
    )
  }
  const reference = new T.GridHelper(1, 8, 0x32978d, 0x69a9a5)
  reference.material.transparent = true
  reference.material.opacity = 0.3
  reference.material.depthWrite = false
  world.add(reference)
  const up = new T.Vector3(0, 1, 0),
    normal = new T.Vector3()
  function planeReference() {
    const p = cursor.position
    reference.visible =
      !!p &&
      grid.visible &&
      !measuring &&
      (drawing() || mode === 'freehand' || mode === 'endpoint')
    if (!reference.visible) {
      const label = $('[data-depth]')
      if (label?.textContent) label.textContent = ''
      return
    }
    const i = { XZ: 1, XY: 2, YZ: 0 }[plane]
    if (plane === 'view') cam.getWorldDirection(normal)
    else normal.set(0, 0, 0).setComponent(i, 1)
    reference.position.copy(p)
    reference.quaternion.setFromUnitVectors(up, normal)
    reference.scale.setScalar(pixel(p) * 160)
    const label = $('[data-depth]')
    const depth =
      plane === 'view'
        ? normal.dot(p) - normal.dot(ctrl.target)
        : p.getComponent(i)
    const text =
      (plane === 'view' ? '相对深度 ' : plane + ' · ' + 'XYZ'[i] + ' ') +
      Number(depth.toFixed(1)) +
      ' mm'
    if (label && label.textContent !== text) label.textContent = text
  }

  function fit() {
    if (cam.isOrthographicCamera) {
      setCamera(changeProjection(cam, ctrl.target))
      fit()
      setCamera(changeProjection(cam, ctrl.target))
      return
    }
    let { v, span, box } = fitDraft(m(), geometryIndex)
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    const panel = $('.anchor-panel')
    cam.up.set(0, 1, 0)
    if (!box.isEmpty())
      return frameBox(
        cam,
        ctrl,
        box,
        new T.Vector3(0.72, 0.59, 1.28),
        w,
        h,
        [
          Math.min(w * 0.24, 110),
          panel.open && w >= 740 ? 256 : 22,
          Math.min(86, h * 0.2),
          Math.min(panel.open && w >= 740 ? 88 : 142, h * 0.32),
        ],
        span * 1.55,
      )
    ctrl.target.copy(v)
    cam.position
      .copy(v)
      .add(new T.Vector3(0.72, 0.59, 1.28).multiplyScalar(span))
    cam.lookAt(v)
    ctrl.update()
  }
  function reset() {
    objects.hidden.clear()
    objects.locked.clear()
    if (!objects.inside || !m().parts?.some((p) => p.id === objects.inside))
      objects.reset()
    measuring = false
    tape.clear()
    stroke.clear()
    updateStroke()
    axis = editing = start = control = vertex = selected = null
    origin = null
    cursor.reset()
    stopInput()
    overlay.updateFields()
    method = choice = 0
    preview()
    redraw()
    fit()
  }
  function redraw() {
    clearHover()
    if (model) dispose(model)
    geometryIndex = curveIndex(m())
    const visible = (i) => !objects.hidden.has(owner(m(), i))
    const shown = objects.hidden.size
      ? {
          ...m(),
          edges: m().edges.filter(([a]) => visible(a)),
          curves: m().curves?.filter((c) => visible(c.start)),
          faces: m().faces.map((f) =>
            objects.hidden.has(faceOwner(m(), f)) ? { ids: [] } : f,
          ),
        }
      : m()
    model = modelGroup(shown, true, selected, geometryIndex)
    world.add(model)
    let g = new T.BufferGeometry().setFromPoints(
      m()
        .points.filter((_, i) => visible(i))
        .map(V),
    )
    let ps = new T.Points(
      g,
      new T.PointsMaterial({
        size: 7,
        sizeAttenuation: false,
        color: '#16665a',
        transparent: true,
        depthTest: false,
      }),
    )
    ps.renderOrder = 4
    model.add(ps)
    preview()
    const draft = m()
    const active = (i) => owner(draft, i) === objects.scope()
    for (const region of regions) dispose(region)
    regions = []
    regionHover = null
    options = contours(
      draft.parts
        ? {
            ...draft,
            edges: draft.edges.filter(([a]) => active(a)),
            curves: draft.curves.filter((c) => active(c.start)),
            faces: draft.faces.filter(
              (f) => faceOwner(draft, f) === objects.scope(),
            ),
          }
        : draft,
    )
    options = objects.protectedPart(objects.scope())
      ? []
      : openProfiles(draft, options, objects.scope())
    if (!options.length && mode === 'region') mode = 'pick'
    showObjects()
    choice = clamp(choice, 0, Math.max(0, options.length - 1))
    candidate()
    menu()
  }
  function showObjects() {
    if (outline) dispose(outline)
    outline = null
    if (!objects.ids.size || mode !== 'pick') return
    const unit = unitFor(m(), objects.ids)
    const lines = []
    for (const i of unit.edges)
      for (const j of m().edges[i]) lines.push(V(m().points[j]))
    for (const i of unit.curves) {
      const path = geometryIndex.entries.get(m().curves[i]).points
      for (let j = 1; j < path.length; j++) lines.push(path[j - 1], path[j])
    }
    const color = {
      color: 0x0099cd,
      depthTest: false,
      transparent: true,
      depthWrite: false,
    }
    outline = new T.Group()
    outline.add(
      new T.LineSegments(
        new T.BufferGeometry().setFromPoints(lines),
        new T.LineBasicMaterial(color),
      ),
      new T.Points(
        new T.BufferGeometry().setFromPoints(
          [...unit.points].map((i) => V(m().points[i])),
        ),
        new T.PointsMaterial({ ...color, size: 9, sizeAttenuation: false }),
      ),
    )
    for (const obj of outline.children) obj.renderOrder = 7
    world.add(outline)
    for (const obj of model.children)
      if (
        obj.isMesh &&
        objects.ids.has(faceOwner(m(), m().faces[obj.userData.face]))
      )
        obj.material.emissive.setHex(0x094967)
  }
  function refreshSelection() {
    clearHover()
    for (const obj of model.children)
      if (obj.isMesh) {
        const i = obj.userData.face
        obj.material.emissive.setHex(i === selected ? 0x124b42 : 0)
        obj.material.color.set(m().faces[i].color)
      }
    showObjects()
    preview()
    menu()
  }
  function regionAt(e) {
    if (!regions.length)
      regions = options.map((f, i) => {
        const mesh = new T.Mesh(
          new T.BufferGeometry().setFromPoints(triangles(m(), f)),
          new T.MeshBasicMaterial({ side: T.DoubleSide }),
        )
        mesh.userData.index = i
        return mesh
      })
    return (
      cast(e).intersectObjects(regions, false)[0]?.object.userData.index ?? null
    )
  }
  function candidate(index = choice) {
    if (quick) dispose(quick)
    quick = null
    if (!options[index]) return
    let geo = new T.BufferGeometry().setFromPoints(
      triangles(m(), {
        ...options[index],
        method: index === choice ? method : 0,
      }),
    )
    quick = new T.Mesh(
      geo,
      new T.MeshBasicMaterial({
        color: col,
        opacity: 0.64,
        side: T.DoubleSide,
        transparent: true,
        depthWrite: false,
      }),
    )
    world.add(quick)
  }
  let expanded = false
  const shapes = [
    ['cube', 'Box', '方体'],
    ['cyl', 'Cylinder', '圆柱'],
    ['sphere', 'Globe', '球体'],
    ['quad', 'Square', '四边形'],
    ['triangle', 'Triangle', '三角形'],
    ['circle', 'Circle', '圆形'],
  ]
  function tools() {
    const railEl = $('#tools')
    const scroll = railEl.scrollTop
    railEl.innerHTML = rail(
      [
        ['eraseBox', 'Eraser', '框擦', '框选擦除'],
        ['pick', 'MousePointer2', '选择'],
        ['endpoint', 'PlusCircle', '端点'],
        ['line3', 'PenLine', '直线'],
        ['arc', 'ThreePointArc', '圆弧'],
        ['curve', 'BezierHandles', '贝塞尔'],
        ['freehand', 'SquarePen', '自由'],
        ['paint', 'PaintBucket', '上色'],
        [
          'shapes',
          expanded ? 'ChevronUp' : 'ChevronDown',
          '',
          expanded ? '收起图形' : '展开图形',
        ],
        ...(expanded ? shapes : []),
      ],
      mode,
    )
    railEl
      .querySelector('[data-go=shapes]')
      .setAttribute('aria-expanded', String(expanded))
    if (expanded) {
      for (const [id, label] of [
        ['cube', '立体'],
        ['quad', '二维面'],
      ]) {
        railEl
          .querySelector('[data-go=' + id + ']')
          .insertAdjacentHTML(
            'beforebegin',
            '<span class="shape-label">' + label + '</span>',
          )
      }
    }
    railEl.scrollTop = scroll
  }
  function menu() {
    tools()
    $('#top').innerHTML = controls(
      `<div class="float end">${B('bindings', 'Keyboard', '', '', '快捷键设置')}${B('measure', 'Ruler', '量距', measuring ? 'on' : '', '两点量距')}${B('inspect', null, '悬浮坐标', inspect ? 'on' : '', '显示坐标和相对锚点的差值')}${B('snap', 'Magnet', '', snap ? 'on' : '', '几何吸附')}${B('grid', 'Grid3x3', '', grid.visible ? 'on' : '', '显示网格')}${B('newDraft', 'FilePlus2', '新作')}</div>`,
    )
    $('#foot').innerHTML = bottom(
      `<button data-go="views" title="视角立方体" aria-label="视角立方体"><span class="view-cube" aria-hidden="true">${['正', '右', '后', '左', '顶', '底'].map((label, i) => `<b style="transform:rotate${i < 4 ? 'Y' : 'X'}(${i < 4 ? i * 90 : i === 4 ? 90 : -90}deg) translateZ(9px)">${label}</b>`).join('')}</span></button>`,
    )
    cube = $('.view-cube')
    cubePose.set(0, 0, 0, 0)
    const hh =
      mode === 'region'
        ? '选择填面区域'
        : measuring
          ? '量距'
          : mode === 'endpoint'
            ? '定位端点'
            : mode === 'pick'
              ? '选择'
              : mode === 'paint'
                ? '选择表面'
                : mode === 'freehand'
                  ? '自由绘制'
                  : !start
                    ? '等待起点'
                    : control
                      ? '等待终点'
                      : mode === 'arc'
                        ? '等待经过点'
                        : mode === 'curve'
                          ? '等待控制点'
                          : '等待下一点'
    $('#hint').innerHTML =
      `<div class="axis"><b style="color:#b05632">X</b>　<b style="color:#517936">Y 高度</b>　<b style="color:#3969ae">Z</b>　·　mm</div><div class="float">${hh}${axis ? ' · 锁定 ' + axis.toUpperCase() + ' 轴' : ''}</div>`
    let draft = m(),
      n = options[choice]?.ids.length,
      f = draft.faces[selected]
    let html = `<h2>三维工坊<small>${draft.points.length} 点 · ${draft.edges.length} 边 · ${draft.curves?.length ?? 0} 曲线 · ${draft.faces.length} 面</small></h2>${nameField(draft.name, 'name', '作品名称')}`
    html += objects.panel(mode === 'pick')
    const target = formTarget()
    if (
      mode === 'pick' &&
      currentPart()?.recipe &&
      !objects.protectedPart(currentPart().id)
    )
      html += B('dimensions', null, '修改尺寸', 'line wide')
    if (target && !stroke.active && !flight)
      html += B(
        'solid',
        null,
        target.line
          ? '线条粗细'
          : target.face.form?.kind === 'tube'
            ? '修改管径'
            : '拉伸厚度',
        'line wide',
      )
    if (!n && draft.edges.length && !draft.faces.length)
      html += '<p class="mesh-note">未找到闭合区域，请检查端点缺口。</p>'
    const validFaces =
      model.children.filter((o) => o.isMesh).length +
      draft.faces.filter(
        (f) =>
          objects.hidden.has(faceOwner(draft, f)) && triangles(draft, f).length,
      ).length
    const invalid = draft.faces.length - validFaces
    const ready = validFaces > 0 && !invalid
    html += invalid
      ? `<p class="mesh-note warning" role="alert">${invalid} 个面无法三角化。请检查重合点、交叉轮廓或撤销上次编辑。仍可导出 .zj 备份。</p>`
      : ready
        ? `<p class="mesh-note">${validFaces} 个有效面 · GLB 仅导出表面</p>`
        : '<p class="mesh-note">点线可入库 · 摆放和 GLB 需要面</p>'
    if (n)
      html += `<div class="tip" style="margin-top:16px">${B('region', null, '选区域', mode === 'region' ? 'on' : 'line')}闭合轮廓 ${choice + 1} / ${options.length} · ${n} 边${options.length > 1 ? B('next', null, '下一个', 'line') : ''}${n === 4 && !options[choice].sides ? B('method', null, ['对角线 A', '对角线 B', '双线性曲面'][method], 'line wide') : ''}${B('fill', 'Check', '确认填面', 'primary wide')}</div>`
    const active = draft.curves?.find((c) => c.id === editing)
    if (active?.type === 'freehand')
      html +=
        section('自由曲线') +
        '<p>' +
        active.samples.length +
        ' 个原始采样点</p>' +
        B('remove', 'Trash2', '移除曲线及关联面', 'line wide danger')
    else if (active)
      html +=
        section(active.type === 'arc' ? '圆弧经过点' : '贝塞尔控制点') +
        pair(
          ...active.control.map(
            (v, i) =>
              `<label>${'XYZ'[i]}<div class="field"><input type="number" data-key="control${i}" min="-1000000" max="1000000" step="any" value="${v}"></div></label>`,
          ),
        ) +
        B('remove', 'Trash2', '移除曲线及关联面', 'line wide danger')
    if (active) html += B('sweep', 'Layers', '沿曲线扫掠', 'line wide')
    if (vertex !== null) {
      let p = draft.points[vertex]
      html +=
        section('顶点坐标') +
        pair(
          ...p.map((v, i) =>
            field(
              'p' + i,
              ['X', 'Y 高度', 'Z'][i],
              v,
              -60000,
              60000,
              'any',
              '',
            ),
          ),
        ) +
        B('remove', 'Trash2', '移除顶点及关联面', 'line wide danger')
    }
    if (f)
      html +=
        section('选中面') +
        pair(
          B('recolor', 'PaintBucket', '上色', 'line'),
          B('remove', 'Trash2', '移除面', 'line'),
        )
    html +=
      section('表面颜色', `<small>${col.toUpperCase()}</small>`) +
      swatches(colors, col) +
      `<input data-key="tint" type="color" aria-label="自定义颜色" value="${col}" style="margin-top:8px;height:29px">`
    if (mode === 'freehand')
      html +=
        section('自由绘制') +
        B(
          'flight',
          'Eye',
          '锚点驾驶',
          'line wide',
          '确认起点后进入锚点驾驶',
          !stroke.active,
        ) +
        B('tube', 'Layers', '圆管预览', 'line wide') +
        '<div class="tip" data-stroke></div><label>轨迹处理<select data-key="smooth">' +
        [
          [0, '原始轨迹'],
          [0.3, '轻度平滑'],
          [0.65, '中度平滑'],
        ]
          .map(
            ([v, l]) =>
              '<option value="' +
              v +
              '" ' +
              (v === stroke.smoothing ? 'selected' : '') +
              '>' +
              l +
              '</option>',
          )
          .join('') +
        '</select></label><details><summary>回撤速度（像素/秒）</summary>' +
        pair(
          ...rewind.rates.map((v, i) =>
            field(
              'rewind' + i,
              ['0.25–0.8 秒', '0.8–2 秒', '2 秒后'][i],
              v,
              1,
              5000,
              1,
              '',
            ),
          ),
        ) +
        '</details>'
    if (['curve', 'arc', 'line3', 'endpoint', 'freehand'].includes(mode))
      html +=
        section('绘制平面', '<small data-depth></small>') +
        `<select data-key="plane" aria-label="绘制平面">${[
          ['view', '跟随视角'],
          ['XZ', '水平面 XZ'],
          ['XY', '正面 XY'],
          ['YZ', '侧面 YZ'],
        ]
          .map(
            ([k, n]) =>
              `<option value="${k}" ${plane === k ? 'selected' : ''}>${n}</option>`,
          )
          .join('')}</select>` +
        (start
          ? pair(
              B('end', 'Check', '结束连线', 'line'),
              B('loop', 'Pentagon', '闭合', 'line'),
            )
          : '')
    html += `<hr><div style="margin-top:10px">${B('glb', 'Download', '导出 GLB 模型', 'wide', '导出 GLB 模型', !ready)}</div>`
    panel(
      html,
      B(
        'saveModel',
        'PackagePlus',
        '存入作品库',
        'primary wide',
        '存入作品库',
        !ready && (!draft.points.length || !!draft.faces.length),
      ),
    )
    app.history()
    if (mode === 'freehand') updateStroke()
  }
  function location(e) {
    const hit = hover(e)
    if (hit) return { position: hit.position, snapTarget: hit }
    const p = planePoint(cam, ctrl.target, s.ndc(e), plane, cursor.position)
    return p ? { position: p, snapTarget: null } : null
  }
  const curveType = () => (mode === 'arc' ? 'arc' : 'quadraticBezier')
  function linePts(p) {
    if (!control) return [start, p]
    const fn = evaluator(curveType(), start, control, p)
    return fn ? samples(fn) : []
  }
  const helpers = new T.Line(
    new T.BufferGeometry().setFromPoints([
      new T.Vector3(),
      new T.Vector3(),
      new T.Vector3(),
    ]),
    new T.LineBasicMaterial({
      color: 0x9655cc,
      transparent: true,
      opacity: 0.6,
      depthTest: false,
    }),
  )
  const handle = new T.Mesh(
    new T.OctahedronGeometry(1),
    new T.MeshBasicMaterial({
      color: 0x912bc4,
      depthTest: false,
      transparent: true,
    }),
  )
  helpers.frustumCulled = false
  helpers.renderOrder = 5
  handle.renderOrder = 6
  world.add(helpers, handle)
  function preview() {
    const p = cursor.position
    const active = m().curves?.find((c) => c.id === editing)
    const mark = active?.control ? V(active.control) : control
    helpers.visible = handle.visible = !!mark
    if (mark) {
      handle.position.copy(mark)
      handle.scale.setScalar(pixel(mark) * 6)
      helpers.geometry.setFromPoints([
        active ? V(m().points[active.start]) : start,
        mark,
        active ? V(m().points[active.end]) : p,
      ])
    }
    if (!drawing() || !p || !start) {
      if (guide) guide.visible = false
      return
    }
    if (!guide) {
      const geo = new T.BufferGeometry()
      geo.setAttribute(
        'position',
        new T.BufferAttribute(new Float32Array((STEPS + 1) * 3), 3),
      )
      guide = new T.Line(
        geo,
        new T.LineDashedMaterial({
          dashSize: 20,
          gapSize: 10,
          color: 0x078776,
          transparent: true,
          depthTest: false,
        }),
      )
      guide.frustumCulled = false
      guide.renderOrder = 3
      world.add(guide)
    }
    const points = linePts(p),
      attr = guide.geometry.attributes.position
    points.forEach((q, i) => attr.setXYZ(i, q.x, q.y, q.z))
    attr.needsUpdate = true
    guide.geometry.setDrawRange(0, points.length)
    let distances = guide.geometry.getAttribute('lineDistance')
    if (!distances) {
      distances = new T.BufferAttribute(new Float32Array(STEPS + 1), 1)
      guide.geometry.setAttribute('lineDistance', distances)
    }
    for (let i = 1; i < points.length; i++)
      distances.setX(
        i,
        distances.getX(i - 1) + points[i].distanceTo(points[i - 1]),
      )
    distances.needsUpdate = true
    guide.visible = true
  }
  let origin = null
  function draw(p, closing = false) {
    if (!p) return toast('请旋转视角后再落笔')
    if (!start) {
      pickedFace = null
      if (mode === 'line3' && (m().edges.length || m().curves?.length)) {
        const count = m().edges.length + (m().curves?.length ?? 0)
        app.commit(() => confirmPoint(p, true))
        if (count !== m().edges.length + (m().curves?.length ?? 0)) redraw()
      }
      origin = start = p.clone()
      preview()
      menu()
      return
    }
    if (same(start, p)) return toast('请调整位置，起点与目标过近')
    if (mode !== 'line3' && !control) {
      if (closing) return toast('请先确认控制点或经过点')
      control = p.clone()
      preview()
      menu()
      return
    }
    if (
      control &&
      (!evaluator(curveType(), start, control, p) ||
        (mode === 'arc' && same(control, p)))
    )
      return toast('三点过近或共线，请调整终点')
    if (
      !app.commit(() => {
        const a = confirmPoint(start),
          end = confirmPoint(p)
        if (control) addCurve(m(), curveType(), a, end, control)
        else edge(m(), a, end)
      })
    )
      return
    pickedFace = null
    lastLine = control ? m().curves.at(-1) : m().edges.at(-1)
    start = closing || same(origin, p) || mode !== 'line3' ? null : p.clone()
    if (!start) axis = null
    control = null
    choice = method = 0
    preview()
    redraw()
    if (options.length && innerWidth <= 760) document.body.classList.add('open')
  }
  function confirm() {
    rewind.stop()
    gesture.cancel()
    motion.clear()
    if (mode === 'freehand') {
      dragging = false
      mouse = null
      return confirmStroke()
    }
    if (mode === 'endpoint') {
      const p = initial()
      app.commit(() => confirmPoint(p))
      redraw()
    } else if (drawing()) {
      const p = initial()
      draw(p)
    } else if (mode === 'paint' && selected !== null && m().faces[selected]) {
      app.commit(() => (m().faces[selected].color = col))
      refreshSelection()
    }
    overlay.updateFields()
  }
  function position(e) {
    if (mode === 'region') {
      const index = regionAt(e)
      if (index === null) return false
      choice = index
      method = 0
      mode = 'pick'
      regionHover = null
      candidate()
      menu()
      return true
    }
    const picking = mode === 'pick' || mode === 'paint'
    const hit = picking
      ? cast(e).intersectObjects(
          model.children.filter(
            (o) =>
              o.isMesh &&
              (!objects.inside ||
                faceOwner(m(), m().faces[o.userData.face]) === objects.inside),
          ),
          false,
        )[0]
      : null
    const target =
      location(e) ?? (hit ? { position: hit.point, snapTarget: null } : null)
    if (target && cursor.locate(target.position, target.snapTarget)) {
      if (stroke.active) {
        stroke.locate(cursor.position)
        updateStroke()
      }
    } else if (!picking) return false
    if (picking) {
      let t = target?.snapTarget
      if (mode === 'pick' && (!snap || e.altKey)) {
        const b = canvas.getBoundingClientRect()
        t = candidatesAt(
          m(),
          cam,
          b.width,
          b.height,
          e.clientX - b.left,
          e.clientY - b.top,
          geometryIndex,
          objects.inside,
          objects.hidden,
        )[0]
      }
      let j = mode === 'pick' && t?.rank === 0 ? t.id : null
      const face = hit ? m().faces[hit.object.userData.face] : null
      const id =
        j !== null
          ? owner(m(), j)
          : t?.curve
            ? owner(m(), t.curve.start)
            : t?.edges.length
              ? owner(m(), m().edges[t.edges[0]][0])
              : face
                ? faceOwner(m(), face)
                : null
      pickedLine =
        mode === 'pick' && j === null
          ? (t?.curve ?? m().edges[t?.edges?.[0]])
          : null
      pickedFace =
        j === null && face && faceOwner(m(), face) === id ? face : null
      if (mode === 'pick' && !objects.inside) {
        objects.pick(id, e.ctrlKey || e.metaKey)
        selected = editing = vertex = null
        refreshSelection()
        changed()
        return true
      }
      if (j !== null && owner(m(), j) !== objects.scope()) j = null
      editing =
        mode === 'pick' &&
        t?.curve &&
        owner(m(), t.curve.start) === objects.scope()
          ? t.curve.id
          : null
      selected =
        !editing &&
        j === null &&
        face &&
        faceOwner(m(), face) === objects.scope()
          ? hit.object.userData.face
          : null
      vertex = j
      refreshSelection()
    }
    changed()
    return true
  }
  // Object selection stays separate from editing the geometry inside it.
  let grip = null
  const gripDot = new T.Mesh(
    new T.SphereGeometry(1, 12, 8),
    new T.MeshBasicMaterial({
      color: 0xffb532,
      transparent: true,
      depthTest: false,
    }),
  )
  gripDot.renderOrder = 9
  gripDot.visible = false
  world.add(gripDot)
  function gripAt(e) {
    if (
      mode !== 'pick' ||
      !objects.inside ||
      measuring ||
      flight ||
      e.shiftKey ||
      e.ctrlKey ||
      e.metaKey
    )
      return null
    cam.updateMatrixWorld()
    const r = canvas.getBoundingClientRect()
    const q = new T.Vector3()
    const distance = (p) => {
      q.copy(p).project(cam)
      if (q.z < -1 || q.z > 1) return Infinity
      return Math.hypot(
        ((q.x + 1) * r.width) / 2 + r.left - e.clientX,
        ((1 - q.y) * r.height) / 2 + r.top - e.clientY,
      )
    }
    const curve = editing && m().curves?.find((c) => c.id === editing)
    if (curve?.control && distance(V(curve.control)) <= 11)
      return { curve, from: V(curve.control) }
    let best = null,
      min = 10,
      depth = Infinity
    const point = new T.Vector3()
    m().points.forEach((xyz, id) => {
      if (owner(m(), id) !== objects.inside) return
      const d = distance(point.fromArray(xyz))
      if (d < min || (d === min && q.z < depth)) {
        min = d
        depth = q.z
        best = { id, from: point.clone() }
      }
    })
    return best
  }
  function indicate(p, active = false) {
    canvas.style.cursor = p ? (active ? 'grabbing' : 'grab') : ''
    gripDot.visible = !!p
    if (p) {
      gripDot.position.copy(p)
      gripDot.scale.setScalar(pixel(p) * 6)
    }
  }
  function moveGrip(e) {
    const { from, curve, id, x, y } = grip
    const dx = e.clientX - x,
      dy = e.clientY - y
    if (!grip.moved && Math.hypot(dx, dy) <= 5) return
    grip.moved = true
    gesture.cancel()
    const p = dragPoint(
      cam,
      'view',
      from,
      dx,
      dy,
      canvas.clientWidth,
      canvas.clientHeight,
    )
    grip.next = null
    if (!p) return
    const xyz = p.toArray()
    const draft = { ...m(), points: m().points.slice() }
    if (!curve) draft.points[id] = xyz
    const lines = []
    let valid = xyz.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6)
    for (const [a, b] of grip.edges) {
      const u = V(draft.points[a]),
        v = V(draft.points[b])
      if (same(u, v)) valid = false
      lines.push(u, v)
    }
    for (const c of grip.curves) {
      const fn = evaluate(draft, curve ? { ...c, control: xyz } : c)
      if (!fn) {
        valid = false
        continue
      }
      const pts = samples(fn)
      for (let i = 1; i < pts.length; i++) lines.push(pts[i - 1], pts[i])
    }
    if (!grip.line) {
      grip.line = new T.LineSegments(
        new T.BufferGeometry(),
        new T.LineBasicMaterial({ depthTest: false, transparent: true }),
      )
      grip.line.renderOrder = 8
      world.add(grip.line)
    }
    const geo = grip.line.geometry
    if (!geo.attributes.position && lines.length) geo.setFromPoints(lines)
    else if (lines.length) {
      if (geo.attributes.position.count < lines.length) {
        geo.dispose()
        grip.line.geometry = new T.BufferGeometry().setFromPoints(lines)
      } else geo.setFromPoints(lines)
    }
    grip.line.visible = lines.length > 0
    grip.line.geometry.setDrawRange(0, lines.length)
    grip.line.frustumCulled = false
    grip.line.material.color.setHex(valid ? 0x0089ed : 0xd93030)
    if (editing) {
      const c = curve ?? grip.curves.find((c) => c.id === editing)
      if (c?.control) {
        const mark = curve ? p : V(c.control)
        handle.position.copy(mark)
        helpers.geometry.setFromPoints([
          V(draft.points[c.start]),
          mark,
          V(draft.points[c.end]),
        ])
      }
    }
    indicate(p, true)
    if (valid) grip.next = xyz
  }
  function finishGrip(commit = false) {
    const g = grip
    grip = null
    indicate(null)
    if (!g) return
    if (g.line) dispose(g.line)
    if (g.moved || g.curve) {
      mouse = null
      validClick = false
      gesture.cancel()
    }
    preview()
    if (!commit || !g.moved || g.source !== m()) return
    if (g.next && g.from.distanceToSquared(V(g.next)) < 1e-12) return
    const { curve, id, next } = g
    const reject = () => toast('无法移动到此处，已保留原位置')
    if (!next) return reject()
    const draft = structuredClone(m())
    if (curve) draft.curves.find((c) => c.id === curve.id).control = next
    else if (!moveVertexTo(draft, id, next)) return reject()
    for (const f of draft.faces) {
      if (
        (curve ? f.sides?.includes(curve.id) : f.ids.includes(id)) &&
        !triangles(draft, f).length
      )
        return reject()
    }
    if (app.commit(() => (app.d.draft = draft))) {
      if (!curve) {
        vertex = id
        editing = selected = null
      }
      pickedLine = pickedFace = null
      cursor.snapTarget = null
    }
    redraw()
  }
  // TrackballControls reads the button mapping on pointerdown, before drawing.
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (grip) stopInput()
      const rotate = e.button === 0 && e.shiftKey
      ctrl.mouseButtons.LEFT = rotate ? ctrl.mouseButtons.RIGHT : null
      if (rotate || e.button === 2) {
        e.preventDefault()
        focusCanvas()
      }
    },
    true,
  )
  canvas.addEventListener('keydown', (e) => {
    if (
      ['BrowserBack', 'BrowserForward'].includes(e.key) ||
      (e.altKey && ['ArrowLeft', 'ArrowRight'].includes(e.key)) ||
      (e.metaKey && ['[', ']'].includes(e.key))
    )
      e.preventDefault()
  })
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 0 && rewind.active) {
      rewind.stop()
      updateStroke()
    }
    if (e.button !== 0 || e.shiftKey) {
      validClick = false
      mouse = null
      if (stroke.active) {
        dragging = false
        updateStroke()
      }
      gesture.cancel()
      return
    }
    focusCanvas()
    motion.clear()
    validClick = false
    dragging = false
    mouse = [e.clientX, e.clientY]
    const hit = gripAt(e)
    if (hit) {
      clearHover()
      const { id, curve } = hit
      grip = {
        ...hit,
        x: e.clientX,
        y: e.clientY,
        source: m(),
        edges: curve ? [] : m().edges.filter((edge) => edge.includes(id)),
        curves: curve
          ? [curve]
          : (m().curves ?? []).filter((c) => c.start === id || c.end === id),
      }
      canvas.setPointerCapture(e.pointerId)
      indicate(hit.from, true)
    }
  })
  canvas.addEventListener('pointermove', (e) => {
    if (grip) return e.buttons === 1 ? moveGrip(e) : stopInput()
    if (!e.buttons) {
      const hit = gripAt(e)
      indicate(hit?.from)
      if (hit?.curve) {
        clearHover()
        return
      }
    }
    gesture.moved(e.clientX, e.clientY)
    if (!measuring && stroke.active && mouse && e.buttons === 1) {
      const dx = e.clientX - mouse[0],
        dy = e.clientY - mouse[1]
      if (!dragging && Math.hypot(dx, dy) <= 5) return
      dragging = true
      gesture.cancel()
      clearHover()
      mouse = [e.clientX, e.clientY]
      const p = dragPoint(
        cam,
        plane,
        cursor.position,
        dx,
        dy,
        canvas.clientWidth,
        canvas.clientHeight,
      )
      if (p && cursor.locate(p)) {
        record(p)
        changed()
      }
      return
    }
    if (
      mouse &&
      e.buttons === 1 &&
      e.pointerType === 'mouse' &&
      !measuring &&
      !stroke.active
    ) {
      const dx = e.clientX - mouse[0],
        dy = e.clientY - mouse[1]
      if (!mouse.pan && Math.hypot(dx, dy) <= 5) return
      gesture.cancel()
      clearHover()
      mouse = [e.clientX, e.clientY]
      mouse.pan = true
      // One CSS pixel at the orbit target's depth, in the camera plane.
      const scale = pixel(ctrl.target)
      const offset = new T.Vector3(-dx, dy, 0)
        .applyQuaternion(cam.quaternion)
        .multiplyScalar(scale)
      cam.position.add(offset)
      ctrl.target.add(offset)
      cam.updateMatrixWorld()
      return
    }
    if (e.buttons) {
      if (mouse && Math.hypot(mouse[0] - e.clientX, mouse[1] - e.clientY) > 5)
        mouse = null
      clearHover()
      return
    }
    if (measuring) tape.move(location(e)?.position.toArray())
    else if (mode === 'region') {
      const index = regionAt(e)
      if (regionHover !== index) {
        regionHover = index
        candidate(index)
      }
    } else hover(e)
  })
  canvas.addEventListener('pointerup', (e) => {
    if (grip) {
      if (e.button !== 0) return stopInput()
      moveGrip(e)
      finishGrip(true)
    }
    if (dragging) {
      dragging = false
      mouse = null
      validClick = false
      updateStroke()
      return
    }
    validClick =
      e.button === 0 &&
      !!mouse &&
      !mouse.pan &&
      Math.hypot(mouse[0] - e.clientX, mouse[1] - e.clientY) <= 5
    if (!validClick) gesture.cancel()
    mouse = null
  })
  canvas.addEventListener('click', (e) => {
    if (e.button !== 0 || !validClick) return
    validClick = false
    if (measuring) {
      if (e.detail < 2) tape.pick(location(e)?.position.toArray())
      return
    }
    gesture.click(e.clientX, e.clientY, e.detail, () => position(e), confirm)
  })
  canvas.addEventListener('pointercancel', stopInput)
  canvas.addEventListener('lostpointercapture', () => {
    if (grip) stopInput()
  })
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (grip) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    },
    { capture: true, passive: false },
  )
  canvas.addEventListener('pointerleave', () => {
    if (grip) return
    indicate(null)
    clearHover()
    gesture.cancel()
    mouse = null
    validClick = false
  })
  canvas.addEventListener('wheel', () => gesture.cancel(), { passive: true })
  function remove() {
    if (!editing && vertex === null && selected === null) return
    app.commit(() => {
      if (editing) {
        m().curves = m().curves.filter((c) => c.id !== editing)
        m().faces = m().faces.filter((f) => !f.sides?.includes(editing))
      } else if (vertex !== null) {
        let adjust = (k) => (k > vertex ? k - 1 : k)
        if (m().curves)
          m().curves = m()
            .curves.filter((c) => c.start !== vertex && c.end !== vertex)
            .map((c) => ({ ...c, start: adjust(c.start), end: adjust(c.end) }))
        m().points.splice(vertex, 1)
        m().owners?.splice(vertex, 1)
        m().edges = m()
          .edges.filter((e) => !e.includes(vertex))
          .map((e) => e.map(adjust))
        m().faces = m()
          .faces.filter((f) => !f.ids.includes(vertex))
          .map((f) => ({
            ...f,
            ids: f.ids.map(adjust),
            ...(f.corners ? { corners: f.corners.map(adjust) } : {}),
          }))
      } else m().faces.splice(selected, 1)
    })
    editing = vertex = selected = null
    if (cursor.position) cursor.locate(cursor.position)
    preview()
    redraw()
  }
  function sweepDialog(curve) {
    const long = (curve ? curve.samples : stroke.samples)?.length > 801
    modal(
      '沿轨迹扫掠',
      `<form id="sweep-form"><p>${curve ? '保留原曲线，生成独立网格。' : '完成当前整笔并生成网格，含已开启的镜像。'}闭合路径自动接缝，每次最多 801 个截面。</p>${long ? '<p>将简化扫掠副本，允许 0.5 mm 偏差，保留关键点和原轨迹。</p>' : ''}
    <label>截面<select name="profile"><option value="circle">圆形</option><option value="rect">矩形</option><option value="triangle">三角形</option><option value="quad">四边形</option></select></label>
    ${pair(...['a', 'b', 'c', 'd'].map((k) => field(k, k, 10, 0.1, 12000, 0.1)))}
    <label><input type="checkbox" name="caps" checked> 开放路径封口</label><p role="alert"></p>
    <div class="actions"><button class="primary">${long ? '简化后扫掠' : '确认扫掠'}</button></div></form>`,
    )
    const form = $('#sweep-form'),
      kind = form.elements.profile
    const inputs = ['a', 'b', 'c', 'd'].map((k) =>
      form.querySelector('[data-key=' + k + ']'),
    )
    kind.onchange = () => {
      const labels = {
        circle: ['直径'],
        rect: ['宽', '高'],
        triangle: ['AB', 'BC', 'CA'],
        quad: ['AB', 'BC', 'CD', 'DA'],
      }[kind.value]
      inputs.forEach((el, i) => {
        el.disabled = i >= labels.length
        el.required = !el.disabled
        const label = el.closest('label')
        label.hidden = el.disabled
        label.style.display = el.disabled ? 'none' : ''
        label.firstChild.textContent = labels[i] ?? ''
      })
    }
    kind.onchange()
    const draw = ghostPreview(form)
    function build() {
      const sizes = inputs
        .filter((el) => !el.disabled)
        .map((el) => el.valueAsNumber)
      const [a, b] = sizes
      const profile =
        kind.value === 'circle'
          ? Array.from({ length: 16 }, (_, i) => [
              (Math.cos((i * Math.PI) / 8) * a) / 2,
              (Math.sin((i * Math.PI) / 8) * a) / 2,
            ])
          : kind.value === 'rect'
            ? polygonVertices([a, b, a, b])
            : polygonVertices(sizes)
      if (!profile) throw Error('截面边长无法闭合')
      if (!curve && stroke.samples.length < 2) throw Error('请先绘制轨迹')
      const draft = curve
        ? m()
        : { points: [stroke.samples[0], stroke.samples.at(-1)] }
      const path = curve ?? stroke.definition(0, 1)
      return sweep(
        sweepPath(samples(evaluate(draft, path)), path.pinned),
        profile,
        form.elements.caps.checked,
      )
    }
    const warning = form.querySelector('[role=alert]')
    function show() {
      kind.onchange()
      draw(null)
      warning.textContent = ''
      if (!form.checkValidity()) return
      try {
        const mesh = build()
        const tmp = blank()
        tmp.faces.push({ ids: [], color: col, sweep: mesh })
        if (!curve && stroke.reflected()) {
          const copy = structuredClone(mesh)
          for (const p of copy.vertices) p[stroke.mirror] *= -1
          copy.indices.reverse()
          tmp.faces.push({ ids: [], color: col, sweep: copy })
        }
        draw(tmp)
      } catch (err) {
        warning.textContent = err.message
      }
    }
    form.oninput = show
    show()
    form.onsubmit = (e) => {
      e.preventDefault()
      try {
        const mesh = build()
        if (curve) {
          if (
            !app.commit(() =>
              m().faces.push(meshFace(mesh, owner(m(), curve.start))),
            )
          )
            throw Error('网格过大')
          redraw()
        } else {
          if (flight) leaveFlight(true, mesh)
          else confirmStroke(mesh)
          if (stroke.active) throw Error('未能提交，请检查轨迹和网格大小')
        }
        $('dialog').close()
      } catch (err) {
        warning.textContent = err.message
      }
    }
  }
  function ghostPreview(form) {
    let ghost
    const dialog = form.closest('dialog')
    dialog.classList.add('preview-form')
    function draw(draft) {
      if (ghost) dispose(ghost)
      ghost = null
      if (!draft) return
      ghost = modelGroup(draft, true)
      for (const obj of ghost.children) {
        Object.assign(obj.material, {
          transparent: true,
          opacity: obj.isMesh ? 0.38 : 0.8,
          depthWrite: false,
        })
      }
      world.add(ghost)
    }
    dialog.addEventListener(
      'close',
      () => {
        draw(null)
        dialog.classList.remove('preview-form')
        if (!flight) focusCanvas()
      },
      { once: true },
    )
    return draw
  }
  function currentPart() {
    const id =
      objects.inside ?? (objects.ids.size === 1 ? [...objects.ids][0] : null)
    return m().parts?.find((p) => p.id === id)
  }
  function formTarget() {
    const d = m()
    if ([...objects.ids].some(objects.protectedPart)) return
    if (mode === 'pick' && !objects.inside && objects.ids.size !== 1) return
    if (
      mode === 'pick' &&
      pickedFace?.form &&
      d.faces.includes(pickedFace) &&
      faceOwner(d, pickedFace) === (objects.inside ?? [...objects.ids][0])
    )
      return { face: pickedFace }
    if (
      mode === 'pick' &&
      pickedLine &&
      owner(d, pickedLine.start ?? pickedLine[0]) ===
        (objects.inside ?? [...objects.ids][0]) &&
      (d.edges.includes(pickedLine) || d.curves?.includes(pickedLine))
    )
      return { line: pickedLine }
    let face =
      d.faces[selected] ?? (d.faces.includes(pickedFace) ? pickedFace : null)
    if (
      face &&
      mode === 'pick' &&
      faceOwner(d, face) !== (objects.inside ?? [...objects.ids][0])
    )
      face = null
    if (!face && mode === 'pick' && currentPart()) {
      const u = unitFor(d, new Set([currentPart().id]))
      if (u.faces.length === 1) face = d.faces[u.faces[0]]
    }
    if (face) return face.form || !face.sweep ? { face } : null
    const line =
      mode === 'freehand'
        ? d.curves?.find((c) => c.id === lastStroke)
        : drawing()
          ? lastLine
          : null
    if (line && (d.edges.includes(line) || d.curves?.includes(line)))
      return { line }
  }
  function solidDialog({ face, line }) {
    const tube = face?.form?.kind === 'tube' || !!line
    const kind = tube ? 'tube' : 'extrude'
    let path, build
    try {
      path =
        face?.form?.path ?? (tube ? pathFor(m(), line) : profileFor(m(), face))
      build = generator(kind, path)
    } catch (e) {
      return toast(e.message)
    }
    const value = face?.form?.value ?? (tube ? 16 : 40)
    modal(
      tube ? '线条粗细' : '拉伸厚度',
      `<form id="solid-form">${field('amount', tube ? '直径' : '厚度 · 负值反向', value, tube ? 0.1 : -12000, 12000, 'any')}<input aria-label="拖动调整" type="range" style="width:100%" min="${tube ? 1 : -500}" max="500" value="${value}"><p role="alert"></p><button class="primary" type="submit">确认成形</button></form>`,
    )
    const form = $('#solid-form'),
      [number, slider] = form.querySelectorAll('input'),
      warning = form.querySelector('[role=alert]')
    number.required = true
    const draw = ghostPreview(form)
    const sourceIndex = m().faces.indexOf(face)
    const source =
      face &&
      model.children.find((o) => o.isMesh && o.userData.face === sourceIndex)
    if (source) {
      source.visible = false
      form
        .closest('dialog')
        .addEventListener('close', () => (source.visible = true), {
          once: true,
        })
    }
    let result
    form.oninput = (e) => {
      if (e?.target === slider) number.value = slider.value
      else slider.value = number.value
      warning.textContent = ''
      draw(null)
      result = null
      if (!form.checkValidity()) return
      try {
        const value = number.valueAsNumber
        const mesh = build(value)
        const id = face
          ? faceOwner(m(), face)
          : owner(m(), line.start ?? line[0])
        result = {
          ...meshFace(mesh, id),
          color: face?.color ?? col,
          form: { kind, path, value },
        }
        draw({ ...blank(), faces: [result] })
      } catch (err) {
        warning.textContent = err.message
        result = null
      }
    }
    form.oninput()
    form.onsubmit = (e) => {
      e.preventDefault()
      if (!result) return
      const index = face ? m().faces.indexOf(face) : m().faces.length
      if (
        index < 0 ||
        !app.commit(() => {
          m().faces[index] = result
        })
      )
        return
      $('dialog').close()
      pickedLine = editing = vertex = null
      pickedFace = result
      selected = null
      redraw()
      changed()
    }
  }
  function shape(k, part = null) {
    const recipe = part?.recipe
    if (part)
      try {
        resizeShape(m(), part)
      } catch (e) {
        return toast(e.message)
      }
    const polygon = k === 'quad' || k === 'triangle'
    const flat = polygon || k === 'circle'
    const labels = polygon
      ? k === 'quad'
        ? ['边 AB', '边 BC', '边 CD', '边 DA']
        : ['边 AB', '边 BC', '边 CA']
      : k === 'cube'
        ? ['宽度', '高度', '进深']
        : k === 'cyl'
          ? ['直径', '高度']
          : ['直径']
    const dims = labels.map((name, i) =>
      field(
        ['width', 'h', 'depth', 'fourth'][i],
        name,
        recipe?.sizes[i] ?? (polygon ? 400 : i ? 400 : 600),
        5,
        12000,
        1,
      ),
    )
    const planes = flat
      ? '<label>绘制平面<select name="plane">' +
        ['XZ', 'XY', 'YZ']
          .map(
            (p) =>
              '<option ' +
              ((recipe?.plane ?? plane) === p ? 'selected' : '') +
              '>' +
              p +
              '</option>',
          )
          .join('') +
        '</select></label>'
      : ''
    const center = recipe?.center ?? cursor.position?.toArray() ?? [0, 0, 0]
    const note = flat
      ? '以图形外接框中心定位。' +
        (k === 'quad' ? '按顺序输入四条边长，自动生成圆内接四边形。' : '')
      : k === 'sphere'
        ? '以球心定位。'
        : '以底面中心定位，Y 为高度方向。'
    modal(
      (part ? '修改' : '添加') +
        shapes.find((row) => row[0] === k)[2] +
        (flat ? ' · 二维面' : ''),
      `<form id="shape-form"><p>${part ? '原位置' : cursor.docked ? '原点' : '空间锚点'} · ${note}</p>${planes}${pair(...dims.slice(0, 2))}${dims.length > 2 ? pair(...dims.slice(2)) : ''}${pair(...['X', 'Y', 'Z'].map((c, i) => field(c, c, center[i], -60000, 60000, 'any', '')))}<p role="alert"></p><div class="actions"><button class="primary" type="submit">${part ? '应用尺寸' : icon('Plus') + '添加到作品'}</button></div></form>`,
    )
    const form = $('#shape-form')
    if (part) {
      const hidden = model.children.filter(
        (o) =>
          o.isMesh && faceOwner(m(), m().faces[o.userData.face]) === part.id,
      )
      for (const o of hidden) o.visible = false
      form.closest('dialog').addEventListener(
        'close',
        () => {
          for (const o of hidden) o.visible = true
        },
        { once: true },
      )
    }
    const inputs = [...form.querySelectorAll('input')]
    inputs.forEach((el) => (el.required = true))
    const draw = ghostPreview(form)
    const warning = form.querySelector('[role=alert]')
    function apply(target, preview = false) {
      const values = inputs.map((el) => el.valueAsNumber)
      if (part && !preview)
        return resizeShape(target, part, {
          shape: recipe.shape,
          center: values.slice(-3),
          sizes: values.slice(0, -3),
          plane: form.querySelector('select')?.value ?? 'XZ',
        })
      const build = preview ? shapeGeometry : primitive
      build(
        target,
        k === 'cube' ? 'box' : k,
        values.slice(-3),
        values.slice(0, -3),
        col,
        form.querySelector('select')?.value,
      )
    }
    form.oninput = () => {
      draw(null)
      warning.textContent = ''
      if (!form.checkValidity()) return
      try {
        const temp = blank()
        apply(temp, true)
        draw(temp)
      } catch {
        warning.textContent = '最长边必须小于其余边长之和，请调整尺寸。'
      }
    }
    form.oninput()
    form.onsubmit = (e) => {
      e.preventDefault()
      if (warning.textContent) return
      if (!app.commit(() => apply(m()))) {
        warning.textContent = '图形添加失败，请检查尺寸和端点数量。'
        return
      }
      $('dialog').close()
      mode = 'pick'
      objects.reset()
      axis = editing = start = control = vertex = selected = origin = null
      choice = method = 0
      cursor.snapTarget = null
      stopInput()
      redraw()
      changed()
      focusCanvas()
    }
  }
  async function exportGlb() {
    const draft = m(),
      name = draft.name
    let g
    try {
      g = centred(draft)
      const meshes = g.children[0].children
      if (!meshes.length || meshes.length !== draft.faces.length)
        return toast('请先修复无效面并确认填面')
      g.scale.setScalar(0.001)
      const { GLTFExporter } = await import(
        'three/addons/exporters/GLTFExporter.js'
      )
      let buf = await new GLTFExporter().parseAsync(g, { binary: true })
      download(name + '.glb', buf, 'model/gltf-binary')
    } catch {
      toast('导出失败，请检查表面')
    } finally {
      if (g) dispose(g)
    }
  }
  function action(a) {
    let [k, i, partId] = a.split(':')
    if (eraseSession || viewing) return
    if (k === 'dimensions') {
      const part = currentPart()
      if (part?.recipe)
        return shape(
          part.recipe.shape === 'box' ? 'cube' : part.recipe.shape,
          part,
        )
      return
    }
    if (k === 'solid') return formTarget() && solidDialog(formTarget())
    if (k === 'views') return viewMenu()
    if (k === 'orient') return changeView(i)
    if (k === 'solo') return inspectWork()
    const boxing = k === 'part' && (i === 'box' || i === 'split')
    if (k === 'paint' && m().parts && !objects.inside) {
      toast('请先选择物体并进入内部，再上色')
      return action('pick')
    }
    if (
      objects.protectedPart(objects.scope()) &&
      ['endpoint', 'curve', 'arc', 'line3', 'freehand', 'paint'].includes(k)
    )
      return toast('画笔物体已隐藏或锁定，请先显示并解锁，或新建物体')
    if (k === 'part' && !boxing) {
      if (flight || paused || stroke.active || start || control)
        return toast('请先完成或取消当前笔画')
      if (measuring) {
        measuring = false
        tape.clear()
      }
      if (
        i === 'fine' &&
        objects.ids.size &&
        ![...objects.ids].some(objects.protectedPart)
      ) {
        stopInput()
        return handles(
          s,
          m(),
          objects.ids,
          cursor.position,
          objects.hidden,
          [model, outline, quick],
          (data) => {
            if (!app.commit(() => (app.d.draft = data))) return false
            pickedLine = pickedFace = null
            cursor.snapTarget = null
            redraw()
            return true
          },
        )
      }
      return objects.act(i, partId)
    }
    if (k === 'eraseBox' || boxing) {
      reference.visible = false
      if (flight || paused || stroke.active || start || control)
        return toast('请先完成或取消当前绘制，暂停的自由曲线需切回自由画笔')
      if (measuring) {
        measuring = false
        tape.clear()
        menu()
      }
      stopInput()
      overlay.hideGuides()
      if (quick) quick.visible = false
      if (guide) guide.visible = false
      helpers.visible = handle.visible = false
      const draft = m()
      if (outline) outline.visible = false
      eraseSession = marquee(
        s,
        draft,
        () => {
          eraseSession = null
          if (outline) outline.visible = true
          if (quick) quick.visible = true
          preview()
          focusCanvas()
        },
        (batch) => {
          if (m() !== draft) return
          if (boxing) return objects.boxed(batch, i === 'split')
          const ok = app.commit(
            () => {
              const next = eraseDraft(draft, batch)
              if (next.parts) {
                const touched = new Set(batch.map((u) => unitOwner(draft, u)))
                for (const id of next.owners) touched.delete(id)
                for (const f of next.faces) if (f.sweep) touched.delete(f.owner)
                prune(next, touched)
              }
              app.d.draft = next
            },
            false,
            true,
          )
          if (ok) {
            if (
              !objects.inside ||
              !m().parts?.some((p) => p.id === objects.inside)
            )
              objects.reset()
            selected = vertex = editing = null
            cursor.snapTarget = null
            choice = method = 0
            overlay.updateFields()
          }
          // A failed transaction can restore a snapshot with new object identities.
          redraw()
          focusCanvas()
        },
        boxing ? (i === 'split' ? '分离部件' : '框选物体') : '',
        boxing
          ? (all, hits) =>
              objects.boxFilter(
                all,
                hits.filter((u) => !objects.protectedPart(unitOwner(draft, u))),
                i === 'split',
              )
          : objects.inside
            ? (all, hits) =>
                hits.filter((u) => unitOwner(draft, u) === objects.inside)
            : (_, hits) =>
                hits.filter((u) => !objects.protectedPart(unitOwner(draft, u))),
      )
      return
    }
    if (k === 'measure') {
      measuring = !measuring
      tape.clear()
      stopInput()
      clearHover()
      menu()
      focusCanvas()
      return
    }
    if (
      measuring &&
      !['in', 'out', 'fit', 'snap', 'inspect', 'grid'].includes(k)
    ) {
      measuring = false
      tape.clear()
      menu()
    }
    switch (k) {
      case 'in':
      case 'out':
        s.zoom(k === 'in' ? 0.8 : 1.25)
        focusCanvas()
        return
      case 'fit':
        return changeView('fit')
      case 'tube': {
        stopInput()
        if (stroke.active) return sweepDialog(null)
        const path = m().curves?.find((c) => c.id === lastStroke)
        if (path) return sweepDialog(path)
        return
      }
      case 'sweep':
        return sweepDialog(m().curves.find((c) => c.id === editing))
      case 'bindings':
        stopInput()
        return configure('free', () => {
          menu()
          focusCanvas()
        })
      case 'flight':
        return enterFlight()
      case 'glb':
        return exportGlb()
      case 'inspect':
        inspect = !inspect
        clearHover()
        break
      case 'snap':
        snap = !snap
        break
      case 'grid':
        grid.visible = !grid.visible
        break
      case 'newDraft':
      case 'table':
        if (
          !app.commit(() => (app.d.draft = k === 'table' ? table() : blank()))
        )
          return
        objects.reset()
        mode = k === 'table' ? 'pick' : 'line3'
        reset()
        focusCanvas()
        return
      case 'shapes':
        expanded = !expanded
        tools()
        if (expanded) $('#tools').scrollTop = $('#tools').scrollHeight
        focusCanvas()
        return
      case 'cube':
      case 'cyl':
      case 'sphere':
      case 'quad':
      case 'triangle':
      case 'circle':
        return shape(k)
      case 'color':
        col = colors[i]
        break
      case 'recolor':
        app.commit(() => (m().faces[selected].color = col))
        break
      case 'next':
        if (mode === 'region') mode = 'pick'
        choice = (choice + 1) % options.length
        method = 0
        break
      case 'method':
        method = (method + 1) % 3
        break
      case 'fill':
        if (mode === 'region') return toast('请先单击选定区域')
        if (
          !options[choice] ||
          !triangles(m(), { ...options[choice], method }).length
        )
          return toast('无法填面，请检查轮廓')
        if (
          !app.commit(() =>
            m().faces.push({ ...options[choice], method, color: col }),
          )
        )
          return
        pickedLine = null
        selected = null
        pickedFace = m().faces.at(-1)
        if (mode === 'pick' && !objects.inside)
          objects.pick(faceOwner(m(), pickedFace), false)
        choice = method = 0
        toast('已生成表面')
        break
      case 'loop':
        if (start && origin) {
          if (axis && !constrain(start, origin, axis).equals(origin))
            return toast('请先解除轴锁定')
          cursor.locate(origin)
          draw(origin, true)
          overlay.updateFields()
        }
        return
      case 'remove':
        return remove()
      case 'saveModel': {
        if (
          (!m().faces.length && !m().points.length) ||
          !m().faces.every((f) => triangles(m(), f).length)
        )
          return toast('请先创建有效表面')
        let copy = structuredClone(m())
        copy.id = uid()
        if (!app.commit(() => app.d.assets.push(copy), false, true))
          return toast('入库未保存，请导出 .zj 备份')
        toast('作品已入库')
        if (copy.faces.length) app.openLibrary()
        else app.manage()
        return
      }
      default:
        freeKeys.clear()
        rewind.stop()
        if (k === 'end') stroke.clear()
        else if (k !== 'freehand' && stroke.active) {
          paused = stroke
          stroke = new Stroke()
          toast('已保留未完成的轨迹，切回自由画笔可续画')
        } else if (k === 'freehand' && paused) {
          stroke = paused
          paused = null
          cursor.locate(stroke.pending ?? stroke.tip)
          overlay.updateFields()
        }
        dragging = false
        updateStroke()
        if (k !== 'pick' && !objects.inside) objects.reset()
        pickedLine = pickedFace = null
        if (mode === 'region') candidate()
        if (k === 'end' && mode === 'region') mode = 'pick'
        if (k !== 'end') mode = k
        axis = editing = start = control = selected = vertex = null
        origin = null
        gesture.cancel()
        motion.clear()
        preview()
    }
    if (k === 'fill') redraw()
    else {
      if (['next', 'method', 'color'].includes(k)) candidate()
      refreshSelection()
    }
    focusCanvas()
  }
  function input(k, v) {
    if (/^rewind[012]$/.test(k)) {
      rewind.rates[+k.at(-1)] = v
      focusCanvas()
      return
    }
    if (k === 'smooth') {
      stroke.smoothing = Number(v)
      updateStroke()
      focusCanvas()
      return
    }
    if (/^control[012]$/.test(k) && editing) {
      if (Number.isFinite(v))
        app.commit(() => {
          m().curves.find((c) => c.id === editing).control[+k.at(-1)] = v
        })
      redraw()
      return
    }
    if (k === 'name' && v) app.commit(() => (m().name = v))
    if (k === 'plane') {
      plane = v
      clearHover()
      focusCanvas()
      gesture.cancel()
    }
    if (k === 'tint') {
      col = v
      candidate()
      menu()
    }
    if (/^p[0-2]$/.test(k) && vertex !== null) {
      app.commit(() => {
        if (!moveVertex(m(), vertex, +k[1], v))
          toast('移动会破坏曲面或导致边界退化，已保留原位置')
      })
      cursor.locate(V(m().points[vertex]), vertex)
      changed()
      redraw()
    }
  }
  reset()
  focusCanvas()
  return {
    action,
    reset,
    input,
    get unfinished() {
      return !!paused || stroke.active
    },
    resolveStroke(finish) {
      if (paused) action('freehand')
      if (finish) confirmStroke()
      else action('end')
      return !stroke.active
    },
    pauseForHelp: stopInput,
    get inFlight() {
      return !!flight
    },
    key(e) {
      if (grip) {
        if (e.key === 'Escape') stopInput()
        return
      }
      if (flight) return flight.down(e)
      if (measuring && e.key === 'Escape') return action('measure')
      if (e.key === 'Alt' && pointer) hover(pointer, true)
      if (
        e.key === 'Tab' &&
        hits.length > 1 &&
        (e.target === canvas || e.target === document.body)
      ) {
        e.preventDefault()
        gesture.cancel()
        index = (index + (e.shiftKey ? -1 : 1) + hits.length) % hits.length
        showHit()
        if (measuring) tape.move(hits[index].position.toArray())
        return
      }
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.target?.matches(
          'input,textarea,select,button,summary,a,[contenteditable=true]',
        )
      )
        return
      if (measuring) return
      const actionKey = mode === 'freehand' ? freeKeys.down(e) : movementKey(e)
      if (actionKey === 'u' && stroke.active) {
        e.preventDefault()
        if (!e.repeat) {
          motion.clear()
          gesture.cancel()
          dragging = false
          mouse = null
          validClick = false
          rewind.down(performance.now())
        }
        return
      }
      const k = actionKey
      if (k && k !== 'u') {
        if (rewind.active) {
          e.preventDefault()
          return
        }
        e.preventDefault()
        if (!e.repeat)
          motion.down(k, mode !== 'freehand' && e.shiftKey, performance.now())
        return
      }
      if (mode !== 'freehand' && e.key === 'Shift')
        motion.setShift(e.shiftKey, performance.now())
      if (e.repeat) return
      if (mode === 'line3' && /^[xyz]$/i.test(e.key)) {
        e.preventDefault()
        gesture.cancel()
        axis = axis === e.key.toLowerCase() ? null : e.key.toLowerCase()
        changed()
        menu()
        return
      }
      if (['1', '2', '3'].includes(e.key)) {
        e.preventDefault()
        gesture.cancel()
        motion.tick(performance.now())
        cursor.precision(+e.key)
        ;[settings.angle, settings.rate] = turns[e.key]
        overlay.updateFields()
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        confirm()
      }
      if (e.key === 'Escape') {
        stopInput()
        if (stroke.pending) {
          cursor.locate(stroke.tip)
          stroke.pending = null
          updateStroke()
          changed()
          return
        }
        action('end')
      }
      if (e.key === 'Delete') {
        if (mode === 'pick' && !objects.inside && objects.ids.size)
          action('part:delete')
        else remove()
      }
    },
    dispose() {
      for (const region of regions) dispose(region)
      eraseSession?.()
      overlay.dispose()
      flight?.dispose()
      flight = null
      stopInput()
      document.removeEventListener('keyup', releaseInput)
      document.removeEventListener('focusin', focusChanged)
      document.removeEventListener('visibilitychange', visibilityChanged)
      window.removeEventListener('blur', stopInput)
      s.destroy()
    },
  }
}

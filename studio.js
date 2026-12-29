import { candidatesAt } from './studio/snap.js'
import { confirmVertex } from './studio/topology.js'
import * as T from 'three'
import { scene, unavailable, dispose } from './scene'
import { SpatialAnchor, cameraDirection, planePoint } from './studio/anchor.js'
import { AnchorMotion, ConfirmGesture, movementKey } from './studio/input.js'
import { anchorOverlay } from './studio/overlay.js'
import { blank, uid, clamp } from './geometry'
import {
  fitDraft,
  V,
  colors,
  same,
  point,
  edge,
  modelGroup,
  centred,
  candidates,
  primitive,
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
  let mode = 'line3',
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
    model,
    guide,
    quick,
    mouse,
    validClick = false
  const m = () => app.d.draft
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
  $('#stage').insertAdjacentHTML(
    'beforeend',
    '<div class="axis"><b style="color:#b05632">X</b>　<b style="color:#517936">Y 高度</b>　<b style="color:#3969ae">Z</b>　·　mm</div>',
  )
  const ring = document.createElement('span')
  ring.className = 'snap-ring'
  ring.hidden = true
  $('#stage').append(ring)
  const highlight = new T.LineSegments(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({
      color: 0x00bc62,
      depthTest: false,
      transparent: true,
    }),
  )
  const buffer = new T.BufferAttribute(new Float32Array(12), 3)
  highlight.geometry.setAttribute('position', buffer)
  highlight.frustumCulled = false
  highlight.renderOrder = 6
  highlight.visible = false
  world.add(highlight)
  let pointer = null,
    hits = [],
    index = 0
  function clearHover() {
    pointer = null
    hits = []
    index = 0
    ring.hidden = true
    highlight.visible = false
  }
  function showHit() {
    const hit = hits[index]
    ring.hidden = !hit
    highlight.visible = !!hit?.edges.length
    if (!hit) return
    const q = hit.position.clone().project(cam)
    ring.style.left = ((1 + q.x) * canvas.clientWidth) / 2 + 'px'
    ring.style.top = ((1 - q.y) * canvas.clientHeight) / 2 + 'px'
    ring.textContent =
      ['端点', '交点', '中点', '线段'][hit.rank] +
      (hits.length > 1 ? ' ' + (index + 1) + '/' + hits.length : '')
    if (highlight.visible) {
      const pts = hit.edges.flatMap((k) =>
        m().edges[k].map((j) => V(m().points[j])),
      )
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
      snap && !disabled
        ? candidatesAt(
            m(),
            cam,
            b.width,
            b.height,
            e.clientX - b.left,
            e.clientY - b.top,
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
    if (index >= hits.length) index = 0
    showHit()
    return hits[index]
  }
  const cursor = new SpatialAnchor(),
    gesture = new ConfirmGesture()
  canvas.tabIndex = 0
  canvas.setAttribute('aria-label', '家具工坊三维绘制画布')
  const focusCanvas = () => canvas.focus({ preventScroll: true })
  const drawing = () => ['line3', 'curve'].includes(mode)
  const initial = () =>
    cursor.undock(cam, ctrl.target, canvas.clientWidth, canvas.clientHeight)
  const changed = () => {
    preview()
    overlay.updateFields()
  }
  const motion = new AnchorMotion((keys, shift, seconds) => {
    gesture.cancel()
    clearHover()
    const delta = cameraDirection(cam, keys, shift).multiplyScalar(
      seconds === null ? cursor.step : seconds * cursor.speed,
    )
    if (delta.lengthSq() && cursor.move(delta, initial())) changed()
  })
  const overlay = anchorOverlay({
    stage: $('#stage'),
    world,
    cam,
    canvas,
    anchor: cursor,
    onFocus: () => motion.clear(),
    onCoordinate(i, value) {
      gesture.cancel()
      const p = initial()
      p.setComponent(i, value)
      if (cursor.locate(p)) changed()
    },
    onPrecision(i) {
      gesture.cancel()
      cursor.precision(i)
      overlay.updateFields()
    },
    onConfigure(k, v) {
      gesture.cancel()
      cursor.configure(k, v)
      overlay.updateFields()
    },
  })
  const stopInput = () => {
    clearHover()
    motion.clear()
    gesture.cancel()
    mouse = null
    validClick = false
  }
  const releaseInput = (e) => {
    if (e.key === 'Alt' && pointer) hover(pointer, false)
    const k = movementKey(e)
    if (k) motion.up(k, e.shiftKey, performance.now())
    else if (e.key === 'Shift') motion.setShift(e.shiftKey, performance.now())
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
    if (
      document.hidden ||
      $('dialog').open ||
      document.activeElement?.matches(
        'input,textarea,select,[contenteditable=true]',
      )
    )
      motion.clear()
    else motion.tick(performance.now())
    overlay.render(motion.active, model)
  }
  function fit() {
    let { v, span } = fitDraft(m())
    ctrl.target.copy(v)
    cam.up.set(0, 1, 0)
    cam.position
      .copy(v)
      .add(new T.Vector3(0.72, 0.59, 1.28).multiplyScalar(span))
    cam.lookAt(v)
    ctrl.update()
  }
  function reset() {
    start = control = vertex = selected = null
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
    model = modelGroup(m(), true, selected)
    world.add(model)
    let g = new T.BufferGeometry().setFromPoints(m().points.map(V))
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
    options = candidates(m())
    choice = clamp(choice, 0, Math.max(0, options.length - 1))
    candidate()
    menu()
  }
  function candidate() {
    if (quick) dispose(quick)
    quick = null
    if (!options[choice]) return
    let geo = new T.BufferGeometry().setFromPoints(
      triangles(m(), { ids: options[choice], method }),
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
  function menu() {
    $('#tools').innerHTML = rail(
      [
        ['pick', 'MousePointer2', '选择'],
        ['endpoint', 'PlusCircle', '端点'],
        ['line3', 'PenLine', '直线'],
        ['curve', 'Spline', '曲线'],
        ['paint', 'PaintBucket', '上色'],
        null,
        ['cube', 'Box', '方体'],
        ['cyl', 'Cylinder', '圆柱'],
      ],
      mode,
    )
    $('#top').innerHTML = controls(
      `<div class="float end">${B('snap', 'Magnet', '', snap ? 'on' : '', '几何吸附')}${B('grid', 'Grid3x3', '', grid.visible ? 'on' : '', '显示网格')}${B('newDraft', 'FilePlus2', '新作')}</div>`,
    )
    $('#foot').innerHTML = bottom()
    let hh =
      mode === 'endpoint'
        ? '定位端点 · Enter / 双击确认'
        : mode === 'pick'
          ? '选择顶点或面'
          : mode === 'paint'
            ? '单击选面 · Enter / 双击上色'
            : mode === 'curve'
              ? control
                ? '定位终点 · Enter / 双击确认'
                : start
                  ? '定位控制点 · Enter / 双击确认'
                  : '定位起点 · Enter / 双击确认'
              : start
                ? '定位续画 · Enter / 双击确认 · Esc 收笔'
                : '单击定位 · Enter / 双击落笔'
    $('#hint').innerHTML = `<div class="float">${hh} · 右键旋转</div>`
    let draft = m(),
      n = options[choice]?.length,
      f = draft.faces[selected]
    let html = `<h2>家具工坊<small>${draft.points.length} 点 · ${draft.edges.length} 边 · ${draft.faces.length} 面</small></h2>${nameField(draft.name, 'name', '作品名称')}`
    if (n)
      html += `<div class="tip" style="margin-top:16px">闭合轮廓 ${choice + 1} / ${options.length} · ${n} 边${options.length > 1 ? B('next', null, '下一个', 'line') : ''}${n === 4 ? B('method', null, ['对角线 A', '对角线 B', '双线性曲面'][method], 'line wide') : ''}${B('fill', 'Check', '确认填面', 'primary wide')}</div>`
    if (vertex !== null) {
      let p = draft.points[vertex]
      html +=
        section('顶点坐标') +
        pair(
          ...p.map((v, i) =>
            field('p' + i, ['X', 'Y 高度', 'Z'][i], v, -60000, 60000, 1, ''),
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
    if (['curve', 'line3', 'endpoint'].includes(mode))
      html +=
        section('绘制平面') +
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
          : '') +
        `<p>${mode === 'endpoint' ? '确认后创建或复用端点，并拆分经过该点的线段。' : mode === 'curve' ? '依次确认起点、控制点和终点。' : '确认起点后逐点连线。'}单击只移动锚点，Enter 或双击确认。W/S 深度，A/D 左右，空格/Shift+空格 上下，1/2/3 切换精度，右键旋转。Tab 切换候选，按住 Alt 暂停吸附。</p>`
    html += `<hr>${B('table', 'Armchair', '载入可编辑边桌', 'line wide')}<div style="margin-top:10px">${B('glb', 'Download', '导出 GLB 模型', 'wide', '导出 GLB 模型', !draft.faces.length)}</div>`
    panel(
      html,
      B(
        'saveModel',
        'PackagePlus',
        '存入仓库',
        'primary wide',
        '存入仓库',
        !draft.faces.length,
      ),
    )
    app.history()
  }
  function location(e) {
    const hit = hover(e)
    if (hit) return { position: hit.position, snapTarget: hit }
    const p = planePoint(cam, ctrl.target, s.ndc(e), plane, cursor.position)
    return p ? { position: p, snapTarget: null } : null
  }
  function linePts(p) {
    return control
      ? new T.QuadraticBezierCurve3(start, control, p).getPoints(12)
      : [start, p]
  }
  function preview() {
    const p = cursor.position
    if (!drawing() || !p || !start) {
      if (guide) guide.visible = false
      return
    }
    if (!guide) {
      const geo = new T.BufferGeometry()
      geo.setAttribute(
        'position',
        new T.BufferAttribute(new Float32Array(13 * 3), 3),
      )
      guide = new T.Line(
        geo,
        new T.LineBasicMaterial({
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
    guide.visible = true
  }
  let origin = null
  function draw(p, closing = false) {
    if (!p) return toast('请旋转视角后再落笔')
    if (!start) {
      if (m().edges.length) {
        const edges = m().edges
        app.commit(() => confirmVertex(m(), p, true))
        if (m().edges !== edges) redraw()
      }
      origin = start = p.clone()
      preview()
      menu()
      return
    }
    if (same(start, p)) return
    if (mode === 'curve' && !control && !closing) {
      control = p.clone()
      preview()
      menu()
      return
    }
    let ps = linePts(p)
    app.commit(() => {
      let a = confirmVertex(m(), ps[0])
      const end = confirmVertex(m(), ps.at(-1))
      for (let q of ps.slice(1)) {
        let b = q === ps.at(-1) ? end : point(m(), q.toArray())
        edge(m(), a, b)
        a = b
      }
    })
    start = closing || same(origin, p) ? null : p.clone()
    control = null
    choice = method = 0
    preview()
    redraw()
    if (options.length && innerWidth <= 760) document.body.classList.add('open')
  }
  function confirm() {
    gesture.cancel()
    motion.clear()
    if (mode === 'endpoint') {
      const p = initial()
      app.commit(() => confirmVertex(m(), p))
      redraw()
    } else if (drawing()) {
      const p = initial()
      draw(p)
    } else if (mode === 'paint' && selected !== null && m().faces[selected]) {
      app.commit(() => (m().faces[selected].color = col))
      redraw()
    }
    overlay.updateFields()
  }
  function position(e) {
    const target = location(e)
    if (!target || !cursor.locate(target.position, target.snapTarget))
      return false
    if (mode === 'pick' || mode === 'paint') {
      let j = null
      if (mode === 'pick') {
        if (target.snapTarget?.rank === 0) j = target.snapTarget.id
        else if (!snap || e.altKey) {
          const b = canvas.getBoundingClientRect()
          j =
            candidatesAt(
              { points: m().points, edges: [] },
              cam,
              b.width,
              b.height,
              e.clientX - b.left,
              e.clientY - b.top,
            )[0]?.id ?? null
        }
      }
      const hit = cast(e).intersectObjects(
        model.children.filter((o) => o.isMesh),
        false,
      )[0]
      selected = j === null && hit ? hit.object.userData.face : null
      vertex = j

      redraw()
    }
    changed()
    return true
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) {
      gesture.cancel()
      return
    }
    focusCanvas()
    motion.clear()
    validClick = false
    mouse = [e.clientX, e.clientY]
  })
  canvas.addEventListener('pointermove', (e) => {
    gesture.moved(e.clientX, e.clientY)
    if (e.buttons) {
      if (mouse && Math.hypot(mouse[0] - e.clientX, mouse[1] - e.clientY) > 5)
        mouse = null
      clearHover()
      return
    }
    hover(e)
  })
  canvas.addEventListener('pointerup', (e) => {
    validClick =
      e.button === 0 &&
      !!mouse &&
      Math.hypot(mouse[0] - e.clientX, mouse[1] - e.clientY) <= 5
    if (!validClick) gesture.cancel()
    mouse = null
  })
  canvas.addEventListener('click', (e) => {
    if (e.button !== 0 || !validClick) return
    validClick = false
    gesture.click(e.clientX, e.clientY, e.detail, () => position(e), confirm)
  })
  canvas.addEventListener('pointercancel', stopInput)
  canvas.addEventListener('pointerleave', () => {
    clearHover()
    gesture.cancel()
    mouse = null
    validClick = false
  })
  canvas.addEventListener('wheel', () => gesture.cancel(), { passive: true })
  function remove() {
    if (vertex === null && selected === null) return
    app.commit(() => {
      if (vertex !== null) {
        let adjust = (k) => (k > vertex ? k - 1 : k)
        m().points.splice(vertex, 1)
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
    vertex = selected = null
    if (cursor.position) cursor.locate(cursor.position)
    preview()
    redraw()
  }
  function shape(k) {
    let box = k === 'cube'
    modal(
      box ? '添加长方体' : '添加圆柱',
      `<p>以底面中心为定位点，Y 为高度方向。</p>${pair(field('width', box ? '宽度' : '直径', 600, 5, 12000), field('h', '高度', 400, 5, 12000), ...(box ? [field('depth', '进深', 400, 5, 12000)] : []))}${pair(...['X', 'Y', 'Z'].map((c) => field(c, c, 0, -12000, 12000, 10, '')))}<div class="actions">${B('add:' + k, 'Plus', '添加到作品', 'primary')}</div>`,
    )
  }
  async function exportGlb() {
    try {
      const { GLTFExporter } = await import(
        'three/addons/exporters/GLTFExporter.js'
      )
      let g = centred(m())
      g.scale.setScalar(0.001)
      let buf = await new GLTFExporter().parseAsync(g, { binary: true })
      download(m().name + '.glb', buf, 'model/gltf-binary')
      dispose(g)
    } catch {
      toast('导出失败，请检查表面')
    }
  }
  function action(a) {
    let [k, i] = a.split(':')
    switch (k) {
      case 'in':
      case 'out':
        s.zoom(k === 'in' ? 0.8 : 1.25)
        focusCanvas()
        return
      case 'fit':
        fit()
        focusCanvas()
        return
      case 'glb':
        return exportGlb()
      case 'snap':
        snap = !snap
        break
      case 'grid':
        grid.visible = !grid.visible
        break
      case 'newDraft':
      case 'table':
        app.commit(() => (app.d.draft = k === 'table' ? table() : blank()))
        mode = k === 'table' ? 'pick' : 'line3'
        reset()
        focusCanvas()
        return
      case 'cube':
      case 'cyl':
        return shape(k)
      case 'add': {
        const val = (n) => {
          let el = $(`dialog [data-key="${n}"]`)
          return clamp(+el.value, +el.min, +el.max)
        }
        app.commit(() =>
          primitive(
            m(),
            i === 'cube' ? 'box' : 'cyl',
            ['X', 'Y', 'Z'].map(val),
            [val('width'), val('h'), val(i === 'cube' ? 'depth' : 'width')],
            col,
          ),
        )
        mode = 'pick'
        reset()
        focusCanvas()
        return
      }
      case 'color':
        col = colors[i]
        break
      case 'recolor':
        app.commit(() => (m().faces[selected].color = col))
        break
      case 'next':
        choice = (choice + 1) % options.length
        method = 0
        break
      case 'method':
        method = (method + 1) % 3
        break
      case 'fill':
        app.commit(() =>
          m().faces.push({ ids: options[choice], method, color: col }),
        )
        choice = method = 0
        toast('已生成表面')
        break
      case 'loop':
        if (start && origin) {
          cursor.locate(origin)
          draw(origin, true)
          overlay.updateFields()
        }
        return
      case 'remove':
        return remove()
      case 'saveModel': {
        if (!m().faces.some((f) => triangles(m(), f).length))
          return toast('请先创建有效表面')
        let copy = structuredClone(m())
        copy.id = uid()
        app.commit(() => app.d.assets.push(copy))
        toast('作品已入库，点击「摆放」添加到房间')
        app.go('space', 'store')
        return
      }
      default:
        if (k !== 'end') mode = k
        start = control = selected = vertex = null
        origin = null
        gesture.cancel()
        motion.clear()
        preview()
    }
    redraw()
    focusCanvas()
  }
  function input(k, v) {
    if (k === 'name' && v) app.commit(() => (m().name = v))
    if (k === 'plane') {
      plane = v
      gesture.cancel()
    }
    if (k === 'tint') {
      col = v
      candidate()
      menu()
    }
    if (/^p[0-2]$/.test(k) && vertex !== null) {
      app.commit(() => (m().points[vertex][+k[1]] = v))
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
    key(e) {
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
      const k = movementKey(e)
      if (k) {
        e.preventDefault()
        if (!e.repeat) motion.down(k, e.shiftKey, performance.now())
        return
      }
      if (e.key === 'Shift') motion.setShift(e.shiftKey, performance.now())
      if (e.repeat) return
      if (['1', '2', '3'].includes(e.key)) {
        e.preventDefault()
        gesture.cancel()
        motion.tick(performance.now())
        cursor.precision(+e.key)
        overlay.updateFields()
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        confirm()
      }
      if (e.key === 'Escape') {
        stopInput()
        action('end')
      }
      if (e.key === 'Delete') remove()
    },
    dispose() {
      stopInput()
      document.removeEventListener('keyup', releaseInput)
      document.removeEventListener('focusin', focusChanged)
      document.removeEventListener('visibilitychange', visibilityChanged)
      window.removeEventListener('blur', stopInput)
      s.destroy()
    },
  }
}

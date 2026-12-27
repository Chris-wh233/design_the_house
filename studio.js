import * as T from 'three'
import { scene, unavailable, dispose } from './scene'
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
    anchor = null,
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
    marker,
    quick,
    mouse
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
  const dot = (color, size) => {
    let g = new T.BufferGeometry().setFromPoints([new T.Vector3()])
    let item = new T.Points(
      g,
      new T.PointsMaterial({
        size,
        color,
        depthTest: false,
        sizeAttenuation: false,
        transparent: true,
      }),
    )
    item.renderOrder = 5
    world.add(item)
    return item
  }
  marker = dot('#00876d', 11)
  marker.visible = false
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
    anchor = control = vertex = selected = null
    method = choice = 0
    preview()
    redraw()
    fit()
  }
  function redraw() {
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
      `<div class="float end">${B('snap', 'Magnet', '', snap ? 'on' : '', '吸附顶点')}${B('grid', 'Grid3x3', '', grid.visible ? 'on' : '', '显示网格')}${B('newDraft', 'FilePlus2', '新作')}</div>`,
    )
    $('#foot').innerHTML = bottom()
    let hh =
      mode === 'pick'
        ? '选择顶点或面'
        : mode === 'paint'
          ? '点击模型表面上色'
          : mode === 'curve'
            ? control
              ? '点击终点'
              : anchor
                ? '点击控制点'
                : '点击起点'
            : anchor
              ? '点击续画 · Esc 收笔'
              : '左键落笔'
    $('#hint').innerHTML = `<div class="float">${hh} · 右键旋转</div>`
    let draft = m(),
      n = options[choice]?.length,
      f = draft.faces[selected]
    let html = `<h2>家具工坊<small>${draft.edges.length} 边 · ${draft.faces.length} 面</small></h2>${nameField(draft.name, 'name', '作品名称')}`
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
    if (['curve', 'line3'].includes(mode))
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
        (anchor
          ? pair(
              B('end', 'Check', '结束连线', 'line'),
              B('loop', 'Pentagon', '闭合', 'line'),
            )
          : '') +
        `<p>${mode === 'curve' ? '依次点起点、控制点和终点。' : '左键逐点绘制。'}右键拖动旋转，下一笔从前一顶点所在的平面延伸。吸附起点后可填面。</p>`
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
  function near(e) {
    let b = canvas.getBoundingClientRect(),
      max = 13,
      best = null
    m().points.forEach((p, i) => {
      let v = V(p).project(cam)
      if (Math.abs(v.z) > 1) return
      let d = Math.hypot(
        ((v.x + 1) * b.width) / 2 + b.left - e.clientX,
        ((1 - v.y) * b.height) / 2 + b.top - e.clientY,
      )
      if (d < max) {
        best = i
        max = d
      }
    })
    return best
  }
  function location(e) {
    let j = snap && !e.altKey ? near(e) : null
    if (j !== null) return V(m().points[j])
    let normal =
      plane === 'view'
        ? cam.getWorldDirection(new T.Vector3())
        : V(plane === 'XZ' ? [0, 1, 0] : plane === 'XY' ? [0, 0, 1] : [1, 0, 0])
    let base = anchor || (plane === 'view' ? ctrl.target : new T.Vector3())
    let p = cast(e).ray.intersectPlane(
      new T.Plane().setFromNormalAndCoplanarPoint(normal, base),
      new T.Vector3(),
    )
    if (!p || p.length() > 65000) return null
    return p
  }
  function linePts(p) {
    return control
      ? new T.QuadraticBezierCurve3(anchor, control, p).getPoints(12)
      : [anchor, p]
  }
  function preview(p) {
    if (guide) dispose(guide)
    guide = null
    marker.visible = !!p
    if (!p) return
    marker.position.copy(p)
    if (anchor) {
      guide = new T.Line(
        new T.BufferGeometry().setFromPoints(linePts(p)),
        new T.LineBasicMaterial({
          color: 0x078776,
          transparent: true,
          depthTest: false,
        }),
      )
      guide.renderOrder = 3
      world.add(guide)
    }
  }
  let origin = null
  function draw(p, closing = false) {
    if (!p) return toast('请旋转视角后再落笔')
    if (!anchor) {
      origin = anchor = p
      menu()
      return
    }
    if (same(anchor, p)) return
    if (mode === 'curve' && !control && !closing) {
      control = p
      menu()
      return
    }
    let ps = linePts(p)
    app.commit(() => {
      let a = point(m(), ps[0].toArray())
      for (let q of ps.slice(1)) {
        let b = point(m(), q.toArray())
        edge(m(), a, b)
        a = b
      }
    })
    anchor = closing || same(origin, p) ? null : p
    control = null
    choice = method = 0
    preview()
    redraw()
    if (options.length && innerWidth <= 760) document.body.classList.add('open')
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!e.button) mouse = [e.clientX, e.clientY]
  })
  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons) return
    if (['line3', 'curve'].includes(mode)) preview(location(e))
  })
  canvas.addEventListener('pointerup', (e) => {
    if (
      e.button ||
      !mouse ||
      Math.hypot(mouse[0] - e.clientX, mouse[1] - e.clientY) > 5
    )
      return
    mouse = null
    if (['line3', 'curve'].includes(mode)) draw(location(e))
    else {
      let j = mode === 'pick' ? near(e) : null
      let hit = cast(e).intersectObjects(
        model.children.filter((o) => o.isMesh),
        false,
      )[0]
      selected = j === null && hit ? hit.object.userData.face : null
      vertex = j
      if (vertex !== null) preview(V(m().points[j]))
      else preview()
      if (selected !== null && mode === 'paint')
        app.commit(() => (m().faces[selected].color = col))
      redraw()
    }
  })
  canvas.addEventListener('pointerleave', () => {
    if (mode !== 'pick') preview()
  })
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
          .map((f) => ({ ...f, ids: f.ids.map(adjust) }))
      } else m().faces.splice(selected, 1)
    })
    vertex = selected = null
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
        return
      case 'fit':
        fit()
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
        if (anchor && origin) draw(origin, true)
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
        anchor = control = selected = vertex = null
        preview()
    }
    redraw()
  }
  function input(k, v) {
    if (k === 'name' && v) app.commit(() => (m().name = v))
    if (k === 'plane') plane = v
    if (k === 'tint') {
      col = v
      candidate()
      menu()
    }
    if (/^p[0-2]$/.test(k) && vertex !== null) {
      app.commit(() => (m().points[vertex][+k[1]] = v))
      preview(V(m().points[vertex]))
      redraw()
    }
  }
  reset()
  return {
    action,
    reset,
    input,
    key(e) {
      if (e.key === 'Escape') action('end')
      if (e.key === 'Delete') remove()
    },
    dispose() {
      s.destroy()
    },
  }
}

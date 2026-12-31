import {
  decorate,
  lighting,
  wallFit,
  clearance,
  swap,
  surfacePanel,
  lightPanel,
  capture,
  exportScene,
} from './presentation.js'
import * as T from 'three'
import { frameBox, scene, dispose, unavailable } from './scene.js'
import { V, centred } from './model.js'
import { uid, dist, length, nearest, inRoom, clamp } from './geometry.js'
import {
  $,
  B,
  icon,
  esc,
  field,
  pair,
  section,
  panel,
  rail,
  rows,
  controls,
  bottom,
  toast,
} from './ui.js'
function material(tile, style = {}) {
  if (style.floor === 'plain')
    return new T.MeshStandardMaterial({
      color: style.ground ?? '#eeeae2',
      roughness: 0.94,
      side: T.DoubleSide,
    })
  if (style.floor === 'wood' || style.floor === 'tile')
    tile = style.floor === 'tile'
  let c = document.createElement('canvas')
  c.width = c.height = 512
  let g = c.getContext('2d')
  g.fillStyle = tile ? '#e0e4e1' : '#e4cdb0'
  g.fillRect(0, 0, 512, 512)
  let seed = 74,
    rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  if (tile) {
    g.strokeStyle = '#bdc5c0'
    g.lineWidth = 2
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) g.strokeRect(i * 128, j * 128, 128, 128)
  } else
    for (let y = 0; y < 512; y += 32) {
      let shift = Math.floor(rand() * 240)
      for (let x = shift - 256; x < 512; x += 256) {
        g.fillStyle = `rgba(130,73,28,${rand() * 0.12})`
        g.fillRect(x, y, 256, 32)
        g.strokeStyle = '#a7835855'
        g.lineWidth = 0.9
        g.strokeRect(x, y, 256, 32)
        for (let i = 0; i < 44; i++) {
          g.fillStyle = rand() > 0.5 ? '#fff2d92e' : '#91603a1c'
          g.fillRect(x + rand() * 195, y + rand() * 31, rand() * 70, 0.8)
        }
      }
    }
  let map = new T.CanvasTexture(c)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.repeat.setScalar(1 / 2000)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return new T.MeshStandardMaterial({
    map,
    color: style.ground ?? '#ffffff',
    roughness: 0.86,
    side: T.DoubleSide,
  })
}
// Each solid wall piece uses its real elevation, including lintels and sills.
export function placementWarning(
  [x, y, z],
  radians,
  [width, height, depth],
  ceiling,
  pieces,
) {
  const ux = Math.cos(radians),
    uz = -Math.sin(radians)
  const wall = pieces.some(({ cx, cz, low, high, c, s, w, d }) => {
    if (y >= high || y + height <= low) return false
    const dx = x - cx,
      dz = z - cz
    const along = Math.abs(c * ux + s * uz),
      across = Math.abs(c * uz - s * ux)
    // Separating axes of the two oriented footprints. Contact is allowed.
    return (
      Math.abs(dx * c + dz * s) * 2 <
        w + width * along + depth * across - 1e-6 &&
      Math.abs(dz * c - dx * s) * 2 <
        d + width * across + depth * along - 1e-6 &&
      Math.abs(dx * ux + dz * uz) * 2 < width + w * along + d * across - 1e-6 &&
      Math.abs(dz * ux - dx * uz) * 2 < depth + w * across + d * along - 1e-6
    )
  })
  return [wall && '可能碰墙', y + height > ceiling + 1e-6 && '超出层高']
    .filter(Boolean)
    .join(' · ')
}
export function house(d, rs) {
  let root = new T.Group(),
    floor = [],
    ceil = [],
    walls = []
  for (let r of rs) {
    let path = (ps) => ps.map((p) => new T.Vector2(p[0], -p[1])),
      shape = new T.Shape(path(r.ps))
    shape.holes = r.holes.map((ps) => new T.Path(path(ps)))
    let geo = new T.ShapeGeometry(shape)
    geo.rotateX(-Math.PI / 2)
    let f = new T.Mesh(
        geo,
        material(/卫|厨房|阳台|浴/.test(r.meta.name), d.style),
      ),
      c = new T.Mesh(
        geo,
        new T.MeshStandardMaterial({ color: 0xfdfbf8, side: T.DoubleSide }),
      )
    c.position.y = d.height
    root.add(f, c)
    floor.push(f)
    ceil.push(c)
  }
  let wallMat = new T.MeshStandardMaterial({
      color: d.style?.wall ?? 0xf5f3ed,
      roughness: 0.95,
    }),
    capMat = new T.MeshStandardMaterial({ color: 0x66747a })
  const pieces = []
  for (let w of d.walls) {
    let L = length(w),
      obj = new T.Group(),
      [x, y] = w.a
    obj.position.set(x, 0, y)
    obj.rotation.y = -Math.atan2(w.b[1] - y, w.b[0] - x)
    function piece(a, b, low, high) {
      if (high - low < 1 || b - a < 1) return
      let g = new T.BoxGeometry(b - a, high - low, d.thick)
      let o = new T.Mesh(g, [
        wallMat,
        wallMat,
        high === d.height ? capMat : wallMat,
        wallMat,
        wallMat,
        wallMat,
      ])
      o.position.set((a + b) / 2, (low + high) / 2, 0)
      obj.add(o)
      const c = Math.cos(obj.rotation.y),
        s = -Math.sin(obj.rotation.y)
      pieces.push({
        cx: x + c * o.position.x,
        cz: y + s * o.position.x,
        c,
        s,
        w: b - a,
        d: d.thick,
        low,
        high,
      })
    }
    let l = -d.thick / 2
    for (let h of [...w.holes].sort((a, b) => a.x - b.x)) {
      let a = h.x - h.w / 2,
        b = h.x + h.w / 2
      piece(l, a, 0, d.height)
      if (h.type === 'window') piece(a, b, 0, 850)
      piece(
        a,
        b,
        h.type === 'door' ? 2100 : Math.min(d.height - 100, 2250),
        d.height,
      )
      l = b
    }
    piece(l, L + d.thick / 2, 0, d.height)
    walls.push(obj)
    root.add(obj)
  }
  return { root, floor, ceil, walls, pieces }
}
export function canWalk(d, rs, x, z, boxes) {
  if (!rs.some((r) => inRoom(r, [x, z]))) return false
  for (let w of d.walls) {
    let f = nearest(w, [x, z])
    if (
      f.d < d.thick / 2 + 165 &&
      !w.holes.some(
        (h) =>
          h.type === 'door' && Math.abs(f.t * length(w) - h.x) < h.w / 2 - 160,
      )
    )
      return false
  }
  return !boxes.some(
    (b) =>
      b.max.y > 50 &&
      b.min.y < 1750 &&
      x > b.min.x - 160 &&
      x < b.max.x + 160 &&
      z > b.min.z - 160 &&
      z < b.max.z + 160,
  )
}
// Start facing the clearest part of the room. Score a field of view,
// so a narrow opening cannot win just because one ray travels far.
export function entryYaw(r, x, z) {
  const step = Math.PI / 24
  const free = Array.from({ length: 48 }, (_, i) => {
    const dx = -Math.sin(i * step),
      dz = -Math.cos(i * step)
    let depth = 120
    while (depth < 20000 && inRoom(r, [x + dx * depth, z + dz * depth]))
      depth += 120
    return depth
  })
  const scores = free.map(
    (n, i) =>
      n * 2 +
      free[(i + 2) % 48] +
      free[(i + 46) % 48] +
      0.6 * (free[(i + 4) % 48] + free[(i + 44) % 48]),
  )
  return scores.indexOf(Math.max(...scores)) * step
}
export function walkEntry(d, rs, r, boxes) {
  const [x, z] = r.center
  if (canWalk(d, rs, x, z, boxes)) return [x, z]
  for (let radius = 250; radius < 10000; radius += 250)
    for (let j = 0; j < 16; j++) {
      const u = x + Math.cos((j * Math.PI) / 8) * radius,
        v = z + Math.sin((j * Math.PI) / 8) * radius
      if (inRoom(r, [u, v]) && canWalk(d, rs, u, v, boxes)) return [u, v]
    }
  return null
}
export function space(app, arg) {
  const s = scene()
  if (!s) return unavailable(app)
  const { world, cam, ctrl, canvas, cast } = s
  let structure,
    objs = [],
    boxes = [],
    preview,
    outline,
    elevation = 0,
    held,
    sel,
    walk = false,
    showStore = arg === 'store',
    cut = false,
    keys = new Set(),
    yaw = 0,
    pitch = 0,
    mouse,
    angle = 0,
    scale = 1,
    guide
  const free = arg === 'free'
  if (free) {
    ctrl.maxPolarAngle = Math.PI - 0.03
    ctrl.minDistance = 30
    cam.near = 1
  }
  const d = () => (free ? (app.d.freeScene ?? { items: [] }) : app.d),
    writable = () => (free ? (app.d.freeScene ??= { items: [] }) : app.d),
    asset = (id) => app.d.assets.find((a) => a.id === id),
    item = () => d().items.find((i) => i.id === sel)
  let backdrop = new T.GridHelper(120000, 120, 0xced8da, 0xd1dbdc)
  backdrop.position.y = -25
  world.add(backdrop)
  const badge = document.createElement('div')
  badge.className = 'placement-info'
  canvas.parentElement.append(badge)
  function describe(g) {
    badge.hidden = !g
    if (!g) return
    const size = g.userData.size.clone().multiplyScalar(g.scale.x)
    const warning = g.visible
      ? placementWarning(
          g.position.toArray(),
          g.rotation.y,
          size.toArray(),
          free ? Infinity : d().height,
          structure.pieces,
        )
      : ''
    const current = objs.indexOf(g)
    const sizeBox = new T.Box3(
      new T.Vector3(-size.x / 2, 0, -size.z / 2),
      new T.Vector3(size.x / 2, size.y, size.z / 2),
    )
      .applyMatrix4(new T.Matrix4().makeRotationY(g.rotation.y))
      .translate(g.position)
    const gap = clearance(
      sizeBox,
      boxes,
      boxes[current >= 0 ? current : d().items.findIndex((i) => i.id === sel)],
    )
    const wall = free
      ? Infinity
      : Math.min(
          ...app.d.walls.map((w) => nearest(w, [g.position.x, g.position.z]).d),
        )
    const label =
      '宽 ' +
      Number(size.x.toFixed(2)) +
      ' · 深 ' +
      Number(size.z.toFixed(2)) +
      ' · 高 ' +
      Number(size.y.toFixed(2)) +
      ' mm' +
      (Number.isFinite(gap) ? ' · 物间约 ' + Math.round(gap) + ' mm' : '') +
      (Number.isFinite(wall)
        ? ' · 中心距墙轴 ' + Math.round(wall) + ' mm'
        : '') +
      (warning ? ' ｜ ' + warning : '')
    if (badge.textContent !== label) badge.textContent = label
    badge.classList.toggle('warn', !!warning)
    if (g === preview) outline.visible = !!warning
    else guide.material.color.setHex(warning ? 0xe76c16 : 0x008069)
  }
  function dimensions(group) {
    const box = new T.Box3().setFromObject(group)
    group.userData.size = box.getSize(new T.Vector3())
    return box
  }
  function refresh() {
    if (structure) dispose(structure.root)
    const style = d().style ?? {}
    structure = free ? house({ walls: [] }, []) : house(d(), app.rs)
    if (free) {
      const floor = new T.Mesh(
        new T.PlaneGeometry(200000, 200000),
        style.floor && style.floor !== 'auto' && style.floor !== 'plain'
          ? material(false, style)
          : new T.MeshStandardMaterial({
              color: style.ground ?? 0xe3e9e8,
              roughness: 0.98,
            }),
      )
      const uv = floor.geometry.attributes.uv
      for (let i = 0; i < uv.count; i++)
        uv.setXY(i, uv.getX(i) * 200000, uv.getY(i) * 200000)
      floor.rotation.x = -Math.PI / 2
      floor.position.y = -0.5
      structure.floor.push(floor)
      structure.root.add(floor)
    }
    structure.root.traverse((o) => {
      if (o.isMesh) {
        o.receiveShadow = true
        o.castShadow =
          !structure.ceil.includes(o) && !structure.floor.includes(o)
      }
    })
    world.add(structure.root)
    for (let g of objs) dispose(g)
    let lamps = 0
    objs = d().items.map((i) => {
      const g = centred(asset(i.asset))
      dimensions(g)
      decorate(g, i, i.finish !== 'lamp' || lamps++ < 4)
      g.scale.setScalar(i.scale ?? 1)
      g.position.set(...i.pos)
      g.rotation.y = (i.angle * Math.PI) / 180
      g.traverse((o) => (o.userData.item = i.id))
      world.add(g)
      return g
    })
    boxes = objs.map((g) => new T.Box3().setFromObject(g))
    lighting(s, style, sceneBox())
    highlight()
    visibility()
  }
  function sceneBox() {
    if (!free) return new T.Box3().setFromObject(structure.root)
    const box = new T.Box3()
    for (const b of boxes) box.union(b)
    return box.isEmpty()
      ? new T.Box3(
          new T.Vector3(-1700, 0, -1700),
          new T.Vector3(1700, 800, 1700),
        )
      : box
  }
  function highlight() {
    if (guide) dispose(guide)
    guide = null
    let i = d().items.findIndex((i) => i.id === sel)
    if (i >= 0) {
      guide = new T.BoxHelper(objs[i], 0x008069)
      world.add(guide)
    }
    describe(preview || objs[i])
  }
  function visibility() {
    structure.ceil.forEach((c) => (c.visible = walk))
    structure.walls.forEach((o) => (o.scale.y = walk || !cut ? 1 : 0.27))
    backdrop.visible = !walk && !free
    ctrl.enabled = !walk
    cam.fov = walk ? 73 : 43
    cam.updateProjectionMatrix()
    $('.cross')?.remove()
    if (walk)
      $('#stage').insertAdjacentHTML('beforeend', '<div class="cross"></div>')
  }
  let autoFrame = false
  ctrl.addEventListener('start', () => {
    autoFrame = false
  })
  function frameOverview() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    cam.up.set(0, 1, 0)
    frameBox(cam, ctrl, sceneBox(), new T.Vector3(0.3, 1.47, 1.07), w, h, [
      Math.min(w * 0.22, 108),
      24,
      Math.min(h * 0.2, 88),
      Math.min(h * 0.2, 88),
    ])
  }
  const viewport = new ResizeObserver(() => {
    if (autoFrame && !walk) frameOverview()
  })
  viewport.observe(canvas)
  function overview() {
    walk = false
    visibility()
    autoFrame = true
    frameOverview()
  }
  function enter(i = 0) {
    if (free) {
      const c = sceneBox().getCenter(new T.Vector3())
      const delta = cam.position.clone().sub(c)
      yaw = Math.atan2(delta.x, delta.z)
      pitch = -Math.atan2(delta.y, Math.hypot(delta.x, delta.z))
      walk = true
      visibility()
      look()
      return
    }
    const r = app.rs[i] || app.rs[0]
    const entry = walkEntry(d(), app.rs, r, boxes)
    if (!entry) {
      overview()
      toast('该房间没有找到可站立的位置，请调整墙厚或家具摆放')
      return
    }
    walk = true
    visibility()
    const [x, z] = entry
    cam.position.set(x, 1580, z)
    yaw = entryYaw(r, x, z)
    pitch = -0.17
    look()
  }
  function look() {
    cam.rotation.set(pitch, yaw, 0, 'YXZ')
  }
  const scaleField = (value = 1) =>
    field('scale', '等比例缩放', value * 100, 1, 1000, 1, '%')
  function menu() {
    let v = item(),
      list = app.d.assets.filter((a) => !a.trashed && a.faces.length)
    $('#top').innerHTML = controls(
      `<div class="float end">${free ? '' : B('cut', 'Layers', cut ? '完整墙高' : '低墙视图', cut ? 'on' : '', '切换墙高', walk)}${B('lights', null, '环境')}${B('photo', 'Download', '截图')}</div>`,
    )
    $('#tools').innerHTML = rail(
      [
        ['overview', 'Box', '总览'],
        ['walk', 'Footprints', '漫游'],
        null,
        ['library', 'Warehouse', '作品库'],
        ['studio', 'PencilRuler', '制作'],
      ],
      showStore ? 'library' : walk ? 'walk' : 'overview',
    )
    $('#foot').innerHTML = walk ? '' : bottom()
    let html = `<h2>${walk ? '室内漫游' : '三维空间'}<small>${app.rs.length} 个空间</small></h2>${B(walk ? 'overview' : 'walk', walk ? 'Box' : 'Footprints', walk ? '返回总览' : '进入漫游', 'line wide')}${section('进入房间')}${rows(app.rs, 'visit')}<hr>${B('library', 'Warehouse', `作品库 · ${list.length} 件`, 'line wide')}`
    if (free)
      html = `<h2>自由场景<small>${objs.length} 件</small></h2>${B(walk ? 'overview' : 'walk', null, walk ? '返回总览' : '自由漫游', 'line wide')}${B('library', 'Warehouse', '摆放作品', 'primary wide')}`
    if (!held && !v && !showStore) {
      html += free
        ? app.rs.length
          ? B('homeScene', null, '切换至住宅', 'line wide')
          : B('plan', null, '绘制住宅户型', 'line wide')
        : B('freeScene', null, '切换至自由场景', 'line wide')
      html +=
        section('视角与对照') +
        pair(
          B('saveView', null, '保存视角', 'line'),
          B(
            'compare',
            null,
            d().compare
              ? d().variant === 'B'
                ? '切换至 A'
                : '切换至 B'
              : '保留当前方案',
            'line',
          ),
        )
      if (d().compare)
        html += B('endCompare', null, '仅保留当前方案', 'line wide')
      html += (d().views ?? [])
        .map((_, i) =>
          pair(
            B('recall:' + i, null, '视角 ' + (i + 1), 'line'),
            B('dropView:' + i, null, '移除', 'line'),
          ),
        )
        .join('')
      html += B('sceneGlb', 'Download', '导出场景 GLB', 'line wide')
      if (objs.length)
        html +=
          section('已摆放') +
          d()
            .items.map((o, j) =>
              B('selectItem:' + j, null, esc(asset(o.asset).name), 'line wide'),
            )
            .join('')
    }
    if (showStore || held)
      html = `${B('clear', 'ChevronLeft', '返回空间', 'back')}<h2>作品库<small>${list.length} 件</small></h2>${B('manage', null, '管理、搜索与线稿', 'line wide')}${held ? `<div class="tip">正在摆放 ${esc(held.name)}${scaleField(scale)}${pair(B('turn', 'RotateCw', '旋转', 'line'), B('cancel', 'X', '取消', 'line'))}</div>` : ''}${list.map((a) => `<div class="row"><b style="background:${a.faces[0]?.color || '#ccc'}">${icon('Box')}</b><span>${esc(a.name)}</span><small>${B('edit:' + a.id, 'SquarePen', '', '', '编辑副本')}${B('place:' + a.id, null, '摆放', 'line')}</small></div>`).join('') || '<p>作品库暂无作品</p>'}`
    if (v && !held)
      html = `${B('clear', 'ChevronLeft', '返回空间', 'back')}<h2>${esc(asset(v.asset).name)}</h2>${pair(field('x', '横向 X', v.pos[0], -100000, 100000), field('z', '纵向 Z', v.pos[2], -100000, 100000))}${pair(field('y', '离地高度', v.pos[1], 0, free ? 100000 : d().height), field('angle', '旋转角度', v.angle, -360, 360, 1, '°'))}${scaleField(held ? scale : v.scale)}${pair(B('relocate', 'Move', '移动', 'line'), B('turn', 'RotateCw', '旋转', 'line'))}${B('duplicate', 'Copy', '再放一个', 'line wide')}${B('delete', 'Trash2', '移出房间', 'line wide danger')}`
    if (v && !held)
      html +=
        B('surface', null, '材质与配色', 'line wide') +
        pair(
          B('ground', null, '落地', 'line'),
          free ? '' : B('wallFit', null, '贴近墙面', 'line'),
        )
    panel(html, B('studio', 'PencilRuler', '三维工坊', 'primary wide'))
    app.history()
  }
  function cancel() {
    if (preview) dispose(preview)
    held = preview = outline = null
    sel = null
    highlight()
  }
  let sourceStyle = {}
  function place(a, source = null) {
    if (preview) dispose(preview)
    held = a
    sourceStyle = {}
    if (source?.finish) sourceStyle.finish = source.finish
    if (source?.tint) sourceStyle.tint = source.tint
    elevation = source?.pos[1] ?? 0
    angle = source?.angle ?? 0
    scale = source?.scale ?? 1
    preview = centred(a)
    const bounds = dimensions(preview)
    preview.scale.setScalar(scale)
    preview.traverse((o) => {
      if (o.material) {
        o.material.transparent = true
        o.material.opacity = 0.6
      }
    })
    preview.rotation.y = (angle * Math.PI) / 180
    preview.visible = false
    outline = new T.Box3Helper(bounds, 0xe76c16)
    outline.material.depthTest = false
    outline.renderOrder = 10
    preview.add(outline)
    world.add(preview)
    describe(preview)
    document.body.classList.remove('open')
  }
  function update(fn) {
    app.commit(fn)
    refresh()
    menu()
  }
  function action(a) {
    let [k, i] = a.split(':'),
      v = item()
    if (k === 'lights')
      return lightPanel(d().style ?? {}, free, (style) =>
        update(() => (writable().style = style)),
      )
    if (k === 'photo') {
      if (held) return toast('请先完成摆放')
      return capture(s, [guide, backdrop], app.d.name)
    }
    if (k === 'sceneGlb')
      return free && !objs.length
        ? toast('请先摆放作品')
        : exportScene(free ? null : structure.root, objs, app.d.name)
    if (k === 'selectItem') {
      sel = d().items[i]?.id
      highlight()
      return menu()
    }
    if (k === 'surface' && v)
      return surfacePanel(v, (finish, tint) =>
        update(() => {
          v.finish = finish
          if (tint) v.tint = tint
          else delete v.tint
        }),
      )
    if (k === 'ground' && v) return update(() => (v.pos[1] = 0))
    if (k === 'wallFit' && v && !free) {
      const g = objs[d().items.indexOf(v)],
        size = g.userData.size.clone().multiplyScalar(g.scale.x)
      const fit = wallFit(d(), v, size)
      if (
        !fit ||
        !app.rs.some((r) => inRoom(r, [fit.pos[0], fit.pos[2]])) ||
        placementWarning(
          fit.pos,
          (fit.angle * Math.PI) / 180,
          size.toArray(),
          Infinity,
          structure.pieces,
        )
      )
        return toast('附近没有可安全贴合的完整墙面')
      return update(() => {
        v.angle = fit.angle
        v.pos = fit.pos
      })
    }
    if (k === 'saveView') {
      if (
        [...cam.position.toArray(), ...ctrl.target.toArray()].some(
          (v) => !Number.isFinite(v) || Math.abs(v) > 1e6,
        )
      )
        return toast('视角超出保存范围，请重新取景')
      if (d().views?.length >= 8) return toast('最多保留八个视角')
      app.commit(() =>
        (writable().views ??= []).push({
          position: cam.position.toArray(),
          target: ctrl.target.toArray(),
          walk,
          yaw,
          pitch,
          cut,
        }),
      )
      return menu()
    }
    if (k === 'recall') {
      const pose = d().views[i]
      autoFrame = false
      ;({ walk, yaw, pitch, cut } = pose)
      cam.position.fromArray(pose.position)
      ctrl.target.fromArray(pose.target)
      visibility()
      if (walk) look()
      else ctrl.update()
      return menu()
    }
    if (k === 'dropView') {
      app.commit(() => d().views.splice(+i, 1))
      return menu()
    }
    if (k === 'compare') {
      autoFrame = false
      const first = !d().compare
      update(() => swap(writable()))
      return toast(
        first
          ? '已保留 A，可编辑 B 后切换对照'
          : '已切换布局和配色，视角保持不变',
      )
    }
    if (k === 'endCompare') {
      app.commit(() => {
        delete d().compare
        delete d().variant
      })
      return menu()
    }
    if (k === 'turn' && held) {
      angle = (angle + 45) % 360
      preview.rotation.y = (angle * Math.PI) / 180
      describe(preview)
      return
    }
    if (k === 'turn' && v) return update(() => (v.angle = (v.angle + 45) % 360))
    if (k === 'delete' && v) {
      cancel()
      return update(() => (d().items = d().items.filter((q) => q !== v)))
    }
    if ((k === 'relocate' || k === 'duplicate') && v) {
      if (k === 'duplicate') cancel()
      place(asset(v.asset), v)
      menu()
      return
    }
    if (['in', 'out'].includes(k)) {
      autoFrame = false
      s.zoom(k === 'in' ? 0.82 : 1.22)
      return
    }
    if (k === 'cut') {
      cut = !cut
      visibility()
      menu()
      return
    }
    cancel()
    showStore = k === 'library' || k === 'place' || k === 'cancel'
    if (k === 'place') place(asset(i))
    if (k === 'walk' || k === 'visit') enter(+i || 0)
    if (k === 'overview' || k === 'fit') overview()
    if (innerWidth <= 760 && k === 'library')
      document.body.classList.add('open')
    if (['visit', 'walk', 'overview'].includes(k))
      document.body.classList.remove('open')
    menu()
  }
  function input(k, n) {
    let v = item()
    if (k === 'scale') {
      if (held) {
        scale = n / 100
        preview.scale.setScalar(scale)
        describe(preview)
      } else if (v && (v.scale ?? 1) !== n / 100) {
        update(() => (v.scale = n / 100))
      }
      return
    }
    if (!v) return
    let pos = [...v.pos]
    if (k !== 'angle') pos['xyz'.indexOf(k)] = n
    if (!free && !app.rs.some((r) => inRoom(r, [pos[0], pos[2]])))
      return toast('家具中心应在房间内')
    app.commit(() => {
      v.pos = pos
      if (k === 'angle') v.angle = n
    })
    refresh()
    app.history()
  }
  function target(e) {
    return cast(e).intersectObjects(structure.floor, false)[0]?.point
  }
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    mouse = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY }
  }
  canvas.onpointermove = (e) => {
    if (walk && mouse) {
      yaw -= (e.clientX - mouse.x) * 0.004
      pitch = clamp(pitch - (e.clientY - mouse.y) * 0.004, -1.48, 1.48)
      mouse.x = e.clientX
      mouse.y = e.clientY
      look()
    }
    if (held) {
      let p = target(e)
      preview.visible = !!p
      if (p) preview.position.set(Math.round(p.x), elevation, Math.round(p.z))
      describe(preview)
    }
  }
  canvas.onpointerup = (e) => {
    let prev = mouse
    mouse = null
    if (!prev || Math.hypot(e.clientX - prev.sx, e.clientY - prev.sy) > 5)
      return
    if (held) {
      let p = target(e)
      if (!p) return toast('请点击室内地面')
      let id = sel || uid(),
        v = {
          id,
          asset: held.id,
          ...sourceStyle,
          scale,
          angle,
          pos: [Math.round(p.x), elevation, Math.round(p.z)],
        },
        existing = item()
      cancel()
      sel = id
      showStore = false
      update(() => {
        if (existing) Object.assign(existing, v)
        else writable().items.push(v)
      })
    } else {
      sel = cast(e).intersectObjects(objs, true)[0]?.object.userData.item
      showStore = false
      highlight()
      menu()
      if (sel && innerWidth <= 760) document.body.classList.add('open')
    }
  }
  const keyup = (e) => keys.delete(e.code),
    blur = () => keys.clear()
  window.addEventListener('keyup', keyup)
  window.addEventListener('blur', blur)
  s.frame = (dt) => {
    if (!walk || !keys.size || $('dialog').open) return
    let a = +keys.has('KeyD') - keys.has('KeyA'),
      b = +keys.has('KeyS') - keys.has('KeyW'),
      k = (dt * 2070) / Math.max(1, Math.hypot(a, b)),
      pos = cam.position
    let x = pos.x + k * (a * Math.cos(yaw) + b * Math.sin(yaw)),
      z = pos.z + k * (b * Math.cos(yaw) - a * Math.sin(yaw))
    if (free) {
      const up =
        +keys.has('Space') *
        (keys.has('ShiftLeft') || keys.has('ShiftRight') ? -1 : 1)
      pos.set(
        clamp(x, -100000, 100000),
        clamp(pos.y + up * k, 10, 100000),
        clamp(z, -100000, 100000),
      )
      return
    }
    if (canWalk(d(), app.rs, x, pos.z, boxes)) pos.x = x
    if (canWalk(d(), app.rs, pos.x, z, boxes)) pos.z = z
  }
  function reset() {
    cancel()
    refresh()
    overview()
    menu()
  }
  reset()
  if (showStore && innerWidth <= 760) document.body.classList.add('open')
  return {
    free,
    pauseForHelp: blur,
    get helpContext() {
      return showStore || held ? 'store' : 'space'
    },
    action,
    input,
    reset,
    key(e) {
      if (free && walk && e.code === 'Space') e.preventDefault()
      keys.add(e.code)
      if (e.key === 'Escape') action(held ? 'cancel' : 'overview')
      if (e.code === 'KeyR') action('turn')
      if (e.key === 'Delete') action('delete')
    },
    dispose() {
      window.removeEventListener('keyup', keyup)
      window.removeEventListener('blur', blur)
      viewport.disconnect()
      s.destroy()
    },
  }
}

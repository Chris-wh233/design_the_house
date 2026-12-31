import * as T from 'three'
import { nearest, length } from './geometry.js'
import { modal, $, field, pair, toast, download } from './ui.js'

export const finishes = {
  original: ['原作', 0.86, 0],
  wood: ['木材', 0.66, 0, '#bb895c'],
  metal: ['金属', 0.29, 0.72, '#afbaca'],
  glass: ['玻璃', 0.12, 0.12, '#b8e3ed'],
  plastic: ['塑料', 0.36, 0.02],
  fabric: ['织物', 0.99, 0, '#b7a995'],
  ceramic: ['陶瓷', 0.2, 0.04, '#f5ede1'],
  matte: ['哑光', 0.94, 0],
  lamp: ['柔光灯罩', 0.54, 0],
}
export const settings = {
  day: ['自然日光', '#e6ecee', '#fff5df', 1.96, 1.72],
  warm: ['暖色黄昏', '#f5e5d4', '#ffba79', 1.45, 2.2],
  gallery: ['柔白展厅', '#faf9f6', '#ffffff', 2.5, 1.25],
  night: ['深蓝夜景', '#182334', '#accaff', 0.86, 1.15],
}
// Project a small repeating pattern on the dominant plane of each triangle.
// Generated meshes have no authored UVs. Only the placement owns this geometry.
function pattern(wood) {
  const n = 128,
    bytes = new Uint8Array(n * n * 4)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const phase = (x / n) * Math.PI * 2
      const line = y + 2 * Math.sin(phase) + Math.cos(phase * 3 + y * 0.2)
      const level = wood
        ? 232 + 10 * Math.sin((line * Math.PI) / 2) + 9 * Math.sin(line * 0.785)
        : 212 +
          20 * Math.sin((x * Math.PI) / 2) * Math.cos((y * Math.PI) / 2) +
          14 * Math.cos(((x + y) * Math.PI) / 2)
      bytes.set([level, level, level, 255], 4 * (x + y * n))
    }
  const map = new T.DataTexture(bytes, n, n)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}
function project(geo, unit) {
  const { position, normal } = geo.attributes
  const uv = new T.BufferAttribute(new Float32Array(position.count * 2), 2)
  for (let i = 0; i < position.count; i++) {
    const nx = Math.abs(normal.getX(i)),
      ny = Math.abs(normal.getY(i)),
      nz = Math.abs(normal.getZ(i))
    uv.setXY(
      i,
      (nx > Math.max(ny, nz) ? position.getZ(i) : position.getX(i)) / unit,
      (ny >= Math.max(nx, nz) ? position.getZ(i) : position.getY(i)) / unit,
    )
  }
  geo.setAttribute('uv', uv)
}
export function decorate(g, i, emit = true) {
  const grain =
    i.finish === 'wood' || i.finish === 'fabric'
      ? pattern(i.finish === 'wood')
      : null

  const [, , metalness, color] = finishes[i.finish ?? 'original']
  g.traverse((o) => {
    if (!o.isMesh) return
    const m = o.material
    if (i.tint || color) m.color.set(i.tint || color)
    m.roughness = finishes[i.finish ?? 'original'][1]
    m.metalness = metalness
    if (grain) {
      m.map = grain
      project(o.geometry, i.finish === 'wood' ? 680 : 100)
    }
    if (i.finish === 'glass')
      Object.assign(m, { transparent: true, opacity: 0.36, depthWrite: false })
    if (i.finish === 'lamp') {
      m.emissive.copy(m.color)
      m.emissiveIntensity = 0.23
    }
    o.castShadow = i.finish !== 'glass'
    o.receiveShadow = true
  })
  if (emit && i.finish === 'lamp') {
    // A smaller model needs less flux to keep the nearby floor legible.
    const height = g.userData.size.y * (i.scale ?? 1)
    const light = new T.PointLight(
      i.tint || '#ffe1a2',
      Math.min(180000, height * height * 0.16),
      3000,
      2,
    )
    light.position.y = g.userData.size.y * 0.78
    g.add(light)
  }
}
export function lighting(s, style, box) {
  const [, background, sunColor, fill, key] = settings[style.preset ?? 'day']
  const sun = s.sun,
    shadow = sun.shadow
  s.world.background.set(style.background ?? background)
  s.world.children.find((o) => o.isHemisphereLight).intensity =
    style.fill ?? fill
  sun.intensity = style.key ?? key
  sun.color.set(sunColor)
  const radius = Math.max(
    1800,
    box.getBoundingSphere(new T.Sphere()).radius * 1.25,
  )
  box.getCenter(sun.target.position)
  sun.position
    .copy(sun.target.position)
    .addScaledVector(new T.Vector3(0.44, 1, 0.69), radius * 2)
  sun.target.updateMatrixWorld()
  sun.castShadow = s.renderer.shadowMap.enabled = !!style.shadows
  s.renderer.shadowMap.type = T.PCFSoftShadowMap
  shadow.mapSize.set(1024, 1024)
  shadow.normalBias = radius * 0.001
  shadow.bias = -0.00025
  Object.assign(shadow.camera, {
    left: -radius,
    right: radius,
    top: radius,
    bottom: -radius,
    near: 1,
    far: radius * 5,
  })
  shadow.camera.updateProjectionMatrix()
}
export function wallFit(d, item, size) {
  const [x, y, z] = item.pos
  let best
  for (const wall of d.walls) {
    const L = length(wall)
    if (!L) continue
    const hit = nearest(wall, [x, z])
    const c = (wall.b[0] - wall.a[0]) / L,
      s = (wall.b[1] - wall.a[1]) / L
    const at = hit.t * L
    if (
      at < size.x / 2 ||
      at > L - size.x / 2 ||
      wall.holes.some(
        (h) =>
          Math.abs(h.x - at) < (h.w + size.x) / 2 &&
          (h.type === 'door' ? y < 2100 : y < 2250 && y + size.y > 850),
      )
    )
      continue
    const sign = (z - wall.a[1]) * c - (x - wall.a[0]) * s >= 0 ? 1 : -1
    const offset = (sign * (size.z + d.thick)) / 2
    const pos = [
      wall.a[0] + at * c - offset * s,
      y,
      wall.a[1] + at * s + offset * c,
    ]
    const distance = Math.hypot(pos[0] - x, pos[2] - z)
    if (!best || best.distance > distance)
      best = {
        pos,
        angle: (-Math.atan2(s, c) * 180) / Math.PI + (sign < 0 ? 180 : 0),
        distance,
      }
  }
  return best
}
export function clearance(box, boxes, skip) {
  let gap = Infinity
  for (const b of boxes)
    if (b !== skip) {
      let total = 0
      for (const k of ['x', 'y', 'z'])
        total += Math.max(0, b.min[k] - box.max[k], box.min[k] - b.max[k]) ** 2
      gap = Math.min(gap, Math.sqrt(total))
    }
  return gap
}
export function swap(state) {
  const old = state.compare
  state.compare = structuredClone({
    items: state.items,
    style: state.style ?? {},
  })
  state.variant = state.variant === 'B' ? 'A' : 'B'
  if (old) {
    state.items = old.items
    state.style = old.style
  }
}
const options = (map, value) =>
  Object.entries(map)
    .map(
      ([id, [label]]) =>
        `<option value="${id}" ${value === id ? 'selected' : ''}>${label}</option>`,
    )
    .join('')
export function surfacePanel(item, apply) {
  modal(
    '摆放材质',
    `<form id="surface"><label>材质<select>${options(finishes, item.finish)}</select></label><label><input type="checkbox" ${item.tint ? 'checked' : ''}> 自定义颜色</label><input type="color" value="${item.tint ?? '#d7ad72'}"><button class="primary wide">应用到此摆放</button></form>`,
  )
  const form = $('#surface'),
    [select, check, color] = form.elements
  color.oninput = () => (check.checked = true)
  form.onsubmit = (e) => {
    e.preventDefault()
    $('dialog').close()
    apply(select.value, check.checked ? color.value : null)
  }
}
export function lightPanel(style, free, apply) {
  const preset = style.preset ?? 'day'
  const [, bg, , ambient, key] = settings[preset]
  modal(
    '环境与装饰',
    `<form id="lights"><label>环境<select name="preset">${options(settings, preset)}</select></label>
 ${pair(field('fill', '环境光', style.fill ?? ambient, 0, 6, 'any', ''), field('key', '主光', style.key ?? key, 0, 8, 'any', ''))}
 ${pair(`<label>背景<input type="color" name="background" value="${style.background ?? bg}"></label>`, `<label>阴影<input name="shadows" type="checkbox" ${style.shadows ? 'checked' : ''}></label>`)}
 <label>地面<select name="floor">${options({ auto: ['默认'], wood: ['木地板'], tile: ['瓷砖'], plain: ['纯色'] }, style.floor)}</select></label>
 ${pair(`<label>地面色<input name="ground" type="color" value="${style.ground ?? (free ? '#d1d9d9' : '#ffffff')}"></label>`, free ? '' : `<label>墙面色<input name="wall" type="color" value="${style.wall ?? '#f5f3ed'}"></label>`)}
 <button class="primary wide">应用环境</button></form>`,
  )
  const form = $('#lights'),
    f = form.elements,
    [a, b] = form.querySelectorAll('input[type=number]')
  a.required = b.required = true
  f.preset.onchange = () => {
    const [, bg, , fill, key] = settings[f.preset.value]
    a.value = fill
    b.value = key
    f.background.value = bg
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    $('dialog').close()
    apply({
      preset: f.preset.value,
      fill: a.valueAsNumber,
      key: b.valueAsNumber,
      background: f.background.value,
      shadows: f.shadows.checked,
      floor: f.floor.value,
      ground: f.ground.value,
      ...(free ? {} : { wall: f.wall.value }),
    })
  }
}
export function capture(s, nodes, name) {
  const restore = nodes.filter((o) => o?.visible)
  try {
    restore.forEach((o) => (o.visible = false))
    s.renderer.render(s.world, s.cam)
    s.canvas.toBlob((blob) =>
      blob ? download(name + '.png', blob, 'image/png') : toast('图片生成失败'),
    )
  } finally {
    restore.forEach((o) => (o.visible = true))
  }
}
export async function exportScene(root, objs, name) {
  try {
    const { GLTFExporter } = await import(
      'three/addons/exporters/GLTFExporter.js'
    )
    const group = new T.Group()
    group.scale.setScalar(0.001)
    for (const o of [root, ...objs]) if (o) group.add(o.clone())
    // Model units are mm. glTF punctual light range and inverse-square
    // attenuation are independent of the parent transform.
    group.traverse((o) => {
      if (o.isPointLight) {
        o.distance *= 0.001
        o.intensity *= 1e-6
      }
    })
    const data = await new GLTFExporter().parseAsync(group, {
      binary: true,
      onlyVisible: true,
    })
    download(name + '.glb', data, 'model/gltf-binary')
  } catch {
    toast('场景导出失败，请先保存项目备份')
  }
}

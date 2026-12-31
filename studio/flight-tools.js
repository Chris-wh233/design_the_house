import {
  Vector3,
  BufferGeometry,
  BufferAttribute,
  Line,
  LineDashedMaterial,
} from 'three'
import { distanceValue, navigation, vector } from './flight-nav.js'
import { MAX_SAMPLES } from './brushes/freehand.js'
import { toast } from '../ui.js'

const fmt = (n) => Number(n.toFixed(2))
const field = (name, title, min, max) =>
  `<label>${title}<input type="number" data-exact="${name}" min="${min}" max="${max}" step="any" required></label>`
export const flightPanels = `
<div class="fp-row" data-sheet="precision" hidden>
<label>前进距离 mm<input data-length type="text" maxlength="100" placeholder="如 1200/3"></label>
<button data-cmd="go">前进</button>
${field('yaw', '偏航 °', -360, 360)}${field('pitch', '俯仰 °', -90, 90)}
<button data-cmd="orient">转向</button><button data-cmd="level">水平</button><button data-cmd="reset">初始方向</button>
</div>
<div data-sheet="target" hidden>
<div class="fp-row"><label>目标<select data-kind>
<option value="aim">准星命中</option><option value="0">准星 · 端点</option><option value="1">准星 · 真实交点</option><option value="2">准星 · 中点</option>
<option value="nearest">空间最近点</option><option value="start">本笔起点</option><option value="xyz">指定坐标</option>
</select></label>
<label>锁定后<select data-brake><option value="slow">减速并停靠</option><option value="stop">精确停靠</option><option value="free">自由穿越</option></select></label>
<button data-cmd="lock">锁定</button><button data-cmd="unlock">解除锁定</button></div>
<div data-target-fields class="fp-row" hidden>${['X', 'Y', 'Z'].map((k) => field(k, k + ' mm', -60000, 60000)).join('')}</div>
</div>
<div class="fp-row" data-sheet="track" hidden>
<button data-cmd="mark">检查点</button><button data-cmd="remove">移除</button>
<button data-cmd="jump">回到上一点</button><button data-cmd="restore">恢复</button>
<label><input data-restore type="checkbox">回到检查点时恢复朝向</label>
</div>`

function compass(canvas, q) {
  const ctx = canvas.getContext('2d')
  ctx.setTransform(2, 0, 0, 2, 70, 70)
  ctx.clearRect(-35, -35, 70, 70)
  const inverse = q.clone().invert()
  const items = ['X', 'Y', 'Z'].map((name, i) => ({
    name,
    color: ['#bd4132', '#007866', '#345eae'][i],
    p: new Vector3().setComponent(i, 1).applyQuaternion(inverse),
  }))
  for (const { name, color, p } of items.sort((a, b) => a.p.z - b.p.z)) {
    const x = p.x * 23,
      y = -p.y * 23
    ctx.strokeStyle = color
    ctx.lineWidth = 1.8
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(x, y)
    ctx.stroke()
    ctx.fillStyle = 'white'
    ctx.beginPath()
    ctx.arc(x, y, 7, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = color
    ctx.font = 'bold 12px system-ui'
    ctx.textAlign = 'center'
    ctx.fillText(name, x, y + 4)
  }
}

// All preview objects are session-local. Neither the meshes nor the project
// are cloned to switch display mode.
function restorePreview(world, path) {
  let ghost,
    version = -1
  function update() {
    if (version === path.version) return
    version = path.version
    if (ghost) ghost.visible = false
    if (!path.remaining) return
    if (!ghost) {
      const geo = new BufferGeometry()
      geo.setAttribute(
        'position',
        new BufferAttribute(new Float32Array(MAX_SAMPLES * 3), 3),
      )
      geo.setAttribute(
        'lineDistance',
        new BufferAttribute(new Float32Array(MAX_SAMPLES), 1),
      )
      ghost = new Line(
        geo,
        new LineDashedMaterial({
          color: 0x788892,
          opacity: 0.65,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          dashSize: 6,
          gapSize: 4,
        }),
      )
      ghost.frustumCulled = false
      ghost.renderOrder = 3
      world.add(ghost)
    }
    const geo = ghost.geometry,
      { position, lineDistance } = geo.attributes
    position.setXYZ(0, ...path.tip)
    let n = 1
    for (let i = path.count - 1; i < path.route.length; i++) {
      const sample = path.route[i]
      if (sample.at <= path.length) continue
      position.setXYZ(n, ...sample.p)
      lineDistance.setX(n++, sample.at - path.length)
    }
    geo.setDrawRange(0, n)
    for (const attr of [position, lineDistance]) {
      attr.clearUpdateRanges()
      attr.addUpdateRange(0, n * attr.itemSize)
      attr.needsUpdate = true
    }
    ghost.visible = true
  }
  return {
    update,
    dispose() {
      if (!ghost) return
      ghost.removeFromParent()
      ghost.geometry.dispose()
      ghost.material.dispose()
    },
  }
}

export function flightTools({
  recenter,
  root,
  pilot,
  draft,
  index,
  meshes,
  eye,
  world,
  focus,
  dirty,
}) {
  const el = (q) => root.querySelector(q)
  const { cursor, path, settings } = pilot
  const nav = navigation(draft, index, meshes)
  const ghost = restorePreview(world, path)
  const snapshot = meshes.map((mesh) => ({
    mesh,
    visible: mesh.visible,
    transparent: mesh.material.transparent,
    opacity: mesh.material.opacity,
    depthWrite: mesh.material.depthWrite,
  }))
  function display(mode) {
    for (const {
      mesh,
      visible,
      transparent,
      opacity,
      depthWrite,
    } of snapshot) {
      mesh.visible = visible && mode !== 2
      const mat = mesh.material
      mat.opacity = mode === 1 ? 0.28 : opacity
      mat.transparent = mode === 1 || transparent
      mat.depthWrite = mode === 1 ? false : depthWrite
      mat.needsUpdate = true
    }
    el('[data-cmd=display]').textContent = ['正常', '半透明', '线框'][mode]
  }
  let style = 0,
    prediction = null,
    nearest = null
  el('[data-brake]').value = settings.brake
  el('[data-restore]').checked = !!settings.restoreDirection
  el('[data-kind]').onchange = (e) => {
    el('[data-target-fields]').hidden = e.target.value !== 'xyz'
    if (e.target.value === 'xyz') coord('X').focus()
    else focus()
  }
  el('[data-brake]').onchange = (e) => {
    settings.brake = e.target.value
    focus()
  }
  el('[data-restore]').onchange = (e) => {
    settings.restoreDirection = e.target.checked
  }
  const coord = (k) => el('[data-exact=' + k + ']')
  const length = el('[data-length]')
  function sheet(name, force = false) {
    const target = el('[data-sheet=' + name + ']')
    const open = target.hidden || force
    if (open && name !== 'settings') {
      el('[data-extra]').hidden = false
      const toggle = el('[data-advanced]')
      toggle.setAttribute('aria-expanded', 'true')
      toggle.textContent = '高级 ▴'
    }
    for (const node of root.querySelectorAll('[data-sheet]'))
      node.hidden = node !== target || !open
    for (const btn of root.querySelectorAll('[data-tab]'))
      btn.classList.toggle('on', btn.dataset.tab === name && open)
    const controls = el('.fp-controls')
    controls.scrollTop = open ? controls.scrollHeight : 0
    if (name === 'precision' && open) {
      const [yaw, pitch] = pilot.angles()
      coord('yaw').value = fmt(yaw)
      coord('pitch').value = fmt(pitch)
      length.focus()
      length.select()
    } else focus()
  }
  function lock() {
    const kind = el('[data-kind]').value
    let hit
    if (kind === 'xyz') {
      const fields = ['X', 'Y', 'Z'].map(coord)
      if (!fields.every((f) => f.reportValidity())) return
      hit = {
        point: vector(fields.map((f) => f.valueAsNumber)),
        label: '指定坐标',
      }
    } else if (kind === 'nearest')
      hit = nearest && { point: nearest, label: '最近点' }
    else if (kind === 'start')
      hit = { point: vector(path.route[0].p), label: '起点' }
    else if (kind === 'aim')
      hit =
        nav.predict(eye.position, eye.getWorldDirection(new Vector3())) ??
        nav.aim(eye, root.clientWidth, root.clientHeight, kind)
    else hit = nav.aim(eye, root.clientWidth, root.clientHeight, kind)
    if (pilot.lock(hit)) recenter()
    else
      toast(
        hit
          ? '目标与锚点重合或超出绘制范围'
          : '未找到目标，请调整准星或选择其他目标',
      )
  }
  function command(cmd) {
    pilot.clear()
    switch (cmd) {
      case 'level':
        recenter()
        pilot.home(false)
        break
      case 'reset':
        recenter()
        pilot.home(true)
        break
      case 'display':
        style = (style + 1) % 3
        display(style)
        break
      case 'jump':
        if (!pilot.jump()) toast('没有更早的检查点')
        break
      case 'mark':
        path.mark(pilot.orientation, cursor)
        break
      case 'remove':
        if (!path.removeMark()) toast('当前轨迹没有检查点')
        break
      case 'restore':
        pilot.move('i', cursor.step)
        break
      case 'lock':
        lock()
        break
      case 'unlock':
        pilot.target = null
        break
      case 'orient': {
        const a = coord('yaw'),
          b = coord('pitch')
        if (!a.reportValidity() || !b.reportValidity()) return
        recenter()
        pilot.setAngles(a.valueAsNumber, b.valueAsNumber)
        break
      }
      case 'go': {
        const mm = distanceValue(length.value)
        if (!Number.isFinite(mm)) {
          toast('请输入正距离或有效的四则算式')
          length.focus()
          return
        }
        pilot.travel(mm)
        break
      }
    }
    dirty()
    focus()
  }
  function shortcut(k, shift) {
    const cmd = {
      h: shift ? 'reset' : 'level',
      k: shift ? 'remove' : 'mark',
      f: pilot.target ? 'unlock' : 'lock',
      m: 'display',
      u: shift ? 'jump' : null,
    }[k]
    if (k === 'l') {
      pilot.clear()
      sheet('precision', true)
      return true
    }
    if (!cmd) return false
    command(cmd)
    return true
  }
  function precise(e) {
    const f = e.target
    if (e.key !== 'Enter' || (!f.dataset.exact && f !== length)) return false
    e.preventDefault()
    if (!e.repeat)
      command(
        f === length ? 'go' : f.dataset.exact.length === 1 ? 'lock' : 'orient',
      )
    return true
  }
  function update(dir, closest) {
    nearest = closest
    const p = cursor.position
    prediction = nav.predict(p, dir)
    const target = pilot.rear ? null : pilot.target
    const hint = el('.fp-predict')
    hint.classList.toggle('locked', !!target)
    hint.textContent = target
      ? '锁定 ' +
        target.label +
        ' · 剩余 ' +
        fmt(p.distanceTo(target.point)) +
        ' mm'
      : prediction
        ? '前方 ' + prediction.label + ' · ' + fmt(prediction.distance) + ' mm'
        : ''
    const stats = path.stats()
    el('.fp-stats').textContent =
      '累计 ' +
      fmt(stats.length) +
      '   直距 ' +
      fmt(stats.chord) +
      '   本段 ' +
      fmt(stats.segment) +
      '   最高 Y ' +
      fmt(stats.height) +
      ' mm   ·   ' +
      fmt(pilot.velocity) +
      ' mm/s   ·   检查点 ' +
      path.activeMarks.length +
      (path.remaining ? '   可恢复 ' + fmt(path.remaining) + ' mm' : '')
    compass(el('.fp-compass'), eye.quaternion)
    ghost.update()
    return target?.point ?? prediction?.point
  }
  return {
    command,
    shortcut,
    precise,
    sheet,
    update,
    dispose() {
      display(0)
      ghost.dispose()
    },
  }
}

import * as T from 'three'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { modal, toast, $, field, pair } from '../ui.js'
import { modelGroup } from '../model.js'
import { dispose } from '../scene.js'
import { parts } from './parts.js'
import { subset, bounds, pivot, applyMatrix, arrange } from './precision.js'

export function handles(s, m, ids, anchor, hidden, nodes, submit) {
  let box
  try {
    box = bounds(m, ids)
  } catch (e) {
    return toast(e.message)
  }
  const dialog = $('dialog')
  modal(
    '精细调整',
    `<form id="precision">
 <label>操作<select name="operation"><option value="translate">移动 · mm</option><option value="rotate">旋转 · °</option><option value="scale">等比缩放 · %</option><option value="stretch">单轴缩放 · %</option>${ids.size > 1 ? '<option value="align">对齐与贴合</option>' : ''}</select></label>
 <label>中心<select name="pivot"><option value="center">所选中心</option><option value="bottom">底面中心</option><option value="origin">世界原点</option>${anchor ? '<option value="anchor">空间锚点</option>' : ''}</select></label>
 <div id="xyz"></div>
 <div id="alignment" hidden><label>方向<select name="axis"><option>X</option><option>Y</option><option>Z</option></select></label>
 <label>以首选物体为准<select name="align"><option value="min">最小边对齐</option><option value="max">最大边对齐</option><option value="center">居中</option><option value="gap">依次贴合 / 间距</option></select></label>${field('gap', '间距', 0, -1e6, 1e6, 'any')}</div>
 <p id="notice"></p><p role="alert"></p><button class="primary wide">应用调整</button></form>`,
  )
  dialog.classList.add('preview-form')
  const form = $('#precision'),
    fields = form.elements,
    warning = form.querySelector('[role=alert]')
  const pad = document.createElement('div')
  pad.id = 'handle-pad'
  dialog.prepend(pad)
  function place() {
    const r = s.canvas.getBoundingClientRect()
    Object.assign(pad.style, {
      position: 'fixed',
      left: r.x + 'px',
      top: r.y + 'px',
      width: r.width + 'px',
      height: r.height + 'px',
      zIndex: -1,
    })
  }
  place()
  window.addEventListener('resize', place)
  const control = new TransformControls(s.cam, pad)
  const root = new T.Group(),
    helper = control.getHelper()
  const rest = new Set(
    parts(m)
      .map((p) => p.id)
      .filter((id) => !ids.has(id) && !hidden.has(id)),
  )
  function draw(data) {
    const group = modelGroup(data, true)
    if (data.points.length)
      group.add(
        new T.Points(
          new T.BufferGeometry().setFromPoints(
            data.points.map((p) => new T.Vector3(...p)),
          ),
          new T.PointsMaterial({ size: 6, color: 0x078776 }),
        ),
      )
    return group
  }
  const background = draw(subset(m, rest))
  let ghost,
    origin,
    op,
    inputs,
    updating = false,
    proposal
  const enabled = s.ctrl.enabled
  s.ctrl.enabled = false
  s.world.add(root, helper, background)
  const visible = nodes.filter((o) => o?.visible)
  visible.forEach((o) => (o.visible = false))
  control.setSize(0.8)
  function reset() {
    updating = true
    control.detach()
    op = fields.operation.value
    const align = op === 'align',
      scale = op === 'scale' || op === 'stretch'
    fields.pivot.parentElement.hidden = align || op === 'translate'
    $('#alignment').hidden = !align
    $('#xyz').innerHTML = align
      ? ''
      : pair(
          ...(op === 'scale' ? ['比例'] : ['X', 'Y', 'Z']).map((label, i) =>
            field(
              'fine' + i,
              label,
              scale ? 100 : 0,
              scale ? 0.1 : -1e6,
              1e6,
              'any',
              scale ? '%' : op === 'rotate' ? '°' : 'mm',
            ),
          ),
        )
    inputs = [...$('#xyz').querySelectorAll('input')]
    inputs.forEach((el) => (el.required = true))
    $('#notice').textContent =
      op === 'stretch'
        ? '单轴改变形状后，管径、厚度和非方体尺寸可能不再可调。'
        : op === 'rotate'
          ? '旋转后基础形状转为自由几何，保留点线编辑。'
          : ''
    origin = pivot(box, fields.pivot.value, anchor)
    root.position.copy(origin)
    root.rotation.set(0, 0, 0)
    root.scale.setScalar(1)
    if (ghost) dispose(ghost)
    ghost = draw(subset(m, ids))
    ghost.position.copy(origin).negate()
    root.add(ghost)
    if (!align) {
      control.setMode(scale ? 'scale' : op)
      control.attach(root)
    }
    updating = false
    preview()
  }
  function preview() {
    if (updating) return
    warning.textContent = ''
    proposal = null
    if (op === 'align') {
      try {
        const data = structuredClone(m)
        const gap = $('#alignment input')
        gap.parentElement.parentElement.hidden = fields.align.value !== 'gap'
        arrange(
          data,
          ids,
          fields.axis.value.toLowerCase(),
          fields.align.value,
          fields.align.value === 'gap' ? gap.valueAsNumber : 0,
        )
        dispose(ghost)
        ghost = draw(subset(data, ids))
        ghost.position.copy(origin).negate()
        root.add(ghost)
        proposal = data
      } catch (e) {
        warning.textContent = e.message
      }
      return
    }
    const v = inputs.map((el) => el.valueAsNumber)
    if (!v.every(Number.isFinite)) return
    if (op === 'translate') root.position.copy(origin).add(new T.Vector3(...v))
    if (op === 'rotate') root.rotation.set(...v.map(T.MathUtils.degToRad))
    if (op === 'scale') root.scale.setScalar(v[0] / 100)
    if (op === 'stretch') root.scale.fromArray(v.map((x) => x / 100))
  }
  control.addEventListener('objectChange', () => {
    const values =
      op === 'translate'
        ? root.position.clone().sub(origin).toArray()
        : op === 'rotate'
          ? root.rotation.toArray().slice(0, 3).map(T.MathUtils.radToDeg)
          : root.scale.toArray().map((x) => 100 * x)
    if (op === 'scale') {
      const factor = values['XYZ'.indexOf(control.axis)] ?? values[0]
      root.scale.setScalar(factor / 100)
      values[0] = factor
    }
    inputs.forEach((el, i) => (el.value = +values[i].toFixed(6)))
  })
  form.oninput = (e) =>
    [fields.operation, fields.pivot].includes(e.target) ? reset() : preview()
  form.onsubmit = (e) => {
    e.preventDefault()
    try {
      if (op !== 'align') {
        if (root.scale.toArray().some((v) => v < 0.001))
          throw Error('缩放不得低于 0.1%')
        root.updateMatrix()
        const matrix = root.matrix
          .clone()
          .multiply(
            new T.Matrix4().makeTranslation(
              ...origin.clone().negate().toArray(),
            ),
          )
        proposal = structuredClone(m)
        applyMatrix(proposal, ids, matrix)
      }
      if (proposal && submit(proposal)) dialog.close()
    } catch (e) {
      warning.textContent = e.message
    }
  }
  dialog.addEventListener(
    'close',
    () => {
      window.removeEventListener('resize', place)
      control.detach()
      control.dispose()
      helper.removeFromParent()
      dispose(root)
      dispose(background)
      visible.forEach((o) => (o.visible = true))
      s.ctrl.enabled = enabled
      pad.remove()
      dialog.classList.remove('preview-form')
    },
    { once: true },
  )
  reset()
}

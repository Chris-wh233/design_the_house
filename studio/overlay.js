import * as T from 'three'
import { dockPoint, LIMIT, PRECISION } from './anchor.js'

function segment(world, color) {
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array(6), 3))
  geo.setAttribute(
    'lineDistance',
    new T.BufferAttribute(new Float32Array(2), 1),
  )
  const line = new T.Line(
    geo,
    new T.LineDashedMaterial({
      color,
      dashSize: 18,
      gapSize: 12,
      transparent: true,
      opacity: 0.5,
      depthTest: false,
      depthWrite: false,
    }),
  )
  line.frustumCulled = false
  line.renderOrder = 2
  line.visible = false
  world.add(line)
  return line
}
function updateSegment(line, a, b) {
  const p = line.geometry.attributes.position,
    d = line.geometry.attributes.lineDistance
  p.setXYZ(0, a.x, a.y, a.z)
  p.setXYZ(1, b.x, b.y, b.z)
  p.needsUpdate = true
  d.setX(0, 0)
  d.setX(1, a.distanceTo(b))
  d.needsUpdate = true
}

export function anchorOverlay({
  stage,
  world,
  cam,
  canvas,
  anchor,
  onCoordinate,
  onPrecision,
  onConfigure,
  onFocus,
}) {
  const dot = document.createElement('div')
  dot.className = 'spatial-anchor'
  dot.setAttribute('aria-hidden', 'true')
  stage.append(dot)
  const panel = document.createElement('details')
  panel.className = 'anchor-panel'
  let compact
  function adapt() {
    if (document.body.classList.contains('flying')) return
    const next = stage.clientWidth < 880 || stage.clientHeight < 550
    if (compact !== next) panel.open = !next
    compact = next
  }
  adapt()
  const observer = new ResizeObserver(adapt)
  observer.observe(stage)
  panel.innerHTML = `<summary>空间锚点 <span data-anchor-state>停靠</span><span class="xyz"></span></summary>
    <label class="relative-mode"><input type="checkbox" data-relative> 相对移动</label>
    <div class="anchor-coords">${['X', 'Y', 'Z'].map((axis, i) => `<label>${axis}<input type="number" value="" placeholder="—" min="-${LIMIT}" max="${LIMIT}" step="any" data-coordinate="${i}" aria-label="锚点 ${axis} 坐标（mm）"></label>`).join('')}</div>
    <label class="anchor-precision">精度 <select aria-label="锚点移动精度">${Object.entries(
      PRECISION,
    )
      .map(
        ([i, p]) =>
          `<option value="${i}" ${i === '2' ? 'selected' : ''}>${i} · ${p.label}</option>`,
      )
      .join('')}</select></label>
    <div class="anchor-coords anchor-config"><label>步长 mm<input type="number" min="0.1" max="10000" step="any" data-config="step" value="10"></label><label>速度 mm/s<input type="number" min="0.1" max="10000" step="any" data-config="speed" value="200"></label></div>
    <div class="anchor-options"><label><input type="checkbox" data-projection checked> 地面投影</label><label><input type="checkbox" data-axes> 三轴辅助线</label></div>`
  stage.append(panel)
  const relative = panel.querySelector('[data-relative]')
  const coordinates = [...panel.querySelectorAll('[data-coordinate]')]
  const configs = [...panel.querySelectorAll('[data-config]')]
  const select = panel.querySelector('select')
  const status = panel.querySelector('[data-anchor-state]')
  const projection = panel.querySelector('[data-projection]'),
    axes = panel.querySelector('[data-axes]')
  const heightLine = segment(world, '#e08b35')
  const axisLines = ['#c75847', '#41935f', '#3e76c6'].map((c) =>
    segment(world, c),
  )
  const groundGeo = new T.BufferGeometry().setFromPoints([new T.Vector3()])
  const groundDot = new T.Points(
    groundGeo,
    new T.PointsMaterial({
      size: 7,
      color: '#e08b35',
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.65,
      depthTest: false,
      depthWrite: false,
    }),
  )
  groundDot.renderOrder = 2
  groundDot.visible = false
  world.add(groundDot)
  const ray = new T.Raycaster(),
    projected = new T.Vector3()
  let previous = null,
    previousCam = null
  const xyz = panel.querySelector('.xyz')
  const updateFields = () => {
    xyz.textContent = anchor.position
      ? anchor.position
          .toArray()
          .map((v, i) => 'XYZ'[i] + ' ' + Number(v.toFixed(2)))
          .join('  ')
      : ''
    panel.classList.toggle('relative', relative.checked)
    coordinates.forEach((el, i) => {
      if (document.activeElement !== el)
        el.value = relative.checked
          ? 0
          : anchor.position
            ? Number(anchor.position.getComponent(i).toFixed(4))
            : ''
    })
    configs.forEach((el) => {
      if (document.activeElement !== el) el.value = anchor[el.dataset.config]
    })
    select.value = String(anchor.mode)
  }
  panel.addEventListener('focusin', onFocus)
  panel.addEventListener('change', (e) => {
    const el = e.target
    if (el.dataset.coordinate !== undefined) {
      if (
        el.value.trim() !== '' &&
        el.checkValidity() &&
        Number.isFinite(el.valueAsNumber)
      ) {
        onCoordinate(+el.dataset.coordinate, el.valueAsNumber, relative.checked)
        if (relative.checked) el.value = 0
      } else
        el.value = relative.checked
          ? 0
          : anchor.position
            ? Number(
                anchor.position.getComponent(+el.dataset.coordinate).toFixed(4),
              )
            : ''
    } else if (el.dataset.config) {
      if (el.value.trim() !== '' && el.checkValidity())
        onConfigure(el.dataset.config, el.valueAsNumber)
      el.value = anchor[el.dataset.config]
    } else if (el === select) onPrecision(+el.value)
    updateFields()
  })
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input[type=number]')) {
      e.preventDefault()
      e.stopPropagation()
      e.target.blur()
      canvas.focus({ preventScroll: true })
    }
  })
  return {
    setCamera(next) {
      cam = next
    },
    hideGuides() {
      groundDot.visible = heightLine.visible = false
      for (const line of axisLines) line.visible = false
    },
    render(moving, model) {
      const w = canvas.clientWidth,
        h = canvas.clientHeight
      if (w <= 0 || h <= 0) return
      cam.updateMatrixWorld()
      let x,
        y,
        visible = true,
        occluded = false
      if (anchor.docked) {
        const p = dockPoint(w, h)
        x = p.x
        y = p.y
      } else {
        projected.copy(anchor.position).project(cam)
        visible =
          projected.z >= -1 &&
          projected.z <= 1 &&
          Math.abs(projected.x) <= 1.03 &&
          Math.abs(projected.y) <= 1.03
        x = ((projected.x + 1) * w) / 2
        y = ((1 - projected.y) * h) / 2
        // Only recompute occlusion when anchor/camera changes; reuse the visible overlay.
        const pose =
          cam.matrixWorld.elements.join(',') +
          ':' +
          cam.projectionMatrix.elements.join(',')
        if (
          visible &&
          model &&
          (!previous?.equals(anchor.position) ||
            previousCam !== pose ||
            model !== this.lastModel)
        ) {
          ray.setFromCamera(new T.Vector2(projected.x, projected.y), cam)
          const distance = ray.ray.origin.distanceTo(anchor.position)
          ray.far = Math.max(0, distance - 1)
          occluded =
            ray.intersectObjects(
              model.children.filter((o) => o.isMesh),
              false,
            ).length > 0
          this.lastOccluded = occluded
          this.lastModel = model
        } else occluded = this.lastOccluded || false
        if (!previous?.equals(anchor.position)) {
          const p = anchor.position,
            ground = new T.Vector3(p.x, 0, p.z)
          updateSegment(heightLine, p, ground)
          groundDot.position.copy(ground)
          axisLines.forEach((line, i) => {
            const a = p.clone(),
              b = p.clone()
            a.setComponent(i, a.getComponent(i) - 400)
            b.setComponent(i, b.getComponent(i) + 400)
            updateSegment(line, a, b)
          })
          updateFields()
        }
        previous = anchor.position.clone()
        previousCam = pose
      }
      if (anchor.docked && previous) {
        previous = null
        updateFields()
      }
      dot.hidden = !visible
      dot.style.left = `${x}px`
      dot.style.top = `${y}px`
      dot.classList.toggle('moving', moving)
      dot.classList.toggle('occluded', occluded && !anchor.docked)
      dot.classList.toggle('snapped', anchor.snapTarget !== null)
      status.textContent = anchor.docked
        ? '停靠'
        : anchor.snapTarget !== null
          ? '已吸附'
          : '已定位'
      heightLine.visible = groundDot.visible =
        !anchor.docked && projection.checked
      axisLines.forEach(
        (line) => (line.visible = !anchor.docked && axes.checked),
      )
    },
    dispose: () => observer.disconnect(),
    updateFields,
  }
}

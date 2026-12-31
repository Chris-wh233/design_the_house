import * as T from 'three'
import { indexErase, contained } from './erase.js'

function highlight(world, units, cam, rect, selecting) {
  const group = new T.Group()
  const style = {
    color: selecting ? 0x008cbe : 0xe32232,
    transparent: true,
    depthWrite: false,
  }
  const buffers = []
  function buffer(count) {
    const geo = new T.BufferGeometry()
    geo.setAttribute(
      'position',
      new T.BufferAttribute(new Float32Array(count * 3), 3).setUsage(
        T.DynamicDrawUsage,
      ),
    )
    geo.setDrawRange(0, 0)
    buffers.push(geo)
    return geo
  }
  let n = 0,
    p = 0,
    f = 0
  for (const u of units) {
    p += u.dots.length
    for (const path of u.paths) n += 2 * (path.length - 1)
    for (const face of u.faces3d) f += face.length
  }
  const lines = buffer(n),
    dots = buffer(p),
    faces = buffer(f)
  // Cache distances in CSS pixels. Continue the dash pattern across the
  // sampled segments of a curve, including short spans.
  const distances = new T.BufferAttribute(new Float32Array(n), 1).setUsage(
    T.DynamicDrawUsage,
  )
  lines.setAttribute('lineDistance', distances)
  const tmp = new T.Vector3()
  for (const u of units) {
    u.distances = u.paths.map((path) => {
      const values = new Float32Array(path.length)
      let x, y
      for (let i = 0; i < path.length; i++) {
        tmp.copy(path[i]).project(cam)
        if (i)
          values[i] =
            values[i - 1] +
            Math.hypot(
              ((tmp.x - x) * rect.width) / 2,
              ((tmp.y - y) * rect.height) / 2,
            )
        x = tmp.x
        y = tmp.y
      }
      return values
    })
  }
  const hidden = new T.LineSegments(
    lines,
    new T.LineDashedMaterial({
      ...style,
      depthFunc: T.GreaterDepth,
      dashSize: 5,
      gapSize: 3,
    }),
  )
  group.add(
    new T.Mesh(
      faces,
      new T.MeshBasicMaterial({
        ...style,
        depthTest: false,
        side: T.DoubleSide,
        opacity: 0.32,
      }),
    ),
    hidden,
    new T.LineSegments(lines, new T.LineBasicMaterial(style)),
    new T.Points(
      dots,
      new T.PointsMaterial({
        ...style,
        sizeAttenuation: false,
        size: 9,
        depthTest: false,
      }),
    ),
  )
  group.children.forEach((o, i) => {
    o.renderOrder = 100 + i
    o.frustumCulled = false
  })
  world.add(group)
  return {
    update(selected) {
      let a = 0,
        b = 0,
        c = 0
      for (const u of selected) {
        for (const [k, path] of u.paths.entries())
          for (let i = 1; i < path.length; i++) {
            distances.setX(a, u.distances[k][i - 1])
            distances.setX(a + 1, u.distances[k][i])
            lines.attributes.position.setXYZ(
              a++,
              path[i - 1].x,
              path[i - 1].y,
              path[i - 1].z,
            )
            lines.attributes.position.setXYZ(
              a++,
              path[i].x,
              path[i].y,
              path[i].z,
            )
          }
        for (const v of u.dots)
          dots.attributes.position.setXYZ(b++, v.x, v.y, v.z)
        for (const face of u.faces3d)
          for (const v of face)
            faces.attributes.position.setXYZ(c++, v.x, v.y, v.z)
      }
      distances.needsUpdate = true
      ;[a, b, c].forEach((count, i) => {
        const geo = buffers[i]
        geo.setDrawRange(0, count)
        if (count) geo.attributes.position.needsUpdate = true
      })
    },
    dispose() {
      group.removeFromParent()
      for (const geo of buffers) geo.dispose()
      for (const o of group.children) o.material.dispose()
    },
  }
}
export function marquee(
  s,
  m,
  done,
  remove,
  selecting = '',
  filter = (_, hits) => hits,
) {
  const { canvas, cam, world, ctrl } = s
  const rect = canvas.getBoundingClientRect()
  const units = indexErase(m, cam, rect.width, rect.height)
  const overlay = highlight(world, units, cam, rect, selecting)
  const dialog = document.querySelector('dialog')
  const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
  dialog.classList.add('erase-layer')
  dialog.setAttribute('aria-label', '框选擦除')
  dialog.innerHTML = `<section class="erase-bar"><strong>框选擦除</strong><output>已选 0</output><button autofocus>取消</button><button class="danger line" data-erase disabled>删除</button></section>
 <div class="erase-field"><div class="erase-box" hidden>${handles.map((h) => '<i data-grip="' + h + '"></i>').join('')}</div></div>`
  const erase = dialog.querySelector('[data-erase]')
  if (selecting) {
    dialog.setAttribute('aria-label', selecting)
    dialog.querySelector('strong').textContent = selecting
    erase.textContent = '确认选择'
    erase.className = 'primary'
  }
  const field = dialog.querySelector('.erase-field'),
    box = field.firstElementChild,
    output = dialog.querySelector('output')
  Object.assign(field.style, {
    left: rect.left + 'px',
    top: rect.top + 'px',
    width: rect.width + 'px',
    height: rect.height + 'px',
  })
  let drag,
    area,
    selected = [],
    raf,
    closed = false
  const ac = new AbortController()
  const on = (node, name, fn) =>
    node.addEventListener(name, fn, { signal: ac.signal })
  function close() {
    if (closed) return
    closed = true
    cancelAnimationFrame(raf)
    ac.abort()
    overlay.dispose()
    dialog.close()
    dialog.classList.remove('erase-layer')
    dialog.removeAttribute('aria-label')
    dialog.replaceChildren()
    document.body.classList.remove('erasing')
    ctrl.enabled = true
    done()
  }
  function render() {
    raf = 0
    if (!area) return
    const { left, top, right, bottom } = area
    box.hidden = right === left || top === bottom
    Object.assign(box.style, {
      left: left + 'px',
      top: top + 'px',
      width: right - left + 'px',
      height: bottom - top + 'px',
    })
    const hits = filter(units, contained(units, area))
    if (
      hits.length === selected.length &&
      hits.every((u, i) => u === selected[i])
    )
      return
    erase.disabled = !hits.length
    selected = hits
    overlay.update(hits)
    const count = [0, 0, 0]
    for (const u of hits)
      count[
        u.faces.length ||
        u.edges.length + u.curves.length > 1 ||
        u.paths[0]?.[0].equals(u.paths[0].at(-1))
          ? 2
          : u.paths.length
            ? 1
            : 0
      ]++
    output.textContent =
      '已选 ' +
      hits.length +
      ' · 点 ' +
      count[0] +
      ' / 线 ' +
      count[1] +
      ' / 图形 ' +
      count[2]
  }
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v))
  function move(e) {
    if (!drag || drag.id !== e.pointerId) return
    const x = clamp(e.clientX - rect.left, 0, rect.width),
      y = clamp(e.clientY - rect.top, 0, rect.height)
    let { left, right, top, bottom } = drag.area
    const h = drag.handle
    if (h === 'move') {
      const dx = clamp(x - drag.x, -left, rect.width - right),
        dy = clamp(y - drag.y, -top, rect.height - bottom)
      left += dx
      right += dx
      top += dy
      bottom += dy
    } else {
      if (h.includes('w')) left = x
      if (h.includes('e')) right = x
      if (h.includes('n')) top = y
      if (h.includes('s')) bottom = y
    }
    area = {
      left: Math.min(left, right),
      top: Math.min(top, bottom),
      right: Math.max(left, right),
      bottom: Math.max(top, bottom),
    }
    raf ||= requestAnimationFrame(render)
  }
  on(field, 'pointerdown', (e) => {
    if (e.button !== 0 || drag) return
    const x = e.clientX - rect.left,
      y = e.clientY - rect.top
    if (e.target === field) area = { left: x, right: x, top: y, bottom: y }
    drag = {
      id: e.pointerId,
      x,
      y,
      area,
      handle: e.target.dataset.grip || (e.target === box ? 'move' : 'se'),
    }
    e.preventDefault()
    dialog.focus({ preventScroll: true })
    field.setPointerCapture(e.pointerId)
    move(e)
  })
  on(field, 'pointermove', move)
  on(field, 'pointerup', (e) => {
    if (drag?.id === e.pointerId) {
      move(e)
      drag = null
      cancelAnimationFrame(raf)
      render()
    }
  })
  on(field, 'pointercancel', close)
  on(window, 'blur', close)
  on(window, 'resize', close)
  const observer = new ResizeObserver(() => {
    const r = canvas.getBoundingClientRect()
    if (r.width !== rect.width || r.height !== rect.height) close()
  })
  observer.observe(canvas)
  ac.signal.onabort = () => observer.disconnect()
  on(dialog, 'click', (e) => e.stopPropagation())
  on(dialog, 'contextmenu', (e) => e.preventDefault())
  on(dialog, 'wheel', (e) => e.preventDefault())
  on(dialog, 'cancel', (e) => {
    e.preventDefault()
    close()
  })
  function confirm() {
    if (drag || closed || !selected.length || raf) return
    const current = canvas.getBoundingClientRect()
    if (current.width !== rect.width || current.height !== rect.height)
      return close()
    const batch = selected
    close()
    remove(batch)
  }
  on(erase, 'click', confirm)
  on(dialog, 'keydown', (e) => {
    if (
      e.key === (selecting ? 'Enter' : 'Delete') &&
      !e.repeat &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.metaKey
    ) {
      e.preventDefault()
      confirm()
    }
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    }
  })
  on(dialog.querySelector('button'), 'click', close)
  ctrl.enabled = false
  document.body.classList.add('erasing')
  dialog.showModal()
  return close
}

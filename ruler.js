// Measurements live only in this view. Both editors supply world coordinates in mm.
export function measurement(a, b) {
  const delta = b.map((v, i) => v - a[i])
  return { delta, distance: Math.hypot(...delta) }
}

export function ruler(stage, project) {
  let a,
    b,
    fixed = false,
    last = ''
  const line = document.createElement('div')
  line.className = 'ruler-line'
  const card = document.createElement('details')
  card.className = 'ruler-result'
  card.innerHTML = '<summary></summary><div></div>'
  for (const type of ['pointerdown', 'pointerup', 'click', 'dblclick'])
    card.addEventListener(type, (e) => e.stopPropagation())
  function clear() {
    a = b = null
    last = ''
    fixed = false
    line.remove()
    card.remove()
    card.open = false
  }
  function draw() {
    if (!a) return
    if (line.parentNode !== stage) {
      stage.append(line, card)
      last = ''
    }
    const p = project(a),
      q = project(b || a)
    line.hidden = !p || !q
    card.hidden = !b
    if (!p || !q) return
    const key = [...p, ...q].join()
    if (last === key) return
    last = key
    const x = q[0] - p[0],
      y = q[1] - p[1]
    line.style.left = p[0] + 'px'
    line.style.top = p[1] + 'px'
    line.style.width = Math.hypot(x, y) + 'px'
    line.style.transform = 'rotate(' + Math.atan2(y, x) + 'rad)'
  }
  function move(point) {
    if (!a || fixed || !point) return
    b = [...point]
    const { distance, delta } = measurement(a, b)
    const fmt = (n) => Number(n.toFixed(2))
    card.firstChild.textContent = fmt(distance) + ' mm'
    card.lastChild.textContent =
      delta.map((v, i) => 'Δ' + 'XYZ'[i] + ' ' + fmt(v)).join(' · ') + ' mm'
    card.style.pointerEvents = 'none'
    draw()
  }
  function pick(point) {
    if (!point) return
    if (fixed) clear()
    if (!a) {
      a = [...point]
      draw()
      return
    }
    move(point)
    fixed = true
    card.style.pointerEvents = 'auto'
  }
  return { draw, move, pick, clear }
}

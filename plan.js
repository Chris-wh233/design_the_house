import { ruler } from './ruler.js'
import { wallLimit } from './project.js'
import {
  uid,
  clamp,
  dist,
  sub,
  mix,
  nearest,
  length,
  inRoom,
  rectangle,
  wall,
  fits,
  roomsFor,
} from './geometry'
import {
  $,
  B,
  esc,
  icon,
  rows,
  section,
  field,
  pair,
  panel,
  nameField,
  toast,
  rail,
  palette,
  swatches,
  controls,
  bottom,
  kind,
} from './ui'
const tools = [
  ['select', 'MousePointer2', '选择'],
  ['wall', 'PenLine', '画墙'],
  ['box', 'RectangleHorizontal', '房间'],
  ['door', 'DoorOpen', '门洞'],
  ['window', 'Grid2x2', '窗洞'],
  null,
  ['hand', 'Hand', '平移'],
  ['erase', 'Eraser', '擦除'],
]
export function plan(app) {
  const stage = $('#stage'),
    doc = () => app.d
  let mode = 'select',
    sel = {},
    start = null,
    cursor = null,
    drag = null,
    grid = true,
    snap = true,
    dims = true,
    W,
    H,
    S,
    baseS,
    ox,
    oy
  const pt = ([x, y]) => [x * S + ox, y * S + oy],
    model = ([x, y]) => [(x - ox) / S, (y - oy) / S]
  function bbox() {
    let points = doc().walls.flatMap((w) => [w.a, w.b])
    if (!points.length)
      points = [
        [0, 0],
        [10500, 8000],
      ]
    return [0, 1].map((i) => [
      Math.min(...points.map((p) => p[i])),
      Math.max(...points.map((p) => p[i])),
    ])
  }
  const tape = ruler(stage, pt)
  function fit() {
    W = stage.clientWidth
    H = stage.clientHeight
    let [[x, r], [y, b]] = bbox()
    S = baseS = Math.max(
      0.0005,
      Math.min(
        (W - (W > 620 ? 249 : 145)) / Math.max(1200, r - x),
        (H - (H > 530 ? 226 : 155)) / Math.max(1200, b - y),
      ),
    )
    ox = (W - (r + x) * S) / 2 + (W > 620 ? 25 : 18)
    oy = (H - (b + y) * S) / 2 + 8
    paint()
    foot()
  }
  function zoom(f, center = [W / 2, H / 2]) {
    let p = model(center)
    S = clamp(S * f, baseS * 0.15, Math.max(0.85, baseS * 4))
    ;[ox, oy] = sub(
      center,
      p.map((a) => a * S),
    )
    paint()
    foot()
  }
  function foot() {
    $('#foot').innerHTML =
      `<div class="scale"><div style="width:${clamp(S * 1000, 25, 145)}px"></div>${(clamp(S * 1000, 25, 145) / S / 1000).toFixed(1)} m</div>${bottom(Math.round((S / baseS) * 100) + '%')}`
  }
  function bars() {
    $('#tools').innerHTML = rail(tools, mode)
    $('#top').innerHTML =
      `<div class="float">${B('new', 'FilePlus2', '新建')}</div>${controls()}<div class="float end">${B('grid', 'Grid3x3', '', grid ? 'on' : '', '显示网格')}${B('snap', 'Magnet', '', snap ? 'on' : '', '自动吸附')}${B('measure', 'Ruler', '量距', mode === 'measure' ? 'on' : '', '两点量距')}${B('dims', 'MoveHorizontal', '', dims ? 'on' : '', '尺寸标注')}</div>`
    $('#hint').innerHTML =
      mode === 'select'
        ? ''
        : `<div class="float">${{ measure: '点两处量距 · Esc 退出', box: '按住左键拖出矩形房间', wall: '依次点击连接墙体 · Esc 结束', door: '在墙上点击放置门洞', window: '在墙上点击放置窗洞', hand: '拖动平移画布', erase: '点击墙体或门窗以移除' }[mode]}</div>`
    stage.style.cursor =
      mode === 'select' ? 'default' : mode === 'hand' ? 'grab' : 'crosshair'
    app.history()
  }
  function side() {
    let d = doc(),
      rs = app.rs,
      w = d.walls.find((w) => w.id === sel.wall),
      h = w?.holes.find((h) => h.id === sel.hole),
      r = rs[sel.room]
    let total = rs.reduce((s, r) => s + r.area, 0)
    const back = B('back', 'ChevronLeft', '户型概览', 'back')
    let html = `<h2>户型概览 <small>${icon('Layers', 15)} 单层</small></h2>
 <div class="stats"><div><small>总面积</small><strong>${total.toFixed(2)} <em>m²</em></strong></div><div><small>房间数量</small><strong>${rs.length} <em>间</em></strong></div></div>
 ${section('建筑参数')}${pair(field('height', '层高', d.height, 2200, 8000), field('thick', '墙厚', d.thick, 50, 600))}
 <hr>${section('房间列表', `<small>${rs.length} 个空间</small>`)}
 ${rows(rs) || '<p>选择左侧「房间」拖出矩形，或用「画墙」围出一个闭合区域。</p>'}`
    if (r)
      html =
        back +
        `<h2>房间属性</h2>${nameField(r.meta.name, 'name', '空间名称')}${section('图纸填色')}${swatches(palette, palette[r.meta.color])}<p>面积 ${r.area.toFixed(2)} m²，按墙体中心线计算。</p><hr>${section('房间列表')}${rows(rs, 'room', sel.room)}`
    if (w) {
      html =
        back +
        (h
          ? `<h2>${h.type === 'door' ? '门洞' : '窗洞'}属性</h2>${pair(field('width', '宽度', h.w, 200, length(w) - 60), field('pos', '距墙起点', h.x, 0, length(w)))}${h.type === 'door' ? pair(B('flip', 'FlipVertical', '开向', 'line'), h.w > 1700 ? '' : B('reverse', 'FlipHorizontal', '铰链', 'line')) : ''}<p>沿墙拖动可更改位置。三维空间会保留实际开口。</p>`
          : `<h2>墙体属性</h2>${field('length', '墙体长度', length(w), 200, 80000)}${pair(field('height', '层高', d.height, 2200, 8000), field('thick', '墙厚', d.thick, 50, 600))}<p>拖动圆点调整端点，拖动墙身可平移。修改长度时保留起点。墙厚与层高应用于整个户型。</p>`) +
        B('delete', 'Trash2', h ? '删除洞口' : '删除墙体', 'line danger wide')
    }
    panel(
      html,
      `<small>${icon('Ruler', 15)} 尺寸单位 mm · 墙中心线计量</small>${B('confirm:space', 'Box', '确认户型', 'primary wide', '确认户型', !rs.length)}`,
    )
  }
  function paint() {
    if (!W) return
    const d = doc(),
      rs = app.rs,
      th = Math.max(3, d.thick * S),
      ink = '#35454b',
      green = '#07836e'
    let step = 200 * S
    while (step < 9) step *= 2
    while (step > 26) step /= 2
    stage.style.backgroundSize = `${step}px ${step}px,${step}px ${step}px,${5 * step}px ${5 * step}px,${5 * step}px ${5 * step}px`
    stage.style.backgroundPosition = `${ox}px ${oy}px`
    stage.className = grid ? 'grid' : ''
    const L = ([x, y], [u, v], color = ink, width = 1, attr = '') =>
      `<line x1="${x}" y1="${y}" x2="${u}" y2="${v}" stroke="${color}" stroke-width="${width}" ${attr}/>`
    const dot = (p) =>
      `<circle cx="${p[0]}" cy="${p[1]}" r="5" fill="white" stroke="${green}" stroke-width="2"/>`
    const T = (p, t, size = 13, fill = '#596b72', attrs = '') =>
      `<text x="${p[0]}" y="${p[1]}" text-anchor="middle" dominant-baseline="central" font-size="${size}" fill="${fill}" ${attrs}>${esc(t)}</text>`
    let svg = `<svg width="100%" height="100%"><defs><pattern id="deck" patternUnits="userSpaceOnUse" width="${S * 2400}" height="${S * 600}" x="${ox}" y="${oy}" viewBox="0 0 2400 600"><path d="M0 0H2400M0 200H2400M0 400H2400M0 0V200M900 200V400M1700 400V600" fill="none" stroke="#88694a" opacity=".11" stroke-width="10"/></pattern><pattern id="tile" patternUnits="userSpaceOnUse" width="${S * 500}" height="${S * 500}" x="${ox}" y="${oy}"><path d="M0 0H${S * 500}M0 0V${S * 500}" stroke="#64797d" opacity=".17" stroke-width="1.6"/></pattern></defs>`
    rs.forEach((r, i) => {
      let path = [r.ps, ...r.holes]
        .map((ps) => 'M' + ps.map(pt).join('L') + 'Z')
        .join('')
      svg += `<path fill-rule="evenodd" d="${path}" fill="${palette[r.meta.color]}"/><path fill-rule="evenodd" d="${path}" fill="url(#${/卫|阳台|厨|浴/.test(r.meta.name) ? 'tile' : 'deck'})"/>`
      if (i === sel.room)
        svg += `<path fill-rule="evenodd" d="${path}" fill="#099e8022" stroke="${green}" stroke-width="${th + 5}"/>`
    })
    for (let w of d.walls)
      svg += L(
        pt(w.a),
        pt(w.b),
        sel.wall === w.id && !sel.hole ? green : ink,
        th,
        'stroke-linecap="square"',
      )
    for (let w of d.walls) {
      let [x, y] = pt(w.a),
        [u, v] = sub(w.b, w.a)
      for (let h of w.holes) {
        let a = h.w * S,
          c = sel.hole === h.id ? green : '#56666b'
        svg += `<g transform="translate(${x} ${y}) rotate(${(Math.atan2(v, u) * 180) / Math.PI}) translate(${S * h.x - a / 2} 0)"><rect y="${-th / 2 - 0.5}" width="${a}" height="${th + 1}" fill="${h.type === 'window' ? '#ecf9fb' : '#fcfaf5'}"/>`
        if (h.type === 'window')
          svg +=
            L([0, -th * 0.41], [a, -th * 0.41], c, 1.7) +
            L([0, th * 0.41], [a, th * 0.41], c, 1.7) +
            L([0, 0], [a, 0], c, 1) +
            L([a / 2, -th * 0.4], [a / 2, th * 0.4], c, 1.4)
        else {
          const multi = h.w > 1700,
            b = multi ? a * 0.5 : a
          for (let rev of multi ? [false, true] : [h.reverse])
            svg += `<g transform="translate(${rev ? a : 0} 0) scale(${rev ? -1 : 1} ${h.flip ? -1 : 1})">${L([0, 0], [0, b], c, 2.4)}<path d="M0 ${b}A${b} ${b} 0 0 0 ${b} 0" fill="none" stroke="${c}" stroke-width="1.1"/></g>`
        }
        if (sel.hole === h.id) svg += L([0, 0], [a, 0], green, 5)
        svg += '</g>'
      }
    }
    rs.forEach((r, i) => {
      let [x, y] = pt(r.center),
        name = r.meta.name,
        sz = clamp(S * 235, 12, 18),
        short = r.area < 11 || S < 0.051
      if (S * Math.sqrt(r.area) * 1000 < 56) return
      const fitsLabel = (width, top, bottom) => {
        const gap = d.thick / 2 + 2 / S
        for (const dx of [-1, 0, 1])
          for (const dy of [top / S - gap, bottom / S + gap])
            if (
              !inRoom(r, [
                r.center[0] + dx * (width / 2 / S + gap),
                r.center[1] + dy,
              ])
            )
              return false
        return true
      }
      let label = name.length > 10 ? name.slice(0, 9) + '…' : name
      while (label.length > 2 && !fitsLabel(label.length * sz, -sz / 2, sz / 2))
        label = label.slice(0, -2) + '…'
      if (!fitsLabel(label.length * sz, -sz / 2, sz / 2)) return
      const area = r.area.toFixed(2) + ' m²'
      const width = Math.max(label.length * sz, area.length * 9)
      if (!short && !fitsLabel(width, -40, 31)) short = true
      const detail = !short || fitsLabel(width, -20, 19)
      if (!short)
        svg += `<g transform="translate(${x - 12} ${y - 39})" style="color:#4a5b5b">${icon(kind(name), 24)}</g>`
      svg += T(
        [x, y + (short && detail ? -10 : 0)],
        label,
        sz,
        '#2a3c40',
        'font-weight="600"',
      )
      if (detail)
        svg += T(
          [x, y + (short ? 10 : 22)],
          area,
          clamp(sz - 2, 12, 14),
          '#526065',
        )
    })
    let [[x, r], [y, b]] = bbox()
    if (dims && d.walls.length) {
      const dim = (axis, edge, sign, whole) => {
        let val = [x, y][axis],
          end = [r, b][axis],
          p = (n) => (axis ? [edge, n] : [n, edge])
        const vs = whole
          ? [val, end]
          : [
              ...new Set([
                val,
                end,
                ...d.walls
                  .flatMap((w) => [w.a, w.b])
                  .filter((a) => Math.abs(a[1 - axis] - edge) < 1)
                  .map((a) => Math.round(a[axis])),
              ]),
            ].sort((a, b) => a - b)
        let offset = sign * (th / 2 + 26)
        for (let i = 0; i < vs.length; i++) {
          let q = pt(p(vs[i])),
            pos = q[axis],
            z = q[1 - axis] + offset,
            xy = (a, b) => (axis ? [b, a] : [a, b]),
            g = '#839298'
          svg +=
            L(
              xy(pos, q[1 - axis] + sign * (th / 2 + 5)),
              xy(pos, z + sign * 6),
              g,
              0.85,
            ) + L(xy(pos - 3, z + 3), xy(pos + 3, z - 3), g, 1.3)
          if (i) {
            let size = vs[i] - vs[i - 1],
              prev = pos - size * S,
              center = xy((prev + pos) / 2, z)
            svg += L(xy(prev, z), xy(pos, z), g, 0.85)
            if (size * S > 41)
              svg += T(
                center,
                Math.round(size).toLocaleString('en-US'),
                12,
                '#52656b',
                `stroke="#f9fbfb" stroke-width="6" paint-order="stroke" font-weight="500" ${axis ? `transform="rotate(-90 ${center.join(' ')})"` : ''}`,
              )
          }
        }
      }
      dim(0, y, -1, false)
      dim(1, x, -1, false)
      dim(1, r, 1, false)
      dim(0, b, 1, true)
    }
    let selected = d.walls.find((w) => w.id === sel.wall)
    if (selected && !sel.hole) {
      let [x, y] = pt(mix(selected.a, selected.b, 0.5))
      svg +=
        dot(pt(selected.a)) +
        dot(pt(selected.b)) +
        T(
          [x, y - 19],
          Math.round(length(selected)) + ' mm',
          14,
          green,
          'stroke="white" stroke-width="5" paint-order="stroke"',
        )
    }
    if (start && cursor) {
      let walls =
        mode === 'box'
          ? rectangle(...start, ...sub(cursor, start))
          : [wall(start, cursor)]
      for (let w of walls)
        svg += L(pt(w.a), pt(w.b), green, th, 'opacity=".68"')
      let [x, y] = pt(cursor)
      svg +=
        dot(pt(start)) +
        dot(pt(cursor)) +
        T(
          [x, y - 24],
          (mode === 'box'
            ? sub(cursor, start)
                .map((n) => Math.abs(Math.round(n)))
                .join(' × ')
            : Math.round(dist(cursor, start))) + ' mm',
          14,
          green,
          'stroke="white" stroke-width="4" paint-order="stroke"',
        )
    } else if (cursor && ['box', 'wall', 'door', 'window'].includes(mode))
      svg += dot(pt(cursor))
    if (!d.walls.length && !start)
      svg += T([W / 2, H / 2], '拖出第一个房间，或选择「画墙」逐点绘制', 15)
    stage.innerHTML =
      svg +
      `</svg><div class="north">N<svg width="21" height="26" viewBox="0 0 22 28"><path d="M11 1 2 26 11 21 20 26Z" fill="#41555c"/><path d="M11 6V20L18 24Z" fill="white"/></svg></div>`
    tape.draw()
  }

  const local = (e) => {
    let b = stage.getBoundingClientRect()
    return [e.clientX - b.left, e.clientY - b.top]
  }
  function hit(p, skip) {
    let candidates = doc()
      .walls.filter((w) => w.id !== skip)
      .map((w) => ({ w, ...nearest(w, p) }))
      .sort((a, b) => a.d - b.d)
    let h = candidates[0]
    if (h && h.d < Math.max(doc().thick / 2, 11 / S)) {
      h.hole = h.w.holes.find(
        (o) => Math.abs(o.x - h.t * length(h.w)) < o.w / 2,
      )
      return h
    }
  }
  function snapped(e, skip) {
    let p = model(local(e))
    if (snap && !e.altKey) {
      let ps = doc()
        .walls.filter((w) => w.id !== skip)
        .flatMap((w) => [w.a, w.b])
        .sort((a, b) => dist(a, p) - dist(b, p))
      if (ps.length && dist(ps[0], p) < 11 / S) p = [...ps[0]]
      else {
        let m = hit(p, skip)
        p = p.map((x) => Math.round(x / 100) * 100)
        if (m) p = nearest(m.w, p).q
      }
    } else p = p.map(Math.round)
    if (start && mode === 'wall' && e.shiftKey) {
      let j = Math.abs(p[0] - start[0]) > Math.abs(p[1] - start[1]) ? 1 : 0
      p[j] = start[j]
    }
    return p
  }
  function redraw() {
    bars()
    side()
    paint()
  }
  function reset() {
    tape.clear()
    sel = {}
    start = drag = cursor = null
    mode = 'select'
    redraw()
    fit()
  }
  function del() {
    if (!sel.wall) return
    app.commit(() => {
      let d = doc(),
        w = d.walls.find((w) => w.id === sel.wall)
      if (sel.hole) w.holes = w.holes.filter((h) => h.id !== sel.hole)
      else d.walls = d.walls.filter((v) => v !== w)
    }, true)
    sel = {}
    redraw()
  }
  function shiftWall(w, a, b, list) {
    for (let u of list) {
      if (u.id === w.id) {
        u.a = a
        u.b = b
        continue
      }
      for (let k of ['a', 'b']) {
        let h = nearest(w, u[k])
        if (h.d < 0.01) u[k] = mix(a, b, h.t)
      }
    }
  }
  function valid(list) {
    return list.every(
      (w) => length(w) >= 100 && w.holes.every((h) => fits(w, h)),
    )
  }
  function change(list) {
    if (!valid(list)) return toast('墙体太短或洞口重叠，请调整尺寸')
    app.commit(() => (doc().walls = list), true)
  }
  function addWalls(ws) {
    if (doc().walls.length + ws.length > wallLimit) {
      toast('最多 800 面墙，本次绘制未添加，请先删减墙体')
      return false
    }
    return app.commit(() => doc().walls.push(...ws), true)
  }
  function down(e) {
    stage.setPointerCapture(e.pointerId)
    let xy = local(e),
      p = model(xy),
      m = hit(p),
      q = snapped(e)
    if (mode === 'hand' || e.button === 1 || e.button === 2) {
      drag = { pan: true, xy, ox, oy }
      return
    }
    if (mode === 'measure') {
      tape.pick(q)
      return
    }
    if (mode === 'box') {
      start = cursor = q
      return
    }
    if (mode === 'wall') {
      if (start && dist(start, q) > 100) {
        let w = wall(start, q)
        if (
          doc().walls.some(
            (u) => nearest(u, w.a).d < 0.01 && nearest(u, w.b).d < 0.01,
          )
        )
          toast('这段墙已存在')
        else if (!addWalls([w])) return
      }
      start = q
      cursor = q
      redraw()
      return
    }
    if (['door', 'window'].includes(mode)) {
      if (!m) return toast('请在墙体上选择位置')
      let w = m.w,
        width = mode === 'door' ? 900 : 1400
      let h = {
        id: uid(),
        type: mode,
        w: width,
        x: clamp(
          Math.round((m.t * length(w)) / 10) * 10,
          width / 2 + 80,
          length(w) - width / 2 - 80,
        ),
      }
      if (!fits(w, h)) return toast('此处空间不足，或与其他洞口重叠')
      app.commit(() => w.holes.push(h), true)
      sel = { wall: w.id, hole: h.id }
      mode = 'select'
      redraw()
      return
    }
    sel = m
      ? { wall: m.w.id, hole: m.hole?.id }
      : { room: app.rs.findIndex((r) => inRoom(r, p)) }
    if (mode === 'erase') {
      del()
      return
    }
    if (m) {
      let w = m.w
      drag = {
        w,
        h: m.hole,
        xy,
        p,
        end: dist(w.a, p) < 11 / S ? 'a' : dist(w.b, p) < 11 / S ? 'b' : null,
      }
    }
    if (innerWidth < 760 && (m || sel.room >= 0))
      document.body.classList.add('open')
    redraw()
  }
  function move(e) {
    let xy = local(e)
    if (drag?.pan) {
      ox = drag.ox + xy[0] - drag.xy[0]
      oy = drag.oy + xy[1] - drag.xy[1]
      paint()
      return
    }
    if (mode === 'measure') return tape.move(snapped(e))
    if (drag?.w) {
      if (dist(drag.xy, xy) < 3) return
      let { w, h, p, end } = drag,
        ws = structuredClone(doc().walls),
        u = ws.find((v) => v.id === w.id)
      if (h) {
        let v = u.holes.find((x) => x.id === h.id)
        v.x = Math.round((nearest(u, model(xy)).t * length(u)) / 10) * 10
      } else if (end) {
        let q = snapped(e, w.id)
        shiftWall(w, end === 'a' ? q : w.a, end === 'b' ? q : w.b, ws)
      } else {
        let delta = sub(model(xy), p).map((n) =>
            snap ? Math.round(n / 100) * 100 : Math.round(n),
          ),
          add = (v) => v.map((x, i) => x + delta[i])
        shiftWall(w, add(w.a), add(w.b), ws)
      }
      drag.ws = ws
      let old = doc().walls
      doc().walls = ws
      paint()
      doc().walls = old
      return
    }
    if (['wall', 'box', 'door', 'window'].includes(mode)) {
      cursor = snapped(e)
      paint()
    }
  }
  function up(e) {
    if (drag) {
      if (drag.ws) change(drag.ws)
      drag = null
      redraw()
      return
    }
    if (mode === 'box' && start) {
      let q = snapped(e),
        [w, h] = sub(q, start)
      if (Math.abs(w) >= 300 && Math.abs(h) >= 300) {
        const ws = rectangle(...start, w, h).filter(
          (w) =>
            !doc().walls.some(
              (u) => nearest(u, w.a).d < 0.01 && nearest(u, w.b).d < 0.01,
            ),
        )
        if (addWalls(ws)) mode = 'select'
      } else toast('按住左键拖出房间，再松开')
      start = cursor = null
      redraw()
    }
  }
  function action(a) {
    const [k, i] = a.split(':')
    if (
      mode === 'measure' &&
      !['grid', 'dims', 'snap', 'fit', 'in', 'out'].includes(k)
    ) {
      tape.clear()
      if (k === 'measure') return action('back')
    }
    if (k === 'delete') return del()
    if (k === 'room') {
      sel = { room: +i }
      mode = 'select'
      start = null
    } else if (k === 'color')
      app.commit(() => {
        doc().rooms[sel.room].color = +i
        app.rs[sel.room].meta.color = +i
      })
    else if (k === 'flip' || k === 'reverse') {
      let h = doc()
        .walls.find((w) => w.id === sel.wall)
        .holes.find((h) => h.id === sel.hole)
      app.commit(() => (h[k] = !h[k]))
    } else if (k === 'grid') grid = !grid
    else if (k === 'dims') dims = !dims
    else if (k === 'snap') snap = !snap
    else if (k === 'fit') return fit()
    else if (['in', 'out'].includes(k))
      return zoom(k === 'in' ? 1.22 : 1 / 1.22)
    else {
      mode = k === 'back' ? 'select' : k
      sel = {}
      cursor = start = drag = null
    }
    redraw()
  }
  function input(k, v) {
    let d = doc(),
      ws = structuredClone(d.walls),
      w = d.walls.find((w) => w.id === sel.wall)
    if (k === 'name' && v)
      app.commit(() => {
        d.rooms[sel.room].name = v
        app.rs[sel.room].meta.name = v
      })
    if (k === 'thick' || k === 'height') app.commit(() => (d[k] = v), true)
    if (k === 'length') {
      shiftWall(w, w.a, mix(w.a, w.b, v / length(w)), ws)
      change(ws)
    }
    if (['pos', 'width'].includes(k)) {
      ws.find((u) => u.id === sel.wall).holes.find((h) => h.id === sel.hole)[
        k === 'pos' ? 'x' : 'w'
      ] = v
      change(ws)
    }
    paint()
    app.history()
    setTimeout(() => {
      if (
        document.body.classList.contains('plan') &&
        !$('aside').contains(document.activeElement)
      )
        side()
    }, 180)
  }
  let events = {
    pointerdown: down,
    pointermove: move,
    pointerup: up,
    pointercancel: () => action('back'),
    contextmenu: (e) => e.preventDefault(),
    dblclick: () => {
      if (mode === 'wall') action('back')
    },
    wheel: (e) => {
      e.preventDefault()
      zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12, local(e))
    },
  }
  for (let [k, v] of Object.entries(events))
    stage.addEventListener(k, v, { passive: false })
  let observer = new ResizeObserver(fit)
  observer.observe(stage)
  reset()
  return {
    reset,
    action,
    input,
    key(e) {
      if (e.key === 'Escape') action('back')
      if (['Delete', 'Backspace'].includes(e.key)) del()
    },
    dispose() {
      observer.disconnect()
      for (let [k, v] of Object.entries(events)) stage.removeEventListener(k, v)
      stage.className = ''
      stage.style.cssText = ''
    },
  }
}

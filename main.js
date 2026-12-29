import { validCurves } from './studio/curves.js'
import './style.css'
import {
  sample,
  base,
  roomsFor,
  rectangle,
  clamp,
  blank,
  fits,
  length,
} from './geometry'
import {
  $,
  B,
  icon,
  esc,
  modal,
  field,
  pair,
  nameField,
  toast,
  download,
} from './ui'
import { plan } from './plan'
import { space } from './space'
import { studio } from './studio'

const key = 'roomdraft.v1',
  undo = [],
  redo = []
let d,
  view,
  mode = 'plan',
  locked = false,
  saved = true
try {
  const raw = localStorage.getItem(key)
  d = raw !== null ? read(JSON.parse(raw)) : sample()
} catch {
  d = sample()
  locked = true
  saved = false
  try {
    const raw = localStorage.getItem(key)
    if (raw !== null) {
      localStorage.setItem(key + '.recovery.' + Date.now(), raw)
      locked = false
      toast('上次记录无法载入，已保留恢复副本')
    }
  } catch {
    saved = false
  }
  if (locked) toast('无法备份原记录，已暂停自动保存，请导出项目')
}
const app = {
  get d() {
    return d
  },
  get rs() {
    return rs
  },
  commit,
  save,
  go,
  history,
  head,
  confirm,
}
let rs = roomsFor(d)
function read(v) {
  const coords = (p, n) =>
    Array.isArray(p) &&
    p.length === n &&
    p.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e6)
  function ensure(test) {
    if (!test) throw Error('invalid')
  }
  ensure(
    v &&
      typeof v.name === 'string' &&
      v.walls.length <= 800 &&
      Number.isFinite(v.height) &&
      Number.isFinite(v.thick) &&
      v.height >= 2200 &&
      v.height <= 8000 &&
      v.thick >= 50 &&
      v.thick <= 600,
  )
  v.walls.forEach((w) => {
    ensure(
      coords(w.a, 2) &&
        coords(w.b, 2) &&
        length(w) > 0 &&
        /^[a-z0-9]+$/.test(w.id),
    )
    w.holes.forEach((h) =>
      ensure(
        ['window', 'door'].includes(h.type) &&
          Number.isFinite(h.x) &&
          Number.isFinite(h.w) &&
          fits(w, h) &&
          /^[a-z0-9]+$/.test(h.id),
      ),
    )
  })
  v.rooms.forEach((r) =>
    ensure(
      coords(r.p, 2) &&
        Number.isInteger(r.color) &&
        r.color >= 0 &&
        r.color < 8 &&
        typeof r.name === 'string',
    ),
  )
  for (let a of [...v.assets, v.draft]) {
    ensure(
      typeof a.name === 'string' &&
        a.points.length <= 20000 &&
        (!a.id || /^[a-z0-9]+$/.test(a.id)),
    )
    a.points.forEach((p) => ensure(coords(p, 3)))
    const valid = (k) => Number.isInteger(k) && a.points[k]
    a.edges.forEach((e) => ensure(e.length === 2 && e.every(valid)))
    ensure(validCurves(a))
    a.faces.forEach((f) =>
      ensure(
        f.ids.length >= (f.sides ? 1 : 3) &&
          f.ids.every(valid) &&
          (f.corners === undefined ||
            (Array.isArray(f.corners) &&
              f.corners.length >= 3 &&
              f.corners.every((k) => valid(k) && f.ids.includes(k)))) &&
          /^#[a-fA-F0-9]{6}$/.test(f.color),
      ),
    )
  }
  v.items.forEach((i) =>
    ensure(
      v.assets.some((a) => a.id === i.asset) &&
        coords(i.pos, 3) &&
        Number.isFinite(i.angle) &&
        /^[a-z0-9]+$/.test(i.id),
    ),
  )
  return v
}
function save() {
  if (locked) return head()
  try {
    localStorage.setItem(key, JSON.stringify(d))
    saved = true
  } catch {
    saved = false
    toast('浏览器存储空间不足，请导出项目备份')
  }
  head()
}
function commit(fn, struct = false) {
  let before = JSON.stringify(d)
  try {
    fn()
    if (!validCurves(d.draft)) {
      d = JSON.parse(before)
      toast('曲线参数无效，请调整坐标')
      return false
    }
    if (d.draft.points.length > 20000) {
      d = JSON.parse(before)
      toast('草稿最多支持 20000 个端点')
      return
    }
    if (struct) {
      rs = roomsFor(d)
      d.confirmed = false
    }
  } catch (e) {
    console.error(e)
    d = JSON.parse(before)
    rs = roomsFor(d)
    toast('请检查图形和尺寸')
    return
  }
  if (before !== JSON.stringify(d)) {
    undo.push({ before, mode })
    if (undo.length > 70) undo.shift()
    redo.length = 0
    save()
  }
  history()
  return true
}
function history() {
  for (let [k, s] of [
    ['undo', undo],
    ['redo', redo],
  ]) {
    let e = $(`[data-go="${k}"]`)
    if (e) e.disabled = !s.length
  }
}
function restore(from, to) {
  if (!from.length) return
  let prev = from.pop()
  to.push({ mode: prev.mode, before: JSON.stringify(d) })
  d = JSON.parse(prev.before)
  rs = roomsFor(d)
  save()
  if (prev.mode === mode && (mode === 'plan' || d.confirmed)) view.reset()
  else go(d.confirmed ? prev.mode : 'plan')
  history()
}
function head() {
  $('header').innerHTML =
    `<div class="identity"><div class="logo"><svg width="35" height="35" viewBox="0 0 36 36" fill="none"><rect width="36" height="36" rx="10" fill="#087968"/><path d="m7 12 11-6 11 6v12l-11 6L7 24zm0 0 11 6 11-6M18 18v12M12.5 9l11 6v6l-5.5 3" stroke="white" stroke-linejoin="round" stroke-width="2"/></svg>筑间</div><i></i><button data-go="file" class="filename"><span>${esc(d.name)}</span>${icon('ChevronDown', 15)}</button><small class="saved">${icon('CheckCheck', 15)}${saved ? '已保存' : '未保存'}</small></div><nav>${[
      ['plan', 'LayoutDashboard', '户型绘制'],
      ['space', 'Box', '三维空间'],
      ['studio', 'PencilRuler', '家具工坊'],
    ]
      .map(([k, i, l]) => B(k, i, l, mode === k ? 'active' : ''))
      .join(
        '',
      )}</nav><div class="right">${B('help', 'CircleHelp', '', '', '使用帮助')}${B('store', 'Warehouse', '仓库', '')}${B('export', 'Download', '导出', 'line', '导出项目')}${B('sidebar', 'PanelRight', '', 'mobile', '属性面板')}</div>`
}
function go(next, arg) {
  if (next !== 'plan' && (!d.confirmed || !rs.length)) {
    confirm(next, arg)
    return
  }
  view?.dispose?.()
  mode = next
  for (let k of ['stage', 'top', 'tools', 'foot', 'hint', 'details', 'action'])
    $('#' + k).replaceChildren()
  document.body.className = mode
  head()
  view = { plan, space, studio }[mode](app, arg)
  history()
}
function confirm(next = 'space', arg) {
  if (!rs.length) {
    toast('请先画出至少一个闭合房间')
    return
  }
  d.confirmed = true
  save()
  go(next, arg)
}
function newDialog() {
  modal(
    '新建户型',
    `<p>可以从空白画布起笔，也可以先输入第一间房的尺寸。当前设计会被替换，建议先导出备份。仓库与工坊草稿会保留。</p>${nameField('我的新家', 'newname', '项目名称')}${pair(field('width', '面宽', 6000, 800, 60000), field('depth', '进深', 4200, 800, 60000))}${pair(field('height', '层高', 2800, 2200, 8000), field('thick', '墙厚', 160, 50, 600))}<div class="actions">${B('empty', 'FilePlus2', '空白画布', 'line')}${B('rect', 'RectangleHorizontal', '创建矩形房间', 'primary')}</div>`,
  )
}
function replace(data) {
  commit(() => {
    d = data
    rs = roomsFor(d)
  })
  go('plan')
}
function file() {
  modal(
    '项目管理',
    `${nameField(d.name, 'title', '项目名称')}<div class="menu">${B('new', 'FilePlus2', '新建户型')}${B('load', 'FolderOpen', '导入项目文件')}${B('export', 'FileJson', '导出项目备份 (.zj)')}${B('demo', 'House', '打开示例户型')}<a href="./roomdraft-source.zip" download>${icon('FileCode2')}下载项目源码</a></div><p>自动保存只保留当前浏览器中的一份设计。换设备或新建项目前请导出备份。</p>`,
  )
}
function help() {
  modal(
    '筑间使用指南',
    `<h3>绘制户型</h3><p>「新建」可输入尺寸或清空画布。「房间」拖出矩形，「画墙」逐点连线，双击或 Esc 结束。按住 Shift 限定水平或竖直。选择墙体后拖动端点，在属性栏调整尺寸。门窗直接点在墙上。</p><h3>进入三维空间</h3><p>确认户型后，拖动环视，滚轮缩放。「漫游」中拖动看向不同方向，W A S D 行走。从仓库选择家具，移动鼠标预览，单击落位。选中后可旋转或设置离地高度。</p><h3>在三维空间画家具</h3><p>右键拖动旋转，左键单击定位空间锚点，端点工具可创建独立点或拆分线段，Tab 切换吸附候选，按住 Alt 暂停吸附，Enter 或双击确认落笔。W/S 前后、A/D 左右、空格/Shift+空格上下；1/2/3 切换移动精度，也可直接编辑坐标。锚点世界坐标不会随视角改变。吸附起点闭合后确认填面。直线按 X/Y/Z 锁定对应轴，再按解除。圆弧依次确认起点、经过点、终点，贝塞尔依次确认起点、控制点、终点。自由画笔先确认起点，再拖动或按键续画，松开暂停，U 沿未提交轨迹回撤，长按加速，松开停止。Enter 或双击完成。Esc 先取消虚线连接，再取消本次绘制。用选择工具单击参数曲线内部可调整参数。也能添加几何体或试用可编辑边桌。</p><p>Ctrl + Z 撤销，Ctrl + Y 重做，Esc 结束当前操作。尺寸按墙中心线计算，单位为毫米。</p>`,
  )
}
function action(a) {
  let dl = $('dialog')
  if (a === 'rect' || a === 'empty') {
    if (
      ![...dl.querySelectorAll('input')].every(
        (i) => i.reportValidity() && i.value.trim(),
      )
    )
      return toast('请填写有效尺寸')
    let q = (k) => dl.querySelector(`[data-key="${k}"]`).value,
      n = base()
    n.name = q('newname')
    n.height = +q('height')
    n.thick = +q('thick')
    if (a === 'rect') n.walls = rectangle(0, 0, +q('width'), +q('depth'))
    n.assets = d.assets
    n.draft = d.draft
    dl.close()
    replace(n)
    if (a === 'empty') view.action('box')
    return
  }
  if (dl.open) dl.close()
  if (['plan', 'space', 'studio'].includes(a)) {
    if (a === mode) return
    if (mode === 'plan' && !d.confirmed) {
      if (!rs.length) return toast('请先画出闭合户型')
      return modal(
        '确认当前户型',
        `<p>已识别 ${rs.length} 个空间。将按图纸尺寸生成三维空房，之后仍可返回修改。</p>${B('confirm:' + a, 'Check', '确认户型', 'primary wide')}`,
      )
    }
    go(a)
    return
  }
  if (a.startsWith('confirm:')) return confirm(a.split(':')[1])
  if (a === 'store') {
    if (mode === 'plan' && !d.confirmed)
      return toast('请先确认户型，再进入仓库')
    return go('space', 'store')
  }
  if (a === 'sidebar') {
    document.body.classList.toggle('open')
    return
  }
  switch (a) {
    case 'undo':
      return restore(undo, redo)
    case 'redo':
      return restore(redo, undo)
    case 'close':
      return
    case 'file':
      return file()
    case 'new':
      return newDialog()
    case 'help':
      return help()
    case 'demo':
      return modal(
        '打开示例户型',
        `<p>当前户型及摆放将被替换，保留仓库与草稿。可撤销恢复。</p>${B('useDemo', 'House', '打开向阳居', 'primary wide')}`,
      )
    case 'useDemo':
      return replace({ ...sample(), assets: d.assets, draft: d.draft })
    case 'load':
      return $('#import').click()
    case 'export':
      return download(d.name + '.zj', JSON.stringify(d), 'application/json')
    default:
      view.action(a)
  }
}
$('#import').onchange = async (e) => {
  const f = e.target.files[0]
  e.target.value = ''
  if (!f) return
  try {
    if (f.size > 12000000) throw Error()
    const n = read(JSON.parse(await f.text()))
    roomsFor(n)
    replace(n)
    toast('已载入项目')
  } catch {
    toast('文件格式不正确或超过 12 MB')
  }
}
document.addEventListener('click', (e) => {
  let target = e.target.closest('[data-go]')
  if (target) action(target.dataset.go)
  else if (e.target === $('dialog')) {
    let r = e.target.getBoundingClientRect()
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      e.target.close()
  }
})
document.addEventListener('change', (e) => {
  const k = e.target.dataset.key
  if (!k) return
  if (/^control[012]$/.test(k) && !$('dialog').open) {
    view.input(k, e.target.checkValidity() ? e.target.valueAsNumber : NaN)
    return
  }
  const v =
    e.target.type === 'number'
      ? clamp(Math.round(+e.target.value), +e.target.min, +e.target.max)
      : e.target.value.trim()
  if (e.target.type === 'number' && !$('dialog').open) e.target.value = v
  if (k === 'title' && v) commit(() => (d.name = v))
  else if (!$('dialog').open) view.input(k, v)
})
document.addEventListener('keydown', (e) => {
  if ($('dialog').open) return
  if (e.target.matches('input,textarea,select')) {
    if (e.key === 'Enter') e.target.blur()
    return
  }
  if (
    (e.ctrlKey || e.metaKey) &&
    ['z', 'y', 's'].includes(e.key.toLowerCase())
  ) {
    e.preventDefault()
    action(
      e.key === 's' ? 'export' : e.key === 'z' && !e.shiftKey ? 'undo' : 'redo',
    )
    return
  }
  view.key?.(e)
})
save()
go('plan')

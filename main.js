import {bindings} from './studio/bindings.js'
import { validCurves } from './studio/curves.js'
import {
  loadProject,
  key,
  read,
  projectLimit,
  wallLimit,
  fitsBackup,
} from './project.js'
import './style.css'
import { sample, base, roomsFor, rectangle } from './geometry'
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

const undo = [],
  redo = []
let d,
  rs,
  view,
  mode = 'plan',
  locked = false,
  saved = true
let baseline = null,
  conflict = false
function suspend() {
  if (locked || conflict) return
  conflict = true
  saved = false
  head()
  toast('其他页面正在编辑或已更改项目。本页不会覆盖它，请导出副本后再刷新。')
}
function initialize() {
  const state = loadProject({
    getItem: (k) =>
      k === key
        ? (baseline = localStorage.getItem(k))
        : localStorage.getItem(k),
    setItem: (k, v) => localStorage.setItem(k, v),
  })
  d = state.data
  rs = state.rooms
  locked = !!state.locked
  saved = !locked
  if (locked)
    toast(
      state.backedUp
        ? '已保留原记录和恢复副本，自动保存暂停'
        : '无法读取或备份原记录，自动保存暂停',
    )
  if (d.walls.length > wallLimit) {
    saved = false
    toast('已恢复超限户型。请先导出备份，再删减至 800 面墙以内以恢复自动保存。')
  }
  if (state.fresh) save()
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
function save() {
  if (locked || conflict) return head()
  if (d.walls.length > wallLimit) {
    saved = false
    return head()
  }
  try {
    if (localStorage.getItem(key) !== baseline) return suspend()
    const raw = JSON.stringify(d)
    localStorage.setItem(key, raw)
    baseline = raw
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
  const after = JSON.stringify(d)
  if (!fitsBackup(after)) {
    d = JSON.parse(before)
    rs = roomsFor(d)
    toast('此次操作将超过 64 MB 备份上限，已取消。请先导出并精简项目。')
    return false
  }
  if (before !== after) {
    undo.push({ before, mode })
    // Limit retained snapshots for large sweep projects.
    let size = 0
    for (let i = undo.length - 1; i >= 0; i--) {
      size += undo[i].before.length
      if (undo.length - i > 70 || size > 128_000_000) {
        undo.splice(0, i + 1)
        break
      }
    }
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
    `<div class="identity"><div class="logo"><svg width="35" height="35" viewBox="0 0 36 36" fill="none"><rect width="36" height="36" rx="10" fill="#087968"/><path d="m7 12 11-6 11 6v12l-11 6L7 24zm0 0 11 6 11-6M18 18v12M12.5 9l11 6v6l-5.5 3" stroke="white" stroke-linejoin="round" stroke-width="2"/></svg>筑间</div><i></i><button data-go="file" class="filename"><span>${esc(d.name)}</span>${icon('ChevronDown', 15)}</button><small role="status" class="saved ${saved ? '' : 'warning'}">${saved ? icon('CheckCheck', 15) + '已保存' : locked ? '自动保存暂停' : conflict ? '多页编辑 · 请另存' : d.walls.length > wallLimit ? '超出 800 面墙 · 暂停保存' : '未保存 · 请导出'}</small></div><nav>${[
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
  if (
    !commit(() => {
      d = data
      rs = roomsFor(d)
    })
  )
    return false
  go('plan')
  return true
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
    `<div class="guide">
    <h3>01　户型与空间</h3><p>「新建」可输入矩形尺寸或清空画布。「房间」拖出矩形，「画墙」逐点连线，双击或 Esc 结束。Shift 限制水平或竖直。拖动墙端点修改轮廓，门窗直接点在墙上。确认闭合户型后进入空房，漫游时拖动环视，WASD 行走，Esc 退出。</p>
    <h3>02　锚点与吸附</h3><p>户型图和工坊中点击「量距」，点两处固定距离，点击结果展开轴差，Esc 退出。开启「悬浮坐标」可查看点线坐标、直距及各轴差值（悬停点减锚点）。按住 Shift 拖动左键旋转视角，也可右键拖动。中键平移，滚轮缩放。单击定位，Enter 或双击确认。普通画笔用 W/S 控制深度，A/D 左右，空格上移，Shift+空格下移。1/2/3 切换精度。坐标框内 Enter 只确认数值。Tab 切换吸附候选，Alt 暂停吸附。端点工具可独立落点或拆分经过它的线。</p>
    <h3>03　画笔与填面</h3><p>直线连续落笔，X/Y/Z 锁轴，再按解除，Esc 收笔。圆弧确认起点、经过点、终点，贝塞尔确认起点、控制点、终点。选择曲线内部可编辑参数。闭合后检查预览，切换候选或四边形面片再确认填面。上色也需 Enter 或双击确认。</p>
    <h3>04　自由绘制</h3><p>点击工坊顶部键盘图标设置快捷键。先确认起点，再拖动或按键续画。松开暂停，可旋转视角。单击预览虚线，Esc 先取消定位，再取消整条。${bindings.free.u} 沿原轨迹回撤，长按加速。Enter 或双击完成。Ctrl+Z 撤销已提交操作，Ctrl+Y 重做。</p>
    <h3>05　锚点驾驶</h3><p>自由画笔确认起点后默认进入第一人称。轻按 Ctrl 解锁，左下角切换第三人称，滚轮调节跟随距离，右下角切回。橙色球表示锚点，虚线轮廓表示被遮挡。鼠标环顾不改变绘制方向，橙色标记指向真实前方。Space 回正，轻按 Ctrl 锁定或解锁鼠标。解锁后单击选点，Tab 切换候选，双击瞄准，F 锁定，单击空白取消选择。${bindings.flight.w}/${bindings.flight.s} 抬头低头，${bindings.flight.a}/${bindings.flight.d} 转向，${bindings.flight.q}/${bindings.flight.e} 逆时针和顺时针滚转，${bindings.flight.level} 滚转归零，${bindings.flight.enter} 前进，${bindings.flight.u} 按当前步长或速度沿原轨迹回撤，转向不受影响。1/2/3 切换精度，灵敏度可调。X/Y/Z 切换小地图，点击后滚轮缩放，双击比例尺复位。右上角显示最近点坐标和相对锚点的差值，默认仅测已提交的点线。红圈代表最近点，绿点提示相交，紫色菱形代表选中。前进穿过点线或本笔历史轨迹时提示约一秒。可在「辅助」开启「相交时自动暂停」，再次前进可继续。Esc 先解除鼠标锁定，再按退出并保留轨迹，Ctrl+Enter 完成。</p><p>按住 R 暂停并回头，B 标记不受平滑影响的关键点。在「辅助」中调节视场角、起点参考网格和渐变。方向可锁轴或限制在平面内。输入半径后按 ${bindings.flight.enter} 前进，正值左弯、负值右弯，0 关闭。方向约束、恒定曲率和目标锁定互相替换。在「螺旋」中指定轴向、半径、螺距和圈数，追加后可回撤。「扫掠」按当前整笔生成独立网格并一并提交，也可在选择工具下选中已有曲线后扫掠。闭合路径自动接缝，开放路径默认封口。镜像按世界坐标面复制整笔，退出视角后仍有效，完成后可一次撤销。</p>
    <h3>06　精确导航与轨迹</h3><p>小地图橙色虚线预测前进方向，准星旁显示命中距离。F 锁定或解除目标，可选择准星附近的端点、中点、真实交点、空间最近点、本笔起点或指定坐标。锁定后长按 ${bindings.flight.enter} 默认减速停靠，转向或回撤解除锁定。H 恢复水平，Shift+H 恢复初始方向，M 切换显示。L 输入毫米距离或四则算式，也能指定偏航和俯仰。偏航 0° 指向 −Z，90° 指向 +X。</p><p>K 添加检查点，Shift+K 移除，Shift+U 回到上一检查点，${bindings.flight.i} 沿灰色轨迹恢复。续画会舍弃剩余恢复路径。统计按原始轨迹计算，本段从最近检查点开始。检查点和恢复记录只在当前笔内使用，不写入项目。</p>
    <h3>07　保存与交付</h3><p>切换画笔会保留当前未完成的自由曲线，切回自由画笔即可继续。刷新前请完成该笔。点线草稿随项目保存。有效填面可入库并摆放，可按百分比等比例缩放当前副本，R 旋转，单击室内地面落位。橙色提示代表可能碰墙或超高，仍可摆放。选中后点「再放一个」沿用角度、比例和离地高度，Esc 取消。编辑仓库副本不会改变原摆放。GLB 仅含表面，单位为米。导出 .zj 保留完整项目，导入会替换当前设计。同一浏览器请只在一个标签页编辑。提示多页编辑时先导出副本，关闭其他页面后刷新。项目文件上限 64 MB，户型上限 800 面墙，旧项目最多可恢复 1000 面墙。超限时请先导出，再删减到 800 面以内。</p></div>`,
  )
}
let pendingAction
function guardStroke(a) {
  if (!view?.unfinished) return false
  pendingAction = a
  modal(
    '当前自由曲线尚未完成',
    `<p>这笔轨迹还没有写入项目。可以返回继续绘制，或明确放弃本笔后继续。</p><div class="actions">${B('close', null, '返回', 'line')}${B('discardStroke', null, '放弃本笔并继续', 'line danger')}${['plan', 'space', 'store', 'saveModel', 'export', 'glb'].includes(a) ? B('finishStroke', null, '完成并继续', 'primary') : ''}</div>`,
  )
  return true
}
function action(a) {
  if (a === 'discardStroke' || a === 'finishStroke') {
    $('dialog').close()
    if (!view.resolveStroke(a === 'finishStroke')) return
    return action(pendingAction)
  }
  if (
    [
      'undo',
      'redo',
      'plan',
      'space',
      'store',
      'new',
      'useDemo',
      'load',
      'newDraft',
      'table',
      'saveModel',
      'export',
      'glb',
      'cube',
      'cyl',
      'sphere',
      'triangle',
      'quad',
      'circle',
    ].includes(a) &&
    guardStroke(a)
  )
    return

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
    if (!replace(n)) return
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
    if (f.size > projectLimit) return toast('文件超过 64 MB，请使用较小的备份')
    const current = view,
      snapshot = JSON.stringify(d)
    const n = read(JSON.parse(await f.text()))
    roomsFor(n)
    if (current !== view || view?.unfinished || snapshot !== JSON.stringify(d))
      return toast('编辑内容已变化，请重新选择文件')
    if (!replace(n)) return
    if (n.walls.length > wallLimit)
      return toast('已打开超限项目，请删减至 800 面墙以内再保存')
    toast(
      locked
        ? '已载入，自动保存仍暂停，请导出 .zj'
        : saved
          ? '已载入项目'
          : '已载入但未保存，请导出 .zj',
    )
  } catch {
    toast('项目格式或数据无效，请检查文件和墙体数量（恢复上限 1000 面）')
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
  const input = e.target
  const numeric = input.type === 'number'
  if (numeric) {
    if ($('dialog').open) return
    if (
      !Number.isFinite(input.valueAsNumber) ||
      input.validity.rangeOverflow ||
      input.validity.rangeUnderflow
    ) {
      input.value = input.defaultValue
      toast('请输入范围内的数值，已保留原值')
      return
    }
  }
  const v = numeric
    ? input.step === 'any'
      ? input.valueAsNumber
      : Math.round(input.valueAsNumber)
    : input.value.trim()
  if (numeric) {
    input.value = v
    input.defaultValue = input.value
  }
  if (k === 'title' && v) commit(() => (d.name = v))
  else if (!$('dialog').open) view.input(k, v)
})
document.addEventListener('keydown', (e) => {
  if ($('dialog').open) return
  if (view?.inFlight) return view.key(e)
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
initialize()
go('plan')

// A single writer owns this origin's project. Also compare the exact previous
// bytes on each write, including browsers without Web Locks.
window.addEventListener('storage', (e) => {
  if (e.key === key || e.key === null) {
    try {
      if (localStorage.getItem(key) !== baseline) suspend()
    } catch {
      suspend()
    }
  }
})
window.addEventListener('beforeunload', (e) => {
  if (view?.unfinished || (!saved && undo.length)) {
    e.preventDefault()
    e.returnValue = true
  }
})
if (navigator.locks) {
  let release
  const acquire = () =>
    navigator.locks
      .request(key, { ifAvailable: true }, (lock) => {
        if (!lock) return suspend()
        return new Promise((resolve) => {
          release = resolve
        })
      })
      .catch(() => suspend())
  acquire()
  window.addEventListener('pagehide', () => release?.())
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) acquire()
  })
}

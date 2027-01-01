import { library, archive } from './library.js'
import { showHelp } from './help.js'
import { validParts } from './studio/parts.js'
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
let priorFormat = 0,
  lastBackup
const partFormat = (project) =>
  (project.draft.version === 3 ? 1 : 0) |
  (project.assets.some((a) => a.version === 3) ? 2 : 0)
let baseline = null,
  conflict = false,
  revision = 0,
  waiting = false,
  saveError = ''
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
  priorFormat = partFormat(d)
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
  openLibrary,
  manage,
  refreshStore() {
    if (mode === 'space') view.reset()
  },
}
function save(rollbackOnFailure = false) {
  if (!rollbackOnFailure) revision++
  if (locked || conflict || waiting) {
    saveError = locked
      ? '原记录读取异常，请导出副本，勿覆盖原记录'
      : conflict
        ? '存储已变更或不可访问，请导出副本后再刷新'
        : '另一个页面占用保存权限，请关闭其他筑间页面后重试'
    head()
    return false
  }
  if (d.walls.length > wallLimit) {
    saved = false
    saveError = '超过 800 面墙，已暂停保存'
    head()
    return false
  }
  try {
    if (localStorage.getItem(key) !== baseline) return suspend()
    const raw = JSON.stringify(d)
    const format = partFormat(d)
    if (baseline && format & ~priorFormat && !(priorFormat & 1)) {
      // Reuse the exact backup on undo/redo or after a failed primary write.
      if (!lastBackup || localStorage.getItem(lastBackup) !== baseline) {
        const backup = key + '.beforeParts.' + Date.now()
        if (localStorage.getItem(backup) !== null)
          throw Error('backup conflict')
        localStorage.setItem(backup, baseline)
        if (localStorage.getItem(backup) !== baseline)
          throw Error('backup failed')
        lastBackup = backup
      }
      if (localStorage.getItem(key) !== baseline) return suspend()
    }
    localStorage.setItem(key, raw)
    priorFormat = format
    baseline = raw
    saved = true
  } catch (error) {
    saved = false
    saveError =
      error.name === 'QuotaExceededError'
        ? '浏览器存储空间不足，请导出项目备份'
        : '无法读写浏览器存储或创建备份，请导出项目备份'
    toast(saveError)
  }
  head()
  return saved
}
function commit(fn, struct = false, requireSave = false) {
  let before = JSON.stringify(d)
  try {
    fn()
    if (!validCurves(d.draft) || !validParts(d.draft)) {
      d = JSON.parse(before)
      toast('曲线或物体引用无效，已取消修改')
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
    // Destructive batch edits must persist before consuming either history stack.
    if (requireSave && !save(true)) {
      d = JSON.parse(before)
      toast(
        '已取消操作。' +
          (conflict ? '存储已变更或不可访问，请导出副本后再刷新' : saveError),
      )
      return false
    }
    undo.push({ before, mode, free: mode === 'space' && view?.free })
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
    if (!requireSave) save()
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
  to.push({
    mode,
    free: mode === 'space' && view?.free,
    before: JSON.stringify(d),
  })
  d = JSON.parse(prev.before)
  rs = roomsFor(d)
  save()
  const next =
    prev.mode === 'space' && !prev.free && (!d.confirmed || !rs.length)
      ? 'plan'
      : prev.mode
  if (next === mode && !!prev.free === !!view?.free) view.reset()
  else go(next, prev.free ? 'free' : undefined)
  history()
}
function head() {
  $('header').innerHTML =
    `<div class="identity"><div class="logo"><svg width="35" height="35" viewBox="0 0 36 36" fill="none"><rect width="36" height="36" rx="10" fill="#087968"/><path d="m7 12 11-6 11 6v12l-11 6L7 24zm0 0 11 6 11-6M18 18v12M12.5 9l11 6v6l-5.5 3" stroke="white" stroke-linejoin="round" stroke-width="2"/></svg>筑间</div><i></i><button data-go="file" class="filename"><span>${esc(d.name)}</span>${icon('ChevronDown', 15)}</button><small role="status" class="saved ${saved ? '' : 'warning'}">${saved ? icon('CheckCheck', 15) + '已保存' : locked ? '自动保存暂停' : conflict ? '多页编辑 · 请另存' : waiting ? '等待其他页面释放保存权限' : d.walls.length > wallLimit ? '超出 800 面墙 · 暂停保存' : '未保存 · 请导出'}</small></div><nav>${[
      ['plan', 'LayoutDashboard', '户型绘制'],
      ['space', 'Box', '三维空间'],
      ['studio', 'PencilRuler', '三维工坊'],
    ]
      .map(([k, i, l]) => B(k, i, l, mode === k ? 'active' : ''))
      .join(
        '',
      )}</nav><div class="right">${B('help', 'CircleHelp', '', '', '使用帮助')}${B('store', 'Warehouse', '作品库', '')}${B('export', 'Download', '导出', 'line', '导出项目')}${B('sidebar', 'PanelRight', '', 'mobile', '属性面板')}</div>`
}
function go(next, arg) {
  if (next === 'space' && arg !== 'free' && (!d.confirmed || !rs.length)) {
    confirm(next, arg)
    return
  }
  view?.dispose?.()
  mode = next
  // Keep navigation per tab, outside the project and its undo stack.
  if (
    window.history.state?.workshopView !== mode ||
    !!window.history.state?.freeScene !== (arg === 'free')
  )
    window.history.replaceState(
      {
        ...window.history.state,
        workshopView: mode,
        freeScene: arg === 'free',
      },
      '',
    )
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
    `<p>可以从空白画布起笔，也可以先输入第一间房的尺寸。当前户型与摆放会被替换，建议先导出备份。作品库与工坊草稿会保留。</p>${nameField(d.name, 'newname', '项目名称')}${pair(field('width', '面宽', 6000, 800, 60000), field('depth', '进深', 4200, 800, 60000))}${pair(field('height', '层高', 2800, 2200, 8000), field('thick', '墙厚', 160, 50, 600))}<div class="actions">${B('empty', 'FilePlus2', '空白画布', 'line')}${B('rect', 'RectangleHorizontal', '创建矩形房间', 'primary')}</div>`,
  )
}
function replace(data, next = 'plan', requireSave = false) {
  if (
    !commit(
      () => {
        d = data
        rs = roomsFor(d)
      },
      false,
      requireSave,
    )
  ) {
    rs = roomsFor(d)
    return false
  }
  go(next)
  return true
}
function startDraft(action) {
  if (action.startsWith('edit:')) return go('studio', action.slice(5))
  if (mode !== 'studio') go('studio')
  view.action(action)
}
function openLibrary() {
  if (mode === 'space' && view.free) return view.action('library')
  if (d.confirmed && rs.length) return go('space', 'store')
  manage()
}
function manage() {
  library(
    app,
    `<div class="actions">${B('freeScene', null, '自由场景', 'line')}${B('versions', null, '项目版本', 'line')}${B('takeAsset', null, '从 .zj 复制', 'line')}${B('examples', 'Armchair', '示例')}${rs.length ? B('houseStore', 'Box', '确认户型并摆放', 'primary') : B('plan', 'LayoutDashboard', '户型绘制', 'line')}</div>`,
  )
}
function takeAsset() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.zj'
  const current = d
  input.onchange = async () => {
    try {
      const f = input.files[0]
      if (!f) return
      if (f.size > projectLimit) throw Error()
      const source = read(JSON.parse(await f.text()))
      if (current === d) library(app, '', source.assets)
    } catch {
      toast('文件无效，当前项目未改变')
    }
  }
  input.click()
}
function file() {
  modal(
    '项目管理',
    `${nameField(d.name, 'title', '项目名称')}<div class="menu">${B('new', 'FilePlus2', '新建户型')}${B('load', 'FolderOpen', '导入项目文件')}${B('export', 'FileJson', '导出项目备份 (.zj)')}${B('examples', 'House', '示例')}${B('versions', 'FolderOpen', '项目与版本')}${B('projectNew', 'FilePlus2', '新建项目')}<a href="./roomdraft-source.zip" download>${icon('FileCode2')}下载项目源码</a></div><p>自动保存仅限当前项目。切换前请保存版本，换设备请导出 .zj。</p>`,
  )
}
function help() {
  view.pauseForHelp?.()
  if (document.pointerLockElement) document.exitPointerLock()
  showHelp(view.inFlight ? 'flight' : view.helpContext || mode)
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
      'freeScene',
      'store',
      'new',
      'useDemo',
      'versions',
      'manage',
      'takeAsset',
      'projectEmpty',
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
    if (d.freeScene) n.freeScene = d.freeScene
    n.assets = d.assets
    n.draft = d.draft
    dl.close()
    if (!replace(n)) return
    if (a === 'empty') view.action('box')
    return
  }
  // The view picker becomes the return control without closing the dialog.
  if (dl.open && a !== 'solo') dl.close()
  if (a === 'freeScene') return go('space', 'free')
  if (a === 'homeScene') return d.confirmed ? go('space') : confirm('space')
  if (['plan', 'space', 'studio'].includes(a)) {
    if (a === mode) return
    if (a === 'space' && (!d.confirmed || !rs.length)) {
      if (!rs.length) return go('space', 'free')
      return modal(
        '确认当前户型',
        `<p>已识别 ${rs.length} 个空间。将按图纸尺寸生成三维空房，之后仍可返回修改。</p>${B('freeScene', null, '进入自由场景', 'line wide')}${B('confirm:' + a, 'Check', '确认户型', 'primary wide')}`,
      )
    }
    go(a)
    return
  }
  if (a.startsWith('confirm:')) return confirm(a.split(':')[1])
  if (a === 'manage') return manage()
  if (a === 'takeAsset') return takeAsset()
  if (a === 'versions')
    return archive(app, (data) =>
      replace(data, data.walls.length ? 'plan' : 'studio', true),
    )
  if (a === 'store') return openLibrary()
  if (a === 'houseStore')
    return d.confirmed ? go('space', 'store') : confirm('space', 'store')
  if (a === 'examples')
    return modal(
      '示例',
      `<div class="menu">${B('table', 'Armchair', '白蜡木边桌 · 三维作品')}${B('demo', 'House', '向阳居 · 住宅户型')}</div>`,
    )
  if (a === 'projectNew')
    return modal(
      '新建项目',
      `<p>将替换当前户型、摆放、作品库和草稿。请先保存版本或导出备份。</p><div class="actions">${B('versions', null, '保存版本', 'line')}${B('close', null, '取消')}${B('projectEmpty', 'FilePlus2', '新建空白项目', 'primary')}</div>`,
    )
  if (a === 'projectEmpty') return replace(base(), 'studio')
  if (a.startsWith('replaceDraft:')) return startDraft(a.slice(13))
  if (a === 'table' || a === 'newDraft' || a.startsWith('edit:')) {
    const m = d.draft
    if (
      m.points.length ||
      m.faces.length ||
      m.edges.length ||
      m.curves?.length ||
      m.name !== base().draft.name
    )
      return modal(
        '替换当前草稿',
        `<p>将替换「${esc(m.name)}」。保留户型、摆放和作品库。可撤销恢复。</p><div class="actions">${B('close', null, '取消')}${B('replaceDraft:' + a, 'Check', '确认替换', 'primary')}</div>`,
      )
    return startDraft(a)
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
        `<p>当前户型及摆放将被替换，保留作品库与草稿。可撤销恢复。</p>${B('useDemo', 'House', '打开向阳居', 'primary wide')}`,
      )
    case 'useDemo':
      return replace({
        ...sample(),
        ...(d.freeScene ? { freeScene: d.freeScene } : {}),
        name: d.name === base().name ? '向阳居' : d.name,
        assets: d.assets,
        draft: d.draft,
      })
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
    if (!replace(n, n.walls.length ? 'plan' : 'studio')) return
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
  if (e.key === 'F1') {
    e.preventDefault()
    if (!e.repeat) help()
    return
  }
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
const previous = window.history.state?.workshopView
go(
  previous === 'space' &&
    (window.history.state?.freeScene || (d.confirmed && rs.length))
    ? 'space'
    : previous === 'studio' || (previous !== 'plan' && !d.walls.length)
      ? 'studio'
      : 'plan',
  previous === 'space' && window.history.state?.freeScene ? 'free' : undefined,
)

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
  let release, controller
  // Queue behind another tab. Grant access only if the original bytes still
  // match. Never replay a cancelled edit or write simply because a tab closed.
  function acquire() {
    if (locked || conflict) return
    controller = new AbortController()
    const { signal } = controller
    const previousSaved = saved,
      previousRevision = revision
    waiting = true
    saved = false
    head()
    navigator.locks
      .request(key, { signal }, (lock) => {
        if (signal.aborted || !lock) return
        waiting = false
        if (conflict || localStorage.getItem(key) !== baseline) return suspend()
        saved = previousSaved && revision === previousRevision
        head()
        return new Promise((resolve) => {
          release = resolve
        })
      })
      .catch(() => {
        if (!signal.aborted) suspend()
      })
  }
  acquire()
  window.addEventListener('pagehide', () => {
    controller?.abort()
    release?.()
  })
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) acquire()
  })
}

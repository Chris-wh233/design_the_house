const storageKey = 'roomdraft.shortcuts.v1'
const directions = { w: '向前', s: '向后', a: '向左', d: '向右' }
export const labels = {
  free: { ...directions, space: '上移', down: '下移', u: '回撤' },
  flight: {
    w: '抬头',
    s: '低头',
    a: '左转',
    d: '右转',
    q: '逆时针滚转',
    e: '顺时针滚转',
    level: '滚转归零',
    enter: '前进',
    u: '回撤',
    i: '恢复',
  },
}
const special = {
  space: 'Space',
  down: 'Shift+Space',
  level: 'Shift+Q',
  enter: 'Enter',
}
export function defaults() {
  return Object.fromEntries(
    Object.entries(labels).map(([mode, rows]) => [
      mode,
      Object.fromEntries(
        Object.keys(rows).map((k) => [k, special[k] || k.toUpperCase()]),
      ),
    ]),
  )
}
export function conflict(mode, map) {
  const used = new Map()
  for (const [id, label] of Object.entries(labels[mode])) {
    const chord = map?.[id]
    if (typeof chord !== 'string') return '按键缺失'
    const keys = chord.split('+')
    if (
      keys.length > 2 ||
      new Set(keys).size !== keys.length ||
      keys.some(
        (k, i) =>
          !(i === 0 && keys.length === 2 && k === 'Shift') &&
          !/^(?:[A-Z]|Space|Enter|Arrow(?:Up|Down|Left|Right)|[04-9])$/.test(k),
      )
    )
      return '该键位已保留或不支持'
    if (
      (mode === 'free' && keys.includes('Enter')) ||
      (mode === 'flight' &&
        (keys.some((k) =>
          [
            'R',
            'B',
            'F',
            'M',
            'K',
            'L',
            'H',
            'X',
            'Y',
            'Z',
            'V',
            'Space',
          ].includes(k),
        ) ||
          chord === 'Shift+U'))
    )
      return chord + ' 已由其他操作保留'
    const pair = keys.length === 2 && keys[0] !== 'Shift'
    for (const k of keys) {
      if (k === 'Shift') continue
      const previous = used.get(k) ?? []
      const other = previous.find(
        (entry) => entry.pair || pair || entry.chord === chord,
      )
      if (other) return '「' + label + '」与「' + other.label + '」冲突'
      previous.push({ label, pair, chord })
      used.set(k, previous)
    }
  }
  return ''
}
export const bindings = defaults()
try {
  const saved = JSON.parse(localStorage.getItem(storageKey))
  for (const mode in bindings)
    if (!conflict(mode, saved?.[mode]))
      for (const k in bindings[mode]) bindings[mode][k] = saved[mode][k]
} catch {}
export function token(e) {
  if (e.code?.startsWith('Key')) return e.code.slice(3)
  if (e.code?.startsWith('Digit')) return e.code.slice(5)
  return e.key === ' '
    ? 'Space'
    : e.key.length === 1
      ? e.key.toUpperCase()
      : e.key
}
// Track physical keys separately so releasing either half always stops a chord.
export class Controls {
  constructor(mode) {
    this.mode = mode
    this.clear()
  }
  clear() {
    this.pressed = new Set()
    this.active = new Map()
  }
  down(e) {
    const k = token(e)
    if (e.repeat || this.pressed.has(k)) return null
    this.pressed.add(k)
    const rows = Object.entries(bindings[this.mode])
    const match =
      rows.find(([, v]) => e.shiftKey && v === 'Shift+' + k) ||
      rows.find(
        ([, v]) =>
          v.split('+').includes(k) &&
          v.split('+').every((key) => key !== 'Shift' && this.pressed.has(key)),
      )
    if (!match) return null
    this.active.set(match[0], match[1].split('+'))
    return match[0]
  }
  up(e) {
    const k = token(e)
    this.pressed.delete(k)
    const stopped = []
    for (const [id, keys] of this.active)
      if (keys.includes(k)) {
        this.active.delete(id)
        stopped.push(id)
      }
    return stopped
  }
}

export function configure(mode, done) {
  const draft = structuredClone(bindings),
    dialog = document.querySelector('dialog')
  let recording,
    keys = []
  dialog.innerHTML =
    '<div class="mhead"><h2>快捷键设置</h2><button data-cancel aria-label="关闭">×</button></div><div class="pair"><button data-mode="free">普通自由绘制</button><button data-mode="flight">锚点驾驶</button></div><p>点击键位，再按单键、Shift 组合或两个字母键。Esc 取消录入。Ctrl、Alt、系统键及已有功能键保留。</p><div class="bind-list"></div><p role="status"></p><div class="actions"><button data-reset>全部恢复默认</button><button data-cancel>取消</button><button class="primary" data-save>保存</button></div>'
  const list = dialog.querySelector('.bind-list'),
    status = dialog.querySelector('[role=status]')
  function draw(message = '') {
    recording = null
    keys = []
    for (const b of dialog.querySelectorAll('[data-mode]'))
      b.classList.toggle('on', mode === b.dataset.mode)
    list.innerHTML = Object.entries(labels[mode])
      .map(
        ([k, label]) =>
          '<div><span>' +
          label +
          '</span><button class="line" data-bind="' +
          k +
          '">' +
          draft[mode][k] +
          '</button><button data-default="' +
          k +
          '">默认</button></div>',
      )
      .join('')
    status.textContent = message
  }
  function capture(e) {
    if (!recording) return
    e.preventDefault()
    if (e.repeat) return
    if (e.key === 'Escape') return draw()
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing)
      return draw('系统或输入法快捷键不可用')
    if (e.key === 'Shift') return
    keys.push(token(e))
    if (e.shiftKey) keys.unshift('Shift')
    if (keys.length > 2) return draw('最多两个按键')
    recording.textContent = keys.join('+')
  }
  function finish(e) {
    if (!recording || !keys.length) return
    e.preventDefault()
    const id = recording.dataset.bind
    const next = { ...draft[mode], [id]: keys.join('+') }
    const issue = conflict(mode, next)
    if (!issue) draft[mode] = next
    draw(issue)
  }
  function click(e) {
    const b = e.target.closest('button')
    if (!b) return
    const d = b.dataset
    if (d.bind) {
      draw()
      recording = list.querySelector('[data-bind=' + d.bind + ']')
      recording.textContent = '请按键…'
      recording.focus()
      return
    }
    if (d.mode) {
      mode = d.mode
      draw()
    }
    if (d.default) {
      const next = { ...draft[mode], [d.default]: defaults()[mode][d.default] }
      const issue = conflict(mode, next)
      if (!issue) draft[mode] = next
      draw(issue)
    }
    if ('reset' in d) {
      Object.assign(draft, defaults())
      draw('两组已恢复默认，保存后生效')
    }
    if ('cancel' in d) dialog.close()
    if ('save' in d) {
      if (recording) return draw('请完成录入后再保存')
      try {
        localStorage.setItem(storageKey, JSON.stringify(draft))
      } catch {
        status.textContent = '浏览器无法保存，原配置已保留'
        return
      }
      Object.assign(bindings, draft)
      dialog.close()
    }
  }
  function cancel() {
    if (recording) draw()
  }
  draw()
  dialog.addEventListener('click', click)
  dialog.addEventListener('keydown', capture)
  dialog.addEventListener('keyup', finish)
  window.addEventListener('blur', cancel)
  dialog.addEventListener(
    'close',
    () => {
      dialog.removeEventListener('click', click)
      dialog.removeEventListener('keydown', capture)
      dialog.removeEventListener('keyup', finish)
      window.removeEventListener('blur', cancel)
      done()
    },
    { once: true },
  )
  dialog.showModal()
}

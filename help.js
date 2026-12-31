import { topics } from './topics.js'
import { esc, icon } from './ui.js'

export function showHelp(context) {
  const dialog = document.querySelector('dialog')
  const trigger = document.querySelector(
    context === 'flight' ? '.fp [data-go=help]' : 'header [data-go=help]',
  )
  const groups = topics(context)
  let selected = null
  dialog.classList.add('manual')
  dialog.setAttribute('aria-label', '操作帮助')
  trigger.setAttribute('aria-expanded', 'true')
  dialog.innerHTML = `<section class="manual-menu"><div>${icon('Search', 17)}<input type="search" autofocus aria-label="搜索操作" placeholder="搜索操作、工具或快捷键"></div><div class="manual-list"></div></section><article hidden></article>`
  const menu = dialog.querySelector('section'),
    input = menu.querySelector('input'),
    list = menu.lastElementChild,
    detail = dialog.querySelector('article')
  const controller = new AbortController()
  function on(node, type, fn) {
    node.addEventListener(type, fn, { signal: controller.signal })
  }
  function position() {
    const r = trigger.getBoundingClientRect(),
      w = dialog.clientWidth,
      h = dialog.clientHeight
    const top = Math.min(r.bottom + 6, Math.max(8, h - 170))
    const left = Math.max(
      8,
      Math.min(w - menu.offsetWidth - 8, r.right - menu.offsetWidth),
    )
    menu.style.cssText =
      'left:' +
      left +
      'px;top:' +
      top +
      'px;max-height:' +
      Math.min(h - top - 8, h * 0.74) +
      'px'
    if (!selected) return
    const right = left + menu.offsetWidth + 6
    const side = w - right >= 344 ? right : left >= 350 ? left - 342 : null
    dialog.classList.toggle('compact', side === null)
    const row = selected.getBoundingClientRect()
    detail.querySelector('button').textContent = side === null ? '返回' : '×'
    detail.style.left = (side ?? left) + 'px'
    detail.style.width = (side === null ? menu.offsetWidth : 336) + 'px'
    detail.style.maxHeight = menu.style.maxHeight
    detail.style.top =
      (side === null
        ? top
        : Math.max(top, Math.min(row.top, h - detail.offsetHeight - 8))) + 'px'
  }
  function back() {
    if (!selected) return
    selected.setAttribute('aria-expanded', 'false')
    dialog.classList.remove('compact')
    detail.hidden = true
    selected.focus({ preventScroll: true })
    selected = null
  }
  function open(button, entry) {
    const same = selected === button
    back()
    if (same) return
    selected = button
    button.setAttribute('aria-expanded', 'true')
    const [name, steps, keys = []] = entry
    detail.innerHTML = `<div><h2>${esc(name)}</h2><button aria-label="返回列表">×</button></div><ol>${steps
      .split('|')
      .map((s) => '<li>' + esc(s) + '</li>')
      .join('')}</ol>${keys.map((k) => '<kbd>' + esc(k) + '</kbd>').join('')}`
    detail.querySelector('button').onclick = back
    detail.hidden = false
    detail.scrollTop = 0
    position()
    detail.querySelector('button').focus({ preventScroll: true })
  }
  function render() {
    const query = input.value.trim().toLowerCase()
    const label = (s) => {
      const i = s.toLowerCase().indexOf(query)
      if (!query || i < 0) return esc(s)
      return (
        esc(s.slice(0, i)) +
        '<mark>' +
        esc(s.slice(i, i + query.length)) +
        '</mark>' +
        esc(s.slice(i + query.length))
      )
    }
    list.replaceChildren()
    for (const [category, entries] of groups) {
      const matches = entries.filter(
        ([name, steps, keys = [], aliases = '']) =>
          [category, name, aliases].some((s) =>
            s.toLowerCase().includes(query),
          ) ||
          keys.some((k) => k.toLowerCase() === query) ||
          ((query.length > 1 || /[一-龥]/.test(query)) &&
            steps.toLowerCase().includes(query)),
      )
      if (!matches.length) continue
      const group = document.createElement('details')
      group.open = true
      group.innerHTML = '<summary>' + label(category) + '</summary>'
      group.querySelector('summary').onclick = back
      for (const entry of matches) {
        const b = document.createElement('button')
        b.setAttribute('aria-expanded', 'false')
        const key = entry[2]?.find((k) => k.toLowerCase() === query)
        b.innerHTML =
          '<span>' +
          label(entry[0]) +
          '</span>' +
          (key ? '<kbd>' + label(key) + '</kbd>' : '') +
          icon('ChevronRight', 15)
        b.onclick = () => open(b, entry)
        group.append(b)
      }
      list.append(group)
    }
    if (!list.childElementCount)
      list.innerHTML = '<p role="status">未找到匹配的操作</p>'
    list.scrollTop = 0
  }
  on(input, 'input', () => {
    back()
    render()
    input.focus()
  })
  on(menu, 'click', (e) => {
    if (!e.target.closest('button,summary')) back()
  })
  on(input, 'pointerdown', back)
  on(dialog, 'click', (e) => {
    e.stopPropagation()
    if (e.target !== dialog) return
    const r = trigger.getBoundingClientRect()
    if (
      selected &&
      !(
        e.clientX >= r.left &&
        e.clientX <= r.right &&
        e.clientY >= r.top &&
        e.clientY <= r.bottom
      )
    )
      back()
    else dismiss()
  })
  on(dialog, 'cancel', (e) => {
    e.preventDefault()
    selected ? back() : dismiss()
  })
  on(dialog, 'keyup', (e) => e.stopPropagation())
  on(dialog, 'keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Escape' && !e.isComposing) {
      e.preventDefault()
      if (!e.repeat) selected ? back() : dismiss()
    }
    if (e.target === input && e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      list.querySelector('details[open] button')?.click()
    }
  })
  on(window, 'resize', position)
  on(list, 'scroll', position)
  function dismiss() {
    dialog.close()
    controller.abort()
    trigger.setAttribute('aria-expanded', 'false')
    dialog.classList.remove('manual', 'compact')
    dialog.removeAttribute('aria-label')
    dialog.replaceChildren()
    if (context === 'flight') document.querySelector('.fp')?.focus()
  }
  render()
  dialog.showModal()
  position()
}

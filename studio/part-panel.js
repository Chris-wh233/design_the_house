import { B, modal, field, pair, toast, esc, $ } from '../ui.js'
import { uid } from '../geometry.js'
import { eraseDraft } from './erase.js'
import {
  ROOT,
  upgrade,
  parts,
  expand,
  unitFor,
  unitOwner,
  prune,
  group,
  connectionPlan,
  connect,
  addPart,
  transform,
  separate,
} from './parts.js'

export function partPanel(app, showContact, changed) {
  const draft = () => app.d.draft
  const hidden = new Set(),
    locked = new Set()
  let collapsed = false
  const protectedPart = (id) => hidden.has(id) || locked.has(id)
  let selection = new Set(),
    inside = null
  function select(ids) {
    selection = expand(draft(), new Set(ids))
    inside = null
  }
  function pick(id, add) {
    const ids = add ? new Set(selection) : new Set()
    if (id) {
      const bundle = expand(draft(), new Set([id]))
      for (const k of bundle)
        if (selection.has(id) && add) ids.delete(k)
        else ids.add(k)
    }
    select(ids)
  }
  function reset() {
    selection.clear()
    inside = null
  }
  function scope(create = false) {
    const m = draft()
    const id = inside ?? ROOT
    if (create && m.parts && !m.parts.some((p) => p.id === id))
      addPart(m, '画笔', id)
    return id
  }
  function panel(picking) {
    const m = draft(),
      list = parts(m)
    const current = list.find((p) => p.id === inside)
    const btn = (action, label, disabled = false) =>
      B('part:' + action, null, label, 'line', label, disabled)
    const common = btn('new', '新建物体')
    if (!picking || inside) {
      return (
        '<div class="part-bar"><span>' +
        esc(current?.name ?? list.find((p) => p.id === ROOT)?.name ?? '画笔') +
        '</span>' +
        btn('all', inside ? '退出内部' : '物体') +
        common +
        '</div>' +
        (inside && picking ? btn('split', '框选分离部件') : '')
      )
    }
    const n = selection.size
    const rows = list
      .map(
        (p) =>
          `<button data-go="part:toggle:${p.id}" aria-pressed="${selection.has(p.id)}"><span>${hidden.has(p.id) ? '隐 · ' : ''}${locked.has(p.id) ? '锁 · ' : ''}${esc(p.name)}</span>${p.group ? ' · 组' : ''}</button>`,
      )
      .join('')
    return `<section class="part-list"><div class="part-bar"><span>物体 · ${n}</span>${btn('fold', collapsed ? '展开' : '收起')}${btn('box', '框选')}${common}</div>
     <div class="part-rows" ${collapsed ? 'hidden' : ''}>${rows}</div>
     <div class="part-ops">${btn('enter', '进入内部', n !== 1)}${btn('move', '移动', !n)}${btn('copy', '复制', !n)}${btn('delete', '删除', !n)}
     ${btn('group', '编组', n < 2)}${btn('ungroup', '解组', !list.some((p) => selection.has(p.id) && p.group))}${btn('connect', '连接', n !== 2)}${btn('clear', '清空选择', !n)}${btn('fine', '精细调整', !n)}${btn('rename', '改名', n !== 1)}${btn('hide', '隐藏', !n)}${btn('isolate', '只看所选', !n)}${btn('lock', '锁定', !n)}${hidden.size || locked.size ? btn('restore', '显示并解锁') : ''}</div></section>`
  }
  function commit(fn, next, requireSave = false) {
    const m = draft()
    if (!app.commit(() => fn(m), false, requireSave)) return
    next?.()
    changed()
  }
  function confirm(title, msg, fn) {
    modal(
      title,
      `<p>${esc(msg)}</p><div class="actions">${B('close', null, '取消')}<button class="primary" data-part-confirm>确认</button></div>`,
    )
    $('[data-part-confirm]').onclick = () => {
      $('dialog').close()
      fn()
    }
  }
  function act(action, id) {
    const m = draft(),
      ids = new Set(selection)
    if (action === 'fold') {
      collapsed = !collapsed
      return changed()
    }
    if (action === 'restore') {
      hidden.clear()
      locked.clear()
      reset()
      return changed()
    }
    if (['hide', 'isolate', 'lock'].includes(action) && ids.size) {
      if (action === 'isolate') {
        hidden.clear()
        for (const p of parts(m)) if (!ids.has(p.id)) hidden.add(p.id)
      } else for (const id of ids) (action === 'hide' ? hidden : locked).add(id)
      reset()
      return changed()
    }
    if (
      !['new', 'toggle', 'clear', 'all'].includes(action) &&
      [...ids].some(protectedPart)
    )
      return toast('请先显示并解锁所选物体')
    if (action === 'rename' && ids.size === 1) {
      const id = [...ids][0]
      modal(
        '物体改名',
        '<form id="rename-part"><input required maxlength="64"><button class="primary">保存名称</button></form>',
      )
      const input = $('#rename-part input')
      input.value = parts(m).find((p) => p.id === id).name
      $('#rename-part').onsubmit = (e) => {
        e.preventDefault()
        if (!input.value.trim()) return
        $('dialog').close()
        commit((d) => {
          upgrade(d)
          d.parts.find((p) => p.id === id).name = input.value.trim()
        })
      }
      return
    }
    if (action === 'new') {
      const name = '物体 ' + (parts(m).length + 1)
      modal(
        '新建物体',
        `<form id="new-part"><label>名称<input maxlength="40" required value="${name}"></label><button class="primary wide">新建并进入</button></form>`,
      )
      $('#new-part').onsubmit = (e) => {
        e.preventDefault()
        const value = e.target.querySelector('input').value.trim()
        if (!value) return
        $('dialog').close()
        const key = uid()
        commit(
          (d) => addPart(d, value, key),
          () => {
            reset()
            inside = key
          },
        )
      }
      return
    }
    if (action === 'enter' && ids.size === 1) {
      inside = [...ids][0]
      selection.clear()
      return changed()
    }
    if (action === 'all' || action === 'clear') {
      reset()
      return changed()
    }
    if (action === 'toggle') {
      pick(id, true)
      return changed()
    }
    if (!ids.size) return
    if (action === 'delete') {
      return confirm(
        '删除物体',
        '将删除选中的 ' + ids.size + ' 个物体及其全部几何，可撤销。',
        () =>
          commit(
            (d) => {
              const result = eraseDraft(d, [unitFor(d, ids)])
              prune(result, ids)
              app.d.draft = result
            },
            reset,
            true,
          ),
      )
    }
    if (action === 'group' || action === 'ungroup')
      return commit((d) => group(d, ids, action === 'group'))
    if (action === 'connect') {
      try {
        const { points, pairs } = connectionPlan(m, ids)
        const xyz = points[0]
          .toArray()
          .map((n) => +n.toFixed(4))
          .join('，')
        confirm(
          '连接预览',
          pairs
            ? '将连接标出的 ' +
                points.length +
                ' 对重合端点，不拆分线条。两个物体将合为一个，可一次撤销。'
            : '唯一接点 XYZ（mm）为 ' +
                xyz +
                '。在这里共享端点，必要时拆分直线。两个物体将合为一个，可一次撤销。',
          () =>
            commit(
              (d) => connect(d, ids),
              () => {
                reset()
                inside = ids.values().next().value
              },
              true,
            ),
        )
        return showContact(points)
      } catch (error) {
        return toast(error.message)
      }
    }
    if (action === 'move' || action === 'copy') {
      const copy = action === 'copy'
      modal(
        copy ? '复制并移动' : '移动物体',
        `<form id="part-offset">${pair(...['X', 'Y', 'Z'].map((axis, i) => field('delta' + axis, 'Δ' + axis, copy && !i ? 100 : 0, -1000000, 1000000, 'any')))}<button class="primary wide">确认${copy ? '复制' : '移动'}</button></form>`,
      )
      $('#part-offset').onsubmit = (e) => {
        e.preventDefault()
        const delta = [...e.target.querySelectorAll('input')].map(
          (el) => el.valueAsNumber,
        )
        if (!delta.every(Number.isFinite)) return toast('请输入有效位移')
        $('dialog').close()
        let result
        commit(
          (d) => {
            result = transform(d, ids, delta, copy)
          },
          () => select(result),
        )
      }
    }
  }
  function boxFilter(units, hits, split) {
    const m = draft()
    if (split) return hits.filter((u) => unitOwner(m, u) === inside)
    const included = new Set(hits)
    const blocked = expand(
      m,
      new Set(
        units.filter((u) => !included.has(u)).map((u) => unitOwner(m, u)),
      ),
    )
    return hits.filter((u) => !blocked.has(unitOwner(m, u)))
  }
  function boxed(batch, split) {
    if (!split) {
      select(batch.map((u) => unitOwner(draft(), u)))
      return changed()
    }
    const m = draft()
    const whole = unitFor(m, new Set([inside]))
    if (
      ['edges', 'curves', 'faces'].every(
        (k) => whole[k].length === batch.reduce((n, u) => n + u[k].length, 0),
      ) &&
      whole.points.size === new Set(batch.flatMap((u) => [...u.points])).size
    )
      return toast('已选完整物体，无需分离')
    let id
    confirm(
      '分离预览',
      '将 ' +
        batch.length +
        ' 个完整单元整理为独立部件。与剩余部分共用的端点会复制，位置不变。',
      () =>
        commit(
          (d) => {
            id = separate(d, batch, '部件 ' + (parts(d).length + 1))
          },
          () => select([id]),
          true,
        ),
    )
  }
  return {
    panel,
    hidden,
    locked,
    protectedPart,
    reset,
    select,
    scope,
    pick,
    act,
    boxed,
    boxFilter,
    get ids() {
      return selection
    },
    get inside() {
      return inside
    },
  }
}

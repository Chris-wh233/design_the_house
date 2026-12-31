import { $, B, esc, modal, toast, download } from './ui.js'
import { base } from './geometry.js'
import {
  checkpoint,
  versions,
  removeVersion,
  loadVersion,
  copyAsset,
} from './versions.js'
import { samples, evaluate } from './studio/curves.js'

function thumbnail(canvas, a) {
  const ctx = canvas.getContext('2d')
  const project = ([x, y, z]) => [x - z * 0.65, -y + 0.35 * (z + x * 0.65)]
  const points = a.points.map(project)
  const lines = a.edges.map(([i, j]) => [points[i], points[j]])
  for (const c of a.curves ?? [])
    lines.push(samples(evaluate(a, c)).map((p) => project(p.toArray())))
  for (const f of a.faces) {
    if (f.sweep) {
      const { indices, vertices } = f.sweep
      const stride = Math.max(1, Math.ceil(indices.length / 1200)) * 3
      for (let i = 0; i < indices.length; i += stride)
        lines.push(indices.slice(i, i + 3).map((j) => project(vertices[j])))
    } else if (!f.sides)
      lines.push([...f.ids, f.ids[0]].map((i) => points[i]).filter(Boolean))
  }
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const path of [points, ...lines])
    for (const [x, y] of path) {
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  const s = 108 / Math.max(1, right - left, bottom - top)
  const xy = ([x, y]) => [
    64 + (x - (left + right) / 2) * s,
    64 + (y - (top + bottom) / 2) * s,
  ]
  ctx.strokeStyle = '#265d60'
  ctx.lineWidth = 2
  ctx.fillStyle = a.faces[0]?.color ?? '#087968'
  for (const path of lines) {
    ctx.beginPath()
    for (const p of path) ctx.lineTo(...xy(p))
    if (path.length > 2 && path[0] === path.at(-1)) ctx.fill()
    ctx.stroke()
  }
  for (const p of points) {
    const [x, y] = xy(p)
    ctx.fillRect(x - 2, y - 2, 4, 4)
  }
}
export function library(app, footer, source = null) {
  const d = app.d,
    list = source ?? d.assets
  modal(
    source ? '从版本复制作品' : '作品库',
    `<div class="pair"><input id="query" placeholder="搜索名称或分类"><select id="category" aria-label="分类"><option value="">全部作品</option><option>线稿</option><option>立体与面</option><option>回收站</option></select></div><div id="catalog"></div>${footer}`,
  )
  const query = $('#query'),
    category = $('#category'),
    rows = $('#catalog')
  for (const name of new Set(
    list.map((a) => a.category).filter((c) => typeof c === 'string' && c),
  ))
    category.add(new Option(name, '#' + name))
  function render() {
    const filter = category.value
    rows.replaceChildren()
    list.forEach((a, i) => {
      const solid = !!a.faces.length,
        type = solid ? '立体与面' : '线稿'
      if (
        (a.trashed === true) !== (filter === '回收站') ||
        (filter && ![type, '回收站', '#' + a.category].includes(filter)) ||
        !(a.name + ' ' + (a.category ?? ''))
          .toLowerCase()
          .includes(query.value.trim().toLowerCase())
      )
        return
      const row = document.createElement('article')
      row.innerHTML = `<canvas width="128" height="128"></canvas><div><strong>${esc(a.name)}</strong><small>${esc(a.category || type)} · ${solid ? '可摆放 · GLB 输出面' : '可编辑预览 · 仅 .zj'}</small><div>${source ? '<button data-op="copy">复制到当前项目</button>' : a.trashed ? '<button data-op="restore">恢复</button>' : B('edit:' + a.id, null, '编辑副本') + '<button data-op="rename">改名与分类</button><button data-op="copy">复制</button><button data-op="export">单件 .zj</button>'}<button data-op="remove">${a.trashed ? '永久删除' : '删除'}</button></div></div>`
      if (source) row.querySelector('[data-op=remove]').remove()
      rows.append(row)
      const canvas = row.querySelector('canvas')
      const observer = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting) {
          observer.disconnect()
          thumbnail(canvas, a)
        } else if (!canvas.isConnected) observer.disconnect()
      })
      observer.observe(canvas)
      row.onclick = (e) => {
        const op = e.target.dataset.op
        if (!op || d !== app.d) return
        const save = (fn) => {
          if (d !== app.d) return app.manage()
          if (app.commit(fn, false, true)) {
            app.refreshStore()
            if (source) {
              toast('已复制到当前作品库')
              return app.manage()
            }
            app.manage()
          } else toast('操作未保存，原作品已保留')
        }
        if (op === 'copy') return save(() => copyAsset(d, a))
        if (op === 'restore') return save(() => delete a.trashed)
        if (op === 'export')
          return download(
            a.name + '.zj',
            JSON.stringify({ ...base(), name: a.name, assets: [a] }),
            'application/json',
          )
        if (op === 'rename') {
          modal(
            '改名与分类',
            '<form id="asset-name"><label>名称<input required maxlength="64"></label><label>分类<input maxlength="24"></label><button class="primary">保存</button></form>',
          )
          const [name, tag] = $('#asset-name').querySelectorAll('input')
          name.value = a.name
          tag.value = a.category ?? ''
          $('#asset-name').onsubmit = (e) => {
            e.preventDefault()
            if (name.value.trim())
              save(() => {
                a.name = name.value.trim()
                a.category = tag.value.trim()
              })
          }
        }
        if (op === 'remove') {
          const count = [
            d.items,
            d.compare?.items,
            d.freeScene?.items,
            d.freeScene?.compare?.items,
          ]
            .flatMap((items) => items ?? [])
            .filter((t) => t.asset === a.id).length
          if (a.trashed && count)
            return toast('仍有摆放引用，只能保留或恢复该作品')
          modal(
            '删除作品',
            `<p>${esc(a.name)} · ${a.trashed ? '永久删除前建议保存项目版本。' : '移入回收站，可恢复。'}${count ? '已有 ' + count + ' 处摆放，将保留所需副本。' : ''}</p><button id="remove-asset" class="danger">确认删除</button>`,
          )
          $('#remove-asset').onclick = () =>
            save(() => {
              if (a.trashed) d.assets.splice(i, 1)
              else a.trashed = true
            })
        }
      }
    })
    if (!rows.childElementCount) rows.textContent = '暂无作品'
  }
  query.oninput = category.onchange = render
  render()
}
export async function archive(app, restore) {
  modal(
    '项目与可恢复版本',
    `<form id="version"><input required maxlength="64" aria-label="版本名"><button class="primary">保存当前版本</button></form><div id="versions"></div>`,
  )
  const form = $('#version'),
    list = $('#versions')
  form.querySelector('input').value = app.d.name
  async function attempt(fn) {
    try {
      await fn()
    } catch {
      toast('版本读写或校验失败，当前项目未替换。请导出 .zj 备份。')
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    const label = form.querySelector('input').value.trim()
    if (!label) return
    attempt(async () => {
      await checkpoint(app.d, label)
      if (form.isConnected && $('dialog').open) archive(app, restore)
    })
  }
  await attempt(async () => {
    for (const { id, label, time } of (await versions()).sort(
      (a, b) => b.time - a.time,
    )) {
      const row = document.createElement('article')
      row.innerHTML = `<strong>${esc(label)}</strong><small>${new Date(time).toLocaleString()}</small><button>打开</button><button>复制作品</button><button>删除版本</button>`
      list.append(row)
      const [open, copy, del] = row.querySelectorAll('button')
      copy.onclick = () =>
        attempt(async () => {
          const d = await loadVersion(id)
          if (row.isConnected && $('dialog').open) library(app, '', d.assets)
        })
      open.onclick = () => {
        modal(
          '恢复项目版本',
          '<p>先自动备份当前项目，再打开所选版本。</p><button id="restore-version" class="primary">确认打开</button>',
        )
        const button = $('#restore-version')
        button.onclick = () =>
          attempt(async () => {
            button.disabled = true
            const before = JSON.stringify(app.d),
              data = await loadVersion(id)
            await checkpoint(JSON.parse(before), '切换前 · ' + app.d.name)
            if (
              !button.isConnected ||
              !$('dialog').open ||
              before !== JSON.stringify(app.d)
            )
              return
            if (restore(data)) $('dialog').close()
            else toast('未能写入当前项目，保留原版本')
          })
      }
      del.onclick = () => {
        modal(
          '删除版本',
          `<p>永久删除版本「${esc(label)}」？当前项目不受影响。</p><button id="drop-version">确认删除</button>`,
        )
        $('#drop-version').onclick = () =>
          attempt(async () => {
            await removeVersion(id)
            archive(app, restore)
          })
      }
    }
  })
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { topics } from '../topics.js'
import { bindings } from '../studio/bindings.js'

test('按界面排序，全部分类及操作仍可查阅', () => {
  const base = topics('plan')
  assert.equal(base.length, 10)
  const names = (groups) =>
    groups.flatMap(([, rows]) => rows.map(([title]) => title)).sort()
  assert.equal(new Set(names(base)).size, names(base).length)
  for (const [context, first] of Object.entries({
    plan: '户型设计',
    studio: '三维绘制',
    space: '三维浏览',
    store: '作品管理',
    flight: '锚点驾驶',
  })) {
    const groups = topics(context)
    assert.equal(groups[0][0], first)
    assert.deepEqual(names(groups), names(base))
  }
})
test('帮助在每次打开时读取当前按键', () => {
  const prev = bindings.flight.u
  try {
    bindings.flight.u = 'J'
    const row = topics('flight')[0][1].find(([title]) => title === '前进与回撤')
    assert.ok(row[1].includes('J'))
    assert.ok(row[2].includes('J') && !row[2].includes('U'))
  } finally {
    bindings.flight.u = prev
  }
})

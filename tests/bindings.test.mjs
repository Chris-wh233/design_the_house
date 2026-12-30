import test from 'node:test'
import assert from 'node:assert/strict'
import { bindings, Controls, defaults, conflict } from '../studio/bindings.js'
const key = (key, shiftKey = false) => ({ key, shiftKey })
test('快捷键按模式隔离，拒绝保留键、重复、歧义组合与损坏的配置', () => {
  const { flight, free } = defaults()
  assert.equal(conflict('flight', flight), '')
  assert.equal(conflict('free', free), '')
  for (const q of [
    'Ctrl+W',
    'Escape',
    'Tab',
    'Shift+U',
    'W+D',
    'D',
    'K',
    'Space',
    'G+G',
    null,
  ])
    assert.ok(conflict('flight', { ...flight, q }))
  assert.equal(conflict('flight', { ...flight, q: 'G+N' }), '')
  assert.equal(conflict('free', { ...free, w: 'K' }), '')
})
test('双键无顺序依赖，松开任一键结束，清空后无残留', () => {
  const c = new Controls('flight')
  bindings.flight.e = 'G+N'
  try {
    assert.equal(c.down(key('n')), null)
    assert.equal(c.down(key('g')), 'e')
    assert.deepEqual(c.up(key('n')), ['e'])
    assert.equal(c.down(key('n')), 'e')
    c.clear()
    assert.equal(c.down(key('n')), null)
    assert.equal(c.down(key('q', true)), 'level')
    assert.deepEqual(c.up(key('Shift')), ['level'])
  } finally {
    bindings.flight = defaults().flight
  }
})

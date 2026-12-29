import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Stroke } from '../studio/brushes/freehand.js'
import { Rewind, rewindStroke, holdDistance } from '../studio/rewind.js'

function path() {
  const s = new Stroke()
  s.append(new Vector3(), 1)
  s.append(new Vector3(10, 0, 0), 2)
  s.append(new Vector3(10, 0, -30), 5)
  return s
}
test('纯深度短按按绘制尺度插值，松开后不再回撤', () => {
  const s = path()
  const r = new Rewind((px) => {
    rewindStroke(s, px)
    return true
  })
  r.down(100)
  r.down(120)
  r.up(200)
  r.tick(800)
  assert.deepEqual(s.tip.toArray(), [10, 0, -25])
  assert.deepEqual(s.pixelLengths, [1, 2, 5])
})
test('跨段切换尺度并保留起点，重新绘制覆盖原尾段', () => {
  const s = path()
  rewindStroke(s, 7.5)
  assert.deepEqual(s.tip.toArray(), [7, 0, 0])
  s.append(new Vector3(7, 4, 0), 1)
  assert.deepEqual(s.samples, [
    [0, 0, 0],
    [7, 0, 0],
    [7, 4, 0],
  ])
  rewindStroke(s, 100)
  rewindStroke(s, 1)
  assert.deepEqual(s.samples, [[0, 0, 0]])
  assert.deepEqual(s.pixelLengths, [1])
  assert.ok(s.active)
})
test('移除临时虚线，截断已确认连接时清理失效关键点', () => {
  const s = path()
  s.locate(new Vector3(10, 10, -30))
  s.connect(2)
  s.locate(new Vector3(1, 1, 1))
  rewindStroke(s, 6)
  assert.equal(s.pending, null)
  assert.deepEqual(s.tip.toArray(), [10, 0, -25])
  assert.deepEqual([...s.pinned], [2])
  assert.equal(s.pixelLengths.length, s.samples.length)
})
test('长按按档位积分，跨帧及释放前余量不丢失', () => {
  const rates = [40, 100, 200]
  assert.deepEqual(
    [250, 800, 2000, 2500].map((t) => holdDistance(t, rates)),
    [0, 22, 142, 242],
  )
  for (const hz of [1, 30, 60, 144]) {
    let total = 0
    const r = new Rewind((px) => {
      total += px
      return true
    })
    r.down(0)
    for (let t = 1000 / hz; t < 2500; t += 1000 / hz) r.tick(t)
    r.up(2500)
    assert.ok(Math.abs(total - 243) < 1e-8)
  }
})
test('自定义速度、失焦清理及到达起点自动停止', () => {
  let total = 0
  const r = new Rewind((px) => {
    total += px
    return total < 8
  })
  r.rates = [10, 20, 30]
  r.down(0)
  r.tick(750)
  r.stop()
  r.up(4000)
  assert.equal(total, 6)
  r.down(5000)
  r.tick(5350)
  assert.equal(total, 8)
  assert.equal(r.active, false)
})

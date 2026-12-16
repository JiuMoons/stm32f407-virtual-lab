import { expect, it, vi } from 'vitest'
import { STK, SysTick } from '../src/peripherals/systick'

function setup(load: number, ctrl: number) {
  const pend = vi.fn()
  const s = new SysTick({ pc: 0x08001234, pend })
  s.write(STK + 4, 4, load)
  s.write(STK, 4, ctrl)
  return { s, pend }
}

it('168 MHz 下恰好 1 ms 挂起异常 15，查看不清标志', () => {
  const { s, pend } = setup(167999, 7)
  s.tick(167999)
  expect(s.nextEvent()).toBe(1)
  expect(pend).not.toHaveBeenCalled()
  s.tick(1)
  expect(pend).toHaveBeenCalledWith(15)
  expect(s.peek(STK, 4)).toBe(0x10007)
  expect(s.read(STK, 4)).toBe(0x10007)
  expect(s.read(STK, 4)).toBe(7)
  expect(s.nextEvent()).toBe(168000)
})

it('HCLK/8 保留余数，LOAD 写入影响下次装载', () => {
  const { s, pend } = setup(2, 1)
  s.tick(9)
  expect(s.read(STK + 8, 4)).toBe(2)
  s.write(STK + 4, 4, 4)
  expect(s.nextEvent()).toBe(15)
  s.tick(15)
  expect(s.nextEvent()).toBe(40)
  expect(s.read(STK, 4)).toBe(0x10001)
  expect(pend).not.toHaveBeenCalled()
})

it('零重载、只读位、写 VAL 清除、复位', () => {
  const { s, pend } = setup(0, 0xffffffff)
  s.tick(50)
  expect(s.nextEvent()).toBe(Infinity)
  expect(pend).not.toHaveBeenCalled()
  s.write(STK + 4, 4, 0xff000001)
  s.tick(2)
  expect(s.peek(STK, 4)).toBe(0x10007)
  s.write(STK + 8, 4, 99)
  expect(s.read(STK, 4)).toBe(7)
  expect(s.read(STK + 8, 4)).toBe(0)
  s.write(STK + 12, 4, 0)
  expect(s.read(STK + 12, 4)).toBe(0x40000000 + 18750)
  s.reset()
  expect(s.read(STK, 4)).toBe(0)
  expect(s.read(STK + 4, 4)).toBe(0)
})

it('批量推进与逐时钟参考模型一致', () => {
  for (const load of [0, 1, 2, 7, 31]) {
    for (const div of [1, 8]) {
      const { s } = setup(load, div === 1 ? 5 : 1)
      let val = 0,
        cycle = 0
      for (const n of [1, 6, 2, 19, 512, 999, 1024]) {
        let flag = false
        for (let j = 0; j < n; j++) {
          if (++cycle % div) continue
          if (val === 1) flag = true
          val = val ? val - 1 : load
        }
        s.tick(n)
        expect(s.read(STK + 8, 4)).toBe(val)
        expect(Boolean(s.read(STK, 4) & 0x10000)).toBe(flag)
      }
    }
  }
})

it('非法访问带 PC 和目标地址', () => {
  const { s } = setup(1, 0)
  expect(() => s.read(STK, 1)).toThrow(/BusFault.*08001234.*E000E010/)
  expect(() => s.write(STK + 16, 4, 0)).toThrow(/未实现.*08001234.*E000E020/)
})

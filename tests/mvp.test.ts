import { expect, it } from 'vitest'
import hex from '../public/led.hex?raw'
import { Machine } from '../src/board/machine'
import { base, parseHex, parseBin } from '../src/index'
function boot(...ops: number[]) {
  const m = new Machine()
  const bytes = Uint8Array.of(0, 0, 2, 32, 9, 0, 0, 8, ...ops.flatMap((n) => [n & 255, n >> 8]))
  m.cpu.bus.flash.install(parseBin(bytes))
  m.cpu.reset()
  return m.cpu
}
it('reset, NZCV, branch and SRAM stack', () => {
  const c = boot(0x2000, 0x3801, 0x3001, 0xd000, 0xde00, 0xb401, 0xbc02, 0x3001)
  expect(c.pc).toBe(0x08000008)
  expect(c.msp).toBe(0x20020000)
  c.step()
  c.step()
  expect(c.n).toBe(true)
  expect(c.c).toBe(false)
  c.step()
  expect(c.z && c.c).toBe(true)
  c.step()
  expect(c.pc).toBe(0x08000012)
  c.r[0] = 0x7fffffff
  c.step()
  c.step()
  expect(c.r[1]).toBe(0x7fffffff)
  c.step()
  expect(c.v).toBe(true)
})
it('未知指令保留 PC 和编码', () => {
  const c = boot(0xde12)
  expect(() => c.step()).toThrow(/08000008.*DE12.*未实现/)
  expect(c.pc).toBe(0x08000008)
})
it('RCC gates GPIO and BSRR drives PF8', () => {
  const m = new Machine(),
    b = m.cpu.bus,
    a = base.GPIOF
  b.write(a, 4, 65536)
  expect(m.leds()[0]).toBe(false)
  b.write(base.RCC + 48, 4, 32)
  b.write(a, 4, 65536)
  expect(m.leds()[0]).toBe(true)
  b.write(a + 24, 4, 256)
  expect(b.read(a + 20, 4)).toBe(256)
  expect(m.leds()[0]).toBe(false)
  b.write(a + 24, 4, 1 << 24)
  expect(m.leds()[0]).toBe(true)
})
it('GCC HEX 复制 data，读取 PE 按键，循环翻转 PF8', () => {
  const m = new Machine(),
    c = m.cpu
  c.bus.flash.install(parseHex(hex))
  c.reset()
  function run(n: number) {
    while (n--) c.step()
  }
  run(200)
  expect(c.bus.read(0x20000000, 4)).toBeGreaterThan(199900)
  expect(m.leds()).toEqual([false, false, false])
  m.keys.fill(true)
  run(100)
  expect(m.leds()).toEqual([true, true, true])
  m.keys.fill(false)
  run(100)
  expect(m.leds()).toEqual([false, false, false])
  run(4700000)
  expect(m.leds()).toEqual([true, false, false])
}, 15000)

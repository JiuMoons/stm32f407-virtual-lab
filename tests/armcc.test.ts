import { expect, it } from 'vitest'
import { Machine } from '../src/board/machine'
import { base, parseBin } from '../src/index'

// 仅用手工构造的最小 Thumb 片段，不包含用户固件或运行库。
function boot(ops: number[], offset = 8) {
  const bytes = new Uint8Array(offset + ops.length * 2)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x20000660, true)
  view.setUint32(4, 0x08000001 + offset, true)
  ops.forEach((op, i) => view.setUint16(offset + 2 * i, op, true))
  const c = new Machine().cpu
  c.bus.flash.install(parseBin(bytes))
  c.reset()
  return c
}

it('ADR.W 双向偏移，半字对齐入口不改变 APSR', () => {
  const c = boot([0xf2af, 0x0e09, 0xf20f, 0x0109], 0x1a6)
  c.c = c.v = c.n = true
  const flags = c.xpsr
  c.step()
  expect(c.r[14]).toBe(0x0800019f)
  expect(c.pc).toBe(0x080001aa)
  expect(c.xpsr).toBe(flags)
  c.step()
  expect(c.r[1]).toBe(0x080001b5)
  expect(c.xpsr).toBe(flags)
})

it('ADDW/SUBW 拼接 i:imm3:imm8，32 位回绕', () => {
  const c = boot([0xf600, 0x71ff, 0xf6a1, 0x32cd])
  c.r[0] = 0xffffffff
  c.step()
  expect(c.r[1]).toBe(0xffe)
  c.step()
  expect(c.r[2]).toBe(0xffe - 0xbcd)
})

it('IT NE 抑制窄指令隐式更新，跳过整条宽指令，显式比较仍更新标志', () => {
  const c = boot([0xbf18, 0x2000, 0xbf08, 0xf04f, 0x0101, 0xf010, 0x0f01, 0xf5b0, 0x4fa0])
  c.step()
  expect(c.xpsr & 0xfc00).toBe(0x1800)
  c.step()
  expect(c.z).toBe(false)
  c.step()
  c.step()
  expect(c.r[1]).toBe(0)
  expect(c.xpsr & 0x0600fc00).toBe(0)
  c.step()
  expect(c.z).toBe(true)
  c.r[0] = 0x5000
  c.step()
  expect(c.c && c.z).toBe(true)
})

it('启动区域表、高寄存器写回和条件清零', () => {
  const c = boot([0xe8ba, 0x0003, 0x3908, 0xbf28, 0xe8a0, 0x0900, 0xd8fa])
  const a = 0x20000000
  c.r[10] = a + 32
  c.bus.write(a + 32, 4, a)
  c.bus.write(a + 36, 4, 16)
  for (let i = 0; i < 20; i += 4) c.bus.write(a + i, 4, 0xfeed)
  // BHI 回到 SUBS r1,#8
  for (let i = 0; i < 9; i++) c.step()
  expect(c.r[10]).toBe(a + 40)
  expect(c.r[0]).toBe(a + 16)
  for (let i = 0; i < 16; i += 4) expect(c.bus.read(a + i, 4)).toBe(0)
  expect(c.bus.read(a + 16, 4)).toBe(0xfeed)
})

it('MOV.W 展开立即数，VMSR 检查双协处理器权限、保留位和复位', () => {
  const c = boot([0xf04f, 0x7040, 0xeee1, 0x0a10, 0xeee1, 0x1a10])
  const cp = base.SCB + 136
  c.step()
  expect(c.r[0]).toBe(0x03000000)
  for (const value of [0, 0x300000, 0xc00000]) {
    c.bus.write(cp, 4, value)
    expect(() => c.step()).toThrow(/0800000C.*EEE1 0A10.*NOCP/)
    expect(c.fpscr).toBe(0)
  }
  c.bus.write(cp, 4, 0xffffffff)
  expect(c.bus.read(cp, 4)).toBe(0xf00000)
  c.step()
  expect(c.fpscr).toBe(0x03000000)
  c.r[1] = 0xffffffff
  c.step()
  expect(c.fpscr).toBe(0xf7c0009f)
  c.reset()
  expect(c.fpscr).toBe(0)
  expect(c.bus.read(cp, 4)).toBe(0)
})

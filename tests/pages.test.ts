import { expect, it, vi } from 'vitest'
import { base, Bus, Diagnostics, M, RegisterBank } from '../src/index'
import { deviceAt, pageAt } from '../src/core/pages'

const core = { pc: 0x08000100, pend: vi.fn() }

it('NE3 全部 64 个镜像落到相同物理地址，最后一字节不侵入 NE4', () => {
  const bus = new Bus(core)
  const ne3 = new RegisterBank(core, M.ne3, [
    { name: 'first', offset: 0, reset: 0, writeMask: 0xffffffff, fields: {} },
    { name: 'last', offset: M.externalSize - 4, reset: 0, writeMask: 0xffffffff, fields: {} },
  ])
  bus.attach('NE3', ne3)
  bus.enableBits = () => 1
  for (let i = 0; i < 64; i++) {
    const a = M.ne3 + i * M.externalSize
    bus.write(a, 4, 0xabcd0000 + i)
    expect(bus.read(M.ne3, 4)).toBe(0xabcd0000 + i)
    bus.write(a + M.externalSize - 1, 1, i)
    expect(bus.peek(M.ne4 - 1, 1)).toBe(i)
    expect(bus.invalidPeek).toBeNull()
  }
  expect(() => bus.read(M.ne4, 2)).toThrow(/未实现.*08000100.*6C000000.*NE4/)
})

it('同页子设备、保留空洞和系统寄存器精确边界', () => {
  for (const [addr, name] of [
    [base.GPIOA, 'GPIOA'],
    [base.GPIOB, 'GPIOB'],
    [base.GPIOC, 'GPIOC'],
    [base.GPIOD + 1023, 'GPIOD'],
    [base.GPIOE, 'GPIOE'],
    [base.ADC2, 'ADC2'],
    [base.ADC_COMMON, 'ADC_COMMON'],
    [base.TIM14 + 1024, undefined],
    [base.STIR, 'STIR'],
    [base.STIR + 4, undefined],
    [base.SysTick, 'SysTick'],
    [base.SysTick + 16, undefined],
    [base.FPU, 'FPU'],
    [base.ETH + 0x13ff, 'ETH'],
    [base.ETH + 0x1400, undefined],
  ] as const)
    expect(deviceAt(addr, 1, pageAt(addr))).toBe(name)
})

it('允许普通内存跨页，不允许跨出物理区或地址溢出', () => {
  const b = new Bus(core)
  b.write(M.sram + 4095, 4, 0xfedcba98)
  expect(b.read(M.sram + 4096, 1)).toBe(0xba)
  expect(b.read(M.sram + 4095, 4)).toBe(0xfedcba98)
  for (const end of [M.sram2 + M.sram2Size, M.ccm + M.ccmSize, M.flash + M.flashSize]) {
    const before = b.read(end - 1, 1)
    expect(() => b.write(end - 1, 2, 0x7777)).toThrow(/BusFault/)
    expect(b.read(end - 1, 1)).toBe(before)
    expect(() => b.read(end, 1)).toThrow(/BusFault/)
  }
  for (const a of [-1, NaN, Infinity, 0xffffffff, 0x100000000]) {
    expect(() => b.read(a, 4)).toThrow(/BusFault/)
    expect(b.peek(a, 4)).toBe(0)
    expect(b.invalidPeek).toBe(a)
  }
})

it('外设调试读取意外抛错时隔离异常', () => {
  const b = new Bus(core)
  class Broken extends RegisterBank {
    protected inspect(): never {
      throw new Error('测试异常')
    }
  }
  const p = new Broken(core, base.RCC, [])
  b.attach('RCC', p)
  expect(b.peek(base.RCC, 4)).toBe(0)
  expect(b.invalidPeek).toBe(base.RCC)
  expect(p.invalidPeek).toBe(base.RCC)
  expect(b.log.entries).toHaveLength(0)
})

it('诊断去重并限制为 512 种', () => {
  const log = new Diagnostics()
  for (let i = 0; i <= 512; i++) log.warn(1, i, '测试')
  log.warn(1, 512, '测试')
  expect(log.entries).toHaveLength(512)
  expect(log.entries[0]?.address).toBe(1)
  expect(log.entries.at(-1)?.count).toBe(2)
})

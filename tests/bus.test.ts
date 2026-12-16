import { expect, it, vi } from 'vitest'
import { Bus } from '../src/core/bus'
import { M, base } from '../src/core/memory-map'
import { RegisterBank } from '../src/core/register-bank'
import { parseBin } from '../src/firmware/image'

const cpu = { pc: 0x08000028, pend: vi.fn() }
function fixture() {
  const b = new Bus(cpu)
  const bank = new RegisterBank(cpu, base.GPIOF, [
    {
      name: 'TEST',
      offset: 0,
      reset: 0x80ff00ff,
      writeMask: 0xffffff,
      w1c: 0xf0,
      w0c: 15,
      readClear: 0x80000000,
      fields: {},
    },
  ])
  b.attach('GPIOF', bank)
  return { b, bank }
}

it('peek 无效时只标记，正常零值清除标记', () => {
  const { b, bank } = fixture()
  for (const [port, a] of [
    [b, 0x60000000],
    [bank, base.GPIOF + 4],
    [b.systick, base.SysTick + 16],
    [b.flash, base.FLASH + 24],
  ] as const) {
    expect(port.peek(a, 4)).toBe(0)
    expect(port.invalidPeek).toBe(a)
    expect(port.peek(NaN, 4)).toBe(0)
    expect(port.invalidPeek).toBeNaN()
  }
  expect(b.peek(base.SysTick, 1)).toBe(0)
  expect(b.invalidPeek).toBe(base.SysTick)
  expect(b.peek(base.SysTick, 4)).toBe(0)
  expect(b.invalidPeek).toBeNull()
  expect(b.log.entries).toHaveLength(0)
  expect(() => b.read(base.SysTick, 1)).toThrow(/08000028.*E000E010/)
  expect(() => bank.write(base.GPIOF + 4, 4, 0)).toThrow(/未实现/)
  expect(b.log.entries).toHaveLength(1)
})

it('W1C、W0C、读清、保留位及字节通道', () => {
  const { bank } = fixture(),
    a = base.GPIOF
  bank.write(a, 1, 0x35)
  expect(bank.peek(a, 4)).toBe(0x80ff00c5)
  bank.write(a + 2, 2, 0x1234)
  expect(bank.read(a, 1)).toBe(0xc5)
  expect(bank.read(a, 4)).toBe(0x803400c5)
  expect(bank.read(a, 4)).toBe(0x3400c5)
  bank.reset()
  expect(bank.peek(a, 4)).toBe(0x80ff00ff)
})

it('时钟关闭时忽略写、警告去重，开启后路由到外设', () => {
  const { b } = fixture()
  b.write(base.GPIOF, 4, 0)
  expect(b.read(base.GPIOF, 4)).toBe(0)
  expect(b.log.entries[0]?.message).toContain('GPIOF 时钟未使能（RCC->AHB1ENR 的第 5 位）')
  expect(b.log.entries[0]?.count).toBe(2)
  b.enableBits = () => 1 << 5
  expect(b.peek(base.GPIOF, 4)).toBe(0x80ff00ff)
  expect(() => b.read(base.GPIOF + 4, 4)).toThrow(/未实现/)
})

it('启动映射、SRAM1/2 连续、小端与未对齐陷阱', () => {
  const { b } = fixture()
  b.flash.install(parseBin(Uint8Array.of(0, 0, 2, 32, 9, 0, 0, 8, 0xfe, 0xe7)))
  expect(b.read(0, 4)).toBe(0x20020000)
  expect(b.read(8, 2, 'fetch')).toBe(0xe7fe)
  b.write(M.sram2 - 2, 4, 0x12345678)
  expect(b.read(M.sram2, 2)).toBe(0x1234)
  b.reset(true, true)
  b.write(0, 4, 0x12345678)
  expect(b.read(M.sram, 1)).toBe(0x78)
  expect(() => b.read(M.sram1Size, 4)).toThrow(/映射/)
  b.unalignTrap = true
  expect(() => b.read(M.sram + 1, 2)).toThrow(/UsageFault/)
  b.reset(true, false)
  expect(() => b.read(0, 4)).toThrow(/ROM/)
  b.installRom(new Uint8Array(M.romSize).fill(0x55))
  expect(b.read(0, 4)).toBe(0x55555555)
  expect(() => b.write(0, 1, 0)).toThrow(/只读/)
})

it('位带支持 8、16、32 位宽并检查目标是否存在', () => {
  const { b, bank } = fixture()
  const a = M.sramAlias + 31 * 4
  b.write(a, 4, 3)
  expect(b.read(M.sram, 4)).toBe(0x80000000)
  expect(b.read(a, 2)).toBe(1)
  b.write(a, 1, 2)
  expect(b.read(M.sram, 4)).toBe(0)
  const missing = M.sramAlias + 0x20000 * 32
  expect(b.peek(missing, 4)).toBe(0)
  expect(b.invalidPeek).toBe(missing)
  expect(() => b.read(missing, 4)).toThrow(/0x22400000.*0x20020000.*未映射/)
  expect(b.log.entries[0]?.address).toBe(missing)
  b.enableBits = () => -1
  const io = M.ioAlias + (base.GPIOF - 0x40000000) * 32 + 8 * 4
  b.write(io, 1, 1)
  expect(bank.peek(base.GPIOF + 1, 1)).toBe(1)
})

it('CCM 不可取指与 DMA，备份域写保护，复位保留 SRAM', () => {
  const { b } = fixture()
  b.write(M.ccm, 4, 7)
  expect(b.read(M.ccm, 4)).toBe(7)
  expect(() => b.read(M.ccm, 4, 'dma')).toThrow(/DMA/)
  expect(() => b.read(M.ccm, 2, 'fetch')).toThrow(/MemManage/)
  b.enableBits = () => -1
  b.write(M.backup, 1, 1)
  expect(b.read(M.backup, 1)).toBe(0)
  b.backupWritable = true
  b.write(M.backup, 1, 9)
  b.reset()
  expect(b.read(M.backup, 1)).toBe(9)
  expect(b.backupWritable).toBe(false)
})

it('无效调试读取不会清除 COUNTFLAG 或挂起新异常', () => {
  const { b } = fixture()
  const a = base.SysTick
  b.write(a + 4, 4, 1)
  b.write(a, 4, 5)
  b.systick.tick(2)
  expect(b.peek(a, 2)).toBe(0)
  expect(b.invalidPeek).toBe(a)
  expect(b.peek(a, 4)).toBe(0x10005)
  expect(b.invalidPeek).toBeNull()
  expect(b.read(a, 4)).toBe(0x10005)
  expect(b.peek(a, 4)).toBe(5)
  expect(b.log.entries).toHaveLength(0)
})

import { expect, it, vi } from 'vitest'
import { Bus } from '../src/core/bus'
import { base, M } from '../src/core/memory-map'

const A = base.FLASH,
  K = A + 4,
  SR = A + 12,
  CR = A + 16,
  O = A + 20
function setup() {
  const pend = vi.fn()
  const b = new Bus({ pc: 0x08000044, pend })
  const unlock = () => {
    b.write(K, 4, 0x45670123)
    b.write(K, 4, 0xcdef89ab)
  }
  const finish = () => b.flash.tick(b.flash.nextEvent())
  return { b, pend, unlock, finish }
}

it('复位锁定，错误密钥要求复位，ACR 保留位屏蔽', () => {
  const { b, unlock } = setup()
  expect(b.read(CR, 4)).toBe(0x80000000)
  expect(b.read(O, 4)).toBe(0x0fffaaed)
  b.write(A, 4, 0xffffffff)
  expect(b.read(A, 4)).toBe(0x1f07)
  b.write(M.flash, 4, 0)
  expect(b.read(0, 4)).toBe(0xffffffff)
  expect(b.read(SR, 4)).toBe(128)
  expect(() => b.write(K, 4, 1)).toThrow(/密钥/)
  expect(unlock).toThrow(/密钥/)
  b.reset()
  unlock()
  expect(b.read(CR, 4)).toBe(0)
  b.write(CR, 4, 0x80000000)
  expect(b.read(CR, 4)).toBe(0x80000000)
})

it('编程宽度、BSY、EOP、IRQ、W1C 和禁止 0→1', () => {
  const { b, pend, unlock, finish } = setup()
  unlock()
  b.write(CR, 4, 0x03000201)
  b.write(0, 1, 0)
  expect(b.read(SR, 4)).toBe(0x42)
  b.write(SR, 4, 0x42)
  expect(b.read(SR, 4)).toBe(0)
  b.write(0, 4, 0x12345678)
  expect(b.read(SR, 4)).toBe(0x10000)
  b.flash.tick(7)
  expect(b.flash.nextEvent()).toBe(1)
  finish()
  expect(b.read(M.flash, 4)).toBe(0x12345678)
  expect(b.read(SR, 4)).toBe(1)
  expect(pend.mock.calls).toEqual([[20], [20]])
  b.write(SR, 4, 1)
  b.write(M.flash, 4, 0xffffffff)
  expect(b.read(SR, 4)).toBe(0x82)
  expect(b.read(0, 4)).toBe(0x12345678)
})

it('逐扇区擦除边界与整片擦除', () => {
  const { b, unlock, finish } = setup()
  unlock()
  const starts = [0, 16, 32, 48, 64, 128, 256, 384, 512, 640, 768, 896, 1024]
  for (let i = 0; i < 12; i++) {
    const first = starts[i]! * 1024,
      last = starts[i + 1]! * 1024 - 1
    b.write(CR, 4, 1)
    for (const addr of [first, last]) {
      b.write(addr, 1, 0)
      finish()
      expect(b.read(addr, 1)).toBe(0)
    }
    if (first) {
      b.write(first - 1, 1, 0)
      finish()
    }
    b.write(CR, 4, 0x10002 | (i << 3))
    finish()
    expect(b.read(first, 1)).toBe(255)
    expect(b.read(last, 1)).toBe(255)
    if (first) expect(b.read(first - 1, 1)).toBe(0)
  }
  b.write(CR, 4, 0x10004)
  finish()
  expect(b.read(16383, 1)).toBe(255)
})

it('nWRP 在复位后保留，禁止对受保护扇区编程和整片擦除', () => {
  const { b, unlock, finish } = setup()
  b.write(A + 8, 4, 0x08192a3b)
  b.write(A + 8, 4, 0x4c5d6e7f)
  b.write(O, 4, 0x0ffeaaee)
  finish()
  b.reset()
  unlock()
  b.write(CR, 4, 1)
  b.write(0, 1, 0)
  expect(b.read(SR, 4)).toBe(16)
  b.write(SR, 4, 16)
  b.write(CR, 4, 0x10004)
  expect(b.read(SR, 4)).toBe(16)
  expect(b.read(0, 1)).toBe(255)
})

it('半字编程，跨行拒绝，缺少 VPP 显式报错', () => {
  const { b, unlock, finish } = setup()
  unlock()
  b.write(CR, 4, 0x101)
  b.write(M.flash + 2, 2, 0x1234)
  finish()
  expect(b.read(M.flash, 4)).toBe(0x1234ffff)
  b.write(M.flash + 15, 2, 0)
  expect(b.read(SR, 4)).toBe(32)
  b.write(SR, 4, 32)
  b.write(CR, 4, 0x301)
  expect(() => b.write(M.flash, 4, 0)).toThrow(/未实现.*08000044.*08000000.*VPP/)
})

import { expect, it } from 'vitest'
import { board, boardOptions, keyLevel, lcdPort } from '../src/board/jh407'
import { FirmwareImage, parseBin, parseHex } from '../src/firmware/image'

it('固件类名与 DOM Image 分离', () => {
  expect(parseBin(Uint8Array.of(1))).toBeInstanceOf(FirmwareImage)
  expect(parseHex(':020000040800F2\n:0100000001FE\n:00000001FF')).toBeInstanceOf(FirmwareImage)
})

it('LCD 的 RS 为 PF12，对应 CPU bit7', () => {
  expect(board.lcdRS).toBe('PF12')
  expect(board.lcdData).toBe(0x6c000080)
  expect(lcdPort(0x6c000000)).toBe('command')
  expect(lcdPort(0x6c00007e)).toBe('command')
  expect(lcdPort(0x6c000080)).toBe('data')
  expect(lcdPort(0x6c0000fe)).toBe('data')
  expect(lcdPort(0x6c000100)).toBe('command')
  expect(lcdPort(0x6ffffffe)).toBe('data')
  expect(lcdPort(0x68000080)).toBeUndefined()
  expect(lcdPort(0x70000000)).toBeUndefined()
})

it('外部上拉可关闭，内部上拉仍生效', () => {
  const c = boardOptions()
  expect(keyLevel(false, 'none', c)).toBe(1)
  expect(keyLevel(false, 'up', c)).toBe(1)
  expect(keyLevel(false, 'down', c)).toBe(1)
  expect(keyLevel(true, 'up', c)).toBe(0)
  c.externalKeyPullUp = false
  expect(keyLevel(false, 'none', c)).toBe('floating')
  expect(keyLevel(false, 'up', c)).toBe(1)
  expect(keyLevel(false, 'down', c)).toBe(0)
  expect(keyLevel(true, 'none', c)).toBe(0)
  expect(boardOptions().externalKeyPullUp).toBe(true)
})

it('分压阈值、悬空诊断、各板独立配置', () => {
  const c = boardOptions()
  c.internalOhms = 10000
  expect(keyLevel(false, 'down', c, 'PE3')).toBe('indeterminate')
  expect(c.diagnostics.entries[0]?.message).toContain('PE3')
  c.externalOhms = 47000
  expect(keyLevel(false, 'down', c)).toBe(0)
  c.externalKeyPullUp = false
  expect(keyLevel(false, 'none', c)).toBe('floating')
  expect(c.diagnostics.entries[1]?.message).toContain('悬空')
  c.ledActiveLow = false
  c.j11.reverse()
  expect(boardOptions().ledActiveLow).toBe(true)
  expect(boardOptions().j11).not.toEqual(c.j11)
})

it('MWID 只取 BCR 位 5:4，8 位总线使用 A6', () => {
  expect(lcdPort(0x6c000040, 0x1001)).toBe('data')
  expect(lcdPort(0x6c000080, 0x1001)).toBe('command')
  expect(lcdPort(0x6c000040, 0x1011)).toBe('command')
  expect(lcdPort(0x6c000080, 0x1011)).toBe('data')
  expect(() => lcdPort(0x6c000080, 0x21)).toThrow(/MWID/)
})

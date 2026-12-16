import { describe, expect, it } from 'vitest'
import { CAPACITY, parseBin, parseHex } from '../src/firmware/image'

const base = ':020000040800F2'
const eof = ':00000001FF'
const bin = Uint8Array.of(0, 0, 2, 32, 9, 0, 0, 8, 0xfe, 0xe7)

function row(type: number, addr: number, ...data: number[]): string {
  const bytes = [data.length, addr >> 8, addr & 255, type, ...data]
  bytes.push(-bytes.reduce((a, b) => a + b, 0) & 255)
  return ':' + bytes.map((b) => b.toString(16).padStart(2, '0')).join('')
}

describe('固件导入', () => {
  it('支持 00/01/02/04/05，05 不改变数据基址和复位入口', () => {
    const image = parseHex(
      [row(2, 0, 0x12, 0x34), base, row(5, 0, 0xf0, 0, 0, 1), row(0, 0, ...bin), eof].join('\r\n'),
    )
    expect(image.startLinear).toBe(0xf0000001)
    expect(image.vectors()).toEqual({ msp: 0x20020000, pc: 0x08000008 })
    expect(image.count).toBe(10)
    expect(image.bytes[10]).toBe(255)
  })

  it('BIN 拷贝、CCM 栈顶、零地址镜像', () => {
    const data = Uint8Array.of(0, 0, 1, 16, 9, 0, 0, 0, 0xfe, 0xe7)
    const image = parseBin(data)
    data.fill(0)
    expect(image.vectors()).toEqual({ msp: 0x10010000, pc: 8 })
    expect(() => parseBin(new Uint8Array(CAPACITY + 1))).toThrow(/越界/)
    expect(() => parseBin(new Uint8Array())).toThrow(/为空/)
  })

  it('Flash 最后一字节与跨界', () => {
    const last = (n: number[]) => parseHex([row(4, 0, 8, 15), row(0, 65535, ...n), eof].join('\n'))
    expect(last([42]).bytes[CAPACITY - 1]).toBe(42)
    expect(() => last([42, 1])).toThrow(/第 2 行.*0x080FFFFF/)
  })

  it('相同数据允许重复，冲突报地址', () => {
    const load = (n: number) => parseHex([base, row(0, 0, 1), row(0, 0, n), eof].join('\n'))
    expect(load(1).count).toBe(1)
    expect(() => load(2)).toThrow(/冲突.*0x08000000/)
  })

  it.each([
    [':020000040800F3', /校验和/],
    [':030000040800F2', /字节数/],
    [':0Z000001FF', /格式/],
    [base, /缺少 EOF/],
    [eof, /没有数据/],
    [eof + '\n' + base, /EOF 后/],
    [row(3, 0, 0, 0, 0, 0), /不支持/],
    [row(2, 0, 1, 0) + '\n' + row(0, 2, 1), /0x00001002/],
    [row(4, 1, 8, 0), /地址字段/],
    [row(5, 0, 1), /长度/],
  ] as const)('拒绝错误记录 %s', (text, reason) => {
    expect(() => parseHex(text)).toThrow(reason)
  })

  it('检查缺失向量、栈、Thumb 位、空洞', () => {
    expect(() => parseBin(bin.slice(0, 7)).vectors()).toThrow(/不完整/)
    const bad = (i: number, value: number) => {
      const data = bin.slice()
      data[i] = value
      return () => parseBin(data).vectors()
    }
    expect(bad(0, 1)).toThrow(/MSP/)
    expect(bad(4, 8)).toThrow(/Thumb/)
    expect(bad(4, 11)).toThrow(/没有对应/)
  })
})

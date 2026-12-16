import { hex32 } from '../core/contracts'
import { M } from '../core/memory-map'

// RM0090 第 2、3 章。离线镜像与运行中的 Flash 分离。
export const FLASH = M.flash
export const CAPACITY = M.flashSize

export class FirmwareImage {
  readonly bytes = new Uint8Array(CAPACITY).fill(0xff)
  private readonly present = new Uint8Array(CAPACITY)
  startLinear: number | undefined
  count = 0

  put(address: number, data: Uint8Array): void {
    const at = address - FLASH
    if (!Number.isSafeInteger(at) || at < 0 || at + data.length > CAPACITY) {
      throw new Error(`Flash 越界，起点 ${hex32(address)}，长度 ${data.length}`)
    }
    for (let i = 0; i < data.length; i++) {
      const k = at + i
      if (this.present[k] && this.bytes[k] !== data[i]) {
        throw new Error(`重复写入的数据冲突，地址 ${hex32(FLASH + k)}`)
      }
    }
    for (let i = at; i < at + data.length; i++) {
      if (!this.present[i]) this.count++
      this.present[i] = 1
    }
    this.bytes.set(data, at)
  }

  // Flash 启动预检。CPU 复位时仍须通过总线重新读取向量。
  vectors(): { msp: number; pc: number } {
    if (this.present.subarray(0, 8).includes(0)) {
      throw new Error('0x08000000 起的复位向量不完整')
    }
    const view = new DataView(this.bytes.buffer)
    const msp = view.getUint32(0, true)
    const entry = view.getUint32(4, true)
    const ram = msp > M.sram && msp <= M.sram2 + M.sram2Size
    const ccm = msp > M.ccm && msp <= M.ccm + M.ccmSize
    if ((!ram && !ccm) || msp & 3) {
      throw new Error(`初始 MSP 无效 ${hex32(msp)}，请检查栈区或链接地址`)
    }
    if (!(entry & 1)) {
      throw new Error(`Reset_Handler 缺少 Thumb 位 ${hex32(entry)}`)
    }
    const pc = entry - 1
    const offset = pc < CAPACITY ? pc : pc - FLASH
    if (!this.present[offset] || !this.present[offset + 1]) {
      throw new Error(`复位入口 ${hex32(pc)} 没有对应的 Flash 指令`)
    }
    return { msp, pc }
  }
}

export function parseBin(data: Uint8Array): FirmwareImage {
  if (!data.length) throw new Error('BIN 文件为空')
  const image = new FirmwareImage()
  image.put(FLASH, data)
  return image
}

function record(line: string): Uint8Array {
  if (line.length > 521 || !/^:(?:[\da-f]{2}){5,}$/i.test(line)) {
    throw new Error('HEX 格式错误，请检查冒号和十六进制字符')
  }
  const bytes = new Uint8Array((line.length - 1) / 2)
  let sum = 0
  for (let i = 0; i < bytes.length; i++) {
    const byte = parseInt(line.slice(1 + i * 2, 3 + i * 2), 16)
    bytes[i] = byte
    sum += byte
  }
  if (bytes[0] !== bytes.length - 5) throw new Error('HEX 字节数不符')
  if (sum & 255) throw new Error('HEX 校验和错误')
  return bytes
}

export function parseHex(text: string): FirmwareImage {
  const image = new FirmwareImage()
  let base = 0
  let eof = false
  let row = 0
  for (const raw of text.split(/\r\n?|\n/)) {
    row++
    const line = raw.trim()
    if (!line) continue
    try {
      if (eof) throw new Error('EOF 后仍有记录')
      const bytes = record(line)
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
      const addr = view.getUint16(1)
      const type = view.getUint8(3)
      const data = bytes.subarray(4, -1)
      if (type === 0) {
        image.put(base + addr, data)
        continue
      }
      if (addr !== 0) throw new Error('非数据记录的地址字段必须为零')
      if (type === 1 && !data.length) {
        eof = true
      } else if ((type === 2 || type === 4) && data.length === 2) {
        base = view.getUint16(4) * (type === 2 ? 16 : 65536)
      } else if (type === 5 && data.length === 4) {
        const start = view.getUint32(4)
        if (image.startLinear !== undefined && image.startLinear !== start) {
          throw new Error('05 记录的起始地址冲突')
        }
        image.startLinear = start
      } else {
        throw new Error(`不支持的 HEX 类型或长度，类型 0x${type.toString(16)}`)
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(`第 ${row} 行，${reason}`)
    }
  }
  if (!eof) throw new Error('HEX 缺少 EOF')
  if (!image.count) throw new Error('HEX 没有数据')
  return image
}

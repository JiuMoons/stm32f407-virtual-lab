import type { Width } from './contracts'

// 对齐访问直接索引共享缓冲区。非对齐或大端宿主使用显式小端 DataView。
const little = new Uint8Array(Uint16Array.of(1).buffer)[0] === 1

export class TypedMemory {
  readonly bytes: Uint8Array
  private readonly halves: Uint16Array
  private readonly words: Uint32Array
  private readonly view: DataView

  constructor(size: number) {
    this.bytes = new Uint8Array(size)
    const buffer = this.bytes.buffer
    this.halves = new Uint16Array(buffer)
    this.words = new Uint32Array(buffer)
    this.view = new DataView(buffer)
  }

  load(i: number, w: Width) {
    if (w === 1) return this.bytes[i]!
    if (little && !(i & (w - 1))) {
      return w === 2 ? this.halves[i >>> 1]! : this.words[i >>> 2]!
    }
    return w === 2 ? this.view.getUint16(i, true) : this.view.getUint32(i, true)
  }

  access(i: number, w: Width, v?: number) {
    if (v === undefined) return this.load(i, w)
    if (w === 1) this.bytes[i] = v
    else if (little && !(i & (w - 1))) {
      if (w === 2) this.halves[i >>> 1] = v
      else this.words[i >>> 2] = v
    } else if (w === 2) this.view.setUint16(i, v, true)
    else this.view.setUint32(i, v, true)
    return 0
  }
}

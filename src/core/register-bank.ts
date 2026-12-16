import { AccessFault, DebugPort, validAccess } from './contracts'
import type { Core, Peripheral, Register, Width } from './contracts'

export interface Spec extends Register {
  w1c?: number
  w0c?: number
  readClear?: number
  wordOnly?: boolean
  writeOnly?: boolean
}

export const mask = (w: Width) => (w === 4 ? 0xffffffff : (1 << (8 * w)) - 1)

export class RegisterBank extends DebugPort implements Peripheral {
  protected readonly words = new Map<number, number>()
  private readonly specs = new Map<number, Spec>()

  constructor(
    protected readonly cpu: Pick<Core, 'pc' | 'pend'>,
    readonly start: number,
    table: readonly Spec[],
  ) {
    super()
    for (const r of table) {
      if (r.offset % 4 || this.specs.has(r.offset) || (r.w1c ?? 0) & (r.w0c ?? 0)) {
        throw new Error(`寄存器定义冲突 ${r.name}`)
      }
      this.specs.set(r.offset, r)
      this.set(r.offset, r.reset)
    }
  }

  reset() {
    this.invalidPeek = null
    for (const r of this.specs.values()) this.set(r.offset, r.reset)
  }
  tick(_cycles: number) {}
  protected get(o: number) {
    return this.words.get(o)!
  }
  protected set(o: number, v: number) {
    this.words.set(o, v >>> 0)
  }

  private locate(a: number, w: Width, debug: boolean) {
    const r = this.specs.get(a - (a % 4) - this.start)
    if (!validAccess(a, w) || a % w || (r?.wordOnly && w !== 4)) {
      if (debug) return
      throw new AccessFault('BusFault', this.cpu.pc, a, '寄存器宽度或对齐错误')
    }
    if (!r && !debug) {
      throw new AccessFault('未实现', this.cpu.pc, a, '未知寄存器，请核对地址偏移')
    }
    return r
  }

  protected sample(r: Spec): number {
    return r.writeOnly ? 0 : this.get(r.offset)
  }
  protected inspect(a: number, w: Width) {
    const r = this.locate(a, w, true)
    if (r) return ((this.sample(r) >>> (8 * (a % 4))) & mask(w)) >>> 0
  }

  read(a: number, w: Width) {
    const r = this.locate(a, w, false)!
    const shift = 8 * (a % 4)
    const value = this.sample(r)
    const clear = (r.readClear ?? 0) & (mask(w) << shift)
    if (clear) this.set(r.offset, this.get(r.offset) & ~clear)
    this.onRead(r, a, w)
    return ((value >>> shift) & mask(w)) >>> 0
  }

  write(a: number, w: Width, value: number) {
    const r = this.locate(a, w, false)!
    const shift = 8 * (a % 4)
    const lane = mask(w) << shift
    const bits = (value << shift) & lane
    const writable = lane & r.writeMask
    const one = r.w1c ?? 0,
      zero = r.w0c ?? 0
    const normal = writable & ~(one | zero)
    const clear = writable & ((bits & one) | (~bits & zero))
    const next = (this.get(r.offset) & ~(normal | clear)) | (bits & normal)
    this.commit(r, next >>> 0, a, w)
  }

  protected onRead(_r: Spec, _a: number, _w: Width) {}
  protected commit(r: Spec, next: number, _a: number, _w: Width) {
    this.set(r.offset, next)
  }
}

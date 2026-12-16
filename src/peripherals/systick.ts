import { AccessFault, DebugPort } from '../core/contracts'
import { base } from '../core/memory-map'
import type { Core, Peripheral, Register, Width } from '../core/contracts'

// PM0214 §4.5，RM0090 §12.1.2。LOAD 和 VAL 上电未定义，模型取零。
export const STK = base.SysTick
const ENABLE = 1,
  TICKINT = 2,
  CLKSOURCE = 4,
  COUNTFLAG = 1 << 16
const MASK = 0xffffff
export const systickRegisters = [
  {
    name: 'CTRL',
    offset: 0,
    reset: 0,
    writeMask: 7,
    fields: { ENABLE, TICKINT, CLKSOURCE, COUNTFLAG },
  },
  { name: 'LOAD', offset: 4, reset: 0, writeMask: MASK, fields: { RELOAD: MASK } },
  { name: 'VAL', offset: 8, reset: 0, writeMask: MASK, fields: { CURRENT: MASK } },
  {
    name: 'CALIB',
    offset: 12,
    reset: 0x40000000 + 18750,
    writeMask: 0,
    fields: { TENMS: MASK, SKEW: 0x40000000, NOREF: 0x80000000 },
  },
] as const satisfies readonly Register[]

export class SysTick extends DebugPort implements Peripheral {
  private ctrl = 0
  private load = 0
  private val = 0
  private phase = 0

  constructor(private readonly cpu: Pick<Core, 'pc' | 'pend'>) {
    super()
  }

  reset(): void {
    this.invalidPeek = null
    this.ctrl = this.load = this.val = this.phase = 0
  }

  private index(addr: number, size: Width): number {
    if (!Number.isInteger(addr) || size !== 4 || addr & 3) {
      throw new AccessFault('BusFault', this.cpu.pc, addr, 'SysTick 要求对齐的字访问')
    }
    const i = (addr - STK) / 4
    if (!systickRegisters[i]) {
      throw new AccessFault('未实现', this.cpu.pc, addr, '未知 SysTick 寄存器')
    }
    return i
  }

  protected inspect(addr: number, size: Width) {
    const i = (addr - STK) / 4
    if (size === 4 && systickRegisters[i]) return this.sample(i)
  }

  private sample(i: number): number {
    switch (i) {
      case 0:
        return this.ctrl
      case 1:
        return this.load
      case 2:
        return this.val
      default:
        return systickRegisters[3].reset
    }
  }

  read(addr: number, size: Width): number {
    const value = this.sample(this.index(addr, size))
    if (addr === STK) this.ctrl &= ~COUNTFLAG
    return value
  }

  write(addr: number, size: Width, value: number): void {
    const i = this.index(addr, size)
    const bits = value & systickRegisters[i]!.writeMask
    switch (i) {
      case 0:
        if ((this.ctrl ^ bits) & (CLKSOURCE | ENABLE)) this.phase = 0
        this.ctrl = (this.ctrl & COUNTFLAG) | bits
        break
      case 1:
        this.load = bits
        break
      case 2:
        this.val = 0
        this.ctrl &= ~COUNTFLAG
        break
      case 3:
        break // CALIB 只读
    }
  }

  private get divisor(): number {
    return this.ctrl & CLKSOURCE ? 1 : 8
  }

  nextEvent(): number {
    if (!(this.ctrl & ENABLE) || !(this.val || this.load)) return Infinity
    return (this.val || this.load + 1) * this.divisor - this.phase
  }

  tick(cycles: number): void {
    if (!(this.ctrl & ENABLE)) return
    const total = this.phase + cycles
    const clocks = Math.floor(total / this.divisor)
    this.phase = total % this.divisor
    if (clocks === 0) return

    // VAL=0 时下一个时钟装载，1→0 才是计数事件。
    const first = this.val || this.load + 1
    if (clocks < first) {
      this.val = first - clocks
      return
    }
    if (!this.val && !this.load) return
    const rest = (clocks - first) % (this.load + 1)
    this.val = rest ? this.load + 1 - rest : 0
    this.ctrl |= COUNTFLAG
    // NVIC 的挂起状态为一位。调度器不能跨过可响应中断的边界。
    if (this.ctrl & TICKINT) this.cpu.pend(15)
  }
}

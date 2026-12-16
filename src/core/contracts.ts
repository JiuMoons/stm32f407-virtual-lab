export type Width = 1 | 2 | 4
export type Port = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I'
export type Pin = `P${Port}${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15}`

export interface MemoryPort {
  readonly invalidPeek: number | null
  read(addr: number, size: Width): number
  write(addr: number, size: Width, value: number): void
  peek(addr: number, size: Width): number
}

export interface Peripheral extends MemoryPort {
  reset(): void
  tick(cycles: number): void
  nextEvent?(): number
}

export interface Register {
  name: string
  offset: number
  reset: number
  writeMask: number
  fields: Readonly<Record<string, number>>
}

export interface Core {
  readonly pc: number
  reset(): void
  step(): number
  pend(exception: number): void
}

export function hex32(value: number): string {
  return '0x' + (value >>> 0).toString(16).toUpperCase().padStart(8, '0')
}

export class AccessFault extends Error {
  constructor(
    readonly kind: 'BusFault' | 'UsageFault' | 'MemManage' | '未实现',
    readonly pc: number,
    readonly address: number,
    detail: string,
  ) {
    super(`${kind}，PC=${hex32(pc)}，地址=${hex32(address)}，${detail}`)
  }
}

// 调试访问单独译码，undefined 表示无效，0 是有效的寄存器值。
export abstract class DebugPort {
  invalidPeek: number | null = null
  protected abstract inspect(addr: number, size: Width): number | undefined

  peek(addr: number, size: Width): number {
    this.invalidPeek = addr
    try {
      if (!validAccess(addr, size)) return 0
      const value = this.inspect(addr, size)
      if (value === undefined) return 0
      this.invalidPeek = null
      return value >>> 0
    } catch {
      // 隔离外设内部错误，界面通过 invalidPeek 显示无效标记。
      this.invalidPeek = addr
      return 0
    }
  }
}

export function validAccess(a: number, w: Width) {
  return Number.isInteger(a) && a >= 0 && a + w <= 0x100000000 && (w === 1 || w === 2 || w === 4)
}

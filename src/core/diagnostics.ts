import { AccessFault, hex32 } from './contracts'

export interface Entry {
  level: '警告' | '错误'
  pc: number
  address: number
  message: string
  count: number
}

export class Diagnostics {
  readonly entries: Entry[] = []
  private readonly seen = new Map<string, Entry>()

  private record(item: Entry) {
    const key = [item.level, item.pc, item.address, item.message].join('|')
    const old = this.seen.get(key)
    if (old) {
      old.count++
      return
    }
    if (this.entries.length >= 512) {
      const oldest = this.seen.keys().next().value
      if (oldest !== undefined) this.seen.delete(oldest)
      this.entries.shift()
    }
    this.seen.set(key, item)
    this.entries.push(item)
  }

  warn(pc: number, address: number, reason: string) {
    const message = `${reason}，PC=${hex32(pc)}，地址=${hex32(address)}`
    this.record({ level: '警告', pc, address, message, count: 1 })
  }

  fault(error: AccessFault) {
    const { pc, address, message } = error
    this.record({ level: '错误', pc, address, message, count: 1 })
  }

  clear() {
    this.entries.length = 0
    this.seen.clear()
  }
}

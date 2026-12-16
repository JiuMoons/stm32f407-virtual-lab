import { M, base, span, within } from './memory-map'
import type { Device } from './memory-map'

// 4 GiB / 4 KiB，每页一个字节。所有 Bus 实例共享只读路由。
export enum Page {
  Hole,
  Flash,
  Sram,
  Ccm,
  Rom,
  Band,
  Shared,
  Device,
}
const table = new Uint8Array(1 << 20)
function map(start: number, size: number, kind: Page) {
  table.fill(kind, start >>> 12, Math.ceil((start + size) / 4096))
}
map(M.flash, M.flashSize, Page.Flash)
map(M.sram, M.sram1Size + M.sram2Size, Page.Sram)
map(M.ccm, M.ccmSize, Page.Ccm)
map(M.rom, M.romSize, Page.Rom)
map(M.sramAlias, M.aliasSize, Page.Band)
map(M.ioAlias, M.aliasSize, Page.Band)

const devices = Object.keys(base) as Device[]
const shared = new Map<number, Uint8Array>()
// GPIO、ADC 和 PPB 存在同页多个设备。二级表按 16 B 索引，再检查精确边界。
for (const [id, name] of devices.entries()) {
  const start = base[name],
    end = start + span(name)
  const code = Page.Device + id
  if (code > 255) throw new Error('页表设备编号超出容量')
  if (!(start % 4096) && !(end % 4096)) {
    map(start, end - start, code)
    continue
  }
  for (let a = start; a < end; a += 16) {
    const page = a >>> 12
    let slots = shared.get(page)
    if (!slots) {
      slots = new Uint8Array(256)
      shared.set(page, slots)
      table[page] = Page.Shared
    }
    slots[(a >>> 4) & 255] = code
  }
}

export function pageAt(a: number) {
  return table[a >>> 12]!
}
export function deviceAt(a: number, w: number, code: number) {
  if (code === Page.Shared) code = shared.get(a >>> 12)![(a >>> 4) & 255]!
  const name = devices[code - Page.Device]
  if (name && within(a, w, base[name], span(name))) return name
}

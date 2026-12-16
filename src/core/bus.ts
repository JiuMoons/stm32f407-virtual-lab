import { AccessFault, DebugPort, validAccess } from './contracts'
import type { Core, MemoryPort, Peripheral, Width } from './contracts'
import { Diagnostics } from './diagnostics'
import { M, bitBand, gates, within } from './memory-map'
import type { Boot, Device, Gate } from './memory-map'
import { Flash } from '../peripherals/flash'
import { SysTick } from '../peripherals/systick'

import { TypedMemory } from './typed-memory'
import { Page, deviceAt, pageAt } from './pages'

type Master = 'cpu' | 'dma' | 'fetch' | 'debug'
const ramSize = M.sram1Size + M.sram2Size

export class Bus extends DebugPort implements MemoryPort {
  readonly log = new Diagnostics()
  readonly flash: Flash
  readonly systick: SysTick
  private readonly ram = new TypedMemory(ramSize)
  private readonly ccm = new TypedMemory(M.ccmSize)
  private readonly backup = new TypedMemory(M.backupSize)
  private readonly ports = new Map<Device, Peripheral>()
  private rom: TypedMemory | undefined
  boot: Boot = 'flash'
  unalignTrap = false
  backupWritable = false
  // RCC 复位时 CCM 数据 RAM 使能，普通总线外设时钟关闭。
  enableBits: (reg: Gate[0]) => number = (reg) => (reg === 'AHB1ENR' ? 1 << 20 : 0)

  constructor(private readonly cpu: Pick<Core, 'pc' | 'pend'>) {
    super()
    this.flash = new Flash(cpu)
    this.systick = new SysTick(cpu)
    this.attach('FLASH', this.flash)
    this.attach('SysTick', this.systick)
  }

  attach(name: Device, port: Peripheral) {
    if (this.ports.has(name) || name === 'BKPSRAM') throw new Error('重复映射 ' + name)
    this.ports.set(name, port)
  }
  installRom(bytes: Uint8Array) {
    if (bytes.length !== M.romSize) throw new Error('系统 ROM 必须为 30 KiB')
    this.rom = new TypedMemory(M.romSize)
    this.rom.bytes.set(bytes)
  }
  reset(boot0 = false, boot1 = false) {
    this.boot = !boot0 ? 'flash' : boot1 ? 'sram' : 'rom'
    this.unalignTrap = this.backupWritable = false
    this.invalidPeek = null
    for (const p of new Set(this.ports.values())) p.reset()
  }

  protected inspect(a: number, w: Width) {
    return this.route(a, w, 'debug')
  }
  read(a: number, w: Width, master: 'cpu' | 'dma' | 'fetch' = 'cpu') {
    return this.checked(a, w, master)
  }
  write(a: number, w: Width, v: number, master: 'cpu' | 'dma' = 'cpu') {
    this.checked(a, w, master, v)
  }
  private checked(a: number, w: Width, m: Master, v?: number) {
    try {
      return this.route(a, w, m, v)!
    } catch (e) {
      if (!(e instanceof AccessFault)) throw e
      const fault =
        e.address === a
          ? e
          : new AccessFault(e.kind, this.cpu.pc, a, '地址重映射后的访问失败，' + e.message)
      this.log.fault(fault)
      throw fault
    }
  }

  private gate(name: Device): Gate | undefined {
    if (name === 'CAN2' && !(this.enableBits('APB1ENR') & (1 << 25))) return gates.CAN1
    if (name === 'ADC_COMMON') {
      return this.enableBits('APB2ENR') & 0x700 ? undefined : gates.ADC1
    }
    const g = gates[name]
    return g && !(this.enableBits(g[0]) & (1 << g[1])) ? g : undefined
  }

  private port(p: Peripheral, a: number, w: Width, m: Master, v?: number) {
    if (m === 'debug') {
      const result = p.peek(a, w)
      return p.invalidPeek === null ? result : undefined
    }
    if (v === undefined) return p.read(a, w)
    p.write(a, w, v)
    return 0
  }

  private fail(m: Master, addr: number, kind: AccessFault['kind'], why: string) {
    if (m === 'debug') return undefined
    throw new AccessFault(kind, this.cpu.pc, addr, why)
  }

  // RM0090 §2.4，先处理复位别名，再按物理地址分派。
  private route(addr: number, w: Width, m: Master, v?: number): number | undefined {
    const debug = m === 'debug'
    if (!validAccess(addr, w)) return this.fail(m, addr, 'BusFault', '地址或宽度越界')
    let a = addr
    if (a < M.flashSize) {
      const length =
        this.boot === 'sram' ? M.sram1Size : this.boot === 'rom' ? M.romSize : M.flashSize
      if (a + w > length) return this.fail(m, addr, 'BusFault', '越过启动映射范围')
      a += M[this.boot]
    }
    const page = pageAt(a)
    const normal = page >= Page.Flash && page <= Page.Rom
    if (a & (w - 1) && (!normal || this.unalignTrap || m === 'dma' || m === 'fetch')) {
      return this.fail(m, addr, 'UsageFault', '未对齐访问，请检查指针或 CCR.UNALIGN_TRP')
    }
    if (
      m === 'fetch' &&
      page !== Page.Flash &&
      page !== Page.Sram &&
      page !== Page.Rom &&
      !within(a, w, M.ne3, M.bankSize)
    ) {
      return this.fail(m, addr, 'MemManage', '禁止从该区域取指')
    }
    if (page === Page.Flash && a + w <= M.flash + M.flashSize) {
      if (v === undefined) return this.flash.read(a, w)
      this.flash.write(a, w, v)
      return 0
    }
    if (page === Page.Sram && a + w <= M.sram + ramSize) return this.ram.access(a - M.sram, w, v)
    if (page === Page.Ccm && a + w <= M.ccm + M.ccmSize) {
      if (m === 'dma') return this.fail(m, addr, 'BusFault', 'DMA 无法访问 CCM，请使用 SRAM1/2')
      if (!(this.enableBits('AHB1ENR') & (1 << 20))) {
        if (!debug)
          this.log.warn(this.cpu.pc, addr, '外设 CCM 时钟未使能（RCC->AHB1ENR 的第 20 位）')
        return 0
      }
      return this.ccm.access(a - M.ccm, w, v)
    }
    if (within(a, w, M.rom, M.romSize)) {
      if (v !== undefined) return this.fail(m, addr, 'BusFault', '系统 ROM 只读')
      if (!this.rom) return this.fail(m, addr, '未实现', '未加载系统 ROM，请检查 BOOT0')
      return this.rom.access(a - M.rom, w)
    }

    const bit = page === Page.Band && bitBand(a, w)
    if (bit) {
      if (m === 'dma') return this.fail(m, addr, 'BusFault', 'DMA 不经过内核位带映射')
      const old = this.route(bit.target, w, m)
      if (old === undefined) return
      if (v === undefined) return (old >>> bit.shift) & 1
      const next = (old & ~(1 << bit.shift)) | ((v & 1) << bit.shift)
      return this.route(bit.target, w, m, next >>> 0)
    }
    if (m === 'dma' && a >= 0xe0000000)
      return this.fail(m, addr, 'BusFault', 'DMA 不可访问内核私有外设')
    const name = deviceAt(a, w, page)
    if (!name) return this.fail(m, addr, 'BusFault', '地址未映射，请检查指针及外设基址')
    const off = this.gate(name)
    if (off) {
      if (debug) {
        if (name === 'BKPSRAM') return 0
        const p = this.ports.get(name)
        return p && this.port(p, a, w, m) !== undefined ? 0 : undefined
      }
      const label = name === 'NE3' || name === 'NE4' ? 'FSMC' : name
      this.log.warn(
        this.cpu.pc,
        addr,
        `外设 ${label} 时钟未使能（RCC->${off[0]} 的第 ${off[1]} 位）`,
      )
      return 0
    }
    if (name === 'BKPSRAM') {
      if (v !== undefined && !this.backupWritable) {
        this.log.warn(this.cpu.pc, addr, '备份域写保护，请设置 PWR_CR.DBP')
        return 0
      }
      return this.backup.access(a - M.backup, w, v)
    }
    const port = this.ports.get(name)
    if (!port) return this.fail(m, addr, '未实现', name + ' 尚未挂接')
    // NE3 只有 A0..A18 接线，16 位总线共 1 MiB。
    const target = name === 'NE3' ? M.ne3 + ((a - M.ne3) & (M.externalSize - 1)) : a
    return this.port(port, target, w, m, v)
  }
}

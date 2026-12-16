import { TypedMemory } from '../core/typed-memory'
import { AccessFault, validAccess } from '../core/contracts'
import type { Core, Width } from '../core/contracts'
import { M, base, within } from '../core/memory-map'
import { RegisterBank, mask } from '../core/register-bank'
import type { Spec } from '../core/register-bank'
import type { FirmwareImage } from '../firmware/image'

// RM0090 §3.3、§3.6、§3.7、§3.9，F407 单 Bank。
const KEY = 4,
  OPTKEY = 8,
  SR = 12,
  CR = 16,
  OPT = 20
const LOCK = 0x80000000,
  ERRIE = 1 << 25,
  EOPIE = 1 << 24,
  STRT = 1 << 16
const PG = 1,
  SER = 2,
  MER = 4,
  BSY = 1 << 16
const EOP = 1,
  OPERR = 2,
  WRPERR = 16,
  PGAERR = 32,
  PGPERR = 64,
  PGSERR = 128
const options = 0x0fffaaed,
  nWRP = 0x0fff0000
const sectors = [0, 16, 32, 48, 64, 128, 256, 384, 512, 640, 768, 896, 1024].map((k) => k * 1024)
const keys = [0x45670123, 0xcdef89ab]
const optKeys = [0x08192a3b, 0x4c5d6e7f]

export const flashRegisters: Spec[] = [
  {
    name: 'ACR',
    offset: 0,
    reset: 0,
    writeMask: 0x1f07,
    fields: { LATENCY: 7, PRFTEN: 256, ICEN: 512, DCEN: 1024, ICRST: 2048, DCRST: 4096 },
  },
  {
    name: 'KEYR',
    offset: KEY,
    reset: 0,
    writeMask: 0xffffffff,
    wordOnly: true,
    writeOnly: true,
    fields: { KEY: 0xffffffff },
  },
  {
    name: 'OPTKEYR',
    offset: OPTKEY,
    reset: 0,
    writeMask: 0xffffffff,
    wordOnly: true,
    writeOnly: true,
    fields: { OPTKEY: 0xffffffff },
  },
  {
    name: 'SR',
    offset: SR,
    reset: 0,
    writeMask: 0xf3,
    w1c: 0xf3,
    fields: { BSY, PGSERR, PGPERR, PGAERR, WRPERR, OPERR, EOP },
  },
  {
    name: 'CR',
    offset: CR,
    reset: LOCK,
    writeMask: 0x8301037f,
    fields: { LOCK, ERRIE, EOPIE, STRT, PSIZE: 0x300, SNB: 0x78, MER, SER, PG },
  },
  {
    name: 'OPTCR',
    offset: OPT,
    reset: options,
    writeMask: 0x0fffffef,
    fields: { nWRP, RDP: 0xff00, USER: 0xe0, BOR_LEV: 12, OPTSTRT: 2, OPTLOCK: 1 },
  },
]

export class Flash extends RegisterBank {
  private readonly storage = new TypedMemory(M.flashSize)
  private readonly data = this.storage.bytes.fill(255)
  private stage = 0
  private optStage = 0
  private saved = options
  private pending?: () => void
  private remaining = 0
  revision = 0

  constructor(cpu: Pick<Core, 'pc' | 'pend'>) {
    super(cpu, base.FLASH, flashRegisters)
  }
  reset() {
    super.reset()
    this.stage = this.optStage = this.remaining = 0
    delete this.pending
    this.set(OPT, this.saved)
  }
  install(image: FirmwareImage) {
    image.vectors()
    this.reset()
    this.data.set(image.bytes)
    this.revision++
  }
  get latency() {
    return this.get(0) & 7
  }
  nextEvent() {
    return this.remaining || Infinity
  }

  private begin(cycles: number, apply: () => void) {
    this.set(SR, this.get(SR) | BSY)
    this.remaining = cycles
    this.pending = apply
  }
  tick(cycles: number) {
    if (!this.pending) return
    this.remaining = Math.max(0, this.remaining - cycles)
    if (this.remaining) return
    this.pending()
    delete this.pending
    this.revision++
    this.set(CR, this.get(CR) & ~STRT)
    this.set(OPT, this.get(OPT) & ~2)
    const irq = this.get(CR) & EOPIE
    this.set(SR, (this.get(SR) & ~BSY) | (irq ? EOP : 0))
    if (irq) this.cpu.pend(16 + 4)
  }
  private fail(flag: number) {
    const irq = this.get(CR) & ERRIE
    this.set(SR, this.get(SR) | flag | (irq ? OPERR : 0))
    if (!this.pending) this.set(CR, this.get(CR) & ~STRT)
    if (irq) this.cpu.pend(16 + 4)
  }
  private unlock(option: boolean, v: number, a: number) {
    const o = option ? OPT : CR
    const lock = option ? 1 : LOCK
    if (!(this.get(o) & lock)) return
    const field = option ? 'optStage' : 'stage'
    const sequence = option ? optKeys : keys
    if (sequence[this[field]] !== v) {
      this[field] = -1
      throw new AccessFault('BusFault', this.cpu.pc, a, 'Flash 密钥错误，复位后才能重试')
    }
    if (++this[field] === 2) {
      this[field] = 0
      this.set(o, this.get(o) & ~lock)
    }
  }
  protected commit(r: Spec, v: number, a: number, w: Width) {
    const o = r.offset
    if (o === KEY || o === OPTKEY) return this.unlock(o === OPTKEY, v, a)
    if (o !== CR && o !== OPT) return super.commit(r, v, a, w)
    if (this.get(o) & (o === OPT ? 1 : LOCK)) return
    if (this.pending) return this.fail(PGSERR)
    if (o === OPT) {
      if ((v ^ options) & 0xffec) {
        throw new AccessFault('未实现', this.cpu.pc, a, '选项字节仅支持 nWRP 写保护')
      }
      this.set(OPT, v)
      if (v & 2)
        this.begin(32, () => {
          this.saved = (v & ~2) | 1
        })
      return
    }
    this.set(CR, v)
    if (!(v & STRT)) return
    const mode = v & 7,
      sector = (v >>> 3) & 15
    if ((mode !== SER && mode !== MER) || (mode === SER && sector >= 12)) {
      return this.fail(PGSERR)
    }
    const required = mode === MER ? nWRP : 1 << (16 + sector)
    if ((this.saved & required) !== required) return this.fail(WRPERR)
    const from = mode === MER ? 0 : sectors[sector]!
    const end = mode === MER ? M.flashSize : sectors[sector + 1]!
    this.begin((end - from) / 256, () => {
      this.data.fill(255, from, end)
    })
  }

  private load(a: number, w: Width) {
    return this.storage.load(a - M.flash, w)
  }
  protected inspect(a: number, w: Width) {
    if (within(a, w, M.flash, M.flashSize)) return this.load(a, w)
    return super.inspect(a, w)
  }
  read(a: number, w: Width) {
    if (validAccess(a, w) && within(a, w, M.flash, M.flashSize)) return this.load(a, w)
    return super.read(a, w)
  }
  write(a: number, w: Width, v: number) {
    if (!validAccess(a, w) || !within(a, w, M.flash, M.flashSize)) {
      return super.write(a, w, v)
    }
    const cr = this.get(CR)
    if (cr & PG && (cr & 0x300) === 0x300) {
      throw new AccessFault('未实现', this.cpu.pc, a, '64 位编程需要外部 VPP')
    }
    if (this.pending || cr & LOCK || (cr & 7) !== PG) return this.fail(PGSERR)
    if (1 << ((cr >>> 8) & 3) !== w) return this.fail(PGPERR)
    if ((a & 15) + w > 16) return this.fail(PGAERR)
    const i = a - M.flash
    const sector = i < 65536 ? i >>> 14 : 4 + (i >>> 17)
    if (!(this.saved & (1 << (sector + 16)))) return this.fail(WRPERR)
    const value = (v & mask(w)) >>> 0
    if (value & ~this.load(a, w)) return this.fail(PGSERR)
    this.begin(8, () => {
      for (let j = 0; j < w; j++) this.data[i + j] = value >>> (8 * j)
    })
  }
}

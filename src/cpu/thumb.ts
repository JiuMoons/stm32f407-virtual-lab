import { base, Bus, hex32, type Width } from '../index'
const signed = (x: number, n: number) => (x << (32 - n)) >> (32 - n)
const rol = (x: number, n: number) => (x << n) | (x >>> (32 - n))
const unsupported = (): never => {
  throw Error('未实现的 Thumb 指令或寻址方式')
}

// ARMv7-M Thumb 子集。pc 保持当前指令地址直至提交，供总线诊断使用。
export class Thumb {
  fpscr = 0
  readonly bus = new Bus(this)
  readonly r = new Uint32Array(16)
  readonly special = new Uint32Array(32)
  private bank = [0, 0]
  private it = 0
  private next = 0
  n = false
  z = false
  c = false
  v = false
  count = 0
  get pc() {
    return this.r[15]!
  }
  get msp() {
    return this.special[20]! & 2 ? this.bank[0]! : this.r[13]!
  }
  get psp() {
    return this.special[20]! & 2 ? this.r[13]! : this.bank[1]!
  }
  get xpsr() {
    return (
      (0x1000000 |
        (+this.n << 31) |
        (+this.z << 30) |
        (+this.c << 29) |
        (+this.v << 28) |
        ((this.it & 3) << 25) |
        ((this.it & 252) << 8)) >>>
      0
    )
  }
  pend(id: number) {
    throw Error('尚未支持异常入口 ' + id)
  }
  reset() {
    this.bus.reset()
    this.fpscr = 0
    this.special.fill(0)
    this.bank = [0, 0]
    this.it = this.count = 0
    this.n = this.z = this.c = this.v = false
    this.r.fill(0)
    this.r[13] = this.bus.read(0, 4)
    const start = this.bus.read(4, 4)
    if (!(start & 1)) throw Error('复位入口缺少 Thumb 位')
    this.r[15] = start - 1
  }
  private flags(x: number) {
    this.n = (x | 0) < 0
    this.z = (x | 0) === 0
    return x
  }
  private add(a: number, b: number, carry = 0, set = true) {
    const x = (a >>> 0) + (b >>> 0) + carry
    if (set) {
      this.flags(x)
      this.c = x > 0xffffffff
      this.v = ((a ^ x) & (b ^ x)) < 0
    }
    return x
  }
  private shift(x: number, k: number, s: number, set: boolean) {
    if (!s) return x
    if (set)
      this.c = !!(k === 0
        ? s <= 32 && (x >>> (32 - s)) & 1
        : k === 3
          ? (x >>> ((s - 1) & 31)) & 1
          : s > 32
            ? k === 2 && x >>> 31
            : (x >>> (s - 1)) & 1)
    return k === 3
      ? rol(x, -s)
      : k === 2
        ? x >> Math.min(31, s)
        : s >= 32
          ? 0
          : k
            ? x >>> s
            : x << s
  }
  private cond(k: number) {
    const ok = [
      this.z,
      this.c,
      this.n,
      this.v,
      this.c && !this.z,
      this.n === this.v,
      !this.z && this.n === this.v,
      true,
    ][k >> 1]
    return k & 1 ? !ok : ok
  }
  private put(d: number, x: number) {
    if (d === 15) {
      if (!(x & 1)) throw Error('跳转目标缺少 Thumb 位')
      this.next = x - 1
    } else this.r[d] = x
  }
  private multi(b: number, list: number, load: boolean, down = false, wb = true) {
    let a = this.r[b]!
    if (down) for (let i = 0; i < 16; i++) if ((list >> i) & 1) a -= 4
    const start = a
    for (let i = 0; i < 16; i++)
      if ((list >> i) & 1) {
        if (load) this.put(i, this.bus.read(a, 4))
        else this.bus.write(a, 4, this.r[i]!)
        a += 4
      }
    if (wb && !(load && (list >> b) & 1)) this.r[b] = down ? start : a
  }
  private mem(d: number, a: number, w: Width, load: boolean, sign = false) {
    if (load) {
      const x = this.bus.read(a >>> 0, w)
      this.put(d, sign ? signed(x, w * 8) : x)
    } else this.bus.write(a >>> 0, w, this.r[d]!)
  }
  step() {
    const pc = this.pc
    let h = -1,
      l = -1
    try {
      h = this.bus.read(pc, 2, 'fetch')
      if (h >= 0xe800) l = this.bus.read(pc + 2, 2, 'fetch')
      this.next = pc + (l < 0 ? 2 : 4)
      const it = this.it
      if (!it || this.cond(it >> 4)) {
        if (l < 0) this.short(h, !it)
        else this.wide(h, l)
      }
      if (it) this.it = it & 7 ? (it & 224) | ((it << 1) & 31) : 0
      this.bus.systick.tick(1)
      if (this.bus.flash.nextEvent() !== Infinity) this.bus.flash.tick(1)
      this.r[15] = this.next
      this.count++
      return 1
    } catch (e) {
      const code = [h, l]
        .filter((x) => x >= 0)
        .map((x) => hex32(x).slice(-4))
        .join(' ')
      throw Error('PC=' + hex32(pc) + ' 指令 ' + (code || '取指失败') + ' · ' + String(e))
    }
  }
  private short(h: number, s: boolean) {
    const r = this.r,
      d = h & 7,
      b = (h >> 3) & 7,
      t = (h >> 8) & 7,
      i = h & 255,
      a = r[d]!,
      x = r[b]!,
      k = (h >> 6) & 15
    if (h < 0x1800) {
      const kind = h >> 11,
        y = this.shift(x, kind, (h >> 6) & 31 || (kind ? 32 : 0), s)
      r[d] = s ? this.flags(y) : y
    } else if (h < 0x2000) {
      const y = h & 1024 ? k & 7 : r[k & 7]!
      r[d] = h & 512 ? this.add(x, ~y, 1, s) : this.add(x, y, 0, s)
    } else if (h < 0x3800) {
      if (h < 0x2800) r[t] = s ? this.flags(i) : i
      else if (h < 0x3000) this.add(r[t]!, ~i, 1)
      else r[t] = this.add(r[t]!, i, 0, s)
    } else if (h < 0x4000) r[t] = this.add(r[t]!, ~i, 1, s)
    else if (h < 0x4400) {
      let y: number
      switch (k) {
        case 0:
          y = a & x
          break
        case 1:
          y = a ^ x
          break
        case 2:
        case 3:
        case 4:
        case 7:
          y = this.shift(a, k === 7 ? 3 : k - 2, x & 255, s)
          break
        case 5:
          y = this.add(a, x, +this.c, s)
          break
        case 6:
          y = this.add(a, ~x, +this.c, s)
          break
        case 8:
          this.flags(a & x)
          return
        case 9:
          y = this.add(0, ~x, 1, s)
          break
        case 10:
          this.add(a, ~x, 1)
          return
        case 11:
          this.add(a, x)
          return
        case 12:
          y = a | x
          break
        case 13:
          y = Math.imul(a, x)
          break
        case 14:
          y = a & ~x
          break
        default:
          y = ~x
      }
      r[d] = s ? this.flags(y) : y
    } else if (h < 0x4800) {
      const dst = d | ((h >> 4) & 8),
        src = (h >> 3) & 15,
        y = src === 15 ? this.pc + 4 : r[src]!
      if (t === 4) this.put(dst, r[dst]! + y)
      if (t === 5) this.add(r[dst]!, ~y, 1)
      if (t === 6) this.put(dst, y)
      if (t === 7) {
        if (h & 128) r[14] = this.next | 1
        this.put(15, y)
      }
    } else if (h < 0x5000) this.mem(t, ((this.pc + 4) & ~3) + i * 4, 4, true)
    else if (h < 0x6000) {
      const op = t
      this.mem(
        d,
        x + r[k & 7]!,
        op === 0 || op === 4 ? 4 : op === 1 || op === 5 || op === 7 ? 2 : 1,
        op >= 3,
        op === 3 || op === 7,
      )
    } else if (h < 0x9000) {
      const w = h >= 0x8000 ? 2 : h & 4096 ? 1 : 4
      this.mem(d, x + ((h >> 6) & 31) * w, w, !!(h & 2048))
    } else if (h < 0xa000) this.mem(t, r[13]! + 4 * i, 4, !!(h & 2048))
    else if (h < 0xb000) r[t] = (h & 2048 ? r[13]! : (this.pc + 4) & ~3) + i * 4
    else if (h < 0xb100) r[13] = r[13]! + (i & 127) * (i & 128 ? -4 : 4)
    else if ((h & 0xf500) === 0xb100) {
      if (!!a === !!(h & 2048)) this.next = this.pc + 4 + ((h >> 3) & 31) * 2 + ((h >> 9) & 1) * 64
    } else if ((h & 0xff00) === 0xb200)
      r[d] = [signed(x, 16), signed(x, 8), x & 65535, x & 255][k & 3]!
    else if ((h & 0xf600) === 0xb400) {
      const pop = !!(h & 2048)
      this.multi(13, i | (h & 256 ? 1 << (pop ? 15 : 14) : 0), pop, !pop)
    } else if ((h & 0xffef) === 0xb662) this.special[16] = (h >> 4) & 1
    else if ((h & 0xff00) === 0xbf00) {
      if (i & 15) this.it = i
      else if (i) unsupported()
    } else if (h >= 0xc000 && h < 0xd000) this.multi(t, i, !!(h & 2048))
    else if (h >= 0xd000 && h < 0xde00) {
      if (this.cond((h >> 8) & 15)) this.next = this.pc + 4 + signed(i, 8) * 2
    } else if (h >= 0xe000) this.next = this.pc + 4 + signed(h, 11) * 2
    else unsupported()
  }
  private wide(h: number, l: number) {
    const r = this.r,
      b = h & 15,
      d = (l >> 8) & 15,
      t = l >> 12,
      m = l & 15,
      x = r[b]!,
      y = r[m]!
    const imm = ((h & 1024) << 1) | (((l >> 12) & 7) << 8) | (l & 255)
    const amount = ((l >> 12) & 7) * 4 + ((l >> 6) & 3)
    // ARMv7-M ADDW/SUBW T4: i:imm3:imm8 是无符号常量，不做 ThumbExpandImm。
    // Rn=PC 对应 ADR.W，流水线 PC 先加 4 再向下对齐。
    const plain = h & 0xfbf0
    if (!(l & 0x8000) && (plain === 0xf200 || plain === 0xf2a0)) {
      if (d === 15) unsupported()
      const origin = b === 15 ? (this.pc + 4) & ~3 : x
      r[d] = plain === 0xf200 ? origin + imm : origin - imm
      return
    }
    // PM0214 §4.6: CP10/CP11 权限必须一致。FPSCR 保留位读零。
    if (h === 0xeee1 && (l & 0x0fff) === 0x0a10) {
      if (t === 13 || t === 15) unsupported()
      const cp = (this.bus.read(base.SCB + 0x88, 4) >>> 20) & 15
      if (cp !== 15 && !(cp === 5 && !(this.special[20]! & 1))) {
        throw Error('UsageFault NOCP：CPACR 未授权 CP10/CP11')
      }
      this.fpscr = (r[t]! & 0xf7c0009f) >>> 0
      return
    }
    if (h === 0xf3af && l === 0x8000) return
    if (h === 0xf3bf && [0x8f4f, 0x8f5f, 0x8f6f].includes(l)) return
    if (h === 0xf3ef || (h & 0xfff0) === 0xf380) {
      const id = l & 255
      if (![0, 1, 2, 3, 5, 6, 7, 8, 9, 16, 17, 19, 20].includes(id)) unsupported()
      if (h === 0xf3ef)
        r[d] =
          id === 8
            ? this.msp
            : id === 9
              ? this.psp
              : id < 8
                ? this.xpsr & ((id & 4 ? 0 : 0xf8000000) | (id & 2 ? 0x1000000 : 0))
                : this.special[id]!
      else if (id === 8 || id === 9) {
        this.bank[id - 8] = x & ~3
        if (((this.special[20]! >> 1) & 1) === id - 8) r[13] = x & ~3
      } else if (id === 20) {
        this.bank[(this.special[20]! >> 1) & 1] = r[13]!
        this.special[id] = x & 3
        r[13] = this.bank[(x >> 1) & 1]!
      } else if (id >= 16) this.special[id] = x
      else unsupported()
      return
    }
    if ((h & 0xf800) === 0xf000 && l & 0x8000) {
      const s = (h >> 10) & 1,
        j = (l >> 13) & 1,
        k = (l >> 11) & 1
      if (l & 4096) {
        if (l & 0x4000) r[14] = this.next | 1
        this.next =
          this.pc +
          4 +
          signed(
            (s << 24) |
              ((~(s ^ j) & 1) << 23) |
              ((~(s ^ k) & 1) << 22) |
              ((h & 1023) << 12) |
              ((l & 2047) << 1),
            25,
          )
      } else if (!(l & 0x4000) && ((h >> 6) & 15) < 14) {
        if (this.cond((h >> 6) & 15))
          this.next =
            this.pc +
            4 +
            signed((s << 20) | (k << 19) | (j << 18) | ((h & 63) << 12) | ((l & 2047) << 1), 21)
      } else unsupported()
      return
    }
    if ((h & 0xfbf0) === 0xf240 || (h & 0xfbf0) === 0xf2c0) {
      const z = (b << 12) | imm
      r[d] = h & 128 ? (r[d]! & 65535) | (z << 16) : z
    } else if ((h & 0xfff0) === 0xf3c0) r[d] = (x >>> amount) & (0xffffffff >>> (31 - (l & 31)))
    else if ((h & 0xff00) === 0xf800) {
      const size = (h >> 5) & 3
      if (size === 3 || (!(h & 16) && (b === 15 || t === 15)) || (size !== 2 && t === 15))
        unsupported()
      const w = (1 << size) as Width
      let addr = x,
        post: number | undefined
      if (b === 15) addr = ((this.pc + 4) & ~3) + (l & 4095) * (h & 128 ? 1 : -1)
      else if (h & 128) addr += l & 4095
      else if (l & 2048) {
        const updated = x + (l & 255) * (l & 512 ? 1 : -1)
        if (l & 1024) addr = updated
        if (l & 256) post = updated
      } else addr += y << ((l >> 4) & 3)
      this.mem(t, addr, w, !!(h & 16))
      if (post !== undefined) r[b] = post
    } else if ((h & 0xffc0) === 0xe880 || (h & 0xffc0) === 0xe900)
      this.multi(b, l, !!(h & 16), !!(h & 256), !!(h & 32))
    else if ((h & 0xfe00) === 0xea00 || (h & 0xfa00) === 0xf000) {
      const op = (h >> 5) & 15,
        set = !!(h & 16)
      let z = imm & 255,
        carry = this.c
      if ((h & 0xfe00) === 0xea00) {
        const kind = (l >> 4) & 3
        if (!amount && kind === 3) unsupported()
        z = this.shift(y, kind, amount || (kind ? 32 : 0), set && op < 8)
        carry = this.c
      } else if (imm >= 1024) {
        z = rol(z | 128, -(imm >> 7))
        carry = z < 0
      } else z *= [1, 65537, 0x1000100, 0x1010101][imm >> 8]!
      let result: number
      switch (op) {
        case 0:
          result = x & z
          break
        case 1:
          result = x & ~z
          break
        case 2:
          result = b === 15 ? z : x | z
          break
        case 3:
          result = b === 15 ? ~z : x | ~z
          break
        case 4:
          result = x ^ z
          break
        case 8:
          result = this.add(x, z, 0, set)
          break
        case 13:
          result = this.add(x, ~z, 1, set)
          break
        case 14:
          result = this.add(z, ~x, 1, set)
          break
        default:
          return unsupported()
      }
      if (set && op < 8) {
        this.flags(result)
        this.c = carry
      }
      if (d !== 15 || !set) this.put(d, result)
    } else unsupported()
  }
}

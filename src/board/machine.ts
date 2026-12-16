import { Thumb } from '../cpu/thumb'
import {
  base,
  boardOptions,
  keyLevel,
  nets,
  RegisterBank,
  type Spec,
  type Width,
  type Gate,
  type Port,
} from '../index'
function reg(name: string, offset: number, reset = 0, writeMask = 0xffffffff): Spec {
  return { name, offset, reset, writeMask, fields: {} }
}
const enr: Record<Gate[0], number> = {
  AHB1ENR: 48,
  AHB2ENR: 52,
  AHB3ENR: 56,
  APB1ENR: 64,
  APB2ENR: 68,
}
class RCC extends RegisterBank {
  constructor(cpu: Thumb) {
    super(cpu, base.RCC, [
      reg('CR', 0, 0x83),
      reg('PLLCFGR', 4, 0x24003010),
      reg('CFGR', 8),
      reg('CIR', 12),
      ...Object.entries(enr).map(([name, o]) => reg(name, o, o === 48 ? 1 << 20 : 0)),
    ])
  }
  enabled(name: Gate[0]) {
    return this.get(enr[name])
  }
  protected commit(r: Spec, v: number, a: number, w: Width) {
    // RM0090 §7，振荡器立即就绪。
    if (!r.offset) v = (v & ~0x0a020002) | ((v & 0x05010001) << 1)
    if (r.offset === 8) v = (v & ~12) | ((v & 3) << 2)
    super.commit(r, v, a, w)
  }
}
export const gpioNames = [
  'MODER',
  'OTYPER',
  'OSPEEDR',
  'PUPDR',
  'IDR',
  'ODR',
  'BSRR',
  'LCKR',
  'AFRL',
  'AFRH',
]
class GPIO extends RegisterBank {
  constructor(
    private machine: Machine,
    private port: Port,
  ) {
    super(
      machine.cpu,
      base[`GPIO${port}`],
      gpioNames.flatMap((n, i) => {
        if (i === 7) return []
        const reset =
          port === 'A'
            ? [0xa8000000, 0, 0x0c000000, 0x64000000]
            : port === 'B'
              ? [0x280, 0, 0xc0, 0x100]
              : []
        return [
          {
            ...reg(n, i * 4, reset[i], i === 4 ? 0 : i === 1 || i === 5 ? 65535 : 0xffffffff),
            writeOnly: i === 6,
          },
        ]
      }),
    )
  }
  protected commit(r: Spec, v: number, a: number, w: Width) {
    if (r.offset === 24) this.set(20, ((this.get(20) & ~(v >>> 16)) | v) & 65535)
    else super.commit(r, v, a, w)
  }
  output(i: number) {
    return ((this.get(0) >> (i * 2)) & 3) === 1
  }
  protected sample(r: Spec) {
    if (r.offset !== 16) return super.sample(r)
    let value = 0
    for (let i = 0; i < 16; i++) {
      const pull = (this.get(12) >> (2 * i)) & 3
      let high = pull === 1
      if (this.output(i)) {
        const level = !!(this.get(20) & (1 << i))
        if (!level || !(this.get(4) & (1 << i))) high = level
      } else if (this.port === 'E' && i >= 2 && i <= 4) {
        const idx = 4 - i
        high =
          keyLevel(
            !!this.machine.keys[idx],
            pull === 1 ? 'up' : pull === 2 ? 'down' : 'none',
            this.machine.options,
            nets.sw[idx]!,
          ) === 1
      }
      if (high) value |= 1 << i
    }
    return value
  }
}
export class Machine {
  cpu = new Thumb()
  options = boardOptions()
  keys = [false, false, false]
  f = new GPIO(this, 'F')
  constructor() {
    const { cpu } = this,
      b = cpu.bus,
      rcc = new RCC(cpu)
    b.attach('RCC', rcc)
    b.enableBits = (name) => rcc.enabled(name)
    for (const p of 'ABCDEFGHI' as Iterable<Port>)
      b.attach(`GPIO${p}`, p === 'F' ? this.f : new GPIO(this, p))
    b.attach(
      'SCB',
      new RegisterBank(cpu, base.SCB, [
        reg('CPUID', 0, 0x410fc241, 0),
        reg('VTOR', 8, 0, 0xffffff80),
        reg('CCR', 20, 0x200),
        reg('CPACR', 136, 0, 0x00f00000),
      ]),
    )
    b.attach('PWR', new RegisterBank(cpu, base.PWR, [reg('CR', 0, 0x4000), reg('CSR', 4, 0x4000)]))
  }
  leds() {
    const odr = this.f.peek(base.GPIOF + 20, 4)
    return nets.led.map((pin) => {
      const i = Number(pin.slice(2))
      return this.f.output(i) && !!(odr & (1 << i)) !== this.options.ledActiveLow
    })
  }
}

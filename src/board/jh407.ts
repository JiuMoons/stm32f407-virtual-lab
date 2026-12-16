import { Diagnostics } from '../core/diagnostics'
import type { Pin } from '../core/contracts'
import { M, within } from '../core/memory-map'

// J11 针脚顺序待用户对照原理图确认

export const J11 = [
  '3.3V',
  '3.3V',
  'GND',
  'GND',
  'PB12',
  'PB13',
  'PA0',
  'PA3',
  'PC2',
  'PA6',
  'PA4',
  'PA8',
  'PG15',
  'PD7',
  'PD6',
  'PA15',
] as const satisfies readonly (Pin | '3.3V' | 'GND')[]

export const nets = {
  led: ['PF8', 'PF9', 'PF10'],
  sw: ['PE4', 'PE3', 'PE2'],
  boot1: 'PB2',
  debug: { swdio: 'PA13', swclk: 'PA14', tdi: 'PA15', tdo: 'PB3', ntrst: 'PB4' },
  usart1: { tx: 'PA9', rx: 'PA10' },
  usart3: { tx: 'PB10', rx: 'PB11', wifi: ['PF6', 'PF7'] },
  usart6: { tx: 'PC6', rx: 'PC7', de: 'PC3' },
  can1: { rx: 'PB8', tx: 'PB9' },
  i2c1: { scl: 'PB6', sda: 'PB7' },
  spi1: { sck: 'PB3', miso: 'PB4', mosi: 'PB5', flashCS: 'PB14' },
  nrf: { ce: 'PG6', csn: 'PG7', irq: 'PG8' },
  dht11: 'PA5',
  fsmc: {
    data: [
      'PD14',
      'PD15',
      'PD0',
      'PD1',
      'PE7',
      'PE8',
      'PE9',
      'PE10',
      'PE11',
      'PE12',
      'PE13',
      'PE14',
      'PE15',
      'PD8',
      'PD9',
      'PD10',
    ],
    address: [
      'PF0',
      'PF1',
      'PF2',
      'PF3',
      'PF4',
      'PF5',
      'PF12',
      'PF13',
      'PF14',
      'PF15',
      'PG0',
      'PG1',
      'PG2',
      'PG3',
      'PG4',
      'PG5',
      'PD11',
      'PD12',
      'PD13',
    ],
    noe: 'PD4',
    nwe: 'PD5',
    ne3: 'PG10',
    ne4: 'PG12',
    nbl: ['PE0', 'PE1'],
  },
  lcdReset: 'PC0',
  touch: { sck: 'PB0', cs: 'PC13', mosi: 'PF11', miso: 'PB2', irq: 'PB1' },
  eth: {
    mdio: 'PA2',
    mdc: 'PC1',
    refClk: 'PA1',
    crsDv: 'PA7',
    rx: ['PC4', 'PC5'],
    txen: 'PG11',
    tx: ['PG13', 'PG14'],
    reset: 'PD3',
  },
  sdio: { data: ['PC8', 'PC9', 'PC10', 'PC11'], clk: 'PC12', cmd: 'PD2' },
  usb: { dm: 'PA11', dp: 'PA12' },
  dcmi: {
    hsync: 'PA4',
    pixclk: 'PA6',
    xclk: 'PA8',
    scl: 'PD6',
    sda: 'PD7',
    d6: 'PE5',
    d7: 'PE6',
    pwdn: 'PG9',
    reset: 'PG15',
  },
  i2s: { lrck: 'PB12', sclk: 'PB13', sdout: 'PC2' },
} as const satisfies Record<string, Pin | readonly Pin[] | Record<string, Pin | readonly Pin[]>>

export const board = {
  model: '407ZGT6-JH-V01',
  hseHz: 8_000_000,
  lseHz: 32_768,
  ledActiveLow: true,
  keyPullUpOhms: 10_000,
  boot0PullDownOhms: 10_000,
  i2cPullUpOhms: 4700,
  eepromAddress: 0x50,
  canTerminationOhms: 120,
  lcdRS: nets.fsmc.address[6],
  lcdCommand: M.ne4,
  lcdData: 0x6c000080,
} as const

// RM0090 FSMC_BCR4.MWID[5:4]，传入整个 BCR4 值。
export function lcdPort(addr: number, bcr4 = 0x10) {
  if (!Number.isInteger(addr) || !within(addr, 1, M.ne4, M.bankSize)) return
  const width = (bcr4 >>> 4) & 3
  if (width > 1) throw new RangeError('LCD 不支持 MWID=' + width + '，地址 0x' + addr.toString(16))
  return addr & (1 << (6 + width)) ? 'data' : 'command'
}

// 排针顺序、LED 极性和外部上拉均为待用户确认的假设。
export function boardOptions() {
  return {
    j11: Array.from(J11),
    externalKeyPullUp: true,
    externalOhms: Number(board.keyPullUpOhms),
    internalOhms: 40000,
    ledActiveLow: Boolean(board.ledActiveLow),
    diagnostics: new Diagnostics(),
  }
}
export type BoardOptions = ReturnType<typeof boardOptions>

export function keyLevel(
  pressed: boolean,
  pull: 'none' | 'up' | 'down',
  config: BoardOptions,
  pin: (typeof nets.sw)[number] = 'PE4',
): 0 | 1 | 'floating' | 'indeterminate' {
  if (pressed) return 0
  const { externalKeyPullUp, externalOhms, internalOhms, diagnostics } = config
  if (pull === 'up') return 1
  if (pull === 'none') {
    if (externalKeyPullUp) return 1
    diagnostics.warn(0, 0, pin + ' 按键输入悬空，请开启上拉')
    return 'floating'
  }
  if (!externalKeyPullUp) return 0
  // Vpin/VDD = Rdown/(Rup+Rdown)，按 0.3/0.7 保守阈值判断。
  const ratio = internalOhms / (externalOhms + internalOhms)
  if (externalOhms > 0 && internalOhms > 0 && Number.isFinite(externalOhms + internalOhms)) {
    if (ratio >= 0.7) return 1
    if (ratio <= 0.3) return 0
  }
  diagnostics.warn(0, 0, pin + ' 分压无法确定逻辑电平，请检查上下拉电阻')
  return 'indeterminate'
}

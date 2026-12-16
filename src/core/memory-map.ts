// RM0090 第 2、3、7 章，限 STM32F407ZG。范围使用左闭右开区间。
export const M = {
  flash: 0x08000000,
  flashSize: 0x100000,
  ccm: 0x10000000,
  ccmSize: 0x10000,
  rom: 0x1fff0000,
  romSize: 0x7800,
  sram: 0x20000000,
  sram1Size: 0x1c000,
  sram2: 0x2001c000,
  sram2Size: 0x4000,
  backup: 0x40024000,
  backupSize: 0x1000,
  sramAlias: 0x22000000,
  ioAlias: 0x42000000,
  aliasSize: 0x2000000,
  ne3: 0x68000000,
  externalSize: 0x100000,
  ne4: 0x6c000000,
  bankSize: 0x4000000,
} as const

export const base = {
  TIM2: 0x40000000,
  TIM3: 0x40000400,
  TIM4: 0x40000800,
  TIM5: 0x40000c00,
  TIM6: 0x40001000,
  TIM7: 0x40001400,
  TIM12: 0x40001800,
  TIM13: 0x40001c00,
  TIM14: 0x40002000,
  RTC: 0x40002800,
  WWDG: 0x40002c00,
  IWDG: 0x40003000,
  I2S2ext: 0x40003400,
  SPI2: 0x40003800,
  SPI3: 0x40003c00,
  I2S3ext: 0x40004000,
  USART2: 0x40004400,
  USART3: 0x40004800,
  UART4: 0x40004c00,
  UART5: 0x40005000,
  I2C1: 0x40005400,
  I2C2: 0x40005800,
  I2C3: 0x40005c00,
  CAN1: 0x40006400,
  CAN2: 0x40006800,
  PWR: 0x40007000,
  DAC: 0x40007400,
  TIM1: 0x40010000,
  TIM8: 0x40010400,
  USART1: 0x40011000,
  USART6: 0x40011400,
  ADC1: 0x40012000,
  ADC2: 0x40012100,
  ADC3: 0x40012200,
  ADC_COMMON: 0x40012300,
  SDIO: 0x40012c00,
  SPI1: 0x40013000,
  SYSCFG: 0x40013800,
  EXTI: 0x40013c00,
  TIM9: 0x40014000,
  TIM10: 0x40014400,
  TIM11: 0x40014800,
  GPIOA: 0x40020000,
  GPIOB: 0x40020400,
  GPIOC: 0x40020800,
  GPIOD: 0x40020c00,
  GPIOE: 0x40021000,
  GPIOF: 0x40021400,
  GPIOG: 0x40021800,
  GPIOH: 0x40021c00,
  GPIOI: 0x40022000,
  CRC: 0x40023000,
  RCC: 0x40023800,
  FLASH: 0x40023c00,
  BKPSRAM: M.backup,
  DMA1: 0x40026000,
  DMA2: 0x40026400,
  ETH: 0x40028000,
  OTG_HS: 0x40040000,
  OTG_FS: 0x50000000,
  DCMI: 0x50050000,
  RNG: 0x50060800,
  NE3: M.ne3,
  NE4: M.ne4,
  FSMC: 0xa0000000,
  SysTick: 0xe000e010,
  NVIC: 0xe000e100,
  SCB: 0xe000ed00,
  STIR: 0xe000ef00,
  FPU: 0xe000ef30,
  DBGMCU: 0xe0042000,
} as const

export type Device = keyof typeof base
export type Boot = 'flash' | 'sram' | 'rom'
export type Gate = readonly ['AHB1ENR' | 'AHB2ENR' | 'AHB3ENR' | 'APB1ENR' | 'APB2ENR', number]

export const gates: Partial<Record<Device, Gate>> = {}
function group(reg: Gate[0], first: number, ...devices: Device[]) {
  devices.forEach((name, i) => {
    gates[name] = [reg, first + i]
  })
}
group('AHB1ENR', 0, 'GPIOA', 'GPIOB', 'GPIOC', 'GPIOD', 'GPIOE', 'GPIOF', 'GPIOG', 'GPIOH', 'GPIOI')
group('AHB1ENR', 12, 'CRC')
group('AHB1ENR', 18, 'BKPSRAM')
group('AHB1ENR', 21, 'DMA1', 'DMA2')
group('AHB1ENR', 25, 'ETH')
group('AHB1ENR', 29, 'OTG_HS')
group('AHB2ENR', 0, 'DCMI')
group('AHB2ENR', 6, 'RNG', 'OTG_FS')
group('AHB3ENR', 0, 'FSMC')
group('AHB3ENR', 0, 'NE3')
group('AHB3ENR', 0, 'NE4')
group('APB1ENR', 0, 'TIM2', 'TIM3', 'TIM4', 'TIM5', 'TIM6', 'TIM7', 'TIM12', 'TIM13', 'TIM14')
group('APB1ENR', 11, 'WWDG')
group('APB1ENR', 14, 'SPI2', 'SPI3')
group('APB1ENR', 14, 'I2S2ext', 'I2S3ext')
group('APB1ENR', 17, 'USART2', 'USART3', 'UART4', 'UART5', 'I2C1', 'I2C2', 'I2C3')
group('APB1ENR', 25, 'CAN1', 'CAN2')
group('APB1ENR', 28, 'PWR', 'DAC')
group('APB2ENR', 0, 'TIM1', 'TIM8')
group('APB2ENR', 4, 'USART1', 'USART6')
group('APB2ENR', 8, 'ADC1', 'ADC2', 'ADC3', 'SDIO', 'SPI1')
group('APB2ENR', 14, 'SYSCFG')
group('APB2ENR', 16, 'TIM9', 'TIM10', 'TIM11')

const spans: Partial<Record<Device, number>> = {
  ADC1: 256,
  ADC2: 256,
  ADC3: 256,
  ADC_COMMON: 256,
  BKPSRAM: M.backupSize,
  ETH: 0x1400,
  OTG_HS: 0x40000,
  OTG_FS: 0x40000,
  NE3: M.bankSize,
  NE4: M.bankSize,
  SysTick: 16,
  NVIC: 0xc00,
  SCB: 0x100,
  STIR: 4,
  FPU: 16,
}
export function span(name: Device) {
  return spans[name] ?? 0x400
}

export function within(a: number, width: number, start: number, length: number) {
  return a >= start && a + width <= start + length
}

// PM0214 §2.2.5，目标传输宽度与源访问相同。
export function bitBand(a: number, width: 1 | 2 | 4) {
  let offset: number, start: number
  if (within(a, width, M.sramAlias, M.aliasSize)) {
    offset = a - M.sramAlias
    start = M.sram
  } else if (within(a, width, M.ioAlias, M.aliasSize)) {
    offset = a - M.ioAlias
    start = 0x40000000
  } else return
  const bit = offset >>> 2
  return { target: start + ((bit >>> 3) & -width), shift: bit % (width * 8) }
}

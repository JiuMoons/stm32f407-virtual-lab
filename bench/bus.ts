import { Bus, M, parseBin } from '../src/index'

const bus = new Bus({
  pc: M.flash,
  pend() {
    throw new Error('意外中断')
  },
})
const data = new Uint8Array(65536)
for (let i = 0; i < data.length; i++) data[i] = (i * 31) >>> 3
data.set([0, 0, 2, 32, 9, 0, 0, 8])
bus.flash.install(parseBin(data))
const count = 2_000_000

function measure(label: string, run: () => number) {
  run()
  const samples: number[] = []
  let checksum = 0
  for (let i = 0; i < 5; i++) {
    const start = performance.now()
    checksum ^= run()
    samples.push(performance.now() - start)
  }
  const median = samples.sort((a, b) => a - b)[2]!
  console.log(label, (count / median / 1000).toFixed(2), 'Mops/s', 'checksum', checksum >>> 0)
}

measure('Flash fetch16', () => {
  let sum = 0
  for (let i = 0; i < count; i++)
    sum = (sum + bus.read(M.flash + ((i * 2) & 65535), 2, 'fetch')) | 0
  return sum
})
for (const [label, start] of [
  ['SRAM', M.sram],
  ['CCM', M.ccm],
] as const) {
  measure(label + ' write32', () => {
    for (let i = 0; i < count; i++) bus.write(start + ((i * 4) & 65535), 4, i)
    return bus.read(start + (((count - 1) * 4) & 65535), 4)
  })
  measure(label + ' read32', () => {
    let sum = 0
    for (let i = 0; i < count; i++) sum = (sum + bus.read(start + ((i * 4) & 65535), 4)) | 0
    return sum
  })
}

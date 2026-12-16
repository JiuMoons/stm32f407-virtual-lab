import { Machine, gpioNames } from './board/machine'
import { base, hex32, parseBin, parseHex } from './index'

const m = new Machine(),
  c = m.cpu,
  b = c.bus
let running = false,
  loaded = false,
  error = '',
  speed = 3,
  timer = 0,
  last = 0
function snapshot() {
  const gpio = [base.GPIOE, base.GPIOF].map((a) =>
    gpioNames.map((_, i) => {
      const x = b.peek(a + i * 4, 4)
      return b.invalidPeek === null ? x : null
    }),
  )
  const h = b.peek(c.pc, 2)
  let code = b.invalidPeek === null ? hex32(h).slice(-4) : '—'
  if (h >= 0xe800) {
    const l = b.peek(c.pc + 2, 2)
    code += ' ' + (b.invalidPeek === null ? hex32(l).slice(-4) : '—')
  }
  const logs = [...b.log.entries, ...m.options.diagnostics.entries]
    .slice(-12)
    .map((e) => e.message + ' ×' + e.count)
  return {
    running,
    loaded,
    error,
    logs,
    code,
    gpio,
    leds: m.leds(),
    count: c.count,
    regs: [...c.r, c.msp, c.psp, c.xpsr],
  }
}
export type Snapshot = ReturnType<typeof snapshot>
function send() {
  postMessage(snapshot())
  last = performance.now()
}
function stop() {
  clearTimeout(timer)
  running = false
}
function fail(e: unknown) {
  stop()
  error = String(e)
  send()
}
function loop() {
  if (!running) return
  try {
    const start = performance.now()
    do {
      for (let j = 0; j < 500; j++) c.step()
    } while (performance.now() - start < speed * 2)
    if (performance.now() - last >= 55) send()
    timer = self.setTimeout(loop, [0, 80, 20, 4, 0][speed])
  } catch (e) {
    fail(e)
  }
}
self.onmessage = ({ data: { cmd, value } }) => {
  try {
    if (cmd === 'speed') speed = value
    if (cmd === 'key') m.keys[value.index] = value.down
    if (cmd === 'options') Object.assign(m.options, value)
    if (cmd === 'pause') stop()
    if (cmd === 'load') {
      stop()
      loaded = false
      const image = typeof value === 'string' ? parseHex(value) : parseBin(new Uint8Array(value))
      b.flash.install(image)
      loaded = true
    }
    if (loaded && (cmd === 'reset' || cmd === 'load')) {
      stop()
      error = ''
      b.log.clear()
      m.options.diagnostics.clear()
      c.reset()
    }
    if (loaded && !error) {
      if (cmd === 'step') {
        stop()
        c.step()
      }
      if ((cmd === 'run' || cmd === 'load') && !running) {
        running = true
        timer = self.setTimeout(loop, 0)
      }
    }
    send()
  } catch (e) {
    fail(e)
  }
}
send()

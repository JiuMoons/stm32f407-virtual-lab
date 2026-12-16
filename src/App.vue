<script setup lang="ts">
import { ref } from 'vue'
import type { Snapshot } from './sim.worker'
import { gpioNames } from './board/machine'
import { hex32, nets, boardOptions } from './index'
const worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' })
const state = ref<Snapshot>(),
  file = ref('尚未加载固件'),
  err = ref(''),
  speed = ref(3),
  tab = ref(0),
  drag = ref(false)
const config = boardOptions(),
  low = ref(config.ledActiveLow),
  pull = ref(config.externalKeyPullUp)
const names = [
  ...Array.from({ length: 13 }, (_, i) => 'R' + i),
  'SP',
  'LR',
  'PC',
  'MSP',
  'PSP',
  'xPSR',
]
worker.onmessage = (e) => (state.value = e.data)
worker.onerror = (e) => (err.value = e.message)
function send(cmd: string, value?: unknown) {
  worker.postMessage({ cmd, value })
}
async function load(f?: File) {
  if (!f) return
  try {
    err.value = ''
    if (!/\.(hex|bin)$/i.test(f.name)) throw Error('请使用 HEX 或 BIN 文件')
    const data = /\.hex$/i.test(f.name) ? await f.text() : await f.arrayBuffer()
    file.value = f.name
    send('load', data)
  } catch (e) {
    err.value = String(e)
  }
}
async function demo() {
  try {
    const res = await fetch(import.meta.env.BASE_URL + 'led.hex')
    if (!res.ok) throw Error('示例读取失败')
    await load(new File([await res.blob()], 'led.hex'))
  } catch (e) {
    err.value = String(e)
  }
}
function key(index: number, down: boolean) {
  send('key', { index, down })
}
function options() {
  send('options', { ledActiveLow: low.value, externalKeyPullUp: pull.value })
}
function dropFile(e: DragEvent) {
  drag.value = false
  load(e.dataTransfer?.files[0])
}
function chooseFile(e: Event) {
  const input = e.target as HTMLInputElement
  load(input.files?.[0])
  input.value = ''
}
function press(e: PointerEvent, index: number) {
  const button = e.currentTarget as HTMLElement
  button.setPointerCapture(e.pointerId)
  key(index, true)
}
</script>
<template>
  <main
    @dragover.prevent="drag = true"
    @dragleave.self="drag = false"
    @drop.prevent="dropFile"
  >
    <header>
      <strong><b>▦</b> F407 <span> / </span> 虚拟开发实验室</strong><small>407ZGT6-JH-V01</small>
    </header>
    <p v-if="err">{{ err }}</p>
    <template v-if="state">
      <section class="tools">
        <label class="upload" :class="{ drag }"
          >↑ 加载 HEX / BIN<input
            hidden
            type="file"
            accept=".hex,.bin"
            @change="chooseFile"
        /></label>
        <button @click="demo">运行点灯示例</button>
        <small>{{ file }} · 可拖入文件</small>
        <button
          class="run"
          :disabled="!state.loaded || !!state.error"
          @click="send(state.running ? 'pause' : 'run')"
        >
          {{ state.running ? 'Ⅱ 暂停' : '▶ 运行' }}
        </button>
        <button :disabled="!state.loaded || !!state.error" @click="send('step')">▷ 单步</button>
        <button :disabled="!state.loaded" @click="send('reset')">↺ 复位</button>
        <label
          >速度
          <input
            type="range"
            min="1"
            max="4"
            v-model.number="speed"
            @input="send('speed', Number(($event.target as HTMLInputElement).value))"
        /></label>
      </section>
      <div class="grid">
        <div>
          <section>
            <h3>
              开发板
              <em>{{
                state.error
                  ? '● 已停止'
                  : state.running
                    ? '● 运行中'
                    : state.loaded
                      ? '○ 已暂停'
                      : '○ 等待固件'
              }}</em>
            </h3>
            <div class="stage">
              <article>
                <div class="pins"></div>
                <div class="silk">F407 <small>JH • V01</small></div>
                <div class="chip">
                  <strong>ST</strong>STM32F407<br />ZGT6<br /><small>ARM Cortex-M4</small>
                </div>
                <div class="lights">
                  <div v-for="(pin, i) in nets.led" :key="pin">
                    <i
                      :class="{ lit: state.leds[i] }"
                      :aria-label="state.leds[i] ? '亮' : '灭'"
                    ></i>
                    LED{{ i + 1 }} · {{ pin }}
                  </div>
                </div>
                <div class="keys">
                  <div v-for="(pin, i) in nets.sw" :key="pin">
                    <button
                      :aria-label="'KEY' + (i + 1)"
                      @pointerdown="press($event,i)"
                      @lostpointercapture="key(i, false)"
                      @keydown.space.prevent="key(i, true)"
                      @keyup.space="key(i, false)"
                      @blur="key(i, false)"
                    ></button
                    >KEY{{ i + 1 }} · {{ pin }}
                  </div>
                </div>
                <div class="pins"></div>
              </article>
            </div>
            <footer>
              <label><input type="checkbox" v-model="low" @change="options" /> LED 低有效</label
              ><label><input type="checkbox" v-model="pull" @change="options" /> 按键外部上拉</label
              ><small>硬件假设 · 待确认</small>
            </footer>
          </section>
          <section>
            <h3>
              诊断日志 <small>{{ state.count.toLocaleString() }} 条指令</small>
            </h3>
            <div class="log">
              <p v-if="state.error">{{ state.error }}</p>
              <div v-for="msg in state.logs" :key="msg">{{ msg }}</div>
              <span v-if="!state.error && !state.logs.length">{{
                state.loaded
                  ? '暂无异常'
                  : '点击「运行点灯示例」或拖入固件。按住 KEY2、KEY3 测试输入。'
              }}</span>
            </div>
          </section>
        </div>
        <section>
          <h3>寄存器 <small>THUMB</small></h3>
          <div class="pc">
            PC {{ hex32(state.regs[15]!) }} <b>{{ state.loaded ? state.code : '—' }}</b>
          </div>
          <nav>
            <button
              v-for="(title, i) in ['CPU', 'GPIOE', 'GPIOF']"
              :class="{ selected: tab === i }"
              :key="title"
              @click="tab = i"
            >
              {{ title }}
            </button>
          </nav>
          <div class="rows">
            <div
              v-for="(name, i) in tab ? gpioNames : names"
              :key="name"
              :class="{ highlight: name === 'PC' }"
            >
              {{ name
              }}<code>{{
                tab
                  ? state.gpio[tab - 1]?.[i] == null
                    ? '—'
                    : hex32(state.gpio[tab - 1]![i]!)
                  : hex32(state.regs[i]!)
              }}</code>
            </div>
          </div>
        </section>
      </div>
    </template>
  </main>
</template>
<style>
* {
  box-sizing: border-box;
}
body {
  background: #0c111a;
  color: #dbe5f4;
  font:
    14px system-ui,
    sans-serif;
}
main {
  max-width: 1210px;
  margin: auto;
  padding: 0 24px;
  min-height: 100vh;
}
header,
h3,
footer,
.tools,
.pc,
nav {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
header,
h3,
.pc {
  justify-content: space-between;
}
header {
  height: 84px;
  font-size: 21px;
}
header b,
b,
em {
  color: #5ae4be;
  font-style: normal;
}
header b {
  font-size: 28px;
}
span,
small,
label {
  color: #94a7bf;
}
small {
  font: 13px monospace;
  overflow-wrap: anywhere;
}
section {
  background: #151e2c;
  border: 1px solid #293649;
  border-radius: 12px;
  margin-bottom: 16px;
  overflow: hidden;
}
.tools,
footer,
nav,
.pc,
h3,
.log {
  padding: 16px 20px;
}
.tools small {
  flex: 1;
}
button,
.upload {
  font: inherit;
  color: #e3ecfa;
  background: #233044;
  padding: 9px 15px;
  border: 1px solid #35455d;
  border-radius: 7px;
  cursor: pointer;
}
.upload,
.selected,
.run {
  color: #64e7c0;
  border-color: #327e72;
  background: #153938;
}
button:hover,
.upload:hover,
.drag {
  border-color: #64e7c0;
}
button:disabled {
  opacity: 0.5;
}
input {
  vertical-align: middle;
  accent-color: #4ed5b0;
}
input[type='range'] {
  width: 85px;
}
.grid {
  display: grid;
  grid-template-columns: 1.6fr 1fr;
  gap: 16px;
  align-items: start;
}
h3 {
  margin: 0;
  border-bottom: 1px solid #293649;
}
em {
  font-size: 13px;
}
.stage {
  padding: 6%;
  background:
    radial-gradient(#273648 1px, transparent 1px) 0 0/18px 18px,
    #101823;
}
article {
  position: relative;
  aspect-ratio: 1.67;
  background: linear-gradient(125deg, #11665c, #063b39);
  border: 2px solid #328679;
  border-radius: 14px;
  box-shadow:
    0 6px #052e2a,
    0 16px 28px #0007;
  color: #d1ede5;
  font: bold clamp(10px, 1.1vw, 15px) monospace;
  container-type: inline-size;
}
.pins {
  position: absolute;
  left: 6%;
  right: 6%;
  top: 6%;
  height: 5%;
  background: radial-gradient(circle, #efca79 23%, #9b7840 30%, #17252b 35%) 0 0/3cqw 100%;
  border: 2px solid #0a2224;
  border-radius: 4px;
}
.pins:last-child {
  top: 89%;
}
.silk,
.chip,
.lights,
.keys {
  position: absolute;
}
.silk {
  top: 16%;
  left: 8%;
  font-size: 3cqw;
}
.chip {
  left: 13%;
  top: 32%;
  width: 27%;
  aspect-ratio: 1;
  background: #20272c;
  padding: 3%;
  outline: 1.5cqw dashed #b4b9ae;
  box-shadow: 0 0 0 2cqw #10191e;
  font-size: 2.1cqw;
  color: #bbc2c5;
}
.chip strong {
  display: block;
  font: italic bold 5cqw Arial;
}
.chip small,
.silk small {
  font-size: 1.8cqw;
}
.lights,
.keys {
  display: grid;
  grid-template-rows: repeat(3, 1fr);
  top: 17%;
  height: 66%;
  font-size: 1.9cqw;
  left: 49%;
}
.keys {
  left: 73%;
}
.lights div,
.keys div {
  display: flex;
  gap: 1.4cqw;
  align-items: center;
}
.lights i {
  width: 4cqw;
  height: 3cqw;
  background: #49292f;
  border: 2px solid #111a20;
  border-inline: 0.7cqw solid #a8afaa;
  border-radius: 3px;
}
.lights .lit {
  background: #ffb0a5;
  box-shadow:
    0 0 3cqw #ff4433,
    0 0 1cqw #ff452c inset;
}
.keys button {
  padding: 0;
  width: 6cqw;
  height: 6cqw;
  background: radial-gradient(#242931 40%, #101518 50%, #babdb2 54%);
  border: 2px solid #25282b;
  box-shadow: 0 3px #10191c;
  touch-action: none;
}
.keys button:active {
  transform: translateY(3px);
  box-shadow: none;
}
.pc,
.rows,
.log {
  font: 14px monospace;
}
.pc {
  background: #101823;
}
.rows {
  padding: 0 20px 16px;
}
.rows div {
  padding: 6px 0;
  color: #91a6bf;
  border-bottom: 1px solid #243043;
}
.rows code {
  float: right;
  color: #e2e9f7;
}
.rows .highlight,
.highlight code {
  color: #61dfbe;
}
.log {
  min-height: 80px;
  max-height: 200px;
  overflow: auto;
  color: #ffc674;
}
p {
  color: #ff9387;
  margin: 0;
  overflow-wrap: anywhere;
}
@media (max-width: 800px) {
  .grid {
    grid-template-columns: 1fr;
    gap: 0;
  }
  main {
    padding: 0 10px;
  }
  .tools small {
    flex-basis: 100%;
  }
  header {
    font-size: 17px;
  }
}
</style>

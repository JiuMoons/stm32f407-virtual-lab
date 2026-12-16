# STM32F407 Virtual Lab · GPIO MVP

Node.js 24 下运行 `npm ci`、`npm run dev`，打开终端给出的本地网址。点击「运行点灯示例」或拖入 HEX/BIN 自动运行。复位后暂停，可以单步。生产构建用 `npm run build`，将 dist 通过 HTTP 静态托管。

示例 [led.hex](public/led.hex) 使用 ARM GNU GCC 14.2.1 -Os 编译。装好 arm-none-eabi-gcc 和 binutils 后用 `sh firmware/build.sh` 重新生成并查看反汇编。启动代码复制 .data、清零 .bss。LED1 软件延时翻转，按住 KEY1 强制亮，KEY2/3 控制 LED2/3。速度取决于 Worker 调度。

Keil MDK5 可尝试将 [main.c](firmware/main.c) 加入 STM32F407ZGTx 工程，使用 Keil 自带启动文件，不加入本示例的 GCC start.c。选择 Output → Create HEX File。已用一份真实 ARMCC 5.06u7 -O0 点灯 HEX 从复位跑通 SystemInit、scatter-loading、ZI 清零、堆栈与 FPSCR 初始化及三灯亮灭。原始 80000000 次延时约需执行 4 亿条指令，请耐心等待。该样本不随仓库分发，未验证其他运行库或 ARMCC6。遇到停止请提供 HEX、编译器版本、优化级别及可选的 MAP 或反汇编。

## 安装与验证

使用 Node.js 24（最低 22.12）。本次验证使用 Node.js v24.22.3 与 npm 11.19.1。依赖采用 ^ 范围并提交锁文件。

```sh
npm ci
npm run check
npm test
npm run bench
npm run build
```

依次执行锁定安装、严格类型检查、Vitest、独立访存基准和网页构建。

基准单独构建 bench/bus.ts，然后由 Node 直接执行 dist/bench/bus.js。每组循环访问 64 KiB 工作集，预热一轮后测五轮，每轮 200 万次总线操作。取耗时中位数并输出百万次访问每秒及校验值。写测试每轮额外读回最后一个值。构建时间不计入循环。结果受宿主负载与 JIT 影响，不能换算成浏览器 CPU MIPS。

## 接入约定

- src/core/pages.ts 预建共享的 4 KiB 页表（一级 1 MiB）。同页外设按 16 字节槽位查二级表，并核对设备末地址。启动别名先映射到物理地址。对齐内存共享 Uint8/16/32Array 视图，非对齐访问与大端宿主回退至小端 DataView。
- 由 CPU 提供 pc 和 pend(exception)，构造 Bus。加载 parseHex 或 parseBin 后调用 bus.flash.install(image)，再调用 bus.reset(boot0,boot1)。通过总线读取地址 0 和 4 的初始 MSP 和复位向量。取半字用 bus.read(pc,2,'fetch')，数据走 read/write。AccessFault 含 PC 和地址，异常入口留给 CPU。解码缓存可检查 flash.revision。
- 调度器按 HCLK 推进 systick.tick 和 flash.tick，以 nextEvent 限制批量跨度。异常编号 15 为 SysTick，20 为 Flash。RCC 通过 enableBits 提供时钟门控，PWR 绑定 backupWritable，SCB 绑定 unalignTrap。
- 调试器使用 peek 后立即检查 invalidPeek。null 表示有效，失败返回 0 并标记地址，不清硬件标志、不挂起中断、不新增 CPU 日志。固件访问未挂接设备或未知寄存器时报告错误。时钟关闭时优先按规格返回 0 或忽略写入并警告。
- NE3 的 64 MiB 窗口折回首个 1 MiB，挂接端口接收归一化物理地址。NE4 使用 lcdPort(addr,bcr4)，第二参数为完整 BCR4。MWID=00 时 RS 取 bit6，01 时取 bit7，默认 16 位。未挂接器件时不会模拟成功读写。

## 待用户确认的硬件假设

每块板独立调用 boardOptions()。J11 针脚顺序待用户对照原理图确认，可调整 j11。LED 默认低有效，可修改 ledActiveLow。PE4/PE3/PE2 默认有外部 10 kΩ 上拉，可修改 externalKeyPullUp 和 externalOhms。三项均未经实物确认。

按键按下接地，松开时内部上拉可单独工作，也可与外部上拉并联。外部上拉与内部下拉并存时，按 R下/(R上+R下) 估算电源电压比例。内部下拉暂取 40 kΩ，可改 internalOhms。比例不超过 0.3 判低，至少 0.7 判高。中间区、无效阻值或悬空在配置的 diagnostics 中报告，板级独立判断没有执行上下文，PC 和地址取 0。

## 实现边界

| 模块 | 状态 | 范围 |
|---|---|---|
| 固件与诊断 | 已实现 | HEX 00/01/02/04/05、BIN、启动预检、中文诊断去重与 512 项上限 |
| 寄存器框架 | 已实现 | 写掩码、字节通道、W1C/W0C、读清、只写与访问宽度 |
| 内存与总线 | 简化 | Flash、SRAM、CCM、备份 RAM、位带、启动与门控。系统 ROM 需自行提供，未模拟总线竞争 |
| Flash | 简化 | 密钥、8/16/32 位编程、12 扇区及整片擦除、nWRP、BSY、错误和中断请求 |
| SysTick | 简化 | 24 位计数、两类时钟、COUNTFLAG 与挂起请求，无异常入口 |
| 板级、FSMC、SRAM、LCD | 简化 | 接线、按键、NE3 镜像和 NE4 译码。无 BCR 寄存器、MBKEN 行为、器件存储或画面 |
| CPU、SCB | 简化 | Thumb 算术、跳转、栈、访存、IT、部分宽指令与特殊寄存器。一步一周期，SysTick 申请异常时停机。支持 ADR.W、ADDW、SUBW 和 CPACR 权限检查下的 VMSR FPSCR。无浮点算术、DSP、NVIC、异常入口或完整运行库覆盖 |
| RCC、PWR、GPIO | 简化 | 启动寄存器、立即就绪、时钟门控和按键/LED 数字 IO。无精确时钟树、复用路由、锁定、SYSCFG 或 EXTI |
| TIM、IWDG、WWDG、USART、DMA、ADC、I2C、SPI、CAN | 未实现 | 未挂接控制器或外部器件 |
| SDIO、ETH、OTG、DCMI、I2S、DAC、RNG、RTC、CRC | 未实现 | 占位寄存器尚未挂接 |
| Worker、UI | 简化 | 二维调试面板、执行控制和诊断。无三维、闯关或 IDE |

Flash 编程取 8 HCLK，擦除每 256 字节取 1 HCLK，选项提交取 32 HCLK。忙时读到旧数组，忙时写控制寄存器报告序列错误。复位取消未完成操作。尚未模拟真实等待、缓存、外部 VPP、64 位编程和读保护。ACR 不影响执行耗时。

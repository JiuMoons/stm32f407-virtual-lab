STM32F407 Virtual Lab 项目规格书

本文件是项目的唯一规格来源。与其他文档冲突时，以本文件为准。 标注"待用户确认"的内容不得写成"已核对"。

0. 工作方式（给编码代理）
每个里程碑一个分支和一个 Pull Request，不直接推送 main。
每个 PR 必须附：新增/修改文件清单、npm run check 与 npm test 的真实输出、 README 实现边界表的更新、已知限制。
不得用"此处省略""同上"等占位；未实现的功能必须显式报错，而不是静默忽略。
不得为了让测试通过而删除或放宽断言。
遇到规格不清或相互矛盾之处，先在 PR 描述里列出"待确认问题"，同时按最合理的假设继续并标注。
1. 项目目标

开发一个纯前端的网页版 STM32F407 开发板模拟器：

用户在 Keil MDK5 中编译出 .hex，拖入网页即可"烧录"并运行。
网页上有与原理图一致的开发板模型：三维模型（Three.js）与二维 SVG 视图共用同一份电气连接定义。
能看到 LED、按键、串口终端、引脚波形、LCD 画面等现象。
不依赖后端，浏览器直接打开即可使用。

技术栈：Vite + TypeScript（strict）+ Vue 3 + Three.js + Vitest。 模拟器运行在 Web Worker 中，UI 与模拟器时间解耦。

2. 本版本范围

完整实现：CPU、内存与总线、RCC、FLASH、PWR/SYSCFG、GPIO、SysTick、NVIC、EXTI、 定时器、IWDG、WWDG、USART、DMA、ADC、I2C、SPI、bxCAN、FSMC（仅 SRAM 与 LCD 两个区域）、 虚拟器件（24C02、W25Q128、NRF24L01 寄存器级、DHT11、TFT LCD、外部 SRAM、Modbus 设备）、UI、闯关系统。

仅寄存器占位（可读写，首次访问在日志面板提示"未实现"）： SDIO、ETH、USB OTG、DCMI、I2S、DAC、RNG、RTC、CRC。

遇到任何未实现的指令或寄存器，必须明确报错并输出 PC 与地址。

3. 开发板信息（引脚只能按此表，不得自行假设）

开发板：407ZGT6 开发板（原理图 407ZGT6-JH-V01） 芯片：STM32F407ZGT6（LQFP144，Flash 1MB，SRAM 192KB 含 CCM 64KB） HSE = 8MHz，LSE = 32.768kHz。 系统时钟 168MHz：AHB 168M，APB1 42M，APB2 84M；APB1 定时器时钟 84M，APB2 定时器时钟 168M。

基础 IO
LED：PF8 = LED1，PF9 = LED2，PF10 = LED3。低电平点亮，极性做成可配置项，默认低有效（待用户确认）。
按键：PE4 = SW1，PE3 = SW2，PE2 = SW3，按下为低电平。 是否有外部 10K 上拉待用户确认：做成配置项 externalKeyPullUp，默认开启；固件使用内部上拉也必须能工作。
复位：NRST 按键。BOOT0 经 10K 下拉到地（UI 提供 BOOT0 跳线开关）。PB2 = BOOT1。
调试：PA13 = SWDIO，PA14 = SWCLK。PA13/PA14/PA15/PB3/PB4 复位后默认为 JTAG/SWD 复用功能。
串口
USART1：PA9 = TX，PA10 = RX，经 SP3232 到 DB9（主调试串口）。
USART3：PB10 = TX，PB11 = RX，同时接 HC-05 蓝牙座与 ESP8266 座；ESP8266 附加控制脚 PF6、PF7 作普通 GPIO。
USART6：PC6 = TX，PC7 = RX，经 MAX3485 到 RS485（A/B）；PC3 = DE/RE（高电平发送，低电平接收）。 网表中的 PB15-485-DE 标号视为残留，不使用。
CAN / I2C / SPI / 单总线
CAN1：PB8 = RX，PB9 = TX，经 TJA1050 到 CANH/CANL，终端电阻 120Ω。
I2C1：PB6 = SCL，PB7 = SDA，外部 4.7K 上拉，挂 24C02（A0~A2 接地，7 位地址 0x50，256 字节）。
SPI1：PB3 = SCK，PB4 = MISO，PB5 = MOSI，同一总线挂两个器件：
W25Q128：CS = PB14
NRF24L01 座：CE = PG6，CSN = PG7，IRQ = PG8
DHT11：数据脚 PA5。
TFT LCD（FSMC 16 位 8080 并口，NE4 区域，基址 0x6C000000）
D0~D15 = PD14, PD15, PD0, PD1, PE7, PE8, PE9, PE10, PE11, PE12, PE13, PE14, PE15, PD8, PD9, PD10
NOE = PD4，NWE = PD5，NE4 = PG12，RS = A6 = PF12，LCD_RESET = PC0
触摸（软件模拟 SPI）：T_SCK = PB0，T_CS = PC13，T_MOSI = PF11，T_MISO = PB2，T_IRQ = PB1
地址译码按 CPU 地址 bit7 判断（16 位总线下 FSMC_A6 对应 HADDR[7]）： bit7 = 0 为命令（如 0x6C000000、0x6C00007E），bit7 = 1 为数据（如 0x6C000080）。 不得按固定地址匹配。若固件将 FSMC_BCR.MWID 配成 8 位，RS 位改为 bit6，需按配置决定。
外部 SRAM：IS62WV51216（512K×16，1MB），FSMC NE3，基址 0x68000000
NE3 = PG10，NBL0 = PE0，NBL1 = PE1，NOE = PD4，NWE = PD5
A0~A18 = PF0 PF1 PF2 PF3 PF4 PF5 PF12 PF13 PF14 PF15 PG0 PG1 PG2 PG3 PG4 PG5 PD11 PD12 PD13
D0~D15 同 LCD 数据线
A19 以上未接线，NE3 的 64MB 空间内按 1MB 重复镜像。
仅占位的外设引脚
以太网 LAN8720（RMII）：MDIO = PA2，MDC = PC1，REF_CLK = PA1，CRS_DV = PA7，RXD0 = PC4，RXD1 = PC5，TXEN = PG11，TXD0 = PG13，TXD1 = PG14，复位 = PD3
SDIO：PC8 = D0，PC9 = D1，PC10 = D2，PC11 = D3，PC12 = CLK，PD2 = CMD
USB：PA11 = DM，PA12 = DP
DCMI（已知部分）：PA4 = HSYNC，PA6 = PIXCLK，PA8 = XCLK，PD6 = SCCB_SCL，PD7 = SCCB_SDA，PE5 = D6，PE6 = D7，PG9 = PWDN，PG15 = RESET；其余引脚未提供，不得假设
I2S：PB12 = LRCK，PB13 = SCLK，PC2 = SDOUT
排针 J11（针脚顺序待用户对照原理图确认）

引出的引脚：PB12, PA0, PC2, PA4, PG15, PD6, PB13, PA3, PA6, PA8, PD7, PA15，另有 3.3V、GND。 本板没有电位器：ADC 测试用 PA3（ADC1_IN3）和 PA6（ADC1_IN6）； PWM/捕获测试用 PA0（TIM2_CH1 / TIM5_CH1）、PA6（TIM3_CH1）、PA8（TIM1_CH1）。 UI 允许把"虚拟旋钮 / 信号发生器 / 逻辑探头 / 飞线"挂到 J11 上的任意引脚。

4. 固件兼容性（对接 Keil）
加载 Keil 生成的 Intel HEX（记录类型 00/01/02/04/05，校验和检查），同时支持 .bin（加载到 0x08000000）。
启动流程：向量表 → Reset_Handler → SystemInit → __main（scatter 加载）→ main 必须跑通。
兼容寄存器版、标准外设库（SPL）、HAL 库（HAL 依赖 SysTick 1ms、HAL_Delay、RCC 配置、外设状态位轮询）。
兼容 ARMCC5 / ARMCC6，优化等级 -O0 ~ -O3。
FPU：支持 CPACR 使能与 VFPv4-SP 常用指令；异常 LAZY 压栈可简化，须在 README 说明取舍。
5. CPU 核心
Cortex-M4（ARMv7E-M）：R0-R12、MSP/PSP、LR、PC、xPSR、PRIMASK/FAULTMASK/BASEPRI/CONTROL。
Thumb-16 与 Thumb-2 常用指令：数据处理、LDR/STR 全部寻址、LDM/STM、PUSH/POP、LDREX/STREX 简化、 B/BL/BX/BLX/CBZ/CBNZ/TBB/TBH、IT 块、MOVW/MOVT、乘除、位操作；DSP 扩展可后置，未实现则报错。
异常与中断：VTOR 可重定位、异常压栈/返回、EXC_RETURN、各系统异常、NVIC（82 个外部中断、 优先级分组、抢占、咬尾）、WFI/WFE/SEV。
非法访问触发对应 Fault，UI 显示出错 PC、地址与最近 32 条执行记录。
时间模型：每条指令基线 1 周期，虚拟时钟按 168MHz 推进；运行模式含"实时/加速/单步/暂停"。
性能目标：浏览器内 ≥ 20 MIPS（Web Worker + 指令预解码缓存），必须有基准测试给出实测值。
6. 内存与总线
Flash 0x08000000（1MB，同时镜像到 0x00000000）、SRAM1 112KB 0x20000000、SRAM2 16KB 0x2001C000、 CCM 0x10000000（64KB，不可 DMA、不可取指）、Backup SRAM 0x40024000（4KB）、 Bit-band 别名区、FSMC NE3 0x68000000、NE4 0x6C000000。
写 Flash 必须走 FLASH 控制器。
访问未使能时钟的外设：读返回 0，写忽略，日志给出中文提示 "外设 XXX 时钟未使能（RCC->XXXENR 的第 N 位）"。
调试读取约定：peek() 永不抛异常，返回数值；读取后立即检查 invalidPeek （null 表示有效，否则为失败地址）。非法 peek 不清标志、不挂中断、不写 CPU 错误日志。
总线性能要求：按 4KB 页预建分派表，Flash/SRAM/CCM 提供类型化数组直接访问快速路径， 仅外设与异常情况走慢路径；不得在每次访存时做线性设备查找或创建闭包。需附访存吞吐基准测试。
7. 外设（行为须与 RM0090 一致，含复位值与保留位）
RCC：HSE/HSI/PLL 就绪位模拟、CFGR 的 SW/SWS 联动、PLLCFGR 计算真实时钟树并驱动全局时钟、各总线使能与复位寄存器。
FLASH：ACR、KEYR 解锁、扇区/整片擦除、8/16/32 位编程、nWRP。
PWR / SYSCFG：EXTICR 映射；PWR_CR.DBP 绑定备份域写许可。
GPIO A~I：全部寄存器；推挽/开漏/上下拉对最终电平的影响；AF 复用； 冲突与 AF 号错误给出提示；PB3/PB4 用作 SPI1 却未关闭 JTAG 时提示。
SysTick：已有实现，需接入 CPU 异常入口。
EXTI：IMR/RTSR/FTSR/PR（写 1 清除）/SWIER，经 SYSCFG 映射。
定时器：TIM6/7；TIM2~5、TIM9~14（PWM、输出比较、输入捕获、编码器）；TIM1/8（BDTR 的 MOE、互补输出、死区、RCR）。 输出比较/PWM 要真实驱动引脚（受 AF 约束），输入捕获要能从引脚波形取值。
看门狗：IWDG（LSI 32kHz，超时复位）、WWDG（窗口、EWI）。
USART1/2/3/6、UART4/5：BRR 精确换算波特率，TXE/TC/RXNE/ORE，中断与 DMA； 网页终端；USART6 接 RS485，PC3 未拉高时数据不上总线并提示，TC 前拉低 PC3 会截断并提示。
DMA1/2：8 条 stream，请求映射表正确，中断完整，ADC 与 USART 路径可用；访问 CCM 产生传输错误。
ADC1~3：单次/连续/扫描、DMA、内部温度与 VREFINT；输入由 UI 虚拟旋钮提供。
I2C1~3：主模式时序与 SR1/SR2 清除序列；I2C1 挂虚拟 24C02（页写 8 字节、写周期延时）。
SPI1~3：主模式；SPI1 挂虚拟 W25Q128（JEDEC ID EF 40 18、完整读写擦除命令集、IndexedDB 持久化） 和虚拟 NRF24L01（常用寄存器与回环、IRQ）；两个片选同时为低时提示总线冲突。
bxCAN1/2：初始化/正常/静默/回环、BTR、邮箱、FIFO、滤波器、中断；虚拟 CAN 总线面板。
FSMC（仅 NE3/NE4）：NE3 映射外部 SRAM（支持字节使能），NE4 映射 TFT 控制器； 未使能时钟或 MBKEN 时访问需提示。
虚拟 TFT：ILI9341 常用命令子集（0x2A/0x2B/0x2C、0x36、0x3A、0xD3 返回 0x9341），RGB565， Canvas 渲染，鼠标点击模拟触摸（XPT2046 软件 SPI 时序可简化）。
虚拟 DHT11（PA5，严格按单总线时序）。
Modbus RTU 虚拟设备（挂 USART6/RS485，功能码 01/03/05/06/10，CRC16，3.5 字符帧间隔）。
占位外设：SDIO、ETH、OTG、DCMI、I2S、DAC、RNG、RTC、CRC。
8. UI
SVG 与 Three.js 两套视图，共用同一份电气连接定义：LED1/2/3、SW1/2/3、复位键、BOOT0 跳线、 RS485/CAN 端子、DB9、J11 排针（可挂载虚拟旋钮/信号发生器/逻辑探头/飞线）、DHT11、TFT。
串口终端（每个 USART 一个标签页，ASCII/HEX，时间戳）、逻辑分析仪（可导出 VCD）、 寄存器查看器、调试面板（断点、单步、栈回溯、执行统计）、支持上传 .map 显示函数名、 中文日志面板、暗色模式。
9. 闯关模式（可自由设计，关卡用 JSON 配置）

建议关卡对应课程内容：EXTI、SysTick、基本定时器、PWM 输出比较、输入捕获、看门狗、ADC、DMA、 USART、USART485、IIC、SPI-W25Q128、CAN、Modbus、FSMC-LCD。 每关包含：任务说明、需要在 Keil 里写的固件功能、模拟器自动判定的通关条件、失败原因分析、星级、进度存 localStorage。

10. 质量与验收
单元测试（Vitest）：CPU、总线、HEX 解析、各外设复位值与关键行为。
CPU 差分测试：用 Unicorn（或 QEMU）在 Python 中对随机 Thumb 指令序列生成 R0~R12 与 xPSR 的参考结果，导出 JSON，由 Vitest 逐条比对；README 说明已覆盖/未覆盖的指令范围。
测试固件（寄存器版，Keil 可直接编译），每个外设一份，注明引脚、预期现象与验证步骤。
Keil 工程创建指南：器件 STM32F407ZGTx、启动文件、SystemInit（HSE 8MHz → 168MHz）、 Create HEX File、FPU 设置、优化等级。
README 实现边界表：每个外设标注"已实现 / 简化 / 未实现"，每个里程碑更新。
代码要求：模块化、强类型、关键处注释并引用 RM0090 章节号，寄存器定义数据表驱动。
11. 里程碑
里程碑	内容	验收
M1	CPU 基础、总线、Flash、RCC、GPIO、SysTick、异常基础、固件加载、基础开发板	Keil 编译的 LED HEX 能运行
M2	USART1、串口终端	输出 Hello World，支持回显
M3	NVIC、EXTI、TIM1~14、PWM、输入捕获、IWDG、WWDG	按键中断、PWM、捕获、复位
M4	ADC、DMA、模拟输入	PA3 电压采样并经串口输出
M5	I2C、SPI（W25Q128、NRF）、CAN、RS485、Modbus	存储器读写、CAN 回环、Modbus 通信
M6	FSMC、外部 SRAM、TFT、触摸、DHT11	SRAM 自检、LCD 彩条、温湿度
M7	完整 3D/SVG UI、调试器、逻辑分析仪、闯关系统	关卡与整体自检
M8	网页内置 IDE（可选，见第 13 节）	五项 IDE 验收
12. 已确定的架构约定（已完成的第一、二批，需在仓库中重建）

当前仓库尚无代码。M1 首个任务：按下列约定重建基础模块，并补齐测试。

src/core/contracts.ts：Width、Pin、MemoryPort、Peripheral（read/write/peek/reset/tick/nextEvent）、 Core（pc/reset/step/pend）、AccessFault（含 PC 与地址）、DebugPort 基类（peek + invalidPeek）、validAccess。
src/core/memory-map.ts：STM32F407 地址常量（不引入 F429 才有的外设）、RCC 时钟门控表、span、within、bitBand。
src/core/diagnostics.ts：中文诊断，按（级别、PC、地址、消息）合并重复项，最多保留 512 种。
src/core/register-bank.ts：数据表驱动寄存器框架，支持 writeMask、w1c、w0c、readClear、wordOnly、writeOnly、字节通道。
src/core/bus.ts：启动映射（Flash/SRAM1/System ROM）、SRAM、CCM、Backup SRAM、Bit-band、时钟门控、外设路由。 访问来源分 cpu / dma / fetch / debug。需按第 6 节重构为页表分派。
src/peripherals/flash.ts：解锁序列、扇区擦除与整片擦除、编程（仅允许 1→0）、nWRP、BSY/EOP/错误位、IRQ 请求。
src/peripherals/systick.ts：24 位倒计数，HCLK 与 HCLK/8，COUNTFLAG，异常 15 挂起，批量推进。
src/firmware/image.ts：类名 FirmwareImage（避免遮蔽浏览器全局 Image），HEX 00/01/02/04/05 与 BIN 解析，启动向量预检。
src/board/jh407.ts：板级接线定义、lcdPort()（按 bit7 译码）、keyLevel()（外部上拉/内部上下拉）。 keyLevel 需改为：外部上拉遇内部下拉时按分压估算逻辑电平，不直接标冲突。
13. 里程碑 8：网页内置 IDE（可选，模拟器稳定后再做）
Monaco Editor、多文件工程（IndexedDB 保存，可导出 zip）、内置寄存器版模板工程。
统一接口 compile(project) -> { elf, bin, hex, diagnostics, symbols }，两种实现： 浏览器内 LLVM/Clang + lld WASM（ARM 目标，需先给出可行性与体积评估）， 远程 arm-none-eabi-gcc 服务（用户主动开启）。
提供 keil_compat.h 兼容常见 Keil 写法；最小 libc；ELF 符号表供调试面板使用。
先只保证寄存器版代码，HAL/SPL 作为后续选项。

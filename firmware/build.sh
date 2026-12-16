#!/bin/sh
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d)
arm-none-eabi-gcc -mcpu=cortex-m4 -mthumb -Os -ffreestanding -nostdlib -T link.ld start.c main.c -o "$out/led.elf"
arm-none-eabi-objcopy -O ihex "$out/led.elf" "$out/led.hex"
tr -d "\r" < "$out/led.hex" > ../public/led.hex
arm-none-eabi-objdump -d "$out/led.elf"

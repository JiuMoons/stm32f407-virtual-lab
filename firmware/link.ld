ENTRY(Reset_Handler)
SECTIONS {
 .text 0x08000000 : { *(.vectors) *(.text*) *(.rodata*) . = ALIGN(4); }
 .data 0x20000000 : AT(LOADADDR(.text)+SIZEOF(.text)) { data = .; *(.data*) enddata = .; }
 load = LOADADDR(.data);
 .bss (NOLOAD) : { bss = .; *(.bss*) endbss = .; }
}

#include <stdint.h>
#define REG(a) (*(volatile uint32_t *)(a))
#define EN REG(0x40023830)
#define MODE REG(0x40021400)
#define SET REG(0x40021418)
#define KEYS REG(0x40021010)
static volatile uint32_t delay = 200000;
static volatile uint32_t phase;

int main(void) {
    EN |= 0x30;
    (void)EN;
    REG(0x4002100c) = (REG(0x4002100c) & ~0x3f0u) | 0x150;
    SET = 0x700;
    MODE = (MODE & ~0x3f0000u) | 0x150000;
    for (;;) {
        // PF8 toggles. PE4 forces LED1 on, PE3/PE2 control LED2/3.
        uint32_t keys = ~KEYS;
        uint32_t on = ((phase || (keys & 16)) ? 256 : 0)
                    | ((keys & 8) ? 512 : 0) | ((keys & 4) ? 1024 : 0);
        SET = (on << 16) | (0x700 ^ on);
        if (!--delay) { delay = 200000; phase ^= 1; }
    }
}

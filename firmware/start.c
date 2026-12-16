#include <stdint.h>
extern uint32_t load, data, enddata, bss, endbss;
extern int main(void);
void Reset_Handler(void) {
    uint32_t *s=&load;
    for (uint32_t *p=&data;p<&enddata;) *p++=*s++;
    for (uint32_t *p=&bss;p<&endbss;) *p++=0;
    main();
    for (;;) {}
}
__attribute__((section(".vectors"))) const uintptr_t vectors[] = {0x20020000,(uintptr_t)Reset_Handler};

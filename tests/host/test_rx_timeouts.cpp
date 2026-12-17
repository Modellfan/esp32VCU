// Issue #32 (VCU-DEC-006): a value is stale after 5 x the cycle time of its message, at least 500 ms.
#include <stdio.h>

#include "canmanager_api.h"

uint32_t millis() { return 1; }

int main() {
    struct Case { const char *name; RxSource source; uint32_t expected; };
    const Case cases[] = {
        {"0x0C0 (10 ms)", RX_VEH_0C0, 500},  {"0x1A0 (20 ms)", RX_VEH_1A0, 500},
        {"0x4A1 (100 ms)", RX_VEH_4A1, 500}, {"0x500 (100 ms)", RX_SDU_500, 500},
        {"0x41D (100 ms)", RX_BMS_41D, 500}, {"0x41E (100 ms)", RX_BMS_41E, 500},
        {"0x420 (1000 ms)", RX_BMS_420, 5000}, {"0x437 (100 ms)", RX_ZS_437, 500},
    };
    int failed = 0;
    for (const Case &c : cases) {
        const uint32_t got = rxTimeoutMs(c.source);
        const bool ok = got == c.expected;
        printf("%-16s %5u ms %s\n", c.name, (unsigned)got, ok ? "ok" : "FAILED");
        failed += ok ? 0 : 1;
    }
    return failed;
}

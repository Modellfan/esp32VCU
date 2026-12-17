// Host test (review A-06, issue #58): fan over-temperature protection in manual mode (review B-03).
#include "coolant_fan_control.h"
#include "tesla_sdu_messages.h"
#include "canmanager_api.h"
#include <cstdio>
namespace params { TeslaSduSignals tesla_sdu; }
static bool gFresh = true;
bool rxFresh(RxSource, uint32_t) { return gFresh; }
int main() {
    int fails = 0;
    auto run = [&](uint8_t mode, uint8_t manual, float tm, float th, bool fresh) {
        params::fan.fan_mode = mode; params::fan.fan_level_manual = manual; params::fan.fan_level_auto = 0;
        params::tesla_sdu.tmpm = tm; params::tesla_sdu.tmphs = th; gFresh = fresh;
        coolantFanAutoUpdate(0); return params::fan.fan_level; };
    const uint8_t MAN = params::FAN_MODE_MANUAL, AUTO = params::FAN_MODE_AUTO;
    struct { const char *what; uint8_t got, want; } c[] = {
        {"manual 0, cold", run(MAN, 0, 40, 30, true), 0},
        {"manual 0, motor 120 C (stage-2 threshold 110)", run(MAN, 0, 120, 30, true), 2},
        {"manual 0, heatsink 70 C (threshold 65)", run(MAN, 0, 40, 70, true), 2},
        {"manual 1, motor 80 C (stage 1 only)", run(MAN, 1, 80, 30, true), 1},
        {"manual 0, no inverter data (bench)", run(MAN, 0, 0, 0, false), 0},
        {"auto, no inverter data", run(AUTO, 0, 0, 0, false), 2},
    };
    for (auto &x : c) { bool ok = x.got == x.want; fails += !ok; printf("%-48s level %u %s\n", x.what, x.got, ok ? "ok" : "FAIL"); }
    return fails;
}

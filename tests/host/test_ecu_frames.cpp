// Issue #53: fixed bit patterns of 0x280/0x298 and the 0x289 byte-0 sequence moved from
// EcuSignals into constexpr. The frames with default signal values must stay byte-identical;
// the expected bytes were taken from the encoders before the change (commit 709d087).
// --dump prints the frames instead of checking them.
#include <stdio.h>
#include <string.h>

#include "986_ecu_messages.h"

namespace {

void hex(const CANMessage &f, char *out) {
    for (int i = 0; i < 8; i++) {
        sprintf(out + i * 3, "%02X%s", f.data[i], i < 7 ? " " : "");
    }
}

int check(const char *what, const CANMessage &f, const char *expected) {
    char got[32];
    hex(f, got);
    const bool ok = strcmp(got, expected) == 0;
    printf("%-10s %s %s\n", what, got, ok ? "ok" : "FAILED");
    if (!ok) {
        printf("           expected %s\n", expected);
    }
    return ok ? 0 : 1;
}

constexpr const char *EXPECT_280 = "00 69 00 00 61 60 54 1C";
constexpr const char *EXPECT_298 = "00 01 61 01 7D 00 00 00";

}  // namespace

int main(int argc, char **argv) {
    const bool dump = argc > 1 && strcmp(argv[1], "--dump") == 0;
    CANMessage f;
    int failed = 0;
    char buf[32];
    struct Case { const char *name; void (*enc)(CANMessage &); const char *expected; };
    const Case cases[] = {
        {"0x280", encode986Ecu0x280, EXPECT_280},
        {"0x298", encode986Ecu0x298, EXPECT_298},
    };
    for (const Case &c : cases) {
        c.enc(f);
        if (dump) { hex(f, buf); printf("%s %s\n", c.name, buf); } else { failed += check(c.name, f, c.expected); }
    }
    static const char *const kByte0[] = {"00", "40", "80", "F3", "00"};
    char expect289[20][32];
    for (int i = 0; i < 20; i++) {
        sprintf(expect289[i], "%s 00 14 7C 88 7B 66 61", kByte0[i / 4]);
    }
    for (int i = 0; i < 20; i++) {  // 5 steps of 4 frames: sequence wraps once
        encode986Ecu0x289(f);
        char name[16];
        sprintf(name, "0x289 #%d", i);
        if (dump) { hex(f, buf); printf("%s %s\n", name, buf); } else { failed += check(name, f, expect289[i]); }
    }
    return failed;
}

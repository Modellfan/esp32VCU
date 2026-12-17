// Host stub (tests/host, issue #58): CANMessage as in ACAN2515.
#pragma once
#include <stdint.h>
struct CANMessage { uint32_t id = 0; bool ext = false; bool rtr = false; uint8_t idx = 0; uint8_t len = 0; uint8_t data[8] = {0}; };

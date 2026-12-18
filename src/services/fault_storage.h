// Fault log in the AT24C (issue #61, VCU-REQ-027, VCU-DEC-025): 64 entries of one EEPROM page
// (64 bytes) each from address 8192, used as a ring (the entry with the highest sequence number is
// the newest). Plus a boot counter in two alternating slots in front of it. FNV-1a checksum per
// record; a half-written record is skipped.
#ifndef FAULT_STORAGE_H
#define FAULT_STORAGE_H

#include <stddef.h>
#include <stdint.h>

#include "eeprom_at24c.h"

// One log entry with its freeze frame (values when the event first occurred in this boot).
// No padding: written as raw bytes and covered by the checksum.
struct FaultRecord {
    uint32_t magic;          // kFaultMagic when valid
    uint32_t seq;            // write order over all boots (ring position)
    uint16_t code;           // FaultCode (fault_log.h)
    uint8_t severity;        // 1 warning, 2 fault
    uint8_t vehicle_state;   // Zombie-Slave 0x437 state at first occurrence
    uint16_t count;          // occurrences in this boot
    uint16_t boot;           // boot number of the VCU
    uint32_t first_s;        // uptime (s) of the first and the last occurrence in this boot
    uint32_t last_s;
    uint32_t epoch;          // wall clock of the first occurrence (s since 1970), 0 = unknown
    uint32_t detail;         // e.g. DTC byte, lasterr, fault bits
    // freeze frame
    int16_t speed_x10;       // km/h
    uint16_t soc_x10;        // %
    uint16_t pack_v_x10;     // V
    int16_t pack_a_x10;      // A
    uint16_t cell_v_min_mv;
    uint16_t cell_v_max_mv;
    int8_t cell_t_min_c;
    int8_t cell_t_max_c;
    int16_t tmphs_c;         // inverter heatsink
    int16_t tmpm_c;          // motor
    uint16_t udc_x10;        // inverter DC link, V
    float total_km;          // total trip distance (VCU-REQ-025)
    uint32_t crc;
    uint32_t reserved;
};
static_assert(sizeof(FaultRecord) == 64, "FaultRecord must be one 64-byte EEPROM page");

constexpr uint32_t kFaultMagic = 0x31544C46UL;  // 'FLT1'
constexpr size_t kFaultSlots = 64U;

class FaultStorage {
public:
    static constexpr uint32_t kBootAddress = 8192U;   // 2 x 16 bytes; trip uses 4096..4607
    static constexpr uint32_t kRecordAddress = 8256U;
    static constexpr uint32_t kEndAddress = kRecordAddress + kFaultSlots * sizeof(FaultRecord);

    static uint32_t checksum(const FaultRecord &r) {
        FaultRecord copy = r;
        copy.crc = 0U;
        return fnv(reinterpret_cast<const uint8_t *>(&copy), sizeof copy);
    }

    static bool readSlot(size_t slot, FaultRecord &out) {
        return eepromRead(kRecordAddress + slot * sizeof(FaultRecord), &out, sizeof out) &&
               out.magic == kFaultMagic && out.crc == checksum(out);
    }

    static bool writeSlot(size_t slot, FaultRecord record) {
        record.magic = kFaultMagic;
        record.crc = checksum(record);
        return eepromWrite(kRecordAddress + slot * sizeof(FaultRecord), &record, sizeof record);
    }

    static bool eraseSlot(size_t slot) {
        const uint32_t zero = 0U;
        return eepromWrite(kRecordAddress + slot * sizeof(FaultRecord), &zero, sizeof zero);
    }

    // Next boot number (1 when nothing is stored); stored at once in the older of the two slots.
    static uint16_t nextBoot() {
        BootRecord slots[2];
        uint16_t newest = 0U;
        int newestSlot = -1;
        for (int i = 0; i < 2; ++i) {
            if (eepromRead(kBootAddress + i * sizeof(BootRecord), &slots[i], sizeof slots[i]) &&
                slots[i].magic == kBootMagic && slots[i].crc == bootChecksum(slots[i]) &&
                (newestSlot < 0 || (uint16_t)(slots[i].boot - newest) < 0x8000U)) {
                newest = slots[i].boot;
                newestSlot = i;
            }
        }
        BootRecord next{kBootMagic, (uint16_t)(newest + 1U), 0U, 0U, 0U};
        if (next.boot == 0U) {
            next.boot = 1U;
        }
        next.crc = bootChecksum(next);
        const int target = newestSlot == 0 ? 1 : 0;
        eepromWrite(kBootAddress + target * sizeof(BootRecord), &next, sizeof next);
        return next.boot;
    }

private:
    struct BootRecord {
        uint32_t magic;
        uint16_t boot;
        uint16_t reserved;
        uint32_t reserved2;
        uint32_t crc;
    };
    static_assert(sizeof(BootRecord) == 16, "BootRecord must not contain padding");
    static constexpr uint32_t kBootMagic = 0x544F4F42UL;  // 'BOOT'

    static uint32_t bootChecksum(const BootRecord &r) {
        BootRecord copy = r;
        copy.crc = 0U;
        return fnv(reinterpret_cast<const uint8_t *>(&copy), sizeof copy);
    }

    static uint32_t fnv(const uint8_t *bytes, size_t len) {
        uint32_t hash = 2166136261UL;
        for (size_t i = 0; i < len; ++i) {
            hash ^= bytes[i];
            hash *= 16777619UL;
        }
        return hash;
    }
};

#endif

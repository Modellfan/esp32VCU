// Trip totals in the AT24C (VCU-REQ-025, VCU-DEC-022): own record "TRIP" in 16 slots used in
// turn, same scheme as persistent_data_storage.h (magic, version, sequence, FNV-1a). The newest
// valid slot wins at start-up; a half-written slot is skipped.
#ifndef TRIP_STORAGE_H
#define TRIP_STORAGE_H

#include <Arduino.h>

#include "eeprom_at24c.h"

class TripStorage {
public:
    // No padding (compared with memcmp, covered by the checksum).
    struct TripRecord {
        float distance_km = 0.0f;
        uint32_t driving_ms = 0;
        float energy_out_kwh = 0.0f;    // sums of the BMS counter differences (eBoxster#58)
        float energy_regen_kwh = 0.0f;
    };
    static_assert(sizeof(TripRecord) == 16, "TripRecord must not contain padding");

    // false when no valid record was found.
    bool begin(TripRecord &out) {
        found_ = false;
        for (size_t i = 0; i < kSlotCount; ++i) {
            Header header;
            TripRecord data;
            const uint32_t base = kBaseAddress + i * kSlotSize;
            if (!eepromRead(base, &header, sizeof header) || header.magic != kMagic || header.version != kVersion ||
                header.payload_size != sizeof(TripRecord) || !eepromRead(base + sizeof(Header), &data, sizeof data) ||
                crc(header, data) != header.crc) {
                continue;
            }
            if (!found_ || header.sequence > sequence_) {
                found_ = true;
                sequence_ = header.sequence;
                slot_ = i;
                out = data;
            }
        }
        return found_;
    }

    bool save(const TripRecord &data) {
        const uint32_t sequence = found_ ? sequence_ + 1U : 1U;
        const size_t slot = found_ ? (slot_ + 1U) % kSlotCount : 0U;
        Header header{kMagic, kVersion, (uint16_t)sizeof(TripRecord), sequence, 0U};
        header.crc = crc(header, data);
        const uint32_t base = kBaseAddress + slot * kSlotSize;
        // Data first, header last: a power loss in between leaves the previous record newest.
        if (!eepromWrite(base + sizeof(Header), &data, sizeof data) || !eepromWrite(base, &header, sizeof header)) {
            return false;
        }
        found_ = true;
        sequence_ = sequence;
        slot_ = slot;
        return true;
    }

    uint32_t sequence() const { return sequence_; }
    size_t slot() const { return slot_; }

private:
    struct Header {
        uint32_t magic;
        uint16_t version;
        uint16_t payload_size;
        uint32_t sequence;
        uint32_t crc;
    };
    static constexpr uint32_t kMagic = 0x50495254UL;  // 'TRIP'
    static constexpr uint16_t kVersion = 1U;
    static constexpr size_t kSlotCount = 16U;
    static constexpr uint32_t kBaseAddress = 4096U;  // settings use 0..1023 (v1) and 1024..1791
    static constexpr size_t kSlotSize = sizeof(Header) + sizeof(TripRecord);

    bool found_ = false;
    uint32_t sequence_ = 0U;
    size_t slot_ = kSlotCount - 1U;

    static uint32_t crc(const Header &header, const TripRecord &data) {
        uint32_t hash = 2166136261UL;
        auto update = [&hash](const uint8_t *bytes, size_t len) {
            for (size_t i = 0; i < len; ++i) {
                hash ^= bytes[i];
                hash *= 16777619UL;
            }
        };
        Header copy = header;
        copy.crc = 0U;
        update(reinterpret_cast<const uint8_t *>(&copy), sizeof copy);
        update(reinterpret_cast<const uint8_t *>(&data), sizeof data);
        return hash;
    }
};

#endif

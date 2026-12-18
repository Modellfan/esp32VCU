#include "fault_log.h"

#include <math.h>
#include <string.h>

#include "986_vehicle_messages.h"
#include "battery_messages.h"
#include "board.h"
#include "canmanager_api.h"
#include "cluster_calc.h"
#include "eeprom_at24c.h"
#include "params_lock.h"
#include "tesla_sdu_messages.h"
#include "trip_computer.h"

namespace params {
FaultSignals faults;
}  // namespace params

namespace {

constexpr uint32_t TICK_MS = 100U;
constexpr uint16_t DEBOUNCE_TICKS = 10U;     // condition must hold 1 s to set and 1 s to clear
constexpr uint32_t FLUSH_PERIOD_MS = 60000U; // count/last time of repeated events

struct Track {
    uint16_t code;
    uint8_t severity;
    uint16_t onTicks;
    uint16_t offTicks;
    bool active;
    uint32_t detail;
};

#define W(code) {code, FAULT_SEVERITY_WARNING, 0, 0, false, 0}
#define F(code) {code, FAULT_SEVERITY_FAULT, 0, 0, false, 0}
Track gTracks[] = {
    W(FC_BMS_WARN_CELL_OVERVOLTAGE), W(FC_BMS_WARN_CELL_UNDERVOLTAGE), W(FC_BMS_WARN_CELL_OVERTEMP),
    W(FC_INVERTER_DERATE), W(FC_HEATSINK_TEMP_CRITICAL), W(FC_MOTOR_TEMP_CRITICAL),
    W(FC_LOST_BMS), W(FC_LOST_INVERTER), W(FC_LOST_VEHICLE), W(FC_LOST_ZOMBIE),
    F(FC_BMS_DTC_BASE + 0), F(FC_BMS_DTC_BASE + 1), F(FC_BMS_DTC_BASE + 2), F(FC_BMS_DTC_BASE + 3),
    F(FC_BMS_DTC_BASE + 4), F(FC_BMS_DTC_BASE + 5), F(FC_BMS_DTC_BASE + 6), F(FC_BMS_DTC_BASE + 7),
    F(FC_BMS_STATE_FAULT), F(FC_CONTACTOR_FAULT), F(FC_CONTACTOR_DTC), F(FC_INVERTER_ERROR),
    F(FC_DCDC_FAULT), F(FC_HEATER_FAULT), F(FC_ZOMBIE_ERROR), F(FC_ZOMBIE_FORCE_SHUTDOWN),
    F(FC_CAN_BUS_OFF_BASE + 0), F(FC_CAN_BUS_OFF_BASE + 1), F(FC_CAN_BUS_OFF_BASE + 2), F(FC_CAN_BUS_OFF_BASE + 3),
    F(FC_ECU_TX_FAILED),
};
#undef W
#undef F
constexpr size_t kTrackCount = sizeof(gTracks) / sizeof(gTracks[0]);

// RAM copy of the EEPROM log; read by faultLogCopy() under the params lock.
FaultRecord gLog[kFaultSlots];
bool gValid[kFaultSlots];
bool gDirty[kFaultSlots];
uint32_t gMaxSeq = 0;
int gNewestSlot = -1;

bool gBegun = false;
bool gStorage = false;
bool gClearRequested = false;
uint16_t gBoot = 0;
uint32_t gLastTickMs = 0;
uint32_t gLastFlushMs = 0;
uint32_t gLastTxFailed = 0;
uint32_t gTxFailedChangeMs = 0;  // last increase of ecu_tx_failed (updated every 300 ms only)
bool gClockSet = false;
uint32_t gEpochBase = 0;  // wall clock at uptime 0

void begin() {
    gBegun = true;
    memset(gValid, 0, sizeof gValid);
    memset(gDirty, 0, sizeof gDirty);
    gStorage = eepromReady() && eepromSize() >= FaultStorage::kEndAddress;
    if (!gStorage) {
        VCU_LOG("[FAULT] no EEPROM: the fault log is kept until restart only\n");
        ParamsGuard guard;
        params::faults.fault_boot = 0;
        return;
    }
    size_t count = 0;
    for (size_t i = 0; i < kFaultSlots; ++i) {
        FaultRecord r;
        if (FaultStorage::readSlot(i, r)) {
            gLog[i] = r;
            gValid[i] = true;
            count++;
            if (gNewestSlot < 0 || r.seq > gMaxSeq) {
                gMaxSeq = r.seq;
                gNewestSlot = (int)i;
            }
        }
    }
    gBoot = FaultStorage::nextBoot();
    {
        ParamsGuard guard;
        params::faults.fault_boot = gBoot;
    }
    VCU_LOG("[FAULT] log: %u entries, boot %u\n", (unsigned)count, (unsigned)gBoot);
}

uint32_t epochAt(uint32_t uptimeS) {
    return gClockSet ? gEpochBase + uptimeS : 0U;
}

int16_t x10(float v) {
    if (!isfinite(v)) return 0;
    const float r = v * 10.0f;
    return (int16_t)(r > 32767.0f ? 32767 : r < -32768.0f ? -32768 : lroundf(r));
}

uint16_t ux10(float v) {
    if (!isfinite(v) || v < 0.0f) return 0;
    const float r = v * 10.0f;
    return (uint16_t)(r > 65535.0f ? 65535 : lroundf(r));
}

void freezeFrame(FaultRecord &r) {
    const params::BatterySignals &b = params::battery;
    r.vehicle_state = b.vehicle_state;
    r.speed_x10 = x10(params::vehicle.vehicle_reference_speed);
    r.soc_x10 = ux10(b.soc_pct);
    r.pack_v_x10 = ux10(b.pack_voltage_v);
    r.pack_a_x10 = x10(b.pack_current_a);
    r.cell_v_min_mv = (uint16_t)lroundf(isfinite(b.cell_v_min) && b.cell_v_min > 0 ? b.cell_v_min * 1000.0f : 0.0f);
    r.cell_v_max_mv = (uint16_t)lroundf(isfinite(b.cell_v_max) && b.cell_v_max > 0 ? b.cell_v_max * 1000.0f : 0.0f);
    r.cell_t_min_c = (int8_t)(b.cell_t_min_c < -128 ? -128 : b.cell_t_min_c > 127 ? 127 : b.cell_t_min_c);
    r.cell_t_max_c = (int8_t)(b.cell_t_max_c < -128 ? -128 : b.cell_t_max_c > 127 ? 127 : b.cell_t_max_c);
    r.tmphs_c = params::tesla_sdu.tmphs;
    r.tmpm_c = params::tesla_sdu.tmpm;
    r.udc_x10 = ux10(params::tesla_sdu.udc);
    r.total_km = params::trip.trip_total_distance_km;
}

// Caller holds the params lock. Returns the slot to write now, or -1.
int occurrence(const Track &t, uint32_t nowMs) {
    const uint32_t nowS = nowMs / 1000U;
    for (size_t i = 0; i < kFaultSlots; ++i) {
        if (gValid[i] && gLog[i].boot == gBoot && gLog[i].code == t.code) {
            FaultRecord &r = gLog[i];
            if (r.count < 0xFFFFU) r.count++;
            r.last_s = nowS;
            r.detail = t.detail;
            gDirty[i] = true;  // written with the next flush
            return -1;
        }
    }
    const size_t slot = gNewestSlot < 0 ? 0U : ((size_t)gNewestSlot + 1U) % kFaultSlots;
    FaultRecord r;
    memset(&r, 0, sizeof r);
    r.seq = ++gMaxSeq;
    r.code = t.code;
    r.severity = t.severity;
    r.count = 1;
    r.boot = gBoot;
    r.first_s = nowS;
    r.last_s = nowS;
    r.epoch = epochAt(nowS);
    r.detail = t.detail;
    freezeFrame(r);
    r.magic = kFaultMagic;
    gLog[slot] = r;
    gValid[slot] = true;
    gDirty[slot] = false;
    gNewestSlot = (int)slot;
    VCU_LOG("[FAULT] %s %u detail 0x%lX\n", t.severity == FAULT_SEVERITY_FAULT ? "fault" : "warning",
            (unsigned)t.code, (unsigned long)t.detail);
    return (int)slot;
}

// Current condition of every tracked code (caller holds the params lock).
bool condition(uint16_t code, uint32_t nowMs, const uint32_t *lastRx, uint32_t txFailedNow, uint32_t &detail) {
    const params::BatterySignals &b = params::battery;
    const params::TeslaSduSignals &s = params::tesla_sdu;
    auto fresh = [&](RxSource src) { return rxFresh(src, nowMs); };
    auto lost = [&](RxSource src) { return lastRx[src] != 0 && !rxFresh(src, nowMs); };
    const bool sdu505 = fresh(RX_SDU_505);
    const bool derate = s.lasterr == 11 || s.lasterr == 12 || s.lasterr == 18;  // TMPHSMAX, CURRENTLIMIT, TMPMMAX
    detail = 0;
    if (code >= FC_BMS_DTC_BASE && code <= FC_BMS_DTC_BASE + 7) {
        detail = b.dtc_flags;
        return fresh(RX_BMS_41C) && (b.dtc_flags & (1U << (code - FC_BMS_DTC_BASE))) != 0;
    }
    if (code >= FC_CAN_BUS_OFF_BASE && code <= FC_CAN_BUS_OFF_BASE + 3) {
        const params::CanBusStatus *bus[] = {&params::can.can0, &params::can.can1, &params::can.can2, &params::can.can3};
        const params::CanBusStatus &c = *bus[code - FC_CAN_BUS_OFF_BASE];
        detail = c.tec;
        return c.up && c.bus_off;
    }
    switch (code) {
        case FC_BMS_WARN_CELL_OVERVOLTAGE: detail = (uint32_t)lroundf(b.cell_v_max * 1000.0f); return fresh(RX_BMS_41C) && b.warn_cell_overvoltage;
        case FC_BMS_WARN_CELL_UNDERVOLTAGE: detail = (uint32_t)lroundf(b.cell_v_min * 1000.0f); return fresh(RX_BMS_41C) && b.warn_cell_undervoltage;
        case FC_BMS_WARN_CELL_OVERTEMP: detail = (uint32_t)b.cell_t_max_c; return fresh(RX_BMS_41C) && b.warn_cell_overtemp;
        case FC_INVERTER_DERATE: detail = s.lasterr; return sdu505 && derate;
        case FC_INVERTER_ERROR: detail = s.lasterr; return sdu505 && s.lasterr != 0 && !derate;
        case FC_HEATSINK_TEMP_CRITICAL: detail = (uint32_t)s.tmphs; return params::cluster.heatsink_temp_critical;
        case FC_MOTOR_TEMP_CRITICAL: detail = (uint32_t)s.tmpm; return params::cluster.motor_temp_critical;
        case FC_LOST_BMS: return lost(RX_BMS_41A);
        case FC_LOST_INVERTER: return lost(RX_SDU_500);
        case FC_LOST_VEHICLE: return lost(RX_VEH_1A0);
        case FC_LOST_ZOMBIE: return lost(RX_ZS_437);
        case FC_BMS_STATE_FAULT: detail = b.bms_state; return fresh(RX_BMS_41D) && b.bms_state == 3;
        case FC_CONTACTOR_FAULT: detail = b.contactor_state; return fresh(RX_BMS_41C) && b.contactor_state == 7;
        case FC_CONTACTOR_DTC:
            detail = ((uint32_t)b.cm_dtc << 16) | ((uint32_t)b.positive_dtc << 8) | b.precharge_dtc;
            return fresh(RX_BMS_41F) && detail != 0;
        case FC_DCDC_FAULT: detail = b.dcdc_fault_bits; return fresh(RX_DCDC_210) && b.dcdc_fault_bits != 0;
        case FC_HEATER_FAULT: return fresh(RX_ZS_439) && b.heater_fault;
        case FC_ZOMBIE_ERROR: detail = b.vehicle_state; return fresh(RX_ZS_437) && b.vehicle_state == 8;
        case FC_ZOMBIE_FORCE_SHUTDOWN: return fresh(RX_ZS_437) && b.force_shutdown;
        case FC_ECU_TX_FAILED: detail = txFailedNow; return gTxFailedChangeMs != 0 && nowMs - gTxFailedChangeMs < 1000U;
        default: return false;
    }
}

}  // namespace

void faultService(uint32_t nowMs) {
    if (!gBegun) {
        begin();
        gLastTickMs = nowMs;
        gLastFlushMs = nowMs;
    }
    if (nowMs - gLastTickMs < TICK_MS) {
        return;
    }
    gLastTickMs = nowMs;

    int writeNow[4];
    size_t writeCount = 0;
    FaultRecord toWrite[4];
    bool flush = false;
    bool clear = false;
    uint32_t lastRx[RX_COUNT];
    rxSnapshot(lastRx);
    {
        ParamsGuard guard;
        if (gClearRequested) {
            gClearRequested = false;
            clear = true;
            memset(gValid, 0, sizeof gValid);
            memset(gDirty, 0, sizeof gDirty);
            gNewestSlot = -1;
            for (Track &t : gTracks) {
                t.active = false;  // still present conditions come back as new entries
                t.onTicks = 0;
                t.offTicks = 0;
            }
        }
        const uint32_t txFailedNow = params::can.ecu_tx_failed;
        if (txFailedNow != gLastTxFailed) {
            gTxFailedChangeMs = nowMs;
        }
        uint8_t faults = 0;
        uint8_t warnings = 0;
        for (Track &t : gTracks) {
            uint32_t detail = 0;
            const bool on = condition(t.code, nowMs, lastRx, txFailedNow, detail);
            bool occurred = false;
            if (on) {
                t.offTicks = 0;
                if (!t.active && ++t.onTicks >= DEBOUNCE_TICKS) {
                    t.active = true;
                    occurred = true;
                } else if (t.active && detail != t.detail && detail != 0 &&
                           (t.code == FC_INVERTER_ERROR || t.code == FC_INVERTER_DERATE || t.code == FC_CONTACTOR_DTC)) {
                    occurred = true;  // latched value changed to another error: new occurrence
                }
            } else {
                t.onTicks = 0;
                if (t.active && ++t.offTicks >= DEBOUNCE_TICKS) {
                    t.active = false;
                }
            }
            if (on) {
                t.detail = detail;
            }
            if (occurred) {
                params::faults.fault_seq++;
                const int slot = occurrence(t, nowMs);
                if (slot >= 0 && writeCount < 4) {
                    writeNow[writeCount] = slot;
                    toWrite[writeCount] = gLog[slot];
                    writeCount++;
                }
            }
            if (t.active) {
                (t.severity == FAULT_SEVERITY_FAULT ? faults : warnings)++;
            }
        }
        gLastTxFailed = txFailedNow;
        params::faults.fault_active_faults = faults;
        params::faults.fault_active_warnings = warnings;
        flush = nowMs - gLastFlushMs >= FLUSH_PERIOD_MS;
    }

    if (!gStorage) {
        return;
    }
    // EEPROM outside the lock (one page per entry, about 5 ms each).
    if (clear) {
        for (size_t i = 0; i < kFaultSlots; ++i) {
            FaultStorage::eraseSlot(i);
        }
        VCU_LOG("[FAULT] log cleared\n");
    }
    for (size_t i = 0; i < writeCount; ++i) {
        if (!FaultStorage::writeSlot((size_t)writeNow[i], toWrite[i])) {
            VCU_LOG("[FAULT] write FAILED (slot %d)\n", writeNow[i]);
        }
    }
    if (flush) {
        gLastFlushMs = nowMs;
        for (size_t i = 0; i < kFaultSlots; ++i) {
            FaultRecord copy;
            {
                ParamsGuard guard;
                if (!gDirty[i] || !gValid[i]) {
                    continue;
                }
                gDirty[i] = false;
                copy = gLog[i];
            }
            FaultStorage::writeSlot(i, copy);
        }
    }
}

void faultSetClock(uint32_t epochS, uint32_t nowMs) {
    gEpochBase = epochS - nowMs / 1000U;
    if (!gClockSet) {
        // entries of this boot written before the clock was known get their wall clock now
        for (size_t i = 0; i < kFaultSlots; ++i) {
            if (gValid[i] && gLog[i].boot == gBoot && gLog[i].epoch == 0U) {
                gLog[i].epoch = gEpochBase + gLog[i].first_s;
                gDirty[i] = true;
            }
        }
    }
    gClockSet = true;
    params::faults.fault_clock_set = true;
}

void faultRequestClear() {
    gClearRequested = true;
}

size_t faultLogCopy(FaultRecord *out, bool *active, size_t max) {
    ParamsGuard guard;
    size_t n = 0;
    // newest first: walk back from the newest slot
    for (size_t k = 0; k < kFaultSlots && n < max && gNewestSlot >= 0; ++k) {
        const size_t i = ((size_t)gNewestSlot + kFaultSlots - k) % kFaultSlots;
        if (!gValid[i]) {
            continue;
        }
        out[n] = gLog[i];
        active[n] = false;
        if (gLog[i].boot == gBoot) {
            for (const Track &t : gTracks) {
                if (t.code == gLog[i].code) {
                    active[n] = t.active;
                    break;
                }
            }
        }
        n++;
    }
    return n;
}

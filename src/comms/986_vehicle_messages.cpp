#include "986_vehicle_messages.h"
#include "can_utils.h"

static const float G_MS2 = 9.80665f;  // m/s2 per g

namespace params {
VehicleSignals vehicle;
}

bool decode986Vehicle0x2A8(const CANMessage &frame) {
    if (frame.id != 0x2A8 || frame.len < 8) {
        return false;
    }

    params::vehicle.frei_bremse_3_1 = readBitsLE(frame.data, 0, 1) != 0;
    const uint16_t rawLegacyFL = (uint16_t)readBitsLE(frame.data, 1, 15);
    params::vehicle.frei_bremse_3_2 = readBitsLE(frame.data, 16, 1) != 0;
    const uint16_t rawLegacyFR = (uint16_t)readBitsLE(frame.data, 17, 15);
    params::vehicle.frei_bremse_3_3 = readBitsLE(frame.data, 32, 1) != 0;
    const uint16_t rawLegacyRL = (uint16_t)readBitsLE(frame.data, 33, 15);
    params::vehicle.frei_bremse_3_4 = readBitsLE(frame.data, 48, 1) != 0;
    const uint16_t rawLegacyRR = (uint16_t)readBitsLE(frame.data, 49, 15);
    params::vehicle.wheel_speed_fl_legacy = rawLegacyFL * 0.01f;
    params::vehicle.wheel_speed_fr_legacy = rawLegacyFR * 0.01f;
    params::vehicle.wheel_speed_rl_legacy = rawLegacyRL * 0.01f;
    params::vehicle.wheel_speed_rr_legacy = rawLegacyRR * 0.01f;

    return true;
}

void encode986Vehicle0x2A8(CANMessage &frame) {
    frame.id = 0x2A8;
    frame.len = 8;
    for (uint8_t i = 0; i < 8; i++) {
        frame.data[i] = 0;
    }

    const uint16_t rawLegacyFL = clampU16((int32_t)(params::vehicle.wheel_speed_fl_legacy / 0.01f + 0.5f));
    const uint16_t rawLegacyFR = clampU16((int32_t)(params::vehicle.wheel_speed_fr_legacy / 0.01f + 0.5f));
    const uint16_t rawLegacyRL = clampU16((int32_t)(params::vehicle.wheel_speed_rl_legacy / 0.01f + 0.5f));
    const uint16_t rawLegacyRR = clampU16((int32_t)(params::vehicle.wheel_speed_rr_legacy / 0.01f + 0.5f));

    writeBitsLE(frame.data, 0, 1, params::vehicle.frei_bremse_3_1 ? 1U : 0U);
    writeBitsLE(frame.data, 1, 15, rawLegacyFL);
    writeBitsLE(frame.data, 16, 1, params::vehicle.frei_bremse_3_2 ? 1U : 0U);
    writeBitsLE(frame.data, 17, 15, rawLegacyFR);
    writeBitsLE(frame.data, 32, 1, params::vehicle.frei_bremse_3_3 ? 1U : 0U);
    writeBitsLE(frame.data, 33, 15, rawLegacyRL);
    writeBitsLE(frame.data, 48, 1, params::vehicle.frei_bremse_3_4 ? 1U : 0U);
    writeBitsLE(frame.data, 49, 15, rawLegacyRR);
}

bool decode986Vehicle0x1A0(const CANMessage &frame) {
    if (frame.id != 0x1A0 || frame.len < 8) {
        return false;
    }

    params::vehicle.tcs_intervention = readBitsLE(frame.data, 0, 1) != 0;
    params::vehicle.msr_request = readBitsLE(frame.data, 1, 1) != 0;
    params::vehicle.abs_intervention = readBitsLE(frame.data, 2, 1) != 0;
    params::vehicle.abd_intervention = readBitsLE(frame.data, 3, 1) != 0;
    params::vehicle.fdr_intervention = readBitsLE(frame.data, 4, 1) != 0;
    params::vehicle.asr_control_mode = (uint8_t)readBitsLE(frame.data, 5, 2);
    params::vehicle.fdr_lamp = readBitsLE(frame.data, 7, 1) != 0;
    params::vehicle.abs_warning_lamp = readBitsLE(frame.data, 8, 1) != 0;
    params::vehicle.fdr_lamp2 = readBitsLE(frame.data, 9, 1) != 0;
    params::vehicle.brake_warning_lamp = readBitsLE(frame.data, 10, 1) != 0;
    params::vehicle.brake_switch = readBitsLE(frame.data, 11, 1) != 0;
    params::vehicle.brake_switch_inverted = readBitsLE(frame.data, 12, 1) != 0;
    params::vehicle.rough_road_suppression = readBitsLE(frame.data, 13, 1) != 0;
    params::vehicle.rough_road_suppression_status = readBitsLE(frame.data, 14, 1) != 0;
    params::vehicle.handbrake_switch = readBitsLE(frame.data, 15, 1) != 0;
    params::vehicle.psm_button_lamp = readBitsLE(frame.data, 16, 1) != 0;
    params::vehicle.vehicle_reference_speed = readBitsLE(frame.data, 17, 15) * 0.01f;
    params::vehicle.tcs_intervention_slow = readBitsLE(frame.data, 32, 8) * 0.39f;
    params::vehicle.tcs_intervention_fast = readBitsLE(frame.data, 40, 8) * 0.39f;
    params::vehicle.br1_counter = (uint8_t)readBitsLE(frame.data, 48, 8);
    const uint8_t rawLat = (uint8_t)readBitsLE(frame.data, 56, 8);
    params::vehicle.lateral_acceleration = rawLat == 0U ? NAN : (rawLat * 0.1f - 12.8f) / G_MS2;
    return true;
}

void encode986Vehicle0x1A0(CANMessage &frame) {
    frame.id = 0x1A0;
    frame.len = 8;
    for (uint8_t i = 0; i < 8; i++) {
        frame.data[i] = 0;
    }

    const uint16_t rawVRef = (uint16_t)(clampU16((int32_t)(params::vehicle.vehicle_reference_speed / 0.01f + 0.5f)) & 0x7FFFU);
    const uint8_t rawTcsSlow = clampU8((int32_t)(params::vehicle.tcs_intervention_slow / 0.39f + 0.5f));
    const uint8_t rawTcsFast = clampU8((int32_t)(params::vehicle.tcs_intervention_fast / 0.39f + 0.5f));
    const float lat = params::vehicle.lateral_acceleration;
    const uint8_t rawLat = isfinite(lat) ? clampU8((int32_t)lroundf((lat * G_MS2 + 12.8f) / 0.1f)) : (uint8_t)0U;

    writeBitsLE(frame.data, 0, 1, params::vehicle.tcs_intervention ? 1U : 0U);
    writeBitsLE(frame.data, 1, 1, params::vehicle.msr_request ? 1U : 0U);
    writeBitsLE(frame.data, 2, 1, params::vehicle.abs_intervention ? 1U : 0U);
    writeBitsLE(frame.data, 3, 1, params::vehicle.abd_intervention ? 1U : 0U);
    writeBitsLE(frame.data, 4, 1, params::vehicle.fdr_intervention ? 1U : 0U);
    writeBitsLE(frame.data, 5, 2, params::vehicle.asr_control_mode);
    writeBitsLE(frame.data, 7, 1, params::vehicle.fdr_lamp ? 1U : 0U);
    writeBitsLE(frame.data, 8, 1, params::vehicle.abs_warning_lamp ? 1U : 0U);
    writeBitsLE(frame.data, 9, 1, params::vehicle.fdr_lamp2 ? 1U : 0U);
    writeBitsLE(frame.data, 10, 1, params::vehicle.brake_warning_lamp ? 1U : 0U);
    writeBitsLE(frame.data, 11, 1, params::vehicle.brake_switch ? 1U : 0U);
    writeBitsLE(frame.data, 12, 1, params::vehicle.brake_switch_inverted ? 1U : 0U);
    writeBitsLE(frame.data, 13, 1, params::vehicle.rough_road_suppression ? 1U : 0U);
    writeBitsLE(frame.data, 14, 1, params::vehicle.rough_road_suppression_status ? 1U : 0U);
    writeBitsLE(frame.data, 15, 1, params::vehicle.handbrake_switch ? 1U : 0U);
    writeBitsLE(frame.data, 16, 1, params::vehicle.psm_button_lamp ? 1U : 0U);
    writeBitsLE(frame.data, 17, 15, rawVRef);
    writeBitsLE(frame.data, 32, 8, rawTcsSlow);
    writeBitsLE(frame.data, 40, 8, rawTcsFast);
    writeBitsLE(frame.data, 48, 8, params::vehicle.br1_counter);
    writeBitsLE(frame.data, 56, 8, rawLat);
}

bool decode986Vehicle0x520(const CANMessage &frame) {
    if (frame.id != 0x520 || frame.len < 8) {
        return false;
    }

    params::vehicle.ambient_temperature = readBitsLE(frame.data, 24, 8) * 0.5f - 40.0f;
    const uint8_t rawOil = (uint8_t)readBitsLE(frame.data, 32, 8);
    params::vehicle.oil_pressure = rawOil == 0xFFU ? NAN : rawOil * 0.04f;
    params::vehicle.light_dimmer = (uint8_t)readBitsLE(frame.data, 8, 8);
    const uint8_t slot = (uint8_t)readBitsLE(frame.data, 42, 6);
    switch (readBitsLE(frame.data, 40, 2)) {
        case 0: params::vehicle.odometer_slot0 = slot; break;
        case 1: params::vehicle.odometer_slot1 = slot; break;
        case 2: params::vehicle.odometer_slot2 = slot; break;
        default: params::vehicle.odometer_slot3 = slot; break;
    }
    return true;
}

void encode986Vehicle0x520(CANMessage &frame) {
    frame.id = 0x520;
    frame.len = 8;
    for (uint8_t i = 0; i < 8; i++) {
        frame.data[i] = 0;
    }

    const uint8_t rawAmbient = clampU8((int32_t)((params::vehicle.ambient_temperature + 40.0f) / 0.5f + 0.5f));
    const float oil = params::vehicle.oil_pressure;
    const uint8_t rawOilPressure = isfinite(oil) ? clampU8((int32_t)(oil / 0.04f + 0.5f)) : (uint8_t)0xFFU;

    writeBitsLE(frame.data, 24, 8, rawAmbient);
    writeBitsLE(frame.data, 32, 8, rawOilPressure);
    writeBitsLE(frame.data, 8, 8, params::vehicle.light_dimmer);
    writeBitsLE(frame.data, 40, 2, 0U);  // slot 0 only
    writeBitsLE(frame.data, 42, 6, params::vehicle.odometer_slot0 & 0x3FU);
}

bool decode986Vehicle0x00C0(const CANMessage &frame) {
    if (frame.id != 0x00C0 || frame.len < 2) {
        return false;
    }

    // Issue #15: bits 5-15 are one signed 11-bit value; before, bit 15 was read as a separate
    // sign and the angle as 10 bit - 720 (centre showed -720 deg).
    params::vehicle.lenkwinkel_rb = signExtend(readBitsLE(frame.data, 5, 11), 11) * 2.5f;
    params::vehicle.lws_ok_rb = readBitsLE(frame.data, 4, 1) != 0;
    params::vehicle.lws_abgleich_rb = readBitsLE(frame.data, 3, 1) != 0;
    params::vehicle.frei_lenkwinkel_1_1_rb = readBitsLE(frame.data, 2, 1) != 0;
    params::vehicle.fine_check_rb = readBitsLE(frame.data, 1, 1) != 0;
    params::vehicle.coarse_check_rb = readBitsLE(frame.data, 0, 1) != 0;
    return true;
}

void encode986Vehicle0x00C0(CANMessage &frame) {
    frame.id = 0x00C0;
    frame.len = 2;
    for (uint8_t i = 0; i < 8; i++) {
        frame.data[i] = 0;
    }

    int32_t rawAngle = (int32_t)lroundf(params::vehicle.lenkwinkel_rb / 2.5f);
    if (rawAngle > 1023) {
        rawAngle = 1023;
    }
    if (rawAngle < -1024) {
        rawAngle = -1024;
    }
    writeBitsLE(frame.data, 5, 11, (uint32_t)rawAngle & 0x07FFU);
    writeBitsLE(frame.data, 4, 1, params::vehicle.lws_ok_rb ? 1U : 0U);
    writeBitsLE(frame.data, 3, 1, params::vehicle.lws_abgleich_rb ? 1U : 0U);
    writeBitsLE(frame.data, 2, 1, params::vehicle.frei_lenkwinkel_1_1_rb ? 1U : 0U);
    writeBitsLE(frame.data, 1, 1, params::vehicle.fine_check_rb ? 1U : 0U);
    writeBitsLE(frame.data, 0, 1, params::vehicle.coarse_check_rb ? 1U : 0U);
}

bool decode986Vehicle0x4A1(const CANMessage &frame) {
    if (frame.id != 0x4A1 || frame.len < 8) {
        return false;
    }

    params::vehicle.wheel_pulses_vl = (uint16_t)readBitsLE(frame.data, 0, 11);
    params::vehicle.abs2_counter = (uint8_t)readBitsLE(frame.data, 13, 3);
    params::vehicle.wheel_pulses_vr = (uint16_t)readBitsLE(frame.data, 16, 11);
    params::vehicle.abs2_init_ok = readBitsLE(frame.data, 29, 1) != 0;
    params::vehicle.wheel_pulses_hl = (uint16_t)readBitsLE(frame.data, 32, 11);
    params::vehicle.wheel_pulses_hr = (uint16_t)readBitsLE(frame.data, 48, 11);
    params::vehicle.abs2_time_ms = (uint8_t)(readBitsLE(frame.data, 30, 2) * 64U +
                                             readBitsLE(frame.data, 45, 3) * 8U +
                                             readBitsLE(frame.data, 61, 3));
    return true;
}

void encode986Vehicle0x4A1(CANMessage &frame) {
    frame.id = 0x4A1;
    frame.len = 8;
    for (uint8_t i = 0; i < 8; i++) {
        frame.data[i] = 0;
    }

    const uint8_t t = params::vehicle.abs2_time_ms;
    writeBitsLE(frame.data, 0, 11, params::vehicle.wheel_pulses_vl & 0x07FFU);
    writeBitsLE(frame.data, 13, 3, params::vehicle.abs2_counter & 0x07U);
    writeBitsLE(frame.data, 16, 11, params::vehicle.wheel_pulses_vr & 0x07FFU);
    writeBitsLE(frame.data, 29, 1, params::vehicle.abs2_init_ok ? 1U : 0U);
    writeBitsLE(frame.data, 30, 2, (t >> 6) & 0x03U);
    writeBitsLE(frame.data, 32, 11, params::vehicle.wheel_pulses_hl & 0x07FFU);
    writeBitsLE(frame.data, 45, 3, (t >> 3) & 0x07U);
    writeBitsLE(frame.data, 48, 11, params::vehicle.wheel_pulses_hr & 0x07FFU);
    writeBitsLE(frame.data, 61, 3, t & 0x07U);
}

bool decode986Vehicle0x510(const CANMessage &frame) {
    if (frame.id != 0x510 || frame.len < 8) {
        return false;
    }

    // Issue #14: the former 16-bit decode with offset -4100.17 included the valid bit 14
    // (-4100 km/h in the first second, 0.155 km/h at standstill).
    params::vehicle.vehicle_speed_510 = readBitsLE(frame.data, 0, 14) * 0.25f;
    params::vehicle.vehicle_speed_510_valid = readBitsLE(frame.data, 14, 1) != 0;
    params::vehicle.indicator_left = readBitsLE(frame.data, 20, 1) != 0;
    params::vehicle.indicator_right = readBitsLE(frame.data, 21, 1) != 0;
    params::vehicle.tempomat_button = readBitsLE(frame.data, 23, 1) != 0;
    params::vehicle.steeringwheel_button_up = readBitsLE(frame.data, 48, 1) != 0;
    params::vehicle.steeringwheel_button_down = readBitsLE(frame.data, 49, 1) != 0;
    return true;
}

void encode986Vehicle0x510(CANMessage &frame) {
    frame.id = 0x510;
    frame.len = 8;
    for (uint8_t i = 0; i < 8; i++) {
        frame.data[i] = 0;
    }

    uint16_t rawSpeed = clampU16((int32_t)(params::vehicle.vehicle_speed_510 / 0.25f + 0.5f));
    if (rawSpeed > 0x3FFFU) {
        rawSpeed = 0x3FFFU;
    }
    writeBitsLE(frame.data, 0, 14, rawSpeed);
    writeBitsLE(frame.data, 14, 1, params::vehicle.vehicle_speed_510_valid ? 1U : 0U);
    writeBitsLE(frame.data, 20, 1, params::vehicle.indicator_left ? 1U : 0U);
    writeBitsLE(frame.data, 21, 1, params::vehicle.indicator_right ? 1U : 0U);
    writeBitsLE(frame.data, 23, 1, params::vehicle.tempomat_button ? 1U : 0U);
    writeBitsLE(frame.data, 48, 1, params::vehicle.steeringwheel_button_up ? 1U : 0U);
    writeBitsLE(frame.data, 49, 1, params::vehicle.steeringwheel_button_down ? 1U : 0U);
}

bool decode986Vehicle0x440(const CANMessage &frame) {
    if (frame.id != 0x440 || frame.len < 8) {
        return false;
    }
    params::vehicle.prnd_pos = (uint8_t)readBitsLE(frame.data, 16, 8);
    return true;
}

void encode986Vehicle0x440(CANMessage &frame) {
    frame.id = 0x440;
    frame.len = 8;
    for (uint8_t i = 0; i < 8; i++) {
        frame.data[i] = 0;
    }
    writeBitsLE(frame.data, 16, 8, params::vehicle.prnd_pos);
}

bool decode986Vehicle0x560(const CANMessage &frame) {
    if (frame.id != 0x560 || frame.len < 8) {
        return false;
    }
    for (uint8_t i = 0; i < 8; i++) {
        params::vehicle.unknown_560[i] = frame.data[i];
    }
    return true;
}

void encode986Vehicle0x560(CANMessage &frame) {
    frame.id = 0x560;
    frame.len = 8;
    for (uint8_t i = 0; i < 8; i++) {
        frame.data[i] = params::vehicle.unknown_560[i];
    }
}

bool decode986Vehicle(const CANMessage &frame) {
    if (frame.ext || frame.rtr) {
        return false;
    }
    switch (frame.id) {
        case 0x2A8: return decode986Vehicle0x2A8(frame);
        case 0x1A0: return decode986Vehicle0x1A0(frame);
        case 0x520: return decode986Vehicle0x520(frame);
        case 0x00C0: return decode986Vehicle0x00C0(frame);
        case 0x4A1: return decode986Vehicle0x4A1(frame);
        case 0x510: return decode986Vehicle0x510(frame);
        case 0x440: return decode986Vehicle0x440(frame);
        case 0x560: return decode986Vehicle0x560(frame);
        default: return false;
    }
}

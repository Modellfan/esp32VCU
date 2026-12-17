/*
 * Page module split out of app.js (issue #52, review A-08): vehicle.
 * app.js calls window.VcuPages.vehicle(ui) once and passes the shared helpers below; the
 * page uses only what it receives.
 */
(function () {
  "use strict";
  window.VcuPages = window.VcuPages || {};
  window.VcuPages.vehicle = function (ui) {
  const state = ui.state;
  const CHARGE_SETTING_KEYS = ui.CHARGE_SETTING_KEYS;
  const SDU_BITFIELDS = ui.SDU_BITFIELDS;
  const SDU_ENUMS = ui.SDU_ENUMS;
  const currentTab = ui.currentTab;
  const ecuValuePopupMarkup = ui.ecuValuePopupMarkup;
  const ecuValueRow = ui.ecuValueRow;
  const escapeHtml = ui.escapeHtml;
  const firstNumericField = ui.firstNumericField;
  const formatPrndValue = ui.formatPrndValue;
  const isStaleField = ui.isStaleField;
  const porscheBitfieldValue = ui.porscheBitfieldValue;
  const porscheEnumValue = ui.porscheEnumValue;
  const porscheLiveBool = ui.porscheLiveBool;
  const porscheLiveInteger = ui.porscheLiveInteger;
  const porscheLiveNumber = ui.porscheLiveNumber;
  const porscheLiveRange = ui.porscheLiveRange;
  const porscheRows = ui.porscheRows;
  const porscheStatusValue = ui.porscheStatusValue;
  const porscheValue = ui.porscheValue;
  const resolveBatteryLevel = ui.resolveBatteryLevel;
  const resolveBatteryPowerKw = ui.resolveBatteryPowerKw;
  const resolveBatteryRangeKm = ui.resolveBatteryRangeKm;
  const withEngineeringSignals = ui.withEngineeringSignals;

  // TeensyBMS BMS_ContactorState (ZombieSlave_teensybms_dcdc_mvcu.dbc, VAL_ 1052)
  const CONTACTOR_STATES = {
    0: "Init", 1: "Open", 2: "Precharging", 3: "Closing", 4: "Closed", 5: "Opening", 6: "Opening precharge", 7: "Fault"
  };

  function porscheContactorValue() {
    const value = firstNumericField(state.live || {}, ["battery_contactor_state"]);
    if (value === null) {
      return porscheStatusValue("--");
    }
    return porscheStatusValue(CONTACTOR_STATES[value] || ("State " + value));
  }

  // 0x41F BMS_CONTACTOR_TELEMETRY (issue #2): positive, precharge and negative contactor plus the
  // first DTC that is set. "--" while 0x41F is not received (stale).
  const CONTACTOR_PART_STATES = { 0: "Init", 1: "Open", 2: "Closing", 3: "Closed", 4: "Opening", 5: "Fault" };

  function porscheContactorDetailValue() {
    const live = state.live || {};
    const keys = ["battery_positive_state", "battery_precharge_state", "battery_negative_closed"];
    if (keys.some(function (k) { return live[k] === undefined || live[k] === null || isStaleField(live, k); })) {
      return porscheStatusValue("--");
    }
    const part = function (v) { return CONTACTOR_PART_STATES[v] || String(v); };
    let text = "+ " + part(live.battery_positive_state) + " · Pre " + part(live.battery_precharge_state) +
      " · − " + (live.battery_negative_closed ? "Closed" : "Open");
    const dtc = [["CM", live.battery_cm_dtc], ["+", live.battery_positive_dtc], ["Pre", live.battery_precharge_dtc]]
      .filter(function (d) { return Number(d[1]) > 0; })[0];
    if (dtc) {
      text += " · DTC " + dtc[0] + " " + dtc[1];
    }
    return porscheStatusValue(text);
  }

  // Issue #62: TeensyBMS cell warnings (0x41C byte 6, clear by themselves) and DTC flags (byte 5,
  // bit 7 cell limit = FAULT until restart). "--" while 0x41C is stale.
  const BMS_WARNINGS = [["battery_warn_cell_overvoltage", "Cell overvoltage"],
    ["battery_warn_cell_undervoltage", "Cell undervoltage"], ["battery_warn_cell_overtemp", "Cell overtemperature"]];
  const BMS_DTC_NAMES = ["CAN send", "CAN init", "Pack", "Contactor", "Shunt", "Pack voltage mismatch",
    "Pack voltage invalid", "Cell limit"];

  function bmsStale(keys) {
    const live = state.live || {};
    return keys.some(function (k) { return live[k] === undefined || live[k] === null || isStaleField(live, k); });
  }

  function porscheBmsWarningValue() {
    const keys = BMS_WARNINGS.map(function (w) { return w[0]; });
    if (bmsStale(keys)) {
      return porscheStatusValue("--");
    }
    const live = state.live || {};
    const active = BMS_WARNINGS.filter(function (w) { return live[w[0]] === true; }).map(function (w) { return w[1]; });
    return porscheStatusValue(active.length ? active.join(", ") : "None");
  }

  function porscheBmsFaultValue() {
    if (bmsStale(["battery_dtc_flags"])) {
      return porscheStatusValue("--");
    }
    const flags = Number((state.live || {}).battery_dtc_flags) || 0;
    const names = BMS_DTC_NAMES.filter(function (_, bit) { return (flags & (1 << bit)) !== 0; });
    return porscheStatusValue(names.length ? names.join(", ") : "None");
  }

  function porscheSduUptimeValue() {
    const live = state.live || {};
    const seconds = firstNumericField(live, ["sdu_uptime_s"]);
    if (seconds !== null) {
      return porscheValue(seconds.toFixed(2).replace(/\.?0+$/, ""), "s");
    }
    const raw10ms = firstNumericField(live, ["sdu_uptime"]);
    if (raw10ms !== null) {
      return porscheValue((raw10ms / 100).toFixed(2).replace(/\.?0+$/, ""), "s");
    }
    return porscheValue("--", "");
  }

  function porscheReferencePhoto(src, alt) {
    return "<section class=\"pt-front-stage pt-reference-stage\" aria-label=\"" + escapeHtml(alt) + "\">" +
      "<img src=\"" + escapeHtml(src) + "\" alt=\"" + escapeHtml(alt) + "\">" +
    "</section>";
  }

  function porscheVehicleEngineMarkup() {
    return "<div class=\"pt-layout pt-layout-drive pt-layout-reference\">" +
      "<section class=\"pt-list\">" +
        porscheRows(withEngineeringSignals("engine", [
          { label: "Motor power", detail: "Inverter DC power", control: porscheLiveNumber(["sdu_power_kw"], 1, "kW") },
          { label: "DC voltage", detail: "Bus voltage", control: porscheLiveNumber(["sdu_udc"], 1, "V") },
          { label: "DC current", detail: "Bus current", control: porscheLiveNumber(["sdu_idc"], 1, "A") },
          { label: "Regen preset", detail: "Recovery level", control: porscheLiveNumber(["sdu_regenpreset"], 0, "%") },
          { label: "Pedal nominal", detail: "Pedal demand", control: porscheLiveNumber(["sdu_potnom"], 0, "%") },
          { label: "Selected direction", detail: "Drive direction", control: porscheEnumValue("sdu_seldir", SDU_ENUMS.VEHICLE_DIRS) },
          { label: "Heatsink temp", detail: "Thermal state", control: porscheLiveNumber(["sdu_tmphs"], 0, "\u00B0C") },
          { label: "Motor temp", detail: "Thermal state", control: porscheLiveNumber(["sdu_tmpm"], 0, "\u00B0C") },
          { label: "Operating mode", detail: "Drive state", control: porscheEnumValue("sdu_opmode", SDU_ENUMS.OPMODES) },
          { label: "Last error", detail: "Inverter fault", control: porscheEnumValue("sdu_lasterr", SDU_ENUMS.ERRORS) },
          { label: "Phase current 1", detail: "Phase current", control: porscheLiveNumber(["sdu_il1"], 1, "A"), engineeringOnly: true },
          { label: "Phase current 2", detail: "Phase current", control: porscheLiveNumber(["sdu_il2"], 1, "A"), engineeringOnly: true },
          { label: "Frequency", detail: "Output freq", control: porscheLiveNumber(["sdu_fstat"], 1, "Hz"), engineeringOnly: true },
          { label: "AC voltage", detail: "Motor output", control: porscheLiveNumber(["sdu_uac"], 1, "V"), engineeringOnly: true },
          { label: "Current limit", detail: "Phase limit", control: porscheLiveNumber(["sdu_ilmax"], 1, "A"), engineeringOnly: true },
          { label: "RMS current 1", detail: "RMS current", control: porscheLiveNumber(["sdu_il1rms"], 1, "A"), engineeringOnly: true },
          { label: "RMS current 2", detail: "RMS current", control: porscheLiveNumber(["sdu_il2rms"], 1, "A"), engineeringOnly: true },
          { label: "Boost calc", detail: "Boost value", control: porscheLiveInteger(["sdu_boostcalc"], "dig"), engineeringOnly: true },
          { label: "Field weak calc", detail: "Weakening calc", control: porscheLiveNumber(["sdu_fweakcalc"], 1, "Hz"), engineeringOnly: true },
          { label: "Potentiometer 1", detail: "Pedal raw", control: porscheLiveInteger(["sdu_pot"], "dig"), engineeringOnly: true },
          { label: "Potentiometer 2", detail: "Pedal raw", control: porscheLiveInteger(["sdu_pot2"], "dig"), engineeringOnly: true },
          { label: "Amp request", detail: "Request value", control: porscheLiveInteger(["sdu_amp"], "dig"), engineeringOnly: true },
          { label: "Angle", detail: "Rotor angle", control: porscheLiveNumber(["sdu_angle"], 1, "deg"), engineeringOnly: true },
          { label: "Rotor direction", detail: "Rotor direction", control: porscheEnumValue("sdu_rotordir", SDU_ENUMS.DIRS), engineeringOnly: true },
          { label: "PWM I/O", detail: "PWM state", control: porscheLiveInteger(["sdu_pwmio"], ""), engineeringOnly: true },
          { label: "CAN I/O", detail: "Input flags", control: porscheBitfieldValue("sdu_canio", SDU_BITFIELDS.CANIOS), engineeringOnly: true },
          { label: "Status", detail: "Status flags", control: porscheBitfieldValue("sdu_status", SDU_BITFIELDS.STATUS), engineeringOnly: true },
          { label: "CPU load", detail: "Processor load", control: porscheLiveNumber(["sdu_cpuload"], 0, "%"), engineeringOnly: true },
          { label: "DIN cruise", detail: "Digital input", control: porscheEnumValue("sdu_din_cruise", SDU_ENUMS.ONOFF), engineeringOnly: true },
          { label: "DIN start", detail: "Digital input", control: porscheEnumValue("sdu_din_start", SDU_ENUMS.ONOFF), engineeringOnly: true },
          { label: "DIN brake", detail: "Digital input", control: porscheEnumValue("sdu_din_brake", SDU_ENUMS.ONOFF), engineeringOnly: true },
          { label: "DIN motor protect", detail: "Digital input", control: porscheEnumValue("sdu_din_mprot", SDU_ENUMS.OKERR), engineeringOnly: true },
          { label: "DIN forward", detail: "Digital input", control: porscheEnumValue("sdu_din_forward", SDU_ENUMS.ONOFF), engineeringOnly: true },
          { label: "DIN reverse", detail: "Digital input", control: porscheEnumValue("sdu_din_reverse", SDU_ENUMS.ONOFF), engineeringOnly: true },
          { label: "DIN emergency stop", detail: "Digital input", control: porscheEnumValue("sdu_din_emcystop", SDU_ENUMS.OKERR), engineeringOnly: true },
          { label: "DIN overcurrent", detail: "Digital input", control: porscheEnumValue("sdu_din_ocur", SDU_ENUMS.OKERR), engineeringOnly: true },
          { label: "DIN desat", detail: "Digital input", control: porscheEnumValue("sdu_din_desat", SDU_ENUMS.OKERR), engineeringOnly: true },
          { label: "DIN BMS", detail: "Digital input", control: porscheEnumValue("sdu_din_bms", SDU_ENUMS.ONOFF), engineeringOnly: true },
          { label: "Cruise speed", detail: "Speed target", control: porscheLiveInteger(["sdu_cruisespeed"], "rpm"), engineeringOnly: true },
          { label: "Turns", detail: "Motor turns", control: porscheLiveInteger(["sdu_turns"], "turns"), engineeringOnly: true },
          { label: "Uptime", detail: "Run time", control: porscheSduUptimeValue(), engineeringOnly: true }
        ])) +
      "</section>" +
      porscheReferencePhoto("i/drive.webp", "Drive unit reference") +
    "</div>";
  }

  function porscheVehicleBatteryMarkup() {
    const level = resolveBatteryLevel(state.live || {});
    const power = resolveBatteryPowerKw(state.live || {}, level);
    return "<div class=\"pt-layout pt-layout-drive pt-layout-reference\">" +
      "<section class=\"pt-list\">" +
        porscheRows(withEngineeringSignals("battery", [
          { label: "Battery power", detail: "Pack power", control: porscheValue(power === null ? "--" : power.toFixed(1), "kW") },
          { label: "Pack voltage", detail: "Battery pack", control: porscheLiveNumber(["battery_pack_voltage_v"], 1, "V") },
          { label: "Pack current", detail: "Battery pack", control: porscheLiveNumber(["battery_pack_current_a"], 1, "A") },
          { label: "Cell voltage", detail: "Min \u2013 max", control: porscheLiveRange("battery_cell_v_min", "battery_cell_v_max", 2, "V") },
          { label: "Cell temperature", detail: "Min \u2013 max", control: porscheLiveRange("battery_cell_t_min_c", "battery_cell_t_max_c", 0, "\u00B0C") },
          { label: "Contactors", detail: "Contactor state", control: porscheContactorValue() },
          { label: "Contactor detail", detail: "Positive, precharge, negative", control: porscheContactorDetailValue() },
          { label: "BMS warnings", detail: "Clear by themselves", control: porscheBmsWarningValue() },
          { label: "BMS faults", detail: "Until BMS restart", control: porscheBmsFaultValue() },
          { label: "Battery charge", detail: "State level", control: porscheValue(level === null ? "--" : String(Math.round(level)), level === null ? "" : "%") },
          { label: "Range", detail: "Estimated range", control: porscheLiveInteger(["battery_range_km"], "km", level === null ? "--" : String(Math.round(resolveBatteryRangeKm(state.live || {}, level)))) }
        ])) +
      "</section>" +
      porscheReferencePhoto("i/battery.webp", "High-voltage battery reference") +
    "</div>";
  }

  // Charger page empty for now: the Zombie slave forwards no charger values (2026-11-16).
  // Charger page: no charger values on the bus (2026-11-16); in engineering mode the VCU's
  // charge settings (popup like Target charge) and the remaining signals.
  function porscheVehicleChargerMarkup() {
    const popup = state.styleTestPopup || "";
    const key = popup.indexOf("val:") === 0 ? popup.slice(4) : "";
    const popupMarkup = CHARGE_SETTING_KEYS.indexOf(key) !== -1 ? ecuValuePopupMarkup(key) : "";
    return "<div class=\"pt-layout pt-layout-drive pt-layout-reference" + (popupMarkup ? " has-popup" : "") + "\">" +
      "<section class=\"pt-list\">" +
        porscheRows(withEngineeringSignals("charger", [
          { label: "No charger data", detail: "Not sent on the bus", control: porscheStatusValue("--") }
        ].concat(CHARGE_SETTING_KEYS.map(ecuValueRow)))) +
      "</section>" +
      porscheReferencePhoto("i/charger.webp", "Charger reference") +
      popupMarkup +
    "</div>";
  }

  function porscheVehicleVehicleMarkup() {
    return "<div class=\"pt-layout pt-layout-drive pt-layout-reference\">" +
      "<section class=\"pt-list\">" +
        porscheRows(withEngineeringSignals("vehicle", [
          { label: "Vehicle speed", detail: "Wheel speed", control: porscheLiveNumber(["vehicle_speed_510"], 1, "km/h") },
          { label: "Steering angle", detail: "Wheel angle", control: porscheLiveNumber(["lenkwinkel_rb"], 1, "deg") },
          { label: "Lateral acceleration", detail: "PSM sensor, + = left", control: porscheLiveNumber(["lat_g"], 2, "g") },
          { label: "Outside temperature", detail: "Ambient air", control: porscheLiveNumber(["ambient_c"], 1, "\u00B0C") },
          // Issue #35 (drive test 2026-12-12): normal view = outside temperature plus driving data.
          { label: "Brake light switch", detail: "Brake pedal", control: porscheLiveBool(["brake_sw"], "On", "Off", "--"), engineeringOnly: true },
          { label: "Handbrake", detail: "Parking brake", control: porscheLiveBool(["handbrake"], "On", "Off", "--"), engineeringOnly: true },
          { label: "PSM lamp", detail: "Stability control", control: porscheLiveBool(["psm_button_lamp"], "On", "Off", "--"), engineeringOnly: true },
          { label: "Indicator left", detail: "Lamp state", control: porscheLiveBool(["indicator_left"], "On", "Off", "--"), engineeringOnly: true },
          { label: "Indicator right", detail: "Lamp state", control: porscheLiveBool(["indicator_right"], "On", "Off", "--"), engineeringOnly: true },
          { label: "Light dimmer", detail: "Instrument lighting", control: porscheLiveInteger(["light_dimmer"], ""), engineeringOnly: true },
          { label: "Gear position", detail: "Emulated", control: porscheStatusValue(formatPrndValue((state.live || {}).prnd_pos)), engineeringOnly: true }
        ])) +
      "</section>" +
      // Rear half with tail lights on (user 2026-12-16), framed like the home front view.
      "<section class=\"pt-front-stage\" aria-label=\"Vehicle rear view\"><img src=\"i/rear.webp\" alt=\"Vehicle rear view\"></section>" +
    "</div>";
  }

  function porscheVehicleSectionMarkup() {
    const tab = currentTab().label;
    if (tab === "Battery") {
      return porscheVehicleBatteryMarkup();
    }
    if (tab === "Charger") {
      return porscheVehicleChargerMarkup();
    }
    if (tab === "Vehicle") {
      return porscheVehicleVehicleMarkup();
    }
    return porscheVehicleEngineMarkup();
  }

  return { porscheVehicleSectionMarkup: porscheVehicleSectionMarkup };
  };
})();

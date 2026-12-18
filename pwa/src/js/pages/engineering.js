/*
 * Page module split out of app.js (issue #52, review A-08): engineering.
 * app.js calls window.VcuPages.engineering(ui) once and passes the shared helpers below; the
 * page uses only what it receives.
 */
(function () {
  "use strict";
  window.VcuPages = window.VcuPages || {};
  window.VcuPages.engineering = function (ui) {
  const state = ui.state;
  const clampNumber = ui.clampNumber;
  const currentTab = ui.currentTab;
  const escapeHtml = ui.escapeHtml;
  const guardSetKey = ui.guardSetKey;
  const isGuarded = ui.isGuarded;
  const net = ui.net;
  const porscheCheckbox = ui.porscheCheckbox;
  const porscheMenuValue = ui.porscheMenuValue;
  const porscheRadio = ui.porscheRadio;
  const porscheRows = ui.porscheRows;
  const porscheStagePollKeys = ui.porscheStagePollKeys;
  const porscheStatusValue = ui.porscheStatusValue;
  const porscheValue = ui.porscheValue;
  const porscheVerticalSliderVars = ui.porscheVerticalSliderVars;
  const renderView = ui.renderView;

  // ---------------------------------------------------------------- engineering pages
  // ECU (Wi-Fi, Emulation, Needle, CAN bus) and Devices (Zombie VCU, DC-DC), 2026-11-16.
  // Settable values use the Porsche menu style: row -> popup with the vertical slider of
  // "Target charge", radio options like "Chassis level", checkboxes for on/off.
  const ECU_VALUES = {
    cluster_needle_reverse: { label: "Reverse", detail: "Needle in R", min: 0, max: 9000, step: 10, unit: "", text: "Needle position while reverse is selected." },
    cluster_needle_neutral: { label: "Neutral", detail: "Needle in N, no data", min: 0, max: 9000, step: 10, unit: "", text: "Needle position in neutral and when inverter data is missing." },
    cluster_needle_offset: { label: "Zero power", detail: "Drive, 0 %", min: 0, max: 9000, step: 10, unit: "", text: "Needle position in drive without power." },
    cluster_needle_drive_max: { label: "Full power", detail: "Drive, 100 %", min: 0, max: 9000, step: 10, unit: "", text: "Needle position at full drive power." },
    cluster_needle_regen_min: { label: "Full regen", detail: "Drive, -100 %", min: 0, max: 9000, step: 10, unit: "", text: "Needle position at full regeneration." },
    cluster_needle_drive_offset: { label: "Drive offset", detail: "Added in drive with power", min: -500, max: 500, step: 5, unit: "", text: "Added to the needle in drive with power (limited to full power). Firmware value before: 30." },
    cluster_heatsink_critical_c: { label: "Heatsink critical", detail: "Coolant warning from", min: 40, max: 120, step: 1, unit: "°C", text: "Inverter heatsink temperature that switches the coolant warning on." },
    cluster_motor_critical_c: { label: "Motor critical", detail: "Coolant warning from", min: 60, max: 200, step: 1, unit: "°C", text: "Motor temperature that switches the coolant warning on." },
    engine_speed_rpm: { label: "Engine speed", detail: "Needle value", min: 0, max: 9000, step: 10, unit: "rpm", override: "rpm_override", text: "Fixed needle value. Auto: calculated from the power." },
    motor2_coolant_temperature: { label: "Coolant temperature", detail: "Gauge", min: -48, max: 142, step: 1, unit: "°C", override: "coolant_override", text: "Fixed coolant gauge value. Auto: motor temperature." },
    mo5_verbrauch_ul: { label: "Fuel consumption", detail: "Fuel gauge counter", min: 0, max: 32000, step: 100, unit: "µl", override: "fuel_override", text: "Fixed consumption counter. Auto: simulated consumption." },
    inlet_air_temperature: { label: "Inlet air temperature", detail: "Intake air", min: -48, max: 142, step: 1, unit: "°C", text: "Inlet air temperature sent by the engine emulation." },
    throttle_position_280: { label: "Throttle position", detail: "Throttle", min: 0, max: 100, step: 1, unit: "%", text: "Throttle position sent by the engine emulation." },
    pedal_position_1: { label: "Pedal position 1", detail: "Pedal sensor", min: 0, max: 100, step: 1, unit: "%", text: "Pedal position 1 sent by the engine emulation." },
    pedal_position_2: { label: "Pedal position 2", detail: "Pedal sensor", min: 0, max: 100, step: 1, unit: "%", text: "Pedal position 2 sent by the engine emulation." },
    mo1_inner_torque_pct: { label: "Inner torque", detail: "0x280 byte 1", min: 0, max: 99, step: 1, unit: "%", text: "Inner engine torque (MO1_Mi_Moment). Default 40.95 % (0x69) as the original DME." },
    mo1_loss_torque_pct: { label: "Loss torque", detail: "0x280 byte 6", min: 0, max: 99, step: 1, unit: "%", text: "Mechanical loss torque (MO1_Verlustmoment). Default 32.76 % (0x54) as the original DME." },
    mo5_oil_temp_c: { label: "Oil temperature", detail: "0x4E0 byte 5", min: -48, max: 142, step: 1, unit: "°C", text: "Oil temperature (MO5_Oeltemp). Default -48 °C (raw 0) as the 986 DME with the engine off." },
    barometric_pressure_mbar: { label: "Barometric pressure", detail: "Ambient pressure", min: 500, max: 1275, step: 5, unit: "mbar", text: "Barometric pressure sent by the engine emulation." },
    motor2_cruise_target_speed_kmh: { label: "Cruise target speed", detail: "Cruise control", min: 0, max: 250, step: 1, unit: "km/h", text: "Cruise control target speed." },
    motor2_idle_target_speed_rpm: { label: "Idle target speed", detail: "Idle", min: 0, max: 2000, step: 10, unit: "rpm", text: "Idle target speed." },
    motor2_limited_torque_percent: { label: "Limited torque", detail: "Torque limit", min: 0, max: 100, step: 1, unit: "%", text: "Limited torque." },
    motor2_min_torque_ignition_retard_percent: { label: "Min. torque ignition retard", detail: "Torque", min: 0, max: 100, step: 1, unit: "%", text: "Minimum torque with ignition retard." }
  };

  // VCU charge settings (charger page, engineering mode); /api/set, stored in the EEPROM.
  // Charge settings in the same menu style (added to ECU_VALUES).
  const ECU_CHARGE_VALUES = Object.assign(ECU_VALUES, {
    target_charge_pct: { label: "Target charge", detail: "Charge target", min: 50, max: 100, step: 1, unit: "%", endpoint: "/api/set", text: "Charge level at which charging stops." },
    ac_current_limit_a: { label: "AC current limit", detail: "Charge current", min: 6, max: 32, step: 1, unit: "A", endpoint: "/api/set", text: "Maximum AC charging current." },
    digital_pot_pct: { label: "Fuel gauge", detail: "Digital potentiometer", min: 0, max: 100, step: 1, unit: "%", endpoint: "/api/set", text: "Fuel gauge output (X9C103S)." }
  });

  const CHARGE_SETTING_KEYS = ["target_charge_pct", "ac_current_limit_a", "digital_pot_pct"];

  const ECU_OPTIONS = {
    motor2_coolant_temp_not_ok: { label: "Coolant warning", detail: "Warning lamp", override: "coolant_warning_override", options: [["auto", "Auto"], ["1", "On"], ["0", "Off"]] },
    motor2_cruise_control_status: { label: "Cruise control status", detail: "Status value", options: [["0", "0"], ["1", "1"], ["2", "2"], ["3", "3"]] },
    reset_calibration: { label: "Reset to defaults", detail: "Needle and temperatures", endpoint: "/api/set", options: [["1", "Reset"], ["0", "Cancel"]] },
    trip_reset: { label: "Reset total", detail: "Total trip to zero", endpoint: "/api/set", options: [["1", "Reset"], ["0", "Cancel"]] },
    fault_clear: { label: "Clear log", detail: "Delete all fault entries", endpoint: "/api/faults-clear", options: [["1", "Clear"], ["0", "Cancel"]] }
  };

  const ECU_BOOLS = [
    ["check_engine_light", "Check engine light"], ["check_engine_light_bit1", "Check engine light bit 1"],
    ["reduced_power", "Reduced power"], ["fan_error", "Fan error"], ["mo5_heissl", "Hot light"],
    ["mo5_obd_2", "OBD lamp"], ["mo5_vorgluehen", "Glow plug lamp"], ["mo5_e_gas", "E-gas lamp"],
    ["mo5_klimakompr", "A/C compressor"], ["mo5_feld_kuehl", "Cooling field"], ["mo5_kliko_red", "A/C reduction"],
    ["mo5_ueberlverb", "Consumption overflow"], ["mo1_idle", "Idle (pedal released)"], ["engine_stat_bool2", "Engine status bit 2"],
    ["engine_stat_bool5", "Engine status bit 5"], ["engine_stat_bool6", "Engine status bit 6"],
    ["engine_stat_bool7", "Engine status bit 7"], ["motor2_brake_light_switch", "Brake light switch"],
    ["motor2_brake_test_switch", "Brake test switch"], ["motor2_ac_compressor_active", "A/C compressor active"],
    ["motor2_normal_operation_active", "Normal operation"], ["motor2_drivetrain_coordinator_active", "Drivetrain coordinator"],
    ["motor2_speed_limiter_selected", "Speed limiter selected"], ["motor2_cruise_control_regulating", "Cruise control regulating"],
    ["motor2_sport_error", "Sport error"], ["motor2_offroad_mode_active", "Offroad mode"]
  ];

  const NEEDLE_KEYS = ["cluster_needle_reverse", "cluster_needle_neutral", "cluster_needle_offset",
    "cluster_needle_drive_max", "cluster_needle_regen_min", "cluster_needle_drive_offset"];

  const CRITICAL_KEYS = ["cluster_heatsink_critical_c", "cluster_motor_critical_c"];

  const OVERRIDE_FLAGS = { engine_speed_rpm: "rpm_override", motor2_coolant_temperature: "coolant_override",
    motor2_coolant_temp_not_ok: "coolant_warning_override", mo5_verbrauch_ul: "fuel_override" };

  const EMULATION_VALUE_KEYS = ["engine_speed_rpm", "motor2_coolant_temperature", "mo5_verbrauch_ul", "inlet_air_temperature",
    "throttle_position_280", "pedal_position_1", "pedal_position_2", "mo1_inner_torque_pct", "mo1_loss_torque_pct",
    "mo5_oil_temp_c", "barometric_pressure_mbar",
    "motor2_cruise_target_speed_kmh", "motor2_idle_target_speed_rpm", "motor2_limited_torque_percent",
    "motor2_min_torque_ignition_retard_percent"];

  const WIFI_ROWS = [
    ["ap_ssid", "Access point", "SSID"], ["ap_ip", "Access point", "IP address"], ["ap_clients", "Access point", "Connected devices"],
    ["sta_ssid", "Home network", "SSID"], ["sta_connected", "Home network", "Connected"], ["sta_ip", "Home network", "IP address"],
    ["uptime_ms", "Uptime", "Since restart"], ["reset_reason", "Reset reason", "Last restart"], ["free_heap", "Free memory", "Heap"]
  ];

  const VEHICLE_TAB_PAGES = { Engine: "engine", Battery: "battery", Charger: "charger", Vehicle: "vehicle" };

  function loadSignalsCatalog() {
    if (window.VcuSignals.loaded()) {
      return;
    }
    window.VcuSignals.load(function (path) {
      return net.getJson(path, { timeoutMs: 6000 });
    }).then(function () {
      renderView();
    }).catch(function () {
      // retried on the next render
    });
  }

  function valueDragging() {
    return state.valueDragUntil > Date.now();
  }

  function ecuNumber(key) {
    if ((valueDragging() || isGuarded(key)) && Object.prototype.hasOwnProperty.call(state.valueDraft, key)) {
      return state.valueDraft[key];
    }
    const value = Number((state.live || {})[key]);
    return Number.isFinite(value) ? value : null;
  }

  function ecuText(key, def) {
    const value = ecuNumber(key);
    const text = value === null ? "--" : String(Math.round(value)) + (def.unit ? " " + def.unit : "");
    if (def.override && (state.live || {})[def.override] !== true) {
      return "Auto" + (value === null ? "" : " (" + text + ")");
    }
    return text;
  }

  function sendEcu(key, value, endpoint) {
    const def = ECU_VALUES[key] || ECU_OPTIONS[key] || {};
    state.live = Object.assign({}, state.live || {});
    if (value === "auto") {
      delete state.valueDraft[key];
      delete state.setGuard[key];
      if (def.override) {
        state.live[def.override] = false;
      }
    } else {
      state.valueDraft[key] = value;
      state.live[key] = value;
      if (def.override) {
        state.live[def.override] = true;
      }
      guardSetKey(key);
    }
    net.set(key, value, endpoint || def.endpoint || "/api/set-ecu");
  }

  function ecuValueRow(key) {
    const def = ECU_VALUES[key];
    const menuKey = "val:" + key;
    return { label: def.label, detail: def.detail, control: porscheMenuValue(ecuText(key, def), true), menuKey: menuKey,
      active: state.styleTestPopup === menuKey, engineeringOnly: true };
  }

  function ecuOptionRow(key) {
    const def = ECU_OPTIONS[key];
    const menuKey = "opt:" + key;
    const live = state.live || {};
    let text = "";
    if (key === "reset_calibration") {
      text = "";
    } else if (def.override && live[def.override] !== true) {
      const now = live[key];
      text = "Auto" + (typeof now === "boolean" ? (now ? " (On)" : " (Off)") : "");
    } else {
      const value = live[key];
      const code = value === true ? "1" : value === false ? "0" : String(value);
      const match = def.options.filter(function (o) { return o[0] === code; })[0];
      text = match ? match[1] : (value === undefined ? "--" : String(value));
    }
    return { label: def.label, detail: def.detail, control: porscheMenuValue(text, true), menuKey: menuKey,
      active: state.styleTestPopup === menuKey, engineeringOnly: true };
  }

  function emulationManual() {
    if (state.emulationManual === null) {
      const live = state.live || {};
      state.emulationManual = ["rpm_override", "coolant_override", "coolant_warning_override", "fuel_override"]
        .some(function (key) { return live[key] === true; });
    }
    return state.emulationManual;
  }

  // Read-only row (Override off): the calculated / current value.
  function ecuReadRow(key, boolLabel) {
    const live = state.live || {};
    const def = ECU_VALUES[key] || ECU_OPTIONS[key] || { label: boolLabel || key, detail: key };
    let text = "--";
    const value = live[key];
    if (typeof value === "boolean") {
      text = value ? "On" : "Off";
    } else if (Number.isFinite(Number(value)) && value !== null && value !== "") {
      text = String(Math.round(Number(value))) + (def.unit ? " " + def.unit : "");
    }
    return { label: def.label, detail: OVERRIDE_FLAGS[key] ? "Auto" : def.detail, control: porscheStatusValue(text), engineeringOnly: true };
  }

  function ecuBoolRow(item) {
    const value = (state.live || {})[item[0]];
    const on = value === true || value === 1;
    return { label: item[1], detail: item[0], control: porscheCheckbox("ecu:" + item[0], on), engineeringOnly: true };
  }

  function readoutRow(label, detail, text, unit) {
    return { label: label, detail: detail, control: porscheValue(text, unit || ""), engineeringOnly: true };
  }

  // Remaining signals of a page (engineering mode), below the normal rows.
  function engineeringSignalRows(page, shownKeys) {
    if (!state.engineeringMode || !page) {
      return [];
    }
    if (!window.VcuSignals.loaded()) {
      loadSignalsCatalog();
      return [readoutRow("Loading signal list", "From the VCU", "--")];
    }
    const live = state.live || {};
    return window.VcuSignals.entriesFor(page, shownKeys).map(function (entry) {
      const stale = window.VcuSignals.isStale(entry, live);
      const formatted = stale ? { text: "--", unit: entry.unit } : window.VcuSignals.formatValue(entry, live);
      return {
        label: entry.label,
        detail: entry.label === entry.name ? "" : entry.name,
        control: porscheValue(formatted.text, formatted.unit,
          entry.type === "bool" || entry.type === "text" ? "" : entry.name),
        engineeringOnly: true
      };
    });
  }

  function engineeringSignalKeys(page, shownKeys) {
    if (!state.engineeringMode || !page || !window.VcuSignals.loaded()) {
      return [];
    }
    return window.VcuSignals.entriesFor(page, shownKeys).map(function (entry) { return entry.name; }).concat(["stale"]);
  }

  function withEngineeringSignals(page, rows) {
    return rows.concat(engineeringSignalRows(page, porscheStagePollKeys()));
  }

  // Keys shown by the hand-made rows of an ECU/Devices tab (not repeated below).
  function ecuShownKeys(tab) {
    if (tab === "Wi-Fi") {
      return WIFI_ROWS.map(function (r) { return r[0]; });
    }
    if (tab === "Emulation") {
      return EMULATION_VALUE_KEYS.concat(["motor2_coolant_temp_not_ok", "motor2_cruise_control_status"], CRITICAL_KEYS,
        ECU_BOOLS.map(function (b) { return b[0]; }), ["rpm_override", "coolant_override", "coolant_warning_override", "fuel_override"]);
    }
    if (tab === "Needle") {
      return NEEDLE_KEYS.concat(["cluster_needle_position", "cluster_power_percent_max", "cluster_sdu_data_ok", "sdu_seldir"]);
    }
    return [];
  }

  function ecuPage(tab) {
    return { "Wi-Fi": "wifi", Emulation: "emulation", Needle: "needle", "CAN bus": "can", "Zombie VCU": "zombie", "DC-DC": "dcdc" }[tab];
  }

  function ecuPollKeys() {
    const tab = currentTab().label;
    return ecuShownKeys(tab).concat(engineeringSignalKeys(ecuPage(tab), ecuShownKeys(tab)));
  }

  function ecuRows(tab) {
    const live = state.live || {};
    let rows = [];
    if (tab === "Wi-Fi") {
      rows = WIFI_ROWS.map(function (r) {
        const value = live[r[0]];
        let text = value === undefined || value === null || value === "" ? "--" : String(value);
        if (typeof value === "boolean") {
          text = value ? "Yes" : "No";
        } else if (r[0] === "uptime_ms" && Number.isFinite(Number(value))) {
          const minutes = Math.floor(Number(value) / 60000);
          text = Math.floor(minutes / 60) + " h " + (minutes % 60) + " min";
        }
        return readoutRow(r[1], r[2], text);
      });
    } else if (tab === "Emulation") {
      // "Override" off: every value is calculated (or the firmware default) and only shown;
      // on: each value opens its menu and is fixed until "Override" is switched off again.
      const manual = emulationManual();
      rows = [{ label: "Override", detail: manual ? "Values set by hand" : "Values calculated (auto)",
        control: porscheCheckbox("emu:override", manual), engineeringOnly: true }];
      if (manual) {
        rows = rows.concat(["engine_speed_rpm", "motor2_coolant_temperature"].map(ecuValueRow))
          .concat([ecuOptionRow("motor2_coolant_temp_not_ok")])
          .concat(EMULATION_VALUE_KEYS.slice(2).map(ecuValueRow))
          .concat([ecuOptionRow("motor2_cruise_control_status")])
          .concat(ECU_BOOLS.map(ecuBoolRow));
      } else {
        rows = rows.concat(["engine_speed_rpm", "motor2_coolant_temperature"].map(ecuReadRow))
          .concat([ecuReadRow("motor2_coolant_temp_not_ok")])
          .concat(EMULATION_VALUE_KEYS.slice(2).map(ecuReadRow))
          .concat([ecuReadRow("motor2_cruise_control_status")])
          .concat(ECU_BOOLS.map(function (b) { return ecuReadRow(b[0], b[1]); }));
      }
      rows = rows.concat(CRITICAL_KEYS.map(ecuValueRow), [ecuOptionRow("reset_calibration")]);
    } else if (tab === "Needle") {
      const dir = Number(live.sdu_seldir);
      const mode = live.cluster_sdu_data_ok !== true ? "No inverter data"
        : dir > 0 ? "Reverse" : dir === 0 ? "Neutral" : dir < 0 ? "Drive" : "--";
      const needle = ecuNumber("cluster_needle_position");
      const percent = function (key) {
        const value = Number(live[key]);
        return Number.isFinite(value) ? String(Math.round(value * 100)) : "--";
      };
      rows = [
        readoutRow("Needle now", mode, needle === null ? "--" : String(Math.round(needle))),
        readoutRow("Power share", "Of " + (348 * 300 / 1000).toFixed(1) + " kW drive / " + (348 * 100 / 1000).toFixed(1) + " kW regen", percent("cluster_power_percent_max"), "%")
      ].concat(NEEDLE_KEYS.map(ecuValueRow), [ecuOptionRow("reset_calibration")]);
    }
    return rows.concat(engineeringSignalRows(ecuPage(tab), ecuShownKeys(tab)));
  }

  function ecuValuePopupMarkup(key) {
    const def = ECU_VALUES[key];
    const current = ecuNumber(key);
    const value = clampNumber(current === null ? def.min : current, def.min, def.max, def.min);
    const vars = porscheVerticalSliderVars(value, def.min, def.max);
    return "<section class=\"pt-popup-layer\" aria-label=\"" + escapeHtml(def.label) + "\">" +
      "<div class=\"pt-popup-panel pt-popup-panel-vertical-slider\">" +
        "<div class=\"pt-popup-title\">" + escapeHtml(def.label) + "</div>" +
        "<div class=\"pt-vertical-slider-content\">" +
          "<div class=\"pt-vertical-slider-copy\">" +
            "<strong>" + escapeHtml(def.detail) + "</strong>" +
            "<p>" + escapeHtml(def.text) + "</p>" +
            "<p class=\"pt-vertical-slider-range\">" + def.min + " \u2013 " + def.max + (def.unit ? " " + escapeHtml(def.unit) : "") + "</p>" +
          "</div>" +
          "<div class=\"pt-vertical-slider-wrap\">" +
            "<div class=\"pt-vertical-slider\" role=\"slider\" tabindex=\"0\" aria-label=\"" + escapeHtml(def.label) +
              "\" aria-valuemin=\"" + def.min + "\" aria-valuemax=\"" + def.max + "\" aria-valuenow=\"" + escapeHtml(String(value)) +
              "\" data-pt-vertical-slider-key=\"val:" + key + "\" data-min=\"" + def.min + "\" data-max=\"" + def.max +
              "\" data-step=\"" + def.step + "\" style=\"--pt-vertical-slider-y: " + vars.y.toFixed(2) +
              "%; --pt-vertical-slider-fill: " + vars.fill.toFixed(2) + "%\">" +
                "<div class=\"pt-vertical-slider-track\"></div>" +
                "<div class=\"pt-vertical-slider-line\"></div>" +
                "<div class=\"pt-vertical-slider-badge\"><strong id=\"ptValueReadout\">" + escapeHtml(String(Math.round(value))) +
                  "</strong><span>" + escapeHtml(def.unit) + "</span></div>" +
            "</div>" +
          "</div>" +
        "</div>" +
      "</div>" +
    "</section>";
  }

  function ecuOptionPopupMarkup(key) {
    const def = ECU_OPTIONS[key];
    const live = state.live || {};
    const current = def.override && live[def.override] !== true ? "auto"
      : live[key] === true ? "1" : live[key] === false ? "0" : String(live[key]);
    return "<section class=\"pt-popup-layer\" aria-label=\"" + escapeHtml(def.label) + "\">" +
      "<div class=\"pt-popup-panel\">" +
        "<div class=\"pt-popup-title\">" + escapeHtml(def.label) + "</div>" +
        def.options.map(function (option) {
          const selected = key !== "reset_calibration" && key !== "trip_reset" && key !== "fault_clear" && option[0] === current;
          return "<button class=\"pt-popup-option\" type=\"button\" data-pt-option-key=\"opt:" + key +
            "\" data-pt-option-value=\"" + escapeHtml(option[0]) + "\" aria-pressed=\"" + (selected ? "true" : "false") + "\">" +
              "<span>" + escapeHtml(option[1]) + "</span>" +
              porscheRadio(selected) +
            "</button>";
        }).join("") +
      "</div>" +
    "</section>";
  }

  function ecuSectionMarkup() {
    const tab = currentTab().label;
    const popup = state.styleTestPopup || "";
    const popupMarkup = popup.indexOf("val:") === 0 && ECU_VALUES[popup.slice(4)] ? ecuValuePopupMarkup(popup.slice(4))
      : popup.indexOf("opt:") === 0 && ECU_OPTIONS[popup.slice(4)] ? ecuOptionPopupMarkup(popup.slice(4)) : "";
    // same split as the vehicle pages: list left, black picture area right (picture to come)
    return "<div class=\"pt-layout pt-layout-drive pt-layout-reference pt-layout-engineering" + (popupMarkup ? " has-popup" : "") + "\">" +
      "<section class=\"pt-list\">" + porscheRows(ecuRows(tab)) + "</section>" +
      "<section class=\"pt-front-stage pt-reference-stage\" aria-hidden=\"true\"></section>" +
      popupMarkup +
    "</div>";
  }

  return { CHARGE_SETTING_KEYS: CHARGE_SETTING_KEYS, ECU_VALUES: ECU_VALUES, NEEDLE_KEYS: NEEDLE_KEYS, OVERRIDE_FLAGS: OVERRIDE_FLAGS, VEHICLE_TAB_PAGES: VEHICLE_TAB_PAGES, ecuNumber: ecuNumber, ecuOptionPopupMarkup: ecuOptionPopupMarkup, ecuPollKeys: ecuPollKeys, ecuSectionMarkup: ecuSectionMarkup, ecuValuePopupMarkup: ecuValuePopupMarkup, ecuValueRow: ecuValueRow, emulationManual: emulationManual, engineeringSignalKeys: engineeringSignalKeys, sendEcu: sendEcu, valueDragging: valueDragging, withEngineeringSignals: withEngineeringSignals };
  };
})();

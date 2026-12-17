/*
 * Porsche style reference page ("styleTest") - TEMPLATE, not part of the productive PWA.
 * Moved out of pwa/src/js/app.js on 2026-12-17 (issue #52, user decision): the elements are kept
 * as a template for future pages (Drive with popups, Assistance switches, Trip card, Comfort climate).
 * Not built, not on the VCU. Values are hard-coded or mock (e.g. trip 459.9 km).
 *
 * Section 1: page and element markup (verbatim from app.js; they use app.js helpers such as
 * porscheRows, porscheValue, porscheMenuValue, porscheCheckbox, porscheRadio,
 * porscheVerticalSliderVars, porscheStyleChartMarkup, escapeHtml, clampNumber, state).
 * Section 2: the hooks that existed in app.js (state defaults and event handler parts).
 * To use: put the functions into a page module (see pwa/src/js/pages/*.js and VcuPages factory)
 * and re-add the handler parts. Screenshots: img/.
 */

// ===================================================================== 1. markup
  function porscheSwitch(on) {
    return "<span class=\"pt-switch" + (on ? " is-on" : "") + "\"><span></span></span>";
  }
  function porscheSeatIcon() {
    return "<span class=\"pt-seat-icon\"><span></span><span></span></span>";
  }
  function porscheBatteryPowerTile() {
    return {
      chartKey: "battery_power_kw",
      chartUnit: "kW",
      label: "Battery power",
      source: "styleTest",
      chartValue: function (live) {
        const level = resolveBatteryLevel(live || {});
        const power = resolveBatteryPowerKw(live || {}, level);
        return power === null ? NaN : power;
      },
      render: function (live) {
        const level = resolveBatteryLevel(live || {});
        return formatFixed(resolveBatteryPowerKw(live || {}, level), 1, "kW");
      }
    };
  }
  function porscheVehicleGraphic(mode) {
    const battery = mode === "trip" || mode === "comfort";
    const airflow = mode === "climate";
    const side = mode === "level";
    return "<div class=\"pt-car-scene pt-car-scene-" + escapeHtml(mode) + "\">" +
      "<div class=\"pt-dot-grid\"></div>" +
      "<svg class=\"pt-car\" viewBox=\"0 0 520 240\" role=\"img\" aria-label=\"Vehicle reference illustration\">" +
        "<defs>" +
          "<linearGradient id=\"ptCarPaint\" x1=\"0\" x2=\"1\"><stop offset=\"0\" stop-color=\"#15191c\"/><stop offset=\"0.46\" stop-color=\"#dce2e5\"/><stop offset=\"1\" stop-color=\"#6f777b\"/></linearGradient>" +
          "<linearGradient id=\"ptGreen\" x1=\"0\" x2=\"1\"><stop offset=\"0\" stop-color=\"#17d64d\"/><stop offset=\"1\" stop-color=\"#69ff77\"/></linearGradient>" +
        "</defs>" +
        "<g class=\"pt-car-shadow\"><ellipse cx=\"265\" cy=\"198\" rx=\"205\" ry=\"22\"/></g>" +
        "<path class=\"pt-car-body\" d=\"M60 160 C92 104 151 80 246 82 C332 84 411 111 466 148 C489 164 480 184 444 188 L118 189 C73 188 43 179 60 160 Z\"/>" +
        "<path class=\"pt-car-cabin\" d=\"M193 92 C241 76 318 82 370 126 L247 128 C217 126 194 115 193 92 Z\"/>" +
        "<path class=\"pt-car-line\" d=\"M88 160 C168 151 312 151 444 164\"/>" +
        "<circle class=\"pt-wheel\" cx=\"153\" cy=\"184\" r=\"34\"/><circle class=\"pt-wheel\" cx=\"394\" cy=\"184\" r=\"34\"/>" +
        "<circle class=\"pt-rim\" cx=\"153\" cy=\"184\" r=\"20\"/><circle class=\"pt-rim\" cx=\"394\" cy=\"184\" r=\"20\"/>" +
        (battery ? "<path class=\"pt-battery\" d=\"M239 137 h91 l-10 45 h-94 z\"/>" : "") +
        (side ? "<path class=\"pt-suspension\" d=\"M94 177 h340\"/><path class=\"pt-suspension\" d=\"M206 202 h150\"/><path class=\"pt-arrow\" d=\"M260 160 l18 18 h-36 z M260 221 l-18-18 h36 z\"/>" : "") +
        (airflow ? "<path class=\"pt-air\" d=\"M155 96 C211 40 319 45 390 96 M113 139 C193 91 323 93 428 135 M182 165 C238 135 314 136 369 163\"/>" : "") +
      "</svg>" +
    "</div>";
  }
  function porscheChassisPopupMarkup() {
    const options = ["Lift", "Medium", "Lowered", "Low"];
    return "<section class=\"pt-popup-layer\" aria-label=\"Chassis level options\">" +
      "<div class=\"pt-popup-panel\">" +
        "<div class=\"pt-popup-title\">Chassis level</div>" +
        options.map(function (option) {
          const selected = state.styleTestControls.chassisLevel === option;
          return "<button class=\"pt-popup-option\" type=\"button\" data-pt-option-key=\"chassisLevel\" data-pt-option-value=\"" +
            escapeHtml(option) +
            "\" aria-pressed=\"" + (selected ? "true" : "false") + "\">" +
              "<span>" + escapeHtml(option) + "</span>" +
              porscheRadio(selected) +
            "</button>";
        }).join("") +
      "</div>" +
    "</section>";
  }
  function porschePowerSteeringPopupMarkup() {
    const value = Math.round(state.styleTestControls.powerSteeringAssist);
    return "<section class=\"pt-popup-layer\" aria-label=\"Power steering assist\">" +
      "<div class=\"pt-popup-panel pt-popup-panel-slider\">" +
        "<div class=\"pt-popup-title\">Power steering</div>" +
        "<div class=\"pt-slider-content\">" +
          "<div class=\"pt-slider-readout\">" +
            "<span>Steering assist</span>" +
            "<strong id=\"ptPowerSteeringValue\">" + escapeHtml(String(value)) + "</strong>" +
            "<small>%</small>" +
          "</div>" +
          "<input class=\"pt-slider\" type=\"range\" min=\"0\" max=\"100\" step=\"1\" value=\"" +
            escapeHtml(String(value)) +
            "\" style=\"--pt-slider-fill: " + escapeHtml(String(value)) + "%\" data-pt-slider-key=\"powerSteeringAssist\" aria-label=\"Power steering assist\">" +
          "<div class=\"pt-slider-scale\"><span>Light</span><span>Firm</span></div>" +
        "</div>" +
      "</div>" +
    "</section>";
  }
  function porscheTargetChargePopupMarkup() {
    const min = 25;
    const max = 100;
    const value = Math.round(clampNumber(state.styleTestControls.targetChargePct, min, max, 85));
    const vars = porscheVerticalSliderVars(value, min, max);
    return "<section class=\"pt-popup-layer\" aria-label=\"Target charge setting\">" +
      "<div class=\"pt-popup-panel pt-popup-panel-vertical-slider\">" +
        "<div class=\"pt-popup-title\">General charging profile</div>" +
        "<div class=\"pt-vertical-slider-content\">" +
          "<div class=\"pt-vertical-slider-copy\">" +
            "<strong>Minimum charge</strong>" +
            "<p>Set charging target that the vehicle should reach as quickly as possible while charging.</p>" +
          "</div>" +
          "<div class=\"pt-vertical-slider-wrap\">" +
            "<div class=\"pt-vertical-slider\" role=\"slider\" tabindex=\"0\" aria-label=\"Target charge\" aria-valuemin=\"" +
              String(min) +
              "\" aria-valuemax=\"" +
              String(max) +
              "\" aria-valuenow=\"" +
              escapeHtml(String(value)) +
              "\" data-pt-vertical-slider-key=\"targetChargePct\" data-min=\"" +
              String(min) +
              "\" data-max=\"" +
              String(max) +
              "\" style=\"--pt-vertical-slider-y: " +
              escapeHtml(vars.y.toFixed(2)) +
              "%; --pt-vertical-slider-fill: " +
              escapeHtml(vars.fill.toFixed(2)) +
              "%\">" +
                "<div class=\"pt-vertical-slider-track\"></div>" +
                "<div class=\"pt-vertical-slider-line\"></div>" +
                "<div class=\"pt-vertical-slider-badge\"><strong id=\"ptTargetChargeValue\">" +
                  escapeHtml(String(value)) +
                  "</strong><span>%</span></div>" +
            "</div>" +
          "</div>" +
        "</div>" +
      "</div>" +
    "</section>";
  }
  function porscheDriveMarkup() {
    const batteryTile = porscheBatteryPowerTile();
    const batteryValue = numericChartValue(batteryTile);
    const batteryText = batteryValue === null ? "--" : String(Math.round(batteryValue));
    const isBatteryChartActive = state.chart.tile && state.chart.tile.source === "styleTest" && state.chart.tile.chartKey === batteryTile.chartKey;
    const isChassisPopupActive = state.styleTestPopup === "chassisLevel";
    const isPowerSteeringPopupActive = state.styleTestPopup === "powerSteeringAssist";
    const isTargetChargePopupActive = state.styleTestPopup === "targetChargePct";
    return "<div class=\"pt-layout pt-layout-drive" + (state.styleTestPopup ? " has-popup" : "") + "\">" +
      "<section class=\"pt-list\">" +
        porscheRows([
          { active: true, label: "Drive mode", detail: "Driving setup", control: porscheMenuValue("Normal") },
          { active: isBatteryChartActive, label: "Battery power", detail: "Live value", control: porscheValue(batteryText, "kW"), chartKey: batteryTile.chartKey },
          { active: isTargetChargePopupActive, label: "Target charge", detail: "Charge target", control: porscheMenuValue(String(Math.round(state.styleTestControls.targetChargePct)) + "%", true), menuKey: "targetChargePct" },
          { active: isChassisPopupActive, label: "Chassis level", detail: "Ride height", control: porscheMenuValue(state.styleTestControls.chassisLevel, true), menuKey: "chassisLevel" },
          { label: "Recuperation", detail: "Energy recovery", control: porscheMenuValue("On"), engineeringOnly: true },
          { label: "Electric Sport Sound", detail: "Sound profile", control: porscheCheckbox("electricSportSound", state.styleTestControls.electricSportSound) },
          { active: isPowerSteeringPopupActive, label: "Power steering", detail: "Steering assist", control: porscheMenuValue(String(Math.round(state.styleTestControls.powerSteeringAssist)) + "%", true), menuKey: "powerSteeringAssist" },
          { label: "Traction control", detail: "Wheel slip", control: porscheMenuValue("Normal") },
          { label: "Brake comfort", detail: "Pedal response", control: porscheCheckbox("brakeComfort", state.styleTestControls.brakeComfort) },
          { label: "Sport response", control: porscheMenuValue("Off") },
          { label: "Simulate host lost", detail: "Warning test", control: porscheCheckbox("simulateHostLost", state.styleTestControls.simulateHostLost) },
          { label: "Simulate plug connected", detail: "Plug test", control: porscheCheckbox("simulatePlugConnected", state.styleTestControls.simulatePlugConnected) }
        ]) +
      "</section>" +
      "<section class=\"pt-front-stage\" aria-label=\"Front vehicle image\">" +
        "<img src=\"i/front.webp\" alt=\"Front vehicle reference\">" +
      "</section>" +
      (isBatteryChartActive ? porscheStyleChartMarkup(batteryTile, "is-full") : "") +
      (isChassisPopupActive ? porscheChassisPopupMarkup() : "") +
      (isPowerSteeringPopupActive ? porschePowerSteeringPopupMarkup() : "") +
      (isTargetChargePopupActive ? porscheTargetChargePopupMarkup() : "") +
    "</div>";
  }
  function porscheAssistanceMarkup() {
    return "<div class=\"pt-layout pt-layout-assistance\">" +
      "<section class=\"pt-cardless-panel\">" +
        "<div class=\"pt-back-title\"><span>&lt;</span><strong>Porsche Active Ride</strong></div>" +
        porscheRows([
          { label: "Entry height", control: porscheSwitch(true) },
          { label: "Cornering comfort", detail: "Only available in chassis Normal", control: porscheSwitch(true) },
          { label: "Pitch comfort", detail: "Only available in chassis Normal", control: porscheSwitch(true) }
        ]) +
      "</section>" +
      porscheVehicleGraphic("comfort") +
    "</div>";
  }
  function porscheTripMarkup() {
    return "<div class=\"pt-layout pt-layout-trip\">" +
      "<section class=\"pt-trip-list\">" +
        "<div class=\"pt-trip-head\">Trip since 13:20</div>" +
        porscheRows([
          { label: "5:03 h", detail: "Driving time", value: "" },
          { label: "459.9 km", detail: "Distance", value: "" },
          { label: "24.2 kWh/100 km", detail: "Average consumption", value: "" },
          { label: "92 km/h", detail: "Average speed", value: "" }
        ]) +
        "<div class=\"pt-trip-foot\">Trip since charging</div>" +
      "</section>" +
      porscheVehicleGraphic("trip") +
    "</div>";
  }
  function porscheComfortMarkup() {
    return "<div class=\"pt-layout pt-layout-comfort\">" +
      "<section class=\"pt-climate-menu\"><strong>Diffus</strong><strong>Fokuseret</strong><strong class=\"active\">Individual</strong></section>" +
      porscheVehicleGraphic("climate") +
      "<section class=\"pt-climate-controls\">" +
        "<div class=\"pt-temp\"><button>^</button><strong>16.5</strong><button>v</button></div>" +
        "<div class=\"pt-auto\"><button>^</button><strong>AUTO</strong><span>*</span><button>v</button></div>" +
        "<div class=\"pt-auto\"><button>^</button><strong>AUTO</strong><span>*</span><button>v</button></div>" +
        "<div class=\"pt-temp\"><button>^</button><strong>24.0</strong><button>v</button></div>" +
      "</section>" +
      "<div class=\"pt-seat-left\">" + porscheSeatIcon() + porscheSeatIcon() + "</div>" +
      "<div class=\"pt-seat-right\">" + porscheSeatIcon() + porscheSeatIcon() + "</div>" +
    "</div>";
  }

// ===================================================================== 2. hooks in app.js

/* --- state: styleTestControls (defaults of the reference controls) ---
    styleTestControls: {
      brakeComfort: false,
      chassisLevel: "Medium",
      electricSportSound: true,
      powerSteeringAssist: 72,
      simulateHostLost: false,
      simulatePlugConnected: false,
      targetChargePct: 85
    },
*/

/* --- findCurrentChartTile(): battery power chart of the reference Drive tab ---
    if (state.section === "styleTest" && chartKey === "battery_power_kw") {
      return porscheBatteryPowerTile();
    }
*/

/* --- isCurrentTabChartable(): styleTest is chartable ---
    return isCurrentTabTileBoard() || hasCurrentTabChartableRows() || state.section === "styleTest";
*/

/* --- renderRows(): styleTest uses the Porsche stage ---
    if (state.section === "styleTest" || state.section === "stopwatch" ||
*/

/* --- renderStyleTestStage(): tabs of the reference page ---
      : state.section === "stopwatch"
      ? porscheStopwatchMarkup()
      : tab === "Assistance"
        ? porscheAssistanceMarkup()
        : tab === "Trip"
          ? porscheTripMarkup()
          : tab === "Comfort"
            ? porscheComfortMarkup()
            : porscheDriveMarkup();
*/

/* --- vertical slider pointer handler: demo target charge (key targetChargePct) ---
      if (key !== "targetChargePct") {
        return;
      }
      const min = Number(slider.getAttribute("data-min")) || 0;
      const max = Number(slider.getAttribute("data-max")) || 100;
      const rect = slider.getBoundingClientRect();
      const ratio = clampNumber((clientY - rect.top) / Math.max(1, rect.height), 0, 1, 0);
      const value = Math.round(max - ratio * (max - min));
      const boundedValue = clampNumber(value, min, max, state.styleTestControls.targetChargePct);
      const vars = porscheVerticalSliderVars(boundedValue, min, max);
      state.styleTestControls.targetChargePct = boundedValue;
      slider.style.setProperty("--pt-vertical-slider-y", vars.y.toFixed(2) + "%");
      slider.style.setProperty("--pt-vertical-slider-fill", vars.fill.toFixed(2) + "%");
      slider.setAttribute("aria-valuenow", String(Math.round(boundedValue)));
      const readout = document.getElementById("ptTargetChargeValue");
      if (readout) {
        readout.textContent = String(Math.round(boundedValue));
      }
*/

/* --- click handler: chassis level option ---
        if (key === "chassisLevel") {
          state.styleTestControls.chassisLevel = value;
          state.styleTestPopup = null;
          renderStyleTestStage();
        }
*/

/* --- click handler: checkboxes of the reference controls (sound, brake comfort, simulations) ---
      const checkboxRow = event.target.closest(".pt-row");
      const checkbox = event.target.closest(".pt-checkbox[data-pt-checkbox]") ||
        (checkboxRow ? checkboxRow.querySelector(".pt-checkbox[data-pt-checkbox]") : null);
      if (!checkbox) {
        return;
      }
      const key = checkbox.getAttribute("data-pt-checkbox");
      if (!Object.prototype.hasOwnProperty.call(state.styleTestControls, key)) {
        return;
      }
      state.styleTestControls[key] = !state.styleTestControls[key];
      renderStyleTestStage();
      updateTopbarTime();
*/

/* --- input/change handlers: horizontal slider (power steering popup) ---
    styleTestStage.addEventListener("input", function (event) {
      const slider = event.target.closest(".pt-slider[data-pt-slider-key]");
      if (!slider) {
        return;
      }
      const key = slider.getAttribute("data-pt-slider-key");
      const value = clampNumber(Number(slider.value), 0, 100, state.styleTestControls.powerSteeringAssist);
      if (key === "powerSteeringAssist") {
        state.styleTestControls.powerSteeringAssist = value;
        slider.style.setProperty("--pt-slider-fill", String(Math.round(value)) + "%");
        const readout = document.getElementById("ptPowerSteeringValue");
        if (readout) {
          readout.textContent = String(Math.round(value));
        }
      }
    });
    styleTestStage.addEventListener("change", function (event) {
      const slider = event.target.closest(".pt-slider[data-pt-slider-key]");
      if (!slider) {
        return;
      }
      const key = slider.getAttribute("data-pt-slider-key");
      if (key === "powerSteeringAssist") {
        state.styleTestControls.powerSteeringAssist = clampNumber(Number(slider.value), 0, 100, state.styleTestControls.powerSteeringAssist);
        renderStyleTestStage();
      }
    });
*/

/* --- keydown handler: arrow keys on the demo target charge slider ---
      if (verticalSlider) {
        const key = verticalSlider.getAttribute("data-pt-vertical-slider-key");
        if (key !== "targetChargePct") {
          return;
        }
        const min = Number(verticalSlider.getAttribute("data-min")) || 0;
        const max = Number(verticalSlider.getAttribute("data-max")) || 100;
        let delta = 0;
        if (event.key === "ArrowUp" || event.key === "ArrowRight") {
          delta = 1;
        } else if (event.key === "ArrowDown" || event.key === "ArrowLeft") {
          delta = -1;
        } else if (event.key === "PageUp") {
          delta = 5;
        } else if (event.key === "PageDown") {
          delta = -5;
        } else {
          return;
        }
        event.preventDefault();
        state.styleTestControls.targetChargePct = clampNumber(state.styleTestControls.targetChargePct + delta, min, max, state.styleTestControls.targetChargePct);
        renderStyleTestStage();
        return;
      }
*/

/* --- updateTopbarTime(): simulated host lost / plug connected ---
    const simulateHostLost = state.section === "styleTest" && state.styleTestControls.simulateHostLost;
    const simulatePlugConnected = state.section === "styleTest" && state.styleTestControls.simulatePlugConnected;
    if (state.error || simulateHostLost || apiMismatch()) {
*/

/* --- updateTopbarTime(): simulated plug ---
    if (simulatePlugConnected || resolveChargeCableConnected(state.live || {})) {
*/

/* --- renderView(): styleTest is a Porsche stage ---
    const isStyleTest = state.section === "styleTest";
    const isPorscheStage = isStyleTest || state.section === "stopwatch" ||
*/

/* --- porscheStagePollKeys(): fields of the reference Drive tab ---
    if (state.section === "styleTest") {
      return [
        "battery_pack_power_kw",
        "sdu_udc",
        "sdu_idc"
      ];
    }
*/

/* --- visibleLiveFields(): styleTest ---
    } else if (state.section === "vehicle" || state.section === "stopwatch" || state.section === "styleTest") {
*/

/* --- sections: styleTest (only the Drive tab was registered) ---
    styleTest: {
      image: "a/i_sdu.svg",
      tabs: [
        {
          label: "Drive",
          title: "Porsche Drive Reference",
          subtitle: "Reference recreation test page.",
          rows: [],
          hero: []
        }
      ]
    },
*/

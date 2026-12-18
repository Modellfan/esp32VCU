/*
 * Fault log page and overlay (issue #61, VCU-REQ-027). The VCU keeps the log (GET /api/faults);
 * /api/live carries fault_seq, which rises with every occurrence, so the page reloads the log
 * only then. Overlay over the menu: a fault on every new occurrence, the same warning at most
 * once per drive (VCU start). Closes with X or a tap beside it, like the other popups.
 * Texts per code: js/faults.js.
 */
(function () {
  "use strict";
  window.VcuPages = window.VcuPages || {};
  window.VcuPages.faults = function (ui) {
  const state = ui.state;
  const net = ui.net;
  const escapeHtml = ui.escapeHtml;
  const porscheRows = ui.porscheRows;
  const porscheStatusValue = ui.porscheStatusValue;
  const porscheMenuValue = ui.porscheMenuValue;
  const ecuOptionPopupMarkup = ui.ecuOptionPopupMarkup;
  const rerender = ui.rerender;
  const withEngineeringSignals = ui.withEngineeringSignals;
  const texts = window.VcuFaultTexts;

  const log = { boot: null, entries: [], clockSet: false, loaded: false };
  let lastSeq = null;
  let loading = false;
  let reloadAgain = false;
  let clockSentAt = 0;
  const counts = {};          // entry seq -> count already seen
  const warnedThisDrive = {}; // "boot:code" of warnings already shown
  const queue = [];
  let overlay = null;

  // ---------------------------------------------------------------- data

  function onLive(live) {
    if (!live) {
      return;
    }
    if (live.fault_clock_set === false && Date.now() - clockSentAt > 30000) {
      clockSentAt = Date.now();
      net.set("clock_epoch", Math.floor(Date.now() / 1000), "/api/set");
    }
    const seq = Number(live.fault_seq);
    // reload on a new occurrence and once the clock is set (entries of this drive get their date)
    const clockJustSet = live.fault_clock_set === true && log.loaded && !log.clockSet;
    if ((Number.isFinite(seq) && seq !== lastSeq) || clockJustSet) {
      lastSeq = seq;
      log.clockSet = live.fault_clock_set === true;
      load();
    }
  }

  async function load() {
    if (loading) {
      reloadAgain = true;
      return;
    }
    loading = true;
    try {
      const data = await net.getJson("/api/faults", { timeoutMs: 3000 });
      const entries = Array.isArray(data.entries) ? data.entries : [];
      const first = !log.loaded;
      log.boot = data.boot;
      log.entries = entries;
      log.clockSet = !!data.clock_set;
      log.loaded = true;
      entries.forEach(function (e) {
        const seen = counts[e.seq];
        counts[e.seq] = e.count;
        if (e.boot !== data.boot) {
          return;
        }
        // first load: only what is active now; afterwards every new entry or higher count
        const occurred = first ? !!e.active : seen === undefined || e.count > seen;
        if (occurred) {
          announce(e, data.boot);
        }
      });
      if (state.section === "faults") {
        rerender();
      }
    } catch (_) {
      lastSeq = null;  // try again with the next live data
    } finally {
      loading = false;
      if (reloadAgain) {
        reloadAgain = false;
        load();
      }
    }
  }

  async function clearLog() {
    try {
      await net.getJson("/api/faults-clear", { timeoutMs: 3000, method: "POST", headers: { "X-VCU": "1" } });
    } catch (_) { /* the next load shows the state */ }
    log.entries = [];
    window.setTimeout(load, 300);
    rerender();
  }

  function exportLog() {
    const now = new Date();
    const pad = function (n) { return String(n).padStart(2, "0"); };
    const name = "vcu-faults-" + now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + "-" +
      pad(now.getHours()) + pad(now.getMinutes()) + ".json";
    const body = {
      exported: now.toISOString(),
      firmware: (state.live || {}).fw_version || "",
      boot: log.boot,
      entries: log.entries.map(function (e) {
        const t = texts.get(e.code);
        return Object.assign({ title: t.title, time: entryTime(e) }, e);
      })
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // ---------------------------------------------------------------- page

  function entryTime(e) {
    if (e.epoch > 0) {
      return new Date(e.epoch * 1000).toLocaleString([], { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    }
    const s = Number(e.first_s) || 0;
    return "Drive " + e.boot + " \u00B7 " + Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") + " min";
  }

  function entryRow(e) {
    const t = texts.get(e.code);
    const severity = e.severity === "fault" ? "fault" : "warning";
    const detail = entryTime(e) + (e.count > 1 ? " \u00B7 " + e.count + "\u00D7" : "") + (e.active ? " \u00B7 active" : "");
    return {
      label: t.title,
      detail: detail,
      icon: "<span class=\"pt-fault-dot is-" + severity + (e.active ? " is-active" : "") + "\"></span>",
      control: porscheStatusValue(severity === "fault" ? "Fault" : "Warning"),
      menuKey: "fault:" + e.seq,
      active: state.styleTestPopup === "fault:" + e.seq
    };
  }

  function freezeFrameLines(e) {
    const ff = e.ff || {};
    const n = function (v, d) { return Number.isFinite(Number(v)) ? Number(v).toFixed(d) : "--"; };
    return [
      ["Time", entryTime(e)],
      ["Occurrences", String(e.count) + (e.active ? " (active)" : "")],
      ["Code / detail", e.code + " / " + e.detail],
      ["Speed", n(ff.speed_kmh, 0) + " km/h"],
      ["State of charge", n(ff.soc_pct, 1) + " %"],
      ["Pack", n(ff.pack_v, 1) + " V \u00B7 " + n(ff.pack_a, 1) + " A"],
      ["Cell voltage", n(ff.cell_v_min, 3) + " \u2013 " + n(ff.cell_v_max, 3) + " V"],
      ["Cell temperature", n(ff.cell_t_min_c, 0) + " \u2013 " + n(ff.cell_t_max_c, 0) + " \u00B0C"],
      ["Inverter / motor", n(ff.tmphs_c, 0) + " / " + n(ff.tmpm_c, 0) + " \u00B0C"],
      ["DC link", n(ff.udc_v, 1) + " V"],
      ["Vehicle state", String(ff.vehicle_state)],
      ["Total distance", n(ff.total_km, 1) + " km"]
    ];
  }

  function detailPopupMarkup(e) {
    const t = texts.get(e.code);
    return "<section class=\"pt-popup-layer\" aria-label=\"" + escapeHtml(t.title) + "\">" +
      "<div class=\"pt-popup-panel pt-fault-detail\">" +
        "<div class=\"pt-popup-title\">" + escapeHtml(t.title) + "</div>" +
        "<div class=\"pt-fault-detail-body\">" +
          "<p>" + escapeHtml(t.text) + "</p>" +
          (t.action ? "<p class=\"pt-fault-action\">" + escapeHtml(t.action) + "</p>" : "") +
          "<dl>" + freezeFrameLines(e).map(function (l) {
            return "<dt>" + escapeHtml(l[0]) + "</dt><dd>" + escapeHtml(l[1]) + "</dd>";
          }).join("") + "</dl>" +
        "</div>" +
      "</div>" +
    "</section>";
  }

  function markup() {
    const popup = state.styleTestPopup || "";
    const live = state.live || {};
    const faults = Number(live.fault_active_faults) || 0;
    const warnings = Number(live.fault_active_warnings) || 0;
    const actions = [
      { label: "Export", detail: "Save the log as a file", control: porscheMenuValue("", true), menuKey: "fault-export" },
      { label: "Clear log", detail: "Delete all entries", control: porscheMenuValue("", true), menuKey: "opt:fault_clear",
        active: popup === "opt:fault_clear" }
    ];
    const rows = log.entries.length ? log.entries.map(entryRow)
      : [{ label: log.loaded ? "No entries" : "Loading", detail: "Fault log of the VCU", control: porscheStatusValue("--") }];
    const selected = popup.indexOf("fault:") === 0
      ? log.entries.filter(function (e) { return "fault:" + e.seq === popup; })[0] : null;
    return "<div class=\"pt-layout pt-layout-drive pt-layout-faults" + (popup ? " has-popup" : "") + "\">" +
      "<section class=\"pt-list\">" + porscheRows(withEngineeringSignals("faults", rows.concat(actions))) + "</section>" +
      "<section class=\"pt-fault-summary\" aria-label=\"Active\">" +
        "<div class=\"pt-fault-count is-fault\"><strong>" + faults + "</strong><span>active faults</span></div>" +
        "<div class=\"pt-fault-count is-warning\"><strong>" + warnings + "</strong><span>active warnings</span></div>" +
        "<small>" + log.entries.length + " entries \u00B7 drive " + (log.boot === null ? "--" : log.boot) + "</small>" +
      "</section>" +
      (selected ? detailPopupMarkup(selected) : "") +
      (popup === "opt:fault_clear" ? ecuOptionPopupMarkup("fault_clear") : "") +
    "</div>";
  }

  // ---------------------------------------------------------------- overlay

  function announce(e, boot) {
    if (e.severity !== "fault") {
      const key = boot + ":" + e.code;
      if (warnedThisDrive[key]) {
        return;
      }
      warnedThisDrive[key] = true;
    }
    queue.push(e);
    if (!overlay || overlay.hidden) {
      showNext();
    }
  }

  function ensureOverlay() {
    if (overlay) {
      return overlay;
    }
    overlay = document.createElement("div");
    overlay.className = "fault-overlay";
    overlay.hidden = true;
    overlay.setAttribute("role", "alertdialog");
    overlay.addEventListener("click", function (event) {
      if (event.target.closest(".fault-overlay-close") || !event.target.closest(".fault-overlay-panel")) {
        event.stopPropagation();
        overlay.hidden = true;
        showNext();
      }
    });
    (document.querySelector(".screen") || document.body).appendChild(overlay);
    return overlay;
  }

  function showNext() {
    const e = queue.shift();
    if (!e) {
      return;
    }
    const t = texts.get(e.code);
    const severity = e.severity === "fault" ? "fault" : "warning";
    const el = ensureOverlay();
    el.innerHTML = "<div class=\"fault-overlay-panel is-" + severity + "\">" +
      "<button class=\"fault-overlay-close\" type=\"button\" aria-label=\"Close\">\u00D7</button>" +
      "<div class=\"fault-overlay-head\">" +
        "<div class=\"fault-overlay-icon\" aria-hidden=\"true\">!</div>" +
        "<div class=\"fault-overlay-kind\">" + (severity === "fault" ? "Fault" : "Warning") + "</div>" +
      "</div>" +
      "<h2>" + escapeHtml(t.title) + "</h2>" +
      "<p>" + escapeHtml(t.text) + "</p>" +
      (t.action ? "<p class=\"fault-overlay-action\">" + escapeHtml(t.action) + "</p>" : "") +
      "<small>Code " + e.code + (e.count > 1 ? " \u00B7 " + e.count + "\u00D7" : "") + "</small>" +
    "</div>";
    el.hidden = false;
  }

  return { onLive: onLive, markup: markup, exportLog: exportLog, clearLog: clearLog };
  };
})();

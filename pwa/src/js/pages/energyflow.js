/*
 * Page module split out of app.js (issue #52, review A-08): energyflow.
 * app.js calls window.VcuPages.energyflow(ui) once and passes the shared helpers below; the
 * page uses only what it receives.
 */
(function () {
  "use strict";
  window.VcuPages = window.VcuPages || {};
  window.VcuPages.energyflow = function (ui) {
  const state = ui.state;
  const energyFlowEditorEnabled = ui.energyFlowEditorEnabled;
  const escapeHtml = ui.escapeHtml;
  const field = ui.field;
  const firstNumericField = ui.firstNumericField;
  const isStaleField = ui.isStaleField;
  const renderStyleTestStage = ui.renderStyleTestStage;
  const resolveChargeActive = ui.resolveChargeActive;
  const resolveChargeCableConnected = ui.resolveChargeCableConnected;
  const styleTestStage = ui.styleTestStage;
  const toNumber = ui.toNumber;

  function energyFlowState() {
    const live = state.live || {};
    const charging = resolveChargeActive(live) || resolveChargeCableConnected(live);
    const idc = firstNumericField(live, ["sdu_idc"]);
    if (charging) {
      return "charge";
    }
    if (idc !== null && idc < -1) {
      return "regen";
    }
    return "drive";
  }

  // "dimWhen": {field, values} dims an image while the field has one of the values
  // (battery: contactors open, init or fault).
  function energyFlowImageDimmed(image) {
    if (!image.dimWhen || !Array.isArray(image.dimWhen.values)) {
      return false;
    }
    const value = energyFlowValue(image.dimWhen);
    return value !== null && image.dimWhen.values.indexOf(Math.round(value)) !== -1;
  }

  function energyFlowImageMarkup(layout, image) {
    const basePath = layout.assetsBasePath || "e/";
    if (image.type === "coolantPipePath") {
      return energyFlowPipePathMarkup(layout, image);
    }
    const style = [
      "left:" + Number(image.x || 0) + "px",
      "top:" + Number(image.y || 0) + "px",
      "width:" + Number(image.width || 0) + "px",
      "height:" + Number(image.height || 0) + "px",
      "opacity:" + (image.opacity == null ? 1 : Number(image.opacity)),
      "z-index:" + Number(image.zIndex || 1),
      "transform:rotate(" + Number(image.rotation || 0) + "deg)"
    ].join(";");
    if (image.type === "coolantPipe") {
      const pipeTag = "<div class=\"coolant-pipe " +
        escapeHtml(image.color || "blue") +
        " energy-flow-connector-pipe\" style=\"--speed:" +
        escapeHtml(String(image.speed || "3.8s")) +
        "\">" +
          "<div class=\"flow a\"></div>" +
          "<div class=\"flow b\"></div>" +
          "<div class=\"shine\"></div>" +
        "</div>";
      if (!energyFlowEditorEnabled) {
        return "<div class=\"energy-flow-item\" style=\"" +
          escapeHtml(style) +
          "\" data-energy-image=\"" +
          escapeHtml(image.id || "") +
          "\">" +
            pipeTag +
          "</div>";
      }
      return "<div class=\"energy-flow-item energy-flow-editor-item" +
        (state.energyFlowEditorActiveId === image.id ? " is-selected" : "") +
        "\" style=\"" +
        escapeHtml(style) +
        "\" data-energy-image=\"" +
        escapeHtml(image.id || "") +
        "\" data-energy-file=\"html:coolant-pipe\"" +
        "\" title=\"" +
        escapeHtml((image.id || "") + " | R rotate") +
        "\">" +
          pipeTag +
          "<span class=\"energy-flow-editor-handle is-nw\" data-handle=\"nw\"></span>" +
          "<span class=\"energy-flow-editor-handle is-ne\" data-handle=\"ne\"></span>" +
          "<span class=\"energy-flow-editor-handle is-sw\" data-handle=\"sw\"></span>" +
          "<span class=\"energy-flow-editor-handle is-se\" data-handle=\"se\"></span>" +
        "</div>";
    }
    const imageTag = "<img class=\"energy-flow-image\" src=\"" +
      escapeHtml(basePath + image.file) +
      "\" alt=\"" +
      escapeHtml(image.label || image.id || "") +
      "\" onerror=\"this.hidden=true" +
      "\" data-energy-image=\"" +
      escapeHtml(image.id || "") +
      "\">";
    if (!energyFlowEditorEnabled) {
      return "<div class=\"energy-flow-item" + (energyFlowImageDimmed(image) ? " is-dimmed" : "") + "\" style=\"" +
        escapeHtml(style) +
        "\" data-energy-image=\"" +
        escapeHtml(image.id || "") +
        "\">" +
          imageTag +
        "</div>";
    }
    return "<div class=\"energy-flow-item energy-flow-editor-item" +
      (state.energyFlowEditorActiveId === image.id ? " is-selected" : "") +
      "\" style=\"" +
      escapeHtml(style) +
      "\" data-energy-image=\"" +
      escapeHtml(image.id || "") +
      "\" data-energy-file=\"" +
      escapeHtml(image.file || "") +
      "\" title=\"" +
      escapeHtml((image.id || "") + " | R rotate") +
      "\">" +
        imageTag +
        "<span class=\"energy-flow-editor-handle is-nw\" data-handle=\"nw\"></span>" +
        "<span class=\"energy-flow-editor-handle is-ne\" data-handle=\"ne\"></span>" +
        "<span class=\"energy-flow-editor-handle is-sw\" data-handle=\"sw\"></span>" +
        "<span class=\"energy-flow-editor-handle is-se\" data-handle=\"se\"></span>" +
      "</div>";
  }

  function energyFlowPipeSegmentStyle(pointA, pointB, thickness) {
    const x1 = Number(pointA.x || 0);
    const y1 = Number(pointA.y || 0);
    const x2 = Number(pointB.x || 0);
    const y2 = Number(pointB.y || 0);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.max(1, Math.hypot(dx, dy));
    const angle = Math.atan2(dy, dx) * 180 / Math.PI;
    return [
      "left:" + x1 + "px",
      "top:" + (y1 - thickness / 2) + "px",
      "width:" + length + "px",
      "height:" + thickness + "px",
      "transform:rotate(" + angle + "deg)",
      "transform-origin:0 50%"
    ].join(";");
  }

  function energyFlowPipeSegmentLength(pointA, pointB) {
    const x1 = Number(pointA.x || 0);
    const y1 = Number(pointA.y || 0);
    const x2 = Number(pointB.x || 0);
    const y2 = Number(pointB.y || 0);
    return Math.max(1, Math.hypot(x2 - x1, y2 - y1));
  }

  function energyFlowPipeSpeedSeconds(value, fallback) {
    if (typeof value === "number") {
      return Number.isFinite(value) && value > 0 ? value : fallback;
    }
    const parsed = Number(String(value || "").replace("s", ""));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }

  // Live value behind a line or label: {field, scale} or {terms: [{field, scale}, ...]} (sum, null
  // as soon as one term is missing: a power balance with a gap would be wrong). Optional
  // "clampMin" limits the result (balance noise). Booleans count as 1/0; null when missing or stale.
  function energyFlowValue(spec) {
    if (spec && Array.isArray(spec.terms)) {
      let sum = 0;
      for (let index = 0; index < spec.terms.length; index += 1) {
        const value = energyFlowValue(spec.terms[index]);
        if (value === null) {
          return null;
        }
        sum += value;
      }
      return spec.clampMin == null ? sum : Math.max(Number(spec.clampMin), sum);
    }
    if (!spec || !spec.field) {
      return null;
    }
    const live = state.live || {};
    if (!Object.prototype.hasOwnProperty.call(live, spec.field) || isStaleField(live, spec.field)) {
      return null;
    }
    const raw = live[spec.field];
    if (raw === null || raw === undefined || raw === "") {
      return null;
    }
    const numeric = typeof raw === "boolean" ? (raw ? 1 : 0) : toNumber(raw);
    return numeric === null ? null : numeric * Number(spec.scale == null ? 1 : spec.scale);
  }

  // Energy flows from the first to the last point of a line. A line with "flow" runs only while
  // |value| >= min (else gray) and reverses on negative values when "reversible" (recuperation,
  // charging). The pipe animation moves from the last towards the first point, so the points
  // are handed over in reverse. The editor keeps the stored order (point handles).
  function energyFlowPipeLive(image) {
    const points = Array.isArray(image.points) ? image.points : [];
    if (energyFlowEditorEnabled) {
      return { points: points, color: image.color || "blue" };
    }
    if (!image.flow) {
      return { points: points.slice().reverse(), color: image.color || "blue" };
    }
    const value = energyFlowValue(image.flow);
    const min = Number(image.flow.min == null ? 0.1 : image.flow.min);
    if (value === null || Math.abs(value) < min) {
      return { points: points, color: "gray" };
    }
    const reversed = value < 0 && image.flow.reversible;
    return {
      points: reversed ? points : points.slice().reverse(),
      color: value < 0 && image.flow.colorNegative ? image.flow.colorNegative : (image.color || "blue")
    };
  }

  function energyFlowFormat(value, spec) {
    if (value === null) {
      return "--";
    }
    const shown = spec.abs ? Math.abs(value) : value;
    const decimals = Number(spec.decimals == null ? 1 : spec.decimals);
    return shown.toFixed(decimals);
  }

  // Line label (user 2026-12-16: variant B, Porsche Design System): value with unit, caption,
  // optional "sub" row (always) and "details" row (engineering mode only).
  function energyFlowLabelMarkup(label) {
    if (!label || !label.value) {
      return "";
    }
    const value = energyFlowValue(label.value);
    let caption = label.caption || "";
    if (value !== null && value < 0 && label.captionNegative) {
      caption = label.captionNegative;
    }
    // "captionMap": {field, map} takes the caption from a status field (battery: contactor state).
    if (label.captionMap && label.captionMap.map) {
      const status = energyFlowValue(label.captionMap);
      caption = (status === null ? "" : label.captionMap.map[String(Math.round(status))]) || caption;
    }
    let valueText;
    let unit = label.value.unit || "";
    if (label.value.states) {
      valueText = value === null ? "--" : (value ? label.value.states[1] : label.value.states[0]);
    } else {
      valueText = energyFlowFormat(value, label.value);
    }
    // "gate": {field, text} shows the text instead of the value while the field is 0/false
    // (heater off: no computed power).
    if (label.gate && energyFlowValue(label.gate) === 0) {
      valueText = label.gate.text || "Off";
      unit = "";
    }
    const detailText = function (detail) {
      return escapeHtml((detail.prefix || "") + energyFlowFormat(energyFlowValue(detail), detail) + " " + (detail.unit || ""));
    };
    // "sub": always visible small row (e.g. "of 11.0 kW"); "details": engineering mode only.
    const sub = (Array.isArray(label.sub) ? label.sub : []).map(detailText).join(" · ");
    const details = (state.engineeringMode && Array.isArray(label.details) ? label.details : []).map(detailText).join(" · ");
    return "<div class=\"energy-flow-label is-" + escapeHtml(label.align || "left") +
      (label.accent ? " is-" + escapeHtml(label.accent) : "") +
      (value === null ? " is-empty" : "") +
      "\" style=\"left:" + Number(label.x || 0) + "px;top:" + Number(label.y || 0) + "px\"" +
      " data-energy-label=\"" + escapeHtml(label.id || "") + "\">" +
        "<span class=\"energy-flow-label-caption\">" + escapeHtml(caption) + "</span>" +
        "<span class=\"energy-flow-label-value\">" + escapeHtml(valueText) +
          (unit ? "<small>" + escapeHtml(unit) + "</small>" : "") +
        "</span>" +
        (sub ? "<span class=\"energy-flow-label-sub\">" + sub + "</span>" : "") +
        (details ? "<span class=\"energy-flow-label-detail\">" + details + "</span>" : "") +
      "</div>";
  }

  function energyFlowLiveKeys(layout) {
    const keys = [];
    const add = function (spec) {
      if (spec && spec.field) {
        keys.push(spec.field);
      }
      if (spec && Array.isArray(spec.terms)) {
        spec.terms.forEach(add);
      }
    };
    (layout && Array.isArray(layout.images) ? layout.images : []).forEach(function (image) {
      add(image.flow);
      add(image.dimWhen);
    });
    (layout && Array.isArray(layout.labels) ? layout.labels : []).forEach(function (label) {
      add(label.value);
      add(label.gate);
      add(label.captionMap);
      (Array.isArray(label.sub) ? label.sub : []).forEach(add);
      (Array.isArray(label.details) ? label.details : []).forEach(add);
    });
    return keys;
  }

  function energyFlowPipePathMarkup(layout, image) {
    const pipe = energyFlowPipeLive(image);
    const points = pipe.points;
    if (points.length < 2) {
      return "";
    }
    const width = Number((layout.coordinateSystem && layout.coordinateSystem.width) || 1024);
    const height = Number((layout.coordinateSystem && layout.coordinateSystem.height) || 600);
    const thickness = Number(image.thickness || image.height || 8);
    const itemStyle = [
      "left:0px",
      "top:0px",
      "width:" + width + "px",
      "height:" + height + "px",
      "opacity:" + (image.opacity == null ? 1 : Number(image.opacity)),
      "z-index:" + Number(image.zIndex || 1),
      "transform:rotate(0deg)"
    ].join(";");
    const segmentLengths = points.slice(0, -1).map(function (point, index) {
      return energyFlowPipeSegmentLength(point, points[index + 1]);
    });
    const totalLength = segmentLengths.reduce(function (sum, length) {
      return sum + length;
    }, 0);
    const baseSpeedSeconds = energyFlowPipeSpeedSeconds(image.speed, 3.8);
    const pixelsPerSecond = totalLength > 0 ? totalLength / baseSpeedSeconds : 70;
    const flowSpanPx = Math.max(216, Number(image.flowSpan || 1512));
    const flowDurationSeconds = Math.max(0.35, flowSpanPx / Math.max(1, pixelsPerSecond));
    let cumulativeLength = 0;
    // Every live update re-renders the page; a phase from the clock keeps the animation running
    // where it was instead of jumping back to the start.
    const phaseSeconds = (Date.now() / 1000) % flowDurationSeconds;
    const segments = points.slice(0, -1).map(function (point, index) {
      const segmentDelay = -(cumulativeLength / Math.max(1, pixelsPerSecond)) - phaseSeconds;
      cumulativeLength += segmentLengths[index] || 1;
      return "<div class=\"coolant-pipe " +
        escapeHtml(pipe.color) +
        "\" data-pipe-segment=\"" +
        index +
        "\" style=\"" +
        escapeHtml(
          energyFlowPipeSegmentStyle(point, points[index + 1], thickness) +
          ";--speed:" +
          flowDurationSeconds.toFixed(3) +
          "s;--delay:" +
          segmentDelay.toFixed(3) +
          "s;--flow-span:" +
          flowSpanPx.toFixed(0) +
          "px"
        ) +
        "\">" +
          "<div class=\"flow a\"></div>" +
          "<div class=\"flow b\"></div>" +
          "<div class=\"shine\"></div>" +
        "</div>";
    }).join("");
    const pointHandles = points.map(function (point, index) {
      return "<span class=\"energy-flow-editor-line-point\" data-pipe-point=\"" +
        index +
        "\" style=\"left:" +
        Number(point.x || 0) +
        "px;top:" +
        Number(point.y || 0) +
        "px\"></span>";
    }).join("");
    return "<div class=\"energy-flow-item energy-flow-pipe-path" +
      (energyFlowEditorEnabled ? " energy-flow-editor-item" : "") +
      (state.energyFlowEditorActiveId === image.id ? " is-selected" : "") +
      "\" style=\"" +
      escapeHtml(itemStyle) +
      "\" data-energy-image=\"" +
      escapeHtml(image.id || "") +
      "\" data-energy-file=\"html:coolant-pipe-path\"" +
      "\" title=\"" +
      escapeHtml((image.id || "") + " | drag points") +
      "\">" +
        segments +
        (energyFlowEditorEnabled ? pointHandles : "") +
      "</div>";
  }

  function energyFlowVectorMarkup(vector, active) {
    if (!vector || !Array.isArray(vector.points) || vector.points.length < 2) {
      return "";
    }
    const d = vector.points.map(function (point, index) {
      return (index === 0 ? "M" : "L") + Number(point.x || 0) + " " + Number(point.y || 0);
    }).join(" ");
    return "<path class=\"energy-flow-vector" + (active ? " is-active" : "") + (vector.static ? " is-static" : "") + "\" d=\"" +
      escapeHtml(d) +
      "\" stroke=\"" +
      escapeHtml(vector.stroke || "#19c7ff") +
      "\" stroke-width=\"" +
      escapeHtml(String(vector.strokeWidth || 4)) +
      "\" opacity=\"" +
      escapeHtml(String(vector.opacity == null ? 1 : vector.opacity)) +
      "\" marker-end=\"" +
      (vector.arrow === "end" ? "url(#energyFlowArrow)" : "") +
      "\" data-energy-vector=\"" +
      escapeHtml(vector.id || "") +
      "\"></path>";
  }

  function energyFlowMarkup() {
    const layout = state.energyFlowLayout;
    if (!layout) {
      return "<div class=\"energy-flow-shell\"><div class=\"energy-flow-loading\">Energy flow</div></div>";
    }
    const mode = energyFlowState();
    const modeConfig = layout.states && layout.states[mode] ? layout.states[mode] : {};
    const visibleVectors = new Set(modeConfig.visibleVectors || []);
    const width = Number((layout.coordinateSystem && layout.coordinateSystem.width) || 1024);
    const height = Number((layout.coordinateSystem && layout.coordinateSystem.height) || 600);
    const images = Array.isArray(layout.images) ? layout.images.slice().sort(function (a, b) {
      return Number(a.zIndex || 0) - Number(b.zIndex || 0);
    }) : [];
    const vectors = Array.isArray(layout.vectors) ? layout.vectors.slice().sort(function (a, b) {
      return Number(a.zIndex || 0) - Number(b.zIndex || 0);
    }) : [];
    return "<div class=\"energy-flow-shell" + (energyFlowEditorEnabled ? " is-editor" : "") + "\" style=\"--energy-flow-accent:" +
      escapeHtml(modeConfig.accentColor || "#19c7ff") +
      "\">" +
        (energyFlowEditorEnabled ? energyFlowEditorToolbarMarkup() : "") +
        "<div class=\"energy-flow-canvas\" style=\"width:" + width + "px;height:" + height + "px\">" +
          images.map(function (image) {
            return energyFlowImageMarkup(layout, image);
          }).join("") +
          "<svg class=\"energy-flow-svg\" viewBox=\"0 0 " + width + " " + height + "\" aria-hidden=\"true\">" +
            "<defs><marker id=\"energyFlowArrow\" markerWidth=\"10\" markerHeight=\"10\" refX=\"8\" refY=\"3\" orient=\"auto\" markerUnits=\"strokeWidth\"><path d=\"M0,0 L0,6 L9,3 z\" fill=\"var(--energy-flow-accent)\"></path></marker></defs>" +
            vectors.map(function (vector) {
              return energyFlowVectorMarkup(vector, visibleVectors.has(vector.id));
            }).join("") +
          "</svg>" +
          (Array.isArray(layout.labels) ? layout.labels.map(energyFlowLabelMarkup).join("") : "") +
        "</div>" +
      "</div>";
  }

  function energyFlowEditorToolbarMarkup() {
    return "<div class=\"energy-flow-editor-toolbar\">" +
      "<span>Energy Flow Editor</span>" +
      "<span class=\"energy-flow-editor-hint\">Drag item to move · drag corners to resize · hover/select + R to rotate</span>" +
      "<button type=\"button\" class=\"energy-flow-editor-save\" data-energy-editor-save=\"1\"" +
      (state.energyFlowEditorSaving ? " disabled" : "") +
      ">" +
      (state.energyFlowEditorSaving ? "Saving" : state.energyFlowEditorDirty ? "Save JSON" : "Saved") +
      "</button>" +
      (state.energyFlowEditorMessage ? "<small>" + escapeHtml(state.energyFlowEditorMessage) + "</small>" : "") +
    "</div>";
  }

  function findEnergyFlowImage(imageId) {
    const layout = state.energyFlowLayout;
    const images = layout && Array.isArray(layout.images) ? layout.images : [];
    return images.find(function (image) {
      return image.id === imageId;
    }) || null;
  }

  function energyFlowPointerCoords(event) {
    const layout = state.energyFlowLayout;
    const canvas = styleTestStage ? styleTestStage.querySelector(".energy-flow-canvas") : null;
    if (!layout || !canvas) {
      return null;
    }
    const width = Number((layout.coordinateSystem && layout.coordinateSystem.width) || 1024);
    const height = Number((layout.coordinateSystem && layout.coordinateSystem.height) || 600);
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (width / rect.width),
      y: (event.clientY - rect.top) * (height / rect.height)
    };
  }

  function updateEnergyFlowItemElement(imageId) {
    const image = findEnergyFlowImage(imageId);
    const element = styleTestStage ? styleTestStage.querySelector(".energy-flow-item[data-energy-image=\"" + CSS.escape(imageId) + "\"]") : null;
    if (!image || !element) {
      return;
    }
    if (image.type === "coolantPipePath") {
      updateEnergyFlowPipePathElement(image, element);
      return;
    }
    element.style.left = Number(image.x || 0) + "px";
    element.style.top = Number(image.y || 0) + "px";
    element.style.width = Number(image.width || 0) + "px";
    element.style.height = Number(image.height || 0) + "px";
    element.style.opacity = image.opacity == null ? "1" : String(Number(image.opacity));
    element.style.zIndex = String(Number(image.zIndex || 1));
    element.style.transform = "rotate(" + Number(image.rotation || 0) + "deg)";
  }

  function updateEnergyFlowPipePathElement(image, element) {
    const points = Array.isArray(image.points) ? image.points : [];
    const thickness = Number(image.thickness || image.height || 8);
    element.querySelectorAll("[data-pipe-segment]").forEach(function (segment) {
      const index = Number(segment.getAttribute("data-pipe-segment") || "0");
      if (!points[index] || !points[index + 1]) {
        return;
      }
      energyFlowPipeSegmentStyle(points[index], points[index + 1], thickness).split(";").forEach(function (declaration) {
        const parts = declaration.split(":");
        if (parts.length !== 2) {
          return;
        }
        segment.style.setProperty(parts[0], parts[1]);
      });
    });
    element.querySelectorAll("[data-pipe-point]").forEach(function (handle) {
      const index = Number(handle.getAttribute("data-pipe-point") || "0");
      const point = points[index];
      if (!point) {
        return;
      }
      handle.style.left = Number(point.x || 0) + "px";
      handle.style.top = Number(point.y || 0) + "px";
    });
  }

  function setEnergyFlowEditorDirty(message) {
    state.energyFlowEditorDirty = true;
    state.energyFlowEditorMessage = message || "Unsaved";
    const save = styleTestStage ? styleTestStage.querySelector(".energy-flow-editor-save") : null;
    const status = styleTestStage ? styleTestStage.querySelector(".energy-flow-editor-toolbar small") : null;
    if (save) {
      save.textContent = "Save JSON";
      save.disabled = false;
    }
    if (status) {
      status.textContent = state.energyFlowEditorMessage;
    }
  }

  function selectEnergyFlowEditorItem(imageId) {
    state.energyFlowEditorActiveId = imageId || "";
    if (!styleTestStage) {
      return;
    }
    styleTestStage.querySelectorAll(".energy-flow-editor-item").forEach(function (element) {
      element.classList.toggle("is-selected", element.getAttribute("data-energy-image") === state.energyFlowEditorActiveId);
    });
  }

  function rotateEnergyFlowEditorItem(imageId, deltaDeg) {
    const image = findEnergyFlowImage(imageId);
    if (!image) {
      return;
    }
    const current = Number(image.rotation || 0);
    image.rotation = Math.round((current + deltaDeg) * 10) / 10;
    updateEnergyFlowItemElement(imageId);
    setEnergyFlowEditorDirty("Rotation " + image.rotation + " deg");
  }

  function bindEnergyFlowEditor() {
    if (!energyFlowEditorEnabled || !styleTestStage) {
      return;
    }
    styleTestStage.addEventListener("pointerover", function (event) {
      const item = event.target.closest(".energy-flow-editor-item[data-energy-image]");
      if (!item) {
        return;
      }
      selectEnergyFlowEditorItem(item.getAttribute("data-energy-image") || "");
    });

    styleTestStage.addEventListener("pointerdown", function (event) {
      const save = event.target.closest("[data-energy-editor-save]");
      if (save) {
        event.preventDefault();
        saveEnergyFlowEditorLayout();
        return;
      }
      const item = event.target.closest(".energy-flow-editor-item[data-energy-image]");
      if (!item) {
        return;
      }
      const coords = energyFlowPointerCoords(event);
      const imageId = item.getAttribute("data-energy-image") || "";
      const image = findEnergyFlowImage(imageId);
      if (!coords || !image) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      selectEnergyFlowEditorItem(imageId);
      item.setPointerCapture(event.pointerId);
      const pipePointHandle = event.target.closest("[data-pipe-point]");
      state.energyFlowEditorDrag = {
        pointerId: event.pointerId,
        imageId: imageId,
        handle: (event.target.closest(".energy-flow-editor-handle") || {}).dataset ? event.target.closest(".energy-flow-editor-handle").dataset.handle : "",
        pipePoint: pipePointHandle ? pipePointHandle.getAttribute("data-pipe-point") : "",
        startX: coords.x,
        startY: coords.y,
        imageX: Number(image.x || 0),
        imageY: Number(image.y || 0),
        imageWidth: Number(image.width || 0),
        imageHeight: Number(image.height || 0),
        points: Array.isArray(image.points) ? image.points.map(function (point) {
          return { x: Number(point.x || 0), y: Number(point.y || 0) };
        }) : []
      };
    });

    styleTestStage.addEventListener("pointermove", function (event) {
      const drag = state.energyFlowEditorDrag;
      if (!drag || drag.pointerId !== event.pointerId) {
        return;
      }
      const coords = energyFlowPointerCoords(event);
      const image = findEnergyFlowImage(drag.imageId);
      if (!coords || !image) {
        return;
      }
      event.preventDefault();
      const dx = coords.x - drag.startX;
      const dy = coords.y - drag.startY;
      const minSize = 20;
      if (drag.pipePoint !== "" && Array.isArray(image.points) && image.points.length >= 2) {
        const pointIndex = Number(drag.pipePoint);
        if (!Number.isInteger(pointIndex) || !drag.points[pointIndex] || !image.points[pointIndex]) {
          return;
        }
        image.points[pointIndex].x = Math.round(drag.points[pointIndex].x + dx);
        image.points[pointIndex].y = Math.round(drag.points[pointIndex].y + dy);
      } else if (image.type === "coolantPipePath") {
        return;
      } else if (!drag.handle) {
        image.x = Math.round(drag.imageX + dx);
        image.y = Math.round(drag.imageY + dy);
      } else {
        let nextX = drag.imageX;
        let nextY = drag.imageY;
        let nextWidth = drag.imageWidth;
        let nextHeight = drag.imageHeight;
        if (drag.handle.indexOf("w") !== -1) {
          nextX = drag.imageX + dx;
          nextWidth = drag.imageWidth - dx;
        }
        if (drag.handle.indexOf("e") !== -1) {
          nextWidth = drag.imageWidth + dx;
        }
        if (drag.handle.indexOf("n") !== -1) {
          nextY = drag.imageY + dy;
          nextHeight = drag.imageHeight - dy;
        }
        if (drag.handle.indexOf("s") !== -1) {
          nextHeight = drag.imageHeight + dy;
        }
        if (nextWidth < minSize) {
          nextWidth = minSize;
          nextX = drag.handle.indexOf("w") !== -1 ? drag.imageX + drag.imageWidth - minSize : nextX;
        }
        if (nextHeight < minSize) {
          nextHeight = minSize;
          nextY = drag.handle.indexOf("n") !== -1 ? drag.imageY + drag.imageHeight - minSize : nextY;
        }
        image.x = Math.round(nextX);
        image.y = Math.round(nextY);
        image.width = Math.round(nextWidth);
        image.height = Math.round(nextHeight);
      }
      updateEnergyFlowItemElement(drag.imageId);
      setEnergyFlowEditorDirty("Unsaved");
    });

    styleTestStage.addEventListener("pointerup", function (event) {
      const drag = state.energyFlowEditorDrag;
      if (!drag || drag.pointerId !== event.pointerId) {
        return;
      }
      state.energyFlowEditorDrag = null;
      renderStyleTestStage();
    });

    styleTestStage.addEventListener("pointercancel", function () {
      state.energyFlowEditorDrag = null;
      renderStyleTestStage();
    });

    window.addEventListener("keydown", function (event) {
      if (state.section !== "ventilation" || !state.energyFlowEditorActiveId) {
        return;
      }
      if (event.key !== "r" && event.key !== "R") {
        return;
      }
      event.preventDefault();
      rotateEnergyFlowEditorItem(state.energyFlowEditorActiveId, event.shiftKey ? -5 : 5);
    });
  }

  return { bindEnergyFlowEditor: bindEnergyFlowEditor, energyFlowLiveKeys: energyFlowLiveKeys, energyFlowMarkup: energyFlowMarkup };
  };
})();

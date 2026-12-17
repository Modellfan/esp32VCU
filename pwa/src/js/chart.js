/*
 * Value chart (tap on a value, VCU-REQ-023), split out of app.js (issue #52, review A-08).
 * app.js calls window.VcuPages.chart(ui) once and passes the shared helpers below; the
 * page uses only what it receives.
 */
(function () {
  "use strict";
  window.VcuPages = window.VcuPages || {};
  window.VcuPages.chart = function (ui) {
  const state = ui.state;
  const currentTab = ui.currentTab;
  const escapeHtml = ui.escapeHtml;
  const firstNumericField = ui.firstNumericField;
  const isCurrentTabTileBoard = ui.isCurrentTabTileBoard;
  const metricBoard = ui.metricBoard;
  const renderView = ui.renderView;
  const rowCanOpenControl = ui.rowCanOpenControl;

  function findCurrentChartTile(chartKey) {
    const activeTab = currentTab();
    const boardTiles = activeTab.tileBoard && Array.isArray(activeTab.tileBoard.tiles) ? activeTab.tileBoard.tiles : [];
    const tile = boardTiles.find(function (item) {
      return item.chartKey === chartKey;
    });
    if (tile) {
      return tile;
    }
    const rows = Array.isArray(activeTab.rows) ? activeTab.rows : [];
    return rows.find(function (item) {
      return item.chartKey === chartKey;
    }) || null;
  }

  function numericChartValue(tile) {
    if (!tile) {
      return null;
    }
    if (typeof tile.chartValue === "function") {
      const value = Number(tile.chartValue(state.live || {}));
      return Number.isFinite(value) ? value : null;
    }
    if (!tile.chartKey) {
      return null;
    }
    const value = state.live ? Number(state.live[tile.chartKey]) : NaN;
    return Number.isFinite(value) ? value : null;
  }

  function isCurrentChartStillAvailable() {
    if (!state.chart.tile || !state.chart.tile.chartKey) {
      return false;
    }
    return !!findCurrentChartTile(state.chart.tile.chartKey);
  }

  function hasCurrentTabChartableRows() {
    const activeTab = currentTab();
    const rows = activeTab && Array.isArray(activeTab.rows) ? activeTab.rows : [];
    return rows.some(function (row) {
      return !!row.chartKey;
    });
  }

  function isCurrentTabChartable() {
    return isCurrentTabTileBoard() || hasCurrentTabChartableRows();
  }

  function rowCanOpenChart(row) {
    return !!(row && row.chartKey && !rowCanOpenControl(row));
  }

  function numericLiveValue(key) {
    if (state.chart.tile && state.chart.tile.chartKey === key) {
      return numericChartValue(state.chart.tile);
    }
    const activeTab = currentTab();
    const boardTiles = activeTab.tileBoard && Array.isArray(activeTab.tileBoard.tiles) ? activeTab.tileBoard.tiles : [];
    const rows = Array.isArray(activeTab.rows) ? activeTab.rows : [];
    const tile = boardTiles.concat(rows).find(function (item) {
      return item.chartKey === key;
    });
    if (tile) {
      return numericChartValue(tile);
    }
    const value = state.live ? Number(state.live[key]) : NaN;
    return Number.isFinite(value) ? value : null;
  }

  const CHART_WINDOW_MS = 240000;

  function appendChartSample() {
    if (!state.chart.tile) {
      return;
    }
    const value = numericLiveValue(state.chart.tile.chartKey);
    if (value === null) {
      return;
    }
    state.chart.samples.push({
      time: Date.now(),
      value: value
    });
    // the last 4 minutes, whatever the poll period (issue #39)
    const oldest = Date.now() - CHART_WINDOW_MS;
    while (state.chart.samples.length && state.chart.samples[0].time < oldest) {
      state.chart.samples.shift();
    }
  }

  // Live graph of one value of a Porsche-style page (row tap, VCU-REQ-023).
  function openValueChart(chartKey, label, unit) {
    state.chart.tile = {
      chartKey: chartKey,
      chartUnit: unit,
      label: label,
      source: "styleTest",
      generic: true,
      chartValue: function (live) {
        const value = firstNumericField(live || {}, [chartKey]);
        return value === null ? NaN : value;
      },
      render: function (live) {
        const value = firstNumericField(live || {}, [chartKey]);
        return (value === null ? "--" : String(Math.round(value * 100) / 100)) + (unit ? " " + unit : "");
      }
    };
    state.chart.samples = [];
    state.chart.hover = null;
    appendChartSample();
    renderView();
  }

  function closeMetricChart() {
    state.chart.tile = null;
    state.chart.samples = [];
    state.chart.hover = null;
  }

  function openMetricChart(chartKey) {
    const tile = findCurrentChartTile(chartKey);
    if (!tile) {
      return;
    }
    state.chart.tile = tile;
    state.chart.samples = [];
    state.chart.hover = null;
    appendChartSample();
    renderView();
  }

  function setChartHoverFromPointer(event) {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    state.chart.hover = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    };
    drawMetricChart();
  }

  function clearChartHover() {
    state.chart.hover = null;
    drawMetricChart();
  }

  function bindMetricChartPointer(canvas) {
    // the canvas survives renders since issue #55 (DOM patch): bind once (property, not attribute)
    if (canvas.vcuPointerBound) {
      return;
    }
    canvas.vcuPointerBound = true;
    canvas.addEventListener("pointerdown", function (event) {
      canvas.setPointerCapture(event.pointerId);
      setChartHoverFromPointer(event);
    });
    canvas.addEventListener("pointermove", setChartHoverFromPointer);
    canvas.addEventListener("pointerup", function (event) {
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
      setChartHoverFromPointer(event);
    });
    canvas.addEventListener("pointercancel", clearChartHover);
    canvas.addEventListener("pointerleave", clearChartHover);
  }

  function renderMetricChart() {
    if (!metricBoard || !state.chart.tile) {
      return;
    }
    const tile = state.chart.tile;
    const latest = tile.render(state.live);
    metricBoard.innerHTML =
      "<section class=\"metric-chart-panel\">" +
        "<div class=\"metric-chart-head\">" +
          "<div>" +
            "<div class=\"metric-chart-label\">" + escapeHtml(tile.label) + "</div>" +
          "</div>" +
          "<div class=\"metric-chart-latest\">" + escapeHtml(latest) + "</div>" +
        "</div>" +
        "<canvas class=\"metric-chart-canvas\" id=\"metricChartCanvas\"></canvas>" +
      "</section>";
    bindMetricChartPointer(document.getElementById("metricChartCanvas"));
    window.requestAnimationFrame(drawMetricChart);
  }

  function drawMetricChart() {
    const canvas = document.getElementById("metricChartCanvas");
    if (!canvas || !state.chart.tile) {
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const ctx = canvas.getContext("2d");
    const samples = state.chart.samples.slice();
    if (samples.length === 1) {
      samples.unshift({
        time: samples[0].time - 1000,
        value: samples[0].value
      });
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;
    const padLeft = 58;
    const padRight = 22;
    const padTop = 24;
    const padBottom = 42;
    const plotW = Math.max(1, w - padLeft - padRight);
    const plotH = Math.max(1, h - padTop - padBottom);

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, w, h);

    const values = samples.map(function (sample) { return sample.value; });
    const actualMin = values.length ? Math.min.apply(null, values) : 0;
    const actualMax = values.length ? Math.max.apply(null, values) : 1;
    const actualAvg = values.length
      ? values.reduce(function (sum, value) { return sum + value; }, 0) / values.length
      : 0;
    let axisMin = actualMin;
    let axisMax = actualMax;
    if (axisMin === axisMax) {
      axisMin -= 1;
      axisMax += 1;
    }
    const range = axisMax - axisMin;
    axisMin -= range * 0.12;
    axisMax += range * 0.12;

    ctx.strokeStyle = "#1c1c1c";
    ctx.lineWidth = 1;
    ctx.fillStyle = "#6f6f6f";
    ctx.font = "15px Arial";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 4; i += 1) {
      const y = padTop + (plotH / 4) * i;
      const value = axisMax - ((axisMax - axisMin) / 4) * i;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      ctx.fillText(value.toFixed(1), padLeft - 10, y);
    }

    ctx.strokeStyle = "#2a2a2a";
    ctx.beginPath();
    ctx.moveTo(padLeft, padTop);
    ctx.lineTo(padLeft, padTop + plotH);
    ctx.lineTo(padLeft + plotW, padTop + plotH);
    ctx.stroke();

    if (samples.length > 0) {
      const firstTime = samples[0].time;
      const lastTime = samples[samples.length - 1].time;
      const timeRange = Math.max(1, lastTime - firstTime);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      samples.forEach(function (sample, index) {
        const x = padLeft + ((sample.time - firstTime) / timeRange) * plotW;
        const y = padTop + ((axisMax - sample.value) / (axisMax - axisMin)) * plotH;
        if (index === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      });
      ctx.stroke();

      const latest = samples[samples.length - 1];
      const latestX = padLeft + ((latest.time - firstTime) / timeRange) * plotW;
      const latestY = padTop + ((axisMax - latest.value) / (axisMax - axisMin)) * plotH;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(latestX, latestY, 4, 0, Math.PI * 2);
      ctx.fill();

      const hover = state.chart.hover;
      if (hover && hover.x >= padLeft && hover.x <= padLeft + plotW && hover.y >= padTop && hover.y <= padTop + plotH) {
        let nearestIndex = 0;
        let nearestDistance = Infinity;
        samples.forEach(function (sample, index) {
          const x = padLeft + ((sample.time - firstTime) / timeRange) * plotW;
          const distance = Math.abs(x - hover.x);
          if (distance < nearestDistance) {
            nearestDistance = distance;
            nearestIndex = index;
          }
        });
        const nearest = samples[nearestIndex];
        const hoverX = padLeft + ((nearest.time - firstTime) / timeRange) * plotW;
        const hoverY = padTop + ((axisMax - nearest.value) / (axisMax - axisMin)) * plotH;
        const valueText = nearest.value.toFixed(3).replace(/\.?0+$/, "") + (state.chart.tile.chartUnit ? " " + state.chart.tile.chartUnit : "");
        ctx.font = "17px Arial";
        const tooltipWidth = Math.max(96, ctx.measureText(valueText).width + 24);
        const tooltipHeight = 40;
        const tooltipX = Math.min(Math.max(hoverX - tooltipWidth / 2, padLeft), padLeft + plotW - tooltipWidth);
        const tooltipY = hoverY > padTop + tooltipHeight + 14 ? hoverY - tooltipHeight - 12 : hoverY + 12;

        ctx.fillStyle = "#00b7ff";
        ctx.beginPath();
        ctx.arc(hoverX, hoverY, 5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#111111";
        ctx.strokeStyle = "#1c1c1c";
        ctx.lineWidth = 1;
        ctx.fillRect(tooltipX, tooltipY, tooltipWidth, tooltipHeight);
        ctx.strokeRect(tooltipX, tooltipY, tooltipWidth, tooltipHeight);

        ctx.fillStyle = "#ffffff";
        ctx.font = "17px Arial";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(valueText, tooltipX + tooltipWidth / 2, tooltipY + tooltipHeight / 2);
      }
    }

    ctx.fillStyle = "#7c7c7c";
    ctx.font = "15px Arial";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    const unit = state.chart.tile.chartUnit ? " " + state.chart.tile.chartUnit : "";
    const summary = String(samples.length) + " samples" +
      "   min " + actualMin.toFixed(2).replace(/\.?0+$/, "") + unit +
      "   max " + actualMax.toFixed(2).replace(/\.?0+$/, "") + unit +
      "   avg " + actualAvg.toFixed(2).replace(/\.?0+$/, "") + unit;
    ctx.fillText(summary, padLeft, h - 14);
    ctx.restore();
  }

  function porscheStyleChartMarkup(tile, modifier) {
    const latest = tile.render(state.live);
    return "<section class=\"pt-style-chart" + (modifier ? " " + escapeHtml(modifier) : "") + "\" aria-label=\"" + escapeHtml(tile.label) + " live graph\">" +
      "<div class=\"metric-chart-panel\">" +
        "<div class=\"metric-chart-head\">" +
          "<div class=\"metric-chart-label\">" + escapeHtml(tile.label) + "</div>" +
          "<div class=\"metric-chart-latest\">" + escapeHtml(latest) + "</div>" +
          "<button type=\"button\" class=\"pt-chart-close\" data-chart-close=\"1\" aria-label=\"Close graph\">&times;</button>" +
        "</div>" +
        "<canvas class=\"metric-chart-canvas\" id=\"metricChartCanvas\"></canvas>" +
      "</div>" +
    "</section>";
  }

  return { appendChartSample: appendChartSample, bindMetricChartPointer: bindMetricChartPointer, closeMetricChart: closeMetricChart, drawMetricChart: drawMetricChart, isCurrentTabChartable: isCurrentTabChartable, openMetricChart: openMetricChart, openValueChart: openValueChart, porscheStyleChartMarkup: porscheStyleChartMarkup, rowCanOpenChart: rowCanOpenChart };
  };
})();

(function () {
  "use strict";

  const engine = window.StringArtEngine;
  const storageKey = "stringart.workspace.v1";
  const themeKey = "stringart.theme.v1";
  const layerPalette = ["#D4376D", "#F0A61A", "#2185D0", "#21A67A"];

  const ui = {
    themeToggle: document.getElementById("themeToggle"),
    printButton: document.getElementById("printButton"),
    presetSelect: document.getElementById("presetSelect"),
    frameType: document.getElementById("frameType"),
    boardMm: document.getElementById("boardMm"),
    nailCount: document.getElementById("nailCount"),
    sides: document.getElementById("sides"),
    knotAllowanceMm: document.getElementById("knotAllowanceMm"),
    nailDiameterMm: document.getElementById("nailDiameterMm"),
    layerEditor: document.getElementById("layerEditor"),
    addLayerButton: document.getElementById("addLayerButton"),
    validationStatus: document.getElementById("validationStatus"),
    loomCanvas: document.getElementById("loomCanvas"),
    tensionChart: document.getElementById("tensionChart"),
    showNumbers: document.getElementById("showNumbers"),
    stressOverlay: document.getElementById("stressOverlay"),
    progressScrubber: document.getElementById("progressScrubber"),
    progressOutput: document.getElementById("progressOutput"),
    metricsGrid: document.getElementById("metricsGrid"),
    warningList: document.getElementById("warningList"),
    stressSummary: document.getElementById("stressSummary"),
    fabricationSummary: document.getElementById("fabricationSummary"),
    exportSvgButton: document.getElementById("exportSvgButton"),
    exportCsvButton: document.getElementById("exportCsvButton"),
    exportMarkdownButton: document.getElementById("exportMarkdownButton"),
    exportJsonButton: document.getElementById("exportJsonButton"),
    importJsonInput: document.getElementById("importJsonInput")
  };

  let config = null;
  let analysis = null;
  let progressPercent = 100;
  let activePresetId = "cardioid-bloom";

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function numberText(value, digits) {
    return engine._internals.formatPlain(value, digits);
  }

  function themeColors() {
    const styles = getComputedStyle(document.documentElement);
    return {
      bg: styles.getPropertyValue("--surface-strong").trim() || "#ffffff",
      ink: styles.getPropertyValue("--ink").trim() || "#111111",
      muted: styles.getPropertyValue("--muted").trim() || "#666666",
      line: styles.getPropertyValue("--line").trim() || "#cccccc",
      accent: styles.getPropertyValue("--accent").trim() || "#a32f62",
      danger: styles.getPropertyValue("--danger").trim() || "#a82020",
      warn: styles.getPropertyValue("--warn").trim() || "#9a5b00",
      good: styles.getPropertyValue("--good").trim() || "#176b52"
    };
  }

  function setStatus(message, isError) {
    ui.validationStatus.textContent = message;
    ui.validationStatus.classList.toggle("error", isError === true);
  }

  function populatePresets() {
    engine.listPresets().forEach(function (preset) {
      const option = document.createElement("option");
      option.value = preset.id;
      option.textContent = preset.label;
      ui.presetSelect.appendChild(option);
    });
  }

  function fillFrameForm() {
    ui.frameType.value = config.frameType;
    ui.boardMm.value = String(config.boardMm);
    ui.nailCount.value = String(config.nailCount);
    ui.sides.value = String(config.sides);
    ui.knotAllowanceMm.value = String(config.knotAllowanceMm);
    ui.nailDiameterMm.value = String(config.nailDiameterMm);
  }

  function inputElement(key, value, options) {
    const input = document.createElement("input");
    input.dataset.key = key;
    input.type = options.type || "text";
    if (options.min !== undefined) input.min = String(options.min);
    if (options.max !== undefined) input.max = String(options.max);
    if (options.step !== undefined) input.step = String(options.step);
    if (options.inputmode) input.inputMode = options.inputmode;
    input.value = String(value);
    input.setAttribute("aria-label", options.label);
    return input;
  }

  function labeledControl(labelText, control, wide) {
    const label = document.createElement("label");
    if (wide) label.className = "wide";
    label.appendChild(document.createTextNode(labelText));
    label.appendChild(control);
    return label;
  }

  function renderLayerEditor() {
    ui.layerEditor.textContent = "";
    config.layers.forEach(function (layer, layerIndex) {
      const card = document.createElement("fieldset");
      card.className = "layer-card";
      card.style.setProperty("--swatch", layer.colorHex);
      const legend = document.createElement("legend");
      const swatch = document.createElement("span");
      swatch.className = "layer-swatch";
      swatch.setAttribute("aria-hidden", "true");
      legend.appendChild(swatch);
      legend.appendChild(document.createTextNode(" Layer " + (layerIndex + 1)));
      card.appendChild(legend);

      const fields = document.createElement("div");
      fields.className = "layer-fields";

      const idInput = inputElement("id", layer.id, { type: "text", label: "Layer identifier" });
      idInput.dataset.layerIndex = String(layerIndex);
      fields.appendChild(labeledControl("Identifier", idInput, true));

      const nameInput = inputElement("name", layer.name, { type: "text", label: "Layer name" });
      nameInput.dataset.layerIndex = String(layerIndex);
      fields.appendChild(labeledControl("Display name", nameInput, true));

      const ruleSelect = document.createElement("select");
      ruleSelect.dataset.key = "rule";
      ruleSelect.dataset.layerIndex = String(layerIndex);
      ruleSelect.setAttribute("aria-label", "Chord generation rule");
      ["modular", "constant-step", "parabolic"].forEach(function (rule) {
        const option = document.createElement("option");
        option.value = rule;
        option.textContent = rule;
        ruleSelect.appendChild(option);
      });
      ruleSelect.value = layer.rule;
      fields.appendChild(labeledControl("Rule", ruleSelect));

      const colorInput = inputElement("colorHex", layer.colorHex, { type: "color", label: "Thread color" });
      colorInput.dataset.layerIndex = String(layerIndex);
      fields.appendChild(labeledControl("Color", colorInput));

      [
        ["multiplier", "Multiplier m", { type: "number", step: "any", inputmode: "decimal", label: "Modular multiplier" }],
        ["shift", "Shift s", { type: "number", step: "any", inputmode: "decimal", label: "Phase shift" }],
        ["stride", "Stride", { type: "number", min: 1, step: 1, inputmode: "numeric", label: "Stride" }],
        ["step", "Constant step", { type: "number", min: 1, step: 1, inputmode: "numeric", label: "Constant step" }],
        ["opacity", "Opacity", { type: "number", min: 0, max: 1, step: 0.01, inputmode: "decimal", label: "Opacity" }],
        ["threadTensionN", "Tension N", { type: "number", min: 0.01, step: 0.1, inputmode: "decimal", label: "Thread tension in Newtons" }]
      ].forEach(function (spec) {
        const control = inputElement(spec[0], layer[spec[0]], spec[2]);
        control.dataset.layerIndex = String(layerIndex);
        fields.appendChild(labeledControl(spec[1], control));
      });

      card.appendChild(fields);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-layer";
      remove.dataset.removeLayer = String(layerIndex);
      remove.textContent = "Remove layer " + (layerIndex + 1);
      remove.disabled = config.layers.length === 1;
      card.appendChild(remove);
      ui.layerEditor.appendChild(card);
    });
    ui.addLayerButton.disabled = config.layers.length >= 4;
  }

  function saveWorkspace() {
    try {
      localStorage.setItem(storageKey, engine.exportWorkspace(config));
    } catch (error) {
      setStatus("Local autosave is unavailable in this browser context.", true);
    }
  }

  function applyConfig(candidate, options) {
    const opts = options || {};
    try {
      const normalized = engine.normalizeConfig(candidate);
      const nextAnalysis = engine.analyzeProject(normalized);
      config = normalized;
      analysis = nextAnalysis;
      setStatus("Workspace valid and autosaved locally.", false);
      saveWorkspace();
      if (opts.rebuildEditor) renderLayerEditor();
      if (opts.refillFrame) fillFrameForm();
      renderStudio();
      return true;
    } catch (error) {
      setStatus(error.message, true);
      return false;
    }
  }

  function markCustom() {
    activePresetId = "custom";
    ui.presetSelect.value = "custom";
  }

  function numericValue(text) {
    if (text === "") return Number.NaN;
    return Number(text);
  }

  function updateFrameFromForm() {
    const draft = clone(config);
    draft.frameType = ui.frameType.value;
    draft.boardMm = numericValue(ui.boardMm.value);
    draft.nailCount = numericValue(ui.nailCount.value);
    draft.sides = numericValue(ui.sides.value);
    draft.knotAllowanceMm = numericValue(ui.knotAllowanceMm.value);
    draft.nailDiameterMm = numericValue(ui.nailDiameterMm.value);
    if (applyConfig(draft, { rebuildEditor: true })) markCustom();
  }

  function updateLayerField(control) {
    const layerIndex = Number(control.dataset.layerIndex);
    const key = control.dataset.key;
    if (!Number.isInteger(layerIndex) || !key || !config.layers[layerIndex]) return;
    const draft = clone(config);
    if (["multiplier", "shift", "stride", "step", "opacity", "threadTensionN"].indexOf(key) !== -1) {
      draft.layers[layerIndex][key] = numericValue(control.value);
    } else {
      draft.layers[layerIndex][key] = control.value;
    }
    if (applyConfig(draft, { rebuildEditor: false })) {
      markCustom();
      const card = control.closest(".layer-card");
      if (card && key === "colorHex") card.style.setProperty("--swatch", engine.normalizeConfig(draft).layers[layerIndex].colorHex);
    }
  }

  function addLayer() {
    if (config.layers.length >= 4) return;
    const draft = clone(config);
    const index = draft.layers.length;
    const base = clone(draft.layers[draft.layers.length - 1]);
    base.id = "layer-" + (index + 1);
    base.name = "Layer " + (index + 1);
    base.colorHex = layerPalette[index % layerPalette.length];
    base.opacity = 0.62;
    draft.layers.push(base);
    if (applyConfig(draft, { rebuildEditor: true })) markCustom();
  }

  function removeLayer(layerIndex) {
    if (config.layers.length <= 1) return;
    const draft = clone(config);
    draft.layers.splice(layerIndex, 1);
    if (applyConfig(draft, { rebuildEditor: true })) markCustom();
  }

  function canvasPixelSize(canvas) {
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(1, window.devicePixelRatio || 1);
    const width = Math.max(240, Math.round(rect.width * ratio));
    const cssHeight = rect.height > 20 ? rect.height : rect.width;
    const height = Math.max(220, Math.round(cssHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    return { width: width, height: height, ratio: ratio };
  }

  function loomTransform(canvasWidth, canvasHeight) {
    const frame = analysis.frame;
    const pad = Math.max(22, Math.min(canvasWidth, canvasHeight) * 0.075);
    const scale = Math.min((canvasWidth - pad * 2) / frame.widthMm, (canvasHeight - pad * 2) / frame.heightMm);
    const offsetX = (canvasWidth - frame.widthMm * scale) / 2;
    const offsetY = (canvasHeight - frame.heightMm * scale) / 2;
    return {
      scale: scale,
      x: function (mm) { return offsetX + mm * scale; },
      y: function (mm) { return offsetY + mm * scale; }
    };
  }

  function drawFrameShape(ctx, transform, colors) {
    const frame = analysis.frame;
    ctx.save();
    ctx.lineWidth = Math.max(1, transform.scale * 0.45);
    ctx.strokeStyle = colors.line;
    ctx.fillStyle = colors.bg;
    if (frame.type === "circle") {
      ctx.beginPath();
      ctx.arc(transform.x(frame.centerXmm), transform.y(frame.centerYmm), frame.radiusMm * transform.scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (frame.type === "polygon") {
      ctx.beginPath();
      frame.vertices.forEach(function (vertex, index) {
        const x = transform.x(vertex.xMm);
        const y = transform.y(vertex.yMm);
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      const cx = transform.x(frame.centerXmm);
      const cy = transform.y(frame.centerYmm);
      const rx = frame.radiusMm * transform.scale;
      ctx.beginPath();
      ctx.moveTo(cx - rx, cy);
      ctx.lineTo(cx + rx, cy);
      ctx.moveTo(cx, cy - rx);
      ctx.lineTo(cx, cy + rx);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawNails(ctx, transform, colors) {
    const radius = Math.max(1.7, Math.min(4.2, transform.scale * analysis.config.nailDiameterMm * 0.48));
    analysis.frame.nails.forEach(function (nail) {
      const x = transform.x(nail.xMm);
      const y = transform.y(nail.yMm);
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = colors.bg;
      ctx.fill();
      ctx.lineWidth = Math.max(1, radius * 0.42);
      ctx.strokeStyle = colors.ink;
      ctx.stroke();
    });
    if (ui.showNumbers.checked) {
      ctx.fillStyle = colors.muted;
      ctx.font = Math.max(9, radius * 2.2) + "px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      analysis.frame.nails.forEach(function (nail) {
        ctx.fillText(String(nail.index + 1), transform.x(nail.xMm), transform.y(nail.yMm) - radius - 2);
      });
    }
  }

  function drawStressOverlay(ctx, transform) {
    const maxForce = Math.max(1e-9, analysis.forces.maxStressN);
    const vectorMax = Math.min(ctx.canvas.width, ctx.canvas.height) * 0.075;
    analysis.forces.nails.forEach(function (force) {
      const nail = analysis.frame.nails[force.nailIndex];
      const x = transform.x(nail.xMm);
      const y = transform.y(nail.yMm);
      const intensity = force.magnitudeN / maxForce;
      const heatRadius = 3 + intensity * Math.min(ctx.canvas.width, ctx.canvas.height) * 0.018;
      ctx.beginPath();
      ctx.arc(x, y, heatRadius, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(230, 57, 70, " + (0.12 + intensity * 0.48).toFixed(3) + ")";
      ctx.fill();
      if (force.magnitudeN > 1e-8) {
        const ux = force.forceXn / force.magnitudeN;
        const uy = force.forceYn / force.magnitudeN;
        const length = vectorMax * Math.sqrt(intensity);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + ux * length, y + uy * length);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(230, 57, 70, 0.74)";
        ctx.stroke();
      }
    });
  }

  function windingOrderedChords(layer) {
    const ordered = [];
    layer.winding.runs.forEach(function (run) {
      run.chordIndexes.forEach(function (chordIndex) {
        ordered.push(layer.chords[chordIndex]);
      });
    });
    return ordered;
  }

  function renderLoom() {
    if (!analysis) return;
    const size = canvasPixelSize(ui.loomCanvas);
    const ctx = ui.loomCanvas.getContext("2d");
    const colors = themeColors();
    ctx.clearRect(0, 0, size.width, size.height);
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, size.width, size.height);
    const transform = loomTransform(size.width, size.height);
    drawFrameShape(ctx, transform, colors);

    const totalChords = Math.max(0, analysis.totals.chordCount);
    let remaining = Math.min(totalChords, Math.floor(totalChords * progressPercent / 100 + 1e-8));
    if (progressPercent >= 100) remaining = totalChords;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    analysis.layers.forEach(function (layer) {
      const orderedChords = windingOrderedChords(layer);
      const count = Math.min(orderedChords.length, remaining);
      remaining -= count;
      ctx.globalAlpha = Math.max(0.05, layer.opacity);
      ctx.strokeStyle = layer.colorHex;
      ctx.lineWidth = Math.max(0.65, Math.min(2.4, transform.scale * 0.2));
      ctx.beginPath();
      for (let i = 0; i < count; i += 1) {
        const chord = orderedChords[i];
        ctx.moveTo(transform.x(chord.x1Mm), transform.y(chord.y1Mm));
        ctx.lineTo(transform.x(chord.x2Mm), transform.y(chord.y2Mm));
      }
      ctx.stroke();
    });
    ctx.restore();
    drawNails(ctx, transform, colors);
    if (ui.stressOverlay.checked) drawStressOverlay(ctx, transform);

    const shown = Math.min(totalChords, Math.floor(totalChords * progressPercent / 100 + 1e-8));
    const displayShown = progressPercent >= 100 ? totalChords : shown;
    ui.progressOutput.value = progressPercent.toFixed(progressPercent % 1 === 0 ? 0 : 1) + "%";
    ui.progressOutput.textContent = ui.progressOutput.value;
    ui.loomCanvas.setAttribute("aria-label", "Interactive string art loom showing " + displayShown + " of " + totalChords + " chords. Use left and right arrow keys to scrub winding progress.");
  }

  function polarPoint(cx, cy, angle, radius) {
    return { x: cx + Math.sin(angle) * radius, y: cy - Math.cos(angle) * radius };
  }

  function renderTensionChart() {
    if (!analysis) return;
    const size = canvasPixelSize(ui.tensionChart);
    const ctx = ui.tensionChart.getContext("2d");
    const colors = themeColors();
    ctx.clearRect(0, 0, size.width, size.height);
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, size.width, size.height);
    const cx = size.width / 2;
    const cy = size.height / 2;
    const baseRadius = Math.min(size.width, size.height) * 0.25;
    const amplitude = Math.min(size.width, size.height) * 0.19;
    const maxForce = Math.max(1e-9, analysis.forces.maxStressN);
    const maxDegree = Math.max(1, analysis.forces.nails.reduce(function (max, row) { return Math.max(max, row.degree); }, 0));

    ctx.save();
    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 1;
    [0.5, 1].forEach(function (factor) {
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * factor, 0, Math.PI * 2);
      ctx.stroke();
    });
    for (let spoke = 0; spoke < 12; spoke += 1) {
      const angle = spoke * Math.PI * 2 / 12;
      const p = polarPoint(cx, cy, angle, baseRadius + amplitude + 8);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(p.x, p.y);
      ctx.globalAlpha = 0.12;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.beginPath();
    analysis.forces.nails.forEach(function (row, index) {
      const angle = index * Math.PI * 2 / analysis.frame.nailCount;
      const radius = baseRadius + amplitude * row.magnitudeN / maxForce;
      const point = polarPoint(cx, cy, angle, radius);
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.closePath();
    ctx.fillStyle = "rgba(33, 133, 208, 0.18)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = colors.accent;
    ctx.stroke();

    analysis.forces.nails.forEach(function (row, index) {
      const angle = index * Math.PI * 2 / analysis.frame.nailCount;
      const inner = polarPoint(cx, cy, angle, baseRadius * 0.76);
      const outer = polarPoint(cx, cy, angle, baseRadius * (0.76 + 0.16 * row.degree / maxDegree));
      ctx.beginPath();
      ctx.moveTo(inner.x, inner.y);
      ctx.lineTo(outer.x, outer.y);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = "rgba(23, 107, 82, 0.66)";
      ctx.stroke();
    });

    const peak = analysis.forces.nails[analysis.forces.maxStressNailIndex];
    const peakAngle = peak.nailIndex * Math.PI * 2 / analysis.frame.nailCount;
    const peakRadius = baseRadius + amplitude * peak.magnitudeN / maxForce;
    const peakPoint = polarPoint(cx, cy, peakAngle, peakRadius);
    ctx.beginPath();
    ctx.arc(peakPoint.x, peakPoint.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = colors.danger;
    ctx.fill();
    ctx.font = Math.max(12, size.width * 0.018) + "px ui-sans-serif, system-ui";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = colors.ink;
    ctx.fillText("Peak " + numberText(peak.magnitudeN, 3) + " N at nail " + (peak.nailIndex + 1), 12, 10);
    ctx.fillStyle = colors.muted;
    ctx.fillText("Outer wave: net radial pull force. Inner ticks: chord degree.", 12, 32);
    ctx.restore();
  }

  function metricCard(term, value) {
    const wrapper = document.createElement("div");
    wrapper.className = "metric-card";
    const dt = document.createElement("dt");
    dt.textContent = term;
    const dd = document.createElement("dd");
    dd.textContent = value;
    wrapper.appendChild(dt);
    wrapper.appendChild(dd);
    return wrapper;
  }

  function renderMetrics() {
    ui.metricsGrid.textContent = "";
    [
      ["Thread length", numberText(analysis.totals.totalMeters, 3) + " m"],
      ["Thread yards", numberText(analysis.totals.totalYards, 3) + " yd"],
      ["Chords", String(analysis.totals.chordCount)],
      ["Tie-offs", String(analysis.totals.tieOffCount)],
      ["Nail spacing", numberText(analysis.frame.minSpacingMm, 2) + " mm"],
      ["Peak stress", numberText(analysis.forces.maxStressN, 2) + " N"],
      ["Equilibrium", numberText(analysis.forces.equilibrium.resultantMagnitudeN, 12) + " N"],
      ["Frame nails", String(analysis.frame.nailCount)]
    ].forEach(function (pair) {
      ui.metricsGrid.appendChild(metricCard(pair[0], pair[1]));
    });
  }

  function renderWarnings() {
    ui.warningList.textContent = "";
    analysis.warnings.forEach(function (warning) {
      const item = document.createElement("div");
      item.className = "warning-item";
      item.textContent = warning;
      ui.warningList.appendChild(item);
    });
  }

  function renderSummary() {
    const lines = [];
    lines.push("STRINGART FABRICATION BRIEF");
    lines.push("Frame: " + analysis.frame.type + ", board " + numberText(analysis.frame.boardMm, 2) + " mm, " + analysis.frame.nailCount + " nails");
    lines.push("Minimum nail spacing: " + numberText(analysis.frame.minSpacingMm, 3) + " mm");
    lines.push("Thread required: " + numberText(analysis.totals.totalMeters, 3) + " m / " + numberText(analysis.totals.totalYards, 3) + " yd");
    lines.push("Chord count: " + analysis.totals.chordCount + ", tie-offs: " + analysis.totals.tieOffCount);
    lines.push("Peak nail stress: " + numberText(analysis.forces.maxStressN, 3) + " N at nail " + (analysis.forces.maxStressNailIndex + 1));
    lines.push("Equilibrium residual: " + numberText(analysis.forces.equilibrium.resultantMagnitudeN, 12) + " N");
    lines.push("");
    analysis.layers.forEach(function (layer) {
      lines.push("Layer " + (layer.index + 1) + ": " + layer.name);
      lines.push("  rule=" + layer.rule + ", chords=" + layer.chordCount + ", runs=" + layer.winding.runCount + ", thread=" + numberText(layer.lengths.totalMeters, 3) + " m");
      const firstRun = layer.winding.runs[0];
      if (firstRun) {
        const sequence = firstRun.nailSequence.slice(0, 24).map(function (nail) { return nail + 1; }).join(" -> ");
        lines.push("  first winding start: " + sequence + (firstRun.nailSequence.length > 24 ? " -> ..." : ""));
      }
    });
    if (analysis.warnings.length > 0) {
      lines.push("");
      lines.push("Warnings:");
      analysis.warnings.forEach(function (warning) { lines.push("- " + warning); });
    }
    ui.fabricationSummary.textContent = lines.join("\n");
    ui.stressSummary.textContent = "Peak stress is " + numberText(analysis.forces.maxStressN, 3) + " N at nail " + (analysis.forces.maxStressNailIndex + 1) + "; board force equilibrium residual is " + numberText(analysis.forces.equilibrium.resultantMagnitudeN, 12) + " N.";
  }

  function renderStudio() {
    if (!analysis) return;
    renderMetrics();
    renderWarnings();
    renderSummary();
    renderLoom();
    renderTensionChart();
  }

  function downloadText(filename, text, mimeType) {
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 600);
  }

  function exportFile(kind) {
    if (!analysis) return;
    if (kind === "svg") downloadText("stringart-vector.svg", engine.exportSvg(analysis, { showNailNumbers: true }), "image/svg+xml;charset=utf-8");
    if (kind === "csv") downloadText("stringart-fabrication.csv", engine.exportCsv(analysis), "text/csv;charset=utf-8");
    if (kind === "markdown") downloadText("stringart-maker-sheet.md", engine.exportMarkdown(analysis), "text/markdown;charset=utf-8");
    if (kind === "json") downloadText("stringart-workspace.json", engine.exportWorkspace(config), "application/json;charset=utf-8");
  }

  function importWorkspaceFile(file) {
    if (!file) return;
    file.text().then(function (text) {
      try {
        const imported = engine.importWorkspace(text);
        activePresetId = "custom";
        ui.presetSelect.value = "custom";
        applyConfig(imported, { rebuildEditor: true, refillFrame: true });
      } catch (error) {
        setStatus(error.message, true);
      }
    }).catch(function () {
      setStatus("Could not read the selected workspace file.", true);
    }).finally(function () {
      ui.importJsonInput.value = "";
    });
  }

  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const dark = theme === "dark";
    ui.themeToggle.setAttribute("aria-pressed", String(dark));
    ui.themeToggle.textContent = dark ? "Light mode" : "Dark mode";
    const meta = document.querySelector("meta[name=\"theme-color\"]");
    if (meta) meta.setAttribute("content", dark ? "#12151a" : "#f7f4ed");
    try {
      localStorage.setItem(themeKey, theme);
    } catch (error) {
      /* Theme persistence is optional. */
    }
    renderStudio();
  }

  function initialTheme() {
    try {
      const saved = localStorage.getItem(themeKey);
      if (saved === "dark" || saved === "light") return saved;
    } catch (error) {
      /* Ignore storage restrictions. */
    }
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function loadInitialConfig() {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        activePresetId = "custom";
        return engine.importWorkspace(saved);
      }
    } catch (error) {
      console.warn("Ignoring invalid autosaved workspace", error);
    }
    activePresetId = "cardioid-bloom";
    return engine.getPreset("cardioid-bloom").config;
  }

  function bindEvents() {
    [ui.frameType, ui.boardMm, ui.nailCount, ui.sides, ui.knotAllowanceMm, ui.nailDiameterMm].forEach(function (control) {
      control.addEventListener("change", updateFrameFromForm);
      control.addEventListener("input", function () {
        if (control.type === "number") updateFrameFromForm();
      });
    });
    ui.presetSelect.addEventListener("change", function () {
      if (ui.presetSelect.value === "custom") return;
      const preset = engine.getPreset(ui.presetSelect.value);
      activePresetId = preset.id;
      applyConfig(preset.config, { rebuildEditor: true, refillFrame: true });
    });
    ui.layerEditor.addEventListener("input", function (event) {
      if (event.target.matches("[data-key]")) updateLayerField(event.target);
    });
    ui.layerEditor.addEventListener("change", function (event) {
      if (event.target.matches("select[data-key]")) updateLayerField(event.target);
    });
    ui.layerEditor.addEventListener("click", function (event) {
      const button = event.target.closest("[data-remove-layer]");
      if (button) removeLayer(Number(button.dataset.removeLayer));
    });
    ui.addLayerButton.addEventListener("click", addLayer);
    ui.progressScrubber.addEventListener("input", function () {
      progressPercent = Number(ui.progressScrubber.value);
      renderLoom();
    });
    ui.loomCanvas.addEventListener("keydown", function (event) {
      let handled = true;
      if (event.key === "ArrowLeft") progressPercent = Math.max(0, progressPercent - 2);
      else if (event.key === "ArrowRight") progressPercent = Math.min(100, progressPercent + 2);
      else if (event.key === "Home") progressPercent = 0;
      else if (event.key === "End") progressPercent = 100;
      else handled = false;
      if (handled) {
        event.preventDefault();
        ui.progressScrubber.value = String(progressPercent);
        renderLoom();
      }
    });
    ui.showNumbers.addEventListener("change", renderLoom);
    ui.stressOverlay.addEventListener("change", renderLoom);
    ui.themeToggle.addEventListener("click", function () {
      setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
    });
    ui.printButton.addEventListener("click", function () {
      window.print();
    });
    ui.exportSvgButton.addEventListener("click", function () { exportFile("svg"); });
    ui.exportCsvButton.addEventListener("click", function () { exportFile("csv"); });
    ui.exportMarkdownButton.addEventListener("click", function () { exportFile("markdown"); });
    ui.exportJsonButton.addEventListener("click", function () { exportFile("json"); });
    ui.importJsonInput.addEventListener("change", function () {
      importWorkspaceFile(ui.importJsonInput.files[0]);
    });
    window.addEventListener("resize", function () {
      renderLoom();
      renderTensionChart();
    });
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    if (window.location.protocol === "file:") return;
    navigator.serviceWorker.register("sw.js").catch(function (error) {
      console.warn("Service worker registration failed", error);
    });
  }

  function init() {
    populatePresets();
    config = loadInitialConfig();
    ui.presetSelect.value = activePresetId;
    fillFrameForm();
    renderLayerEditor();
    bindEvents();
    setTheme(initialTheme());
    applyConfig(config, { rebuildEditor: false, refillFrame: false });
    registerServiceWorker();
    if ("ResizeObserver" in window) {
      const observer = new ResizeObserver(function () {
        renderLoom();
        renderTensionChart();
      });
      observer.observe(ui.loomCanvas);
      observer.observe(ui.tensionChart);
    }
  }

  init();
})();

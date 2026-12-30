/* StringArt deterministic geometry and fabrication engine. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.StringArtEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const VERSION = "1.0.0";
  const MM_PER_METER = 1000;
  const MM_PER_YARD = 914.4;
  const MIN_NAILS = 16;
  const MAX_NAILS = 360;
  const FRAME_TYPES = Object.freeze(["circle", "polygon", "parabolic-axes"]);
  const RULES = Object.freeze(["modular", "constant-step", "parabolic"]);
  const DEFAULT_LAYER_COLORS = Object.freeze(["#d4376d", "#f0a61a", "#2185d0", "#21a67a"]);
  const SVG_XMLNS = "http" + "://www.w3.org/2000/svg";

  function validationError(message, path) {
    const err = new Error(path ? path + ": " + message : message);
    err.name = "StringArtValidationError";
    err.path = path || "";
    throw err;
  }

  function isPlainObject(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  function finiteNumber(value, path, options) {
    const opts = options || {};
    if (typeof value !== "number" || !Number.isFinite(value)) {
      validationError("expected a finite number", path);
    }
    if (opts.integer && !Number.isInteger(value)) {
      validationError("expected an integer", path);
    }
    if (typeof opts.exclusiveMin === "number" && value <= opts.exclusiveMin) {
      validationError("must be greater than " + opts.exclusiveMin, path);
    }
    if (typeof opts.min === "number" && value < opts.min) {
      validationError("must be at least " + opts.min, path);
    }
    if (typeof opts.max === "number" && value > opts.max) {
      validationError("must be at most " + opts.max, path);
    }
    return value;
  }

  function optionalFinite(input, key, fallback, path, options) {
    if (input[key] === undefined) return fallback;
    return finiteNumber(input[key], path + "." + key, options);
  }

  function cleanText(value, fallback, path, maxLength) {
    if (value === undefined) return fallback;
    if (typeof value !== "string") validationError("expected a string", path);
    const trimmed = value.trim();
    if (trimmed.length < 1 || trimmed.length > maxLength) {
      validationError("string length must be 1 to " + maxLength + " characters", path);
    }
    for (let i = 0; i < trimmed.length; i += 1) {
      const code = trimmed.charCodeAt(i);
      if (code < 32 || code === 127) validationError("control characters are not allowed", path);
    }
    return trimmed;
  }

  function normalizeColorHex(value, path) {
    if (typeof value !== "string") validationError("expected a hex color string", path);
    const text = value.trim();
    const shortMatch = /^#[0-9a-fA-F]{3}$/.exec(text);
    const longMatch = /^#[0-9a-fA-F]{6}$/.exec(text);
    if (shortMatch) {
      return ("#" + shortMatch[0].slice(1).split("").map(function (ch) { return ch + ch; }).join("")).toUpperCase();
    }
    if (!longMatch) validationError("expected #RGB or #RRGGBB", path);
    return text.toUpperCase();
  }

  function positiveModulo(value, modulus) {
    const result = ((value % modulus) + modulus) % modulus;
    return result === 0 ? 0 : result;
  }

  function deepClone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function normalizeLayer(inputLayer, index, nailCount) {
    const path = "config.layers[" + index + "]";
    if (!isPlainObject(inputLayer)) validationError("expected an object", path);
    const rule = inputLayer.rule === undefined ? "modular" : inputLayer.rule;
    if (typeof rule !== "string" || RULES.indexOf(rule) === -1) {
      validationError("rule must be one of " + RULES.join(", "), path + ".rule");
    }
    const layer = {
      id: cleanText(inputLayer.id, "layer-" + (index + 1), path + ".id", 80),
      name: cleanText(inputLayer.name, "Layer " + (index + 1), path + ".name", 100),
      rule: rule,
      multiplier: optionalFinite(inputLayer, "multiplier", 2, path, {}),
      shift: optionalFinite(inputLayer, "shift", 0, path, {}),
      stride: optionalFinite(inputLayer, "stride", 1, path, { integer: true, min: 1 }),
      step: optionalFinite(inputLayer, "step", 1, path, { integer: true, min: 1 }),
      colorHex: normalizeColorHex(inputLayer.colorHex === undefined ? DEFAULT_LAYER_COLORS[index % DEFAULT_LAYER_COLORS.length] : inputLayer.colorHex, path + ".colorHex"),
      opacity: optionalFinite(inputLayer, "opacity", 0.86, path, { min: 0, max: 1 }),
      threadTensionN: optionalFinite(inputLayer, "threadTensionN", 2.5, path, { exclusiveMin: 0 })
    };
    return layer;
  }

  function normalizeConfig(input) {
    const source = input === undefined ? {} : input;
    if (!isPlainObject(source)) validationError("expected an object", "config");
    const frameType = source.frameType === undefined ? "circle" : source.frameType;
    if (typeof frameType !== "string" || FRAME_TYPES.indexOf(frameType) === -1) {
      validationError("frameType must be one of " + FRAME_TYPES.join(", "), "config.frameType");
    }
    const nailCount = optionalFinite(source, "nailCount", 120, "config", { integer: true, min: MIN_NAILS, max: MAX_NAILS });
    let rawLayers;
    if (source.layers === undefined) {
      rawLayers = [{ rule: "modular", multiplier: 2, shift: 0, colorHex: "#d4376d" }];
    } else {
      if (!Array.isArray(source.layers)) validationError("expected an array", "config.layers");
      rawLayers = source.layers;
    }
    if (rawLayers.length < 1 || rawLayers.length > 4) {
      validationError("must contain 1 to 4 independent layers", "config.layers");
    }
    const config = {
      frameType: frameType,
      boardMm: optionalFinite(source, "boardMm", 300, "config", { exclusiveMin: 0 }),
      nailCount: nailCount,
      sides: optionalFinite(source, "sides", 6, "config", { integer: true, min: 3, max: 12 }),
      knotAllowanceMm: optionalFinite(source, "knotAllowanceMm", 75, "config", { min: 0 }),
      nailDiameterMm: optionalFinite(source, "nailDiameterMm", 3, "config", { exclusiveMin: 0 }),
      layers: rawLayers.map(function (layer, index) { return normalizeLayer(layer, index, nailCount); })
    };
    return config;
  }

  function nailRecord(index, xMm, yMm, extra) {
    const record = {
      index: index,
      xMm: xMm,
      yMm: yMm
    };
    if (extra) Object.assign(record, extra);
    return record;
  }

  function computeNearestSpacing(nails) {
    let minSpacing = Infinity;
    let pair = [0, 0];
    for (let i = 0; i < nails.length; i += 1) {
      for (let j = i + 1; j < nails.length; j += 1) {
        const spacing = Math.hypot(nails[j].xMm - nails[i].xMm, nails[j].yMm - nails[i].yMm);
        if (spacing < minSpacing) {
          minSpacing = spacing;
          pair = [i, j];
        }
      }
    }
    return { minSpacingMm: minSpacing, closestPair: pair };
  }

  function finishFrame(frame) {
    const spacing = computeNearestSpacing(frame.nails);
    frame.minSpacingMm = spacing.minSpacingMm;
    frame.closestPair = spacing.closestPair;
    frame.spacingWarning = spacing.minSpacingMm < 4.0;
    frame.warnings = [];
    if (frame.spacingWarning) {
      frame.warnings.push("Minimum nail spacing " + formatPlain(spacing.minSpacingMm, 3) + " mm between nails " + (spacing.closestPair[0] + 1) + " and " + (spacing.closestPair[1] + 1) + " is below 4.0 mm; wood splitting risk.");
    }
    return frame;
  }

  function buildCircleFrame(config) {
    const radius = config.boardMm / 2;
    const center = radius;
    const nails = [];
    for (let i = 0; i < config.nailCount; i += 1) {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / config.nailCount;
      nails.push(nailRecord(i, center + radius * Math.cos(angle), center + radius * Math.sin(angle), {
        angleRad: angle,
        angleDeg: normalizeAngleDeg(angle * 180 / Math.PI)
      }));
    }
    return finishFrame({
      type: config.frameType,
      boardMm: config.boardMm,
      widthMm: config.boardMm,
      heightMm: config.boardMm,
      centerXmm: center,
      centerYmm: center,
      radiusMm: radius,
      nailCount: config.nailCount,
      nails: nails
    });
  }

  function buildPolygonFrame(config) {
    const radius = config.boardMm / 2;
    const center = radius;
    const vertices = [];
    for (let k = 0; k < config.sides; k += 1) {
      const angle = -Math.PI / 2 + (k * 2 * Math.PI) / config.sides;
      vertices.push({
        xMm: center + radius * Math.cos(angle),
        yMm: center + radius * Math.sin(angle)
      });
    }
    const edgeLengthMm = Math.hypot(vertices[1].xMm - vertices[0].xMm, vertices[1].yMm - vertices[0].yMm);
    const perimeterMm = edgeLengthMm * config.sides;
    const nails = [];
    for (let i = 0; i < config.nailCount; i += 1) {
      const distance = (perimeterMm * i) / config.nailCount;
      let edgeFloat = distance / edgeLengthMm;
      if (edgeFloat >= config.sides) edgeFloat = 0;
      let edgeIndex = Math.floor(edgeFloat);
      if (edgeIndex >= config.sides) edgeIndex = config.sides - 1;
      let edgeT = edgeFloat - edgeIndex;
      if (edgeT < 0) edgeT = 0;
      if (edgeT > 1) edgeT = 1;
      const a = vertices[edgeIndex];
      const b = vertices[(edgeIndex + 1) % config.sides];
      nails.push(nailRecord(i, a.xMm + (b.xMm - a.xMm) * edgeT, a.yMm + (b.yMm - a.yMm) * edgeT, {
        edgeIndex: edgeIndex,
        edgeT: edgeT,
        perimeterDistanceMm: distance
      }));
    }
    return finishFrame({
      type: config.frameType,
      boardMm: config.boardMm,
      widthMm: config.boardMm,
      heightMm: config.boardMm,
      centerXmm: center,
      centerYmm: center,
      radiusMm: radius,
      nailCount: config.nailCount,
      sides: config.sides,
      edgeLengthMm: edgeLengthMm,
      perimeterMm: perimeterMm,
      vertices: vertices,
      nails: nails
    });
  }

  function buildParabolicAxesFrame(config) {
    const radius = config.boardMm / 2;
    const center = radius;
    const axisCount = 4;
    const distributableCount = config.nailCount - 1;
    const baseCount = Math.floor(distributableCount / axisCount);
    const remainder = distributableCount % axisCount;
    const counts = [];
    const nails = [nailRecord(0, center, center, {
      axisIndex: -1,
      axisT: 0,
      axisPosition: 0,
      sharedAxisCorner: true
    })];
    for (let axis = 0; axis < axisCount; axis += 1) {
      counts.push(baseCount + (axis < remainder ? 1 : 0));
    }
    const angles = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
    let index = 1;
    for (let axis = 0; axis < axisCount; axis += 1) {
      const count = counts[axis];
      for (let j = 0; j < count; j += 1) {
        const axisT = (j + 1) / count;
        const distance = radius * axisT;
        nails.push(nailRecord(index, center + Math.cos(angles[axis]) * distance, center + Math.sin(angles[axis]) * distance, {
          axisIndex: axis,
          axisT: axisT,
          axisPosition: j + 1
        }));
        index += 1;
      }
    }
    return finishFrame({
      type: config.frameType,
      boardMm: config.boardMm,
      widthMm: config.boardMm,
      heightMm: config.boardMm,
      centerXmm: center,
      centerYmm: center,
      radiusMm: radius,
      nailCount: config.nailCount,
      axisCounts: counts,
      sharedCenterNailIndex: 0,
      axisLabels: ["east", "south", "west", "north"],
      nails: nails
    });
  }

  function buildFrameNormalized(config) {
    if (config.frameType === "circle") return buildCircleFrame(config);
    if (config.frameType === "polygon") return buildPolygonFrame(config);
    return buildParabolicAxesFrame(config);
  }

  function buildFrame(input) {
    return buildFrameNormalized(normalizeConfig(input));
  }

  function normalizeAngleDeg(degrees) {
    const result = positiveModulo(degrees, 360);
    return Math.abs(result) < 1e-12 ? 0 : result;
  }

  function makeChord(frame, layer, layerIndex, localIndex, from, to, extra) {
    if (from === to) return null;
    const a = frame.nails[from];
    const b = frame.nails[to];
    const dx = b.xMm - a.xMm;
    const dy = b.yMm - a.yMm;
    const lengthMm = Math.hypot(dx, dy);
    if (!(lengthMm > 0)) return null;
    const chord = {
      id: localIndex,
      indexInLayer: localIndex,
      layerIndex: layerIndex,
      layerId: layer.id,
      rule: layer.rule,
      from: from,
      to: to,
      x1Mm: a.xMm,
      y1Mm: a.yMm,
      x2Mm: b.xMm,
      y2Mm: b.yMm,
      lengthMm: lengthMm,
      tensionN: layer.threadTensionN,
      colorHex: layer.colorHex,
      opacity: layer.opacity
    };
    if (extra) Object.assign(chord, extra);
    return chord;
  }

  function generateModularChords(frame, layer, layerIndex) {
    const chords = [];
    for (let i = 0; i < frame.nailCount; i += layer.stride) {
      const rawTarget = Math.round(layer.multiplier * i + layer.shift);
      const to = positiveModulo(rawTarget, frame.nailCount);
      const chord = makeChord(frame, layer, layerIndex, chords.length, i, to, { sourceNail: i, rawTarget: rawTarget });
      if (chord) chords.push(chord);
    }
    return chords;
  }

  function generateConstantStepChords(frame, layer, layerIndex) {
    const chords = [];
    for (let i = 0; i < frame.nailCount; i += layer.stride) {
      const to = positiveModulo(i + layer.step, frame.nailCount);
      const chord = makeChord(frame, layer, layerIndex, chords.length, i, to, { sourceNail: i, step: layer.step });
      if (chord) chords.push(chord);
    }
    return chords;
  }

  function generateParabolicChords(frame, layer, layerIndex) {
    if (frame.type !== "parabolic-axes") {
      validationError("parabolic rule requires the parabolic-axes frame", "config.layers[" + layerIndex + "].rule");
    }
    const sharedCenter = frame.nails[frame.sharedCenterNailIndex];
    const axes = [[sharedCenter], [sharedCenter], [sharedCenter], [sharedCenter]];
    frame.nails.forEach(function (nail) {
      if (nail.axisIndex >= 0) axes[nail.axisIndex].push(nail);
    });
    axes.forEach(function (axisNails) {
      axisNails.sort(function (a, b) { return a.axisT - b.axisT || a.index - b.index; });
    });
    const chords = [];
    for (let quadrant = 0; quadrant < 4; quadrant += 1) {
      const axisA = axes[quadrant];
      const axisB = axes[(quadrant + 1) % 4];
      const pairCount = Math.min(axisA.length, axisB.length);
      for (let k = 0; k < pairCount; k += layer.stride) {
        const aIndexInAxis = positiveModulo(Math.round(layer.multiplier * k + layer.shift), axisA.length);
        const reversed = positiveModulo(Math.round(k + layer.shift), axisB.length);
        const bIndexInAxis = axisB.length - 1 - reversed;
        const from = axisA[aIndexInAxis].index;
        const to = axisB[bIndexInAxis].index;
        const chord = makeChord(frame, layer, layerIndex, chords.length, from, to, {
          quadrant: quadrant,
          parameterIndex: k,
          axisAIndexInAxis: aIndexInAxis,
          axisBIndexInAxis: bIndexInAxis
        });
        if (chord) chords.push(chord);
      }
    }
    return chords;
  }

  function generateLayerChords(frame, layerInput, layerIndex) {
    if (!frame || !Number.isInteger(frame.nailCount)) validationError("expected a valid frame", "frame");
    const safeLayerIndex = Number.isInteger(layerIndex) && layerIndex >= 0 ? layerIndex : 0;
    const layer = normalizeLayer(layerInput, safeLayerIndex, frame.nailCount);
    if (layer.rule === "modular") return generateModularChords(frame, layer, safeLayerIndex);
    if (layer.rule === "constant-step") return generateConstantStepChords(frame, layer, safeLayerIndex);
    return generateParabolicChords(frame, layer, safeLayerIndex);
  }

  function buildAdjacency(nailCount, chords) {
    const adjacency = [];
    for (let i = 0; i < nailCount; i += 1) adjacency.push([]);
    chords.forEach(function (chord, edgeId) {
      adjacency[chord.from].push(edgeId);
      adjacency[chord.to].push(edgeId);
    });
    adjacency.forEach(function (list) { list.sort(function (a, b) { return a - b; }); });
    return adjacency;
  }

  function connectedComponents(nailCount, chords) {
    const adjacency = buildAdjacency(nailCount, chords);
    const visitedVertices = new Array(nailCount).fill(false);
    const components = [];
    for (let start = 0; start < nailCount; start += 1) {
      if (visitedVertices[start] || adjacency[start].length === 0) continue;
      const vertexStack = [start];
      const vertices = [];
      const edgeSet = new Set();
      visitedVertices[start] = true;
      while (vertexStack.length > 0) {
        const vertex = vertexStack.pop();
        vertices.push(vertex);
        adjacency[vertex].forEach(function (edgeId) {
          edgeSet.add(edgeId);
          const chord = chords[edgeId];
          const other = chord.from === vertex ? chord.to : chord.from;
          if (!visitedVertices[other]) {
            visitedVertices[other] = true;
            vertexStack.push(other);
          }
        });
      }
      vertices.sort(function (a, b) { return a - b; });
      const edgeIds = Array.from(edgeSet).sort(function (a, b) { return a - b; });
      components.push({ vertices: vertices, edgeIds: edgeIds });
    }
    return { adjacency: adjacency, components: components };
  }

  function hasUnusedIncidentEdge(vertex, adjacency, unused) {
    const list = adjacency[vertex];
    for (let i = 0; i < list.length; i += 1) {
      if (unused.has(list[i])) return true;
    }
    return false;
  }

  function followOpenTrail(start, adjacency, edges, unused) {
    const nails = [start];
    const edgeIds = [];
    let current = start;
    for (;;) {
      const incident = adjacency[current];
      let nextEdge = -1;
      for (let i = 0; i < incident.length; i += 1) {
        if (unused.has(incident[i])) {
          nextEdge = incident[i];
          break;
        }
      }
      if (nextEdge === -1) break;
      unused.delete(nextEdge);
      const edge = edges[nextEdge];
      current = edge.from === current ? edge.to : edge.from;
      edgeIds.push(nextEdge);
      nails.push(current);
    }
    return { nails: nails, edgeIds: edgeIds };
  }

  function splitEdgeComponents(edgeIds, edges) {
    const edgeSet = new Set(edgeIds);
    const vertexToEdges = new Map();
    edgeIds.forEach(function (edgeId) {
      const edge = edges[edgeId];
      [edge.from, edge.to].forEach(function (vertex) {
        if (!vertexToEdges.has(vertex)) vertexToEdges.set(vertex, []);
        vertexToEdges.get(vertex).push(edgeId);
      });
    });
    vertexToEdges.forEach(function (list) { list.sort(function (a, b) { return a - b; }); });
    const seenVertices = new Set();
    const result = [];
    const verticesAll = Array.from(vertexToEdges.keys()).sort(function (a, b) { return a - b; });
    verticesAll.forEach(function (start) {
      if (seenVertices.has(start)) return;
      const stack = [start];
      const vertices = [];
      const compEdges = new Set();
      seenVertices.add(start);
      while (stack.length > 0) {
        const vertex = stack.pop();
        vertices.push(vertex);
        vertexToEdges.get(vertex).forEach(function (edgeId) {
          if (!edgeSet.has(edgeId)) return;
          compEdges.add(edgeId);
          const edge = edges[edgeId];
          const other = edge.from === vertex ? edge.to : edge.from;
          if (!seenVertices.has(other)) {
            seenVertices.add(other);
            stack.push(other);
          }
        });
      }
      vertices.sort(function (a, b) { return a - b; });
      result.push({
        vertices: vertices,
        edgeIds: Array.from(compEdges).sort(function (a, b) { return a - b; })
      });
    });
    return result;
  }

  function eulerCircuit(edgeIds, edges) {
    const localAdjacency = new Map();
    edgeIds.forEach(function (edgeId) {
      const edge = edges[edgeId];
      [edge.from, edge.to].forEach(function (vertex) {
        if (!localAdjacency.has(vertex)) localAdjacency.set(vertex, []);
        localAdjacency.get(vertex).push(edgeId);
      });
    });
    localAdjacency.forEach(function (list) { list.sort(function (a, b) { return a - b; }); });
    const vertices = Array.from(localAdjacency.keys()).sort(function (a, b) { return a - b; });
    const start = vertices[0];
    const unused = new Set(edgeIds);
    const vertexStack = [start];
    const edgeStack = [];
    const circuitVerticesReverse = [];
    const circuitEdgesReverse = [];
    while (vertexStack.length > 0) {
      const vertex = vertexStack[vertexStack.length - 1];
      const incident = localAdjacency.get(vertex) || [];
      let nextEdge = -1;
      for (let i = 0; i < incident.length; i += 1) {
        if (unused.has(incident[i])) {
          nextEdge = incident[i];
          break;
        }
      }
      if (nextEdge !== -1) {
        unused.delete(nextEdge);
        const edge = edges[nextEdge];
        const other = edge.from === vertex ? edge.to : edge.from;
        vertexStack.push(other);
        edgeStack.push(nextEdge);
      } else {
        circuitVerticesReverse.push(vertexStack.pop());
        if (edgeStack.length > 0) circuitEdgesReverse.push(edgeStack.pop());
      }
    }
    const nails = circuitVerticesReverse.reverse();
    const circuitEdges = circuitEdgesReverse.reverse();
    return { nails: nails, edgeIds: circuitEdges };
  }

  function rotateClosedCircuit(circuit, startVertex, edges) {
    let startPosition = -1;
    for (let i = 0; i < circuit.nails.length - 1; i += 1) {
      if (circuit.nails[i] === startVertex) {
        startPosition = i;
        break;
      }
    }
    if (startPosition === -1) return null;
    const rotatedEdges = circuit.edgeIds.slice(startPosition).concat(circuit.edgeIds.slice(0, startPosition));
    const nails = [startVertex];
    let current = startVertex;
    rotatedEdges.forEach(function (edgeId) {
      const edge = edges[edgeId];
      current = edge.from === current ? edge.to : edge.from;
      nails.push(current);
    });
    return { nails: nails, edgeIds: rotatedEdges };
  }

  function spliceCircuitIntoTrail(trail, circuit, position) {
    trail.nails = trail.nails.slice(0, position + 1).concat(circuit.nails.slice(1), trail.nails.slice(position + 1));
    trail.edgeIds = trail.edgeIds.slice(0, position).concat(circuit.edgeIds, trail.edgeIds.slice(position));
  }

  function decomposeComponent(component, adjacency, edges) {
    const degree = new Map();
    component.vertices.forEach(function (vertex) { degree.set(vertex, 0); });
    component.edgeIds.forEach(function (edgeId) {
      degree.set(edges[edgeId].from, degree.get(edges[edgeId].from) + 1);
      degree.set(edges[edgeId].to, degree.get(edges[edgeId].to) + 1);
    });
    const oddVertices = component.vertices.filter(function (vertex) { return degree.get(vertex) % 2 === 1; });
    const minimumRuns = oddVertices.length > 0 ? oddVertices.length / 2 : 1;
    const unused = new Set(component.edgeIds);
    const trails = [];
    const starts = oddVertices.length > 0 ? oddVertices : [component.vertices[0]];
    starts.forEach(function (start) {
      if (hasUnusedIncidentEdge(start, adjacency, unused)) {
        trails.push(followOpenTrail(start, adjacency, edges, unused));
      }
    });
    while (unused.size > 0) {
      const remainingEdgeIds = Array.from(unused).sort(function (a, b) { return a - b; });
      const remainingComponents = splitEdgeComponents(remainingEdgeIds, edges);
      remainingComponents.forEach(function (remainingComponent) {
        const circuit = eulerCircuit(remainingComponent.edgeIds, edges);
        circuit.edgeIds.forEach(function (edgeId) { unused.delete(edgeId); });
        const componentVertexSet = new Set(remainingComponent.vertices);
        let inserted = false;
        for (let trailIndex = 0; trailIndex < trails.length && !inserted; trailIndex += 1) {
          const trail = trails[trailIndex];
          for (let position = 0; position < trail.nails.length; position += 1) {
            const vertex = trail.nails[position];
            if (!componentVertexSet.has(vertex)) continue;
            const rotated = rotateClosedCircuit(circuit, vertex, edges);
            if (rotated) {
              spliceCircuitIntoTrail(trail, rotated, position);
              inserted = true;
            }
            break;
          }
        }
        if (!inserted) {
          trails.push({ nails: circuit.nails.slice(), edgeIds: circuit.edgeIds.slice(), fallbackClosedCircuit: true });
        }
      });
    }
    return {
      degree: degree,
      oddVertices: oddVertices,
      minimumRuns: minimumRuns,
      trails: trails
    };
  }

  function analyzeWinding(frame, layer, chords) {
    const edges = chords.map(function (chord, index) {
      return {
        edgeId: index,
        chordId: chord.id,
        from: chord.from,
        to: chord.to,
        lengthMm: chord.lengthMm
      };
    });
    if (edges.length === 0) {
      return {
        runCount: 0,
        tieOffCount: 0,
        componentCount: 0,
        components: [],
        runs: [],
        instructions: [],
        isMinimal: true
      };
    }
    const graph = connectedComponents(frame.nailCount, chords);
    const components = [];
    const runs = [];
    let isMinimal = true;
    graph.components.forEach(function (component, componentIndex) {
      const decomposition = decomposeComponent(component, graph.adjacency, edges);
      const runIndices = [];
      decomposition.trails.forEach(function (trail) {
        const runIndex = runs.length;
        const chordCount = trail.edgeIds.length;
        const lengthMm = trail.edgeIds.reduce(function (sum, edgeId) { return sum + edges[edgeId].lengthMm; }, 0);
        const run = {
          runIndex: runIndex,
          componentIndex: componentIndex,
          startNail: trail.nails[0],
          endNail: trail.nails[trail.nails.length - 1],
          closed: trail.nails[0] === trail.nails[trail.nails.length - 1],
          chordCount: chordCount,
          lengthMm: lengthMm,
          nailSequence: trail.nails.slice(),
          chordSequence: trail.edgeIds.map(function (edgeId) { return edges[edgeId].chordId; }),
          chordIndexes: trail.edgeIds.slice(),
          fallbackClosedCircuit: trail.fallbackClosedCircuit === true
        };
        runIndices.push(runIndex);
        runs.push(run);
      });
      if (decomposition.trails.length !== decomposition.minimumRuns) isMinimal = false;
      components.push({
        componentIndex: componentIndex,
        vertexCount: component.vertices.length,
        chordCount: component.edgeIds.length,
        vertices: component.vertices.slice(),
        oddDegreeCount: decomposition.oddVertices.length,
        oddDegreeNails: decomposition.oddVertices.slice(),
        eulerian: decomposition.oddVertices.length === 0,
        minimumRuns: decomposition.minimumRuns,
        actualRuns: decomposition.trails.length,
        runIndices: runIndices
      });
    });
    const instructions = [];
    runs.forEach(function (run) {
      instructions.push({
        runIndex: run.runIndex,
        stepIndex: instructions.length,
        action: "start",
        nailIndex: run.startNail,
        text: "Run " + (run.runIndex + 1) + ": tie on at nail " + (run.startNail + 1) + "."
      });
      for (let edgePosition = 0; edgePosition < run.chordIndexes.length; edgePosition += 1) {
        const edgeId = run.chordIndexes[edgePosition];
        const edge = edges[edgeId];
        const actualFrom = run.nailSequence[edgePosition];
        const actualTo = run.nailSequence[edgePosition + 1];
        instructions.push({
          runIndex: run.runIndex,
          stepIndex: instructions.length,
          action: "wind",
          nailIndex: actualTo,
          fromNail: actualFrom,
          toNail: actualTo,
          chordId: edge.chordId,
          text: "Wind from nail " + (actualFrom + 1) + " to nail " + (actualTo + 1) + "."
        });
      }
      instructions.push({
        runIndex: run.runIndex,
        stepIndex: instructions.length,
        action: "tie-off",
        nailIndex: run.endNail,
        text: "Tie off run " + (run.runIndex + 1) + " at nail " + (run.endNail + 1) + "."
      });
    });
    return {
      runCount: runs.length,
      tieOffCount: runs.length,
      componentCount: components.length,
      components: components,
      runs: runs,
      instructions: instructions,
      isMinimal: isMinimal
    };
  }

  function addCompensated(accumulator, value) {
    const next = accumulator.sum + value;
    if (Math.abs(accumulator.sum) >= Math.abs(value)) {
      accumulator.compensation += (accumulator.sum - next) + value;
    } else {
      accumulator.compensation += (value - next) + accumulator.sum;
    }
    accumulator.sum = next;
  }

  function compensatedTotal(accumulator) {
    return accumulator.sum + accumulator.compensation;
  }

  function analyzeForces(frame, layers) {
    const accumulators = [];
    const degrees = [];
    for (let i = 0; i < frame.nailCount; i += 1) {
      accumulators.push({
        x: { sum: 0, compensation: 0 },
        y: { sum: 0, compensation: 0 }
      });
      degrees.push(0);
    }
    const equilibriumX = { sum: 0, compensation: 0 };
    const equilibriumY = { sum: 0, compensation: 0 };
    layers.forEach(function (layer) {
      layer.chords.forEach(function (chord) {
        const ux = (chord.x2Mm - chord.x1Mm) / chord.lengthMm;
        const uy = (chord.y2Mm - chord.y1Mm) / chord.lengthMm;
        const fx = ux * chord.tensionN;
        const fy = uy * chord.tensionN;
        addCompensated(accumulators[chord.from].x, fx);
        addCompensated(accumulators[chord.from].y, fy);
        addCompensated(accumulators[chord.to].x, -fx);
        addCompensated(accumulators[chord.to].y, -fy);
        addCompensated(equilibriumX, fx + (-fx));
        addCompensated(equilibriumY, fy + (-fy));
        degrees[chord.from] += 1;
        degrees[chord.to] += 1;
      });
    });
    let maxStressN = -1;
    let maxStressNailIndex = 0;
    const rows = [];
    for (let i = 0; i < frame.nailCount; i += 1) {
      const forceXn = compensatedTotal(accumulators[i].x);
      const forceYn = compensatedTotal(accumulators[i].y);
      const magnitudeN = Math.hypot(forceXn, forceYn);
      const nail = frame.nails[i];
      const radialX = nail.xMm - frame.centerXmm;
      const radialY = nail.yMm - frame.centerYmm;
      const radialDistance = Math.hypot(radialX, radialY);
      let radialOutwardN = 0;
      let tangentialN = 0;
      if (radialDistance > 0) {
        radialOutwardN = (forceXn * radialX + forceYn * radialY) / radialDistance;
        tangentialN = (forceXn * -radialY + forceYn * radialX) / radialDistance;
      }
      const pullAngleDeg = magnitudeN > 0 ? normalizeAngleDeg(Math.atan2(forceYn, forceXn) * 180 / Math.PI) : 0;
      if (magnitudeN > maxStressN) {
        maxStressN = magnitudeN;
        maxStressNailIndex = i;
      }
      rows.push({
        nailIndex: i,
        degree: degrees[i],
        forceXn: forceXn,
        forceYn: forceYn,
        magnitudeN: magnitudeN,
        radialOutwardN: radialOutwardN,
        tangentialN: tangentialN,
        pullAngleDeg: pullAngleDeg
      });
    }
    const resultantXn = compensatedTotal(equilibriumX);
    const resultantYn = compensatedTotal(equilibriumY);
    const resultantMagnitudeN = Math.hypot(resultantXn, resultantYn);
    return {
      nails: rows,
      maxStressNailIndex: maxStressNailIndex,
      maxStressN: rows.length > 0 ? rows[maxStressNailIndex].magnitudeN : 0,
      equilibrium: {
        resultantXn: resultantXn,
        resultantYn: resultantYn,
        resultantMagnitudeN: resultantMagnitudeN,
        toleranceN: 1e-9,
        passed: resultantMagnitudeN < 1e-9
      }
    };
  }

  function analyzeLengths(config, layer, chords, winding) {
    const chordLengthMm = chords.reduce(function (sum, chord) { return sum + chord.lengthMm; }, 0);
    const nailWrapCount = chords.length * 2;
    const nailWrapCircumferenceMm = Math.PI * config.nailDiameterMm;
    const wrapAllowanceMm = nailWrapCount * nailWrapCircumferenceMm;
    const knotAllowanceTotalMm = winding.runCount * config.knotAllowanceMm;
    const totalMm = chordLengthMm + wrapAllowanceMm + knotAllowanceTotalMm;
    return {
      chordLengthMm: chordLengthMm,
      nailWrapCount: nailWrapCount,
      nailWrapCircumferenceMm: nailWrapCircumferenceMm,
      wrapAllowanceMm: wrapAllowanceMm,
      knotAllowancePerRunMm: config.knotAllowanceMm,
      knotAllowanceTotalMm: knotAllowanceTotalMm,
      totalMm: totalMm,
      totalMeters: totalMm / MM_PER_METER,
      totalYards: totalMm / MM_PER_YARD
    };
  }

  function sumLengths(lengthRows) {
    return lengthRows.reduce(function (acc, row) {
      acc.chordLengthMm += row.chordLengthMm;
      acc.wrapAllowanceMm += row.wrapAllowanceMm;
      acc.knotAllowanceTotalMm += row.knotAllowanceTotalMm;
      acc.totalMm += row.totalMm;
      return acc;
    }, { chordLengthMm: 0, wrapAllowanceMm: 0, knotAllowanceTotalMm: 0, totalMm: 0 });
  }

  function expectedCandidateCount(frame, layer) {
    if (layer.rule !== "parabolic") return Math.ceil(frame.nailCount / layer.stride);
    let total = 0;
    for (let quadrant = 0; quadrant < 4; quadrant += 1) {
      const pairCount = Math.min(frame.axisCounts[quadrant], frame.axisCounts[(quadrant + 1) % 4]);
      total += Math.ceil(pairCount / layer.stride);
    }
    return total;
  }

  function analyzeProject(input) {
    const config = normalizeConfig(input);
    const frame = buildFrameNormalized(config);
    let nextChordId = 0;
    const layers = config.layers.map(function (layer, layerIndex) {
      const chords = generateLayerChords(frame, layer, layerIndex);
      chords.forEach(function (chord) {
        chord.id = nextChordId;
        nextChordId += 1;
      });
      const winding = analyzeWinding(frame, layer, chords);
      const lengths = analyzeLengths(config, layer, chords, winding);
      return {
        index: layerIndex,
        id: layer.id,
        name: layer.name,
        rule: layer.rule,
        multiplier: layer.multiplier,
        shift: layer.shift,
        stride: layer.stride,
        step: layer.step,
        colorHex: layer.colorHex,
        opacity: layer.opacity,
        threadTensionN: layer.threadTensionN,
        chordCount: chords.length,
        skippedDegenerateCount: Math.max(0, expectedCandidateCount(frame, layer) - chords.length),
        chords: chords,
        winding: winding,
        lengths: lengths
      };
    });
    const forces = analyzeForces(frame, layers);
    const lengthTotals = sumLengths(layers.map(function (layer) { return layer.lengths; }));
    const warnings = frame.warnings.slice();
    layers.forEach(function (layer) {
      if (!layer.winding.isMinimal) {
        warnings.push("Layer " + (layer.index + 1) + " winding decomposition exceeded the graph-theoretic minimum.");
      }
      if (layer.chordCount === 0) {
        warnings.push("Layer " + (layer.index + 1) + " has no non-degenerate chords.");
      }
    });
    return {
      engineVersion: VERSION,
      config: config,
      frame: frame,
      layers: layers,
      forces: forces,
      totals: {
        chordCount: layers.reduce(function (sum, layer) { return sum + layer.chordCount; }, 0),
        runCount: layers.reduce(function (sum, layer) { return sum + layer.winding.runCount; }, 0),
        tieOffCount: layers.reduce(function (sum, layer) { return sum + layer.winding.tieOffCount; }, 0),
        chordLengthMm: lengthTotals.chordLengthMm,
        wrapAllowanceMm: lengthTotals.wrapAllowanceMm,
        knotAllowanceTotalMm: lengthTotals.knotAllowanceTotalMm,
        totalMm: lengthTotals.totalMm,
        totalMeters: lengthTotals.totalMm / MM_PER_METER,
        totalYards: lengthTotals.totalMm / MM_PER_YARD
      },
      warnings: warnings
    };
  }

  const PRESETS = Object.freeze({
    "cardioid-bloom": Object.freeze({
      label: "Cardioid Bloom",
      description: "Classic modular cardioid caustic on a circular loom.",
      config: Object.freeze({
        frameType: "circle",
        boardMm: 300,
        nailCount: 120,
        sides: 6,
        knotAllowanceMm: 75,
        nailDiameterMm: 3,
        layers: Object.freeze([Object.freeze({
          id: "cardioid",
          name: "Cardioid bloom",
          rule: "modular",
          multiplier: 2,
          shift: 0,
          stride: 1,
          step: 1,
          colorHex: "#D4376D",
          opacity: 0.88,
          threadTensionN: 2.5
        })])
      })
    }),
    "nephroid-gold": Object.freeze({
      label: "Nephroid Gold",
      description: "Two-cusp nephroid caustic in warm gold and amber.",
      config: Object.freeze({
        frameType: "circle",
        boardMm: 320,
        nailCount: 144,
        sides: 6,
        knotAllowanceMm: 80,
        nailDiameterMm: 3,
        layers: Object.freeze([
          Object.freeze({
            id: "nephroid-gold",
            name: "Nephroid gold",
            rule: "modular",
            multiplier: 3,
            shift: 0,
            stride: 1,
            step: 1,
            colorHex: "#D99A16",
            opacity: 0.86,
            threadTensionN: 2.7
          }),
          Object.freeze({
            id: "nephroid-amber",
            name: "Amber echo",
            rule: "modular",
            multiplier: 3,
            shift: 2,
            stride: 2,
            step: 1,
            colorHex: "#F2C14E",
            opacity: 0.56,
            threadTensionN: 2.2
          })
        ])
      })
    }),
    "parabolic-hyperbola": Object.freeze({
      label: "Parabolic Hyperbola",
      description: "Four-quadrant orthogonal axis envelopes in two colors.",
      config: Object.freeze({
        frameType: "parabolic-axes",
        boardMm: 300,
        nailCount: 96,
        sides: 6,
        knotAllowanceMm: 70,
        nailDiameterMm: 3,
        layers: Object.freeze([
          Object.freeze({
            id: "hyperbola-cyan",
            name: "Cyan hyperbola",
            rule: "parabolic",
            multiplier: 1,
            shift: 0,
            stride: 1,
            step: 1,
            colorHex: "#168CAB",
            opacity: 0.86,
            threadTensionN: 2.4
          }),
          Object.freeze({
            id: "hyperbola-magenta",
            name: "Magenta hyperbola",
            rule: "parabolic",
            multiplier: 1,
            shift: 2,
            stride: 1,
            step: 1,
            colorHex: "#C13E8C",
            opacity: 0.68,
            threadTensionN: 2.1
          })
        ])
      })
    }),
    "double-harmonic-prism": Object.freeze({
      label: "Double Harmonic Prism",
      description: "Complementary modular harmonics with a phase-shifted prism.",
      config: Object.freeze({
        frameType: "circle",
        boardMm: 310,
        nailCount: 150,
        sides: 6,
        knotAllowanceMm: 85,
        nailDiameterMm: 3,
        layers: Object.freeze([
          Object.freeze({
            id: "harmonic-two",
            name: "Second harmonic",
            rule: "modular",
            multiplier: 2,
            shift: 0,
            stride: 1,
            step: 1,
            colorHex: "#1D9A8A",
            opacity: 0.84,
            threadTensionN: 2.6
          }),
          Object.freeze({
            id: "harmonic-five",
            name: "Fifth harmonic prism",
            rule: "modular",
            multiplier: 5,
            shift: 7,
            stride: 1,
            step: 1,
            colorHex: "#E86C2F",
            opacity: 0.64,
            threadTensionN: 2.3
          })
        ])
      })
    }),
    "prime-star-mandala": Object.freeze({
      label: "Prime Star Mandala",
      description: "Prime 127-nail single-cycle constant-step star mandala.",
      config: Object.freeze({
        frameType: "circle",
        boardMm: 330,
        nailCount: 127,
        sides: 6,
        knotAllowanceMm: 90,
        nailDiameterMm: 3,
        layers: Object.freeze([Object.freeze({
          id: "prime-star",
          name: "Prime star cycle",
          rule: "constant-step",
          multiplier: 2,
          shift: 0,
          stride: 1,
          step: 47,
          colorHex: "#7149C6",
          opacity: 0.88,
          threadTensionN: 2.8
        })])
      })
    })
  });

  function listPresets() {
    return Object.keys(PRESETS).map(function (id) {
      return {
        id: id,
        label: PRESETS[id].label,
        description: PRESETS[id].description
      };
    });
  }

  function getPreset(id) {
    if (!Object.prototype.hasOwnProperty.call(PRESETS, id)) {
      validationError("unknown preset id " + String(id), "preset");
    }
    return {
      id: id,
      label: PRESETS[id].label,
      description: PRESETS[id].description,
      config: normalizeConfig(deepClone(PRESETS[id].config))
    };
  }

  function formatPlain(value, digits) {
    if (!Number.isFinite(value)) return "0";
    const fixed = value.toFixed(digits);
    return fixed.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
  }

  function xmlEscape(value) {
    return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function exportSvg(analysisInput, optionsInput) {
    const analysis = analysisInput && analysisInput.frame ? analysisInput : analyzeProject(analysisInput);
    const options = optionsInput || {};
    const marginMm = Number.isFinite(options.marginMm) ? options.marginMm : 12;
    const threadWidthMm = Number.isFinite(options.threadWidthMm) ? options.threadWidthMm : 0.34;
    const showNailNumbers = options.showNailNumbers === true;
    const width = analysis.frame.widthMm + marginMm * 2;
    const height = analysis.frame.heightMm + marginMm * 2;
    const lines = [];
    lines.push("<svg xmlns=\"" + SVG_XMLNS + "\" viewBox=\"" + formatPlain(-marginMm, 3) + " " + formatPlain(-marginMm, 3) + " " + formatPlain(width, 3) + " " + formatPlain(height, 3) + "\" width=\"" + formatPlain(width, 3) + "mm\" height=\"" + formatPlain(height, 3) + "mm\" role=\"img\" aria-labelledby=\"stringart-title stringart-desc\">");
    lines.push("<title id=\"stringart-title\">StringArt fabrication vector</title>");
    lines.push("<desc id=\"stringart-desc\">Layered thread chords and nail drilling coordinates generated offline.</desc>");
    lines.push("<rect x=\"" + formatPlain(-marginMm, 3) + "\" y=\"" + formatPlain(-marginMm, 3) + "\" width=\"" + formatPlain(width, 3) + "\" height=\"" + formatPlain(height, 3) + "\" fill=\"#ffffff\"/>");
    if (analysis.frame.type === "circle") {
      lines.push("<circle cx=\"" + formatPlain(analysis.frame.centerXmm, 3) + "\" cy=\"" + formatPlain(analysis.frame.centerYmm, 3) + "\" r=\"" + formatPlain(analysis.frame.radiusMm, 3) + "\" fill=\"none\" stroke=\"#444444\" stroke-width=\"0.5\"/>");
    } else if (analysis.frame.type === "polygon") {
      const points = analysis.frame.vertices.map(function (vertex) {
        return formatPlain(vertex.xMm, 3) + "," + formatPlain(vertex.yMm, 3);
      }).join(" ");
      lines.push("<polygon points=\"" + points + "\" fill=\"none\" stroke=\"#444444\" stroke-width=\"0.5\"/>");
    } else {
      lines.push("<line x1=\"" + formatPlain(analysis.frame.centerXmm - analysis.frame.radiusMm, 3) + "\" y1=\"" + formatPlain(analysis.frame.centerYmm, 3) + "\" x2=\"" + formatPlain(analysis.frame.centerXmm + analysis.frame.radiusMm, 3) + "\" y2=\"" + formatPlain(analysis.frame.centerYmm, 3) + "\" stroke=\"#444444\" stroke-width=\"0.5\"/>");
      lines.push("<line x1=\"" + formatPlain(analysis.frame.centerXmm, 3) + "\" y1=\"" + formatPlain(analysis.frame.centerYmm - analysis.frame.radiusMm, 3) + "\" x2=\"" + formatPlain(analysis.frame.centerXmm, 3) + "\" y2=\"" + formatPlain(analysis.frame.centerYmm + analysis.frame.radiusMm, 3) + "\" stroke=\"#444444\" stroke-width=\"0.5\"/>");
    }
    analysis.layers.forEach(function (layer) {
      lines.push("<g id=\"layer-" + xmlEscape(layer.index + 1) + "\" data-layer-id=\"" + xmlEscape(layer.id) + "\" stroke=\"" + xmlEscape(layer.colorHex) + "\" stroke-opacity=\"" + formatPlain(layer.opacity, 3) + "\" stroke-width=\"" + formatPlain(threadWidthMm, 3) + "\" stroke-linecap=\"round\">");
      layer.chords.forEach(function (chord) {
        lines.push("<line x1=\"" + formatPlain(chord.x1Mm, 3) + "\" y1=\"" + formatPlain(chord.y1Mm, 3) + "\" x2=\"" + formatPlain(chord.x2Mm, 3) + "\" y2=\"" + formatPlain(chord.y2Mm, 3) + "\"/>");
      });
      lines.push("</g>");
    });
    lines.push("<g id=\"nail-drilling-marks\" fill=\"none\" stroke=\"#111111\" stroke-width=\"0.35\">");
    analysis.frame.nails.forEach(function (nail) {
      lines.push("<circle cx=\"" + formatPlain(nail.xMm, 3) + "\" cy=\"" + formatPlain(nail.yMm, 3) + "\" r=\"" + formatPlain(Math.max(0.6, analysis.config.nailDiameterMm / 2), 3) + "\"/>");
    });
    lines.push("</g>");
    if (showNailNumbers) {
      lines.push("<g id=\"nail-numbers\" fill=\"#111111\" font-family=\"monospace\" font-size=\"3\" text-anchor=\"middle\">");
      analysis.frame.nails.forEach(function (nail) {
        lines.push("<text x=\"" + formatPlain(nail.xMm, 3) + "\" y=\"" + formatPlain(nail.yMm - 1.5, 3) + "\">" + (nail.index + 1) + "</text>");
      });
      lines.push("</g>");
    }
    lines.push("</svg>");
    return lines.join("\n") + "\n";
  }

  function csvCell(value) {
    let text = value === null || value === undefined ? "" : String(value);
    if (/^\s*[=+\-@\t\r]/.test(text)) text = "'" + text;
    if (/[",\n\r]/.test(text)) text = "\"" + text.replace(/"/g, "\"\"") + "\"";
    return text;
  }

  function csvNumber(value, digits) {
    const text = formatPlain(value, digits);
    return text === "-0" ? "0" : text;
  }

  function exportCsv(analysisInput) {
    const analysis = analysisInput && analysisInput.frame ? analysisInput : analyzeProject(analysisInput);
    const rows = [];
    rows.push(["section", "nail_index", "x_mm", "y_mm", "axis_index", "axis_t", "edge_index", "edge_t"]);
    analysis.frame.nails.forEach(function (nail) {
      rows.push([
        "nail",
        nail.index + 1,
        csvNumber(nail.xMm, 4),
        csvNumber(nail.yMm, 4),
        nail.sharedAxisCorner ? "center" : (nail.axisIndex === undefined ? "" : nail.axisIndex + 1),
        nail.axisT === undefined ? "" : csvNumber(nail.axisT, 6),
        nail.edgeIndex === undefined ? "" : nail.edgeIndex + 1,
        nail.edgeT === undefined ? "" : csvNumber(nail.edgeT, 6)
      ]);
    });
    rows.push(["section", "layer_index", "layer_id", "layer_name", "rule", "multiplier", "shift", "stride", "step", "color_hex", "opacity", "tension_n"]);
    analysis.layers.forEach(function (layer) {
      rows.push([
        "layer",
        layer.index + 1,
        layer.id,
        layer.name,
        layer.rule,
        csvNumber(layer.multiplier, 6),
        csvNumber(layer.shift, 6),
        layer.stride,
        layer.step,
        layer.colorHex,
        csvNumber(layer.opacity, 4),
        csvNumber(layer.threadTensionN, 4)
      ]);
    });
    rows.push(["section", "layer_index", "run_index", "instruction_index", "action", "nail_index", "from_nail", "to_nail", "chord_id", "instruction"]);
    analysis.layers.forEach(function (layer) {
      layer.winding.instructions.forEach(function (instruction) {
        rows.push([
          "winding",
          layer.index + 1,
          instruction.runIndex + 1,
          instruction.stepIndex + 1,
          instruction.action,
          instruction.nailIndex + 1,
          instruction.fromNail === undefined ? "" : instruction.fromNail + 1,
          instruction.toNail === undefined ? "" : instruction.toNail + 1,
          instruction.chordId === undefined ? "" : instruction.chordId,
          instruction.text
        ]);
      });
    });
    rows.push(["section", "nail_index", "degree", "force_x_n", "force_y_n", "net_force_n", "radial_outward_n", "tangential_n", "pull_angle_deg"]);
    analysis.forces.nails.forEach(function (row) {
      rows.push([
        "stress",
        row.nailIndex + 1,
        row.degree,
        csvNumber(row.forceXn, 6),
        csvNumber(row.forceYn, 6),
        csvNumber(row.magnitudeN, 6),
        csvNumber(row.radialOutwardN, 6),
        csvNumber(row.tangentialN, 6),
        csvNumber(row.pullAngleDeg, 4)
      ]);
    });
    const columnCount = rows.reduce(function (max, row) { return Math.max(max, row.length); }, 0);
    return rows.map(function (row) {
      const padded = row.slice();
      while (padded.length < columnCount) padded.push("");
      return padded.map(csvCell).join(",");
    }).join("\n") + "\n";
  }

  function markdownEscape(value) {
    return String(value).replace(/\|/g, "\\|");
  }

  function exportMarkdown(analysisInput) {
    const analysis = analysisInput && analysisInput.frame ? analysisInput : analyzeProject(analysisInput);
    const out = [];
    out.push("# StringArt fabrication brief");
    out.push("");
    out.push("## Frame");
    out.push("");
    out.push("- Frame type: " + analysis.frame.type);
    out.push("- Board: " + formatPlain(analysis.frame.boardMm, 2) + " mm square reference");
    out.push("- Nails: " + analysis.frame.nailCount);
    out.push("- Minimum nail spacing: " + formatPlain(analysis.frame.minSpacingMm, 3) + " mm");
    out.push("- Total thread: " + formatPlain(analysis.totals.totalMeters, 3) + " m (" + formatPlain(analysis.totals.totalYards, 3) + " yd)");
    out.push("- Tie-offs: " + analysis.totals.tieOffCount);
    out.push("- Peak nail stress: " + formatPlain(analysis.forces.maxStressN, 3) + " N at nail " + (analysis.forces.maxStressNailIndex + 1));
    out.push("- Equilibrium residual: " + formatPlain(analysis.forces.equilibrium.resultantMagnitudeN, 12) + " N");
    if (analysis.warnings.length > 0) {
      out.push("");
      out.push("## Warnings");
      out.push("");
      analysis.warnings.forEach(function (warning) { out.push("- " + warning); });
    }
    out.push("");
    out.push("## Layers");
    out.push("");
    out.push("| Layer | Rule | Color | Chords | Runs | Thread m | Thread yd | Tension N |");
    out.push("| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |");
    analysis.layers.forEach(function (layer) {
      out.push("| " + markdownEscape(layer.name) + " | " + layer.rule + " | " + layer.colorHex + " | " + layer.chordCount + " | " + layer.winding.runCount + " | " + formatPlain(layer.lengths.totalMeters, 3) + " | " + formatPlain(layer.lengths.totalYards, 3) + " | " + formatPlain(layer.threadTensionN, 2) + " |");
    });
    out.push("");
    out.push("## Nail drilling coordinates");
    out.push("");
    out.push("| Nail | X mm | Y mm |");
    out.push("| ---: | ---: | ---: |");
    analysis.frame.nails.forEach(function (nail) {
      out.push("| " + (nail.index + 1) + " | " + formatPlain(nail.xMm, 3) + " | " + formatPlain(nail.yMm, 3) + " |");
    });
    analysis.layers.forEach(function (layer) {
      out.push("");
      out.push("## Winding sequence: " + markdownEscape(layer.name));
      out.push("");
      layer.winding.instructions.forEach(function (instruction) {
        out.push((instruction.stepIndex + 1) + ". " + markdownEscape(instruction.text));
      });
    });
    out.push("");
    out.push("## Nail stress table");
    out.push("");
    out.push("| Nail | Degree | Net force N | Radial outward N | Pull angle deg |");
    out.push("| ---: | ---: | ---: | ---: | ---: |");
    analysis.forces.nails.forEach(function (row) {
      out.push("| " + (row.nailIndex + 1) + " | " + row.degree + " | " + formatPlain(row.magnitudeN, 4) + " | " + formatPlain(row.radialOutwardN, 4) + " | " + formatPlain(row.pullAngleDeg, 2) + " |");
    });
    return out.join("\n") + "\n";
  }

  function serializeWorkspace(input) {
    const config = normalizeConfig(input && input.config ? input.config : input);
    return {
      application: "StringArt",
      schemaVersion: 1,
      engineVersion: VERSION,
      config: config
    };
  }

  function exportWorkspace(input) {
    return JSON.stringify(serializeWorkspace(input), null, 2) + "\n";
  }

  function importWorkspace(serialized) {
    let parsed = serialized;
    if (typeof serialized === "string") {
      try {
        parsed = JSON.parse(serialized);
      } catch (error) {
        validationError("invalid JSON: " + error.message, "workspace");
      }
    }
    if (!isPlainObject(parsed)) validationError("expected an object", "workspace");
    if (parsed.application !== "StringArt") validationError("application must be StringArt", "workspace.application");
    if (parsed.schemaVersion !== 1) validationError("schemaVersion must be 1", "workspace.schemaVersion");
    if (!isPlainObject(parsed.config)) validationError("expected a config object", "workspace.config");
    return normalizeConfig(parsed.config);
  }

  return {
    VERSION: VERSION,
    MIN_NAILS: MIN_NAILS,
    MAX_NAILS: MAX_NAILS,
    FRAME_TYPES: FRAME_TYPES.slice(),
    RULES: RULES.slice(),
    normalizeConfig: normalizeConfig,
    buildFrame: buildFrame,
    generateLayerChords: generateLayerChords,
    analyzeWinding: analyzeWinding,
    analyzeProject: analyzeProject,
    analyzeForces: analyzeForces,
    listPresets: listPresets,
    getPreset: getPreset,
    exportSvg: exportSvg,
    exportCsv: exportCsv,
    exportMarkdown: exportMarkdown,
    serializeWorkspace: serializeWorkspace,
    exportWorkspace: exportWorkspace,
    importWorkspace: importWorkspace,
    _internals: {
      positiveModulo: positiveModulo,
      formatPlain: formatPlain,
      csvCell: csvCell,
      normalizeColorHex: normalizeColorHex
    }
  };
});

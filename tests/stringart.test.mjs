import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
const engine = require(path.join(projectRoot, 'src/stringart_engine.js'));

let assertionCount = 0;

function ok(value, message) {
  assertionCount += 1;
  assert.ok(value, message);
}

function equal(actual, expected, message) {
  assertionCount += 1;
  assert.strictEqual(actual, expected, message);
}

function deepEqual(actual, expected, message) {
  assertionCount += 1;
  assert.deepStrictEqual(actual, expected, message);
}

function almost(actual, expected, tolerance, message) {
  assertionCount += 1;
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    (message || 'numeric mismatch') + ': actual=' + actual + ' expected=' + expected + ' tolerance=' + tolerance
  );
}

function throwsValidation(fn, message) {
  assertionCount += 1;
  assert.throws(fn, function (error) {
    return error && error.name === 'StringArtValidationError';
  }, message);
}

function mod(value, modulus) {
  return ((value % modulus) + modulus) % modulus;
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateForceRows(analysis, label) {
  equal(analysis.forces.nails.length, analysis.frame.nailCount, label + ': force row count');
  const degrees = new Array(analysis.frame.nailCount).fill(0);
  analysis.layers.forEach(function (layer) {
    layer.chords.forEach(function (chord) {
      degrees[chord.from] += 1;
      degrees[chord.to] += 1;
    });
  });
  let expectedMax = -1;
  let expectedIndex = 0;
  analysis.forces.nails.forEach(function (row) {
    ok(finite(row.forceXn) && finite(row.forceYn), label + ': finite force vector at nail ' + row.nailIndex);
    ok(finite(row.magnitudeN) && row.magnitudeN >= 0, label + ': finite nonnegative force magnitude at nail ' + row.nailIndex);
    ok(finite(row.radialOutwardN) && finite(row.tangentialN), label + ': finite radial decomposition at nail ' + row.nailIndex);
    ok(row.pullAngleDeg >= 0 && row.pullAngleDeg < 360, label + ': pull angle in range at nail ' + row.nailIndex);
    equal(row.degree, degrees[row.nailIndex], label + ': degree incidence count at nail ' + row.nailIndex);
    if (row.magnitudeN > expectedMax) {
      expectedMax = row.magnitudeN;
      expectedIndex = row.nailIndex;
    }
  });
  equal(analysis.forces.maxStressNailIndex, expectedIndex, label + ': max stress index');
  almost(analysis.forces.maxStressN, expectedMax, 0, label + ': max stress value');
  ok(analysis.forces.equilibrium.resultantMagnitudeN < 1e-9, label + ': equilibrium below 1e-9 N');
  equal(analysis.forces.equilibrium.passed, true, label + ': equilibrium pass flag');
}

function validateWinding(analysis, label) {
  analysis.layers.forEach(function (layer) {
    const used = new Set();
    let covered = 0;
    layer.winding.runs.forEach(function (run) {
      equal(run.nailSequence.length, run.chordIndexes.length + 1, label + ': winding nail sequence length');
      equal(run.chordSequence.length, run.chordIndexes.length, label + ': winding chord sequence length');
      for (let position = 0; position < run.chordIndexes.length; position += 1) {
        const chordIndex = run.chordIndexes[position];
        const chord = layer.chords[chordIndex];
        const a = run.nailSequence[position];
        const b = run.nailSequence[position + 1];
        ok(chord !== undefined, label + ': winding chord exists');
        ok(
          (chord.from === a && chord.to === b) || (chord.from === b && chord.to === a),
          label + ': winding orientation matches chord endpoints'
        );
        ok(!used.has(chordIndex), label + ': winding chord used at most once');
        used.add(chordIndex);
        covered += 1;
      }
      equal(run.startNail, run.nailSequence[0], label + ': run start nail');
      equal(run.endNail, run.nailSequence[run.nailSequence.length - 1], label + ': run end nail');
      equal(run.closed, run.startNail === run.endNail, label + ': closed flag');
      const windInstructions = layer.winding.instructions.filter(function (instruction) {
        return instruction.runIndex === run.runIndex && instruction.action === 'wind';
      });
      equal(windInstructions.length, run.chordIndexes.length, label + ': wind instruction count for run');
      windInstructions.forEach(function (instruction, position) {
        equal(instruction.fromNail, run.nailSequence[position], label + ': instruction actual traversal from nail');
        equal(instruction.toNail, run.nailSequence[position + 1], label + ': instruction actual traversal to nail');
      });
    });
    equal(covered, layer.chordCount, label + ': winding covers every chord');
    equal(used.size, layer.chordCount, label + ': winding uses every chord exactly once');
    const theoretical = layer.winding.components.reduce(function (sum, component) {
      return sum + component.minimumRuns;
    }, 0);
    equal(layer.winding.runCount, theoretical, label + ': minimum winding run count');
    equal(layer.winding.tieOffCount, layer.winding.runCount, label + ': tie-off count equals run count');
    equal(layer.winding.isMinimal, true, label + ': minimal winding flag');
    const expectedInstructions = layer.chordCount + layer.winding.runCount * 2;
    equal(layer.winding.instructions.length, expectedInstructions, label + ': instruction count');
  });
}

function forbiddenByteNeedles() {
  return [
    Buffer.from([104, 116, 116, 112, 58, 47, 47]),
    Buffer.from([104, 116, 116, 112, 115, 58, 47, 47]),
    Buffer.from([0xef, 0x80, 0x94]),
    Buffer.from([0xef, 0x80, 0x93])
  ];
}

function assertNoForbiddenBytes(text, label) {
  const buffer = Buffer.from(text, 'utf8');
  forbiddenByteNeedles().forEach(function (needle, index) {
    equal(buffer.indexOf(needle), -1, label + ': forbidden byte sequence ' + index + ' absent');
  });
}

test('five iconic presets are present, exact, analyzable, and physical', function () {
  const presets = engine.listPresets();
  equal(presets.length, 5, 'preset count');
  deepEqual(presets.map(function (preset) { return preset.id; }), [
    'cardioid-bloom',
    'nephroid-gold',
    'parabolic-hyperbola',
    'double-harmonic-prism',
    'prime-star-mandala'
  ], 'preset ids and order');

  const cardioid = engine.getPreset('cardioid-bloom');
  equal(cardioid.config.frameType, 'circle', 'cardioid frame');
  equal(cardioid.config.nailCount, 120, 'cardioid nails');
  equal(cardioid.config.layers[0].rule, 'modular', 'cardioid rule');
  equal(cardioid.config.layers[0].multiplier, 2, 'cardioid multiplier');

  const nephroid = engine.getPreset('nephroid-gold');
  equal(nephroid.config.nailCount, 144, 'nephroid nails');
  equal(nephroid.config.layers[0].multiplier, 3, 'nephroid multiplier');
  equal(nephroid.config.layers[0].colorHex, '#D99A16', 'nephroid warm gold');

  const hyperbola = engine.getPreset('parabolic-hyperbola');
  equal(hyperbola.config.frameType, 'parabolic-axes', 'hyperbola frame');
  equal(hyperbola.config.nailCount, 96, 'hyperbola nails');
  equal(hyperbola.config.layers.length, 2, 'hyperbola dual color layers');

  const prism = engine.getPreset('double-harmonic-prism');
  equal(prism.config.nailCount, 150, 'prism nails');
  equal(prism.config.layers[0].multiplier, 2, 'prism first harmonic');
  equal(prism.config.layers[1].multiplier, 5, 'prism second harmonic');
  equal(prism.config.layers[1].shift, 7, 'prism phase shift');

  const prime = engine.getPreset('prime-star-mandala');
  equal(prime.config.nailCount, 127, 'prime mandala nails');
  equal(prime.config.layers[0].rule, 'constant-step', 'prime mandala rule');
  equal(prime.config.layers[0].step, 47, 'prime mandala step');

  presets.forEach(function (presetInfo) {
    const preset = engine.getPreset(presetInfo.id);
    const analysis = engine.analyzeProject(preset.config);
    equal(analysis.frame.nailCount, preset.config.nailCount, presetInfo.id + ': frame nail count');
    ok(analysis.totals.chordCount > 0, presetInfo.id + ': chords generated');
    ok(analysis.totals.totalMeters > 0, presetInfo.id + ': positive meter total');
    validateForceRows(analysis, presetInfo.id);
    validateWinding(analysis, presetInfo.id);
  });

  const primeAnalysis = engine.analyzeProject(prime.config);
  equal(primeAnalysis.layers[0].winding.runCount, 1, 'prime mandala one winding run');
  equal(primeAnalysis.layers[0].winding.tieOffCount, 1, 'prime mandala one tie-off');
  equal(primeAnalysis.layers[0].winding.componentCount, 1, 'prime mandala one component');
  equal(primeAnalysis.layers[0].winding.components[0].eulerian, true, 'prime mandala Eulerian component');
  const run = primeAnalysis.layers[0].winding.runs[0];
  equal(run.closed, true, 'prime mandala closed cycle');
  equal(run.nailSequence.length, 128, 'prime mandala sequence includes return to start');
  for (let i = 0; i < run.nailSequence.length - 1; i += 1) {
    const delta = mod(run.nailSequence[i + 1] - run.nailSequence[i], 127);
    ok(delta === 47 || delta === 80, 'prime mandala follows step 47 or its reverse');
  }
});

test('frame geometries produce exact millimeter coordinates and spacing warnings', function () {
  const circleConfig = engine.normalizeConfig({ frameType: 'circle', boardMm: 300, nailCount: 120 });
  const circle = engine.buildFrame(circleConfig);
  equal(circle.nails.length, 120, 'circle nail count');
  almost(circle.minSpacingMm, 2 * 150 * Math.sin(Math.PI / 120), 1e-9, 'circle adjacent chord spacing');
  equal(circle.spacingWarning, false, 'normal circle spacing warning false');
  circle.nails.forEach(function (nail) {
    almost(Math.hypot(nail.xMm - 150, nail.yMm - 150), 150, 1e-9, 'circle radius exact for nail ' + nail.index);
    ok(nail.xMm >= -1e-9 && nail.xMm <= 300.000000001, 'circle x coordinate in board');
    ok(nail.yMm >= -1e-9 && nail.yMm <= 300.000000001, 'circle y coordinate in board');
  });
  almost(circle.nails[0].xMm, 150, 1e-9, 'circle first nail centered horizontally');
  almost(circle.nails[0].yMm, 0, 1e-9, 'circle first nail at top');

  const polygonConfig = engine.normalizeConfig({ frameType: 'polygon', boardMm: 300, nailCount: 120, sides: 6 });
  const polygon = engine.buildFrame(polygonConfig);
  equal(polygon.vertices.length, 6, 'polygon vertex count');
  equal(polygon.nails.length, 120, 'polygon nail count');
  almost(polygon.minSpacingMm, polygon.perimeterMm / 120, 1e-9, 'polygon equal perimeter spacing');
  polygon.nails.forEach(function (nail) {
    ok(Number.isInteger(nail.edgeIndex), 'polygon nail edge index integer');
    ok(nail.edgeIndex >= 0 && nail.edgeIndex < 6, 'polygon nail edge index range');
    ok(nail.edgeT >= 0 && nail.edgeT <= 1, 'polygon nail edge parameter range');
  });

  const axesConfig = engine.normalizeConfig({ frameType: 'parabolic-axes', boardMm: 300, nailCount: 97 });
  const axes = engine.buildFrame(axesConfig);
  deepEqual(axes.axisCounts, [24, 24, 24, 24], 'axis remainder allocation after shared center');
  equal(axes.nails.length, 97, 'axis nail count');
  axes.nails.forEach(function (nail) {
    if (nail.sharedAxisCorner) {
      equal(nail.axisIndex, -1, 'shared center axis sentinel');
      equal(nail.axisT, 0, 'shared center axis parameter');
      almost(nail.xMm, 150, 0, 'shared center x exact');
      almost(nail.yMm, 150, 0, 'shared center y exact');
    } else {
      ok(nail.axisIndex >= 0 && nail.axisIndex < 4, 'axis index range');
      ok(nail.axisT > 0 && nail.axisT <= 1, 'axis parameter range');
    }
    const dx = nail.xMm - 150;
    const dy = nail.yMm - 150;
    if (nail.axisIndex === 0 || nail.axisIndex === 2) almost(dy, 0, 1e-9, 'horizontal axis alignment');
    if (nail.axisIndex === 1 || nail.axisIndex === 3) almost(dx, 0, 1e-9, 'vertical axis alignment');
  });
  equal(axes.sharedCenterNailIndex, 0, 'shared center nail index');
  equal(axes.axisCounts.reduce(function (sum, count) { return sum + count; }, 0) + 1, axes.nailCount, 'axis counts plus shared center equal nail count');
  ok(axes.minSpacingMm > 0, 'axis frame has no duplicate nail coordinates');

  const tight = engine.analyzeProject({ frameType: 'circle', boardMm: 50, nailCount: 360 });
  equal(tight.frame.spacingWarning, true, 'tight spacing warning true');
  ok(tight.frame.minSpacingMm < 4.0, 'tight spacing measured below 4 mm');
  ok(tight.warnings.some(function (warning) { return warning.indexOf('wood splitting risk') !== -1; }), 'wood splitting warning text');
});

test('strict finite-number and schema validation rejects malformed inputs', function () {
  throwsValidation(function () { engine.normalizeConfig(null); }, 'null config rejected');
  throwsValidation(function () { engine.normalizeConfig([]); }, 'array config rejected');
  throwsValidation(function () { engine.normalizeConfig({ frameType: 'triangle' }); }, 'bad frame type rejected');
  throwsValidation(function () { engine.normalizeConfig({ nailCount: 15 }); }, 'too few nails rejected');
  throwsValidation(function () { engine.normalizeConfig({ nailCount: 361 }); }, 'too many nails rejected');
  throwsValidation(function () { engine.normalizeConfig({ nailCount: 120.5 }); }, 'fractional nails rejected');
  throwsValidation(function () { engine.normalizeConfig({ nailCount: Number.NaN }); }, 'NaN nails rejected');
  throwsValidation(function () { engine.normalizeConfig({ nailCount: Infinity }); }, 'infinite nails rejected');
  throwsValidation(function () { engine.normalizeConfig({ boardMm: 0 }); }, 'zero board rejected');
  throwsValidation(function () { engine.normalizeConfig({ boardMm: -10 }); }, 'negative board rejected');
  throwsValidation(function () { engine.normalizeConfig({ boardMm: Number.NaN }); }, 'NaN board rejected');
  throwsValidation(function () { engine.normalizeConfig({ sides: 2 }); }, 'too few polygon sides rejected');
  throwsValidation(function () { engine.normalizeConfig({ sides: 13 }); }, 'too many polygon sides rejected');
  throwsValidation(function () { engine.normalizeConfig({ sides: 5.5 }); }, 'fractional polygon sides rejected');
  throwsValidation(function () { engine.normalizeConfig({ knotAllowanceMm: -1 }); }, 'negative knot allowance rejected');
  throwsValidation(function () { engine.normalizeConfig({ nailDiameterMm: 0 }); }, 'zero nail diameter rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [] }); }, 'empty layers rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{}, {}, {}, {}, {}] }); }, 'five layers rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: 'x' }); }, 'non-array layers rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [null] }); }, 'null layer rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{ rule: 'bogus' }] }); }, 'bad rule rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{ stride: 0 }] }); }, 'zero stride rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{ stride: 1.5 }] }); }, 'fractional stride rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{ step: 0 }] }); }, 'zero step rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{ step: -2 }] }); }, 'negative step rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{ step: 1.25 }] }); }, 'fractional step rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{ colorHex: 'red' }] }); }, 'named color rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{ colorHex: '#12345' }] }); }, 'short malformed color rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{ opacity: -0.01 }] }); }, 'negative opacity rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{ opacity: 1.01 }] }); }, 'excess opacity rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{ threadTensionN: 0 }] }); }, 'zero tension rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{ threadTensionN: Number.NaN }] }); }, 'NaN tension rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{ multiplier: Infinity }] }); }, 'infinite multiplier rejected');
  throwsValidation(function () { engine.normalizeConfig({ layers: [{ shift: Number.NaN }] }); }, 'NaN shift rejected');
  throwsValidation(function () { engine.analyzeProject({ frameType: 'circle', layers: [{ rule: 'parabolic' }] }); }, 'parabolic circle misuse rejected');
  throwsValidation(function () { engine.getPreset('missing'); }, 'unknown preset rejected');
  throwsValidation(function () { engine.importWorkspace('{bad json'); }, 'malformed workspace JSON rejected');
  throwsValidation(function () { engine.importWorkspace({ application: 'Other', schemaVersion: 1, config: {} }); }, 'wrong workspace application rejected');
  throwsValidation(function () { engine.importWorkspace({ application: 'StringArt', schemaVersion: 2, config: {} }); }, 'wrong workspace version rejected');
  throwsValidation(function () { engine.importWorkspace({ application: 'StringArt', schemaVersion: 1 }); }, 'missing workspace config rejected');
});

test('modular, constant-step, stride, and parabolic chord generation are exact', function () {
  const modular = engine.analyzeProject({
    frameType: 'circle',
    boardMm: 200,
    nailCount: 16,
    layers: [{ rule: 'modular', multiplier: 2, shift: 3, stride: 1, threadTensionN: 3.25 }]
  });
  const modularChords = modular.layers[0].chords;
  let expectedCount = 0;
  for (let i = 0; i < 16; i += 1) {
    const target = mod(Math.round(2 * i + 3), 16);
    if (target !== i) expectedCount += 1;
  }
  equal(modularChords.length, expectedCount, 'modular nondegenerate chord count');
  modularChords.forEach(function (chord) {
    const i = chord.sourceNail;
    equal(chord.from, i, 'modular from nail exact');
    equal(chord.to, mod(Math.round(2 * i + 3), 16), 'modular target formula exact');
    equal(chord.tensionN, 3.25, 'chord tension inherited');
    almost(chord.lengthMm, Math.hypot(chord.x2Mm - chord.x1Mm, chord.y2Mm - chord.y1Mm), 0, 'stored chord length exact');
  });

  const stride = engine.analyzeProject({
    frameType: 'circle',
    nailCount: 20,
    layers: [{ rule: 'modular', multiplier: 2, shift: 0, stride: 2 }]
  });
  stride.layers[0].chords.forEach(function (chord) {
    equal(chord.sourceNail % 2, 0, 'stride uses every second source nail');
  });

  const constant = engine.analyzeProject({
    frameType: 'circle',
    nailCount: 17,
    layers: [{ rule: 'constant-step', step: 5, stride: 1 }]
  });
  equal(constant.layers[0].chords.length, 17, 'constant step chord count');
  constant.layers[0].chords.forEach(function (chord) {
    equal(chord.from, chord.sourceNail, 'constant step source exact');
    equal(chord.to, mod(chord.from + 5, 17), 'constant step target exact');
  });

  const directFrame = engine.buildFrame({ frameType: 'circle', boardMm: 200, nailCount: 16 });
  const directChords = engine.generateLayerChords(directFrame, { rule: 'modular', multiplier: 2 }, 0);
  ok(directChords.length > 0, 'direct chord generation applies layer defaults');
  directChords.forEach(function (chord) {
    equal(chord.tensionN, 2.5, 'direct chord generation default tension');
  });
  throwsValidation(function () { engine.generateLayerChords(directFrame, { rule: 'modular', stride: 0 }, 0); }, 'direct chord generation validates stride');

  const oversizedPositiveStepAndStride = engine.analyzeProject({
    frameType: 'circle',
    nailCount: 16,
    layers: [{ rule: 'constant-step', step: 35, stride: 20 }]
  });
  equal(oversizedPositiveStepAndStride.layers[0].chords.length, 1, 'oversized positive stride leaves first source only');
  equal(oversizedPositiveStepAndStride.layers[0].chords[0].to, 3, 'oversized positive step reduced modulo nail count');

  const degenerate = engine.analyzeProject({
    frameType: 'circle',
    nailCount: 16,
    layers: [{ rule: 'modular', multiplier: 1, shift: 0 }]
  });
  equal(degenerate.layers[0].chordCount, 0, 'zero-length self-chords all skipped');
  equal(degenerate.layers[0].winding.runCount, 0, 'degenerate layer has no winding runs');
  ok(degenerate.warnings.some(function (warning) { return warning.indexOf('no non-degenerate chords') !== -1; }), 'degenerate layer warning');

  const parabolic = engine.analyzeProject(engine.getPreset('parabolic-hyperbola').config);
  parabolic.layers[0].chords.forEach(function (chord) {
    const a = parabolic.frame.nails[chord.from];
    const b = parabolic.frame.nails[chord.to];
    ok(a.axisIndex === chord.quadrant || a.sharedAxisCorner === true, 'parabolic first endpoint on quadrant axis or shared corner');
    ok(b.axisIndex === (chord.quadrant + 1) % 4 || b.sharedAxisCorner === true, 'parabolic second endpoint on adjacent axis or shared corner');
    ok(chord.lengthMm > 0, 'parabolic chord positive length');
  });
});

test('thread length accounting includes geometry, nail wraps, and tie-off allowances', function () {
  const config = engine.getPreset('prime-star-mandala').config;
  const analysis = engine.analyzeProject(config);
  const layer = analysis.layers[0];
  const geometric = layer.chords.reduce(function (sum, chord) { return sum + chord.lengthMm; }, 0);
  almost(layer.lengths.chordLengthMm, geometric, 0, 'geometric chord sum exact');
  equal(layer.lengths.nailWrapCount, layer.chordCount * 2, 'nail wrap count');
  almost(layer.lengths.wrapAllowanceMm, layer.chordCount * 2 * Math.PI * config.nailDiameterMm, 1e-9, 'wrap allowance exact');
  equal(layer.lengths.knotAllowanceTotalMm, config.knotAllowanceMm, 'single tie-off knot allowance');
  almost(
    layer.lengths.totalMm,
    layer.lengths.chordLengthMm + layer.lengths.wrapAllowanceMm + layer.lengths.knotAllowanceTotalMm,
    0,
    'total millimeter sum exact'
  );
  almost(layer.lengths.totalMeters, layer.lengths.totalMm / 1000, 0, 'meter conversion exact');
  almost(layer.lengths.totalYards, layer.lengths.totalMm / 914.4, 0, 'yard conversion exact');
  almost(analysis.totals.totalMm, layer.lengths.totalMm, 0, 'single-layer aggregate exact');
  equal(analysis.totals.tieOffCount, 1, 'single tie-off aggregate');
});

test('SVG, CSV, Markdown, and JSON exports are deterministic, safe, and round-trippable', function () {
  const config = engine.getPreset('cardioid-bloom').config;
  const analysis = engine.analyzeProject(config);
  const svg = engine.exportSvg(analysis, { showNailNumbers: true });
  ok(svg.startsWith('<svg '), 'SVG root emitted');
  ok(svg.indexOf('xmlns="http&#58;//www.w3.org/2000/svg"') !== -1, 'SVG namespace present without forbidden literal bytes');
  ok(svg.indexOf('<g id="layer-1"') !== -1, 'SVG layer group emitted');
  ok(svg.indexOf('nail-drilling-marks') !== -1, 'SVG drilling marks emitted');
  equal((svg.match(/<line /g) || []).length, analysis.totals.chordCount, 'SVG line count matches chord count');
  const drillingPart = svg.slice(svg.indexOf('id="nail-drilling-marks"'));
  equal((drillingPart.match(/<circle /g) || []).length, analysis.frame.nailCount, 'SVG drilling circle count');
  assertNoForbiddenBytes(svg, 'SVG export');

  const malicious = engine.getPreset('cardioid-bloom').config;
  malicious.layers[0].id = '@layer';
  malicious.layers[0].name = '=HACKER';
  const csv = engine.exportCsv(engine.analyzeProject(malicious));
  const lines = csv.trim().split('\n');
  equal(lines.filter(function (line) { return line.indexOf('nail,') === 0; }).length, analysis.frame.nailCount, 'CSV nail row count');
  equal(lines.filter(function (line) { return line.indexOf('stress,') === 0; }).length, analysis.frame.nailCount, 'CSV stress row count');
  equal(lines.filter(function (line) { return line.indexOf('layer,') === 0; }).length, 1, 'CSV layer row count');
  equal(lines.filter(function (line) { return line.indexOf('winding,') === 0; }).length, analysis.layers[0].winding.instructions.length, 'CSV winding row count');
  const columnCounts = new Set(lines.map(function (line) { return line.split(',').length; }));
  equal(columnCounts.size, 1, 'CSV rows have a consistent column count');
  lines.forEach(function (line) {
    line.split(',').forEach(function (cell) {
      ok(!/^[=+\-@\t\r]/.test(cell), 'CSV cell formula-injection safe');
    });
  });
  assertNoForbiddenBytes(csv, 'CSV export');
  equal(engine._internals.csvCell('=1+1'), "'=1+1", 'CSV equals prefix neutralized');
  equal(engine._internals.csvCell('+1'), "'+1", 'CSV plus prefix neutralized');
  equal(engine._internals.csvCell('-2'), "'-2", 'CSV minus prefix neutralized');
  equal(engine._internals.csvCell('@x'), "'@x", 'CSV at prefix neutralized');
  equal(engine._internals.csvCell('  =x'), "'  =x", 'CSV whitespace-prefixed formula neutralized');

  const markdown = engine.exportMarkdown(analysis);
  ok(markdown.indexOf('# StringArt fabrication brief') === 0, 'Markdown title');
  ok(markdown.indexOf('## Nail drilling coordinates') !== -1, 'Markdown nail section');
  ok(markdown.indexOf('## Winding sequence') !== -1, 'Markdown winding section');
  ok(markdown.indexOf('## Nail stress table') !== -1, 'Markdown stress section');
  assertNoForbiddenBytes(markdown, 'Markdown export');

  const exported = engine.exportWorkspace(config);
  const exportedAgain = engine.exportWorkspace(config);
  equal(exported, exportedAgain, 'JSON workspace export deterministic');
  const roundTrip = engine.importWorkspace(exported);
  deepEqual(roundTrip, engine.normalizeConfig(config), 'JSON workspace round-trip exact');
  assertNoForbiddenBytes(exported, 'JSON export');
});

test('project files themselves contain no forbidden network or dash byte sequences', function () {
  const files = [];
  function walk(dir) {
    readdirSync(dir).forEach(function (entry) {
      const full = path.join(dir, entry);
      const stat = statSync(full);
      if (stat.isDirectory()) {
        if (entry !== 'node_modules' && entry !== '.git') walk(full);
      } else if (stat.isFile()) {
        files.push(full);
      }
    });
  }
  walk(projectRoot);
  ok(files.length >= 10, 'project file scan covers project files');
  files.forEach(function (file) {
    const bytes = readFileSync(file);
    forbiddenByteNeedles().forEach(function (needle, index) {
      equal(bytes.indexOf(needle), -1, path.relative(projectRoot, file) + ': forbidden byte sequence ' + index + ' absent');
    });
  });
});

test('deterministic fuzz configurations remain physical, minimal, finite, and round-trippable', function () {
  let seed = 123456789;
  function random() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const colors = ['#AA3366', '#2277BB', '#CC8822', '#229966'];
  for (let iteration = 0; iteration < 90; iteration += 1) {
    const frameType = ['circle', 'polygon', 'parabolic-axes'][Math.floor(random() * 3)];
    const nailCount = 16 + Math.floor(random() * 345);
    const layerCount = 1 + Math.floor(random() * 4);
    const layers = [];
    for (let layerIndex = 0; layerIndex < layerCount; layerIndex += 1) {
      let rule = ['modular', 'constant-step', 'parabolic'][Math.floor(random() * 3)];
      if (rule === 'parabolic' && frameType !== 'parabolic-axes') rule = random() < 0.5 ? 'modular' : 'constant-step';
      layers.push({
        id: 'fuzz-' + iteration + '-' + layerIndex,
        name: 'Fuzz layer ' + layerIndex,
        rule: rule,
        multiplier: 1 + random() * 9,
        shift: Math.floor(random() * 61) - 30,
        stride: 1 + Math.floor(random() * 4),
        step: 1 + Math.floor(random() * (nailCount - 1)),
        colorHex: colors[(iteration + layerIndex) % colors.length],
        opacity: 0.35 + random() * 0.6,
        threadTensionN: 0.5 + random() * 5
      });
    }
    const config = {
      frameType: frameType,
      boardMm: 80 + random() * 420,
      nailCount: nailCount,
      sides: 3 + Math.floor(random() * 10),
      knotAllowanceMm: random() * 120,
      nailDiameterMm: 1 + random() * 4,
      layers: layers
    };
    const analysis = engine.analyzeProject(config);
    const label = 'fuzz ' + iteration;
    equal(analysis.frame.nails.length, nailCount, label + ': nail count');
    equal(analysis.layers.length, layerCount, label + ': layer count');
    ok(analysis.frame.minSpacingMm >= 0, label + ': nonnegative spacing');
    ok(finite(analysis.totals.totalMeters), label + ': finite total meters');
    ok(finite(analysis.totals.totalYards), label + ': finite total yards');
    ok(analysis.forces.equilibrium.resultantMagnitudeN < 1e-9, label + ': fuzz equilibrium below 1e-9 N');
    analysis.frame.nails.forEach(function (nail) {
      ok(finite(nail.xMm) && finite(nail.yMm), label + ': finite nail coordinates');
    });
    analysis.layers.forEach(function (layer) {
      const theoretical = layer.winding.components.reduce(function (sum, component) { return sum + component.minimumRuns; }, 0);
      equal(layer.winding.runCount, theoretical, label + ': fuzz minimal run count');
      const covered = layer.winding.runs.reduce(function (sum, run) { return sum + run.chordIndexes.length; }, 0);
      equal(covered, layer.chordCount, label + ': fuzz winding edge coverage');
      ok(finite(layer.lengths.totalMm), label + ': fuzz finite layer length');
      layer.chords.forEach(function (chord) {
        ok(chord.from !== chord.to, label + ': fuzz no self-chords');
        ok(chord.lengthMm > 0, label + ': fuzz positive chord length');
      });
    });
    const roundTrip = engine.importWorkspace(engine.exportWorkspace(config));
    deepEqual(roundTrip, engine.normalizeConfig(config), label + ': fuzz JSON round-trip');
  }
});

test('offline UI shell declares responsive, print, theme, control, and icon assets', function () {
  const html = readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
  const css = readFileSync(path.join(projectRoot, 'styles.css'), 'utf8');
  const sw = readFileSync(path.join(projectRoot, 'sw.js'), 'utf8');
  const manifest = JSON.parse(readFileSync(path.join(projectRoot, 'manifest.webmanifest'), 'utf8'));
  const packageJson = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
  ['presetSelect', 'layerEditor', 'progressScrubber', 'stressOverlay', 'showNumbers', 'loomCanvas', 'tensionChart', 'importJsonInput'].forEach(function (id) {
    ok(html.indexOf('id="' + id + '"') !== -1, 'html control present: ' + id);
  });
  ok(css.indexOf('[data-theme="dark"]') !== -1, 'dark theme stylesheet present');
  ok(css.indexOf('@media (max-width: 390px)') !== -1, '390 px mobile stylesheet present');
  ok(css.indexOf('@media print') !== -1, 'print stylesheet present');
  ok(css.indexOf('overflow-wrap: anywhere') !== -1, 'long metric overflow protection present');
  ok(sw.indexOf('CORE_ASSETS') !== -1, 'service worker core assets declared');
  deepEqual(packageJson.dependencies, {}, 'package dependencies empty');
  deepEqual(packageJson.devDependencies, {}, 'package development dependencies empty');
  equal(manifest.icons.length, 2, 'manifest local icon count');
  manifest.icons.forEach(function (icon) {
    ok(icon.src.indexOf('icons/') === 0, 'manifest icon is local: ' + icon.src);
    ok(existsSync(path.join(projectRoot, icon.src)), 'manifest icon exists: ' + icon.src);
  });
});

test('browser application boot smoke test builds the studio without external dependencies', function () {
  const html = readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
  const ids = Array.from(html.matchAll(/id="([^"]+)"/g), function (match) { return match[1]; });
  class MockClassList {
    constructor() { this.values = new Set(); }
    toggle(name, force) {
      if (force) this.values.add(name);
      else this.values.delete(name);
    }
  }
  class MockStyle {
    constructor() { this.values = {}; }
    setProperty(key, value) { this.values[key] = value; }
    getPropertyValue(key) { return this.values[key] || ''; }
  }
  class MockElement {
    constructor(tag, id) {
      this.tagName = String(tag || 'div').toUpperCase();
      this.id = id || '';
      this.children = [];
      this.dataset = {};
      this.style = new MockStyle();
      this.classList = new MockClassList();
      this.attributes = {};
      this.textContent = '';
      this.value = '';
      this.disabled = false;
      this.checked = false;
      this.files = [];
      this.width = 300;
      this.height = 150;
    }
    appendChild(child) { this.children.push(child); child.parentNode = this; return child; }
    remove() {}
    setAttribute(key, value) { this.attributes[key] = String(value); }
    getAttribute(key) { return this.attributes[key]; }
    addEventListener() {}
    matches() { return false; }
    closest() { return null; }
    getBoundingClientRect() {
      if (this.id === 'tensionChart') return { width: 900, height: 560 };
      return { width: 820, height: 820 };
    }
    getContext() {
      const noop = function () {};
      return {
        canvas: this,
        clearRect: noop,
        fillRect: noop,
        save: noop,
        restore: noop,
        beginPath: noop,
        arc: noop,
        fill: noop,
        stroke: noop,
        moveTo: noop,
        lineTo: noop,
        closePath: noop,
        fillText: noop,
        set fillStyle(value) {},
        set strokeStyle(value) {},
        set lineWidth(value) {},
        set globalAlpha(value) {},
        set lineCap(value) {},
        set lineJoin(value) {},
        set font(value) {},
        set textAlign(value) {},
        set textBaseline(value) {}
      };
    }
  }
  const elements = new Map(ids.map(function (id) {
    const tag = id === 'loomCanvas' || id === 'tensionChart' ? 'canvas' : 'div';
    return [id, new MockElement(tag, id)];
  }));
  elements.get('presetSelect').value = 'custom';
  elements.get('progressScrubber').value = '100';
  const meta = new MockElement('meta');
  const documentMock = {
    documentElement: new MockElement('html'),
    body: new MockElement('body'),
    getElementById: function (id) { return elements.get(id) || null; },
    createElement: function (tag) { return new MockElement(tag); },
    createTextNode: function (text) { return { textContent: String(text), nodeType: 3 }; },
    querySelector: function (selector) { return selector.indexOf('theme-color') !== -1 ? meta : null; }
  };
  const storage = new Map();
  const context = {
    console: console,
    document: documentMock,
    navigator: {},
    localStorage: {
      getItem: function (key) { return storage.has(key) ? storage.get(key) : null; },
      setItem: function (key, value) { storage.set(key, String(value)); },
      removeItem: function (key) { storage.delete(key); }
    },
    getComputedStyle: function () {
      return {
        getPropertyValue: function (name) {
          return {
            '--surface-strong': '#ffffff',
            '--ink': '#111111',
            '--muted': '#666666',
            '--line': '#cccccc',
            '--accent': '#a32f62',
            '--danger': '#a82020',
            '--warn': '#9a5b00',
            '--good': '#176b52'
          }[name] || '';
        }
      };
    },
    devicePixelRatio: 1,
    location: { protocol: 'file:' },
    matchMedia: function () { return { matches: false }; },
    addEventListener: function () {},
    setTimeout: function () {},
    Blob: function () {},
    URL: {
      createObjectURL: function () { return 'blob:local'; },
      revokeObjectURL: function () {}
    },
    print: function () {}
  };
  context.window = context;
  context.globalThis = context;
  vm.createContext(context);
  ['src/stringart_engine.js', 'src/app.js'].forEach(function (file) {
    vm.runInContext(readFileSync(path.join(projectRoot, file), 'utf8'), context, { filename: file });
  });
  const summary = elements.get('fabricationSummary').textContent;
  ok(summary.indexOf('STRINGART FABRICATION BRIEF') === 0, 'ui smoke summary rendered');
  equal(elements.get('metricsGrid').children.length, 8, 'ui smoke metric cards rendered');
  equal(elements.get('layerEditor').children.length, 1, 'ui smoke initial layer editor rendered');
  ok(elements.get('loomCanvas').width >= 240, 'ui smoke loom canvas sized');
  ok(elements.get('tensionChart').width >= 240, 'ui smoke tension chart sized');
  equal(elements.get('validationStatus').textContent, 'Workspace valid and autosaved locally.', 'ui smoke validation status');
});

test('assertion count report', function () {
  ok(assertionCount > 1000, 'more than 1,000 assertions executed');
  console.log('ASSERTION_COUNT=' + assertionCount);
});

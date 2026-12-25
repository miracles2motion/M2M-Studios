/** Ink-Story-Shorts Phase 5 — loudness mastering args/parsing/closed loop (node:test). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLoudnessMaster,
  buildEbur128MeasureArgs,
  buildLoudnormFilter,
  buildLoudnormMeasureArgs,
  buildMasteringArgs,
  parseEbur128IntegratedLoudness,
  parseLoudnormMeasurement,
  parseTargetLufs,
} from './loudnessMaster.mjs';

const FAKE_MEASURE_STDERR = `[aost#0:0] ... Parsed_loudnorm_0 ...
{
\t"input_i" : "-22.40",
\t"input_tp" : "-3.10",
\t"input_lra" : "18.30",
\t"input_thresh" : "-32.51",
\t"output_i" : "-16.00",
\t"target_offset" : "6.40",
\t"normalization_type" : "dynamic"
}
size=0kB time=00:00:09.60`;

const MEASURED = { inputI: -22.4, inputTp: -3.1, inputLra: 18.3, inputThresh: -32.51, targetOffset: 6.4 };

const eburSummary = (i) => `[Parsed_ebur128_0 @ 0x55] Summary:

[Parsed_ebur128_0 @ 0x55] Integrated loudness:
[Parsed_ebur128_0 @ 0x55]   I:         ${i} LUFS
[Parsed_ebur128_0 @ 0x55]   Threshold: -26.3 LUFS

[Parsed_ebur128_0 @ 0x55] Loudness range:
[Parsed_ebur128_0 @ 0x55]   LRA:         5.0 LU
size=0kB time=00:00:09.60`;

/** Runner dispatching by argv content; records every call. */
function scriptedRunner({ measureIn = FAKE_MEASURE_STDERR, measureOut = [] } = {}) {
  const calls = [];
  let outIndex = 0;
  const runner = async (args) => {
    calls.push(args);
    const joined = args.join(' ');
    if (joined.includes('print_format=json')) return measureIn;
    if (joined.includes('ebur128')) {
      const value = measureOut[Math.min(outIndex, measureOut.length - 1)];
      outIndex += 1;
      return value === null || value === undefined ? eburSummary('-16.0') : value;
    }
    return '';
  };
  return { calls, runner };
}

describe('parseTargetLufs', () => {
  it('accepts the spec default -16 and range bounds', () => {
    assert.equal(parseTargetLufs('-16'), -16);
    assert.equal(parseTargetLufs(-24), -24);
    assert.equal(parseTargetLufs(-10), -10);
  });

  it('returns null when not requested', () => {
    assert.equal(parseTargetLufs(undefined), null);
    assert.equal(parseTargetLufs(true), null);
    assert.equal(parseTargetLufs(''), null);
  });

  it('rejects out-of-range and non-numeric values', () => {
    assert.throws(() => parseTargetLufs(-30), /outside the supported range/);
    assert.throws(() => parseTargetLufs(-9), /outside the supported range/);
    assert.throws(() => parseTargetLufs('loud'), /Invalid --lufs/);
  });
});

describe('buildLoudnormFilter', () => {
  it('is plain single-pass loudnorm without measurement', () => {
    assert.equal(buildLoudnormFilter(-16, null), 'loudnorm=I=-16:TP=-1.5:LRA=5');
  });

  it('switches to measured linear mode with measurement values', () => {
    const filter = buildLoudnormFilter(-16, MEASURED);
    assert.match(filter, /measured_I=-22\.4/);
    assert.match(filter, /measured_TP=-3\.1/);
    assert.match(filter, /measured_LRA=18\.3/);
    assert.match(filter, /measured_thresh=-32\.51/);
    assert.match(filter, /offset=6\.4/);
    assert.match(filter, /linear=true/);
  });
});

describe('parseLoudnormMeasurement', () => {
  it('extracts numeric measurement from ffmpeg stderr JSON', () => {
    assert.deepEqual(parseLoudnormMeasurement(FAKE_MEASURE_STDERR), MEASURED);
  });

  it('returns null for missing/garbage output', () => {
    assert.equal(parseLoudnormMeasurement(''), null);
    assert.equal(parseLoudnormMeasurement('no json here'), null);
    assert.equal(parseLoudnormMeasurement('{"unrelated": true}'), null);
    assert.equal(parseLoudnormMeasurement(undefined), null);
  });
});

describe('parseEbur128IntegratedLoudness', () => {
  it('reads the Summary integrated loudness', () => {
    assert.equal(parseEbur128IntegratedLoudness(eburSummary('-16.1')), -16.1);
    assert.equal(parseEbur128IntegratedLoudness(eburSummary('-20.8')), -20.8);
  });

  it('falls back to the last frame reading', () => {
    const frames = 'I: -22.4 LUFS ... I: -13.1 LUFS';
    assert.equal(parseEbur128IntegratedLoudness(frames), -13.1);
  });

  it('returns null for silence (-inf) and garbage', () => {
    assert.equal(parseEbur128IntegratedLoudness(eburSummary('-inf')), null);
    assert.equal(parseEbur128IntegratedLoudness('nothing'), null);
    assert.equal(parseEbur128IntegratedLoudness(''), null);
    assert.equal(parseEbur128IntegratedLoudness(undefined), null);
  });
});

describe('measure args', () => {
  it('loudnorm measure uses print_format=json to the null muxer', () => {
    const args = buildLoudnormMeasureArgs({ input: 'in.mp4' });
    assert.match(args.join(' '), /loudnorm=print_format=json/);
    assert.equal(args[args.indexOf('-i') + 1], 'in.mp4');
  });

  it('ebur128 verify measures the output file', () => {
    const args = buildEbur128MeasureArgs({ input: 'out.mp4' });
    assert.match(args.join(' '), /ebur128/);
    assert.equal(args[args.indexOf('-i') + 1], 'out.mp4');
  });
});

describe('buildMasteringArgs', () => {
  it('emits loudnorm at the target with bounded x264', () => {
    const args = buildMasteringArgs({ input: 'in.mp4', output: 'out.mp4', lufs: -16 });
    const joined = args.join(' ');
    assert.match(joined, /loudnorm=I=-16:TP=-1\.5:LRA=5( |$)/);
    assert.match(joined, /-crf 20/);
    assert.match(joined, /-maxrate 18M/);
    assert.match(joined, /-bufsize 36M/);
    assert.equal(args[args.indexOf('-i') + 1], 'in.mp4');
    assert.equal(args[args.length - 1], 'out.mp4');
  });

  it('includes measured values when provided', () => {
    const args = buildMasteringArgs({ input: 'in.mp4', output: 'out.mp4', lufs: -16, measured: MEASURED });
    assert.match(args.join(' '), /measured_I=-22\.4/);
  });
});

describe('applyLoudnessMaster', () => {
  it('measures, masters with measured gain, verifies once when on target', async () => {
    const { calls, runner } = scriptedRunner({ measureOut: [eburSummary('-16.1')] });
    const summary = await applyLoudnessMaster({ input: 'a.mp4', output: 'b.mp4', lufs: -16, runner });
    assert.equal(calls.length, 3);
    assert.match(calls[0].join(' '), /print_format=json/);
    assert.match(calls[1].join(' '), /measured_I=-22\.4/);
    assert.match(calls[2].join(' '), /ebur128/);
    assert.equal(summary.mode, 'two-pass');
    assert.equal(summary.targetLufs, -16);
    assert.equal(summary.measuredIntegratedLufs, -22.4);
    assert.equal(summary.finalMeasuredLufs, -16.1);
    assert.equal(summary.correctionPasses, 0);
    assert.equal(summary.video, 'libx264 -crf 20 -maxrate 18M -bufsize 36M');
  });

  it('retargets and re-masters when the output missed tolerance', async () => {
    const { calls, runner } = scriptedRunner({ measureOut: [eburSummary('-13.1'), eburSummary('-15.9')] });
    const summary = await applyLoudnessMaster({ input: 'a.mp4', output: 'b.mp4', lufs: -16, runner });
    assert.equal(calls.length, 5);
    // First pass overshot by +2.9 LU, so the correction target is -18.9.
    assert.match(calls[3].join(' '), /loudnorm=I=-18\.9:/);
    assert.equal(summary.correctionPasses, 1);
    assert.equal(summary.finalMeasuredLufs, -15.9);
    assert.equal(summary.targetLufs, -16);
  });

  it('falls back to single-pass when measurement is unavailable', async () => {
    const { calls, runner } = scriptedRunner({ measureIn: '', measureOut: [eburSummary('-16.2')] });
    const summary = await applyLoudnessMaster({ input: 'a.mp4', output: 'b.mp4', lufs: -16, runner });
    assert.equal(summary.mode, 'single-pass');
    assert.equal(summary.measuredIntegratedLufs, null);
    assert.doesNotMatch(calls[1].join(' '), /measured_I=/);
  });

  it('still masters when the measure spawn throws', async () => {
    let n = 0;
    const runner = async (args) => {
      n += 1;
      if (args.join(' ').includes('print_format=json')) throw new Error('measure boom');
      if (args.join(' ').includes('ebur128')) return eburSummary('-16.0');
      return '';
    };
    const summary = await applyLoudnessMaster({ input: 'a.mp4', output: 'b.mp4', lufs: -16, runner });
    assert.equal(summary.mode, 'single-pass');
    assert.equal(summary.finalMeasuredLufs, -16);
  });

  it('accepts unverifiable (silent) output without correction loops', async () => {
    const { calls, runner } = scriptedRunner({ measureOut: [eburSummary('-inf')] });
    const summary = await applyLoudnessMaster({ input: 'a.mp4', output: 'b.mp4', lufs: -16, runner });
    assert.equal(calls.length, 3);
    assert.equal(summary.finalMeasuredLufs, null);
    assert.equal(summary.correctionPasses, 0);
  });

  it('requires a numeric target', async () => {
    let ran = false;
    await assert.rejects(
      () => applyLoudnessMaster({ input: 'a', output: 'b', runner: async () => { ran = true; return ''; } }),
      /requires a numeric/,
    );
    assert.equal(ran, false);
  });
});

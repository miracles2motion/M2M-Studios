/**
 * Broadcast loudness mastering for the headless render CLI (Ink-Story-Shorts
 * Phase 5): loudnorm to a target LUFS with bounded x264 rate control, so a
 * 1080×1920 grained clip lands on target and stays inside ~6–20 Mbps.
 *
 * Strategy (version-proof): measure the programme (loudnorm JSON), master
 * with measured linear gain when available, then MEASURE THE OUTPUT and
 * correct the target if it missed by more than 0.5 LU (max 3 passes).
 * Single-pass loudnorm alone can miss by several LU — and measured-mode
 * behaviour varies across ffmpeg builds — so the output is always verified
 * and retargeted instead of trusted. Silent programmes (no measurable
 * loudness) are accepted as-is.
 *
 * Pure argument building/parsing lives here (unit-tested); the actual ffmpeg
 * spawns are the only side effects and fail loudly when ffmpeg is off PATH.
 */
import { spawn } from 'node:child_process';

/** Schema bounds for `inkShortProfile.targetLufs` — the CLI accepts the same range. */
export const LUFS_MIN = -24;
export const LUFS_MAX = -10;
/** Output must land within this many LU of the target or a correction pass runs. */
export const LUFS_TOLERANCE = 0.5;
/** Hard cap on mastering passes (initial + corrections). */
export const LUFS_MAX_PASSES = 3;

/** Parses/validates a `--lufs` flag value. Returns null for "not requested". */
export function parseTargetLufs(value) {
  if (value === undefined || value === null || value === true || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid --lufs value "${String(value)}": expected a number between ${LUFS_MIN} and ${LUFS_MAX} (e.g. --lufs -16).`);
  }
  if (n < LUFS_MIN || n > LUFS_MAX) {
    throw new Error(`--lufs ${n} is outside the supported range ${LUFS_MIN}..${LUFS_MAX} LUFS.`);
  }
  return n;
}

/** ffmpeg argv for measurement pass 1 (loudnorm JSON report on stderr). */
export function buildLoudnormMeasureArgs({ input }) {
  return ['-hide_banner', '-i', String(input), '-vn', '-af', 'loudnorm=print_format=json', '-f', 'null', '-'];
}

/** ffmpeg argv for verifying a mastered file (EBU R128 integrated loudness). */
export function buildEbur128MeasureArgs({ input }) {
  return ['-hide_banner', '-i', String(input), '-vn', '-af', 'ebur128', '-f', 'null', '-'];
}

/**
 * Extracts the integrated loudness (LUFS) from `ebur128` stderr output.
 * Prefers the Summary block; falls back to the last per-frame reading.
 * Returns null for silence/unparseable output (nothing to normalize).
 */
export function parseEbur128IntegratedLoudness(stderr) {
  if (typeof stderr !== 'string' || stderr.length === 0) return null;
  const summary = stderr.match(/Integrated loudness:[\s\S]*?I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/);
  if (summary) return Number(summary[1]);
  const matches = [...stderr.matchAll(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/g)];
  if (matches.length === 0) return null;
  return Number(matches[matches.length - 1][1]);
}

/**
 * Parses the loudnorm JSON measurement block out of ffmpeg stderr.
 * Returns `{ inputI, inputTp, inputLra, inputThresh, targetOffset }`
 * (numbers, nulls where absent) or null when no block is present.
 */
export function parseLoudnormMeasurement(stderr) {
  if (typeof stderr !== 'string' || stderr.length === 0) return null;
  const start = stderr.lastIndexOf('{');
  const end = stderr.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(stderr.slice(start, end + 1));
    const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== undefined && v !== '' ? Number(v) : null);
    const measurement = {
      inputI: num(parsed.input_i),
      inputTp: num(parsed.input_tp),
      inputLra: num(parsed.input_lra),
      inputThresh: num(parsed.input_thresh),
      targetOffset: num(parsed.target_offset),
    };
    if (measurement.inputI === null || measurement.inputTp === null) return null;
    return measurement;
  } catch {
    return null;
  }
}

/** Builds the loudnorm filter string; measured values switch to linear mode. */
export function buildLoudnormFilter(lufs, measured) {
  const target = Number(lufs);
  const base = `loudnorm=I=${target}:TP=-1.5:LRA=5`;
  if (!measured) return base;
  return `${base}:measured_I=${measured.inputI}:measured_TP=${measured.inputTp}:measured_LRA=${measured.inputLra ?? 0}:measured_thresh=${measured.inputThresh ?? target - 0.1}:offset=${measured.targetOffset ?? 0}:linear=true`;
}

/** ffmpeg argv for one mastering pass (loudnorm + bounded x264). */
export function buildMasteringArgs({ input, output, lufs, measured = null }) {
  return [
    '-y',
    '-hide_banner',
    '-i', String(input),
    '-filter:a', buildLoudnormFilter(lufs, measured),
    '-c:v', 'libx264',
    '-preset', 'medium',
    '-crf', '20',
    '-maxrate', '18M',
    '-bufsize', '36M',
    '-c:a', 'aac',
    '-b:a', '192k',
    '-ar', '48000',
    '-movflags', '+faststart',
    String(output),
  ];
}

/** Human-readable mastering summary recorded in the render report. */
export function describeMastering(lufs, measured = null, extra = {}) {
  const target = Number(lufs);
  return {
    targetLufs: target,
    mode: measured ? 'two-pass' : 'single-pass',
    measuredIntegratedLufs: measured?.inputI ?? null,
    finalMeasuredLufs: extra.finalMeasuredLufs ?? null,
    correctionPasses: extra.correctionPasses ?? 0,
    audioFilter: extra.audioFilter ?? buildLoudnormFilter(target, measured),
    video: 'libx264 -crf 20 -maxrate 18M -bufsize 36M',
  };
}

function defaultRunner(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 65536) stderr = stderr.slice(-65536);
    });
    child.on('error', (error) => {
      if (error?.code === 'ENOENT') {
        reject(new Error('ffmpeg was not found on PATH. Install ffmpeg (https://ffmpeg.org/download.html) or re-run without --lufs.'));
      } else {
        reject(error);
      }
    });
    child.on('close', (code) => {
      if (code === 0) resolve(stderr);
      else reject(new Error(`ffmpeg failed (exit ${code}).\n${stderr.trim().split('\n').slice(-5).join('\n')}`));
    });
  });
}

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Runs the mastering pass from `input` to `output`: measure, master, verify,
 * and retarget when the output missed the loudness tolerance. `runner` is
 * injectable for tests (`async (args) => stderrString`); production spawns
 * real ffmpeg. Measurement failures degrade to single-pass mastering and
 * unverifiable outputs are accepted rather than failing the render.
 */
export async function applyLoudnessMaster({ input, output, lufs, runner = defaultRunner }) {
  const target = parseTargetLufs(lufs);
  if (target === null) throw new Error('applyLoudnessMaster requires a numeric --lufs target.');

  let measured = null;
  try {
    const stderr = await runner(buildLoudnormMeasureArgs({ input }));
    measured = parseLoudnormMeasurement(typeof stderr === 'string' ? stderr : '');
  } catch {
    measured = null;
  }

  let currentTarget = target;
  let lastFilter = buildLoudnormFilter(currentTarget, measured);
  let finalMeasuredLufs = null;
  let correctionPasses = 0;

  for (let pass = 0; pass < LUFS_MAX_PASSES; pass += 1) {
    lastFilter = buildLoudnormFilter(currentTarget, measured);
    await runner(buildMasteringArgs({ input, output, lufs: currentTarget, measured }));

    let outputLufs = null;
    try {
      const stderr = await runner(buildEbur128MeasureArgs({ input: output }));
      outputLufs = parseEbur128IntegratedLoudness(typeof stderr === 'string' ? stderr : '');
    } catch {
      outputLufs = null;
    }
    if (outputLufs === null || !Number.isFinite(outputLufs)) break;
    finalMeasuredLufs = outputLufs;

    const error = round2(outputLufs - target);
    if (Math.abs(error) <= LUFS_TOLERANCE || pass === LUFS_MAX_PASSES - 1) break;
    correctionPasses += 1;
    currentTarget = Math.min(0, Math.max(-36, round2(currentTarget - error)));
  }

  return describeMastering(target, measured, {
    finalMeasuredLufs,
    correctionPasses,
    audioFilter: lastFilter,
  });
}

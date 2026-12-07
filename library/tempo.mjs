#!/usr/bin/env node
/**
 * The tempo of every song, measured once on the laptop (BACKLOG W2, Ortis 2026-11-10: « a BPM up/down slider »).
 *
 *   node library/tempo.mjs --lib "..\Radio Tower\music"          measure what is new, write server/data/tempo.json
 *   node library/tempo.mjs --lib … --out other.json --jobs 4      somewhere else, four at a time
 *   node library/tempo.mjs --lib … --for 170                      stop after 170 s (what is done is kept; run again)
 *
 * Why offline, and why here: the tower must not decode audio (no transcoding on the small machine, BRIEF), and no
 * track carried a tempo. ffmpeg — already needed on the laptop for the self-test — decodes 40 s from the middle
 * of each file to 11 025 Hz mono; the rest is plain arithmetic in this file, so there is no new dependency.
 *
 * Where it goes: `server/data/tempo.json`, `{ tracks: { <id>: bpm } }`, the id being the tower's own
 * (sha1 of the path inside the music folder, library.js `trackId`). Kept in the code like labels.json and pace.json,
 * so a push carries it to the tower and `publish` has nothing new to send. A file is measured again only when its
 * size changes (`sizes`), so a second run takes seconds.
 *
 * What the number is: an estimate of the beat, between 50 and 220. The classic method — an onset envelope (how much
 * the spectrum grows from one instant to the next), then the lag at which that envelope best repeats itself — with a
 * preference for tempos near 105, because a song whose hi-hats run twice as fast as its kick repeats at both, and
 * a 85-bpm beat tape read as 170 would land in the wrong band. It is wrong sometimes, by a factor of two most often;
 * the bands are wide on purpose. Long mixes (35 minutes or more, docs/PROGRAMME.md) are not measured: an hour of
 * changing tempos has no one tempo.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const RATE = 11025;
const WIN = 1024;
const HOP = 128;
export const FPS = RATE / HOP; // ≈ 86 envelope frames a second
export const MIN_BPM = 50;
export const MAX_BPM = 220;
/** The preferred tempo and how far (in octaves) the preference reaches. */
export const PRIOR_BPM = 105;
const PRIOR_OCTAVES = 0.9;
export const LONG_MIX_SECONDS = 35 * 60;
const AUDIO = ['.mp3', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.flac', '.wav', '.webm'];

/** In-place radix-2 FFT of (re, im), length a power of two. */
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

/** How much the (log) spectrum grows at each hop, local mean removed, never negative. Pure. */
export function onsetEnvelope(samples) {
  const frames = Math.max(0, Math.floor((samples.length - WIN) / HOP) + 1);
  const env = new Float64Array(frames);
  const win = new Float64Array(WIN);
  for (let i = 0; i < WIN; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1));
  const bins = WIN / 2;
  let prev = new Float64Array(bins);
  const re = new Float64Array(WIN), im = new Float64Array(WIN);
  for (let f = 0; f < frames; f++) {
    const off = f * HOP;
    for (let i = 0; i < WIN; i++) { re[i] = samples[off + i] * win[i]; im[i] = 0; }
    fft(re, im);
    const cur = new Float64Array(bins);
    let flux = 0;
    for (let k = 1; k < bins; k++) {
      cur[k] = Math.log1p(100 * Math.hypot(re[k], im[k]));
      const d = cur[k] - prev[k];
      if (d > 0) flux += d;
    }
    env[f] = f === 0 ? 0 : flux;
    prev = cur;
  }
  // Subtract a moving average (~0.4 s) so slow swells in loudness do not read as beats.
  const half = Math.round(0.2 * FPS);
  const out = new Float64Array(frames);
  let sum = 0;
  const pre = new Float64Array(frames + 1);
  for (let i = 0; i < frames; i++) { sum += env[i]; pre[i + 1] = sum; }
  for (let i = 0; i < frames; i++) {
    const a = Math.max(0, i - half), b = Math.min(frames, i + half + 1);
    out[i] = Math.max(0, env[i] - (pre[b] - pre[a]) / (b - a));
  }
  return out;
}

/**
 * The tempo of an onset envelope, or null when nothing in it repeats (silence, a drone). Pure.
 * Autocorrelation over the lags of MIN_BPM…MAX_BPM, weighted by the preference, refined by a parabola on the peak.
 */
export function tempoOfEnvelope(env, fps = FPS) {
  const n = env.length;
  if (n < fps * 8) return null;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += env[i];
  mean /= n;
  const x = Float64Array.from(env, (v) => v - mean);
  let energy = 0;
  for (let i = 0; i < n; i++) energy += x[i] * x[i];
  if (energy <= 1e-9) return null;
  const minLag = Math.floor((60 * fps) / MAX_BPM);
  const maxLag = Math.ceil((60 * fps) / MIN_BPM);
  const ac = new Float64Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += x[i] * x[i + lag];
    ac[lag] = s / (energy * (n - lag) / n);
  }
  let best = -1, bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (!(ac[lag] >= ac[lag - 1] && ac[lag] >= ac[lag + 1])) continue; // peaks only
    const bpm = (60 * fps) / lag;
    const o = Math.log2(bpm / PRIOR_BPM) / PRIOR_OCTAVES;
    const score = ac[lag] * Math.exp(-0.5 * o * o);
    if (score > bestScore) { bestScore = score; best = lag; }
  }
  if (best < 0 || !(ac[best] > 0.05)) return null;
  const a = ac[best - 1], b = ac[best], c = ac[best + 1];
  const den = a - 2 * b + c;
  const shift = den !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0;
  return Math.round(((60 * fps) / (best + shift)) * 10) / 10;
}

/** The tempo of raw samples at RATE. Pure. */
export function tempoOfSamples(samples) {
  return tempoOfEnvelope(onsetEnvelope(samples));
}

/** Samples of `seconds` from `start` of a file, as a Float32Array at RATE, through ffmpeg. */
export function decode(file, { start = 0, seconds = 60, ffmpeg = process.env.FFMPEG || 'ffmpeg' } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpeg, ['-v', 'error', '-nostdin', '-ss', String(start), '-t', String(seconds), '-i', file,
      '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    let err = '';
    p.stdout.on('data', (d) => chunks.push(d));
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => {
      const buf = Buffer.concat(chunks);
      if (code !== 0 && !buf.length) return reject(new Error(err.trim().split('\n').pop() || `ffmpeg exited ${code}`));
      resolve(new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4)));
    });
  });
}

/** A file's length in seconds, by ffprobe beside ffmpeg; null when it cannot tell. */
export function probeSeconds(file, { ffprobe = process.env.FFPROBE || 'ffprobe' } = {}) {
  return new Promise((resolve) => {
    const p = spawn(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.on('error', () => resolve(null));
    p.on('close', () => { const s = parseFloat(out); resolve(Number.isFinite(s) ? s : null); });
  });
}

/** The tempo of one file: `seconds` (40) from a third of the way in, or the whole of a short song. */
export async function tempoOfFile(file, { seconds = 40, ...opts } = {}) {
  const dur = await probeSeconds(file, opts);
  if (dur != null && dur >= LONG_MIX_SECONDS) return { bpm: null, why: 'long mix' };
  const start = dur && dur > seconds + 30 ? Math.min(dur / 3, dur - seconds - 5) : 0;
  const samples = await decode(file, { ...opts, start, seconds });
  if (samples.length < RATE * 8) return { bpm: null, why: 'too short' };
  const bpm = tempoOfSamples(samples);
  return { bpm, why: bpm == null ? 'no steady beat' : null };
}

/** The tower's id for a path inside the music folder — server/lib/library.js `trackId`, repeated so this runs alone. */
export function trackId(relPath) {
  return crypto.createHash('sha1').update(relPath).digest('hex').slice(0, 12);
}

async function walkAudio(dir, base, acc = []) {
  for (const e of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    // Folders starting with _ are never played (library/README.md): the inbox, the duplicates.
    if (e.isDirectory()) { if (!e.name.startsWith('_')) await walkAudio(p, base, acc); }
    else if (AUDIO.includes(path.extname(e.name).toLowerCase())) acc.push(p);
  }
  return acc;
}

function readDoc(file) {
  try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); return { tracks: d.tracks || {}, sizes: d.sizes || {}, none: d.none || {} }; }
  catch { return { tracks: {}, sizes: {}, none: {} }; }
}

function writeDoc(file, doc) {
  const sort = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const out = {
    _readme: 'The tempo of each song, measured on the laptop by library/tempo.mjs (an estimate: a factor of two off now and then). library.js puts it on the track as `bpm`; channels with minBpm/maxBpm use it. tracks: id → bpm; none: id → why there is no tempo; sizes: id → the file size measured, so a file is measured again only when it changes.',
    built: new Date().toISOString().slice(0, 10),
    tracks: sort(doc.tracks), none: sort(doc.none), sizes: sort(doc.sizes),
  };
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(out, null, 0).replace(/,"(?=[0-9a-f]{12}")/g, ',\n"')}\n`);
  fs.renameSync(tmp, file);
}

/** Measure every audio file under `lib` not measured yet at its size; write `out` every few files. */
export async function measureLibrary(lib, out, { jobs = 2, log = console.log, limit = Infinity, deadline = Infinity, seconds = 40 } = {}) {
  const doc = readDoc(out);
  const files = await walkAudio(lib, lib);
  const todo = [];
  for (const f of files) {
    const rel = path.relative(lib, f).split(path.sep).join('/');
    const id = trackId(rel);
    const size = fs.statSync(f).size;
    if (doc.sizes[id] === size) continue;
    todo.push({ f, rel, id, size });
  }
  log(`  ${files.length} audio files, ${todo.length} to measure`);
  let done = 0, next = 0, sinceWrite = 0;
  const worker = async () => {
    while (next < todo.length && done < limit && Date.now() < deadline) {
      const t = todo[next++];
      try {
        const { bpm, why } = await tempoOfFile(t.f, { seconds });
        if (bpm != null) { doc.tracks[t.id] = bpm; delete doc.none[t.id]; } else { delete doc.tracks[t.id]; doc.none[t.id] = why; }
      } catch (e) {
        delete doc.tracks[t.id]; doc.none[t.id] = `unreadable: ${String(e.message).slice(0, 60)}`;
      }
      doc.sizes[t.id] = t.size;
      done++;
      if (++sinceWrite >= 25) { writeDoc(out, doc); sinceWrite = 0; log(`  ${done}/${todo.length}`); }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, worker));
  writeDoc(out, doc);
  return { files: files.length, measured: done, left: todo.length - done, withTempo: Object.keys(doc.tracks).length };
}

async function main(argv) {
  const opt = (name, d) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : d; };
  const here = path.dirname(fileURLToPath(import.meta.url));
  const lib = path.resolve(opt('--lib', process.env.MUSIC_DIR || path.join(here, '..', '..', 'Radio Tower', 'music')));
  const out = path.resolve(opt('--out', path.join(here, '..', 'server', 'data', 'tempo.json')));
  const jobs = Number(opt('--jobs', 2));
  const seconds = Number(opt('--for', 0));
  const window = Number(opt('--seconds', 40));
  if (!fs.existsSync(lib)) { console.error(`  no music folder at ${lib} — pass --lib`); process.exit(2); }
  console.log(`  tempo: ${lib} → ${out}`);
  const r = await measureLibrary(lib, out, { jobs, seconds: window, deadline: seconds ? Date.now() + seconds * 1000 : Infinity });
  console.log(`  measured ${r.measured}, ${r.left} left, ${r.withTempo} songs with a tempo`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { console.error(e); process.exit(1); });
}

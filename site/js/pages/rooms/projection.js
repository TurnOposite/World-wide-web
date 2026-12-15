/**
 * The Archive's « Projection » room: his video projects (Ortis, 2026-12-15: « a mix of P1 and P3 — the slates from
 * P3 with the ticket to play, then it's played through the P2 style window … a little more intricate and realistic,
 * without hallucinating object positions in weird spots »).
 *
 *   The set   — one clapperboard per film, standing on two shelves against the studio wall, each leaning on the wall
 *               from its bottom edge, which rests on the shelf. Its fields are written in marker: PROD., ROLL,
 *               SCENE, TAKE, DIR.
 *   The ticket — picking a slate lifts it off the shelf and an « Admit one » ticket comes up for that film. « Tear »
 *               rips it along its perforation (Ortis, 2026-12-15: « quickly rip the ticket, and then the thing snaps
 *               and we launch it »): the stub is pulled, comes away with a ragged edge and a few fibres, and falls;
 *               the slate claps shut; the edit opens.
 *   The edit  — the film plays in an editing window: the project's bin on the left, the program monitor, and the
 *               timeline under it with every film of the project as a clip in order on V1 and its sound on A1. The
 *               red playhead follows the film; drag it, or click a clip, to move through all of them. A film whose
 *               file is not on the server yet is « media offline », as an editor says it.
 *
 * Data: data/projection.json (the films, in order); the files are on the tower under /videos/ (server: VIDEOS_DIR).
 * The pure functions at the top are for node:test.
 */
import { esc } from '../../ui/util.js';

/** « 00:12:47:08 » at 25 frames a second: an editor's timecode. Pure. */
export function timecode(seconds, fps = 25) {
  const s = Math.max(0, Number(seconds) || 0);
  const f = Math.floor((s % 1) * fps);
  const t = Math.floor(s);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(t / 3600))}:${p(Math.floor((t % 3600) / 60))}:${p(t % 60)}:${p(f)}`;
}

/**
 * A project's clips laid end to end: where each starts on the timeline, and how wide it is, in % of the whole. A
 * clip whose length is not known yet counts as the average of those that are (or as one unit if none is). Pure.
 */
export function layout(clips) {
  const known = clips.map((c) => (Number.isFinite(c.duration) && c.duration > 0 ? c.duration : null));
  const have = known.filter((d) => d !== null);
  const fill = have.length ? have.reduce((a, b) => a + b, 0) / have.length : 1;
  const lens = known.map((d) => d ?? fill);
  const total = lens.reduce((a, b) => a + b, 0) || 1;
  let at = 0;
  return lens.map((len, i) => {
    const out = { i, start: at, len, left: (at / total) * 100, width: (len / total) * 100 };
    at += len;
    return out;
  }).map((x) => ({ ...x, total }));
}

/** Which clip, and where in it, a point on the timeline (0–1) falls. Pure. */
export function seekTo(spots, frac) {
  if (!spots.length) return null;
  const total = spots[0].total;
  const t = Math.min(total - 0.001, Math.max(0, frac * total));
  const hit = spots.find((s) => t >= s.start && t < s.start + s.len) || spots.at(-1);
  return { i: hit.i, offset: t - hit.start };
}

/** The films' slates, two shelves of at most `per`. Pure. */
export function slatesOf(projects, per = 3) {
  const all = [];
  projects.forEach((p, pi) => p.episodes.forEach((e) => all.push({ project: p, episode: e, roll: `A${String(pi + 1).padStart(3, '0')}` })));
  const shelves = [];
  for (let i = 0; i < all.length; i += per) shelves.push(all.slice(i, i + per));
  return shelves;
}

/** Where a film is: on the tower, under /videos/. Null when it has no file yet, or there is no tower. */
export function videoUrl(file, origin) {
  if (!file || !origin) return null;
  return `${String(origin).replace(/\/$/, '')}/videos/${String(file).split('/').map(encodeURIComponent).join('/')}`;
}

const still = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** The rip's timing, in ms: the pull, the stub coming away, the slate's snap, the edit. */
export const RIP = Object.freeze({ pull: 110, fall: 560, snapAt: 330, openAt: 720 });

/**
 * Rip the ticket: the stub is pulled (it tilts against the perforation), then comes away with a ragged edge — the
 * edge left on the ticket matches it — a few paper fibres spring from the tear, and the stub drops out of the frame
 * turning over. The Web Animations API, so it can be cancelled and played again when another slate is picked.
 */
function ripTicket(t) {
  const stub = t.querySelector('.pj-stub-tear');
  const main = t.querySelector('.pj-stub-main');
  t.classList.add('torn');
  stub.animate(
    [
      { transform: 'none', offset: 0 },
      { transform: 'translate(4px,-3px) rotate(-5deg)', offset: RIP.pull / (RIP.pull + RIP.fall), easing: 'cubic-bezier(.2,.7,.4,1)' },
      { transform: 'translate(34px,-14px) rotate(9deg)', offset: (RIP.pull + 140) / (RIP.pull + RIP.fall), easing: 'cubic-bezier(.45,0,.9,.6)' },
      { transform: 'translate(120px,190px) rotate(58deg)', opacity: 0, offset: 1 },
    ],
    { duration: RIP.pull + RIP.fall, fill: 'forwards' },
  );
  main.animate(
    [
      { transform: 'none' },
      { transform: 'translateX(3px) rotate(.6deg)', offset: 0.18 },
      { transform: 'translateX(-7px) rotate(-1.4deg)', offset: 0.3 },
      { transform: 'translateX(0) rotate(0)', offset: 0.5 },
      { transform: 'translateY(8px)', opacity: 0.55, offset: 1 },
    ],
    { duration: RIP.openAt, easing: 'ease-out', fill: 'forwards' },
  );
  // The ragged edges appear at the moment the paper parts, not before.
  setTimeout(() => t.classList.add('ripped'), RIP.pull);
  const bits = t.querySelector('.pj-fibres');
  bits.innerHTML = Array.from({ length: 7 }, (_, i) => `<i style="top:${8 + i * 12}%"></i>`).join('');
  [...bits.children].forEach((b, i) => {
    const up = i % 2 ? -1 : 1;
    b.animate(
      [
        { transform: 'translate(0,0) rotate(0)', opacity: 0 },
        { opacity: 1, offset: 0.15 },
        { transform: `translate(${10 + ((i * 7) % 19)}px,${up * (6 + ((i * 5) % 14)) + 24}px) rotate(${up * (40 + i * 23)}deg)`, opacity: 0 },
      ],
      { duration: 520 + i * 30, delay: RIP.pull - 10, easing: 'cubic-bezier(.2,.6,.5,1)', fill: 'both' },
    );
  });
}

function unripTicket(t) {
  for (const a of t.getAnimations({ subtree: true })) a.cancel();
  t.classList.remove('torn', 'ripped');
  const bits = t.querySelector('.pj-fibres');
  if (bits) bits.innerHTML = '';
}
/** A small steady number from a string: the same slate leans the same way on every visit. */
const lean = (s) => { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return ((h % 5) - 2) * 0.9; };

function slateHtml(s, k) {
  const ep = s.episode;
  const series = s.project.episodes.length > 1;
  return `<button type="button" class="pj-slate" data-k="${k}" style="--lean:${lean(s.project.id + ep.n).toFixed(1)}deg" aria-label="${esc(`${s.project.title}${series ? `, episode ${ep.n}: ${ep.title}` : ''}`)}">
    <span class="pj-sticks" aria-hidden="true"><i class="pj-top"></i><i class="pj-bottom"></i><i class="pj-hinge"></i></span>
    <span class="pj-board" aria-hidden="true">
      <span class="pj-f pj-prod"><small>PROD.</small><b>${esc(s.project.title)}</b></span>
      <span class="pj-f pj-roll"><small>ROLL</small><b>${s.roll}</b></span><span class="pj-f pj-scene"><small>SCENE</small><b>${ep.n}</b></span><span class="pj-f pj-take"><small>TAKE</small><b>1</b></span>
      <span class="pj-f pj-dir"><small>DIR.</small><b>${esc(s.project.by || '')}</b></span>
      <span class="pj-f pj-ep">${series ? esc(ep.title) : esc(s.project.kind || '')}</span>
    </span>
  </button>`;
}

export async function mount(root, ctx) {
  const cleanups = [];
  const data = await fetch(new URL('data/projection.json', document.baseURI)).then((r) => (r.ok ? r.json() : { projects: [] })).catch(() => ({ projects: [] }));
  const projects = data.projects || [];
  const origin = ctx.client?.mode === 'tower' ? ctx.client.origin : null;
  // Three slates to a shelf; two on a phone, so every one stands on a shelf and none on another's head.
  const per = (root.clientWidth || globalThis.innerWidth || 1024) < 560 ? 2 : 3;
  const shelves = slatesOf(projects, per);
  const flat = shelves.flat();

  root.innerHTML = `
    <div class="room-head"><h2 id="roomTitle">Projection</h2></div>
    <div class="pj-set" id="pjSet">
      ${shelves.map((row, r) => `<div class="pj-shelf"><div class="pj-row">${row.map((s, j) => slateHtml(s, r * per + j)).join('')}</div><i class="pj-ledge" aria-hidden="true"></i></div>`).join('')}
      <div class="pj-ticket" id="pjTicket" hidden>
        <div class="pj-stub-main"><small>ADMIT ONE · SCREEN 1</small><b id="pjTicketTitle"></b><span id="pjTicketSub"></span></div>
        <button type="button" class="pj-stub-tear" id="pjTear"><span>Tear</span><small>to watch</small></button>
        <span class="pj-fibres" aria-hidden="true"></span>
      </div>
    </div>`;
  const $ = (id) => root.querySelector(`#${id}`);
  let picked = null;

  const pick = (k) => {
    picked = flat[k];
    for (const b of root.querySelectorAll('.pj-slate')) b.classList.toggle('up', Number(b.dataset.k) === k);
    const s = picked;
    const series = s.project.episodes.length > 1;
    $('pjTicketTitle').textContent = s.project.title;
    $('pjTicketSub').textContent = series ? `Episode ${s.episode.n} · ${s.episode.title}` : s.project.kind || '';
    const t = $('pjTicket');
    t.hidden = false;
    unripTicket(t);
    t.classList.toggle('offline', !s.episode.file);
    $('pjTear').querySelector('span').textContent = s.episode.file ? 'Tear' : 'Soon';
    $('pjTear').querySelector('small').textContent = s.episode.file ? 'to watch' : 'not uploaded yet';
    requestAnimationFrame(() => t.classList.add('in'));
    $('pjTear').focus({ preventScroll: true });
  };
  const tear = () => {
    if (!picked || !picked.episode.file) return;
    const s = picked;
    const slate = root.querySelector(`.pj-slate.up`);
    // Back from the edit, the ticket is whole again: the same film can be watched again without picking its slate.
    const go = () => {
      const dlg = openEdit(s.project, s.project.episodes.indexOf(s.episode), { origin, cleanups });
      dlg?.addEventListener('close', () => { if (root.isConnected) { unripTicket($('pjTicket')); $('pjTear')?.focus({ preventScroll: true }); } });
    };
    if (still()) { go(); return; }
    const t = $('pjTicket');
    if (t.classList.contains('torn')) return;
    ripTicket(t);
    // The snap: once the stub is off, the sticks come down on the board with a flash; then the edit opens.
    setTimeout(() => slate?.classList.add('clap'), RIP.snapAt);
    setTimeout(() => { slate?.classList.remove('clap'); go(); }, RIP.openAt);
  };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('.pj-slate');
    if (b) { pick(Number(b.dataset.k)); return; }
    if (e.target.closest('#pjTear')) tear();
  });
  return () => { cleanups.forEach((f) => f()); document.querySelector('dialog.pj-edit')?.remove(); };
}

/** The editing window: bin, program monitor, timeline. A <dialog> on <body>, like the Archive's other close-ups. */
export function openEdit(project, start = 0, { origin = null, cleanups = [] } = {}) {
  document.querySelector('dialog.pj-edit')?.remove();
  const clips = project.episodes.map((e) => ({ ...e, url: videoUrl(e.file, origin), duration: null, offline: !e.file || !origin }));
  const dlg = document.createElement('dialog');
  dlg.className = 'pj-edit';
  dlg.setAttribute('aria-label', `${project.title}, in the edit`);
  dlg.innerHTML = `
    <div class="pe-win">
      <div class="pe-bar"><span class="pe-dots" aria-hidden="true"><i></i><i></i><i></i></span><b>Projection — ${esc(project.title)}.prproj</b>
        <button type="button" class="pe-close" aria-label="Close the edit">✕</button></div>
      <div class="pe-body">
        <section class="pe-bin" aria-label="Project bin"><h3>Project</h3><ol id="peBin"></ol></section>
        <section class="pe-monitor" aria-label="Program monitor">
          <div class="pe-screen"><video id="peVideo" playsinline preload="metadata" controls></video><p class="pe-offline" id="peOffline" hidden>Media offline</p></div>
          <div class="pe-tc"><span id="peTc">00:00:00:00</span><span id="peName"></span><span id="peTotal"></span></div>
        </section>
        <section class="pe-timeline" aria-label="Timeline" id="peTracks">
          <div class="pe-grid">
            <span class="pe-tname pe-seq">Seq 01</span><div class="pe-ruler" id="peRuler" aria-hidden="true"></div>
            <span class="pe-tname">V1</span><div class="pe-lane" id="peV1"></div>
            <span class="pe-tname">A1</span><div class="pe-lane pe-audio" id="peA1"></div>
          </div>
          <div class="pe-headlane"><div class="pe-head" id="peHead" role="slider" tabindex="0" aria-label="Playhead" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div></div>
        </section>
      </div>
    </div>`;
  document.body.append(dlg);
  const q = (id) => dlg.querySelector(`#${id}`);
  const video = q('peVideo');
  let i = Math.max(0, start);
  let spots = layout(clips);

  const paintTimeline = () => {
    spots = layout(clips);
    const total = spots[0]?.total || 1;
    const lane = (cls) => clips.map((c, k) => `<button type="button" class="pe-clip ${cls}${c.offline ? ' off' : ''}${k === i ? ' on' : ''}" data-i="${k}" style="left:${spots[k].left}%;width:${spots[k].width}%" title="${esc(`${c.title}${c.duration ? ` · ${timecode(c.duration).slice(0, 8)}` : ''}${c.offline ? ' · media offline' : ''}`)}"><span>${esc(clips.length > 1 ? `E${c.n} ${c.title}` : c.title)}</span></button>`).join('');
    q('peV1').innerHTML = lane('v');
    q('peA1').innerHTML = lane('a');
    // A tick every tenth of the whole (every quarter on a narrow screen), labelled with its timecode when known.
    const known = clips.every((c) => c.duration);
    const n = (q('peRuler').clientWidth || 800) < 520 ? 4 : 10;
    q('peRuler').innerHTML = Array.from({ length: n + 1 }, (_, k) => `<span style="left:${(k * 100) / n}%">${known ? timecode((total * k) / n).slice(0, 8) : ''}</span>`).join('');
    q('peTotal').textContent = known ? timecode(total) : '';
    q('peBin').innerHTML = clips.map((c, k) => `<li><button type="button" class="pe-item${k === i ? ' on' : ''}${c.offline ? ' off' : ''}" data-i="${k}">
      <span class="pe-thumb" aria-hidden="true">${clips.length > 1 ? `E${c.n}` : '▶'}</span><span class="pe-it">${esc(c.title)}</span><span class="pe-dur">${c.offline ? 'offline' : c.duration ? timecode(c.duration).slice(3, 8) : '…'}</span></button></li>`).join('');
  };
  const place = () => {
    const s = spots[i];
    if (!s) return;
    const t = s.start + (Number.isFinite(video.currentTime) && !clips[i].offline ? Math.min(video.currentTime, s.len) : 0);
    const frac = t / s.total;
    q('peHead').style.left = `${(frac * 100).toFixed(3)}%`;
    q('peHead').setAttribute('aria-valuenow', String(Math.round(frac * 100)));
    q('peHead').setAttribute('aria-valuetext', `${clips[i].title}, ${timecode(video.currentTime || 0).slice(0, 8)}`);
    q('peTc').textContent = timecode(clips[i].offline ? 0 : video.currentTime);
  };
  const load = (k, offset = 0, play = true) => {
    i = k;
    const c = clips[i];
    q('peName').textContent = clips.length > 1 ? `E${c.n} · ${c.title}` : c.title;
    q('peOffline').hidden = !c.offline;
    video.hidden = c.offline;
    if (!c.offline) {
      if (video.dataset.src !== c.url) { video.src = c.url; video.dataset.src = c.url; }
      const seek = () => { try { video.currentTime = offset; } catch { /* not seekable yet */ } if (play) video.play().catch(() => {}); };
      if (video.readyState >= 1) seek(); else video.addEventListener('loadedmetadata', seek, { once: true });
    } else video.pause();
    paintTimeline();
    place();
  };
  // Each film's length, read from its file's header, so the clips take their true widths.
  clips.forEach((c) => {
    if (c.offline) return;
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.muted = true;
    probe.addEventListener('loadedmetadata', () => { c.duration = probe.duration; paintTimeline(); place(); probe.removeAttribute('src'); probe.load(); }, { once: true });
    probe.addEventListener('error', () => { c.offline = true; paintTimeline(); if (clips[i] === c) load(i, 0, false); }, { once: true });
    probe.src = c.url;
  });
  video.addEventListener('timeupdate', place);
  video.addEventListener('error', () => { clips[i].offline = true; load(i, 0, false); });
  video.addEventListener('ended', () => { const n = clips.findIndex((c, k) => k > i && !c.offline); if (n >= 0) load(n); });

  dlg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (b) { load(Number(b.dataset.i)); return; }
    if (e.target.closest('.pe-close') || e.target === dlg) close();
  });
  // The playhead, dragged (or arrowed) across the whole timeline: the clip under it, at that point.
  const lanes = q('peTracks');
  const scrub = (x) => {
    const r = q('peV1').getBoundingClientRect();
    const hit = seekTo(spots, (x - r.left) / r.width);
    if (hit) load(hit.i, hit.offset, !video.paused || hit.i !== i);
  };
  let dragging = false;
  q('peHead').addEventListener('pointerdown', (e) => { dragging = true; q('peHead').setPointerCapture(e.pointerId); });
  q('peHead').addEventListener('pointermove', (e) => { if (dragging) scrub(e.clientX); });
  q('peHead').addEventListener('pointerup', () => { dragging = false; });
  q('peRuler').addEventListener('click', (e) => scrub(e.clientX));
  q('peHead').addEventListener('keydown', (e) => {
    const by = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0;
    if (!by || clips[i].offline) return;
    e.preventDefault();
    video.currentTime = Math.max(0, Math.min((video.duration || 0) - 0.1, video.currentTime + by));
  });
  lanes.addEventListener('dragstart', (e) => e.preventDefault());

  function close() {
    video.pause();
    dlg.close();
    dlg.remove();
  }
  dlg.addEventListener('close', () => { video.pause(); dlg.remove(); });
  cleanups.push(() => { if (dlg.isConnected) close(); });
  dlg.showModal();
  load(i, 0, true);
  dlg.querySelector('.pe-close').focus();
  return dlg;
}

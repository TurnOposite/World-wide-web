/**
 * The dial: one button per channel, each saying what that channel is playing
 * right now — a radio you can turn, not a menu.
 *
 * Every channel's programme is already running whether anyone listens or not
 * (server/lib/channels.js), so a press does not "start" anything: it moves
 * this tab to another clock, and the player follows to that channel's track
 * and second.
 *
 * Two faces. The Booth's is a row of cards. The Antenna's (`receiver`, Ortis 2026-12-06: « go back to how B1
 * looked, have the face plate, with the doorknob and 3 longer buttons below ») is a radio's front: a lit display
 * with the streams on one scale and a needle on yours, a knob to turn, and under it one long preset key per stream.
 * The keys are the same buttons as the cards (`button.ch[data-ch]`, one pressed); the scale's stations and the knob
 * tune too, but are not stream buttons of their own.
 */
import { esc, fmtSpan } from './util.js';

/*
 * The lane select (the mood board's MB-02, 2026-11-18): the streams as a cast on a stage. Each lane has an accent of
 * its own, worn only while it is the one you hear (teal for the first, then Arctic Contact's sky, Zoa Deschanel's acid,
 * a violet, Emapea's sepia), and a flat emblem: a shape of its own with its initial. ▲ ▼ cycle to the next lane on air.
 */
export const LANE_ACCENTS = ['#5aaebf', '#6eb8da', '#d9e04f', '#a88bd8', '#c79a5b'];
export const SHAPES = [
  'M20 3 L37 20 L20 37 L3 20Z', // a diamond
  'M20 3 A17 17 0 1 1 19.9 3Z', // a disc
  'M11 4 H29 L37 20 L29 36 H11 L3 20Z', // a hexagon
  'M20 3 L37 33 H3Z', // a triangle
  'M6 6 H34 V34 H6Z', // a square
];
/** A lane's emblem: its shape (by its place on the dial) in its accent, its initial cut out of it. */
export function emblem(label, i) {
  const acc = LANE_ACCENTS[i % LANE_ACCENTS.length];
  const ch = (String(label).match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase();
  return `<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false"><path d="${SHAPES[i % SHAPES.length]}" fill="${acc}"/><text x="20" y="25.5" text-anchor="middle" font-family="Chakra Petch,system-ui,sans-serif" font-size="15" font-weight="700" fill="#0c0e18">${esc(ch)}</text></svg>`;
}
/** The next lane on air from `slug`, `step` places on (± 1), skipping the ones still waiting for music. */
/**
 * What the dial shows: every channel but the tempo slider's bands (kind `tempo`, server/lib/channels.js TEMPO_BANDS,
 * 2026-12-07; off since that evening — the tempo is a search in Ondes now). The radio's band and the boat's lever
 * read it too.
 */
export const onDial = (c) => c?.kind !== 'tempo';

export function cycleLane(channels, slug, step) {
  const live = channels.filter((c) => !c.empty);
  if (!live.length) return null;
  const i = live.findIndex((c) => c.slug === slug);
  return live[((i < 0 ? 0 : i + step) % live.length + live.length) % live.length].slug;
}

/** Where the i-th of n streams stands on the receiver's scale, from 0 (left) to 1 (right): each in the middle of its share. */
export const bandAt = (i, n) => (n > 1 && i >= 0 ? (i + 0.5) / n : 0.5);
/** The knob's angle for the i-th of n streams, in degrees: spread over 120°, the middle one straight up. */
export const knobAngle = (i, n) => (n > 1 && i >= 0 ? -60 + (120 * i) / (n - 1) : 0);
/** The stream on air nearest to where the knob was turned (an angle in degrees), or null when none is. */
export function nearestLane(channels, angle) {
  let best = null;
  channels.forEach((c, i) => {
    if (c.empty) return;
    const d = Math.abs(knobAngle(i, channels.length) - angle);
    if (!best || d < best.d) best = { slug: c.slug, d };
  });
  return best?.slug ?? null;
}

/** The knob, drawn: a ridged cap with a pointer, each stream's emblem round it at the angle that tunes it. */
export function knobSvg(channels) {
  const n = channels.length;
  const ridges = Array.from({ length: 40 }, (_, k) => {
    const a = (k / 40) * Math.PI * 2;
    return `<line x1="${(60 + 38 * Math.sin(a)).toFixed(1)}" y1="${(60 - 38 * Math.cos(a)).toFixed(1)}" x2="${(60 + 43 * Math.sin(a)).toFixed(1)}" y2="${(60 - 43 * Math.cos(a)).toFixed(1)}"/>`;
  }).join('');
  const marks = channels.map((c, i) => {
    const a = (knobAngle(i, n) * Math.PI) / 180;
    return `<g transform="translate(${(60 + 54 * Math.sin(a) - 6).toFixed(1)} ${(60 - 54 * Math.cos(a) - 6).toFixed(1)}) scale(.3)"${c.empty ? ' opacity=".35"' : ''}><path d="${SHAPES[i % SHAPES.length]}" fill="${LANE_ACCENTS[i % LANE_ACCENTS.length]}"/></g>`;
  }).join('');
  return `<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false"><defs>`
    + '<radialGradient id="rxKb" cx="40%" cy="30%"><stop offset="0" stop-color="#3a4568"/><stop offset="1" stop-color="#121828"/></radialGradient>'
    + '<radialGradient id="rxKc" cx="45%" cy="35%"><stop offset="0" stop-color="#2c3555"/><stop offset="1" stop-color="#161c30"/></radialGradient></defs>'
    + `${marks}<circle cx="60" cy="62" r="44" fill="#070a14" opacity=".6"/><g class="rx-rot"><circle cx="60" cy="60" r="43" fill="url(#rxKb)"/>`
    + `<g stroke="#0a0e1a" stroke-width="1.6">${ridges}</g><circle cx="60" cy="60" r="31" fill="url(#rxKc)" stroke="#3d4870"/>`
    + '<line class="rx-ptr" x1="60" y1="56" x2="60" y2="33" stroke-width="4" stroke-linecap="round"/></g></svg>';
}

export class ChannelDial {
  /**
   * @param {object} o
   * @param {HTMLElement} o.root
   * @param {object} o.client   engine/transport.js client
   * @param {string} [o.label]  accessible name of the group
   * @param {string} [o.noun]   what one of them is called in the head's hint (the Antenna says « streams »)
   * @param {boolean} [o.receiver]  the radio's front (the Antenna's) rather than a row of cards (the Booth's)
   * @param {(count: number, now: {channels: object[], on: string}) => void} [o.onPaint]  told how many there are,
   *   and which, each time the dial is drawn (the Antenna's mast draws from it)
   */
  constructor({ root, client, label = 'Channels', noun = 'channels', receiver = false, onPaint = null }) {
    this.root = root;
    this.client = client;
    this.label = label;
    this.noun = noun;
    this.receiver = receiver;
    this.onPaint = onPaint;
    this._busy = false;
    this._list = [];
    this._at = null; // where the needle and the knob stood at the last paint, so the next one swings from there
    this._off = client.on?.('channel', () => this.paint());
    this._timer = setInterval(() => this.paint(), 20_000);
    root.addEventListener('click', (e) => {
      const cyc = e.target.closest('button[data-cycle]');
      if (cyc) { this.cycle(Number(cyc.dataset.cycle)); return; }
      if (e.target.closest('[data-knob]')) {
        // A turn ends in a click too: the turn has chosen already.
        if (this._turned) { this._turned = false; return; }
        this.cycle(1);
        return;
      }
      const t = e.target.closest('button[data-tune]');
      if (t) { if (!t.disabled) this.tune(t.dataset.tune); return; }
      const b = e.target.closest('button[data-ch]');
      if (b && b.getAttribute('aria-disabled') !== 'true') this.tune(b.dataset.ch);
    });
    root.addEventListener('keydown', (e) => {
      if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      const fwd = e.key === 'ArrowRight' || e.key === 'ArrowDown';
      if (document.activeElement?.closest?.('[data-knob]')) {
        e.preventDefault();
        this.cycle(e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : -1);
        return;
      }
      const btns = [...root.querySelectorAll('button[data-ch]')];
      const i = btns.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      btns[(i + (fwd ? 1 : -1) + btns.length) % btns.length].focus();
    });
    if (receiver) this._knobTurns();
    this.paint();
  }

  /** The knob turns under a finger or the mouse; let go, and the nearest stream on air is tuned. */
  _knobTurns() {
    let turn = null;
    const angleAt = (e, k) => {
      const r = k.getBoundingClientRect();
      return (Math.atan2(e.clientX - (r.left + r.width / 2), (r.top + r.height / 2) - e.clientY) * 180) / Math.PI;
    };
    this.root.addEventListener('pointerdown', (e) => {
      const k = e.target.closest('[data-knob]');
      if (!k || e.button > 0) return;
      turn = { id: e.pointerId, k, from: angleAt(e, k), base: parseFloat(this.root.style.getPropertyValue('--a')) || 0, moved: false };
      try { k.setPointerCapture(e.pointerId); } catch { /* the turn must then end on the knob */ }
    });
    this.root.addEventListener('pointermove', (e) => {
      if (!turn || e.pointerId !== turn.id) return;
      let d = angleAt(e, turn.k) - turn.from;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      if (Math.abs(d) > 6) turn.moved = true;
      if (!turn.moved) return;
      this.root.classList.add('rx-turning');
      this.root.style.setProperty('--a', `${Math.max(-75, Math.min(75, turn.base + d))}deg`);
    });
    const end = (e) => {
      if (!turn || e.pointerId !== turn.id) return;
      const { moved } = turn;
      turn = null;
      this.root.classList.remove('rx-turning');
      if (!moved) return;
      this._turned = true;
      setTimeout(() => { this._turned = false; }, 400);
      const slug = nearestLane(this._list, parseFloat(this.root.style.getPropertyValue('--a')) || 0);
      if (slug && slug !== this.client.channel) this.tune(slug);
      else this.paint(); // back to the stream it was on
    };
    this.root.addEventListener('pointerup', end);
    this.root.addEventListener('pointercancel', end);
  }

  async tune(slug) {
    if (this._busy || slug === this.client.channel) return;
    this._busy = true;
    try {
      await this.client.setChannel(slug);
    } finally {
      this._busy = false;
      this.paint();
    }
  }

  /** ▲ ▼ (‹ › on the receiver): tune to the lane before or after the one on, among those on air. */
  async cycle(step) {
    if (typeof this.client.channels !== 'function') return;
    const { channels: all = [], current } = await this.client.channels();
    const next = cycleLane(all.filter(onDial), this.client.channel ?? current, step);
    if (next) await this.tune(next);
  }

  async paint() {
    if (typeof this.client.channels !== 'function') { this.root.hidden = true; return; }
    const { channels: all = [], current } = await this.client.channels();
    const channels = all.filter(onDial);
    const on = this.client.channel ?? current;
    this._list = channels;
    // One channel is no choice at all: the dial only appears when there is one to make.
    this.root.hidden = channels.length < 2;
    this.onPaint?.(channels.length, { channels, on });
    if (this.root.hidden) return;
    const a = document.activeElement;
    const focus = !this.root.contains(a) ? null
      : a.closest('button[data-ch]') ? `button[data-ch="${CSS.escape(a.closest('button[data-ch]').dataset.ch)}"]`
        : a.closest('[data-cycle]') ? `[data-cycle="${a.closest('[data-cycle]').dataset.cycle}"]`
          : a.closest('[data-knob]') ? '[data-knob]' : null;
    const keepScroll = this.root.querySelector('.dial')?.scrollLeft ?? null;
    const cards = channels.map((c, i) => (c.empty ? `
          <button type="button" class="ch waiting" data-ch="${esc(c.slug)}" aria-disabled="true" style="--lane:${LANE_ACCENTS[i % LANE_ACCENTS.length]}"
            title="${esc(c.blurb || c.label)}">
            <span class="ch-emblem">${emblem(c.label, i)}</span>
            <span class="ch-name">${esc(c.label)}</span>
            <span class="ch-now">${esc(c.blurb || 'Coming')}</span>
            <span class="ch-meta">no music yet</span>
          </button>` : `
          <button type="button" class="ch${c.slug === on ? ' on' : ''}" data-ch="${esc(c.slug)}" aria-pressed="${c.slug === on}" style="--lane:${LANE_ACCENTS[i % LANE_ACCENTS.length]}"
            title="${esc(c.blurb || c.label)}">
            <span class="ch-emblem">${emblem(c.label, i)}</span>
            <span class="ch-name">${c.slug === on ? '<span class="dot" aria-hidden="true"></span>' : ''}${esc(c.label)}</span>
            <span class="ch-now">${c.onAir ? esc(c.onAir.title) : '—'}</span>
            <span class="ch-meta">${c.trackCount} track${c.trackCount === 1 ? '' : 's'}<span class="ch-span"> · ${fmtSpan(c.seconds)}</span></span>
          </button>`)).join('');
    if (this.receiver) this._paintReceiver(channels, on, cards);
    else {
      // A stream on the dial with nothing in it yet (the tower's `empty`): shown, named, not to be tuned to.
      const live = channels.filter((c) => !c.empty).length;
      const waiting = channels.length - live;
      const hint = waiting
        ? `${live} on air, ${waiting} waiting for ${waiting === 1 ? 'its' : 'their'} music`
        : `${channels.length} ${this.noun}, all on air at once`;
      this.root.innerHTML = `
      <div class="dial-head"><span class="dial-title">${esc(this.label)}</span><span class="dial-hint">${esc(hint)}</span>
        <span class="lane-cycle"><button type="button" data-cycle="-1" aria-label="The stream before">▲</button><button type="button" data-cycle="1" aria-label="The stream after">▼</button></span></div>
      <div class="dial" role="group" aria-label="${esc(this.label)}">${cards}
      </div>`;
    }
    if (focus) this.root.querySelector(focus)?.focus({ preventScroll: true });
    // Keep the dial where the listener left it; on first paint, bring the
    // tuned channel into view — sideways only, never moving the page.
    const dial = this.root.querySelector('.dial');
    if (!dial || this.receiver) return;
    const onBtn = dial.querySelector('.ch.on');
    if (keepScroll !== null) dial.scrollLeft = keepScroll;
    else if (onBtn && onBtn.offsetLeft + onBtn.offsetWidth > dial.clientWidth) dial.scrollLeft = onBtn.offsetLeft - 12;
  }

  /** The radio's front: the display (scale, needle, what is playing) and the knob. The names on the scale are the keys. */
  _paintReceiver(channels, on, cards) {
    const n = channels.length;
    const i = channels.findIndex((c) => c.slug === on);
    const cur = channels[i] || null;
    const from = this._at ?? i;
    this._at = i;
    const acc = LANE_ACCENTS[Math.max(i, 0) % LANE_ACCENTS.length];
    const r = this.root;
    r.classList.add('rx');
    r.style.setProperty('--lane', acc);
    r.style.setProperty('--n', String(n));
    // Drawn where the needle and knob stood, then moved: the swing across the scale is the sign it changed.
    if (!r.classList.contains('rx-turning')) {
      r.style.setProperty('--at', String(bandAt(from, n)));
      r.style.setProperty('--a', `${knobAngle(from, n)}deg`);
    }
    const playing = cur?.onAir ? `${esc(cur.onAir.title)}${cur.onAir.artist ? ` — ${esc(cur.onAir.artist)}` : ''}` : '—';
    r.innerHTML = `
      <div class="rx-plate">
        <div class="rx-disp${from !== i ? ' rx-static' : ''}">
          <div class="rx-top">
            <p class="rx-lcd"><b>${esc(cur?.label || '')}</b>${cur ? `<small>${cur.trackCount} track${cur.trackCount === 1 ? '' : 's'} · ${fmtSpan(cur.seconds)}</small>` : ''}</p>
            <span class="rx-air" aria-hidden="true"><i></i>On air</span>
            <span class="lane-cycle rx-seek"><button type="button" data-cycle="-1" aria-label="The stream before">‹</button><button type="button" data-cycle="1" aria-label="The stream after">›</button></span>
          </div>
          <div class="rx-scale" role="group" aria-label="${esc(this.label)}"><i class="rx-rule" aria-hidden="true"></i><i class="rx-needle" aria-hidden="true"></i>${channels.map((c, k) => `<button type="button" class="rx-st${c.slug === on ? ' on' : ''}" data-tune="${esc(c.slug)}" data-ch="${esc(c.slug)}" aria-pressed="${c.slug === on}"
            style="--x:${(bandAt(k, n) * 100).toFixed(2)}%;--k:${LANE_ACCENTS[k % LANE_ACCENTS.length]}"${c.empty ? ' disabled' : ''}
            title="${esc(c.empty ? (c.blurb || 'Coming') : `${c.onAir ? `${c.onAir.title} · ` : ''}${c.trackCount} track${c.trackCount === 1 ? '' : 's'}`)}">${esc(c.label)}</button>`).join('')}</div>
          <p class="rx-marq"><span aria-hidden="true">▶ </span>${playing}</p>
        </div>
        <button type="button" class="rx-knob" data-knob aria-label="Tuning knob: press it for the next stream, or turn it">${knobSvg(channels)}</button>
      </div>`;
    // The three long preset keys that stood under the plate went on 2026-12-15 (Ortis: « the middle part, between the
    // telegraph line and the radio thingy at the top … those can be removed for sure »): the names on the scale are
    // the keys now — pressed, focused and arrowed like them — so the line gets their height.
    if (from !== i && !r.classList.contains('rx-turning')) {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        r.style.setProperty('--at', String(bandAt(i, n)));
        r.style.setProperty('--a', `${knobAngle(i, n)}deg`);
      }));
    } else if (!r.classList.contains('rx-turning')) {
      r.style.setProperty('--at', String(bandAt(i, n)));
      r.style.setProperty('--a', `${knobAngle(i, n)}deg`);
    }
  }

  destroy() {
    clearInterval(this._timer);
    this._off?.();
  }
}

export default ChannelDial;

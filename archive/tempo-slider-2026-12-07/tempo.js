/**
 * The tempo slider (Ortis, 2026-11-10: « a mood cursor … a BPM up/down slider »; BACKLOG W2, built 2026-12-07).
 *
 * Its positions are « Any » and the tower's tempo bands (server/lib/channels.js TEMPO_BANDS, kind `tempo`): each band is
 * a channel with its own clock, so moving the slider is tuning — everyone at « Fast » hears the same second of Fast.
 * « Any » goes back to the stream the listener was on before (or the tower's default). Tuning on the dial puts the
 * slider back to « Any ». A tower with no measured tempo (no server/data/tempo.json) lists no band: no slider.
 *
 * The top of this file is pure so node:test can check it.
 */
import { esc } from './util.js';

/** The bands a tower offers, slowest first. Pure. */
export function tempoBands(channels = []) {
  return channels.filter((c) => c?.kind === 'tempo' && !c.empty)
    .sort((a, b) => (a.minBpm ?? 0) - (b.minBpm ?? 0));
}

/** The slider's position for a channel: 0 is « Any », k the k-th band. Pure. */
export const positionOf = (bands, slug) => bands.findIndex((b) => b.slug === slug) + 1;

/** What a band covers, in words: « under 90 bpm », « 90–120 bpm », « 120 bpm and up ». Pure. */
export function rangeText(b) {
  if (!b) return 'whatever the tempo';
  if (b.minBpm == null && b.maxBpm != null) return `under ${b.maxBpm} bpm`;
  if (b.minBpm != null && b.maxBpm == null) return `${b.minBpm} bpm and up`;
  return `${b.minBpm}–${b.maxBpm} bpm`;
}

export class TempoSlider {
  /**
   * @param {object} o
   * @param {HTMLElement} o.root
   * @param {object} o.client   engine/transport.js client
   */
  constructor({ root, client }) {
    this.root = root;
    this.client = client;
    this.bands = [];
    this.back = null; // the stream to go back to at « Any »
    this._busy = false;
    root.classList.add('tempo');
    root.hidden = true;
    this._off = client.on?.('channel', (e) => {
      // Tuned elsewhere (the dial, the radio's band): remember it as the stream « Any » returns to.
      const slug = e?.detail?.slug ?? e?.slug ?? client.channel;
      if (slug && !this.bands.some((b) => b.slug === slug)) this.back = slug;
      this.paint();
    });
    root.addEventListener('input', (e) => {
      if (e.target.matches('input[type=range]')) this._say(Number(e.target.value));
    });
    root.addEventListener('change', (e) => {
      if (e.target.matches('input[type=range]')) this.set(Number(e.target.value));
    });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-pos]');
      if (b) this.set(Number(b.dataset.pos));
    });
    this._timer = setInterval(() => this.paint(), 30_000);
    this.paint();
  }

  /** Tune to position `pos`: 0 « Any » (back to the stream before), k the k-th band. */
  async set(pos) {
    if (this._busy || typeof this.client.setChannel !== 'function') return;
    const band = this.bands[pos - 1] || null;
    const now = this.client.channel;
    if (band && !this.bands.some((b) => b.slug === now)) this.back = now;
    const target = band ? band.slug : (this.back || this.client._channels?.default || null);
    if (!target || target === now) { this.paint(); return; }
    this._busy = true;
    try { await this.client.setChannel(target); } finally { this._busy = false; this.paint(); }
  }

  _say(pos) {
    const out = this.root.querySelector('.tempo-say');
    const band = this.bands[pos - 1];
    if (out) out.textContent = band ? `${band.label} · ${rangeText(band)}` : 'Any tempo · the stream on the dial';
  }

  async paint() {
    if (typeof this.client.channels !== 'function') { this.root.hidden = true; return; }
    let body;
    try { body = await this.client.channels(); } catch { return; }
    this.bands = tempoBands(body.channels);
    this.root.hidden = this.bands.length === 0;
    if (this.root.hidden) return;
    const on = this.client.channel ?? body.current;
    if (!this.back && on && !this.bands.some((b) => b.slug === on)) this.back = on;
    const pos = positionOf(this.bands, on);
    const n = this.bands.length;
    const stops = [{ label: 'Any' }, ...this.bands];
    const focused = this.root.contains(document.activeElement) && document.activeElement.matches('input[type=range]');
    this.root.innerHTML = `
      <div class="tempo-head"><span class="tempo-title" id="tempoT">Tempo</span><span class="tempo-say" aria-live="polite"></span></div>
      <input type="range" class="tempo-range" min="0" max="${n}" step="1" value="${pos}" aria-labelledby="tempoT"
        aria-valuetext="${esc(pos ? `${this.bands[pos - 1].label}, ${rangeText(this.bands[pos - 1])}` : 'Any tempo')}">
      <div class="tempo-stops">${stops.map((s, k) => `<button type="button" data-pos="${k}" aria-pressed="${k === pos}" tabindex="-1"
        title="${esc(k ? `${s.label}: ${rangeText(s)}${s.trackCount ? ` · ${s.trackCount} songs` : ''}` : 'Any tempo: the stream on the dial')}">${esc(s.label)}</button>`).join('')}</div>`;
    this._say(pos);
    if (focused) this.root.querySelector('input[type=range]').focus({ preventScroll: true });
  }

  destroy() {
    clearInterval(this._timer);
    this._off?.();
  }
}

export default TempoSlider;

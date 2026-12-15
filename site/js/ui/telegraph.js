/**
 * The telegraph line: the one chat room, for whoever is tuned in (Ortis,
 * 2026-11-10). The tower keeps the line (server/lib/telegraph.js); this is
 * the listener's end of it.
 *
 * Joining is choosing a name and a character from the cast (ui/cast.js: slide
 * to choose who, slide again to change their clothes — Ortis, 2026-11-11) or
 * a picture from the bank (site/assets/telegraph/, listed in
 * data/telegraph.json). They last the visit. The browser keeps them only if the listener ticks « Remember me on
 * this device » — his rule: « let people decide if they want to save that
 * info » — and « Leave » forgets them either way.
 *
 * Everything a stranger typed is put on the page as text (textContent),
 * never as markup, and nothing in a message becomes a link.
 *
 * Dressed (Ortis, 2026-12-06: « joining design of T2 and in the line of T3, with the stops in grey at the end of
 * the messages »): each message a telegram slip, its sender's name spelled in Morse beside it, its words on pasted
 * strips ending STOP (site.css; the STOP is drawn, never part of the text); joining is done at an amber telex screen.
 *
 * The top of this file is pure (no DOM) so node:test can check it.
 */
import { clock } from './util.js';
import { CastPicker, arrivalIcon, castFace, castIcon, castLabel, CAST } from './cast.js';

export const IDENTITY_KEY = 'gt.telegraph.me';
/** How often the line is read while its window is open and the tab is in view. */
export const POLL_MS = 4000;
/**
 * At most this many messages stay on the page. The tower keeps every one since 2026-12-07 (« publicly keep
 * messages forever »): it sends the newest, and « Earlier on the line » asks for the ones before (`older`).
 */
export const KEEP = 2000;

/** A name and an icon worth keeping: a real name, an icon that is a plain file name or none. */
export function validIdentity(me, { name: max = 24 } = {}) {
  if (!me || typeof me !== 'object') return null;
  const name = String(me.name ?? '').replace(/\s+/g, ' ').trim();
  if (!name || [...name].length > max) return null;
  const icon = typeof me.icon === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(me.icon) && !me.icon.includes('..') ? me.icon : null;
  return { name, icon };
}

/**
 * What the page shows after an answer from the tower: the messages it had,
 * without those taken off, plus the new ones — each once, in order, the
 * newest KEEP of them.
 */
export function mergeMessages(have, incoming = [], removed = [], keep = KEEP) {
  const gone = new Set(removed);
  const byId = new Map();
  for (const m of [...have, ...incoming]) if (m && Number.isFinite(m.id) && !gone.has(m.id)) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-keep);
}

/**
 * Only what was said since the room's day began (`day`, from the tower) — and what the station put back since
 * (an older message it restored stays until the next morning); everything when the tower gives none.
 */
export const sinceDay = (messages, day) => (Number.isFinite(day) ? messages.filter((m) => !(m.t < day) || m.restored >= day) : messages);

const MORSE = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
  N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
};
/**
 * A name in Morse, for the slip: its letters and digits (accents dropped), dots and dashes drawn as · and −, letters
 * apart by a space, at most `max` letters. Whatever has no code (an emoji, a sign) is left out.
 */
export function morse(text, max = 12) {
  const letters = [...String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()].filter((c) => MORSE[c]);
  return letters.slice(0, max).map((c) => MORSE[c].replace(/\./g, '·').replace(/-/g, '−')).join(' ');
}

/** The first letter of a name, for a listener whose icon the bank does not hold. */
export const initial = (name) => ([...String(name || '?').trim()][0] || '?').toUpperCase();

/**
 * Who this listener is on the line. Kept in this module for the visit (the
 * site is one page, so moving between windows keeps it); in the browser's
 * storage only when asked.
 */
export const identity = {
  _me: null,
  _read: false,
  _heard: new Set(),
  /** Told whenever who the listener is changes (the mini-player shows them): returns the way to stop listening. */
  on(fn) { this._heard.add(fn); return () => this._heard.delete(fn); },
  _tell() { for (const fn of this._heard) { try { fn(this._me); } catch { /* a listener's trouble is its own */ } } },
  get(storage = safeStorage()) {
    if (!this._read) {
      this._read = true;
      try { const kept = validIdentity(JSON.parse(storage?.getItem(IDENTITY_KEY) || 'null')); if (kept) this._me = { ...kept, kept: true }; } catch { /* nothing kept */ }
    }
    return this._me;
  },
  set(me, { remember = false } = {}, storage = safeStorage()) {
    const ok = validIdentity(me);
    if (!ok) return null;
    this._read = true;
    this._me = { ...ok, kept: Boolean(remember) };
    try { if (remember) storage?.setItem(IDENTITY_KEY, JSON.stringify(ok)); else storage?.removeItem(IDENTITY_KEY); } catch { this._me.kept = false; }
    this._tell();
    return this._me;
  },
  leave(storage = safeStorage()) {
    this._me = null;
    this._read = true;
    try { storage?.removeItem(IDENTITY_KEY); } catch { /* nothing to forget */ }
    this._tell();
  },
};
function safeStorage() { try { return globalThis.localStorage ?? null; } catch { return null; } }

let BANK = null;
/** The icon bank, asked for once. A site without one still has a line: letters in circles. */
export function loadBank(base = document.baseURI) {
  BANK ??= fetch(new URL('data/telegraph.json', base)).then((r) => (r.ok ? r.json() : { icons: [] })).then((j) => (Array.isArray(j.icons) ? j.icons : [])).catch(() => []);
  return BANK;
}

/* ------------------------------------------------------------------ DOM -- */
const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

export class TelegraphLine {
  /**
   * @param {object} o
   * @param {HTMLElement} o.root
   * @param {object} o.client      engine/transport.js client (only a tower has a line)
   * @param {Function} [o.toast]
   */
  constructor({ root, client, toast = () => {} }) {
    this.root = root;
    this.client = client;
    this.toast = toast;
    this.messages = [];
    this.icons = [];
    this.limits = { text: 240, name: 24 };
    this.state = 'loading'; // loading | open | off | away | none
    this.joining = false;
    this.busy = false;
    this._asking = null;
    this.latest = 0;
    this._timer = 0;
    this._alive = true;
    this._seen = null; // the newest message already drawn: those after it drop in from the tube
    this.first = null; // the oldest message the tower holds: older than what is shown → « Earlier on the line »

    root.classList.add('tg');
    root.innerHTML = `
      <div class="tg-head"><span class="tg-nix" aria-hidden="true"><i>0</i><i>0</i></span><h2 id="tgH">Telegraph line</h2>
        <span class="tg-today" aria-hidden="true">on record</span></div>
      <ol class="tg-log" id="tgLog" aria-labelledby="tgH" aria-live="polite" tabindex="0"></ol>
      <div class="tg-foot" id="tgFoot"></div>`;
    this.log = root.querySelector('#tgLog');
    this.foot = root.querySelector('#tgFoot');
    this.log.addEventListener('click', (e) => this._onLogClick(e));
    this._vis = () => { if (!document.hidden) this.poll(); };
    document.addEventListener('visibilitychange', this._vis);
    // The booth's key opens or closes the « take off the line » buttons.
    this._off = client.on?.('control', () => this.paintLog());

    if (client.mode !== 'tower' || typeof client.telegraph !== 'function') {
      this.state = 'none';
      this.paint();
      return;
    }
    loadBank().then((icons) => { this.icons = icons; if (this._alive) this.paint(); });
    this.poll();
    this._timer = setInterval(() => { if (!document.hidden) this.poll(); }, POLL_MS);
  }

  iconUrl(file) {
    return file && this.icons.some((i) => i.file === file) ? new URL(`assets/telegraph/${file}`, document.baseURI).href : null;
  }

  /** A sender's picture: their character, or their icon when the bank has it, else their initial in a circle. */
  face(name, icon, cls = 'tg-face') {
    const cast = castFace(icon, cls);
    if (cast) return cast;
    const url = this.iconUrl(icon);
    if (url) {
      const img = h('img', cls);
      img.src = url;
      img.alt = '';
      img.width = 28;
      img.height = 28;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.dataset.icon = icon;
      return img;
    }
    const s = h('span', `${cls} tg-letter`, initial(name));
    s.setAttribute('aria-hidden', 'true');
    return s;
  }

  async poll() {
    if (!this._alive || this._polling || this.state === 'none') return;
    this._polling = true;
    try {
      const out = await this.client.telegraph(this.latest);
      if (!this._alive) return;
      if (out.enabled === false) { this.state = 'off'; this.paint(); return; }
      if (out.limits) this.limits = { ...this.limits, ...out.limits };

      const before = this.messages;
      // The room empties every morning (05:00 Paris): a page left open overnight lets yesterday go too.
      // `restored`: messages the station put back keep their old id, so the tower names them apart.
      this.messages = sinceDay(mergeMessages(before, [...(out.messages || []), ...(out.restored || [])], out.removed), out.day);
      this.latest = Math.max(this.latest, ...this.messages.map((m) => m.id), 0);
      const hadFirst = this.first;
      if ('first' in out) this.first = Number.isFinite(out.first) ? out.first : null;
      const was = this.state;
      this.state = 'open';
      if (was !== 'open') this.paint();
      else if ((before.length !== this.messages.length || before.at(-1)?.id !== this.messages.at(-1)?.id || hadFirst !== this.first)) this.paintLog();
    } catch (err) {
      if (!this._alive) return;
      // A tower that does not know the line (one still running the code from before it): closed, not broken.
      if (err?.status === 404) { this.state = 'off'; this.paint(); return; }
      // A tower out of reach for a moment keeps what the page already shows.
      if (this.state === 'loading') { this.state = 'away'; this.paint(); }
    } finally { this._polling = false; }
  }

  paint() { this.paintLog(); this.paintFoot(); }

  /** True when the tower holds messages older than the first one on the page. */
  get hasEarlier() {
    return Number.isFinite(this.first) && this.messages.length > 0 && this.first < this.messages[0].id && typeof this.client.telegraphOlder === 'function';
  }

  /** « Earlier on the line »: the messages before the first one shown, put above it, the reader's place kept. */
  async earlier() {
    if (!this.hasEarlier || this._earlierBusy) return;
    this._earlierBusy = true;
    try {
      const out = await this.client.telegraphOlder(this.messages[0].id);
      if (!this._alive) return;
      if (Number.isFinite(out.first)) this.first = out.first;
      const log = this.log;
      const fromEnd = log.scrollHeight - log.scrollTop;
      this.messages = mergeMessages(out.messages || [], this.messages, [], KEEP);
      this.paintLog();
      log.scrollTop = log.scrollHeight - fromEnd;
      log.querySelector('.tg-earlier')?.focus({ preventScroll: true });
    } catch (err) { this.say(err.message, 'bad'); }
    finally { this._earlierBusy = false; }
  }

  paintLog() {
    if (!this._alive) return;
    const log = this.log;
    const nearEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
    const mod = Boolean(this.client.canWrite);
    log.replaceChildren();
    // The nixie tubes count the telegrams on the page (the room keeps them all since 2026-12-07).
    const count = String(Math.min(99, this.messages.length)).padStart(2, '0');
    this.root.querySelectorAll('.tg-nix i').forEach((d, k) => { d.textContent = count[k]; });
    const seen = this._seen;
    this._seen = Math.max(seen ?? 0, ...this.messages.map((m) => m.id), 0);
    if (!this.messages.length) {
      const empty = {
        loading: 'Listening to the line…',
        open: 'Nobody has said anything yet. The line is yours.',
        off: 'The telegraph line is not open on this tower right now.',
        away: 'The tower is out of reach, so the line is silent for now.',
        none: 'The telegraph line runs through the tower, and this page is playing without it. It comes back with the tower.',
      }[this.state];
      log.append(h('li', 'tg-empty', empty));
      return;
    }
    if (this.hasEarlier) {
      const li = h('li', 'tg-more');
      const b = h('button', 'btn small tg-earlier', 'Earlier on the line');
      b.type = 'button';
      b.addEventListener('click', () => this.earlier());
      li.append(b);
      log.append(li);
    }
    for (const m of this.messages) {
      const li = h('li', `tg-msg${m.host ? ' tg-host' : ''}${seen !== null && m.id > seen ? ' tg-new' : ''}`);
      li.dataset.id = String(m.id);
      const body = h('div', 'tg-body');
      const top = h('p', 'tg-top');
      top.append(h('b', 'tg-name', m.name));
      const code = morse(m.name);
      if (code) { const mo = h('span', 'tg-morse', code); mo.setAttribute('aria-hidden', 'true'); top.append(mo); }
      if (m.host) top.append(h('span', 'tg-badge', 'tower'));
      top.append(h('span', 'tg-meta', `${clock(m.t)}${m.stream ? ` · ${m.stream}` : ''}${m.restored ? ' · put back' : ''}`));
      body.append(top, h('p', 'tg-text', m.text));
      li.append(this.face(m.name, m.icon), body);
      if (mod && this._asking === m.id) li.append(this._modRow());
      else if (mod) {
        const x = h('button', 'tg-x', '×');
        x.type = 'button';
        x.dataset.act = 'ask';
        x.setAttribute('aria-label', `Take ${m.name}'s message off the line`);
        li.append(x);
      }
      log.append(li);
    }
    if (nearEnd) log.scrollTop = log.scrollHeight;
  }

  _modRow() {
    const row = h('div', 'tg-mod');
    for (const [act, label] of [['remove', 'Take off'], ['mute', 'Take off and silence for a day'], ['cancel', 'Keep']]) {
      const x = h('button', 'btn small', label);
      x.type = 'button';
      x.dataset.act = act;
      row.append(x);
    }
    return row;
  }

  /** The booth's key in hand: × asks, then takes the message off — or takes it off and silences its sender for a day. */
  async _onLogClick(e) {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const li = b.closest('.tg-msg');
    const id = Number(li?.dataset.id);
    if (b.dataset.act === 'ask') {
      // Kept across repaints: a message arriving must not close the question under the DJ's finger.
      this._asking = id;
      this.paintLog();
      this.log.querySelector('.tg-mod button')?.focus();
      return;
    }
    this._asking = null;
    if (b.dataset.act === 'cancel') { this.paintLog(); return; }
    try {
      const out = await this.client.telegraphRemove(id, { mute: b.dataset.act === 'mute' });
      this.messages = this.messages.filter((m) => m.id !== id);
      this.paintLog();
      this.toast(out.muted ? 'Taken off the line, and its sender silenced for a day.' : 'Taken off the line.');
    } catch (err) { this.say(err.message, 'bad'); this.paintLog(); }
  }

  say(text, tone = '') {
    const s = this.foot.querySelector('.tg-state');
    if (s) { s.textContent = text; s.className = `qstate tg-state ${tone}`; }
  }

  paintFoot() {
    if (!this._alive) return;
    const foot = this.foot;
    foot.replaceChildren();
    if (this.state !== 'open') return;
    const me = identity.get();
    // Joining happens on the turntable, laid over the page (_joinForm): the line stays in view behind it.
    const open = () => { this.joining = true; this.paintFoot(); };
    if (this.joining && !this._dialog) this._joinForm(me);
    if (!me) {
      const b = h('button', 'btn primary tg-join', 'Join the telegraph line');
      b.type = 'button';
      b.setAttribute('aria-haspopup', 'dialog');
      b.addEventListener('click', open);
      foot.append(b);
      return;
    }

    const form = h('form', 'tg-say');
    form.autocomplete = 'off';
    const input = h('input');
    input.id = 'tgText';
    input.type = 'text';
    input.maxLength = this.limits.text;
    input.placeholder = 'Say something to the room';
    input.setAttribute('aria-label', 'Your message');
    input.enterKeyHint = 'send';
    // The brass key (site.css draws it): still a button that says Send.
    const send = h('button', 'btn primary tg-key', 'Send');
    send.type = 'submit';
    form.append(this.face(me.name, me.icon, 'tg-face tg-me'), input, send);
    form.addEventListener('submit', (e) => { e.preventDefault(); this.send(input); });
    const who = h('p', 'tg-who');
    who.append('On the line as ', h('b', '', me.name), me.kept ? ' (remembered on this device) · ' : ' · ');
    const change = h('button', 'tg-link', 'change');
    change.type = 'button';
    change.setAttribute('aria-haspopup', 'dialog');
    change.addEventListener('click', () => { this.joining = true; this.paintFoot(); });
    const leave = h('button', 'tg-link', 'leave');
    leave.type = 'button';
    leave.addEventListener('click', () => { identity.leave(); this.joining = false; this.paintFoot(); this.toast('You left the line. Nothing about you is kept in this browser.'); });
    who.append(change, ' · ', leave);
    const state = h('p', 'qstate tg-state');
    state.setAttribute('aria-live', 'polite');
    foot.append(form, who, state);
  }

  /**
   * Joining, since 2026-12-15 (A1, Ortis: « the feeling of exploring vinyl », a select screen past the window's
   * borders, the steps made plain, a pose when chosen): a turntable in a <dialog> on <body> — in the world the page
   * sits in a scaled, moving window, so the turntable is laid over everything instead. Three numbered steps: 1 the
   * record (who: the cast as 45s, then the bank's pictures), 2 the pressing (their clothes, as coloured vinyl),
   * 3 the name, written on the label as it is typed. « Drop the needle »: the arm swings on, the record speeds up,
   * the character dances and strikes a pose, ON THE LINE is stamped, and the line opens.
   */
  _joinForm(me) {
    this._dialog?.remove();
    const dlg = h('dialog', 'tt');
    dlg.setAttribute('aria-labelledby', 'ttH');
    const form = h('form', 'tg-joinform tt-form');
    form.autocomplete = 'off';
    form.dataset.stage = 'pick';
    const head = h('div', 'tt-head');
    const title = h('h2', '', me ? 'Change your record' : 'Join the telegraph line');
    title.id = 'ttH';
    const steps = h('ol', 'tt-steps');
    steps.setAttribute('aria-label', 'Steps');
    for (const [k, label] of [['who', 'Record'], ['look', 'Pressing'], ['name', 'Name']]) {
      const li = h('li', '', label);
      li.dataset.step = k;
      steps.append(li);
    }
    const close = h('button', 'tt-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close without joining');
    head.append(title, steps, close);

    // The character select (ui/cast.js) drawn as the deck: the cast first, then whatever pictures the bank holds.
    const set = h('div', 'tg-icons');
    const pictures = this.icons.map((ic) => ({ file: ic.file, label: ic.label, url: new URL(`assets/telegraph/${ic.file}`, document.baseURI).href }));
    const known = me?.icon && (castLabel(me.icon) || pictures.some((x) => x.file === me.icon)) ? me.icon : castIcon(CAST[0].id, 0);
    // A newcomer opens on a character and clothes drawn at random (L1, 2026-12-08), once per page: Cancel and Join
    // again shows the same one. A choice they made (or kept on this device) still wins.
    this.arrival ??= arrivalIcon();
    const next = h('button', 'btn primary tt-next', 'Next: your name ›');
    next.type = 'button';
    const paintSteps = (step) => {
      const at = form.dataset.stage === 'name' ? 'name' : step;
      for (const li of steps.children) {
        const order = ['who', 'look', 'name'];
        li.classList.toggle('done', order.indexOf(li.dataset.step) < order.indexOf(at));
        if (li.dataset.step === at) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
      }
      // A picture from the bank has no pressings: from the record straight to the name.
      next.hidden = form.dataset.stage === 'name' || (step === 'who' && Boolean(picker?.entry?.who));
    };
    let picker = null;
    picker = new CastPicker({ root: set, value: me ? known : null, start: this.arrival, pictures, deck: true, onStep: (step) => paintSteps(step) });

    const who = h('div', 'tg-jwho');
    const nameL = h('label', '', 'Your name on the label');
    nameL.htmlFor = 'tgName';
    const name = h('input');
    name.id = 'tgName';
    name.type = 'text';
    name.required = true;
    name.maxLength = this.limits.name;
    name.value = me?.name || '';
    name.placeholder = 'e.g. Night owl';
    const keepL = h('label', 'v-follow tg-keep');
    const keep = h('input');
    keep.type = 'checkbox';
    keep.id = 'tgKeep';
    keep.checked = Boolean(me?.kept);
    keepL.append(keep, ' Remember me on this device');
    const note = h('p', 'hint', 'Unticked, your name and record last until you close or reload this page. What you say on the line is kept by the tower, under the name and character you said it with.');
    who.append(nameL, name, keepL, note);
    const labelName = () => dlg.querySelector('.tt-label-name');
    name.addEventListener('input', () => { const l = labelName(); if (l) l.textContent = name.value.trim() || picker.entry?.who?.name || ''; });

    const keys = h('div', 'v-row tg-jkeys');
    const back = h('button', 'btn tt-back', '‹ Back');
    back.type = 'button';
    const go = h('button', 'btn primary tt-drop', me ? 'Drop the needle · save' : 'Drop the needle');
    go.type = 'submit';
    keys.append(back, next, go);
    const stamp = h('p', 'tt-stamp', 'On the line');
    stamp.setAttribute('aria-hidden', 'true');
    form.append(head, set, who, keys, stamp);
    dlg.append(form);
    document.body.append(dlg);
    this._dialog = dlg;

    const toName = () => {
      form.dataset.stage = 'name';
      paintSteps(picker.root.dataset.step);
      const l = labelName();
      if (l && name.value.trim()) l.textContent = name.value.trim();
      name.focus();
    };
    const toPick = () => { form.dataset.stage = 'pick'; paintSteps(picker.root.dataset.step); picker.stage.focus(); };
    next.addEventListener('click', toName);
    back.addEventListener('click', () => {
      if (form.dataset.stage === 'name') toPick();
      else if (picker.root.dataset.step === 'look') { picker.stepName = 'who'; picker.paint(0); picker.stage.focus(); }
      else this._closeJoin();
    });
    close.addEventListener('click', () => this._closeJoin());
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); if (!form.classList.contains('is-playing')) this._closeJoin(); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (form.classList.contains('is-playing')) return;
      if (form.dataset.stage !== 'name') { toName(); return; }
      const icon = picker.value;
      const ok = identity.set({ name: name.value, icon }, { remember: keep.checked });
      if (!ok) { name.focus(); return; }
      const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const done = () => {
        this.joining = false;
        this._closeJoin({ keepJoining: false });
        this.foot.querySelector('#tgText')?.focus();
      };
      if (still) { done(); return; }
      // The needle drops: the arm swings on (0.6 s), the record runs at speed, the character dances (1.1 s) and
      // strikes a pose with the stamp (0.5 s), then the line.
      form.classList.add('is-playing');
      for (const x of form.querySelectorAll('button, input')) x.disabled = true;
      this._playTimer = setTimeout(done, 2200);
    });
    paintSteps(picker.root.dataset.step);
    dlg.showModal();
    picker.stage.focus();
  }

  /** Close the turntable; the foot shows the line again (joined, or the Join key). */
  _closeJoin({ keepJoining = false } = {}) {
    clearTimeout(this._playTimer);
    const dlg = this._dialog;
    this._dialog = null;
    if (dlg?.open) dlg.close();
    dlg?.remove();
    this.joining = keepJoining;
    this.paintFoot();
  }

  async send(input) {
    const me = identity.get();
    const text = input.value.trim();
    if (!me || !text || this.busy) return;
    this.busy = true;
    try {
      let stream = null;
      try {
        const list = await this.client.channels?.();
        stream = list?.channels?.find((c) => c.slug === (this.client.channel ?? list.current))?.label || null;
      } catch { /* the stream is a courtesy */ }
      const message = await this.client.telegraphSend({ name: me.name, icon: me.icon, text, stream });
      input.value = '';
      this.say('');
      this.messages = mergeMessages(this.messages, [message]);
      this.latest = Math.max(this.latest, message.id);
      this.paintLog();
      this.log.scrollTop = this.log.scrollHeight;
    } catch (err) {
      this.say(err.message, 'bad');
    } finally {
      this.busy = false;
      input.focus();
    }
  }

  destroy() {
    this._alive = false;
    clearTimeout(this._playTimer);
    this._dialog?.remove();
    this._dialog = null;
    clearInterval(this._timer);
    document.removeEventListener('visibilitychange', this._vis);
    this._off?.();
  }
}

export default TelegraphLine;

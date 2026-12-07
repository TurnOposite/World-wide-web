/**
 * The mini-player — the radio on every page. It reads the Player, never the
 * station directly, so it is always showing what this listener hears.
 */
import { fmt, artistOf } from './util.js';

/** How often the phone's mini-player asks the tower for the line's latest telegram. */
export const LINE_POLL_MS = 15_000;

export function mountMinibar({ player, stage }) {
  const $ = (id) => document.getElementById(id);
  const bar = $('minibar');
  const tune = $('mbTune');
  const title = $('mbTitle');
  const artist = $('mbArtist');
  const badge = $('mbBadge');
  const prog = $('mbBar');
  const time = $('mbTime');
  const spec = $('mbSpec');

  tune.addEventListener('click', () => player.toggle());

  const paint = () => {
    const t = player.onAir;
    title.textContent = t ? t.title : 'Dead air';
    const ch = player.data?.station?.channelLabel;
    artist.textContent = t ? (ch ? `${artistOf(t)} · ${ch}` : artistOf(t)) : 'No tracks yet';
  };
  player.addEventListener('station', paint);
  player.addEventListener('playing', (e) => {
    bar.classList.toggle('playing', e.detail);
    document.body.classList.toggle('playing', e.detail);
    tune.setAttribute('aria-label', e.detail ? 'Mute' : 'Tune in');
    badge.textContent = e.detail ? 'ON AIR' : 'LIVE';
  });
  player.addEventListener('tick', (e) => {
    const { pos, dur, pct } = e.detail;
    prog.style.width = `${pct * 100}%`;
    time.textContent = `${fmt(pos)} / ${fmt(dur)}`;
  });

  // The listener's character stands by the button once they have one (Ortis, 2026-11-11), and leads to the
  // Antenna, where it is changed. Nobody chosen, nothing shown: the bar is as it was. The line and the cast
  // (≈ 35 KB) are asked for once the first page is up (main.js calls showFace), never on the way to the first frame
  // (Lighter step 4): measured on a phone, an idle callback fired during the network waits and took their bandwidth.
  const me = $('mbMe');
  let asked = false;
  const showFace = () => {
    if (asked || !me) return;
    asked = true;
    Promise.all([import('./telegraph.js'), import('./cast.js')]).then(([line, cast]) => { faces(line, cast); watchLine(line); }, () => { /* offline: no face */ });
  };

  // The line's latest telegram, one line beside ON AIR, on a phone (BACKLOG B8, plan step 1d): someone writing is
  // seen from any page, without opening the Antenna. Asked for only on a phone-sized screen, with the tab in view,
  // from a tower (a site playing without one has no line), and less often than the Antenna's own window does.
  const lineEl = $('mbLine');
  const watchLine = ({ mergeMessages }) => {
    const client = player.client;
    if (!lineEl || client?.mode !== 'tower' || typeof client.telegraph !== 'function') return;
    const phone = window.matchMedia('(max-width:720px)');
    let msgs = [];
    let latest = 0;
    let busy = false;
    const show = () => {
      const m = msgs.at(-1);
      lineEl.hidden = !m;
      lineEl.textContent = m ? `${m.name} — ${m.text}` : '';
      if (m) lineEl.title = `The telegraph line: ${m.name} — ${m.text}`;
    };
    const ask = async () => {
      if (busy || document.hidden || !phone.matches) return;
      busy = true;
      try {
        const out = await client.telegraph(latest);
        if (out?.enabled === false) { msgs = []; show(); return; }
        // A few are kept, not one: when the latest is taken off the line, the one before it shows again.
        msgs = mergeMessages(msgs, [...(out?.messages || []), ...(out?.restored || [])], out?.removed || [], 20);
        latest = Math.max(latest, ...msgs.map((m) => m.id), 0);
        show();
      } catch { /* out of reach for a moment: the last one stays */ } finally { busy = false; }
    };
    ask();
    setInterval(ask, LINE_POLL_MS);
    phone.addEventListener?.('change', ask);
    document.addEventListener('visibilitychange', ask);
  };
  const faces = ({ identity, initial, loadBank }, { castFace, castLabel }) => {
    const paintMe = async (who = identity.get()) => {
      if (!me) return;
      me.replaceChildren();
      me.hidden = !who;
      bar.classList.toggle('has-me', Boolean(who));
      if (!who) return;
      me.setAttribute('aria-label', `On the telegraph line as ${who.name}${castLabel(who.icon) ? ` — ${castLabel(who.icon)}` : ''}. Open the Antenna`);
      me.title = `${who.name} — on the telegraph line`;
      const face = castFace(who.icon, 'mb-face', 34);
      if (face) { me.append(face); return; }
      const letter = document.createElement('span');
      letter.className = 'mb-face mb-letter';
      letter.textContent = initial(who.name);
      me.append(letter);
      const bank = who.icon ? await loadBank() : [];
      if (identity.get() !== who || !bank.some((i) => i.file === who.icon)) return;
      const img = document.createElement('img');
      img.className = 'mb-face';
      img.alt = '';
      img.width = 34;
      img.height = 34;
      img.src = new URL(`assets/telegraph/${who.icon}`, document.baseURI).href;
      me.replaceChildren(img);
    };
    identity.on(paintMe);
    paintMe();
  };

  // The little spectrum repaints with the stage, at most ~30 fps.
  let last = 0;
  const loop = (ts) => {
    requestAnimationFrame(loop);
    if (document.hidden || ts - last < 33 || spec.offsetParent === null) return;
    last = ts;
    stage.drawMini(spec);
  };
  requestAnimationFrame(loop);
  paint();
  return { showFace };
}

/**
 * The Booth's « Listeners » side (Ortis, 2026-12-15: « establish a log of who's listening from where, to start
 * getting stats in peak hours »). Behind the key, like Status.
 *
 * The tower keeps one line per listening session (server/lib/audience.js): when, how long, the country of the
 * address (looked up on the tower, the address not kept), the kind of device, the stream. This side reads its
 * figures for a period — who is on now, the totals, the hours of the day in Paris (the average number listening in
 * each hour, and the most at once), the countries, the days — and the log as CSV for a spreadsheet.
 *
 * `npm run audience` prints the same from a terminal and shares the pure functions at the top of this file.
 */

export const PERIODS = Object.freeze([['1', '24 h'], ['7', '7 days'], ['30', '30 days'], ['all', 'All']]);

const pad = (n) => String(n).padStart(2, '0');
const hh = (h) => `${pad(h)}:00`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** 0.25 → « 15 min »; 1.5 → « 1 h 30 »; for hours of listening. */
export function hoursText(h) {
  const m = Math.round((Number(h) || 0) * 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${pad(m % 60)}` : ''}`;
}

/** When the most listened at once, in the station's clock: « Mon 15/12 21:14 ». */
export function whenText(iso, timeZone = 'Europe/Paris') {
  if (!iso) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.day}/${p.month} ${p.hour}:${p.minute}`;
}

/** The rows of the figures, as [label, text] — the same for the terminal and the page. */
export function audienceRows(s) {
  const rows = [];
  const live = s.live || { listening: 0, countries: [] };
  rows.push(['Now', live.listening
    ? `${plural(live.listening, 'listener')} — ${live.countries.map((c) => `${c.name} ${c.n}`).join(', ')}`
    : 'nobody listening right now']);
  const t = s.totals || {};
  rows.push(['Listened', t.sessions
    ? `${plural(t.listeners, 'listener')} · ${plural(t.sessions, 'session')} · ${hoursText(t.hours)} in all · ${t.medianMinutes < 1 ? 'half leave within a minute' : `half stay ${Math.round(t.medianMinutes)} min or longer`}`
    : 'no one yet in this period']);
  if (s.peak?.listeners) rows.push(['Most at once', `${s.peak.listeners} — ${whenText(s.peak.at, s.timeZone)}`]);
  // The busiest hours by listening, at most three; an hour with only a few seconds of it still counts.
  const top = [...(s.hours || [])].filter((h) => h.average > 0 || h.peak > 0).sort((a, b) => b.average - a.average || b.peak - a.peak).slice(0, 3);
  if (top.length) rows.push(['Peak hours', `${top.map((h) => `${hh(h.hour)}–${hh((h.hour + 1) % 24)}`).join(', ')} (${s.timeZone === 'Europe/Paris' ? 'Paris time' : s.timeZone})`]);
  const list = (arr, n = 6) => (arr || []).slice(0, n).map((x) => `${x.name} ${x.listeners}`).join(' · ');
  if (s.countries?.length) rows.push(['Countries', list(s.countries, 10)]);
  if (s.devices?.length) rows.push(['Devices', list(s.devices)]);
  if (s.streams?.length) rows.push(['Streams', list(s.streams)]);
  if (t.ownSessions) rows.push(['Left out', `${plural(t.ownSessions, 'session')} on the station's own devices`]);
  return rows;
}

/** The 24 bars: each hour's average number listening, scaled to the busiest. */
export function hourBars(s) {
  const hours = s.hours || [];
  const top = Math.max(0, ...hours.map((h) => h.average));
  return hours.map((h) => ({
    hour: h.hour,
    label: hh(h.hour),
    share: top ? h.average / top : 0,
    text: `${hh(h.hour)}–${hh((h.hour + 1) % 24)}: ${h.average} listening on average, ${h.peak} at most, ${plural(h.sessions, 'session')} started`,
  }));
}

/* ------------------------------------------------------------------ DOM -- */
export class AudiencePanel {
  /**
   * @param {object} o
   * @param {HTMLElement} o.root
   * @param {object} o.client  the tower client, unlocked
   */
  constructor({ root, client }) {
    this.root = root;
    this.client = client;
    this.days = '7';
    this._alive = true;
    root.classList.add('aud');
    root.innerHTML = `
      <div class="panel-head"><h2 id="audH">Listeners</h2><button class="btn small" type="button" id="audAgain">Read again</button></div>
      <p class="queue-note">Who listens, from where and when. The tower keeps the country of each listener's address, never the address.</p>
      <div class="seg aud-periods" id="audPeriods" role="group" aria-label="Over which period">
        ${PERIODS.map(([d, label]) => `<button type="button" data-days="${d}" aria-pressed="${d === this.days}">${label}</button>`).join('')}
      </div>
      <dl class="stat-rows" id="audRows" aria-labelledby="audH"></dl>
      <figure class="aud-hours">
        <figcaption>Listening through the day — the average number listening in each hour, Paris time</figcaption>
        <ol class="aud-bars" id="audBars"></ol>
      </figure>
      <div class="aud-days" id="audDays"></div>
      <p class="aud-foot"><a class="btn small" href="#" id="audCsv">Download every session (CSV)</a> <span id="audSrc"></span></p>
      <p class="qstate" id="audState" aria-live="polite"></p>`;
    root.querySelector('#audAgain').addEventListener('click', () => this.load());
    root.querySelector('#audPeriods').addEventListener('click', (e) => {
      const b = e.target.closest('[data-days]');
      if (!b) return;
      this.days = b.dataset.days;
      for (const x of root.querySelectorAll('#audPeriods [data-days]')) x.setAttribute('aria-pressed', String(x === b));
      this.load();
    });
    root.querySelector('#audCsv').addEventListener('click', (e) => { e.preventDefault(); this.download(); });
    this.load();
  }

  async load() {
    if (!this._alive || this._busy) return;
    this._busy = true;
    const state = this.root.querySelector('#audState');
    state.textContent = 'Reading…';
    state.className = 'qstate';
    try {
      const s = await this.client.audience({ days: this.days });
      if (!this._alive) return;
      this.paint(s);
      state.textContent = `Read at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}${s.since ? ` · counting since ${whenText(s.since, s.timeZone)}` : ''}.`;
    } catch (err) {
      if (!this._alive) return;
      state.textContent = err.status === 404 ? 'This tower does not count its listeners yet (a version from before 15 December, or AUDIENCE=0).' : `Not read: ${err.message}`;
      state.className = 'qstate bad';
    } finally { this._busy = false; }
  }

  paint(s) {
    const dl = this.root.querySelector('#audRows');
    dl.replaceChildren();
    for (const [label, text] of audienceRows(s)) {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = text;
      dl.append(dt, dd);
    }
    const ol = this.root.querySelector('#audBars');
    ol.replaceChildren();
    for (const b of hourBars(s)) {
      const li = document.createElement('li');
      li.title = b.text;
      li.setAttribute('aria-label', b.text);
      li.tabIndex = 0;
      const bar = document.createElement('span');
      bar.className = 'aud-bar';
      bar.style.setProperty('--h', b.share.toFixed(3));
      if (b.hour === s.busiestHour) bar.classList.add('top');
      const lab = document.createElement('small');
      lab.textContent = b.hour % 3 === 0 ? String(b.hour) : '';
      lab.setAttribute('aria-hidden', 'true');
      li.append(bar, lab);
      ol.append(li);
    }
    const days = this.root.querySelector('#audDays');
    days.replaceChildren();
    if (s.days?.length) {
      const table = document.createElement('table');
      table.className = 'aud-table';
      table.innerHTML = '<caption>Day by day</caption><thead><tr><th scope="col">Day</th><th scope="col">Listeners</th><th scope="col">Sessions</th><th scope="col">Listened</th><th scope="col">Most at once</th></tr></thead>';
      const tb = document.createElement('tbody');
      for (const d of [...s.days].reverse().slice(0, 31)) {
        const tr = document.createElement('tr');
        for (const v of [d.date.split('-').reverse().slice(0, 2).join('/'), d.listeners, d.sessions, hoursText(d.hours), d.peak]) {
          const td = document.createElement('td');
          td.textContent = String(v);
          tr.append(td);
        }
        tb.append(tr);
      }
      table.append(tb);
      days.append(table);
    }
    const src = this.root.querySelector('#audSrc');
    src.replaceChildren();
    if (s.countriesFrom) {
      // CC BY 4.0: the page that shows the countries links to DB-IP.
      const a = document.createElement('a');
      a.href = s.countriesFrom.url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.dataset.external = '';
      a.textContent = s.countriesFrom.text;
      src.append('Countries: ', a, s.countriesFrom.ready ? '' : ' (the table is still on its way: countries show as Unknown until it is)');
    }
  }

  async download() {
    try {
      const csv = await this.client.audienceCsv();
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `radio-tower-listeners-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      const state = this.root.querySelector('#audState');
      state.textContent = `The CSV did not come: ${err.message}`;
      state.className = 'qstate bad';
    }
  }

  destroy() {
    this._alive = false;
    this.root.replaceChildren();
    this.root.classList.remove('aud');
  }
}

export default AudiencePanel;

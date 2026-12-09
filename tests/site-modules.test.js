/**
 * The site's own logic that can be checked without a browser: the booth's
 * mood engine must agree with the DJ CLI's, the visual settings must clamp
 * and hand control between listener and tower correctly, and the writing
 * must come through verbatim.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import * as cli from '../dj/dj.mjs';
import * as web from '../site/js/ui/moods.js';
import { normalise, lookToSettings, VisualSettings, LOOKS, LAYERS } from '../site/js/viz/settings.js';
import { toHtml, frontMatter, build as buildTexts } from '../scripts/site-texts.mjs';
import { build as buildEcho, frenchTypo, parseArticle } from '../scripts/site-echo.mjs';
import { routes, normaliseBase, shellFor } from '../scripts/site-build.mjs';
import { CloudEngine } from '../site/js/engine/cloud.js';
import { webAudioIsSafe } from '../site/js/player.js';
import { introPages, sentences } from '../site/js/ui/mirror-book.js';
import { sheetWidth, SLOTS } from '../site/js/ui/map-table.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOODS = JSON.parse(fs.readFileSync(path.join(ROOT, 'dj/moods.json'), 'utf8'));
const LIBRARY = JSON.parse(fs.readFileSync(path.join(ROOT, 'site/station/library.json'), 'utf8'));

test('the booth in the browser plans every mood exactly as dj.mjs does', () => {
  const t = Date.parse('2026-09-27T09:00:00Z');
  for (let k = 0; k < 6; k++) {
    const eng = new CloudEngine({ library: LIBRARY, clock: () => t + k * 1_700_000 });
    const slots = eng.get('/api/queue').body.slots;
    const inputs = [...Object.keys(MOODS.moods), 'zelda rain', 'night', 'something like macroblank'];
    for (const input of inputs) {
      const a = cli.planEmission(slots, cli.resolveMood(input, MOODS));
      const b = web.planEmission(slots, web.resolveMood(input, MOODS));
      assert.equal(b.ok, a.ok, input);
      if (!a.ok) continue;
      assert.deepEqual(b.ids, a.ids, `mood "${input}" orders the window differently`);
      assert.equal(b.matched, a.matched, input);
      assert.equal(b.changed, a.changed, input);
      assert.equal(b.startWithin, a.startWithin, input);
    }
  }
});

test('fold agrees with the CLI on the library\'s hardest names', () => {
  for (const s of ['𝗟𝗢𝗦𝗧 𝗩𝗜𝗗𝗘𝗢𝗚𝗔𝗠𝗘 𝗠𝗔𝗟𝗟', 'ＶＥＲＩＤＩＳ', 'Coração sertão', 'snowpoint lounge - 思い出の森', 'silph skyline ◓']) {
    assert.equal(web.fold(s), cli.fold(s), s);
  }
});

test('visual settings clamp anything thrown at them', () => {
  const s = normalise({ look: 'nope', intensity: 7, motion: -3, sensitivity: 'abc', hue: 999, ambient: null, layers: { ring: 0, bloom: 'yes', bogus: true } });
  assert.equal(s.intensity, 1);
  assert.equal(s.motion, 0);
  assert.equal(s.sensitivity, 1.6, 'nonsense falls back to the default');
  assert.equal(s.hue, 360);
  assert.equal(s.layers.ring, false);
  assert.equal(s.layers.bloom, true);
  assert.equal('bogus' in s.layers, false);
  assert.equal(normalise(null).look, 'custom');
});

test('a newcomer starts on the set Ortis chose: the Canopy big behind, the horizon, no weave, ring or shock, sensitivity half-way', () => {
  const d = normalise(null);
  const on = Object.entries(d.layers).filter(([, v]) => v).map(([k]) => k).sort();
  assert.deepEqual(on, ['bloom', 'callmap', 'dispersal', 'harmonic', 'horizon', 'lattice', 'ribbon']);
  assert.deepEqual([d.intensity, d.sensitivity, d.motion, d.hue, d.canopy], [0.9, 1.6, 1, null, 'back']);
  assert.equal(lookToSettings('stage').layers.horizon, false, 'the Stage button is still the Stage');
});

test('every look names only real layers, and "off" paints nothing', () => {
  const ids = new Set(LAYERS.map((l) => l.id));
  for (const [name, look] of Object.entries(LOOKS)) for (const l of look.layers) assert.ok(ids.has(l), `${name}: ${l}`);
  const off = lookToSettings('off');
  assert.equal(off.intensity, 0);
  assert.ok(Object.values(off.layers).every((v) => v === false));
});

test('a listener follows the tower\'s look until they touch a control, then one box hands it back', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const vs = new VisualSettings({ storage });
  vs.setBroadcast({ look: 'horizon' });
  assert.equal(vs.following, true);
  assert.equal(vs.effective.layers.horizon, true);

  vs.update({ intensity: 0.3 });
  assert.equal(vs.following, false, 'touching a control means your settings win');
  assert.equal(vs.effective.intensity, 0.3);
  vs.setBroadcast({ look: 'quiet' });
  assert.equal(vs.effective.intensity, 0.3, 'a new broadcast must not override a listener who chose');

  vs.setFollow(true);
  assert.equal(vs.effective.look, 'quiet');
  const again = new VisualSettings({ storage });
  assert.equal(again.follow, true, 'remembered in this browser');
});

test('reduced motion starts calm', () => {
  const vs = new VisualSettings({ storage: { getItem: () => null, setItem: () => {} }, reducedMotion: true });
  assert.equal(vs.effective.look, 'quiet');
});

test('the texts come through verbatim — spelling, punctuation and all', () => {
  const html = toHtml('**[Révélation]**\n\n*D\'après* *Nous*\n\nL\'ascenceur tombe — rien corrigé\nligne deux');
  assert.match(html, /<h2>Révélation<\/h2>/);
  assert.match(html, /L'ascenceur tombe — rien corrigé<br>ligne deux/);
  assert.match(html, /<em>D'après<\/em>/);
  assert.equal(toHtml('<script>x</script>').includes('<script>'), false);
  const { meta, body } = frontMatter('---\ntitre: Voyages\npublie: 2025-03-21\n---\nSur les toits');
  assert.equal(meta.titre, 'Voyages');
  assert.equal(body, 'Sur les toits');

  const data = buildTexts();
  assert.equal(data.texts.length, 6);
  const scored = data.texts.filter((t) => t.scoredBy).map((t) => t.slug).sort();
  assert.deepEqual(scored, ['coracao-sertao', 'opal-orre', 'voyages']);
  assert.ok(data.texts.find((t) => t.slug === 'l-ascenceur-tombe').title === "L'ascenceur tombe", 'the title keeps its c');
});

test('the build writes a shell at every route, including every text', () => {
  const r = routes([{ slug: 'voyages' }, { slug: 'odes' }]);
  for (const want of ['radio', 'ondes', 'echoes', 'playlists', 'atlas', 'antenna', 'zone', 'ecrits', 'portfolio/photos', 'booth', 'ecrits/voyages', 'ecrits/odes', 'echo/lectures', 'echo/lectures/voyages']) assert.ok(r.includes(want), want);
  assert.equal(normaliseBase('radio-tower'), '/radio-tower/');
  assert.equal(normaliseBase('/radio-tower/'), '/radio-tower/');
  assert.equal(normaliseBase(''), '/');
});

test('the visualiser may take the music through Web Audio on a computer, never on a phone (the lock screen would silence it)', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
  assert.equal(webAudioIsSafe({ userAgent: iphone, audioSession: { type: 'auto' } }), false, 'iOS 16.4+: audioSession did not keep it playing on lock (2026-11-27)');
  assert.equal(webAudioIsSafe({ userAgent: iphone }), false, 'older iOS: silent switch and screen lock would stop the music');
  assert.equal(webAudioIsSafe({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 }), false, 'an iPad asking for the desktop site is still iOS');
  assert.equal(webAudioIsSafe({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 }), true, 'a Mac');
  assert.equal(webAudioIsSafe({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/129 Mobile' }), false, 'an Android phone');
  assert.equal(webAudioIsSafe({ userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X710) Chrome/129' }), false, 'an Android tablet');
  assert.equal(webAudioIsSafe({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/129', userAgentData: { mobile: false } }), true, 'a PC');
});

test('the Pages shell gives link previews an absolute picture and address', () => {
  const html = fs.readFileSync(path.join(ROOT, 'site/index.html'), 'utf8');
  const out = shellFor(html, { base: '/radio-tower/', siteUrl: 'https://ortis.github.io/radio-tower' });
  assert.match(out, /<base href="\/radio-tower\/">/);
  assert.match(out, /<meta property="og:image" content="https:\/\/ortis\.github\.io\/radio-tower\/assets\/share-card\.jpg">/);
  assert.match(out, /<meta property="og:url" content="https:\/\/ortis\.github\.io\/radio-tower\/">/);
  assert.ok(fs.existsSync(path.join(ROOT, 'site/assets/share-card.jpg')), 'the card exists (node scripts/site-card.mjs)');
  const local = shellFor(html, { base: '/' });
  assert.match(local, /content="assets\/share-card\.jpg"/, 'no address known: left relative');
  assert.doesNotMatch(local, /property="og:url"/);
});

// The témoin (« une place, un après-midi ») was the sample that carries every element of an article; Ortis
// binned it from the site on 2026-11-03, once a real article stood à la une. It lives on as this fixture.
const FIXTURES = path.join(ROOT, 'tests/fixtures/echo');

test('Echo: the sample article builds with French typography, notes and a route', () => {
  const data = buildEcho({ src: FIXTURES });
  const a = data.articles.find((x) => x.slug === 'article-temoin');
  assert.ok(a, 'the sample article is built from tests/fixtures/echo');
  assert.deepEqual(a.tags, ['témoin', 'reportage']);
  assert.ok(a.hero.credit && a.hero.caption, 'hero carries caption and credit');
  assert.match(a.html, /class="pull"/);
  assert.match(a.html, /<hr class="break">/);
  assert.match(a.html, /<h2>Premier mouvement<\/h2>/);
  assert.ok(a.notes.items.length >= 1, 'the Sources list becomes the notes block');
  assert.ok(!a.html.includes('Sources'), 'notes are not repeated in the body');
  assert.match(a.html, /«\u00a0Ceci/);
  assert.match(a.html, /\u00a0»/);
  assert.match(a.html, /\u202f!/);
  assert.ok(a.readingTime >= 1);
  assert.ok(routes([], data.articles).includes('echo/article-temoin') && routes([]).includes('echo'));
  assert.ok(fs.existsSync(path.join(FIXTURES, path.basename(a.hero.src))), 'the hero image exists');
});

test('Echo: the témoin is off the site — only real articles are built, and none takes a page\'s address', () => {
  const { articles } = buildEcho();
  assert.ok(articles.length >= 1 && !articles.some((a) => /temoin/.test(a.slug)), articles.map((a) => a.slug).join());
  assert.ok(!fs.existsSync(path.join(ROOT, 'site/assets/echo/temoin.svg')), 'its picture went with it');
  assert.ok(articles.every((a) => !['lectures', 'archives', 'articles', 'presse'].includes(a.slug)));
});

test('Echo: typography and front-matter errors', () => {
  assert.equal(frenchTypo('Quoi ? Oui : « non »!'), 'Quoi\u202f? Oui\u00a0: «\u00a0non\u00a0»\u202f!');
  assert.throws(() => parseArticle('bad.md', '---\ntitle: x\n---\ntext'), /name must be/);
  assert.throws(() => parseArticle('2026-01-01-x.md', '---\ntitle: x\n---\ntext'), /lacks "standfirst"/);
  // /echo/lectures and /echo/archives are pages: an article with that slug could never be opened.
  for (const slug of ['lectures', 'archives', 'articles', 'presse']) assert.throws(() => parseArticle(`2026-01-01-${slug}.md`, '---\ntitle: x\n---\ntext'), /another Echo page/);
});

test('Echo: site/data/echo.json is not stale', () => {
  const have = fs.readFileSync(path.join(ROOT, 'site/data/echo.json'), 'utf8');
  assert.equal(have, JSON.stringify(buildEcho(), null, 1) + '\n');
});

test('Echo: the Atom feed, per-article link previews and the import script', async () => {
  const { atomFeed, articleShell } = await import('../scripts/site-echo.mjs');
  const { importMarkdown, slugify } = await import('../scripts/echo-import.mjs');
  const { articles } = buildEcho({ src: FIXTURES });
  const root = 'https://example.org/site/';

  const feed = atomFeed(articles, { root });
  assert.match(feed, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom"/);
  assert.match(feed, /<link rel="alternate" type="text\/html" href="https:\/\/example\.org\/site\/echo\/article-temoin"\/>/);
  assert.match(feed, /<id>tag:globe-trotter,2026-10-01:echo\/article-temoin<\/id>/);
  assert.ok(!/<(?:p|h2)>/.test(feed.replace(/<content[\s\S]*?<\/content>/g, '')), 'markup only appears escaped inside <content>');

  const shell = shellFor(fs.readFileSync(path.join(ROOT, 'site/index.html'), 'utf8'), { base: '/site/', siteUrl: 'https://example.org/site' });
  // The témoin is the fixture (an SVG hero); since 2026-11-03 a real article stands before it.
  const temoin = articles.find((a) => a.slug === 'article-temoin');
  const out = articleShell(shell, temoin, { root });
  assert.match(out, /<title>Article témoin[^<]* — Echo<\/title>/);
  assert.match(out, /og:type" content="article"/);
  assert.match(out, /og:url" content="https:\/\/example\.org\/site\/echo\/article-temoin"/);
  assert.match(out, /og:image" content="https:\/\/example\.org\/site\/assets\/share-card\.jpg"/, 'an SVG hero never replaces the share card');
  const withPhoto = articleShell(shell, { ...temoin, hero: { ...temoin.hero, src: 'assets/echo/a.jpg' } }, { root });
  assert.match(withPhoto, /og:image" content="https:\/\/example\.org\/site\/assets\/echo\/a\.jpg"/);

  assert.equal(slugify('L’été à Paris : « fin »'), 'l-ete-a-paris-fin');
  const imp = importMarkdown('# Un titre\n\nTexte.\n\n### Partie\n\n* * *\n\nSuite.\n', { date: '2026-01-02', author: 'A. B.' });
  assert.equal(imp.file, '2026-01-02-un-titre.md');
  const parsed = parseArticle(imp.file, imp.text);
  assert.equal(parsed.title, 'Un titre');
  assert.match(parsed.standfirst, /à compléter/);
  assert.match(parsed.html, /<h2>Partie<\/h2>[\s\S]*<hr class="break">/);
  assert.throws(() => importMarkdown('# X\n\ny', {}), /date/);
});

test('Echo: drafts stay out of echo.json and the feed unless ECHO_DRAFTS is set', async () => {
  const { atomFeed } = await import('../scripts/site-echo.mjs');
  const live = buildEcho();
  const all = buildEcho({ drafts: true });
  assert.ok(!live.articles.some((a) => a.draft), 'no draft in the default build');
  assert.ok(all.articles.some((a) => a.slug === 'brouillon-temoin' && a.draft), 'the draft sample exists');
  assert.ok(!atomFeed(live.articles).includes('brouillon-temoin'));
  assert.ok(!routes([], live.articles).includes('echo/brouillon-temoin'));
});

test('Echo: a video in the front matter is carried to the article', () => {
  const a = parseArticle('2026-01-01-v.md', '---\ntitle: t\nstandfirst: s\nauthor: a\ndate: 2026-01-01\nvideo: assets/echo/v.mp4\nvideo_poster: assets/echo/v.jpg\n---\ntexte');
  assert.deepEqual(a.video, { src: 'assets/echo/v.mp4', poster: 'assets/echo/v.jpg', caption: '' });
});

test('Echo: echo-publish copies, un-drafts, rebuilds and refuses oversized media', async () => {
  const { publish, undraft, checkMedia, MAX_FILE } = await import('../scripts/echo-publish.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-pub-'));
  try {
    const media = path.join(tmp, 'media'); fs.mkdirSync(media);
    fs.writeFileSync(path.join(media, 'a.jpg'), 'x');
    const art = path.join(tmp, '2026-02-02-essai.md');
    fs.writeFileSync(art, '---\ntitle: Essai\nstandfirst: s\nauthor: a\ndate: 2026-02-02\ndraft: true\nhero: assets/echo/a.jpg\n---\ntexte');
    const root = path.join(tmp, 'repo');
    const r = publish(art, media, { root, test: false });
    assert.deepEqual(r.media, ['a.jpg']);
    assert.ok(fs.existsSync(path.join(root, 'site/assets/echo/a.jpg')));
    assert.match(fs.readFileSync(path.join(root, 'echo/articles/2026-02-02-essai.md'), 'utf8'), /draft: false/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'site/data/echo.json'), 'utf8')).articles[0].slug, 'essai');
    assert.equal((undraft('---\ntitle: x\ndraft: true\n---\nb').match(/draft:/g) || []).length, 1);
    fs.writeFileSync(path.join(media, 'big.mp4'), Buffer.alloc(MAX_FILE + 1));
    assert.throws(() => checkMedia(media), /8 MB per file/);
    fs.rmSync(path.join(media, 'big.mp4'));
    fs.writeFileSync(path.join(media, 'notes.docx'), 'x');
    assert.throws(() => checkMedia(media), /not an image or mp4/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('Echo front page: side silhouettes are drawn in SVG, both sides, no external images', async () => {
  const { side } = await import('../site/js/ui/echo-front.js');
  for (const which of ['left', 'right']) {
    const html = side(which);
    assert.equal((html.match(/<svg /g) || []).length, 3, which);
    assert.match(html, /aria-hidden="true"/);
    // Silhouettes reference the inline sprite by fragment only: no image, no URL.
    assert.doesNotMatch(html, /<img|http|\.svg|\.png|\.jpg/);
    assert.equal((html.match(/href="#s-[a-z]+"/g) || []).length, 3, which);
  }
  const { frame } = await import('../site/js/ui/echo-front.js');
  const src = fs.readFileSync(new URL('../site/js/ui/echo-front.js', import.meta.url), 'utf8');
  for (const id of ['flag', 'fist', 'crowd', 'drum', 'horn', 'statue']) assert.match(src, new RegExp(`<symbol id="s-${id}"`), id);
  assert.equal(typeof frame, 'function');
});

test('Playlists (Zone): playlists.json is well formed, and every playlist plays in the one Spotify player', async () => {
  const data = JSON.parse(fs.readFileSync(new URL('../site/data/playlists.json', import.meta.url), 'utf8'));
  assert.ok(data.playlists.length >= 50);
  // Taken off the site by Ortis (2026-11-03): two he named, the soundtracks one, and four more.
  for (const gone of ['Alouette FM', 'Catpiss inspo', '🔀Sound🔊Tracks🛤️', 'the one that must be made', 'EMERGENCY NEW YORK PLAYLIST', 'PCBTOS', 'chilly in da billy']) {
    assert.ok(!data.playlists.some((p) => p.title === gone), `${gone} stays off`);
  }
  // Most saved first (2026-11-03): the order of the file is the order of the cards.
  for (let i = 1; i < data.playlists.length; i++) assert.ok(data.playlists[i - 1].saves >= data.playlists[i].saves, `${data.playlists[i].title} is in saves order`);
  assert.equal(new Set(data.playlists.map((p) => p.url)).size, data.playlists.length, 'no duplicate playlist');
  assert.match(data.profile, /^https:\/\/open\.spotify\.com\/user\/[a-z0-9]+$/);
  assert.match(data.featured.embed, /^https:\/\/open\.spotify\.com\/embed\/playlist\/[A-Za-z0-9]+/);
  for (const p of data.playlists) {
    for (const k of ['title', 'url', 'vibe', 'years']) assert.equal(typeof p[k], 'string', k);
    assert.match(p.url, /^https:\/\/open\.spotify\.com\/playlist\/[A-Za-z0-9]+$/);
    assert.equal(typeof p.cover, 'string', 'cover');
    assert.match(p.cover, /^(|https:\/\/image-cdn-[a-z]+\.spotifycdn\.com\/image\/ab67706c[0-9a-f]{32})$/, `${p.title}: a cover is Ortis's own photo, or none`);
    assert.ok(Number.isInteger(p.saves) && p.saves >= 0, `${p.title}: saves`);
  }
  // One player, whatever the number of playlists (docs/DECISIONS.md 2026-10-20).
  const deck = fs.readFileSync(new URL('../site/js/ui/spotify-deck.js', import.meta.url), 'utf8');
  assert.equal((deck.match(/<iframe/g) || []).length, 1, 'one Spotify player');
  assert.doesNotMatch(deck.match(/<iframe[^>]*>/)[0], /loading=/, 'a lazy frame never loaded here: the player stayed blank on 85c46c1');
  // The Playlists page carries the deck; the Atlas does not any more (Ortis, 2026-11-01 evening: « remove the playlist part from there »).
  for (const page of ['playlists', 'atlas', 'antenna']) {
    const src = fs.readFileSync(new URL(`../site/js/pages/${page}.js`, import.meta.url), 'utf8');
    assert.equal((src.match(/<iframe/g) || []).length, 0, `${page}: no frame of its own, only the deck's`);
    // Which page carries the deck: the site smoke opens all three (scripts/smoke/pages.mjs — one Spotify player on
    // Playlists, none on the Atlas, none in the Antenna); a read of the pages for mountDeck until 2026-11-25.
  }
  // Every card keeps room for a few words that help a listener choose (2026-11-01), written or not yet.
  assert.match(deck, /pl-desc/);
  assert.equal(data.intro, 'No internet? No problem! Download one of my Spotify playlists and listen on the go!');
  const { playlistId, embedUrl, deckList } = await import('../site/js/ui/spotify-deck.js');
  assert.equal(playlistId('https://open.spotify.com/playlist/0XeQKa4xS4I74EsGKl8GpI'), '0XeQKa4xS4I74EsGKl8GpI');
  assert.equal(playlistId(data.featured.embed), playlistId(data.featured.url), 'the featured playlist\'s player and address agree');
  for (const bad of ['https://evil.example/playlist/0XeQKa4xS4I74EsGKl8GpI', 'javascript:alert(1)', 'https://open.spotify.com/playlist/x"onload="1', '', null]) {
    assert.equal(playlistId(bad), null, String(bad));
  }
  assert.equal(embedUrl('0XeQKa4xS4I74EsGKl8GpI'), 'https://open.spotify.com/embed/playlist/0XeQKa4xS4I74EsGKl8GpI?utm_source=generator');
  const list = deckList(data);
  const opens = list.filter((p) => p.featured);
  assert.equal(opens.length, 1, 'one playlist the player opens on');
  assert.equal(opens[0].title, data.featured.title, 'the featured playlist is in the player first');
  assert.deepEqual(list.map((p) => p.id), data.playlists.map((p) => playlistId(p.url)), 'the cards keep the order of the file (most saved first)');
  assert.match(deck, /list\.find\(\(p\) => p\.featured\)/, 'the player opens on the featured playlist, wherever its card sits');
  assert.ok(list.filter((p) => p.cover).length >= 40, 'most cards carry their cover');
  assert.match(deck, /class="pl-cover"/);
  assert.equal(new Set(list.map((p) => p.id)).size, list.length, 'each playlist once');
  assert.ok(list.length >= data.playlists.length);
  assert.ok(list.every((p) => p.url === `https://open.spotify.com/playlist/${p.id}`));
  // His Bandcamp at the end (2026-11-22, « much simpler »): the logo linking to his profile, and his sentence.
  assert.equal(data.featured.title, 'On deck', 'the player opens on On deck (Ortis, 2026-11-22)');
  const { bandcampLinks } = await import('../site/js/ui/spotify-deck.js');
  assert.deepEqual(bandcampLinks(data), { profile: 'https://bandcamp.com/turnoposite', text: 'Check out more playlists and albums on my Bandcamp page!' });
  assert.equal(bandcampLinks({}), null);
  assert.equal(bandcampLinks({ bandcamp: { profile: 'javascript:alert(1)' } }), null);
  assert.equal(bandcampLinks({ bandcamp: { profile: 'https://bandcamp.com.evil.example/' } }), null);
  assert.equal(bandcampLinks({ bandcamp: { profile: 'https://some-label.bandcamp.com/' } }).profile, 'https://some-label.bandcamp.com/');
  const { bandcampSection } = await import('../site/js/pages/playlists.js');
  const html = bandcampSection({ bandcamp: { profile: 'https://bandcamp.com/x', text: '<img onerror=1>' } });
  assert.equal((html.match(/<img/g) || []).length, 1, 'one image, the logo; his words go on the page as text');
  assert.match(html, /&lt;img onerror=1&gt;/);
  assert.match(html, /src="assets\/bandcamp-logo\.png" alt="Bandcamp"/);
  assert.ok(fs.existsSync(path.join(ROOT, 'site/assets/bandcamp-logo.png')), 'the logo is in the site');
  assert.equal(bandcampSection({}), '');
  const { ONDES_LABEL } = await import('../site/js/labels.js');
  assert.equal(ONDES_LABEL, 'Ondes');
});

test('the Livre miroir opens on the introduction: one sentence to a paragraph, over two pages that come out even', () => {
  const { intro, texts } = JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/texts.json'), 'utf8'));
  const all = sentences(intro);
  assert.ok(all.length >= 3, `${all.length} sentences`);
  assert.equal(all.join(' '), intro.replace(/\s+/g, ' ').trim(), 'nothing lost, nothing added');
  const { left, right } = introPages(intro);
  assert.deepEqual([...left, ...right], all, 'in order');
  assert.ok(left.length >= 1 && right.length >= 1);
  const len = (xs) => xs.join(' ').length;
  // the cut is where the pages come out nearest: no other cut is better
  for (let i = 1; i < all.length; i++) {
    const gap = Math.abs(len(all.slice(0, i)) - len(all.slice(i)));
    assert.ok(Math.abs(len(left) - len(right)) <= gap + all.length, `cut at ${i}`);
  }
  assert.deepEqual(sentences('Un. Deux ! « Trois » ? Quatre… Cinq'), ['Un.', 'Deux !', '« Trois » ?', 'Quatre…', 'Cinq']);
  assert.deepEqual(introPages('Seule.'), { left: [], right: ['Seule.'] });
  assert.equal(texts.length, 6, 'six stones under the page');
});

test('the map table: a place for every map, and sheets of one paper size whatever the map\'s shape', () => {
  const view = JSON.parse(fs.readFileSync(path.join(ROOT, 'site/data/collections.json'), 'utf8'));
  const layers = view.university.maps.layers;
  assert.ok(layers.length <= SLOTS.length, `${layers.length} maps, ${SLOTS.length} places on the table`);
  for (const l of layers) {
    assert.ok(l.thumb && fs.existsSync(path.join(ROOT, l.thumb)), `${l.id}: its small copy is published`);
    assert.ok(fs.statSync(path.join(ROOT, l.thumb)).size < 100 * 1024, `${l.id}: the small copy stays small`);
  }
  // Every figure of the thesis on the table says what the thesis draws from it.
  for (const l of layers.filter((x) => /^Thesis/.test(x.source))) assert.ok(l.context.length > 80, `${l.id} has its context`);
  const area = (a) => sheetWidth(a) ** 2 / a;
  assert.ok(Math.abs(area(1) - area(2)) / area(1) < 0.01, 'a wide map is a wider sheet of the same area');
  assert.ok(sheetWidth(10) <= 26 && sheetWidth(0.1) >= 11, 'never a strip, never a stamp');
});

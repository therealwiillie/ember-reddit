// Checks for what a theme has of its own besides colours (Touches.kt, and "a theme's own
// touches" in ember.js), in the same headless browser and against the same stand-in for
// Reddit as run.js (which loads this file):
//
//   touches      every theme with touches: its arrows wherever there are arrows and in every
//                state, its background behind everything, and how well its signs read
//   touchesoff   themes without, and decorations switched off: no trace; nothing but plain
//                numbers and paths is let in
//   touchown     the one idea that belongs to a single theme (Touches.own): there, at work, and nowhere else
//   touchfeed    the same for the ideas that are at home in a feed
//
//   node tools/pagetest/run.js touches
const fs = require('fs');
const path = require('path');
const { thing } = require('./mock.js');

module.exports = ({ check, open, themes, SHOTS }) => {
  const own = themes.filter((t) => t.touches);
  const amoled = themes[0];
  const wait = (page, ms) => page.waitForTimeout(ms);
  const tests = {};

  /** Every arrow that can be seen: which way, voted or not, what it is drawn with, how large the place to tap is. */
  const arrows = (page) => page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const names = ['--arrow-up', '--arrow-up-on', '--arrow-down', '--arrow-down-on'];
    const pictures = {};
    for (const n of names) pictures[root.getPropertyValue(n).trim()] = pictures[root.getPropertyValue(n).trim()] || n;
    return [...document.querySelectorAll('.ember-arrow')].filter((n) => n.getBoundingClientRect().width).map((n) => {
      const s = getComputedStyle(n, '::before'), box = n.getBoundingClientRect(), votes = n.closest('.ember-votes');
      const up = n.classList.contains('up');
      const voted = votes.classList.contains(up ? 'likes' : 'dislikes');
      const picture = s.webkitMaskImage || s.maskImage;
      return { up, voted, drawn: pictures[picture] || picture.slice(0, 60), turn: s.transform, tap: Math.round(box.width) + 'x' + Math.round(box.height), size: parseFloat(s.width) };
    });
  });
  const right = (a) => a.drawn === (a.up ? '--arrow-up' : '--arrow-down') + (a.voted ? '-on' : '') && a.turn === 'none';

  // A score Reddit does not show yet, each with no vote, a vote up and a vote down of yours.
  const hiddenPosts = [['unvoted', ''], ['likes', 'upmod'], ['dislikes', 'downmod']].map(([vote, mod], i) => thing(901 + i, 'test', 'grace')
    .replace('midcol unvoted', 'midcol ' + vote)
    .replace(new RegExp('arrow ' + (vote === 'likes' ? 'up' : 'down') + '(?=")'), (a) => (mod ? 'arrow ' + mod : a))
    .replace(/<div class="score unvoted"[^>]*>[^<]*<\/div>/, `<div class="score ${vote}">&bull;</div>`)).join('');
  const hiddenComments = [null, true, false].map((likes, i) => ({ kind: 't1', data: { name: 't1_hid' + i, id: 'hid' + i, author: 'grace', body_html: '<div class="md"><p>A comment with its score hidden.</p></div>', score: 1, score_hidden: true, likes, saved: false, created_utc: Date.now() / 1000 - 300, replies: '' } }));

  const PLACES = [
    ['feed, Cards', {}, '/r/test/', '.ember-card'],
    ['feed, Compact', { set: { layout: 'compact' } }, '/r/test/', '.ember-card'],
    ['post', {}, '/r/test/comments/p1/title_1/', '.ember-c'],
    ['feed with hidden scores and your votes', { feedFirst: hiddenPosts }, '/r/test/', '.ember-card'],
    ['archived and locked post, scores hidden, voted up', { postIs: { archived: true, locked: true, hide_score: true, likes: true }, moreComments: hiddenComments }, '/r/test/comments/p1/title_1/', '.ember-c'],
    ['archived post, voted down', { postIs: { archived: true, likes: false } }, '/r/test/comments/p1/title_1/', '.ember-c'],
    ['profile', {}, '/user/alice/', '.ember-pc'],
    ['inbox', {}, '/message/inbox/', '.ember-pc'],
    ["Reddit's own feed", { noShell: /./ }, '/r/test/', '.ember-card'],
    ["Reddit's own post", { noShell: /./, noShellHtml: fs.readFileSync(path.join(__dirname, 'reddit-comments.html'), 'utf8') }, '/r/test/comments/p1/title_1/', '.thing.comment'],
    ["Reddit's own profile", { noShell: /^\/user/ }, '/user/alice/', '.ember-pc, .ember-card, .thing.comment']
  ];

  tests.touches = async (browser) => {
    for (const theme of own) {
      const name = theme.id;
      // One picture for each layer, besides the title bar's colour that runs into them.
      const allLayers = (picture) => ['glow', 'dots'].every((kind) => (picture.match(kind === 'glow' ? /radial-gradient\(/g : /url\("data:image\/svg/g) || []).length === theme.touches.ground.filter((l) => (l[0] === 'glow') === (kind === 'glow')).length);
      for (const [what, world, address, there] of PLACES) {
        const plain = Object.assign({}, theme, { touches: undefined });
        const [a, b] = await Promise.all([open(browser, theme, Object.assign({}, world), address), open(browser, plain, Object.assign({}, world), address)]);
        await Promise.all([a, b].map(({ page }) => page.waitForSelector(there, { timeout: 8000 }).then(() => wait(page, 250))));
        const mine = await arrows(a.page), usual = await arrows(b.page);
        if (theme.touches.up) {
          check(`${name}, ${what}: every arrow is the theme's own`, mine.length > 0 && mine.every(right), mine.filter((x) => !right(x)).slice(0, 3));
          check(`${name}, ${what}: as many arrows, each as easy to hit as ever`, JSON.stringify(mine.map((x) => x.tap)) === JSON.stringify(usual.map((x) => x.tap)), [mine.slice(0, 2), usual.slice(0, 2)]);
        }
        if (world.feedFirst || world.moreComments) {
          const votes = mine.filter((x) => x.voted).map((x) => (x.up ? 'up' : 'down')).sort().join(' ');
          check(`${name}, ${what}: the votes are there`, votes === (world.postIs ? 'down up up' : 'down up'), votes);
        }
        if (theme.touches.ground) {
          const ground = await a.page.evaluate(() => {
            const s = getComputedStyle(document.documentElement, '::before');
            const solid = [...document.querySelectorAll('.ember-card, .ember-c, .ember-pc, .thing.comment, #header')].filter((n) => n.offsetHeight && !/ember-unread/.test(n.className) && getComputedStyle(n).backgroundColor !== 'rgba(0, 0, 0, 0)').map((n) => n.className || n.id);
            return { fixed: s.position, high: parseFloat(s.height), picture: s.backgroundImage, solid: [...new Set(solid)].slice(0, 4), screen: innerHeight };
          });
          check(`${name}, ${what}: the background fills the screen and shows behind everything`, ground.fixed === 'fixed' && ground.high === ground.screen && allLayers(ground.picture) && !ground.solid.length, Object.assign(ground, { picture: ground.picture.slice(0, 200) }));
          // (What is blacked out takes two lines and not one.)
          const voids = theme.touches.own === 'censored' ? 30 * await a.page.evaluate(() => document.querySelectorAll('.ember-c-void').length) : 0;
          check(`${name}, ${what}: the page is no longer and no wider`, await a.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth) &&
            await a.page.evaluate(() => document.documentElement.scrollHeight) <= voids + await b.page.evaluate(() => document.documentElement.scrollHeight));
        }
        if (SHOTS) await a.page.screenshot({ path: `${SHOTS}/touches-${name}-${what.replace(/\W+/g, '-')}.png` });
        await Promise.all([a.context.close(), b.context.close()]);
      }

      // ---- voting: the shape changes, not only the colour, and back again
      const { context, page } = await open(browser, theme, { feedFirst: '' }, '/r/test/');
      await page.waitForSelector('.ember-card');
      const first = page.locator('.ember-card').first();
      const state = async () => (await arrows(page)).slice(0, 2).map((x) => x.drawn.replace('--arrow-', '')).join(' ');
      if (theme.touches.up) {
        check(`${name}: not voted`, await state() === 'up down', await state());
        await first.locator('.ember-arrow.up').tap(); await wait(page, 250);
        check(`${name}: voted up`, await state() === 'up-on down', await state());
        await first.locator('.ember-arrow.down').tap(); await wait(page, 250);
        check(`${name}: voted down`, await state() === 'up down-on', await state());
        await first.locator('.ember-arrow.down').tap(); await wait(page, 250);
        check(`${name}: vote taken back`, await state() === 'up down', await state());
      }

      // ---- nothing in the background moves: with everything in front of it out of sight,
      //      the screen is the same wherever the page is scrolled to
      if (theme.touches.ground) {
        const still = async (where, scroller) => {
          await page.evaluate(() => { const s = document.createElement('style'); s.id = 'bare'; s.textContent = '#siteTable,#header,.ember-post-over>*,#ember-foot,#ember-toast{opacity:0 !important}'; document.head.appendChild(s); });
          const at = async (y) => { await page.evaluate(([q, y]) => { (q ? document.querySelector(q) : document.scrollingElement).scrollTop = y; }, [scroller, y]); await wait(page, 120); return [(await page.screenshot()).toString('base64'), await page.evaluate((q) => (q ? document.querySelector(q) : document.scrollingElement).scrollTop, scroller)]; };
          const [top] = await at(0), [down, y] = await at(300);
          // (And there is something to see: without the theme's layers the screen is another.)
          await page.evaluate(() => { document.getElementById('bare').textContent += 'html{--ground:none !important}'; }); await wait(page, 120);
          const empty = (await page.screenshot()).toString('base64');
          await page.evaluate(() => document.getElementById('bare').remove());
          check(`${name}: the background can be seen, ${where}`, empty !== down);
          await at(0);
          // The title bar above and the strip below are one flat colour (--bg). Next to them the page is that
          // colour too, and the dots have not begun yet where the fade is still strong: they come up out of it.
          const edges = await page.evaluate(async ([png, bg]) => {
            const i = new Image(); i.src = 'data:image/png;base64,' + png; await i.decode();
            const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
            const d = g.getImageData(0, 0, i.width, i.height).data, want = [1, 3, 5].map((a) => parseInt(bg.slice(a, a + 2), 16));
            const off = (y) => { let most = 0; for (let x = 0; x < i.width; x++) for (let k = 0; k < 3; k++) most = Math.max(most, Math.abs(d[(y * i.width + x) * 4 + k] - want[k])); return most; };
            const rows = (from, to) => Math.max(...Array.from({ length: to - from }, (_, n) => off(from + n)));
            return { top: rows(0, 40), foot: rows(i.height - 12, i.height) };
          }, [down, theme.vars['--bg']]);
          // (No further off than a sixth of the way to the cards' colour, which the page becomes lower down.)
          const way = Math.max(3, Math.max(...[1, 3, 5].map((a) => Math.abs(parseInt(theme.vars['--bg'].slice(a, a + 2), 16) - parseInt(theme.vars['--card'].slice(a, a + 2), 16)))) / 6);
          check(`${name}: runs into the bars above and below without an edge, ${where}`, edges.top <= way && edges.foot <= way, [edges, way]);
          check(`${name}: the background stands still, ${where}`, top === down && y > 0, y);
          return top;
        };
        const behindFeed = await still('behind a feed', null);
        await page.locator('.ember-card .ember-title').first().tap();
        await page.waitForSelector('.ember-post-over .ember-c'); await wait(page, 400); await page.waitForFunction(() => !document.querySelector('.ember-through'));
        await page.evaluate(() => { const p = document.querySelector('.ember-post-over'); const d = document.createElement('div'); d.style.height = '1500px'; p.appendChild(d); });
        const behindPost = await still('behind a post over a feed', '.ember-post-over');
        check(`${name}: it is the same one behind both, so nothing jumps when a post opens`, behindFeed === behindPost);
        check(`${name}: the feed does not show through the post over it`, await page.evaluate(() => { const s = getComputedStyle(document.querySelector('.ember-post-over')); const c = s.backgroundColor.match(/[\d.]+/g); return c.length === 3 || Number(c[3]) === 1; }));
      }
      // ---- under the cover of a page of Reddit's own that is not drawn yet, the background is there already
      if (theme.touches.ground) {
        const covered = await page.evaluate(() => { const r = document.documentElement; r.classList.add('ember-wait'); const b = getComputedStyle(r, '::before'); const out = [getComputedStyle(document.body).visibility, b.visibility, b.opacity]; r.classList.remove('ember-wait'); return out.join(' '); });
        check(`${name}: the background shows while a page is still covered`, covered === 'hidden visible 1', covered);
      }
      await context.close();

      // ---- a subreddit without an icon as a chemical element: the same names as in TouchTest.kt
      if (theme.touches.elements) {
        const ELEMENT_OF = { patientgamers: 'Pa 91', photography: 'P 15', OLED: 'O 8', ostranauts: 'Os 76', todayilearned: 'Ta 73', ireland: 'Ir 77', memes: 'Mg 12', zelda: 'Zn 30', '3Dprinting': 'Dy 66', jokes: 'J null', QuantumComputing: 'Q null', xbox: 'Xe 54', dataisbeautiful: 'Ds 110' };
        const names = Object.keys(ELEMENT_OF);
        for (let i = 0; i < names.length; i += 5) {
          const search = await open(browser, theme, { searchNames: names.slice(i, i + 5) }, '/search?q=cats');
          await search.page.waitForSelector('.ember-match');
          const discs = () => search.page.evaluate(() => [...document.querySelectorAll('.ember-match')].map((m) => { const d = m.querySelector('.ember-match-icon'); return [m.querySelector('.ember-match-name').textContent, d.textContent + ' ' + d.getAttribute('data-number'), d.offsetWidth + 'x' + d.offsetHeight, d.classList.contains('ember-element')]; }));
          const seen = await discs();
          check(`${name}: elements for ${names.slice(i, i + 5).join(', ')}`, seen.length === Math.min(5, names.length - i) && seen.every((d) => d[1] === ELEMENT_OF[d[0].slice(2)] && d[2] === '30x30' && d[3]), seen);
          if (SHOTS) await search.page.screenshot({ path: `${SHOTS}/touches-${name}-elements-${i}.png` });
          await search.page.evaluate((t) => window.__ember.setTheme(t), amoled);
          check(`${name}: with another theme, letters again`, (await discs()).every((d) => d[1] === d[0][2].toUpperCase() + ' null' && !d[3]), await discs());
          await search.context.close();
        }
      }

      // ---- the signs themselves
      const look = await browser.newPage();
      const ink = (list, turned) => look.evaluate(async ([list, turned]) => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="96" height="96"><g${turned ? ' transform="rotate(180 12 12)"' : ''}>` + list.map(([d, w]) => `<path d="${d}" ${w ? `fill="none" stroke="#000" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"` : ''}/>`).join('') + '</g></svg>';
        const i = new Image(); i.src = 'data:image/svg+xml,' + encodeURIComponent(svg); await i.decode();
        const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
        const d = g.getImageData(0, 0, 96, 96).data, rows = []; let all = 0;
        for (let y = 0; y < 96; y++) { let l = 96, r = -1; for (let x = 0; x < 96; x++) { const a = d[(y * 96 + x) * 4 + 3]; all += a / 255; if (a > 127) { l = Math.min(l, x); r = x; } } rows.push(r < 0 ? 0 : r - l + 1); }
        const filled = rows.map((w, y) => (w ? y : -1)).filter((y) => y >= 0);
        const top = filled[0], bottom = filled[filled.length - 1], part = (a, b) => { const s = rows.slice(Math.round(top + (bottom - top) * a), Math.round(top + (bottom - top) * b) + 1); return s.reduce((x, y) => x + y, 0) / s.length; };
        return { ink: all, tall: bottom - top + 1, wide: Math.max(...rows), tip: part(0, 0.1), head: part(0.3, 0.6), foot: part(0.8, 1), lowTip: part(0.9, 1), lowHead: part(0.4, 0.7), highFoot: part(0, 0.2) };
      }, [list, turned]);
      const t = theme.touches;
      if (t.up) for (const state of ['off', 'on']) {
        const up = await ink(t.up[state]), down = await ink((t.down || t.up)[state], !t.down);
        // A point, then a wide head, then a narrow shaft: an arrow, whatever it is made of.
        // (Severance has the round buttons of a lift, with the arrow inside: looked at by eye.)
        if (name !== 'severance') check(`${name}: the upvote points up, ${state}`, up.tip < up.head * 0.45 && up.foot < up.head * 0.6, up);
        if (name !== 'severance') check(`${name}: the downvote points down, ${state}`, down.lowTip < down.lowHead * 0.45 && down.highFoot < down.lowHead * 0.6, down);
      }
      if (t.eye) {
        const open = await ink(t.eye.off), shut = await ink(t.eye.on);
        check(`${name}: the eye open and closed are told apart without their colour`, shut.ink < open.ink * 0.75, [open.ink, shut.ink]);
      }
      for (const what of ['up', 'down', 'favourite']) if (t[what]) {
        const off = await ink(t[what].off), on = await ink(t[what].on);
        check(`${name}, ${what}: filled and not filled are told apart without their colour`, on.ink > off.ink * 1.2, [on.ink, off.ink]);
        check(`${name}, ${what}: about as large as the plain sign`, Math.max(on.tall, on.wide) >= 70 && on.ink > 1500, on);
      }
      await look.close();
    }
  };

  tests.touchesoff = async (browser) => {
    const sample = { up: { off: [['M12 3L20 12L4 12Z', 1.8]], on: [['M12 3L20 12L4 12Z', 0]] }, ground: [['glow', '#112233', 50, 50, 60, 40, 10, 80], ['dots', '#102030', 'top right', 260, 400, 0, 11, 4, 50]] };
    const trace = (page) => page.evaluate(() => { const r = document.documentElement, s = getComputedStyle(r, null); return { marks: r.classList.contains('ember-marks'), ground: r.classList.contains('ember-ground'), before: getComputedStyle(document.documentElement, '::before').content, card: getComputedStyle(document.querySelector('.ember-card')).backgroundColor, text: document.getElementById('ember-theme').textContent, turn: getComputedStyle(document.querySelector('.ember-arrow.down'), '::before').transform, arrow: s.getPropertyValue('--ground') }; });
    const { context, page } = await open(browser, amoled, {}, '/r/test/');
    await page.waitForSelector('.ember-card'); await wait(page, 200);
    const bare = (x) => !x.marks && !x.ground && x.before === 'none' && !/arrow|ground/.test(x.text) && x.turn.startsWith('matrix(-1');
    const at = await trace(page);
    check('AMOLED: no trace of touches, and black', bare(at) && at.card === 'rgb(0, 0, 0)' && amoled.touches === undefined, at);
    const before = (await page.screenshot()).toString('base64');
    const set = (t) => page.evaluate((t) => window.__ember.setTheme(t), t);

    // ---- the dots: the same field as in TouchTest.kt, where the app's own screens draw it, with the same two numbers
    await set(Object.assign({}, amoled, { touches: { ground: [['dots', '#0D1B21', 'top right', 260, 409, 0, 10.8, 3.85, 75]] } }));
    const field = await page.evaluate(() => decodeURIComponent(/url\("data:image\/svg\+xml[^,]*,([^"]*)"\)/.exec(getComputedStyle(document.documentElement).getPropertyValue('--ground'))[1]));
    const radii = [...field.matchAll(/a([0-9.]+) /g)].map((m) => Number(m[1]) / 2);   // (two arcs to a dot)
    check('the pages draw the very dots the app draws in its menu', radii.length / 2 === 784 && Math.abs(radii.reduce((x, y) => x + y, 0) - 1406.95) < 1, [radii.length / 2, radii.reduce((x, y) => x + y, 0)]);
    // ---- and the lines of a tracker's screen
    await set(Object.assign({}, amoled, { touches: { ground: [['rings', '#16271D', 100, 7, 40, 100]] } }));
    const scope = await page.evaluate(() => decodeURIComponent(/url\("data:image\/svg\+xml[^,]*,([^"]*)"\)/.exec(getComputedStyle(document.documentElement).getPropertyValue('--ground'))[1]));
    const ends = [...scope.matchAll(/[ML](-?[0-9.]+) (-?[0-9.]+)/g)].map((m) => Math.abs(m[1] - 706) + Math.abs(m[2] - 706));
    const ringSum = ends.reduce((x, y) => x + y, 0);
    check('the pages draw the very lines the app draws in its menu', ends.length / 2 === 175 && (scope.match(/<circle/g) || []).length === 7 && Math.abs(ringSum - 178173.2) < 25, [ends.length / 2, ringSum]);
    await set(amoled); await wait(page, 150);

    // ---- on while the page is open, and off again: as if nothing had been
    await set(Object.assign({}, amoled, { touches: sample })); await wait(page, 150);
    const on = await trace(page);
    check('touches put on a page that is open', on.marks && on.ground && on.before !== 'none' && on.card === 'rgba(0, 0, 0, 0)' && on.turn === 'none', on);
    check('a downvote without an arrow of its own is the upvote on its head', /rotate\(180/.test(on.text), on.text.slice(0, 200));
    await set(amoled); await wait(page, 150);
    check('and taken off: the very same picture as before', bare(await trace(page)) && (await page.screenshot()).toString('base64') === before);

    // ---- nothing but plain numbers and simple paths gets in; the colours are put on all the same
    const bad = {
      'a path with other letters': { up: { off: [['M1 1"/><script>', 0]], on: [['M1 1L2 2', 0]] } },
      'a path with an address': { up: { off: [['url(https://example.com)', 0]], on: [['M1 1L2 2', 0]] } },
      'a width that is no number': { up: { off: [['M1 1L2 2', '1" onload="x']], on: [['M1 1L2 2', 0]] } },
      'half an arrow': { up: { off: [['M1 1L2 2', 0]] } },
      'a layer of another kind': { ground: [['url', '#112233', 1, 1, 1, 1, 1, 1]] },
      'a colour that is none': { ground: [['glow', 'red;}body{display:none', 1, 1, 1, 1, 1, 1]] },
      'numbers that are none': { ground: [['glow', '#112233', 1, 1, 'x', 1, 1, 1]] },
      'a corner that is none': { ground: [['dots', '#112233', 'middle', 100, 100, 0, 10, 3, 50]] },
      'a row with other letters': { ground: [['row', '#112233', 'M1 1"/><script>', 100, 100, 50]] },
      'a row without a width': { ground: [['row', '#112233', 'M0 9L5 0L9 9Z', 0, 100, 50]] },
      'a tile with a line that is no number': { ground: [['tile', '#112233', 'M0 9L5 0', 100, 100, 50, '1"/><script>']] },
      'an idea nobody had': { own: 'x{}body' },
      'rings without end': { ground: [['rings', '#112233', 100, 1e9, 40, 50]] },
      'a ring with other letters': { ground: [['rings', '#112233', '1"/><script>', 7, 40, 50]] },
      'dots without end': { ground: [['dots', '#112233', 'top left', 1000, 2000, 0, 0.001, 3, 50]] },
      'not a list': 'x', 'nothing': {}
    };
    for (const what in bad) {
      await set(amoled);
      const ok = await set(Object.assign({}, amoled, { touches: bad[what] }));
      const now = await page.evaluate(() => { const r = document.documentElement; return { marks: r.classList.contains('ember-marks'), text: document.getElementById('ember-theme').textContent, accent: getComputedStyle(r).getPropertyValue('--accent') }; });
      check(`touches with ${what}: left out, the colours are there`, ok === true && !now.marks && !/url\((?!"data:)|script|display|onload/.test(now.text) && !/ground:(?!none)\S/.test(now.text.replace('--ground:none', '')) && now.accent === amoled.vars['--accent'], now.text.slice(-160));
    }
    await context.close();
  };
  tests.touchown = async (browser) => {
    const POST = '/r/test/comments/p1/title_1/';
    const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/own-${name}.png` }); };
    const ideas = own.filter((t) => t.touches.own).map((t) => t.touches.own);
    check('no two themes share an idea', new Set(ideas).size === ideas.length, ideas);
    const look = (page, selector, pseudo) => page.evaluate(([q, p]) => { const n = document.querySelector(q); if (!n) return null; const s = getComputedStyle(n, p || undefined), b = n.getBoundingClientRect(); return { shown: s.display !== 'none' && b.width > 0, image: s.backgroundImage, back: s.backgroundColor, colour: s.color, edge: s.borderLeftColor, filter: s.filter, anim: s.animationName, wide: b.width, left: b.left, right: b.right, top: b.top, text: n.textContent }; }, [selector, pseudo]);
    // (Three themes at a time: each has a browser page of its own.)
    const only = (process.env.EMBER_ONLY || '').split(',').filter(Boolean), queue = [...own.filter((t) => t.touches.own), amoled].filter((t) => !only.length || only.includes(t.id));
    const talkIn = async (theme) => {
      const idea = theme.touches && theme.touches.own, is = (name) => idea === name, name = theme.id;
      // (Two more in the talk: carol again, whose comment nobody liked, and one that everybody did.)
      const said = (id, author, score) => ({ kind: 't1', data: { name: 't1_' + id, id, author, body_html: '<div class="md"><p>One more thing.</p></div>', score, likes: null, saved: false, created_utc: Date.now() / 1000 - 300, replies: '' } });
      const world = { postIs: { upvote_ratio: 0.87 }, moreComments: [said('low', 'carol', -12), said('high', 'heidi', 12000)], before: "window.__began = []; document.addEventListener('animationstart', (e) => window.__began.push(e.animationName), true);" };
      const { page, context } = await open(browser, theme, world, POST);
      await page.waitForSelector('.ember-c .ember-c', { timeout: 8000 }); await wait(page, 300);
      check(`${name}: the page knows its idea, and no other`, await page.evaluate(() => [...document.documentElement.classList].filter((c) => c.startsWith('ember-own-')).join()) === (idea ? 'ember-own-' + idea : ''));
      // ---- hearts
      const hearts = await look(page, '.ember-hearts');
      check(`${name}: hearts only in the theme that has them`, hearts.shown === is('hearts'), hearts);
      if (is('hearts')) {
        const full = await look(page, '.ember-hearts-full'), all = await look(page, '.ember-hearts-all');
        check(`${name}: 87 of 100 liked it, so that much of the hearts is full`, Math.abs(full.wide / all.wide - 0.87) < 0.01 && /87%/.test(hearts.text), [full.wide, all.wide, hearts.text]);
        for (const wide of [320, 412]) {
          await page.setViewportSize({ width: wide, height: 800 }); await wait(page, 150);
          const at = [await look(page, '.ember-ccount'), await look(page, '.ember-hearts'), await look(page, '.ember-sort')];
          check(`${name}, ${wide} wide: number, hearts and order side by side`, at[0].right <= at[1].left && at[1].right <= at[2].left && at[2].right <= wide, at.map((a) => [a.left, a.right]));
        }
      }
      // ---- what goes before a name, and what a score does to a comment
      const talk = await page.evaluate(() => [...document.querySelectorAll('.ember-c')].map((c) => {
        const head = c.querySelector('.ember-c-head'), arms = head.querySelector('.ember-arms'), number = head.querySelector('.ember-player'), score = head.querySelector('.ember-c-score');
        return { who: head.querySelector('.ember-c-author').textContent, arms: arms && arms.innerHTML, number: number && number.textContent, before: /svg/.test(getComputedStyle(head, '::before').backgroundImage), fire: /svg/.test(getComputedStyle(score, '::before').backgroundImage), shut: c.classList.contains('ember-c-shut'), score: score.textContent };
      }));
      const shields = talk.filter((c) => c.arms), carols = talk.filter((c) => c.who === 'carol');
      check(`${name}: everybody but the deleted has a shield in the theme that has them, and nobody elsewhere`, is('arms') ? shields.length === talk.length - 1 && !talk.find((c) => c.who === '[deleted]').arms : shields.length === 0, shields.length);
      if (is('arms')) check(`${name}: the same person has the same one, and others have others`, carols.length === 2 && carols[0].arms === carols[1].arms && new Set(shields.map((c) => c.arms)).size > 4);
      check(`${name}: numbers in the order they turn up, with 001 for the one who posted, only in the theme that has them`, talk.map((c) => c.number || '-').join(' ') === (is('player') ? '002 003 001 - 004 005 006 002 007' : '- - - - - - - - -'), talk.map((c) => c.who + ' ' + c.number));
      check(`${name}: ice on a comment below zero, and a box on one that is folded, each in its own theme`, talk.every((c) => c.before === ((is('arms') && c.score[0] === '-') || (is('box') && c.shut))) && talk.some((c) => c.shut) && talk.some((c) => c.score[0] === '-'), talk.map((c) => [c.who, c.score, c.shut, c.before]));
      check(`${name}: fire behind a score over nine thousand, only in the theme that has it`, talk.every((c) => c.fire === (is('power') && c.who === 'heidi')), talk.map((c) => [c.who, c.fire]));
      check(`${name}: what was folded from the start has not been seen to move`, await page.evaluate(() => !window.__began.some((n) => /^ember-(drop|lift|jump|race|spread|splash|widen|through)/.test(n))));
      // ---- dots beside the replies
      const rail = await look(page, '.ember-c .ember-c');
      check(`${name}: dots beside replies only in the theme that has them`, /radial/.test(rail.image) === is('trail') && (rail.edge === 'rgba(0, 0, 0, 0)') === is('trail'), rail);
      await shot(page, name + '-1-post');
      // ---- the box for a comment
      const bar = await look(page, '.ember-addbar');
      check(`${name}: a blackboard only in the theme that has one`, /linear/.test(bar.image) === is('blackboard'), bar);
      await page.click('.ember-addbar'); await page.waitForSelector('.ember-editor textarea'); await page.fill('.ember-editor textarea', 'I will not reply to my own comment.\nI will not reply to my own comment.'); await wait(page, 250);
      const box = await look(page, '.ember-editor textarea');
      check(`${name}: and what you write is in chalk there`, (box.colour === 'rgb(246, 243, 230)' && box.back === 'rgb(34, 72, 58)') === is('blackboard'), box);
      await shot(page, name + '-2-writing');
      // ---- what was removed
      const gone = await look(page, '.ember-c-void > .ember-c-body', '::before'), stamp = await look(page, '.ember-c-void > .ember-c-body');
      check(`${name}: what was removed is blacked out only in the theme that does so, and still says so`, /linear/.test(gone.image) === is('censored') && /\[removed\]/.test(stamp.text), [gone, stamp.text]);
      // ---- a spoiler
      const hidden = await look(page, '.ember-post .md-spoiler-text');
      check(`${name}: a curtain before a spoiler only in the theme that has one`, /repeating/.test(hidden.image) === is('curtain') && hidden.colour === 'rgba(0, 0, 0, 0)', hidden);
      await shot(page, name + '-2-spoiler');
      await page.evaluate(() => { window.__part = []; document.addEventListener('animationstart', (e) => window.__part.push(e.animationName), true); });
      await page.click('.ember-post .md-spoiler-text'); await wait(page, 350); if (is('curtain')) await shot(page, name + '-2-parting'); await wait(page, 1000);
      const open2 = await look(page, '.ember-post .md-spoiler-text'), parted = await page.evaluate(() => window.__part);
      check(`${name}: a tap shows the words, and the curtain parts where there is one`, open2.colour !== 'rgba(0, 0, 0, 0)' && parted.includes('ember-part') === is('curtain'), [open2.colour, parted]);
      // ---- a vote
      await page.evaluate(() => { window.__lit = []; document.addEventListener('animationstart', (e) => window.__lit.push(e.animationName), true); });
      await page.click('.ember-post-over .ember-arrow.up, .ember-arrow.up'); await wait(page, 500);
      const voted = await page.evaluate(() => { const n = document.querySelector('.ember-votes.likes .ember-arrow.up'); return n && { filter: getComputedStyle(n).filter, lit: window.__lit }; });
      const splash = await page.evaluate(() => { const ink = (n) => { const s = getComputedStyle(n, '::after'); return /svg/.test(s.webkitMaskImage || s.maskImage) && s.display !== 'none'; }; const v = document.querySelector('.ember-votes.likes'), light = document.querySelector('.ember-racer svg'), b = light && light.getBoundingClientRect(), row = v.closest('.ember-actions').getBoundingClientRect(); return { on: ink(v.querySelector('.ember-arrow.up')), off: ink(v.querySelector('.ember-arrow.down')), light: b && [b.left, b.right, b.bottom, row.bottom], rings: document.querySelectorAll('.ember-ripple').length }; });
      check(`${name}: ink where you voted and not where you did not, only in the theme that has it`, splash.on === is('ink') && !splash.off, splash);
      check(`${name}: a light runs round what you voted on, inside the screen, only in the theme that has it`, is('circuit') ? splash.light && splash.light[0] >= 0 && splash.light[1] <= 412 && Math.abs(splash.light[2] - splash.light[3]) < 2 : !splash.light, splash);
      check(`${name}: rings of light from the button, only in the theme that has them`, splash.rings === (is('touch') ? 1 : 0), splash);
      check(`${name}: a vote lights up only in the theme with neon`, !!voted && voted.lit.includes('ember-tube') === is('neon') && /drop-shadow/.test(voted.filter) === is('neon'), voted);
      await wait(page, 900); await shot(page, name + '-3-voted');
      // ---- folding
      await page.evaluate(() => { const c = [...document.querySelectorAll('.ember-c')].find((n) => n.querySelector('.ember-c')); c.querySelector('.ember-c-end').click(); }); await wait(page, 250);
      const fold = await page.evaluate(() => ({ lit: window.__lit, shut: !!document.querySelector('.ember-c-shut') }));
      check(`${name}: folding eats the dots only in the theme that has them`, fold.shut && fold.lit.includes('ember-eat') === is('trail'), fold);
      await shot(page, name + '-4-folding'); await wait(page, 1000);
      const shutBox = await look(page, '.ember-c-shut > .ember-c-head', '::before');
      check(`${name}: a box drops over what you fold, only in the theme that has one`, /svg/.test(shutBox.image) === is('box') && fold.lit.includes('ember-drop') === is('box'), [shutBox.image.slice(0, 40), fold.lit]);
      if (is('player')) check(`${name}: whoever you fold is crossed out`, await page.evaluate(() => /line-through/.test(getComputedStyle(document.querySelector('.ember-c-shut .ember-player')).textDecorationLine) && !/line-through/.test(getComputedStyle(document.querySelector('.ember-c:not(.ember-c-shut) > .ember-c-head .ember-player')).textDecorationLine)));
      await page.evaluate(() => document.querySelector('.ember-c-shut > .ember-c-head').click()); await wait(page, 250); await shot(page, name + '-4-opening');
      check(`${name}: and is lifted off again`, await page.evaluate(() => window.__lit.includes('ember-lift')) === is('box'));
      await page.click('.ember-c-body p'); await wait(page, 150);
      check(`${name}: words light nothing up`, await page.evaluate(() => !document.querySelector('.ember-ripple'))); await wait(page, 700);
      check(`${name}: nothing is left moving`, (await page.evaluate(() => [...document.querySelectorAll('.ember-eaten, .ember-lit, .ember-racer, .ember-ripple, .ember-c-boxed, .ember-c-lifted')].map((n) => n.className))).join() === '', await page.evaluate(() => [...document.querySelectorAll('.ember-eaten, .ember-lit, .ember-racer, .ember-ripple, .ember-c-boxed, .ember-c-lifted')].map((n) => n.className)));
      // ---- waiting
      await page.evaluate(() => { const d = document.createElement('div'); d.className = 'ember-more ember-more-busy'; d.id = 'turn'; d.innerHTML = '<div class="ember-spin"></div>'; document.querySelector('.ember-tools, .ember-ctools').after(d); });
      const turn = await look(page, '#turn .ember-spin'), tree = await look(page, '#turn .ember-spin', '::after');
      check(`${name}: an acorn grows only in the theme that has one`, (turn.anim === 'none' && tree.anim === 'ember-sprout') === is('sprout') && (turn.anim === 'ember-turn') === !(is('sprout') || is('tracker') || is('ring')), [turn.anim, tree.anim]);
      const still = await look(page, '#turn .ember-spin', '::before');
      check(`${name}: a tracker sweeps only in the theme that has one`, (still.anim === 'ember-turn' && tree.anim === 'ember-closer') === is('tracker'), [still.anim, tree.anim]);
      check(`${name}: a black hole only in the theme that has one`, (turn.wide === 92) === is('ring'), turn);
      if ((is('sprout') || is('tracker') || is('ring')) && SHOTS) for (const ms of [500, 900, 1300, 1900]) {
        await page.evaluate((ms) => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = ms; }), ms);
        await page.locator('#turn').screenshot({ path: `${SHOTS}/own-${name}-5-${ms}.png` });
      }
      await context.close();
    };
    await Promise.all([1, 2, 3].map(async () => { while (queue.length) await talkIn(queue.shift()); }));
  };

  tests.touchfeed = async (browser) => {
    const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/own-${name}.png` }); };
    const look = (page, selector, pseudo) => page.evaluate(([q, p]) => { const n = document.querySelector(q); if (!n) return null; const s = getComputedStyle(n, p || undefined), b = n.getBoundingClientRect(); return { image: s.backgroundImage, filter: s.filter, wide: b.width, left: b.left }; }, [selector, pseudo]);
    // ---- thumbnails in four greens or with nothing but red, scores on fire, the house that flies to the top, and the portal
    for (const theme of [...own.filter((t) => ['four', 'house', 'red', 'power', 'portal'].includes(t.touches.own)), amoled]) {
      const idea = theme.touches && theme.touches.own, life = require('./lifelike.js');
      const context = await browser.newContext({ viewport: { width: 412, height: 760 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      await require('./mock.js').serve(context, life.world()); await life.pictures(context); await context.addInitScript(require('./mock.js').script(theme));
      const page = await context.newPage(); await page.goto('https://old.reddit.com/r/all/'); await page.waitForSelector('.ember-thumb img'); await wait(page, 500);
      const thumb = await look(page, '.ember-thumb img'), box = await page.locator('.ember-thumb').first().boundingBox();
      const colours = await page.evaluate(async (png) => { const i = new Image(); i.src = 'data:image/png;base64,' + png; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, i.width, i.height).data, all = {}; for (let k = 0; k < d.length; k += 4) { const n = d[k] + ',' + d[k + 1] + ',' + d[k + 2]; all[n] = (all[n] || 0) + 1; } return Object.entries(all).filter((e) => e[1] > d.length / 400).map((e) => e[0].split(',').map(Number)); }, (await page.screenshot({ clip: { x: box.x + 10, y: box.y + 10, width: 40, height: 50 } })).toString('base64'));
      check(`${theme.id}: thumbnails are green only in the theme that has them so`, /ember-four/.test(thumb.filter) === (idea === 'four') && (idea !== 'four' || (colours.length > 0 && colours.length <= 4 && colours.every((c) => c[1] >= c[0] && c[1] > c[2]))), [thumb.filter, colours]);
      check(`${theme.id}: nothing but red is left of a thumbnail's colours, only in the theme that has them so`, /ember-red/.test(thumb.filter) === (idea === 'red') && (idea !== 'red' || (colours.length > 0 && colours.every((c) => Math.max(...c) - Math.min(...c) < 9 || (c[0] > c[1] && c[0] > c[2])))), [thumb.filter, colours]);
      const fire = await page.evaluate(() => [...document.querySelectorAll('.ember-feed-card .ember-score')].map((n) => [n.textContent, /svg/.test(getComputedStyle(n, '::before').backgroundImage)]));
      check(`${theme.id}: fire behind every score over nine thousand, only in the theme that has it`, fire.some((f) => parseFloat(f[0]) > 9 && /k/.test(f[0])) && fire.every((f) => f[1] === (idea === 'power' && /k/.test(f[0]) && parseFloat(f[0]) > 9)), fire);
      await page.evaluate(() => window.scrollTo(0, 600)); await wait(page, 300);
      const sign = await look(page, '.ember-top-sign'), tab = await look(page, '#ember-totop');
      check(`${theme.id}: a house for back to top only in the theme that has one, no wider than the tab`, /svg/.test(sign.image) === (idea === 'house') && sign.wide <= tab.wide && sign.left >= tab.left, [sign.wide, sign.left, tab.left]);
      await shot(page, theme.id + '-7-feed');
      // (A tap above the tab, on the balloons, is the page's.)
      const over = await page.evaluate(() => { const b = document.getElementById('ember-totop').getBoundingClientRect(); return !document.elementFromPoint(b.left + 19, b.top - 8).closest('#ember-foot'); });
      check(`${theme.id}: what is above the tab belongs to the page`, over);
      await page.locator('#ember-totop').tap(); await wait(page, 650); await shot(page, theme.id + '-7-flying');
      check(`${theme.id}: a tap goes to the top, and the house flies`, await page.evaluate(() => getComputedStyle(document.querySelector('.ember-top-sign')).animationName) === (idea === 'house' ? 'ember-fly' : 'none'));
      await wait(page, 1200);
      check(`${theme.id}: at the top, and the tab is back`, await page.evaluate(() => window.scrollY < 2 && !document.querySelector('.ember-flying')));
      const through = () => page.evaluate(() => { const p = document.querySelector('.ember-post-over'); return { ring: !!document.querySelector('.ember-portal'), cut: !!p && getComputedStyle(p).clipPath !== 'none', open: !!p }; });
      await page.locator('.ember-card .ember-title').first().tap(); await page.waitForSelector('.ember-post-over'); const opening = await through(); await wait(page, 850); const opened = await through();
      check(`${theme.id}: a post opens through a ring only in the theme that has one`, opening.ring === (idea === 'portal') && opening.cut === (idea === 'portal'), opening);
      check(`${theme.id}: and then it is a page like any other`, opened.open && !opened.ring && !opened.cut, opened);
      await context.close();
    }
    // ---- the sky that follows the clock: the app sends the layers of the hour, and the page shows them without being loaded again
    for (const theme of own.filter((t) => t.touches.own === 'sky')) {
      const { page, context } = await open(browser, theme, {}, '/r/test/'), seen = [];
      await page.waitForSelector('.ember-card');
      for (const hour of [3, 6, 12, 19, 22]) {
        await page.evaluate((t) => window.__ember.setTheme(t), { id: theme.id, light: theme.light, vars: theme.vars, touches: Object.assign({}, theme.touches, { ground: theme.touches.at(hour) }) }); await wait(page, 200);
        seen.push(await page.evaluate(() => getComputedStyle(document.documentElement, '::before').backgroundImage)); await shot(page, `${theme.id}-8-${hour}`);
      }
      check(`${theme.id}: four skies, and the one of the evening is there until morning`, new Set(seen).size === 4 && seen[0] === seen[4], seen.map((x) => x.length));
      await context.close();
    }
    // ---- what comes once with a post in a feed: no line moves, and the words are there all along
    const before = "window.__came = { code: 0, digit: 0, covers: [] }; new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach((n) => { if (!n.classList) return; if (n.classList.contains('ember-code')) { window.__came.code++; window.__came.covers.push(n.textContent); } if (n.classList.contains('ember-digit')) window.__came.digit++; }))).observe(document, { childList: true, subtree: true });";
    for (const theme of [...own.filter((t) => ['code', 'numbers'].includes(t.touches.own)), amoled]) for (const layout of ['cards', 'compact']) {
      const idea = theme.touches && theme.touches.own, what = `${theme.id}, ${layout}`;
      const { page, context } = await open(browser, theme, { set: { layout }, before, feedSize: 30 }, '/r/test/');
      await page.waitForSelector('.ember-card .ember-title');
      const state = () => page.evaluate(() => ({ came: window.__came.code, digits: window.__came.digit, covers: document.querySelectorAll('.ember-code, .ember-digit').length, tall: [...document.querySelectorAll('.ember-feed-card')].map((c) => c.offsetHeight).join(), words: [...document.querySelectorAll('.ember-title, .ember-score, .ember-comments')].map((n) => n.textContent).join('|'), seen: getComputedStyle(document.querySelector('.ember-title')).color }));
      await wait(page, 2100); const first = await state();
      await page.evaluate(() => window.scrollTo(0, 700)); await wait(page, 130); await shot(page, theme.id + '-6-' + layout); const now = await state(); await wait(page, 2100); const late = await state();
      check(`${what}: posts arrive in the theme's own way, and in no other theme`, (late.came > first.came && first.came > 0) === (idea === 'code') && (late.digits > first.digits && first.digits > 0) === (idea === 'numbers') && (now.covers > 0) === !!idea, [first.came, late.came, first.digits, late.digits, now.covers]);
      check(`${what}: then they are words like any other, and nothing moved`, late.covers === 0 && late.seen !== 'rgba(0, 0, 0, 0)' && late.tall.startsWith(now.tall) && now.tall.startsWith(first.tall) && late.words.startsWith(now.words), [now.tall, late.tall]);
      await page.evaluate(() => window.scrollTo(0, 0)); await wait(page, 200);
      check(`${what}: once for each post`, (await state()).covers === 0);
      await context.close();
    }
  };
  return tests;
};

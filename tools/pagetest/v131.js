// Checks for Ember 1.31, in the same headless browser and against the same stand-in for
// Reddit as run.js (which loads this file):
//
//   side        the button that switches the thumbnails to the other side: how it looks, the
//               hold, what it must not do, where it is, and that switching loads nothing
//   sidefit     the tabs at the foot: no tab ever lies over a button of a row, and nothing on the
//               page moves for them, in both layouts, on both sides, at four widths; nothing
//               stays behind them at the end of a page
//   readask     what you have read, for good: a page asks the app only about the posts it
//               draws, and how long the list is makes no difference to it
//   hideread    the eye: read posts left out of feeds and brought back, without anything
//               vanishing, moving or loading
//   hideback    the eye with posts opened over a feed, steps Back, the menu, newer copies of
//               a feed, a limit that was reached, and an app that answers late or not at all
//   hidereadload   the same with the limits on loading, with the list of hidden
//               subreddits, on Reddit's own pages, and where it must do nothing
//
//   node tools/pagetest/run.js side
//
// The app's part is played by readapp.js. Its own checks are in tools/hosttest.
const { comment, redditPage } = require('./mock.js');
const { APP, KEY } = require('./readapp.js');

module.exports = ({ check, open, css, notes, themes, strayColours, SHOTS }) => {
  const theme = themes[0];
  const light = themes.find((t) => t.light) || theme;
  const tests = {};
  const wait = (page, ms) => page.waitForTimeout(ms);

  // ------------------------------------------------------------------ the feeds

  /** A post as Reddit's feed page writes it. `o.pic` gives it a thumbnail's worth of link. */
  function post(id, extra) {
    const o = Object.assign({ sub: 'test', url: 'https://example.com/' + id, title: 'Post ' + id + ' with a title that is long enough to wrap around once', author: 'alice', score: 88800, count: 88800 }, extra);
    const own = `/r/${o.sub}/comments/${id}/a_title/`;
    const url = o.self ? own : o.url;
    const domain = o.self ? 'self.' + o.sub : new URL(url).hostname.replace(/^www\./, '');
    const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    return `<div class="thing id-t3_${id} link ${o.self ? 'self' : ''} ${o.pinned ? 'stickied' : ''}" data-fullname="t3_${id}" data-author="${o.author}" data-subreddit="${o.sub}" data-permalink="${own}" data-url="${esc(url)}" data-domain="${domain}" data-timestamp="${Date.now() - 3600000}" data-comments-count="${o.count}" data-score="${o.score}">
      <div class="midcol unvoted"><div class="arrow up"></div><div class="score unvoted" title="${o.score}">${o.score}</div><div class="arrow down"></div></div>
      <div class="entry unvoted"><div class="top-matter"><p class="title"><a class="title" href="${esc(url)}">${o.title}</a></p><p class="tagline">submitted by <a class="author" href="/user/${o.author}">${o.author}</a>${o.pinned ? ' <span class="stickied-tagline">announcement</span>' : ''}</p>
      <ul class="flat-list buttons"><li class="first"><a class="comments" href="${own}">${o.count} comments</a></li></ul></div></div><div class="child"></div><div class="clearleft"></div></div>`;
  }
  const feed = (posts, next) => redditPage('listing-page', `<div id="siteTable" class="sitetable linklisting">${posts.join('')}${next ? `<div class="nav-buttons"><span class="nextprev">view more: <a href="https://old.reddit.com${next}" rel="nofollow next">next</a></span></div>` : ''}</div>`);
  const many = (from, n, each) => Array.from({ length: n }, (_, i) => post('p' + (from + i), each ? each(from + i) : {}));
  /** Pages of 25, `count` of them, each post as each(number) says. */
  const paged = (count, each) => (url) => {
    const n = parseInt((/^t3_page(\d+)$/.exec(url.searchParams.get('after') || '') || [0, '1'])[1], 10);
    return feed(many((n - 1) * 25 + 1, 25, each), n < count ? `${url.pathname}?count=${n * 25}&after=t3_page${n + 1}` : '');
  };
  const feeds = (world) => world.log.filter((l) => /^GET \/(r\/[a-z]+\/)?(\?|$)/.test(l));
  const ready = async (page) => { await page.waitForSelector('.ember-card', { state: 'attached' }); await wait(page, 300); };
  const push = (page, set) => page.evaluate((set) => { window.__emberSet = set; return window.__ember.setOptions(set); }, set);
  const names = (page) => page.evaluate(() => [...document.querySelectorAll('#siteTable > .ember-card')].filter((c) => c.offsetHeight > 0).map((c) => c.getAttribute('data-fullname').slice(3)));
  const line = (page) => page.evaluate(() => { const l = document.querySelector('.ember-hid-line'); return l ? l.firstChild.textContent : ''; });
  const ways = (page) => page.evaluate(() => [...document.querySelectorAll('.ember-hid-line .ember-retry')].map((b) => b.textContent).join());
  const topOf = (page, id) => page.evaluate((id) => { const c = document.querySelector(`[data-fullname="t3_${id}"]`); return c && c.offsetHeight ? Math.round(c.getBoundingClientRect().top) : null; }, id);
  const goTo = (page, id, at) => page.evaluate(([id, at]) => { const c = document.querySelector(`[data-fullname="t3_${id}"]`); window.scrollTo(0, c.getBoundingClientRect().top + scrollY - at); }, [id, at]);
  const noOutside = (context) => context.route(/^https?:\/\/((www\.)?example\.com|other\.example)\//, (route) => route.fulfill({ status: 204, body: '' }));

  /** Fingers as the phone sends them. */
  async function finger(context, page) {
    const cdp = await context.newCDPSession(page);
    const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ x: p[0], y: p[1], id: i })) });
    return { down: (x, y) => send('touchStart', [[x, y]]), two: (a, b) => send('touchStart', [a, b]), move: (x, y) => send('touchMove', [[x, y]]), up: () => send('touchEnd', []), cancel: () => send('touchCancel', []) };
  }

  const tab = (page, id) => page.evaluate((id) => {
    const e = document.getElementById(id);
    if (!e) return null;
    const b = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return { on: s.visibility === 'visible', left: Math.round(b.left), right: Math.round(innerWidth - b.right), bottom: Math.round(innerHeight - b.bottom), w: Math.round(b.width), h: Math.round(b.height), name: e.getAttribute('aria-label') };
  }, id);
  const sides = (page) => page.evaluate(() => {
    const out = new Set();
    document.querySelectorAll('.ember-card').forEach((card) => {
      const thumb = card.querySelector('.ember-thumb');
      const title = card.querySelector('.ember-title');
      if (!thumb || !card.offsetHeight) return;
      out.add(thumb.getBoundingClientRect().right <= title.getBoundingClientRect().left + 1 ? 'left' : thumb.getBoundingClientRect().left >= title.getBoundingClientRect().right - 1 ? 'right' : 'over');
    });
    return [...out].join();
  });

  // ------------------------------------------------------------------- side

  tests.side = async (browser) => {
    for (const layout of ['cards', 'compact']) {
      const world = { set: { layout }, feedHtml: paged(2, (i) => (i % 4 === 0 ? { self: true } : {})) };
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await ready(page);
      const touch = await finger(context, page);
      const label = layout + ': ';

      // ---- at first: thumbnails right, the switch on the left, back to top on the right
      let now = await tab(page, 'ember-side');
      check(label + 'the switch is there from the first posts on, in the left corner', now && now.on && now.left === 0 && now.bottom === 0, now);
      check('...small', now.w === 38 && now.h === 36, now);
      check('...and says what it does to a screen reader', now.name === 'Thumbnails are on the right. Hold to move them to the left', now.name);
      check(label + 'thumbnails are on the right', await sides(page) === 'right', await sides(page));
      const top0 = await tab(page, 'ember-totop');
      check('...and "back to top" is in the other corner, at the top of a feed too', top0 && top0.on && top0.right === 0 && top0.bottom === 0, top0);

      await page.evaluate(() => window.dispatchEvent(new Event('touchmove')));
      await goTo(page, 'p19', 150);
      await wait(page, 500);
      let up = await tab(page, 'ember-totop');
      const rest = await topOf(page, 'p19');       // (in Compact the page may end before it can get to 150)
      check(label + 'scrolled down: it is just as it was', JSON.stringify(up) === JSON.stringify(top0), up);

      // ---- a quick tap: only a hint
      const at = async () => { const r = await page.evaluate(() => { const b = document.getElementById('ember-side').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }); return r; };
      let [x, y] = await at();
      await page.evaluate(() => { window.__notes.length = 0; });
      const asked = world.log.length;
      await touch.down(x, y);
      await wait(page, 60);
      await touch.up();
      await wait(page, 200);
      check(label + 'a quick tap switches nothing', await sides(page) === 'right' && (await notes(page, 'thumbs')).length === 0 && (await notes(page, 'held')).length === 0);
      const hint = await page.evaluate(() => { const h = document.getElementById('ember-side-hint'); if (!h) return null; const b = h.getBoundingClientRect(); const s = document.getElementById('ember-side').getBoundingClientRect(); return { text: h.textContent, on: getComputedStyle(h).opacity, above: b.bottom <= s.top, inside: b.left >= 0 && b.right <= innerWidth, through: getComputedStyle(h).pointerEvents }; });
      check('...and shows a small hint above it', hint && hint.text === 'Hold to switch sides' && hint.on === '1' && hint.above && hint.inside && hint.through === 'none', hint);
      await page.screenshot({ path: `${SHOTS}/side-hint-${layout}.png` });
      await wait(page, 2000);
      check('...which goes away by itself', await page.evaluate(() => getComputedStyle(document.getElementById('ember-side-hint')).opacity) === '0');

      // ---- let go too soon, moved, a second finger, taken over by the phone: nothing
      for (const [what, go] of [
        ['let go after 250 ms', async () => { await touch.down(x, y); await wait(page, 250); await touch.up(); }],
        ['a finger that moves off', async () => { await touch.down(x, y); await wait(page, 100); await touch.move(x + 30, y - 30); await wait(page, 500); await touch.up(); }],
        ['a second finger', async () => { await touch.down(x, y); await wait(page, 100); await touch.two([x, y], [300, 400]); await wait(page, 500); await touch.up(); }],
        ['taken over by the phone', async () => { await touch.down(x, y); await wait(page, 100); await touch.cancel(); await wait(page, 500); }]
      ]) {
        await go();
        await wait(page, 60);
        check(label + what + ': nothing switches', await sides(page) === 'right' && (await notes(page, 'thumbs')).length === 0 && (await notes(page, 'held')).length === 0 && !(await page.evaluate(() => document.getElementById('ember-side').classList.contains('ember-holding'))), await notes(page, 'thumbs'));
      }
      check('...and none of it scrolled, opened or asked for anything', await topOf(page, 'p19') === rest && await page.locator('.ember-post, .ember-sheet').count() === 0 && world.log.length === asked, [await topOf(page, 'p19'), world.log.slice(asked)]);

      // ---- the hold
      const filled = () => page.evaluate(() => { const m = /inset\(0(?:px|%)? ([\d.]+)(?:px|%)?/.exec(getComputedStyle(document.querySelector('.ember-side-fill')).clipPath); return m ? parseFloat(m[1]) : /inset\(0(?:px|%)?\)/.test(getComputedStyle(document.querySelector('.ember-side-fill')).clipPath) ? 0 : -1; });
      const before = await page.evaluate(() => [scrollY, location.href, history.length]);
      check(label + 'the button is empty until it is held', await filled() === 100, await filled());
      const began = Date.now();
      await touch.down(x, y);
      await wait(page, 150);
      const part = await filled();
      await page.screenshot({ path: `${SHOTS}/side-holding-${layout}.png` });
      await page.waitForFunction(() => document.documentElement.classList.contains('ember-left'));
      const took = Date.now() - began;
      check('...fills up while it is held', part < 90, part);
      check('...and switches after about a third of a second, well under half', took >= 340, took);
      const told = await notes(page, 'thumbs');
      check('...tells the app, once, which keeps it', told.length === 1 && told[0].left === true && Object.keys(told[0]).sort().join() === 'left,t', told);
      check('...with one short buzz', (await notes(page, 'held')).length === 1);
      await wait(page, 700);
      check('...once, however long it is held', (await notes(page, 'thumbs')).length === 1 && await sides(page) === 'left', [await notes(page, 'thumbs'), await sides(page)]);
      await touch.up();
      await wait(page, 400);
      check('...and lifting the finger does nothing more', (await notes(page, 'thumbs')).length === 1 && await page.locator('.ember-post').count() === 0 && (await notes(page, 'view')).length === 0);
      now = await tab(page, 'ember-side');
      up = await tab(page, 'ember-totop');
      check(label + 'switched: thumbnails and "back to top" left, the switch right', now.on && now.right === 0 && up.on && up.left === 0, [now, up]);
      check('...and it says so to a screen reader', now.name === 'Thumbnails are on the left. Hold to move them to the right', now.name);
      const after = await page.evaluate(() => [scrollY, location.href, history.length]);
      check('...the post you were at has not moved', Math.abs(await topOf(page, 'p19') - rest) <= 1, await topOf(page, 'p19'));
      check('...nor has the address, and nothing was loaded', before[1] === after[1] && before[2] === after[2] && world.log.length === asked, world.log.slice(asked));
      check('...no stray colours', Object.keys(await strayColours(page, theme)).length === 0, await strayColours(page, theme));
      await page.screenshot({ path: `${SHOTS}/side-left-${layout}.png` });

      // ---- everything else in a card still works there
      await page.evaluate(() => { window.__notes.length = 0; });
      await page.locator('[data-fullname="t3_p19"] .ember-arrow.up').tap();
      await page.waitForFunction(() => document.querySelector('[data-fullname="t3_p19"] .ember-votes.likes'));
      check(label + 'on the left, a vote works', world.log.some((l) => l === 'POST /api/vote'));
      await page.locator('[data-fullname="t3_p19"] .ember-share').tap();
      check('...and Share', (await notes(page, 'share')).length === 1);
      await page.locator('#ember-totop').tap();
      await page.waitForFunction(() => scrollY === 0, null, { timeout: 5000 });
      check('..."back to top" goes to the top from its new corner', true);

      // ---- and back again
      [x, y] = await at();
      await touch.down(x, y);
      await page.waitForFunction(() => !document.documentElement.classList.contains('ember-left'));
      await touch.up();
      check(label + 'held again: back to the right', await sides(page) === 'right' && (await notes(page, 'thumbs')).map((n) => n.left).join() === 'false', await notes(page, 'thumbs'));
      await wait(page, 400);

      // ---- a screen reader's click, which has no finger behind it
      await wait(page, 800);
      await page.evaluate(() => document.getElementById('ember-side').click());
      check('a click with no finger (a screen reader) switches', await sides(page) === 'left');
      // The app says it is the other way (the setup file was brought in, or another page switched).
      await push(page, { layout });
      check('told by the app: the page follows', await sides(page) === 'right' && (await tab(page, 'ember-side')).left === 0, await sides(page));
      await context.close();
    }

    // ---- told on the way in: drawn on that side from the first moment
    {
      const watch = `window.__sides = {}; (function look() { document.querySelectorAll('.ember-card .ember-thumb').forEach(function (t) { var m = t.parentNode.querySelector('.ember-title'); if (m && t.offsetWidth) window.__sides[t.getBoundingClientRect().left < m.getBoundingClientRect().left ? 'left' : 'right'] = 1; }); requestAnimationFrame(look); })();`;
      for (const [what, extra] of [['a fast page', {}], ["Reddit's own page", { noShell: /^\/r\/test/, set: { side: 'left', off: ['feed'] } }]]) {
        const world = Object.assign({ set: { side: 'left' }, feedHtml: paged(1), before: watch }, extra);
        world.noShellHtml = feed(many(1, 25));
        const { context, page } = await open(browser, theme, world, '/r/test/');
        await ready(page);
        check(what + ' opened with thumbnails on the left: never drawn on the right', await page.evaluate(() => Object.keys(window.__sides).join()) === 'left', await page.evaluate(() => Object.keys(window.__sides).join()));
        check('...with the switch on the right', (await tab(page, 'ember-side')).right === 0);
        await context.close();
      }
    }

    // ---- where it is, and when it is away
    for (const [path, there] of [['/', true], ['/r/all/', true], ['/search?q=cats', true], ['/user/alice/', true], ['/message/inbox/', false], ['/r/test/comments/p1/title_1/', false], ['/submit', false]]) {
      const { context, page } = await open(browser, theme, {}, path);
      await wait(page, 1200);
      const now = await tab(page, 'ember-side');
      check(path + (there ? ' has the switch' : ' has no switch'), !!(now && now.on) === there, now);
      if (there) {
        await push(page, { side: 'left' });
        check('...and its thumbnails switch', await sides(page) === 'left', await sides(page));
      }
      await context.close();
    }
    {
      const world = { feedHtml: paged(1) };
      const { context, page } = await open(browser, light, world, '/r/all/');
      await ready(page);
      const on = async () => { await wait(page, 300); const t = await tab(page, 'ember-side'); return !!(t && t.on); };
      await page.locator('[data-fullname="t3_p3"] .ember-title').tap();
      await page.waitForSelector('.ember-post');
      check('a post open over the feed: the switch is away', !(await on()));
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('.ember-post'));
      await wait(page, 400);
      check('...and there again on the feed', await on());
      const touch = await finger(context, page);
      const spot = await page.evaluate(() => { const r = document.querySelector('[data-fullname="t3_p2"] .ember-title').getBoundingClientRect(); return [r.left + 20, r.top + 8]; });
      await touch.down(...spot);
      await page.waitForSelector('.ember-sheet');
      await touch.up();
      check('a sheet open over the page: away', !(await on()));
      await page.goBack();
      check('...and there again when it is closed', await on());
      await page.evaluate(() => { const i = document.createElement('input'); i.id = 'typing'; document.body.prepend(i); i.focus(); });
      check('while you type: away, so it never stands on the keyboard', !(await on()));
      await page.evaluate(() => document.getElementById('typing').remove());
      check('...and there again after', await on());
      check('a light theme: no stray colours', Object.keys(await strayColours(page, light)).length === 0, await strayColours(page, light));

      // the menu and back swipes start beside it, not on it
      await page.evaluate(() => { window.__notes.length = 0; });
      const [x, y] = await page.evaluate(() => { const b = document.getElementById('ember-side').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
      await touch.down(x, y);
      for (let i = 1; i <= 8; i++) { await touch.move(x + i * 25, y); await wait(page, 12); }
      await touch.up();
      await wait(page, 600);
      const said = await page.evaluate(() => window.__notes.map((n) => n.t));
      check('a swipe to the right that starts on the switch is not a hold: nothing switches, no buzz', await sides(page) === 'right' && !said.includes('thumbs') && !said.includes('held'), said);
      await context.close();
    }

    // ---- a finger resting on the switch is not you moving the feed
    {
      const world = { feedHtml: paged(6) };
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await ready(page);
      await page.evaluate(() => { window.dispatchEvent(new Event('touchmove')); window.scrollTo(0, 1900); });
      await wait(page, 500);
      // (In Compact the feed is half as long, so its end is near all of a sudden. That alone loads nothing.)
      await push(page, { layout: 'compact' });
      await wait(page, 700);
      const asked = world.log.length;
      const near = await page.evaluate(() => document.querySelector('.ember-more').getBoundingClientRect().top < innerHeight * 2);
      const touch = await finger(context, page);
      const [x, y] = await page.evaluate(() => { const b = document.getElementById('ember-side').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
      await touch.down(x, y);
      await touch.move(x + 3, y);
      await wait(page, 500);
      await touch.move(x + 5, y - 2);
      await wait(page, 100);
      await touch.up();
      await wait(page, 900);
      check('held near the end of the feed, with a finger that is not quite still: it switches, and nothing loads', near && await sides(page) === 'left' && world.log.length === asked, [near, await sides(page), world.log.slice(asked)]);
      await touch.down(200, 600);
      for (let i = 1; i <= 6; i++) { await touch.move(200, 600 - i * 30); await wait(page, 16); }
      await touch.up();
      await wait(page, 2500);
      check('...until you move the feed itself', world.log.length > asked, world.log.slice(asked));
      await context.close();
    }

    // ---- the app cannot keep it
    {
      const { context, page } = await open(browser, theme, { feedHtml: paged(1) }, '/r/test/');
      await ready(page);
      await page.evaluate(() => { window.EmberNative.postMessage = function () { throw new Error('gone'); }; document.getElementById('ember-side').click(); });
      await wait(page, 100);
      check('the app does not answer: nothing switches, and it says so', await sides(page) === 'right' && /could not switch/.test(await page.locator('#ember-toast').textContent()));
      await context.close();
    }
  };

  // ------------------------------------------------------------------ sidefit

  tests.sidefit = async (browser) => {
    const scroll = (page, y) => page.evaluate((y) => new Promise((r) => { const p = document.querySelector('.ember-post-over'); (p || document.scrollingElement).scrollTop = y; requestAnimationFrame(() => requestAnimationFrame(r)); }), y);
    // Where everything is sideways, and how wide: of the tabs on the screen, of a row's within the row.
    const places = (page, rows) => page.evaluate((rows) => {
      const of = (n) => { const b = n.getBoundingClientRect(); return [n.className || n.id, Math.round(b.left * 10), Math.round(b.width * 10), n.style.cssText].join(':'); };
      const at = (n) => { const b = n.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].join(); };
      const seen = [...document.querySelectorAll(rows)].filter((row) => { const b = row.getBoundingClientRect(); return b.width && b.bottom > 0 && b.top < innerHeight; });
      return { bar: ['ember-foot', 'ember-totop', 'ember-side'].map((id) => at(document.getElementById(id))).join(' '),
        rows: seen.map((row) => [row.closest('[data-fullname]').getAttribute('data-fullname'), [row, ...row.querySelectorAll('*')].map(of).join(' ')]) };
    }, rows);
    /** Scrolls by, a few pixels at a time: true when no row and nothing in the bar was ever anywhere else. */
    const still = async (page, rows, from, to, step) => {
      const known = new Map();
      const moved = [];
      let bar = null;
      for (let y = from; y <= to; y += step) {
        await scroll(page, y);
        const now = await places(page, rows);
        if (bar !== null && now.bar !== bar) moved.push(['bar', y, bar, now.bar]);
        bar = now.bar;
        for (const [name, where] of now.rows) {
          if (known.has(name) && known.get(name) !== where) moved.push([name, y]);
          known.set(name, where);
        }
      }
      return { seen: known.size, moved };
    };

    /** The buttons that stand in the same column as a tab, and so would pass under it, and those that touch each other. */
    const underTabs = (page, rows) => page.evaluate((rows) => {
      const bad = [];
      const tabs = ['ember-side', 'ember-totop'].map((id) => document.getElementById(id)).filter((n) => n && getComputedStyle(n).visibility === 'visible').map((n) => n.getBoundingClientRect());
      const seen = [...document.querySelectorAll(rows)].filter((row) => row.offsetWidth);
      seen.forEach((row) => {
        const parts = [...row.querySelectorAll('button, a, .ember-score')].filter((n) => n.offsetWidth).map((n) => [n.className, n.getBoundingClientRect()]).sort((a, b) => Math.round(a[1].top + a[1].height / 2 - b[1].top - b[1].height / 2) || a[1].left - b[1].left);
        parts.forEach(([name, r], i) => {
          if (tabs.some((t) => Math.min(r.right, t.right) - Math.max(r.left, t.left) > 0.5)) bad.push(name + ' under a tab');
          if (r.left < -0.5 || r.right > innerWidth + 0.5) bad.push(name + ' off the screen');
          if (i && parts[i - 1][1].right > r.left + 0.5 && parts[i - 1][1].bottom > r.top + 0.5 && r.bottom > parts[i - 1][1].top + 0.5) bad.push(name + ' over its neighbour');
        });
      });
      return { rows: seen.length, tabs: tabs.length, bad: [...new Set(bad)] };
    }, rows);

    await Promise.all([412, 384, 360, 320].map(async (width) => {
      const world = { feedHtml: paged(1, (i) => (i % 3 === 0 ? { self: true } : i % 5 === 0 ? { title: 'Short' } : {})) };
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await page.setViewportSize({ width, height: 700 });
      await ready(page);
      for (const layout of ['cards', 'compact']) {
        for (const side of ['right', 'left']) {
          const label = `${width} wide, ${layout}, thumbnails ${side}: `;
          await push(page, { layout, side });
          await page.evaluate(() => window.dispatchEvent(new Event('touchmove')));
          const found = await still(page, '.ember-actions', 0, 900, 18);
          check(label + 'nothing in a row of buttons moves as it scrolls past the foot, and nor do the tabs', found.seen > 8 && found.moved.length === 0, [found.seen, found.moved.slice(0, 3)]);
          const shape = await page.evaluate(() => {
            const bad = [];
            document.querySelectorAll('.ember-feed-card').forEach((card) => {
              const box = card.getBoundingClientRect();
              const title = card.querySelector('.ember-title').getBoundingClientRect();
              const thumb = card.querySelector('.ember-thumb');
              const t = thumb && thumb.getBoundingClientRect();
              if (title.left < box.left || title.right > box.right + 0.5) bad.push('title');
              if (t && (t.left < box.left || t.right > box.right + 0.5 || t.height !== t.width || (title.left < t.right && title.right > t.left && title.top < t.bottom && title.bottom > t.top))) bad.push('thumb');
              const parts = ['.ember-arrow.up', '.ember-score', '.ember-arrow.down', '.ember-comments', '.ember-save', '.ember-share'].map((s) => card.querySelector(s)).filter((n) => n && n.offsetWidth).map((n) => n.getBoundingClientRect());
              parts.forEach((r, i) => { if (r.left < -0.5 || r.right > innerWidth + 0.5) bad.push('a button off the screen'); if (i && parts[i - 1].right > r.left + 0.5) bad.push('buttons over each other'); });
            });
            return { bad, wide: document.documentElement.scrollWidth - innerWidth };
          });
          check(label + 'titles, thumbnails and buttons keep their places, and nothing is wider than the screen', shape.bad.length === 0 && shape.wide <= 0, shape);
          const under = await underTabs(page, '.ember-feed-card .ember-actions');
          check(label + 'no tab ever lies over a button', under.rows > 8 && under.tabs === 2 && under.bad.length === 0, under);
          // The very end of the feed.
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          await wait(page, 150);
          const end = await page.evaluate(() => { const bar = document.getElementById('ember-foot').getBoundingClientRect().top; const last = [...document.querySelectorAll('#siteTable > .ember-card, .ember-more')].filter((n) => n.offsetHeight).pop().getBoundingClientRect().bottom; return [last, bar]; });
          check(label + 'at the end of the feed nothing is left behind the bar', end[0] <= end[1], end);
          if (width !== 412) await page.screenshot({ path: `${SHOTS}/side-${width}-${layout}-${side}.png` });
        }
      }
      await context.close();
    }));

    // ---- comments: in a post over a feed and on its own page, on a profile and in the inbox
    const deep = (n, level) => comment('d' + n + 'x' + level, 'somebody_here', '<p>A reply of one line.</p>', level < 4 ? [deep(n, level + 1)] : null);
    await Promise.all([['/r/test/comments/p1/title_1/', false], ['/r/test/', false], ['/user/alice/', true], ['/message/inbox/', false]].map(async ([path, both]) => {
      const over = path === '/r/test/';
      const world = { feedHtml: paged(1, () => ({ self: true })), moreComments: Array.from({ length: 8 }, (_, i) => deep(i, 0)) };
      const { context, page } = await open(browser, theme, world, path);
      await page.setViewportSize({ width: 384, height: path.startsWith('/message') ? 300 : 560 });
      if (over) { await ready(page); await page.locator('[data-fullname="t3_p1"] .ember-title').tap(); }
      await page.waitForSelector('.ember-c-actions');
      await wait(page, 400);
      const label = over ? 'a post over a feed' : path;
      for (const side of ['right', 'left']) {
        await push(page, { side });
        const [a, b] = [await tab(page, 'ember-side'), await tab(page, 'ember-totop')];
        check(`${label}, thumbnails ${side}: there ${both ? 'are both tabs' : 'is only "back to top"'}`, a.on === both && b.on && (side === 'right' ? b.right : b.left) === 0, [a, b]);
        for (const width of [384, 360, 320]) {
          await page.setViewportSize({ width, height: path.startsWith('/message') ? 300 : 560 });
          const under = await underTabs(page, (over ? '.ember-post-over ' : '') + '.ember-actions');
          check(`${label}, ${side}, ${width} wide: no tab ever lies over a button`, under.rows > 1 && under.tabs === (both ? 2 : 1) && under.bad.length === 0, under);
        }
        await page.setViewportSize({ width: 384, height: path.startsWith('/message') ? 300 : 560 });
        const found = await still(page, '.ember-c-actions', 0, 700, 20);
        check(`${label}, ${side}: no button under a comment moves as it scrolls past`, found.seen > 1 && found.moved.length === 0, [found.seen, found.moved.slice(0, 3)]);
      }
      await scroll(page, 1e6);
      await wait(page, 200);
      const end = await page.evaluate(() => { const bar = document.getElementById('ember-foot').getBoundingClientRect().top; const rows = [...document.querySelectorAll('.ember-c-actions')].filter((n) => n.offsetWidth).map((n) => n.getBoundingClientRect().bottom); return [Math.max(...rows), bar]; });
      check(`${label}: at the end the last buttons are clear of the tabs`, end[0] <= end[1], end);
      await page.screenshot({ path: `${SHOTS}/side-comments-${path.split('/')[1]}-${over ? 'over' : 'own'}.png` });
      await context.close();
    }));

    // ---- the rows with the most in them: your own comments nine deep, the comment a link points at, your own post
    const mine = (level) => comment('m' + level, 'willow', '<p>One line.</p>', level < 9 ? [mine(level + 1)] : null, { score: 12345 });
    await Promise.all([['your own comments, nine deep', '/r/test/comments/p1/title_1/', { set: { me: 'willow' }, moreComments: [mine(1)] }, '.ember-mine', 9],
      ['the comment a link points at', '/r/test/comments/p1/title_1/zz1/?context=3', {}, '.ember-c-focus > .ember-c-actions', 1],
      ['Edit and Delete under your own post', '/r/test/comments/p1/title_1/', { set: { me: 'alice' } }, '.ember-own-row', 1]
    ].map(async ([what, path, world, rows, least]) => {
      const { context, page } = await open(browser, theme, world, path);
      await page.waitForSelector(rows);
      await wait(page, 300);
      for (const width of [384, 345, 320]) {
        await page.setViewportSize({ width, height: 700 });
        for (const side of ['right', 'left']) {
          await push(page, Object.assign({}, world.set, { side }));
          const under = await underTabs(page, rows);
          check(`${what}, ${width} wide, thumbnails ${side}: no tab over a button, and none off the screen`, under.rows >= least && under.tabs === 1 && under.bad.length === 0, under);
        }
      }
      await page.locator(rows).last().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/side-${rows.replace(/\W+/g, '')}.png` });
      await context.close();
    }));

    // ---- a page with next to nothing on it is as wide as any (the marks for the tabs change nothing else)
    for (const [what, path, world] of [['a feed with no posts', '/r/test/', { feedHtml: () => feed([]) }], ['an empty search', '/search', {}]]) {
      const { context, page } = await open(browser, theme, world, path);
      await wait(page, 900);
      const wide = await page.evaluate(() => [document.documentElement.classList.contains('ember-edge-two'), getComputedStyle(document.documentElement).display, document.body.getBoundingClientRect().width === innerWidth]);
      check(what + ' fills the width of the screen', wide.join() === 'true,block,true', wide);
      await context.close();
    }

    // ---- between the tabs is the page; "back to top" at the top of a page does nothing
    {
      const world = { feedHtml: paged(1) };
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await ready(page);
      await page.evaluate(() => { window.__notes.length = 0; });
      await page.locator('#ember-totop').tap();
      await wait(page, 300);
      check('a tap on "back to top" at the top opens nothing and moves nothing', await page.locator('.ember-post, .ember-sheet').count() === 0 && await page.evaluate(() => scrollY) === 0 && (await notes(page, 'view')).length === 0);
      await page.evaluate(() => { const r = document.querySelector('[data-fullname="t3_p14"] .ember-title').getBoundingClientRect(); window.scrollBy(0, r.top + r.height / 2 - (innerHeight - 12)); });
      await wait(page, 300);
      await page.touchscreen.tap(206, await page.evaluate(() => innerHeight - 12));
      check('a title at the very bottom, between the tabs, opens with a tap', await page.waitForSelector('.ember-post', { timeout: 3000 }).then(() => true, () => false));
      await context.close();
    }

    // ---- a finger that comes down right above a tab, or right beside one, is on what is there, not on the tab
    {
      const world = { feedHtml: paged(2, () => ({})) };
      const { context, page } = await open(browser, theme, world, '/r/all/');
      await noOutside(context);
      await ready(page);
      const touch = await finger(context, page);
      /** Scrolls so that the middle of `what` of post `id` is `up` pixels above the bar, and says where it is. */
      const over = async (id, what, up) => {
        await page.evaluate(([id, what, up]) => { const r = document.querySelector(`[data-fullname="t3_${id}"] ${what}`).getBoundingClientRect(); window.scrollBy(0, r.top + r.height / 2 - (document.getElementById('ember-foot').getBoundingClientRect().top - up)); }, [id, what, up]);
        await wait(page, 250);
        return page.evaluate(([id, what]) => { const r = document.querySelector(`[data-fullname="t3_${id}"] ${what}`).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, Math.round(scrollY)]; }, [id, what]);
      };
      for (const side of ['right', 'left']) {
        await push(page, { side });
        const id = side === 'right' ? 'p12' : 'p15';
        // a thumbnail over "back to top"
        await page.evaluate(() => { window.__gone = 0; });
        const [x, y, down] = await over(id, '.ember-thumb', 4);
        const snapped = await page.evaluate(() => { window.__to = []; document.addEventListener('touchstart', (e) => window.__to.push(e.target.id), { capture: true, once: true }); });
        await page.route('**/' + id, (route) => route.fulfill({ status: 204, body: '' }));
        const went = page.waitForRequest((r) => r.url() === 'https://example.com/' + id, { timeout: 3000 }).then(() => true, () => false);
        await page.touchscreen.tap(x, y);
        check(`thumbnails ${side}: a tap on a thumbnail 4 pixels above the tab opens its link`, await went, [snapped, x, y]);
        await wait(page, 400);
        check('...and does not go to the top', await page.evaluate(() => Math.round(scrollY)) === down, [await page.evaluate(() => scrollY), down]);
        // a thumbnail beside "back to top": a finger 3 pixels past the tab's edge
        await page.evaluate((id) => { const r = document.querySelector(`[data-fullname="t3_${id}"] .ember-thumb`).getBoundingClientRect(); window.scrollBy(0, r.top + r.height / 2 - (innerHeight - 20)); }, id);
        await wait(page, 250);
        const near = await page.evaluate(() => { const t = document.getElementById('ember-totop').getBoundingClientRect(); return [t.left > 100 ? t.left - 3 : t.right + 3, innerHeight - 20, Math.round(scrollY)]; });
        const again = page.waitForRequest((r) => r.url() === 'https://example.com/' + id, { timeout: 3000 }).then(() => true, () => false);
        await page.touchscreen.tap(near[0], near[1]);
        check(`thumbnails ${side}: so does one 3 pixels beside the tab`, await again && await page.evaluate(() => Math.round(scrollY)) === near[2], near);
        await wait(page, 400);
        // resting a finger on a post above the switch: the sheet of that post, and no switching
        await page.evaluate(() => { window.__notes.length = 0; });
        await over(id, '.ember-tags, [data-fullname="t3_' + id + '"] .ember-title', 4);
        const at = await page.evaluate(() => { const b = document.getElementById('ember-side').getBoundingClientRect(); return [b.left + b.width / 2, b.top - 5]; });
        const card = await page.evaluate(([x, y]) => { const c = document.elementFromPoint(x, y).closest('.ember-card'); return !!c; }, at);
        await touch.down(...at);
        await page.waitForSelector('.ember-sheet', { timeout: 3000 }).catch(() => {});
        check(`thumbnails ${side}: holding a post right above the switch opens the post's own sheet`, card && await page.locator('.ember-sheet').count() === 1, card);
        check('...and switches nothing', (await notes(page, 'thumbs')).length === 0 && await sides(page) === side);
        await touch.up();
        await page.goBack();
        await page.waitForFunction(() => !document.querySelector('.ember-sheet'));
        // a drag that begins there scrolls the feed
        await wait(page, 300);
        const was = await page.evaluate(() => scrollY);
        await touch.down(...at);
        for (let i = 1; i <= 8; i++) { await touch.move(at[0], at[1] - i * 20); await wait(page, 16); }
        await touch.up();
        await wait(page, 300);
        check('...and a drag from there scrolls the feed as anywhere', await page.evaluate(() => scrollY) > was + 60, [was, await page.evaluate(() => scrollY)]);
      }
      await context.close();
    }

    // ---- opening a post and coming back: the bar stays as it is, moment by moment
    {
      const { context, page } = await open(browser, theme, { feedHtml: paged(1) }, '/r/test/');
      await ready(page);
      await page.evaluate(() => { window.__bar = new Set(); (function look() { const e = document.getElementById('ember-foot'); const b = e.getBoundingClientRect(); window.__bar.add([getComputedStyle(e).visibility, b.top, b.height].join()); requestAnimationFrame(look); })(); });
      await page.locator('[data-fullname="t3_p3"] .ember-title').tap();
      await page.waitForSelector('.ember-post .ember-c');
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('.ember-post'));
      await wait(page, 300);
      const was = await page.evaluate(() => [...window.__bar]);
      check('a post opened and closed again: the bar never goes, comes or moves', was.length === 1 && was[0].startsWith('visible'), was);
      await context.close();
    }

    // ---- the note on a page of Reddit's own
    {
      const world = { noShell: /^\/r\/test/, noShellHtml: feed(many(1, 25)) };
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await ready(page);
      await page.evaluate(() => window.__ember.fellBack && window.__ember.fellBack());
      await wait(page, 400);
      const at = await page.evaluate(() => { const n = document.getElementById('ember-fellback'); const t = document.getElementById('ember-foot'); return n && t ? [n.getBoundingClientRect().bottom, t.getBoundingClientRect().top] : null; });
      check('"Showing Reddit\'s page" stands above the bar, not under it', !!at && at[0] <= at[1], at);
      await context.close();
    }

    // ---- every theme: the signs are easy to see through the tab, whatever passes behind it, also while it is held
    {
      const { context, page } = await open(browser, theme, { feedHtml: paged(1) }, '/r/test/');
      await ready(page);
      await page.evaluate(() => window.scrollTo(0, 900));
      await wait(page, 200);
      const bad = [];
      for (const t of themes) {
        await page.evaluate((t) => window.__ember.setTheme(t), t);
        const v = await page.evaluate(() => {
          const number = (c) => c.match(/[\d.]+/g).map(Number).slice(0, 3);
          const light = (c) => { const p = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]; };
          const reads = (a, b) => { const [x, y] = [light(a), light(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
          const ink = (q) => number(getComputedStyle(document.querySelector(q)).backgroundColor);
          const colour = (name) => number(getComputedStyle(document.documentElement).getPropertyValue(name).replace(/#(..)(..)(..)/, (m, r, g, b) => [r, g, b].map((h) => parseInt(h, 16)).join()));
          const out = {};
          for (const [name, tab, sign] of [['top', '#ember-totop', '.ember-top-sign'], ['side', '#ember-side', '.ember-corner > .ember-side-sign']]) {
            const g = getComputedStyle(document.querySelector(tab + ' .ember-corner'), '::before');
            const through = (behind) => number(g.backgroundColor).map((c, i) => c * g.opacity + behind[i] * (1 - g.opacity));
            const on = (behind) => reads(ink(tab + ' ' + sign), through(behind));
            out[name] = on(colour('--bg'));
            out[name + 'Card'] = on(colour('--card'));
            out[name + 'Worst'] = Math.min(on([255, 255, 255]), on([0, 0, 0]));
          }
          out.held = reads(ink('.ember-side-fill .ember-side-sign'), ink('.ember-side-fill'));
          return out;
        });
        if (!(v.top >= 4.5 && v.topCard >= 4.5 && v.side >= 4.5 && v.sideCard >= 4.5 && v.topWorst >= 3 && v.sideWorst >= 3 && v.held >= 3)) bad.push([t.id, v]);
      }
      check(`the tabs in all ${themes.length} themes: the signs are easy to see over the page, and over a white or a black picture`, themes.length >= 61 && bad.length === 0, bad.slice(0, 4));
      await context.close();
    }

    // ---- a discussion of a thousand comments: scrolling looks nothing up
    {
      const world = { moreComments: Array.from({ length: 250 }, (_, i) => comment('x' + i, 'bob', '<p>One line of words here.</p>', [comment('y' + i, 'eve', '<p>Reply</p>', [comment('z' + i, 'dan', '<p>Reply</p>', [comment('q' + i, 'kim', '<p>Reply</p>')])])])) };
      const { context, page } = await open(browser, theme, world, '/r/test/comments/p1/title_1/');
      await page.waitForSelector('.ember-c-actions');
      await wait(page, 1000);
      const looked = await page.evaluate(() => new Promise((done) => {
        window.scrollTo(0, 3000);
        setTimeout(() => {
          const real = Element.prototype.getBoundingClientRect;
          let n = 0;
          let i = 0;
          Element.prototype.getBoundingClientRect = function () { n++; return real.call(this); };
          (function step() { window.scrollBy(0, 20); if (++i < 60) requestAnimationFrame(step); else { Element.prototype.getBoundingClientRect = real; done(n / 60); } })();
        }, 500);
      }));
      check('in a discussion of 1,000 comments scrolling measures no more than a few things', looked < 20, looked);
      await context.close();
    }
  };

  // ------------------------------------------------------------------ readask

  const WATCH = `(function () { window.__unread = {}; window.__seen = {}; (function look() {
    document.querySelectorAll('#siteTable > .ember-card').forEach(function (card) {
      if (!card.offsetHeight) return;
      var id = card.getAttribute('data-fullname').slice(3);
      window.__seen[id] = true;
      if (!card.classList.contains('ember-read')) window.__unread[id] = true;
    });
    requestAnimationFrame(look);
  })(); })();`;
  const app = (world) => Object.assign(world, { before: APP + WATCH + (world.first || '') });
  const readNow = (page) => page.evaluate(() => [...document.querySelectorAll('#siteTable > .ember-card.ember-read')].map((c) => c.getAttribute('data-fullname').slice(3)));
  const openThing = async (page, id) => {
    await page.evaluate((id) => document.querySelector(`[data-fullname="t3_${id}"]`).scrollIntoView({ block: 'center' }), id);
    await wait(page, 80);
    await page.locator(`[data-fullname="t3_${id}"] .ember-thumb`).tap();
    await page.waitForFunction((id) => document.querySelector(`[data-fullname="t3_${id}"]`).classList.contains('ember-read'), id);
  };

  tests.readask = async (browser) => {
    const world = app({ feedHtml: paged(3) });
    const { context, page } = await open(browser, theme, world, '/r/test/');
    await noOutside(context);
    await ready(page);
    const first = await page.evaluate(() => window.__asked.slice());
    check('a page asks the app once about the 25 posts it draws, and about nothing else', first.length === 1 && first[0] >= 25 && first[0] <= 60, first);
    await openThing(page, 'p2');
    await openThing(page, 'p5');
    check('opening something asks nothing: the page knows', (await page.evaluate(() => window.__asked.length)) === 1);
    await page.evaluate(() => { window.dispatchEvent(new Event('touchmove')); window.scrollTo(0, document.body.scrollHeight); });
    await page.waitForFunction(() => document.querySelectorAll('#siteTable > .ember-card').length === 50, null, { timeout: 15000 });
    const second = await page.evaluate(() => window.__asked.slice());
    check('the next page of the feed: one more question, about its own 25', second.length === 2 && second[1] >= 25 && second[1] <= 60, second);

    // Years of reading on the list: the page is handed nothing and asks exactly as much.
    await page.evaluate(() => { const old = JSON.parse(localStorage.getItem('test-reads:me')); for (let i = 1; i <= 50000; i++) old.push((i * 7919).toString(36) + '-' + (i * 104729 % 4294967291).toString(36)); localStorage.setItem('test-reads:me', JSON.stringify(old)); });
    await page.evaluate(() => { try { sessionStorage.clear(); } catch (e) { /* fine */ } });
    await page.goto('https://old.reddit.com/r/test/');
    await ready(page);
    const long = await page.evaluate(() => window.__asked.slice());
    check('with 50,000 more on the list: the same one question', JSON.stringify(long) === JSON.stringify(first), long);
    check('...what was opened looks read, from the first moment', (await readNow(page)).join() === 'p2,p5' && !(await page.evaluate(() => window.__unread.p2 || window.__unread.p5)), await readNow(page));
    const held = await page.evaluate(() => { const out = []; for (const k of Object.getOwnPropertyNames(window)) { try { const v = window[k]; if (typeof v === 'string' && v.length > 20000) out.push(k); } catch (e) { /* not ours */ } } return out; });
    check('...and the list itself is nowhere on the page', held.length === 0, held);

    // ---- who may ask
    check('the key is not on the page', await page.evaluate(() => !('__emberReadKey' in window)) && !(await page.content()).includes(KEY));
    const mark = await page.evaluate(() => window.__appList()[0]);
    check('without it the app says nothing', await page.evaluate((m) => window.EmberReads.ask('guess', m) === '' && window.EmberReads.ask('', m) === '', mark));
    await context.close();

    // ---- the app has no answer (an old WebView, or the store is broken): nothing breaks
    for (const [what, first] of [['the app cannot be asked', 'delete window.EmberReads;'], ['the app answers nonsense', "window.EmberReads = { ask: function () { return '1'; } };"], ['the app throws', "window.EmberReads = { ask: function () { throw new Error('no'); } };"]]) {
      const world = app({ feedHtml: paged(1), first, set: { hideRead: true } });
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await ready(page);
      check(what + ': every post shows, none as read', (await names(page)).length === 25 && (await readNow(page)).length === 0, await readNow(page));
      await context.close();
    }
  };

  // ----------------------------------------------------------------- hideread

  tests.hideread = async (browser) => {
    for (const layout of ['cards', 'compact']) {
      // p3, p8 and p33 are the same article; p10 is pinned; p12 is your own.
      const same = { url: 'https://example.com/the/same/story' };
      const world = app({ set: { layout, me: 'me_myself' }, feedHtml: paged(3, (i) => (i === 3 || i === 8 || i === 33 || i === 63 ? same : i === 10 ? { pinned: true } : i === 12 ? { author: 'me_myself' } : {})) });
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await noOutside(context);
      await ready(page);
      const label = layout + ': ';
      const set = (more) => push(page, Object.assign({ layout, me: 'me_myself' }, more));
      for (const id of ['p3', 'p5', 'p10', 'p12', 'p14']) await openThing(page, id);
      // (In Compact the next page is on its way sooner.)
      await wait(page, layout === 'compact' ? 1500 : 0);
      const cards = () => page.evaluate(() => [...document.querySelectorAll('#siteTable > .ember-card')].map((c) => c.getAttribute('data-fullname').slice(3)));
      const without = async (...ids) => (await cards()).filter((n) => !ids.includes(n)).join();
      check(label + 'with the eye open everything shows', (await names(page)).join() === await without() && await line(page) === '', await line(page));

      // ---- on, part-way down: the post you are at stays
      await goTo(page, 'p11', 90);
      await wait(page, 300);
      const asked = world.log.length;
      await set({ hideRead: true });
      const gone = ['p3', 'p5', 'p8', 'p14', 'p33'];
      const out = (await cards()).filter((n) => gone.includes(n)).length;
      check(label + 'hidden: what you have read goes, a repost of it too', (await names(page)).join() === await without(...gone), await names(page));
      check('...a pinned post and your own stay, looking read', ['p10', 'p12'].every((n) => gone.indexOf(n) < 0) && (await names(page)).includes('p10') && (await names(page)).includes('p12') && (await readNow(page)).includes('p12'));
      check('...the post you were at has not moved', Math.abs(await topOf(page, 'p11') - 90) <= 1, await topOf(page, 'p11'));
      check('...the end of the feed says how many, with a way back', await line(page) === out + ' read posts hidden' && await ways(page) === 'Show read posts', [await line(page), await ways(page)]);
      await wait(page, 600);
      check('...and nothing was asked of Reddit', world.log.length === asked, world.log.slice(asked));

      // ---- opened while hiding: it stays
      await openThing(page, 'p13');
      check(label + 'a post opened while hiding looks read and stays', (await readNow(page)).includes('p13') && (await names(page)).join() === await without(...gone), await names(page));
      // (What Reddit says about that post, so that the stand-in's usual one does not count as opened.)
      world.postIs = { name: 't3_p15', id: 'p15', title: 'Post p15', permalink: '/r/test/comments/p15/a_title/', url: 'https://example.com/p15', is_self: false, selftext_html: null };
      await page.locator('[data-fullname="t3_p15"] .ember-title').tap();
      await page.waitForSelector('.ember-post .ember-c');
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('.ember-post'));
      await wait(page, 450);
      check('...also after its comments, when you step back to the feed', (await readNow(page)).includes('p15') && (await names(page)).join() === await without(...gone), await names(page));

      // ---- the next page of the feed: settled as it is drawn
      for (let i = 0; i < 40 && (await cards()).length < 75; i++) {
        await page.evaluate(() => { window.dispatchEvent(new Event('touchmove')); window.scrollTo(0, document.body.scrollHeight); });
        await wait(page, 250);
      }
      await wait(page, 200);
      check(label + 'the pages after it come with their read posts already out', !(await names(page)).includes('p33') && !(await names(page)).includes('p63') && await line(page) === '6 read posts hidden', await line(page));
      check('...never seen, not even for a moment', !(await page.evaluate(() => window.__seen.p63)));

      // ---- away to another page and Back: as you left it
      await goTo(page, 'p15', 120);
      await wait(page, 450);
      const shown = await names(page);
      await page.goto('https://old.reddit.com/user/alice/');
      await ready(page);
      await context.addInitScript(`window.__emberSet = ${JSON.stringify({ layout, me: 'me_myself', hideRead: true })}; window.__ember && window.__ember.setOptions(window.__emberSet);`);
      await page.goBack();
      await ready(page);
      await wait(page, 500);
      check(label + 'away and Back: the same posts, those you opened included', (await names(page)).join() === shown.join(), [(await names(page)).length, shown.length]);
      check('...at the same place', Math.abs(await topOf(page, 'p15') - 120) <= 2, await topOf(page, 'p15'));

      // ---- off and on again: a fresh look
      // (The first post on the screen is the one that stays where it is; what comes back comes in under it.)
      const lead = await page.evaluate(() => { const c = [...document.querySelectorAll('#siteTable > .ember-card')].find((c) => c.offsetHeight && c.getBoundingClientRect().bottom > 40); return [c.getAttribute('data-fullname').slice(3), Math.round(c.getBoundingClientRect().top)]; });
      await set({});
      check(label + 'shown again: all there, where you were', (await names(page)).length === 75 && Math.abs(await topOf(page, lead[0]) - lead[1]) <= 1 && await line(page) === '', [(await names(page)).length, lead, await topOf(page, lead[0])]);
      await set({ hideRead: true });
      check('...and hidden again: now without those you opened meanwhile', (await names(page)).join() === await without('p13', 'p15', 'p63', ...gone), (await names(page)).length);
      await page.screenshot({ path: `${SHOTS}/hideread-${layout}.png` });

      // ---- refreshed: none of them, not even for a moment
      await page.evaluate(() => window.scrollTo(0, 0));
      await wait(page, 400);
      await openThing(page, 'p2');
      check(label + 'another one opened at the top stays', (await names(page)).includes('p2'));
      await page.reload();
      await ready(page);
      await wait(page, 500);
      const now = await names(page);
      check('...until you refresh', !now.includes('p2') && !now.includes('p3') && now.includes('p1') && now.includes('p10'), now);
      check('...and no read post flashes by while the feed is drawn', await page.evaluate(() => ['p2', 'p3', 'p5', 'p8', 'p13', 'p14', 'p15'].every((n) => !window.__seen[n])), await page.evaluate(() => Object.keys(window.__seen)));

      // ---- the button at the end of the feed is the same switch
      await page.evaluate(() => { window.__notes.length = 0; window.scrollTo(0, 0); });
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await wait(page, 200);
      await page.evaluate(() => [...document.querySelectorAll('.ember-hid-line .ember-retry')].find((b) => b.textContent === 'Show read posts').click());
      const told = await notes(page, 'hideread');
      check(label + '"Show read posts": they are back, and the app is told, once', (await names(page)).includes('p3') && told.length === 1 && told[0].on === false && await line(page) === '', told);
      await context.close();
    }

    // ---- Back along the page's own steps, and the menu that leads to the same feed
    {
      const world = app({ set: { hideRead: true }, feedHtml: paged(2) });
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await noOutside(context);
      await ready(page);
      await openThing(page, 'p4');
      await page.goto('https://old.reddit.com/user/alice/');
      await ready(page);
      await page.goBack();
      await ready(page);
      check('a step Back: what you opened is still there', (await names(page)).includes('p4'));
      // The app goes back to the same feed because it was chosen in the menu: a word says so first.
      await page.goto('https://old.reddit.com/user/alice/');
      await ready(page);
      await page.evaluate(() => sessionStorage.setItem('ember-menu-back', String(Date.now())));
      await page.goBack();
      await ready(page);
      await wait(page, 300);
      check('the same step, but chosen in the menu: it has gone', !(await names(page)).includes('p4') && await line(page) === '1 read post hidden', [await line(page)]);
      check('...and the word is used up', await page.evaluate(() => sessionStorage.getItem('ember-menu-back')) === null);
      // The feed was still open behind another: the app says you came to it again.
      await openThing(page, 'p6');
      const asked = world.log.length;
      await page.evaluate(() => window.__ember.feedAgain());
      check('a feed that was still open, come to again: what you opened since has gone', !(await names(page)).includes('p6') && await line(page) === '2 read posts hidden' && world.log.length === asked, await line(page));
      await context.close();
    }

    // ---- opened on another page of the app; forgotten in Settings; another account
    {
      const world = app({ set: { hideRead: true }, feedHtml: paged(1) });
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await noOutside(context);
      await ready(page);
      await openThing(page, 'p4');
      const marks = await page.evaluate(() => window.__appList().join(' '));
      await page.reload();
      await ready(page);
      check('(one read post is out)', await line(page) === '1 read post hidden', await line(page));
      await page.evaluate(() => { localStorage.removeItem('test-reads:me'); window.__ember.askReadAgain(); });
      check('forgotten in Settings: it comes back at once', (await names(page)).length === 25 && await line(page) === '', await line(page));
      await page.evaluate((m) => window.__ember.addRead(m), marks);
      check('opened on another page of the app: it looks read here and does not vanish', (await readNow(page)).join() === 'p4' && (await names(page)).includes('p4'));
      await context.close();
    }

    // ---- "Show new posts"
    {
      let round = 0;
      const world = app({ set: { hideRead: true }, feedHtml: () => feed(many(++round === 1 ? 3 : 1, 25)) });
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await noOutside(context);
      await ready(page);
      await openThing(page, 'p6');
      let go;
      const held = new Promise((r) => { go = r; });
      await context.route(/\/r\/test\/$/, async (route) => { if (route.request().resourceType() !== 'document') await held; return route.fallback(); });
      await page.goto('https://old.reddit.com/r/all/');
      await ready(page);
      await page.goto('https://old.reddit.com/r/test/');
      await ready(page);
      await page.evaluate(() => window.scrollTo(0, 400));
      await wait(page, 150);
      go();
      await page.waitForSelector('#ember-feed-news');
      await page.locator('#ember-feed-news').tap();
      await wait(page, 300);
      const now = await names(page);
      check('"Show new posts": the new ones, without what you have read', now.includes('p1') && !now.includes('p6') && now.length === 24, now);
      await context.close();
    }
  };

  // ----------------------------------------------------------------- hideback

  tests.hideback = async (browser) => {
    const openPost = async (page, world, id) => {
      world.postIs = { name: 't3_' + id, id, title: 'Post ' + id, permalink: `/r/test/comments/${id}/a_title/`, url: 'https://example.com/' + id, is_self: false, selftext_html: null };
      await page.locator(`[data-fullname="t3_${id}"] .ember-title`).tap();
      await page.waitForSelector('.ember-post .ember-c');
      await wait(page, 300);
    };
    const closed = async (page) => { await page.waitForFunction(() => !document.querySelector('.ember-post')); await wait(page, 700); };
    const start = async (world, path, then) => {
      const { context, page } = await open(browser, theme, app(world), path || '/r/test/');
      await noOutside(context);
      await ready(page);
      await then(page, world, context);
      await context.close();
    };
    await Promise.all([
      // ---- the feed changes while a post is open over it: your place in it stays
      ...['the eye is opened', 'what you have read is forgotten', 'the eye is closed'].map((how) => start({ set: { hideRead: !/closed/.test(how) }, feedHtml: paged(2) }, '/r/test/', async (page, world) => {
        for (const id of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']) await openThing(page, id);
        if (!/closed/.test(how)) { await page.reload(); await ready(page); }
        await page.evaluate(() => window.dispatchEvent(new Event('touchmove')));
        await goTo(page, 'p15', 120);
        await wait(page, 400);
        // (The one you are reading goes as well when the eye is closed, so the one before it, at the top of the screen, says where you are.)
        const at = await topOf(page, 'p14');
        await openPost(page, world, 'p15');
        if (/forgotten/.test(how)) await page.evaluate(() => { localStorage.removeItem('test-reads:me'); window.__ember.askReadAgain(); });
        else await push(page, { hideRead: /closed/.test(how) });
        await wait(page, 200);
        await page.goBack();
        await closed(page);
        check(`a post is open over the feed and ${how}: on your way back the feed is where you left it`, at > -200 && Math.abs(await topOf(page, 'p14') - at) <= 2 && (await names(page)).includes('p2') !== /closed/.test(how), [at, await topOf(page, 'p14')]);
      })),

      // ---- the menu, with a post open over the very feed that is chosen in it
      start({ set: { hideRead: true }, feedHtml: paged(2) }, '/r/test/', async (page, world) => {
        await openPost(page, world, 'p4');
        await page.goBack();
        await closed(page);
        check('a post opened over the feed, and a step Back: it stays', (await names(page)).includes('p4'));
        await openPost(page, world, 'p7');
        const asked = world.log.length;
        await page.evaluate(() => { sessionStorage.setItem('ember-menu-back', String(Date.now())); history.go(-1); });
        await closed(page);
        check('...but when the feed is chosen in the menu, over the open post: what you have read has gone', !(await names(page)).includes('p4') && !(await names(page)).includes('p7') && await line(page) === '2 read posts hidden', await line(page));
        await openPost(page, world, 'p8');
        await page.evaluate(() => { sessionStorage.setItem('ember-menu-back', String(Date.now() - 60000)); });
        await page.goBack();
        await closed(page);
        check('...a word left over from long ago counts for nothing', (await names(page)).includes('p8') && await page.evaluate(() => sessionStorage.getItem('ember-menu-back')) === null);
        check('...the word for it is used up, and nothing is loaded', await page.evaluate(() => sessionStorage.getItem('ember-menu-back')) === null && !world.log.slice(asked).some((l) => /^GET \/r\/test\/(\?|$)/.test(l)), world.log.slice(asked));
      }),

      // ---- the end of a short feed does not move up while a post is open over it
      start({ feedHtml: () => feed(many(1, 7)) }, '/r/test/', async (page, world) => {
        await page.setViewportSize({ width: 412, height: 620 });
        await wait(page, 300);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await wait(page, 400);
        const before = await page.evaluate(() => Math.round(window.scrollY));
        await openPost(page, world, 'p6');
        await page.goBack();
        await closed(page);
        check('at the very end of a feed: a post opened and closed moves nothing', before > 100 && Math.abs(await page.evaluate(() => window.scrollY) - before) <= 1, [before, await page.evaluate(() => window.scrollY)]);
      }),

      // ---- away and Back: what is kept for it does not tell Reddit's own scripts what you have read
      start({ set: { hideRead: true }, feedHtml: paged(1) }, '/r/test/', async (page) => {
        await openThing(page, 'p4');
        await openThing(page, 'p9');
        await page.reload();
        await ready(page);
        await openThing(page, 'p11');
        await page.goto('https://old.reddit.com/user/alice/');
        await ready(page);
        const kept = await page.evaluate(() => { const out = []; for (let i = 0; i < sessionStorage.length; i++) { try { const v = JSON.parse(sessionStorage.getItem(sessionStorage.key(i))); if (v && v.shown) out.push(v.shown); } catch (e) { /* not ours */ } } return out; });
        check('what is kept for a step Back says which posts showed, but not so that anyone else can read it', kept.length === 1 && kept[0].length === 23 && kept[0].every((m) => /^[0-9a-z]{1,7}-[0-9a-z]{1,7}$/.test(m)) && new Set(kept[0]).size === 23, kept.map((k) => k.slice(0, 3)));
        await page.goBack();
        await ready(page);
        check('...and it does its work: the post you opened is there, those from before are not', (await names(page)).includes('p11') && !(await names(page)).includes('p4') && (await names(page)).length === 23, (await names(page)).length);
      }),

      // ---- the app's key comes late (an old WebView), on a step Back
      start({ set: { hideRead: true }, feedHtml: paged(1), first: "if (sessionStorage.getItem('test-late')) delete window.__emberReadKey;" }, '/r/test/', async (page) => {
        await openThing(page, 'p2');
        await page.reload();
        await ready(page);
        await openThing(page, 'p4');
        await page.goto('https://old.reddit.com/user/alice/');
        await ready(page);
        await page.evaluate(() => sessionStorage.setItem('test-late', '1'));
        await page.goBack();
        await ready(page);
        const at = (await names(page)).length;
        await page.evaluate((key) => window.__ember.setReadKey(key), KEY);
        await wait(page, 100);
        check('the app can only be asked a moment after the feed is drawn: what was read goes then, what you opened before you left stays', at === 25 && (await names(page)).length === 24 && (await names(page)).includes('p4') && !(await names(page)).includes('p2'), [at, await names(page)]);
      }),

      // ---- the saved copy is on screen and the newer one comes in
      start({ set: { hideRead: true }, feedHtml: paged(1) }, '/r/test/', async (page, world, context) => {
        await openThing(page, 'p3');
        let go;
        const held = new Promise((done) => { go = done; });
        await context.route(/\/r\/test\/$/, async (route) => { if (route.request().resourceType() !== 'document') await held; return route.fallback(); });
        await page.goto('https://old.reddit.com/r/all/');
        await ready(page);
        await page.goto('https://old.reddit.com/r/test/');
        await ready(page);
        const before = (await names(page)).includes('p3');
        await page.locator('[data-fullname="t3_p2"] .ember-thumb').tap();
        await wait(page, 900);
        go();
        await wait(page, 700);
        check('the newer copy of a feed takes the place of the saved one: what you opened meanwhile stays, what you had read does not come back', !before && (await names(page)).includes('p2') && !(await names(page)).includes('p3') && await page.locator('#ember-feed-news').count() === 0, [before, await names(page)]);
        // ...and further down, where it would only be offered: no offer when nothing in it is new to you.
        await page.evaluate(() => window.__ember.feedAgain());
        let again;
        const waits = new Promise((done) => { again = done; });
        await context.route(/\/r\/test\/$/, async (route) => { if (route.request().resourceType() !== 'document') await waits; return route.fallback(); });
        await page.goto('https://old.reddit.com/r/all/');
        await ready(page);
        await page.goto('https://old.reddit.com/r/test/');
        await ready(page);
        await page.evaluate(() => window.scrollTo(0, 400));
        await wait(page, 200);
        again();
        await wait(page, 800);
        check('...a newer copy whose only other posts are read ones is not offered', await page.locator('#ember-feed-news').count() === 0 && !(await names(page)).includes('p2'), await names(page));
      }),

      // ---- the app does not know for a moment (its list is being mended): nothing comes back for that reason
      start({ set: { hideRead: true }, feedHtml: paged(1) }, '/r/test/', async (page) => {
        await openThing(page, 'p4');
        await page.reload();
        await ready(page);
        await page.evaluate(() => { const real = window.EmberReads.ask; window.__real = real; window.EmberReads.ask = function (k, m) { return m.split(' ').map(function () { return '?'; }).join(''); }; window.__ember.askReadAgain(); });
        check('the app cannot say just now: a hidden post stays hidden', !(await names(page)).includes('p4') && await line(page) === '1 read post hidden', await line(page));
        await page.evaluate(() => { window.EmberReads.ask = window.__real; window.__ember.askReadAgain(); });
        check('...and it is asked again as soon as it can', !(await names(page)).includes('p4') && (await readNow(page)).includes('p4'));
      }),
      start({ set: {}, feedHtml: paged(1), first: "window.__silent = true; (function () { var real = window.EmberReads.ask; window.EmberReads.ask = function (k, m) { return window.__silent ? '' : real.call(this, k, m); }; })(); if (!localStorage.getItem('test-once')) localStorage.setItem('test-once', '1');" }, '/r/test/', async (page) => {
        await openThing(page, 'p4');
        await page.reload();
        await ready(page);
        const at = await readNow(page);
        await page.evaluate(() => { window.__silent = false; window.__ember.askReadAgain(); });
        check('the app cannot say as the page is drawn, and a moment later it can: the title dims then', at.length === 0 && (await readNow(page)).join() === 'p4', [at, await readNow(page)]);
      }),

      // ---- a page that was put aside whole asks again when it comes back
      start({ set: {}, feedHtml: paged(1) }, '/r/test/', async (page) => {
        await openThing(page, 'p4');
        await page.evaluate(() => { localStorage.removeItem('test-reads:me'); window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
        check('a page that comes back whole asks the app again', (await readNow(page)).length === 0, await readNow(page));
      })
    ]);
  };

  // ------------------------------------------------------------- hidereadload

  tests.hidereadload = async (browser) => {
    const world0 = app({ feedHtml: () => feed(many(1, 500)) });
    const first = await open(browser, theme, world0, '/r/test/');
    await ready(first.page);
    // (The question a page asks holds the marks of what it drew: that is how this test learns them.)
    const marksOf = await first.page.evaluate(() => {
      const out = {};
      const real = window.EmberReads.ask;
      const cards = [...document.querySelectorAll('#siteTable > .ember-card')];
      let asked = [];
      window.EmberReads.ask = function (key, marks) { asked = asked.concat(marks.split(' ')); return real.call(this, key, marks); };
      window.__ember.askReadAgain();
      window.EmberReads.ask = real;
      // Two marks for each of these posts (itself, and where it leads), in the order they are drawn.
      cards.forEach((c, i) => { out[c.getAttribute('data-fullname').slice(3)] = asked.slice(i * 2, i * 2 + 2); });
      return { out, n: asked.length, cards: cards.length };
    });
    await first.context.close();
    check('(each post has two marks of its own)', marksOf.n === 2 * marksOf.cards && marksOf.cards === 500, [marksOf.n, marksOf.cards]);
    const readUpTo = (test) => { const list = []; for (const id in marksOf.out) if (test(parseInt(id.slice(1), 10))) list.push(marksOf.out[id][0]); return list; };
    const withRead = (list) => `localStorage.setItem('test-reads:me', ${JSON.stringify(JSON.stringify(list))});`;

    // ---- nearly everything read: the same limit as ever, and a way on
    for (const [what, path, keep, left] of [['nearly every post', '/r/test/', (i) => i % 25 === 4, 1], ['every single post', '/', () => false, 0]]) {
      const world = app({ set: { hideRead: true }, feedHtml: paged(20), first: '' });
      world.before = `if (!localStorage.getItem('test-reads:me')) ${withRead(readUpTo((i) => !keep(i)))}` + world.before;
      const { context, page } = await open(browser, theme, world, path);
      await ready(page);
      await page.waitForFunction(() => /Paused/.test((document.querySelector('.ember-more') || {}).textContent), null, { timeout: 20000 });
      const asked = feeds(world).length;
      check(what + ' read: the first page and three more, then it waits for a tap', asked === 5, feeds(world));
      check('...says how many, with a way on and a way to see them', (await names(page)).length === 4 * left && await line(page) === (100 - 4 * left) + ' read posts hidden' && await ways(page) === 'Show read posts' && (await page.locator('.ember-more').textContent()).includes('Load more'), [await names(page), await line(page), await page.locator('.ember-more').textContent()]);
      await page.screenshot({ path: `${SHOTS}/hideread-${left ? 'nearly' : 'all'}.png` });
      await wait(page, 3500);
      check('...and asks for nothing meanwhile', feeds(world).length === asked, feeds(world));
      await page.evaluate(() => [...document.querySelectorAll('.ember-more .ember-retry')].find((b) => b.textContent === 'Load more').click());
      await page.waitForFunction(() => document.querySelectorAll('#siteTable > .ember-card').length >= 125, null, { timeout: 8000 });
      check('..."Load more" goes on', feeds(world).length > asked, feeds(world).length);
      await page.waitForFunction(() => /Paused/.test((document.querySelector('.ember-more') || {}).textContent), null, { timeout: 20000 });
      // Away and Back, twice: the limit it had come to still holds.
      const counts = [];
      for (let k = 0; k < 2; k++) {
        await page.goto('https://old.reddit.com/user/alice/');
        await ready(page);
        const before = feeds(world).length;
        await page.goBack();
        await ready(page);
        await wait(page, 3500);
        counts.push(feeds(world).length - before);
      }
      check('...paused again, away and Back: still paused, and no page after the first is asked for', counts.every((n) => n <= 1) && /Paused/.test(await page.locator('.ember-more').textContent()) && (await page.locator('.ember-more').textContent()).includes('Load more'), [counts, await page.locator('.ember-more').textContent()]);
      await context.close();
    }

    // ---- hidden or not, a feed asks for exactly as much when nothing in it is read
    {
      const counts = [];
      for (const set of [{}, { hideRead: true }]) {
        const world = app({ set, feedHtml: paged(3) });
        const { context, page } = await open(browser, theme, world, '/r/test/');
        await ready(page);
        await wait(page, 600);
        counts.push(feeds(world).length);
        await context.close();
      }
      check('a feed with nothing read in it asks for exactly as much either way', counts[0] === counts[1], counts);
    }

    // ---- turned on with everything on screen read: nothing loads by itself
    {
      const world = app({ feedHtml: paged(3) });
      world.before = withRead(readUpTo((i) => i <= 25)) + world.before;
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await ready(page);
      await push(page, { hideRead: true });
      await wait(page, 600);
      const asked = feeds(world).length;
      check('turned on where everything is read: nothing is loaded by it', asked === 2 && (await names(page)).length === 0 && await ways(page) === 'Load more,Show read posts', [feeds(world), await ways(page)]);
      await page.locator('.ember-hid-line .ember-retry', { hasText: 'Load more' }).tap();
      await page.waitForFunction(() => document.querySelectorAll('#siteTable > .ember-card').length === 50);
      check('..."Load more" brings one page', feeds(world).length === 3 && (await names(page)).length === 25, feeds(world));
      await context.close();
    }

    // ---- together with the list of hidden subreddits
    {
      const subs = (i) => ({ sub: i % 5 === 0 ? 'cats' : 'news' });
      const world = app({ set: { hideRead: true, hidden: ['cats'] }, feedHtml: paged(1, subs) });
      // Read: 1 to 10, of which 5 and 10 are in r/cats as well. (A mark is the post's own number, whatever its subreddit.)
      world.before = withRead(readUpTo((i) => i <= 10)) + world.before;
      const { context, page } = await open(browser, theme, world, '/r/all/');
      await ready(page);
      const both = await names(page);
      check('read and in a hidden subreddit: out once, counted once', both.length === 12 && await line(page) === '13 posts hidden: 8 you have read, 5 by your list', [both.length, await line(page)]);
      await push(page, { hidden: ['cats'] });
      check('read posts shown: the list still holds', (await names(page)).length === 20 && !(await names(page)).includes('p5') && await line(page) === '5 posts hidden by your list' && await ways(page) === '', [await line(page), await ways(page)]);
      await push(page, { hideRead: true });
      check('the list emptied: read ones still out, those that were both included', (await names(page)).length === 15 && !(await names(page)).includes('p5') && await line(page) === '10 read posts hidden', await line(page));
      await push(page, { hideRead: true, hidden: ['cats'] });
      check('both again: as at first', (await names(page)).join() === both.join());
      await push(page, {});
      check('neither: everything', (await names(page)).length === 25 && await line(page) === '');
      await context.close();
      // On a subreddit the list does nothing, and read posts are still left out.
      const other = app({ set: { hideRead: true, hidden: ['cats'] }, feedHtml: paged(1, subs) });
      other.before = withRead(readUpTo((i) => i <= 10)) + other.before;
      const plain = await open(browser, theme, other, '/r/news/');
      await ready(plain.page);
      check('in a subreddit: only the read ones are out', (await names(plain.page)).length === 15 && await line(plain.page) === '10 read posts hidden', await line(plain.page));
      await plain.context.close();
    }

    // ---- Reddit's own page (Fast loading off)
    {
      const world = app({ set: { hideRead: true, off: ['feed'] }, noShell: /^\/r\/test/, slow: 300 });
      world.noShellHtml = feed(many(1, 25));
      world.before = `if (!localStorage.getItem('test-reads:me')) ${withRead(readUpTo((i) => i % 2 === 0))}` + world.before;
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await noOutside(context);
      await ready(page);
      check("Reddit's own page: read posts are out there too", (await names(page)).length === 13 && await line(page) === '12 read posts hidden', [await names(page), await line(page)]);
      check('...and none of them flashes by', await page.evaluate(() => !window.__seen.p2 && !window.__seen.p24));
      await openThing(page, 'p3');
      check('...one you open stays', (await names(page)).includes('p3'));
      await push(page, { off: ['feed'] });
      check('...shown again, all of them', (await names(page)).length === 25 && await line(page) === '');
      await push(page, { off: ['feed'], hideRead: true });
      check('...hidden again', (await names(page)).length === 12, (await names(page)).length);
      await context.close();
    }

    // ---- where nothing is ever left out
    for (const path of ['/search?q=cats', '/user/alice/', '/user/me/saved/', '/message/inbox/']) {
      const world = app({ set: { hideRead: true } });
      const { context, page } = await open(browser, theme, world, path);
      await page.waitForSelector('.ember-card, .ember-pc', { state: 'attached' });
      await wait(page, 300);
      const count = await page.evaluate(() => document.querySelectorAll('.ember-card, .ember-pc').length);
      // Everything there is marked read, then asked for again.
      await page.evaluate(() => {
        const real = window.EmberReads.ask;
        window.EmberReads.ask = function (key, marks) { return marks.split(' ').map(function () { return '1'; }).join(''); };
        window.__ember.askReadAgain();
        window.EmberReads.ask = real;
      });
      await push(page, { hideRead: false });
      await push(page, { hideRead: true });
      const now = await page.evaluate(() => [...document.querySelectorAll('.ember-card, .ember-pc')].filter((c) => c.offsetHeight > 0).length);
      check(path + ': nothing is ever left out', count > 0 && now === count && await page.locator('.ember-hid-read, .ember-hid-line').count() === 0, [count, now]);
      await context.close();
    }
  };

  // ------------------------------------------------------------------ small signs and words, in every theme

  tests.signs = async (browser) => {
    const wear = (page, t) => page.evaluate((t) => window.__ember.setTheme(t), t);
    /** How well one colour reads on another, both as the page gives them. */
    const reads = (page, find) => page.evaluate((find) => {
      const number = (c) => c.match(/[\d.]+/g).map(Number);
      const light = (c) => { const p = number(c).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]; };
      const over = (node) => {   // what is really behind it, washes included
        const stack = [];
        for (let n = node; n; n = n.parentElement) { const c = number(getComputedStyle(n).backgroundColor); if (c.length < 4 || c[3] > 0) { stack.push(c); if (c.length < 4) break; } }
        return stack.reverse().reduce((under, c) => c.length < 4 ? c : under.map((v, i) => v * (1 - c[3]) + c[i] * c[3]), [0, 0, 0]);
      };
      const node = document.querySelector(find.on);
      const ink = find.sign ? getComputedStyle(node, '::before').backgroundColor : getComputedStyle(node).color;
      const a = light(ink), b = light(`rgb(${over(node).slice(0, 3).join()})`);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    }, find);

    {
      const { context, page } = await open(browser, theme, {}, '/search?q=cats');
      await page.waitForSelector('.ember-search-go');
      const low = [];
      for (const t of themes) { await wear(page, t); const v = await reads(page, { on: '.ember-search-go', sign: true }); if (v < 3.5) low.push(`${t.id} ${v.toFixed(2)}`); }
      check('the sign on the search button can be seen in every theme', low.length === 0, low);
      await context.close();
    }
    {
      const { context, page } = await open(browser, theme, {}, '/message/inbox/');
      await page.waitForSelector('.ember-pc.ember-unread .ember-new', { state: 'attached' });
      const low = [];
      for (const t of themes) { await wear(page, t); const v = await reads(page, { on: '.ember-pc.ember-unread .ember-new' }); if (v < 4.5) low.push(`${t.id} ${v.toFixed(2)}`); }
      check('"New" on an unread message can be read in every theme', low.length === 0, low);
      await context.close();
    }
    {
      const { context, page } = await open(browser, theme, {}, '/r/test/comments/abc123/a_title/');
      await page.waitForSelector('.ember-c .md', { state: 'attached' });
      const lines = await page.evaluate(() => {
        const md = document.querySelector('.ember-c .md');
        md.insertAdjacentHTML('beforeend', '<blockquote><p>Quiet words with <a id="t-link" href="https://example.com/">a link</a> and <a id="t-hidden" href="/s" title="words">hidden</a></p></blockquote><p><a id="t-plain" href="https://example.com/">a link</a></p>');
        return ['t-link', 't-hidden', 't-plain'].map((id) => getComputedStyle(document.getElementById(id)).textDecorationLine);
      });
      check('a link in a quote is underlined; a hidden text and a link elsewhere are not', lines.join() === 'underline,none,none', lines);
      await context.close();
    }
  };

  return tests;
};

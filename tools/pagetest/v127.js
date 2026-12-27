// 1.27: subreddits hidden from r/all and Popular.
//   hide      what is left out and where, the line that says so, saved copies, Back, page loads
//   hidehold  press and hold, the sheet, Undo, and everything a touch must still do
const { thing, redditPage } = require('./mock.js');
module.exports = ({ check, open, css, notes, themes, strayColours, SHOTS }) => {
  const theme = themes[0];
  const tests = {};
  const wait = (page, ms) => page.waitForTimeout(ms);

  /** A feed page made of posts from these subreddits. `from` numbers its first post; `next` is the address of the next page. */
  function feedOf(subs, from, next) {
    const items = subs.map((sub, i) => thing((from === undefined ? 1 : from) + i, sub, 'alice', i % 2 === 0)).join('');
    const nav = next ? `<div class="nav-buttons"><span class="nextprev">view more: <a href="https://old.reddit.com${next}" rel="nofollow next">next</a></span></div>` : '';
    return redditPage('listing-page', `<div id="siteTable" class="sitetable linklisting">${items}${nav}</div>`);
  }
  const mix = (n, every, name) => Array.from({ length: n }, (_, i) => (i % every === every - 1 ? name : 'keep' + (i % 3)));
  /** Pages of 25, `count` of them, each from subs(pageNumber). */
  const paged = (subs, count) => (url) => {
    const n = parseInt((/^t3_page(\d+)$/.exec(url.searchParams.get('after') || '') || [0, '1'])[1], 10);
    return feedOf(subs(n), (n - 1) * 25 + 1, n < count ? `${url.pathname}?count=${n * 25}&after=t3_page${n + 1}` : '');
  };
  const seen = (page) => page.evaluate(() => [...document.querySelectorAll('#siteTable > .ember-card')].filter((c) => c.offsetHeight > 0).map((c) => c.querySelector('.ember-sub').textContent.slice(2)));
  const line = (page) => page.evaluate(() => { const l = document.querySelector('.ember-hid-line'); return l ? l.textContent : ''; });
  const feeds = (world) => world.log.filter((l) => /^GET \/r\/(all|popular)\/(\?|$)/.test(l));
  // (Every document is asked for once as the bare page; what counts is what the page then asks for.)
  const loads = (world, documents) => feeds(world).length - documents;
  const push = (page, set) => page.evaluate((set) => { window.__emberSet = set; return window.__ember.setOptions(set); }, set);
  const hidden = (...names) => ({ hidden: names });
  const topOf = (page, id) => page.evaluate((id) => Math.round(document.querySelector(`[data-fullname="${id}"]`).getBoundingClientRect().top), id);
  const ready = async (page) => { await page.waitForSelector('.ember-card', { state: 'attached' }); await wait(page, 250); };

  tests.hide = async (browser) => {
    // ---- which feeds
    const subs = ['Cats', 'news', 'cats', 'pics', 'CATS', 'news'];
    for (const [path, filtered] of [['/r/all/', true], ['/r/popular/', true], ['/r/all/new/', true], ['/r/ALL/', true], ['/', false], ['/r/cats/', false], ['/r/allthings/', false], ['/user/me/m/mine/', false]]) {
      const { context, page } = await open(browser, theme, { feedHtml: () => feedOf(subs), set: hidden('cAts') }, path);
      await ready(page);
      const got = await seen(page);
      check(path + (filtered ? ' leaves the hidden subreddit out, whatever the capitals' : ' shows everything'), got.length === (filtered ? 3 : 6) && got.some((s) => /cats/i.test(s)) !== filtered, got);
      check('...' + (filtered ? 'and says how many' : 'with no line about it'), await line(page) === (filtered ? '3 posts hidden by your list' : ''), await line(page));
      await context.close();
    }
    {
      const { context, page } = await open(browser, theme, { set: hidden('test') }, '/message/inbox/');
      await page.waitForSelector('.ember-pc');
      check('the inbox shows everything', await page.locator('.ember-pc:visible').count() >= 3 && await page.locator('.ember-hid').count() === 0);
      await context.close();
    }
    for (const path of ['/search?q=cats', '/user/alice/']) {
      const { context, page } = await open(browser, theme, { set: hidden('test') }, path);
      await ready(page);
      check(path + ' shows everything', (await seen(page)).includes('test') && await page.locator('.ember-hid').count() === 0, await seen(page));
      await context.close();
    }
    {
      const { context, page } = await open(browser, theme, { feedHtml: () => feedOf(['news', 'cats', 'pics']), set: hidden('cats', '__proto__', 'constructor') }, '/r/all/');
      await ready(page);
      check('one post: "1 post hidden by your list"', await line(page) === '1 post hidden by your list', await line(page));
      await push(page, { hidden: ['no good', 7, null, 'NEWS'] });
      check('a changed list shows at once: one back, another gone', (await seen(page)).join() === 'cats,pics', await seen(page));
      await push(page, {});
      check('an empty list shows everything, and the line goes', (await seen(page)).length === 3 && await line(page) === '');
      await context.close();
    }

    // ---- Reddit's own page (Fast loading off)
    {
      const flash = () => {
        window.__flash = [];
        const look = () => { for (const t of document.querySelectorAll('.thing[data-subreddit="cats"]')) if (t.offsetHeight > 0) window.__flash.push(t.id || t.dataset.fullname); requestAnimationFrame(look); };
        requestAnimationFrame(look);
      };
      const world = { noShell: /^\/r\/all/, noShellHtml: feedOf(['cats', 'news', 'cats', 'pics', 'cats'], 1), set: hidden('cats'), slow: 300, before: '(' + flash + ')();' };
      const { context, page } = await open(browser, theme, world, '/r/all/');
      await ready(page);
      check("on Reddit's own page the list applies too", (await seen(page)).join() === 'news,pics' && await line(page) === '3 posts hidden by your list', [await seen(page), await line(page)]);
      check('...and a hidden post never flashes by while the page arrives', (await page.evaluate(() => window.__flash.length)) === 0);
      await push(page, {});
      check('...and shows again when taken off', (await seen(page)).length === 5, await seen(page));
      await context.close();
    }

    // ---- nearly everything hidden: no more requests than the limits allow, and no loop
    for (const [what, sub, left] of [['nearly every post', (n) => Array.from({ length: 25 }, (_, i) => (i === 3 ? 'keep' : 'cats')), 1], ['every single post', () => Array(25).fill('cats'), 0]]) {
      const world = { feedHtml: paged(sub, 50), set: hidden('cats') };
      const { context, page } = await open(browser, theme, world, '/r/all/');
      await ready(page);
      await page.waitForFunction(() => /Paused/.test((document.querySelector('.ember-more') || {}).textContent), null, { timeout: 20000 });
      const asked = loads(world, 1);
      check(what + ' hidden: the first page and three more, then it waits for a tap', asked === 4, feeds(world));
      check('...with what is left, the number, and a way on', (await seen(page)).length === 4 * left && await line(page) === (100 - 4 * left) + ' posts hidden by your list' && await page.locator('.ember-more .ember-retry').count() === 1, [await seen(page), await line(page)]);
      await wait(page, 4000);
      check('...and nothing more is asked for meanwhile', loads(world, 1) === asked, feeds(world));
      if (left) await page.screenshot({ path: `${SHOTS}/hide-nearly-all.png` });
      await context.close();
    }
    {
      // The same feed with and without a list whose posts it does not have: the same requests.
      const counts = [];
      for (const set of [undefined, hidden('cats')]) {
        const world = { feedHtml: paged(() => mix(25, 5, 'dogs'), 3), set };
        const { context, page } = await open(browser, theme, world, '/r/all/');
        await ready(page);
        await wait(page, 600);
        counts.push(loads(world, 1));
        await context.close();
      }
      check('a feed with nothing to leave out asks for exactly as much as before', counts[0] === counts[1] && counts[0] === 1, counts);
    }

    // ---- hiding part-way down: nothing jumps, nothing is loaded; later pages, Back and saved copies
    for (const layout of ['cards', 'compact']) {
      const world = { feedHtml: paged(() => mix(25, 4, 'cats'), 4), set: { layout } };
      const { context, page } = await open(browser, theme, world, '/r/all/');
      await ready(page);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForFunction(() => document.querySelectorAll('#siteTable > .ember-card').length === 50, null, { timeout: 15000 });
      await wait(page, 300);
      await page.evaluate(() => { const c = document.querySelector('[data-fullname="t3_p26"]'); window.scrollTo(0, c.getBoundingClientRect().top + scrollY - 60); });
      await wait(page, 300);
      const before = await topOf(page, 't3_p26');
      const asked = loads(world, 1);
      await push(page, { layout, hidden: ['cats'] });
      const after = await topOf(page, 't3_p26');
      check(layout + ': hiding part-way down leaves the post you are at where it is', Math.abs(before - after) <= 1, [before, after]);
      check('...and takes the posts out of every page there is', !(await seen(page)).includes('cats') && await line(page) === '12 posts hidden by your list', await line(page));
      await wait(page, 500);
      check('...and does not settle anywhere else a moment later', Math.abs(await topOf(page, 't3_p26') - before) <= 1);
      check('...asking Reddit for nothing', loads(world, 1) === asked, feeds(world));
      await push(page, { layout });
      check('...shown again, it is still where it was', Math.abs(await topOf(page, 't3_p26') - before) <= 1 && (await seen(page)).includes('cats'));

      // the very post at the top of the screen is one of those that go
      await page.evaluate(() => { const c = document.querySelector('[data-fullname="t3_p29"]'); window.scrollTo(0, c.getBoundingClientRect().top + scrollY - 5); });
      await wait(page, 200);
      const next = await topOf(page, 't3_p30');
      await push(page, { layout, hidden: ['cats'] });
      check('the post at the top of the screen goes: the one after it stays put', (await page.evaluate(() => document.querySelector('[data-fullname="t3_p29"]').offsetHeight)) === 0 && Math.abs(await topOf(page, 't3_p30') - next) <= 1, [next, await topOf(page, 't3_p30')]);

      // the next page still loads by itself, filtered
      await page.evaluate(() => { window.dispatchEvent(new Event('touchmove')); window.scrollTo(0, document.body.scrollHeight); });
      await page.waitForFunction(() => document.querySelectorAll('#siteTable > .ember-card').length === 75, null, { timeout: 15000 });
      check('the next page still loads by itself, with the hidden ones left out', !(await seen(page)).includes('cats') && (await seen(page)).length === 57, (await seen(page)).length);
      await wait(page, 200);

      // Away to another page and Back
      await page.evaluate(() => { const c = document.querySelector('[data-fullname="t3_p51"]'); window.scrollTo(0, c.getBoundingClientRect().top + scrollY - 60); });
      await wait(page, 200);
      const left = await topOf(page, 't3_p51');
      const askedThen = feeds(world).length;
      await page.goto('https://old.reddit.com/user/alice/');
      await ready(page);
      await page.goBack();
      await ready(page);
      await wait(page, 500);
      // (A page made anew starts with the list as the app gives it: here, none. So this is also "taken off meanwhile".)
      check('Back: the same post at the same place, though the list changed meanwhile', Math.abs(await topOf(page, 't3_p51') - left) <= 2 && (await seen(page)).length === 75, [left, await topOf(page, 't3_p51'), (await seen(page)).length]);
      check('...with only the bare page asked for', feeds(world).length === askedThen + 1, feeds(world));
      await context.close();
    }

    // ---- hidden from the panel, and shown again, while a post is open over the feed
    for (const [what, was, now] of [['hidden', [], ['cats']], ['shown again', ['cats'], []]]) {
      const world = { feedHtml: paged(() => mix(25, 4, 'cats'), 1), set: { hidden: was } };
      const { context, page } = await open(browser, theme, world, '/r/all/');
      await ready(page);
      await page.evaluate(() => { const c = document.querySelector('[data-fullname="t3_p15"]'); window.scrollTo(0, c.getBoundingClientRect().top + scrollY - 80); });
      await wait(page, 300);
      const before = await topOf(page, 't3_p15');
      await page.locator('[data-fullname="t3_p15"] .ember-title').tap();
      await page.waitForSelector('.ember-post');
      await wait(page, 300);
      await push(page, { hidden: now });
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('.ember-post'));
      await wait(page, 900);
      check(what + ' while a post was open: Back finds the feed at the same post', Math.abs(await topOf(page, 't3_p15') - before) <= 1, [before, await topOf(page, 't3_p15')]);
      check('...and the browser keeps places as usual again', await page.evaluate(() => history.scrollRestoration) === 'auto');
      await context.close();
    }

    // ---- a change that leaves nothing at all: a way on
    {
      const world = { feedHtml: paged((n) => Array(25).fill(n === 1 ? 'cats' : 'news'), 3) };
      const { context, page } = await open(browser, theme, world, '/r/all/');
      await ready(page);
      await push(page, { hidden: ['cats'] });
      await wait(page, 500);
      check('everything there goes at once: nothing is loaded, and "Load more" is offered', loads(world, 1) === 1 && (await seen(page)).length === 0 && await page.locator('.ember-hid-line .ember-retry').textContent() === 'Load more', feeds(world));
      await page.locator('.ember-hid-line .ember-retry').tap();
      await page.waitForFunction(() => document.querySelectorAll('#siteTable > .ember-card').length === 50);
      check('...which brings the next page, once', loads(world, 1) === 2 && (await seen(page)).length === 25 && await page.locator('.ember-hid-line .ember-retry').count() === 0, feeds(world));
      await context.close();
    }

    // ---- hidden while you were away, the very post you left at included; a saved copy opened afresh
    {
      const world = { feedHtml: paged(() => mix(25, 4, 'cats'), 4) };
      const { context, page } = await open(browser, theme, world, '/r/all/');
      await ready(page);
      await page.evaluate(() => { const c = document.querySelector('[data-fullname="t3_p12"]'); window.scrollTo(0, c.getBoundingClientRect().top + scrollY + 5); });
      await wait(page, 200);
      await page.goto('https://old.reddit.com/r/cats/');
      await ready(page);
      await context.addInitScript('window.__emberSet = { hidden: ["cats"] };');
      // (Scripts run in the order they were added: this one tells the page once Ember is there.)
      await context.addInitScript('window.__ember && window.__ember.setOptions(window.__emberSet);');
      await page.goBack();
      await ready(page);
      await wait(page, 500);
      const at = await topOf(page, 't3_p13');
      check('Back to a post that has been hidden meanwhile: the one after it takes its place', at >= -160 && at <= 60 && await page.evaluate(() => scrollY) > 300, [at, await page.evaluate(() => scrollY)]);
      check('...and the saved copy has none of them', !(await seen(page)).includes('cats'), await seen(page));
      // the saved copy is shown while Reddit is still being asked
      let let_go;
      const held = new Promise((r) => { let_go = r; });
      await context.route(/\/r\/all\/$/, async (route) => { if (route.request().resourceType() !== 'document') await held; return route.fallback(); });
      await page.goto('https://old.reddit.com/r/popular/');
      await ready(page);
      await page.goto('https://old.reddit.com/r/all/');
      await ready(page);
      check('a feed opened from its saved copy leaves them out from the start', (await seen(page)).length === 19 && !(await seen(page)).includes('cats'), await seen(page));
      let_go();
      await context.close();
    }

    // ---- new posts that are all hidden are not offered
    for (const [extra, offered] of [['cats', false], ['pics', true]]) {
      let round = 0;
      const world = { feedHtml: () => (++round === 1 ? feedOf(mix(25, 4, 'cats'), 1) : feedOf([extra].concat(mix(25, 4, 'cats')), 0)), set: hidden('cats') };
      const { context, page } = await open(browser, theme, world, '/r/all/');
      await ready(page);
      let go;
      const held = new Promise((r) => { go = r; });
      await context.route(/\/r\/all\/$/, async (route) => { if (route.request().resourceType() !== 'document') await held; return route.fallback(); });
      await page.goto('https://old.reddit.com/r/all/');
      await ready(page);
      await page.evaluate(() => window.scrollTo(0, 400));
      await wait(page, 150);
      go();
      await wait(page, 500);
      check('a newer copy whose only news is ' + (offered ? 'a post you can see is offered' : 'a hidden post is not offered'), (await page.locator('#ember-feed-news').count() === 1) === offered);
      await context.close();
    }
  };

  // ---------------------------------------------------------------- holding a post

  tests.hidehold = async (browser) => {
    async function finger(context, page) {
      const cdp = await context.newCDPSession(page);
      const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ x: p[0], y: p[1], id: i })) });
      return { down: (x, y) => send('touchStart', [[x, y]]), two: (a, b) => send('touchStart', [a, b]), move: (x, y) => send('touchMove', [[x, y]]), up: () => send('touchEnd', []) };
    }
    const middle = (page, sel) => page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel);
    const sheet = (page) => page.locator('.ember-sheet').count();
    const first = (page) => page.evaluate(() => { window.__notes.length = 0; });
    const subs = ['news', 'Cats', 'pics', 'cats'].concat(mix(21, 4, 'cats'));

    for (const layout of ['cards', 'compact']) {
      const world = { feedHtml: paged(() => subs, 2), set: { layout } };
      const { context, page } = await open(browser, theme, world, '/r/all/');
      await ready(page);
      const touch = await finger(context, page);
      const title = '[data-fullname="t3_p2"] .ember-title';
      let [x, y] = await middle(page, title);
      await first(page);
      const asked = world.log.length;
      await touch.down(x, y);
      await wait(page, 250);
      check(layout + ': a short rest is not a hold', await sheet(page) === 0);
      await page.waitForSelector('.ember-sheet');
      check(layout + ': holding a post offers to hide its subreddit', /Hide r\/Cats from All/.test(await page.locator('.ember-sheet').textContent()), await page.locator('.ember-sheet').textContent());
      check('...with one buzz, and no pull to refresh meanwhile', (await notes(page, 'held')).length === 1 && (await notes(page, 'nopull')).map((n) => n.on).join() === 'true', await notes(page, 'nopull'));
      await touch.up();
      await wait(page, 300);
      check('...lifting the finger opens nothing and closes nothing', await sheet(page) === 1 && await page.locator('.ember-post').count() === 0 && page.url().endsWith('/r/all/'));
      const stray = await strayColours(page, theme);
      delete stray['backgroundColor rgba(0, 0, 0, 0.55)'];       // the shade behind every sheet
      check('the sheet has no stray colours', Object.keys(stray).length === 0, stray);
      await page.screenshot({ path: `${SHOTS}/hide-sheet-${layout}.png` });
      await page.locator('.ember-hide-row').tap();
      await page.waitForSelector('#ember-undo');
      check('choosing it takes the posts away at once', !(await seen(page)).some((s) => /cats/i.test(s)) && await sheet(page) === 0, await seen(page));
      const told = await notes(page, 'hidesub');
      check('...tells the app, once', told.length === 1 && told[0].sub === 'Cats' && told[0].on === true, told);
      check('...lets a pull refresh again', (await notes(page, 'nopull')).map((n) => n.on).join() === 'true,false', await notes(page, 'nopull'));
      check('...and asks Reddit for nothing', world.log.length === asked, world.log.slice(asked));
      check('a note says so, with Undo', /r\/Cats is hidden from All/.test(await page.locator('#ember-undo').textContent()));
      const button = await page.locator('.ember-undo-button').boundingBox();
      const high = (await page.locator('#ember-undo').boundingBox()).height;
      check('...on one line, big enough for a finger, on the screen', high < 50 && button.height >= 44 && button.width >= 60 && button.x + button.width <= 412, button);
      await page.screenshot({ path: `${SHOTS}/hide-undo-${layout}.png` });
      await page.locator('.ember-undo-button').tap();
      await wait(page, 100);
      check('Undo brings them back and tells the app', (await seen(page)).length === 25 && (await notes(page, 'hidesub')).map((n) => n.on).join() === 'true,false' && await page.locator('#ember-undo').count() === 0);

      // part-way down: Undo returns to exactly the same place
      await page.evaluate(() => { const c = document.querySelector('[data-fullname="t3_p12"]'); window.scrollTo(0, c.getBoundingClientRect().top + scrollY - 200); });
      await wait(page, 400);
      const was = await page.evaluate(() => scrollY);
      const there = await topOf(page, 't3_p11');
      const cat = await page.evaluate(() => [...document.querySelectorAll('.ember-card')].find((c) => /cats/i.test(c.querySelector('.ember-sub').textContent) && c.getBoundingClientRect().top > 60).getAttribute('data-fullname'));
      [x, y] = await middle(page, `[data-fullname="${cat}"] .ember-title`);
      await touch.down(x, y);
      await page.waitForSelector('.ember-sheet');
      await touch.up();
      await page.locator('.ember-hide-row').tap();
      await page.waitForSelector('#ember-undo');
      check('part-way down: what you were reading does not move', Math.abs(await topOf(page, 't3_p11') - there) <= 1, [there, await topOf(page, 't3_p11')]);
      await page.locator('.ember-undo-button').tap();
      await wait(page, 200);
      check('...and Undo puts everything back where it was', Math.abs(await page.evaluate(() => scrollY) - was) <= 1, [was, await page.evaluate(() => scrollY)]);
      check('...still asking Reddit for nothing', world.log.length === asked, world.log.slice(asked));

      // Back closes the sheet and hides nothing
      [x, y] = await middle(page, `[data-fullname="${cat}"] .ember-title`);
      await touch.down(x, y);
      await page.waitForSelector('.ember-sheet');
      await touch.up();
      await page.goBack();
      await wait(page, 200);
      check('Back closes the sheet and hides nothing', await sheet(page) === 0 && (await seen(page)).length === 25 && page.url().endsWith('/r/all/'));

      // ---- what a touch must still do
      await page.evaluate(() => window.scrollTo(0, 0));
      await wait(page, 400);
      await first(page);
      [x, y] = await middle(page, title);
      await touch.down(x, y);
      await wait(page, 100);
      for (let i = 1; i <= 6; i++) { await touch.move(x, y - i * 12); await wait(page, 16); }
      await wait(page, 800);
      check('a finger that scrolls and then rests is not a hold', await sheet(page) === 0 && await page.evaluate(() => scrollY) > 20, await page.evaluate(() => scrollY));
      await touch.up();
      await page.evaluate(() => window.scrollTo(0, 0));
      await wait(page, 300);
      [x, y] = await middle(page, title);
      await touch.down(x, y);
      await wait(page, 60);
      for (let i = 1; i <= 5; i++) { await touch.move(x + i * 16, y); await wait(page, 16); }
      await wait(page, 700);
      await touch.up();
      check('a swipe to the right still opens the menu, and no sheet', (await notes(page, 'menu')).length === 1 && await sheet(page) === 0, await notes(page, 'menu'));
      await touch.two([x, y], [x + 60, y + 60]);
      await wait(page, 800);
      check('two fingers are not a hold', await sheet(page) === 0);
      await touch.up();
      for (const part of ['.ember-arrow.up', '.ember-save', '.ember-share']) {
        [x, y] = await middle(page, '[data-fullname="t3_p1"] ' + part);
        await touch.down(x, y);
        await wait(page, 800);
        check('resting on ' + part + ' opens no sheet', await sheet(page) === 0);
        await touch.up();
        await wait(page, 60);
      }
      await wait(page, 200);
      const votes = world.log.filter((l) => /api\/vote/.test(l)).length;
      await page.locator('[data-fullname="t3_p3"] .ember-arrow.up').tap();
      await wait(page, 200);
      check('a tap on an arrow still votes', world.log.filter((l) => /api\/vote/.test(l)).length === votes + 1);
      await page.locator('[data-fullname="t3_p2"] .ember-title').tap();
      await page.waitForSelector('.ember-post');
      check('a tap still opens the post', true);
      [x, y] = await middle(page, '.ember-post .ember-title');
      await touch.down(x, y);
      await wait(page, 800);
      check('holding the post on its own screen offers nothing', await sheet(page) === 0);
      await touch.up();
      await context.close();
    }

    // ---- where the phone itself says "long press" first
    {
      const { context, page } = await open(browser, theme, { feedHtml: () => feedOf(subs) }, '/r/popular/');
      await ready(page);
      const touch = await finger(context, page);
      const [x, y] = await middle(page, '[data-fullname="t3_p2"] .ember-title');
      await touch.down(x, y);
      const stopped = await page.evaluate(() => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.querySelector('[data-fullname="t3_p2"] .ember-title').dispatchEvent(e); return e.defaultPrevented; });
      check("the phone's own long press opens it, in place of the phone's menu", stopped && await sheet(page) === 1);
      await wait(page, 800);
      check('...once', await sheet(page) === 1 && (await notes(page, 'held')).length === 1);
      await touch.up();
      check('words in the feed cannot be selected by the hold', await css(page, '.ember-title', 'userSelect') === 'none');
      await context.close();
    }

    // ---- other feeds offer nothing; Reddit's own page for r/all does
    for (const [path, world, want] of [['/', {}, 0], ['/r/cats/', {}, 0], ['/r/all/', { noShell: /^\/r\/all/, noShellHtml: feedOf(subs) }, 1]]) {
      const { context, page } = await open(browser, theme, Object.assign({ feedHtml: () => feedOf(subs) }, world), path);
      await ready(page);
      const touch = await finger(context, page);
      const [x, y] = await middle(page, '[data-fullname="t3_p2"] .ember-title');
      await touch.down(x, y);
      await wait(page, 850);
      check(path + (want ? " as Reddit's own page offers it too" : ' offers nothing on a hold'), await sheet(page) === want);
      await touch.up();
      if (want) {
        await page.locator('.ember-hide-row').tap();
        await page.waitForSelector('#ember-undo');
        check('...and takes the posts away there', !(await seen(page)).some((s) => /cats/i.test(s)), await seen(page));
      }
      await context.close();
    }

    // ---- the app could not keep it
    {
      const { context, page } = await open(browser, theme, { feedHtml: () => feedOf(subs) }, '/r/all/');
      await ready(page);
      const touch = await finger(context, page);
      const [x, y] = await middle(page, '[data-fullname="t3_p2"] .ember-title');
      await touch.down(x, y);
      await page.waitForSelector('.ember-sheet');
      await touch.up();
      await page.locator('.ember-hide-row').tap();
      await page.waitForSelector('#ember-undo');
      await push(page, { hidden: [] });
      check('should the app refuse, the posts come back and the note goes', (await seen(page)).length === 25 && await page.locator('#ember-undo').count() === 0);
      await context.close();
    }

    // ---- the line, the sheet and the note in every theme
    for (const one of themes) {
      const { context, page } = await open(browser, one, { feedHtml: () => feedOf(['news', 'cats', 'pics']), set: hidden('pics') }, '/r/all/');
      await ready(page);
      const touch = await finger(context, page);
      const [x, y] = await middle(page, '[data-fullname="t3_p2"] .ember-title');
      await touch.down(x, y);
      await page.waitForSelector('.ember-sheet');
      await touch.up();
      await page.locator('.ember-hide-row').tap();
      await page.waitForSelector('#ember-undo');
      const stray = await strayColours(page, one);
      check(one.id + ': no stray colours in the line and the note', Object.keys(stray).length === 0 && await line(page) === '2 posts hidden by your list', stray);
      await context.close();
    }
  };

  return tests;
};

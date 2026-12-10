// Page tests for the patch after 1.20: Edit and Delete on what you wrote yourself
// (whatever Reddit answers when a comment is posted, and whatever name the app
// has for you), the arrow that says a comment folds, no flash of Reddit's own
// look on any page, and Reddit's login page in the app's login screen (no close
// button, no gaps, on one screen).
//
//   node tools/pagetest/run.js mine | foldarrow | noflash | loginfit
//
// run.js hands over its own helpers, so the checks here are counted with the others.
const fs = require('fs');

module.exports = ({ check, open, css, notes, themes, script, hexToRgb, SHOTS }) => {
  const theme = themes[0];
  const wait = (page, ms) => page.waitForTimeout(ms);
  const gets = (world, re) => world.log.filter((l) => l.startsWith('GET ') && re.test(l));
  const POST = '/r/test/comments/p1/title_1/';
  const tests = {};

  /** Writes a comment on the post that is open (or a reply, under the comment named) and posts it. */
  async function say(page, words, under) {
    if (under) await page.locator(`.ember-c[data-fullname="${under}"] > .ember-c-actions .ember-c-reply:not(.ember-own)`).tap();
    else await page.locator('.ember-addbar').tap();
    await page.waitForSelector('.ember-editor:not(.ember-editor-own) textarea');
    await page.locator('.ember-editor:not(.ember-editor-own) textarea').fill(words);
    await page.locator('.ember-editor:not(.ember-editor-own) .ember-editor-post').tap();
    await page.waitForFunction(() => !document.querySelector('.ember-editor:not(.ember-editor-own)'));
    await wait(page, 150);
  }
  const buttonsOf = (node) => node.locator(':scope > .ember-c-actions button').evaluateAll((list) => list.map((b) => b.textContent.trim() || b.className.replace(/ember-/g, '').split(' ').filter((c) => /arrow|up|down|save/.test(c)).join(' ')).filter(Boolean));

  // --------------------------------------------- what you wrote yourself
  tests.mine = async (browser) => {
    // 1. The answer a login kept in cookies really gets: the comment's name is under "id".
    // The app has no name for you yet (its stand-in, "me", is not a name).
    let world = { commentAnswer: 'cookie', set: { me: 'me' } };
    let { context, page } = await open(browser, theme, world, POST);
    await page.waitForSelector('.ember-c');
    check('stand-in name: nobody else\'s comment is taken for yours', await page.locator('button.ember-own').count() === 0, await page.locator('button.ember-own').count());
    await say(page, 'Test');
    let made = page.locator('.ember-c.ember-c-mine').first();
    check('just posted (cookie answer): the comment is there', /Test/.test(await made.locator(':scope > .ember-c-body').innerText()));
    check('just posted (cookie answer): it has Reddit\'s name for it', (await made.getAttribute('data-fullname')) === 't1_n1', await made.getAttribute('data-fullname'));
    let buttons = await buttonsOf(made);
    check('just posted (cookie answer): Edit, Delete, Reply and Save, not only the arrows', ['Edit', 'Delete', 'Reply'].every((b) => buttons.includes(b)) && await made.locator(':scope > .ember-c-actions .ember-save').count() === 1, buttons);
    // Edit: the words as typed are there without asking Reddit for them
    await made.locator(':scope > .ember-c-actions [data-own="edit"]').tap();
    await page.waitForSelector('.ember-editor-own textarea');
    check('just posted: Edit opens with the words as typed, nothing fetched', (await page.locator('.ember-editor-own textarea').inputValue()) === 'Test' && !world.infoAsked && gets(world, /\.json/).length === 1, [world.infoAsked, gets(world, /\.json/)]);
    await page.locator('.ember-editor-own textarea').fill('Test, changed');
    await page.locator('.ember-editor-own .ember-editor-post').tap();
    await page.waitForFunction(() => !document.querySelector('.ember-editor-own'));
    check('just posted: the change goes to Reddit under the right name', world.edits && world.edits.length === 1 && world.edits[0].thing_id === 't1_n1' && world.edits[0].text === 'Test, changed', world.edits);
    check('just posted: and shows as Reddit sends it back', /Test, changed \(as Reddit shows it\)/.test(await made.locator(':scope > .ember-c-body').innerText()), await made.locator(':scope > .ember-c-body').innerText());
    // Delete
    await made.locator(':scope > .ember-c-actions [data-own="delete"]').tap();
    await page.waitForSelector('.ember-sheet-danger');
    await page.locator('.ember-sheet-danger').tap();
    await page.waitForFunction(() => !document.querySelector('.ember-c-mine'));
    check('just posted: Delete goes to Reddit under the right name', world.dels && world.dels.length === 1 && world.dels[0].id === 't1_n1', world.dels);
    // a reply to somebody's comment
    await say(page, 'A reply of mine', 't1_c4');
    made = page.locator('.ember-c[data-fullname="t1_c4"] > .ember-c-kids > .ember-c.ember-c-mine');
    buttons = await made.count() ? await buttonsOf(made) : [];
    check('just posted reply: under the comment, with Edit and Delete', buttons.includes('Edit') && buttons.includes('Delete') && (await made.getAttribute('data-fullname')) === 't1_n2', buttons);
    await context.close();

    // 2. Reddit confirms the comment but says nothing about it: it is looked up on your tap.
    world = { set: { me: 'me' } };
    ({ context, page } = await open(browser, theme, world, POST));
    await page.waitForSelector('.ember-c');
    await say(page, 'Unnamed words');
    made = page.locator('.ember-c.ember-c-mine').first();
    buttons = await buttonsOf(made);
    check('just posted (no answer): still Edit and Delete', buttons.includes('Edit') && buttons.includes('Delete'), buttons);
    check('just posted (no answer): nothing asked of Reddit until you tap', gets(world, /\.json/).length === 1, gets(world, /\.json/));
    await made.locator(':scope > .ember-c-actions [data-own="delete"]').tap();
    await page.waitForSelector('.ember-sheet-danger');
    check('just posted (no answer): one request finds the comment', gets(world, /\.json/).length === 2 && /sort=new/.test(gets(world, /\.json/)[1]), gets(world, /\.json/));
    made = page.locator('.ember-c.ember-c-mine').first();
    check('just posted (no answer): the comment now has its name and all its buttons', (await made.getAttribute('data-fullname')) === 't1_n1' && (await buttonsOf(made)).includes('Reply'), await buttonsOf(made));
    await page.locator('.ember-sheet-danger').tap();
    await page.waitForFunction(() => !document.querySelector('.ember-c-mine'));
    check('just posted (no answer): Delete goes to Reddit under the name found', world.dels && world.dels[0].id === 't1_n1', world.dels);
    await context.close();

    // 2b. The same, when Reddit has not listed the comment yet: said plainly, and the buttons stay.
    world = { set: { me: 'me' } };
    ({ context, page } = await open(browser, theme, world, POST));
    await page.waitForSelector('.ember-c');
    await say(page, 'Not listed yet');
    world.made = [];
    await page.locator('.ember-c.ember-c-mine [data-own="edit"]').first().tap();
    await page.waitForSelector('.ember-toast', { timeout: 5000 }).catch(() => {});
    check('not listed yet: a message, no editor, buttons stay', await page.locator('.ember-editor-own').count() === 0 && await page.locator('.ember-c.ember-c-mine [data-own="edit"]').count() === 1);
    await context.close();

    // 3. Reddit sends the comment itself.
    world = { commentAnswer: 'full', set: { me: 'someone' }, commentAuthor: 'someone' };
    ({ context, page } = await open(browser, theme, world, POST));
    await page.waitForSelector('.ember-c');
    await say(page, 'Whole answer');
    made = page.locator('.ember-c.ember-c-mine').first();
    buttons = await buttonsOf(made);
    check('just posted (whole answer): Edit, Delete, Reply', ['Edit', 'Delete', 'Reply'].every((b) => buttons.includes(b)) && (await made.getAttribute('data-fullname')) === 't1_n1', buttons);
    check('just posted (whole answer): your name on it', (await made.locator(':scope > .ember-c-head .ember-c-author').textContent()) === 'someone');
    // after opening the post again, from Reddit's data
    await page.reload();
    await page.waitForSelector('.ember-c[data-fullname="t1_n1"]');
    buttons = await buttonsOf(page.locator('.ember-c[data-fullname="t1_n1"]'));
    check('opened again: your comment still has Edit and Delete', buttons.includes('Edit') && buttons.includes('Delete'), buttons);
    await context.close();

    // 4. The app only has its stand-in for your name, but a page has learned the real one.
    world = { set: { me: 'me' } };
    ({ context, page } = await open(browser, theme, world, POST));
    await page.waitForSelector('.ember-c');
    await page.evaluate(() => localStorage.setItem('ember-me', 'Alice'));
    await page.reload();
    await page.waitForSelector('.ember-c');
    check('stand-in name, real name known to the pages: your comment has Edit and Delete', (await page.locator('.ember-c[data-fullname="t1_c3"] > .ember-c-actions .ember-own').allTextContents()).join('|') === 'Edit|Delete', await page.locator('.ember-c .ember-own').allTextContents());
    check('stand-in name, real name known to the pages: your post too', (await page.locator('.ember-own-row .ember-own').allTextContents()).join('|') === 'Edit|Delete');
    check('and only yours', await page.locator('.ember-c .ember-own').count() === 2, await page.locator('.ember-c .ember-own').count());
    await context.close();

    // 5. Asking Reddit who is logged in leaves the name where every page finds it.
    world = { set: { me: 'me' } };
    ({ context, page } = await open(browser, theme, world, '/ember-worker'));
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'worker'));
    await page.evaluate(() => window.__ember.job(7, 'who', null));
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'job' && n.id === 7));
    check('who is logged in: the name is kept for the pages', await page.evaluate(() => localStorage.getItem('ember-me')) === 'me');
    // the job that asks for nothing but the name: one small request, never a page
    await page.evaluate(() => { localStorage.removeItem('ember-me'); window.__ember.job(8, 'name', null); });
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'job' && n.id === 8));
    const named = (await notes(page, 'job')).find((n) => n.id === 8);
    check('asking for the name only: answered with the name, from one small request', named.ok && named.name === 'me' && gets(world, /me\.json/).length === 2 && gets(world, /^GET \/r\//).length === 0 && await page.evaluate(() => localStorage.getItem('ember-me')) === 'me', [named, world.log]);
    await context.close();
  };

  // ------------------------------------ the arrow that says a comment folds
  tests.foldarrow = async (browser) => {
    const world = {};
    const { context, page } = await open(browser, theme, world, POST);
    await page.waitForSelector('.ember-c');
    const heads = await page.locator('.ember-c:not(.ember-c-gone) > .ember-c-head').count();
    const arrows = await page.locator('.ember-c > .ember-c-head .ember-c-fold').count();
    check('every comment has the arrow', heads > 4 && arrows === heads, [heads, arrows]);
    const c1 = page.locator('.ember-c[data-fullname="t1_c1"]');
    const arrow = c1.locator('> .ember-c-head .ember-c-fold');
    const state = () => arrow.evaluate((e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); const h = e.closest('.ember-c-head').getBoundingClientRect(); return { transform: s.transform, w: r.width, h: r.height, mask: s.webkitMaskImage || s.maskImage, atEnd: h.right - r.right, bg: s.backgroundColor }; });
    let now = await state();
    check('arrow: 20 px, drawn, at the end of the line', Math.round(now.w) === 20 && Math.round(now.h) === 20 && /svg/.test(now.mask) && now.atEnd >= 0 && now.atEnd < 4, now);
    check('arrow: points down while open', now.transform === 'none', now.transform);
    check('open comment: no count', (await c1.locator('> .ember-c-head .ember-c-folded').textContent()) === '');
    await c1.locator('> .ember-c-body p').tap({ position: { x: 5, y: 5 } });
    await wait(page, 350);
    now = await state();
    check('folded: the arrow has turned sideways', /^matrix\(0, -1, 1, 0, 0, 0\)$/.test(now.transform) || /matrix\(6\.1\d*e-17, -1, 1, 6\.1\d*e-17, 0, 0\)/.test(now.transform), now.transform);
    check('folded: says how many replies are hidden', (await c1.locator('> .ember-c-head .ember-c-folded').textContent()) === '2 replies hidden', await c1.locator('> .ember-c-head .ember-c-folded').textContent());
    check('folded: the line says so to screen readers', (await c1.locator('> .ember-c-head').getAttribute('aria-expanded')) === 'false');
    await arrow.tap();
    await wait(page, 350);
    check('a tap on the arrow opens it again', !(await c1.evaluate((e) => e.classList.contains('ember-c-shut'))) && (await state()).transform === 'none');
    await arrow.tap();
    check('and folds it', await c1.evaluate((e) => e.classList.contains('ember-c-shut')));
    await arrow.tap();
    // one reply
    const c5 = page.locator('.ember-c[data-fullname="t1_c5"]');
    await c5.locator('> .ember-c-head .ember-c-fold').tap();
    check('one reply: "1 reply hidden"', (await c5.locator('> .ember-c-head .ember-c-folded').textContent()) === '1 reply hidden', await c5.locator('> .ember-c-head .ember-c-folded').textContent());
    // none
    const c4 = page.locator('.ember-c[data-fullname="t1_c4"]');
    await c4.locator('> .ember-c-head .ember-c-fold').tap();
    check('no replies: folded, and no count', await c4.evaluate((e) => e.classList.contains('ember-c-shut')) && (await c4.locator('> .ember-c-head .ember-c-folded').textContent()) === '');
    // a link and a name still do their own job
    await c1.locator('> .ember-c-body a').first().evaluate((a) => a.addEventListener('click', (e) => { e.preventDefault(); window.__linkTapped = true; }));
    await c1.locator('> .ember-c-body a').first().tap();
    check('a link inside a comment still does its own job, and does not fold', await page.evaluate(() => window.__linkTapped === true) && !(await c1.evaluate((e) => e.classList.contains('ember-c-shut'))));
    await Promise.all([page.waitForURL('**/user/carol/'), c1.locator('> .ember-c-head a.ember-c-author').tap()]);
    check('a name still opens the profile', page.url().endsWith('/user/carol/'));
    await context.close();

    // in every theme: the arrow is in the theme's quiet colour
    for (const which of themes) {
      const one = await open(browser, which, {}, POST);
      await one.page.waitForSelector('.ember-c .ember-c-fold');
      const colour = await css(one.page, '.ember-c .ember-c-fold', 'backgroundColor');
      check(which.id + ': fold arrow in the theme\'s colour', colour === hexToRgb(which.vars['--muted']), [colour, which.vars['--muted']]);
      await one.page.locator('.ember-c[data-fullname="t1_c1"] > .ember-c-head .ember-c-fold').tap();
      const count = await css(one.page, '.ember-c[data-fullname="t1_c1"] > .ember-c-head .ember-c-folded', 'color');
      check(which.id + ': the count too', count === hexToRgb(which.vars['--muted']), count);
      if (which === themes[0] || which.light) await one.page.screenshot({ path: `${SHOTS}/fold-${which.id}.png` });
      await one.context.close();
    }

    // Reddit's own page for a post: its "[–]" is the same arrow
    const html = fs.readFileSync(__dirname + '/reddit-comments.html', 'utf8');
    const own = await open(browser, theme, { noShell: /\/comments\//, noShellHtml: html }, POST);
    await own.page.waitForSelector('.thing.comment.ember-done');
    const link = own.page.locator('.thing.comment[data-fullname="t1_c1"] > .entry .tagline a.expand');
    const look = () => link.evaluate((a) => { const s = getComputedStyle(a); const b = getComputedStyle(a, '::before'); return { size: s.fontSize, w: b.width, h: b.height, mask: b.webkitMaskImage || b.maskImage, bg: b.backgroundColor, transform: b.transform, float: s.float }; });
    let drawn = await look();
    check('Reddit\'s own page: "[–]" is drawn as the arrow', drawn.size === '0px' && drawn.w === '20px' && drawn.h === '20px' && /svg/.test(drawn.mask) && drawn.bg === hexToRgb(theme.vars['--muted']) && drawn.float === 'right', drawn);
    await own.page.locator('.thing.comment[data-fullname="t1_c1"] > .entry .usertext-body p').first().tap({ position: { x: 4, y: 4 } });
    await wait(own.page, 300);
    drawn = await look();
    check('Reddit\'s own page: it turns when folded', drawn.transform !== 'none', drawn.transform);
    await own.context.close();
  };

  // --------------------------- nothing of Reddit's own look, on any page
  //
  // A watcher runs in the page from before ember.js starts. On every frame, and
  // every time the page changes, it looks for anything of Reddit's that can be
  // seen in a state it must never be seen in: a post or comment not yet drawn as
  // a card, Reddit's own header strip or side bar, the big comment box before it
  // is slimmed, a settings page before it has been laid out, or any words at all
  // while Ember's stylesheet is missing. It also notes when the page first showed
  // anything, and when the page was complete.
  const watcher = (extra) => `(function () {
    if (window.top !== window.self) return;
    var S = window.__seen = { raw: [], first: 0, dcl: 0, frames: 0, hiddenFrames: 0 };
    var RAW = '.thing.link:not(.ember-done), .thing.comment:not(.ember-done), .search-result-link:not(.ember-done), #header-bottom-right, .side, .commentarea > form.usertext:not(.ember-slimmed)' + ${JSON.stringify(extra ? ', ' + extra : '')};
    function shown(e) {
      var r = e.getBoundingClientRect();
      if (!r.width || !r.height) return false;
      if (getComputedStyle(e).visibility === 'hidden') return false;
      for (var n = e; n && n.nodeType === 1; n = n.parentElement) {
        var s = getComputedStyle(n);
        if (s.display === 'none' || parseFloat(s.opacity) === 0) return false;
      }
      return true;
    }
    function look() {
      if (!document.body) return;
      S.frames++;
      var body = getComputedStyle(document.body);
      var open = body.visibility !== 'hidden' && parseFloat(body.opacity) !== 0;
      if (!open) { S.hiddenFrames++; return; }
      var words = (document.body.innerText || '').trim();
      if (!S.first && words) S.first = performance.now();
      if (words && !document.getElementById('ember-css')) S.raw.push('words without the stylesheet @' + Math.round(performance.now()));
      var list = document.querySelectorAll(RAW);
      for (var i = 0; i < list.length && S.raw.length < 20; i++) {
        if (shown(list[i])) S.raw.push(list[i].tagName + '.' + String(list[i].className).slice(0, 40) + ' @' + Math.round(performance.now()));
      }
    }
    // (Once a frame: a frame is when something can be seen.)
    (function loop() { look(); requestAnimationFrame(loop); })();
    document.addEventListener('DOMContentLoaded', function () { S.dcl = performance.now(); });
  })();`;
  const seen = (page) => page.evaluate(() => window.__seen);
  const bodyShows = (page) => page.evaluate(() => { const s = getComputedStyle(document.body); return s.visibility !== 'hidden' && parseFloat(s.opacity) !== 0; });

  /** Opens a page without waiting for it to arrive, so it can be looked at while it does. */
  async function openArriving(browser, world, path) {
    const context = await browser.newContext({ viewport: { width: 412, height: 880 }, hasTouch: true, isMobile: true });
    await require('./mock.js').serve(context, world);
    if (world.before) await context.addInitScript(world.before);
    await context.addInitScript(script(theme));
    const page = await context.newPage();
    page.goto('https://old.reddit.com' + path).catch(() => {});
    return { context, page };
  }

  tests.noflash = async (browser) => {
    const commentsHtml = fs.readFileSync(__dirname + '/reddit-comments.html', 'utf8')
      .replace(/(<div class="commentarea">)/, '$1<form class="usertext"><div class="usertext-edit"><textarea rows="8" cols="80"></textarea><div class="usertext-buttons"><button class="save" type="submit">save</button></div></div></form>');
    // Reddit's own pages, arriving in pieces (each waits 500 ms twice for a script, as Reddit's do)
    const pages = [
      ['Reddit\'s own feed', { noShell: /./ }, '/r/test/', '.thing.link.ember-done', true],
      ['Reddit\'s own page for a post', { noShell: /./, noShellHtml: commentsHtml }, POST, '.thing.comment.ember-done', null],
      ['Reddit\'s own profile page', { noShell: /./ }, '/user/alice/', '.ember-pc', true],
      ['Reddit\'s own search page (Fast loading off)', { noShell: /./ }, '/search?q=cats', '.search-result-link.ember-done', true],
      ['Reddit\'s settings page', {}, '/prefs/', 'html.ember-prefs', false, 'html:not(.ember-prefs) .content'],
      ['Reddit\'s blocked users page', {}, '/prefs/blocked/', 'html.ember-prefs', false, 'html:not(.ember-prefs) .content'],
      ['Reddit\'s apps page', {}, '/prefs/apps/', 'html.ember-prefs', false, 'html:not(.ember-prefs) .content']
    ];
    for (const [name, base, path, ready, builds, extra] of pages) {
      const world = Object.assign({ slow: 500, before: watcher(extra) }, base);
      const { context, page } = await open(browser, theme, world, path);
      await page.waitForSelector(ready, { state: 'attached' });
      await page.waitForFunction(() => window.__seen && window.__seen.dcl > 0);
      await wait(page, 400);
      let s = await seen(page);
      check(name + ': nothing of Reddit\'s own look was ever on screen', s.raw.length === 0, s.raw);
      check(name + ': the page was hidden to begin with and shows in the end', s.hiddenFrames > 0 && s.first > 0 && await bodyShows(page), [s.hiddenFrames, s.first]);
      check(name + ': the theme\'s background shows meanwhile', (await css(page, 'html', 'backgroundColor')) === hexToRgb(theme.vars['--bg']));
      if (builds) check(name + ': still builds up as it downloads (first cards well before the page is complete)', s.first < s.dcl - 250, [Math.round(s.first), Math.round(s.dcl)]);
      else if (builds === false) check(name + ': shows once it is complete and tidied, not before and not later', s.first >= s.dcl - 5 && s.first < s.dcl + 250, [Math.round(s.first), Math.round(s.dcl)]);
      // refreshing it, and coming back to it
      await page.reload();
      await page.waitForFunction(() => window.__seen && window.__seen.dcl > 0);
      await wait(page, 300);
      s = await seen(page);
      check(name + ', refreshed: nothing of Reddit\'s own look', s.raw.length === 0 && await bodyShows(page), s.raw);
      await page.goto('https://old.reddit.com/r/elsewhere/');
      await page.waitForFunction(() => window.__seen && window.__seen.dcl > 0);
      await page.goBack();
      await page.waitForFunction(() => window.__seen && (window.__seen.dcl > 0 || document.readyState === 'complete'));
      await wait(page, 700);
      s = await seen(page);
      check(name + ', after going back: nothing of Reddit\'s own look, and the page shows', s.raw.length === 0 && await bodyShows(page), s.raw);
      await context.close();
    }

    // the turning circle while a page takes its time
    {
      const world = { slow: 1500, before: watcher(), noShell: /./ , noShellHtml: '<!DOCTYPE html><html><head><title>x</title></head><body class="loggedin"><div class="content"><p>A page with no posts on it.</p></div></body></html>' };
      const { context, page } = await openArriving(browser, world, '/r/test/about/rules');
      {
        await wait(page, 900);
        const ring = await page.evaluate(() => { const s = getComputedStyle(document.documentElement, '::after'); return { content: s.content, opacity: s.opacity, top: s.borderTopColor, name: s.animationName }; });
        check('slow page: a turning circle in the theme\'s accent, after a moment', ring.content === '""' && parseFloat(ring.opacity) > 0.9 && ring.top === hexToRgb(theme.vars['--accent']) && /ember-turn/.test(ring.name) && !(await bodyShows(page)), ring);
        await page.waitForFunction(() => window.__seen.dcl > 0);
        await wait(page, 100);
        const after = await page.evaluate(() => getComputedStyle(document.documentElement, '::after').content);
        check('slow page: the circle goes when the page shows', after === 'none' && await bodyShows(page), after);
        await context.close();
      }
    }

    // Ember's own fast pages hold nothing of Reddit's and are never hidden
    for (const [name, path, ready] of [['fast feed', '/r/test/', '.ember-card'], ['fast post', POST, '.ember-c'], ['fast profile', '/user/alice/', '.ember-pc'], ['fast search', '/search?q=cats', '.ember-card'], ['fast inbox', '/message/inbox/', '.ember-pc, .ember-msg']]) {
      const world = { before: watcher() };
      const { context, page } = await open(browser, theme, world, path);
      await page.waitForSelector(ready);
      const s = await seen(page);
      check(name + ': never hidden, nothing of Reddit\'s on it', s.hiddenFrames === 0 && s.raw.length === 0 && !(await page.evaluate(() => document.documentElement.classList.contains('ember-wait'))), [s.hiddenFrames, s.raw]);
      await context.close();
    }

    // the "Showing Reddit's page" fallback: Reddit's page in place of a fast one
    {
      const world = { slow: 300, before: watcher(), noShell: /./ };
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await page.waitForFunction(() => window.__seen && window.__seen.dcl > 0);
      const said = await page.evaluate(() => window.__ember.fellBack());
      await wait(page, 200);
      const s = await seen(page);
      check('"Showing Reddit\'s page": nothing of Reddit\'s own look before or after the note', said === 'ok' && s.raw.length === 0 && await page.locator('#ember-fellback').count() === 1, [said, s.raw]);
      await context.close();
    }

    // the page Reddit shows when nobody is logged in: the app is told, and the notice is not shown meanwhile
    {
      const world = { wall: true, noShell: /./, before: watcher('h1') };
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'who'));
      await wait(page, 1500);
      let s = await seen(page);
      check('logged out, Reddit\'s notice: not shown while the app brings up its login screen', s.raw.length === 0 && !(await bodyShows(page)), s.raw);
      await wait(page, 2800);
      check('logged out, Reddit\'s notice: shown after four seconds if the app did nothing (never stuck)', await bodyShows(page));
      await context.close();
    }

    // never stuck, 1: a page that is still not complete after four seconds shows anyway
    {
      const world = { slow: 5200, before: watcher(), noShell: /./, noShellHtml: '<!DOCTYPE html><html><head><title>x</title></head><body class="loggedin"><div class="content"><p>A page that takes for ever.</p></div></body></html>' };
      const { context, page } = await openArriving(browser, world, '/r/test/wiki/');
      await wait(page, 3300);
      const early = await bodyShows(page).catch(() => null);
      await wait(page, 1200);
      const late = await bodyShows(page).catch(() => null);
      const complete = await page.evaluate(() => window.__seen.dcl > 0);
      check('never stuck: hidden while the page arrives, shown after four seconds though it is still not complete', early === false && late === true && !complete, [early, late, complete]);
      await context.close();
    }

    // never stuck, 2: should the script stop half-way, the stylesheet lets the page show by itself
    {
      const { context, page } = await open(browser, theme, { noShell: /./ }, '/r/test/');
      await page.waitForSelector('.thing.link.ember-done');
      await page.evaluate(() => document.documentElement.classList.add('ember-wait'));   // as a script that died would leave it
      await wait(page, 300);
      const hidden = !(await bodyShows(page));
      await wait(page, 6200);
      check('never stuck: with the mark left on for good, the page still shows after six seconds', hidden && await bodyShows(page), hidden);
      await context.close();
    }

    // an old WebView adds the script late, when the page is already on screen: it is not hidden then
    {
      const context = await browser.newContext({ viewport: { width: 412, height: 880 }, hasTouch: true, isMobile: true });
      const world = { noShell: /./ };
      await require('./mock.js').serve(context, world);
      const page = await context.newPage();
      await page.goto('https://old.reddit.com/r/test/');
      await page.evaluate(watcher());
      await page.evaluate(script(theme));
      await wait(page, 300);
      const s = await seen(page);
      check('script added late: the page that is already showing is never hidden', s.hiddenFrames === 0 && await bodyShows(page) && await page.locator('.thing.link.ember-done').count() > 0, s.hiddenFrames);
      await context.close();
    }

    // Ember's stylesheet ends up behind Reddit's own in the page's head, before the page is complete
    {
      const world = { slow: 400, noShell: /./, noShellHtml: '<!DOCTYPE html><html><head><title>x</title><link rel="stylesheet" href="data:text/css,.tabmenu%20li%20a%7Bcolor:rgb(1,2,3)%7D"><style>.x{}</style></head><body class="loggedin"><div class="content"><div class="thing link" data-fullname="t3_a"></div><div class="thing link" data-fullname="t3_b"></div><div class="thing link" data-fullname="t3_c"></div></div></body></html>',
        before: 'window.__order = []; setTimeout(function () { var last = document.head && document.head.lastElementChild; window.__order.push(document.readyState, last && last.id); }, 250);' };
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await page.waitForFunction(() => document.readyState !== 'loading');
      const order = await page.evaluate(() => window.__order);
      check('Ember\'s stylesheet is the last in the head while the page is still arriving', order[0] === 'loading' && order[1] === 'ember-theme', order);
      await context.close();
    }

    // Reddit's other pages (not old Reddit) in the app: coloured before they show
    {
      const html = '<!DOCTYPE html><html><head><style>body{background:#fff;color:#111}</style></head><body><h1>Some page of Reddit\'s</h1><script src="https://www.reddit.com/slow.js"></script></body></html>';
      const context = await browser.newContext({ viewport: { width: 412, height: 880 }, hasTouch: true, isMobile: true });
      await context.route('https://www.reddit.com/**', async (route) => {
        if (/slow\.js/.test(route.request().url())) { await new Promise((r) => setTimeout(r, 400)); return route.fulfill({ contentType: 'text/javascript', body: '' }); }
        return route.fulfill({ contentType: 'text/html', body: html });
      });
      await context.addInitScript('window.__frames = []; (function loop() { if (document.body) { var s = getComputedStyle(document.body); if (s.visibility !== "hidden" && parseFloat(s.opacity) !== 0) window.__frames.push(s.backgroundColor); } requestAnimationFrame(loop); })();');
      await context.addInitScript(script(theme));
      const page = await context.newPage();
      await page.goto('https://www.reddit.com/media?url=x');
      await wait(page, 500);
      const frames = await page.evaluate(() => window.__frames);
      check('another page of Reddit\'s: only ever seen in the theme\'s background', frames.length > 0 && [...new Set(frames)].join() === hexToRgb(theme.vars['--bg']), [...new Set(frames)]);
      // Reddit's login page outside the login screen is only ever passed through
      await page.goto('https://www.reddit.com/login/');
      await wait(page, 1500);
      const held = !(await bodyShows(page));
      await wait(page, 3000);
      check('Reddit\'s login page outside the login screen: held back, then shown (never stuck)', held && await bodyShows(page), held);
      await context.close();
    }
  };

  // ----------------------- Reddit's login page in the app's login screen
  //
  // A stand-in built the way Reddit builds its login page: a box fixed over the
  // whole screen, its middle part scrolling inside it with everything centred,
  // the pieces put into closed boxes through openings, a cross to close it, a
  // Google button that arrives in a frame of Google's, an "OR" line, and the
  // Log In button fixed at the foot.
  const loginHtml = (opts) => `<!DOCTYPE html><html class="theme-light"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
    html, body { height: 100%; margin: 0; overflow: hidden; font-family: sans-serif; background: #fff; color: #111; }
    .backdrop { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.6); }
    a { color: #0045ac; }
    .sso button { display: block; width: 100%; height: 44px; margin: 8px 0; border-radius: 22px; border: 1px solid #ccc; background: #fff; }
    .g-holder { height: 44px; margin: 8px 0; }
    .or { display: flex; align-items: center; gap: 12px; margin: 20px 0; color: #666; font-size: 12px; }
    .or .rule { flex: 1; height: 1px; background: #ccc; }
    #go { width: 100%; height: 48px; border-radius: 24px; border: 0; background: #d93900; color: #fff; font-weight: bold; }
  </style></head><body>
  <div class="backdrop"></div>
  <auth-flow-manager><auth-flow-modal>
    <h1 slot="title" id="title">Log In</h1>
    <p slot="desc" id="desc">By continuing, you agree to our <a href="https://www.redditinc.com/policies/user-agreement">User Agreement</a> and acknowledge that you understand the <a href="https://www.reddit.com/policies/privacy-policy">Privacy Policy</a>.</p>
    <div slot="sso" class="sso">
      <div class="g-holder" id="gholder"><div id="g_id_onload"></div><div><iframe id="gframe" src="https://accounts.google.com/gsi/button" style="width:100%;height:44px;border:0"></iframe></div></div>
      <button id="apple" type="button">Continue with Apple</button>
      ${opts.phone ? '<button id="phone" type="button">Continue With Phone Number</button>' : ''}
      <button id="link" type="button">Email me a one-time link</button>
    </div>
    <div slot="or" class="or" id="or"><span class="rule"></span><span>OR</span><span class="rule"></span></div>
    <text-input slot="fields" id="u" label="Email or username" kind="text"></text-input>
    <text-input slot="fields" id="p" label="Password" kind="password"></text-input>
    <a slot="links" id="forgot" href="/password" style="display:block;margin:12px 0">Forgot password?</a>
    <p slot="links" id="new" style="margin:12px 0">New to Reddit? <a id="signup" href="/register">Sign Up</a></p>
    <button slot="footer" id="go" type="submit">Log In</button>
  </auth-flow-modal></auth-flow-manager>
  <div id="latewrap" style="height:30px"><div><iframe src="https://accounts.google.com/gsi/other" style="height:30px;border:0"></iframe></div></div>
  <script>
    customElements.define('text-input', class extends HTMLElement {
      connectedCallback() {
        const root = this.attachShadow({ mode: 'open' });
        root.innerHTML = '<style>label{display:block;position:relative;height:56px;margin:16px 0;border-radius:20px;background:#eef1f3}span{position:absolute;left:16px;top:6px;font-size:12px;color:#555}input{position:absolute;left:16px;right:16px;bottom:8px;border:0;background:transparent;font-size:16px;color:#111;width:calc(100% - 32px)}</style>' +
          '<label><span>' + this.getAttribute('label') + '</span><input type="' + this.getAttribute('kind') + '"></label>';
      }
    });
    customElements.define('auth-flow-modal', class extends HTMLElement {
      connectedCallback() {
        const root = this.attachShadow({ mode: 'open' });
        root.innerHTML = '<style>:host{position:fixed;inset:0;display:flex;align-items:center;justify-content:center}' +
          '.box{background:#fff;width:100%;height:100%;display:flex;flex-direction:column}' +
          '.head{display:flex;justify-content:flex-end;padding:16px}.head button{width:32px;height:32px;border-radius:16px;border:0;background:#eee}' +
          '.body{flex:1;overflow-y:auto;display:flex;flex-direction:column;justify-content:center;padding:0 24px}' +
          '::slotted(h1){font-size:24px;margin:24px 0 8px}.gap{margin:24px 0}.foot{padding:24px}</style>' +
          '<div class="box"><div class="head"><button id="x" type="button" aria-label="Close"><svg width="16" height="16" viewBox="0 0 16 16"><path d="M2 2l12 12M14 2L2 14" stroke="#111"/></svg></button></div>' +
          '<div class="body"><slot name="title"></slot><slot name="desc"></slot><div class="gap"><slot name="sso"></slot></div><slot name="or"></slot><div class="fields"><slot name="fields"></slot></div><slot name="links"></slot></div>' +
          '<div class="foot"><slot name="footer"></slot></div></div>';
      }
    });
    // Google's button turns up again a little later, as its script would put it there.
    setTimeout(function () {
      var again = document.createElement('div');
      again.id = 'gagain';
      again.style.height = '44px';
      again.innerHTML = '<iframe id="gframe2" src="https://accounts.google.com/gsi/button?again" style="width:100%;height:44px;border:0"></iframe>';
      document.querySelector('.sso').appendChild(again);
      var one = document.createElement('div');
      one.id = 'credential_picker_container';
      one.style.cssText = 'position:fixed;top:0;right:0;width:200px;height:100px;background:#fff';
      one.innerHTML = '<iframe src="https://accounts.google.com/gsi/iframe/select" style="width:200px;height:100px;border:0"></iframe>';
      document.body.appendChild(one);
    }, 700);
    // And a box that was closed for showing nothing is given something to show.
    setTimeout(function () {
      var words = document.createElement('span');
      words.id = 'lateword';
      words.textContent = 'Words that arrived later';
      document.getElementById('latewrap').appendChild(words);
    }, 500);
  </script></body></html>`;

  // Watches, from before ember.js starts, whether any of the things that must never be seen is seen.
  const loginWatcher = `(function () {
    if (window.top !== window.self) return;
    var S = window.__seen = { bad: [], shownAt: 0, lightFrames: 0 };
    function deep(id) {
      var e = document.getElementById(id);
      if (e) return e;
      var modal = document.querySelector('auth-flow-modal');
      return modal && modal.shadowRoot ? modal.shadowRoot.getElementById(id) : null;
    }
    function shown(e) {
      if (!e) return false;
      var r = e.getBoundingClientRect();
      if (!r.width || !r.height) return false;
      for (var n = e; n; n = n.assignedSlot || n.parentElement || (n.parentNode && n.parentNode.host)) {
        if (n.nodeType !== 1) break;
        var s = getComputedStyle(n);
        if (s.display === 'none' || parseFloat(s.opacity) === 0 || (n === e && s.visibility === 'hidden')) return false;
      }
      return getComputedStyle(e).visibility !== 'hidden';
    }
    function look() {
      if (!document.body) return;
      var body = getComputedStyle(document.body);
      if (body.visibility === 'hidden' || parseFloat(body.opacity) === 0) return;
      if (!S.shownAt) S.shownAt = performance.now();
      ['x', 'gframe', 'gframe2', 'apple', 'link', 'credential_picker_container'].forEach(function (id) {
        if (shown(deep(id)) && S.bad.length < 20) S.bad.push(id + ' @' + Math.round(performance.now()));
      });
      if (body.backgroundColor === 'rgb(255, 255, 255)') S.lightFrames++;
    }
    (function loop() { look(); requestAnimationFrame(loop); })();
  })();`;

  async function openLogin(browser, which, opts, width, height) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
    await context.route('https://www.reddit.com/**', (route) => route.fulfill({ contentType: 'text/html', body: loginHtml(opts || {}) }));
    await context.route('https://accounts.google.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<html><body style="background:#fff">Sign in with Google</body></html>' }));
    await context.addInitScript('window.__loginNotes = []; window.EmberLogin = { postMessage: function (m) { window.__loginNotes.push(JSON.parse(m)); } }; window.__emberLoginView = true;');
    await context.addInitScript(loginWatcher);
    await context.addInitScript(script(which));
    const page = await context.newPage();
    let errors = 0;
    page.on('pageerror', (e) => { errors++; console.log('PAGE ERROR  ' + e.message); });
    await page.goto('https://www.reddit.com/login/');
    await page.waitForFunction(() => window.__loginNotes.some((n) => n.t === 'ready'), null, { timeout: 6000 }).catch(() => {});
    return { context, page, errors: () => errors };
  }
  /** Where a piece of the login page is on screen (through the closed boxes). */
  const place = (page, id) => page.evaluate((id) => {
    let e = document.getElementById(id);
    const modal = document.querySelector('auth-flow-modal');
    if (!e && modal && modal.shadowRoot) e = modal.shadowRoot.getElementById(id);
    if (!e) return null;
    if (e.shadowRoot && e.shadowRoot.querySelector('label')) e = e.shadowRoot.querySelector('label');
    const r = e.getBoundingClientRect();
    let hidden = false;
    for (let n = e; n && n.nodeType === 1; n = n.assignedSlot || n.parentElement || (n.parentNode && n.parentNode.host)) if (getComputedStyle(n).display === 'none') hidden = true;
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height), width: Math.round(r.width), hidden: hidden || !r.height };
  }, id);

  tests.loginfit = async (browser) => {
    // the sizes of the room under Ember's heading on a small, an ordinary and a tall phone
    for (const [w, h] of [[360, 560], [412, 700], [412, 780]]) {
      const name = `login page ${w}x${h}: `;
      const { context, page, errors } = await openLogin(browser, theme, {}, w, h);
      await wait(page, 1300);     // (Google's late button and the late words are in by now)
      const s = await seen(page);
      const said = await page.evaluate(() => window.__loginNotes);
      check(name + 'no errors', errors() === 0);
      check(name + 'the app is told when the page may be seen', said.filter((n) => n.t === 'ready').length === 1, said.map((n) => n.t));
      check(name + 'the close button, Google, Apple and the email link were never on screen, not for one frame', s.bad.length === 0, s.bad);
      check(name + 'never seen in Reddit\'s own white', s.lightFrames === 0 && s.shownAt > 0, [s.lightFrames, s.shownAt]);
      const x = await place(page, 'x');
      check(name + 'no close button', x && x.hidden, x);
      const places = {};
      for (const id of ['title', 'desc', 'u', 'p', 'forgot', 'signup', 'go', 'gholder', 'gagain', 'apple', 'link', 'or', 'lateword']) places[id] = await place(page, id);
      check(name + 'Google\'s button, its holder and the late one are gone', places.gholder.hidden && places.gagain.hidden, [places.gholder, places.gagain]);
      check(name + 'Apple and the email link are gone', places.apple.hidden && places.link.hidden);
      check(name + 'the "OR" line is gone with them', places.or.hidden, places.or);
      check(name + 'no gap where they were: the fields follow the words above them closely', places.u.top - places.desc.bottom >= 0 && places.u.top - places.desc.bottom <= 34, [places.desc, places.u]);
      check(name + 'the two fields sit together', places.p.top - places.u.bottom >= 0 && places.p.top - places.u.bottom <= 34, [places.u, places.p]);
      const size = await page.evaluate(() => ({ page: document.scrollingElement.scrollHeight, screen: window.innerHeight, y: (window.scrollTo(0, 5000), window.scrollY) }));
      check(name + 'fits on one screen: nothing to scroll', size.page <= size.screen + 1 && size.y === 0, size);
      await page.evaluate(() => window.scrollTo(0, 0));
      const inside = ['title', 'desc', 'u', 'p', 'forgot', 'signup', 'go'].filter((id) => { const p = places[id]; return p && !p.hidden && p.top >= 0 && p.bottom <= h; });
      check(name + 'title, both fields, Forgot password, Sign Up and Log In are all on it', inside.length === 7, [inside, places]);
      check(name + 'in order from the top', places.title.top < places.desc.top && places.desc.top < places.u.top && places.u.top < places.p.top && places.p.top < places.forgot.top && places.forgot.top < places.go.top, places);
      check(name + 'the fields and the button keep their size', places.u.height === 56 && places.p.height === 56 && places.go.height === 48 && places.go.width > w - 80, [places.u, places.go]);
      check(name + 'a box closed for showing nothing opens again when it is given something', places.lateword && !places.lateword.hidden, places.lateword);
      check(name + 'the fields can still be typed in', await page.evaluate(() => { const i = document.getElementById('p').shadowRoot.querySelector('input'); i.focus(); return document.getElementById('p').shadowRoot.activeElement === i; }));
      if (w === 412 && h === 700) await page.screenshot({ path: `${SHOTS}/login-fit.png` });

      // the keyboard comes up: less room, so it scrolls, and nothing is out of reach
      const before = { u: places.u.height, gap: places.p.top - places.u.bottom };
      await page.setViewportSize({ width: w, height: 300 });
      await wait(page, 400);
      const small = await page.evaluate(() => ({ page: document.scrollingElement.scrollHeight, screen: window.innerHeight }));
      await page.evaluate(() => window.scrollTo(0, 0));
      const top = await place(page, 'title');
      await page.evaluate(() => window.scrollTo(0, 100000));
      const foot = await place(page, 'go');
      const u2 = await place(page, 'u');
      const p2 = await place(page, 'p');
      check(name + 'keyboard up: the page scrolls', small.page > small.screen, small);
      check(name + 'keyboard up: the top is not cut off', top.top >= 0, top);
      check(name + 'keyboard up: the Log In button can be reached', foot.bottom <= 301 && foot.height === 48, foot);
      check(name + 'keyboard up: nothing is squeezed further', u2.height === before.u && p2.top - u2.bottom === before.gap, [u2, p2, before]);
      await page.setViewportSize({ width: w, height: h });
      await wait(page, 300);
      const back = await page.evaluate(() => ({ page: document.scrollingElement.scrollHeight, screen: window.innerHeight }));
      check(name + 'keyboard down: fits again', back.page <= back.screen + 1, back);
      await context.close();
    }

    // a way of signing in that does work (a phone number) stays, and so does the "OR" under it
    {
      const { context, page } = await openLogin(browser, theme, { phone: true }, 412, 780);
      await wait(page, 1300);
      const phone = await place(page, 'phone');
      const or = await place(page, 'or');
      const u = await place(page, 'u');
      check('login page with a phone button: it stays, with the "OR" line under it', phone && !phone.hidden && or && !or.hidden && or.top > phone.top && u.top > or.top, [phone, or, u]);
      const size = await page.evaluate(() => ({ page: document.scrollingElement.scrollHeight, screen: window.innerHeight }));
      check('login page with a phone button: still on one screen', size.page <= size.screen + 1, size);
      await context.close();
    }

    // every theme: on one screen, in the theme's colours, never white
    for (const which of themes) {
      const { context, page } = await openLogin(browser, which, {}, 412, 700);
      await wait(page, 400);
      const s = await seen(page);
      const size = await page.evaluate(() => ({ page: document.scrollingElement.scrollHeight, screen: window.innerHeight }));
      const go = await page.evaluate(() => getComputedStyle(document.getElementById('go')).backgroundColor);
      check(which.id + ': login page fits, in the theme, with nothing flashed', size.page <= size.screen + 1 && s.bad.length === 0 && (which.light || s.lightFrames === 0) && go === hexToRgb(which.vars['--accent']) && (await css(page, 'body', 'backgroundColor')) === hexToRgb(which.vars['--bg']), [size, s.bad, s.lightFrames, go]);
      await context.close();
    }

    // In the login screen, the page Reddit moves on to once you are logged in is never shown.
    {
      const context = await browser.newContext({ viewport: { width: 412, height: 880 } });
      await context.route('https://old.reddit.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html><html><body class="loggedin"><div id="header-bottom-right"><span class="user"><a href="/user/someone">someone</a></span></div><form id="search"><input type="text" name="q"></form><div id="siteTable"><div class="thing link">Plain old Reddit</div></div></body></html>' }));
      await context.addInitScript('window.__loginNotes = []; window.EmberLogin = { postMessage: function (m) { window.__loginNotes.push(JSON.parse(m)); } }; window.__emberLoginView = true; window.__open = 0; (function loop() { if (document.body) { var s = getComputedStyle(document.body); if (s.visibility !== "hidden" && parseFloat(s.opacity) !== 0) window.__open++; } requestAnimationFrame(loop); })();');
      await context.addInitScript(script(theme));
      const page = await context.newPage();
      await page.goto('https://old.reddit.com/');
      await page.waitForFunction(() => window.__loginNotes.some((n) => n.t === 'loggedin'), null, { timeout: 5000 }).catch(() => {});
      await wait(page, 1500);
      const said = await page.evaluate(() => window.__loginNotes);
      check('after logging in: the app is told, with your name', said.some((n) => n.t === 'loggedin' && n.name === 'someone'), said);
      check('after logging in: old Reddit\'s front page is never on screen in the login screen', await page.evaluate(() => window.__open) === 0 && !said.some((n) => n.t === 'ready'), [await page.evaluate(() => window.__open), said.map((n) => n.t)]);
      await context.close();
    }
  };

  return tests;
};

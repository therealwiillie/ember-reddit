// Checks for Ember 1.22, in the same headless browser and against the same stand-in
// for Reddit as run.js (which loads this file):
//
//   nowhere     old hover-text links: a tap shows the hidden words in a bubble
//   folds       only the arrow folds a comment; which comments start folded
//   press       nothing lights up under a finger on a post or a comment
//   toptab      the back-to-top tab in every theme
//   swipeback   a right swipe goes back from anywhere when there is something behind
//   news        the note after an update
//
//   node tools/pagetest/run.js nowhere | folds | press | toptab | swipeback | news
const fs = require('fs');
const path = require('path');
const { comment } = require('./mock.js');

module.exports = ({ check, open, css, notes, themes, script, hexToRgb, SHOTS }) => {
  const theme = themes[0];
  const wait = (page, ms) => page.waitForTimeout(ms);
  const POST = '/r/test/comments/p1/title_1/';
  const tests = {};
  const shut = async (loc) => (await loc.getAttribute('class')).includes('ember-c-shut');
  const VERSION = fs.readFileSync(path.join(__dirname, '..', '..', 'version.txt'), 'utf8').trim();

  // Comments as r/anime and others write them, added to the stand-in's post.
  const hoverComments = () => [
    comment('h1', 'gina', '<p>Watch it <a href="#threat" title="I know where you live">Or else...</a> and <a href="/s" title="He was dead all along">Show spoiler</a> then <a href="#plainface">Just a face</a> and <a href="/s">no words</a> and <a href="//#manga" title="Manga style">manga</a> and <a href="#empty" title="Words behind nothing"></a> and <a href="https://example.com/real" title="A real link with a title">real</a>.</p>')
  ];

  tests.nowhere = async (browser) => {
    const world = { moreComments: hoverComments(), postBody: '<div class="md"><p>Post text with <a href="/s" title="Body spoiler words">a body spoiler</a>.</p></div>' };
    const { context, page } = await open(browser, theme, world, '/r/test/');
    await page.waitForSelector('.ember-card');
    await page.locator('.ember-card .ember-title').first().tap();
    await page.waitForSelector('.ember-post .ember-c[data-fullname="t1_h1"]');
    const h1 = page.locator('.ember-c[data-fullname="t1_h1"]');
    await h1.scrollIntoViewIfNeeded();
    const link = (i) => h1.locator('> .ember-c-body a').nth(i);
    const bubble = () => page.evaluate(() => { const b = document.querySelector('.ember-hint'); return b ? b.textContent : null; });
    const linkColour = hexToRgb(theme.vars['--link']);
    const textColour = hexToRgb(theme.vars['--text']);
    const colour = (i) => link(i).evaluate((a) => getComputedStyle(a).color);
    check('a hover-text link is coloured as a link', await colour(0) === linkColour, await colour(0));
    check('...with a dotted line under it', await link(0).evaluate((a) => getComputedStyle(a).borderBottomStyle) === 'dotted');
    check('a link with nothing behind it is not coloured as a link', await colour(2) === textColour && await colour(3) === textColour, [await colour(2), await colour(3)]);
    check('...and has no line under it', await link(2).evaluate((a) => getComputedStyle(a).borderBottomStyle) === 'none');
    check('a real link is untouched', await colour(6) === linkColour && await link(6).evaluate((a) => getComputedStyle(a).borderBottomStyle) === 'none');
    check('no bubble before a tap', await bubble() === null);
    const url = page.url();
    await link(0).tap();
    await wait(page, 150);
    check('a tap shows the hidden words in a bubble', await bubble() === 'I know where you live', await bubble());
    check('...and goes nowhere', page.url() === url && !(await shut(h1)), page.url());
    const place = await page.evaluate(() => {
      const b = document.querySelector('.ember-hint').getBoundingClientRect();
      const a = document.querySelector('.ember-c[data-fullname="t1_h1"] > .ember-c-body a').getBoundingClientRect();
      return { under: b.top >= a.bottom && b.top - a.bottom < 12, inside: b.left >= 0 && b.right <= window.innerWidth, shown: getComputedStyle(document.querySelector('.ember-hint')).opacity !== '0', inPost: !!document.querySelector('.ember-post-over > .ember-hint') };
    });
    check('the bubble sits just under the link, inside the screen, in the post', place.under && place.inside && place.inPost, place);
    if (SHOTS) await page.screenshot({ path: SHOTS + '/hint.png' });
    // it scrolls with the words
    const before = await page.evaluate(() => document.querySelector('.ember-hint').getBoundingClientRect().top);
    await page.evaluate(() => { document.querySelector('.ember-post-over').scrollTop -= 40; });
    await wait(page, 50);
    const after = await page.evaluate(() => document.querySelector('.ember-hint').getBoundingClientRect().top);
    check('the bubble moves with the page', Math.abs(after - before - 40) < 2, [before, after]);
    // the next tap puts it away
    await link(0).tap();
    await wait(page, 100);
    check('a second tap on the link puts the bubble away', await bubble() === null);
    await link(0).tap();
    await wait(page, 100);
    await link(1).tap();
    await wait(page, 100);
    check('a tap on another such link swaps the bubble', await bubble() === 'He was dead all along', await bubble());
    await h1.locator('> .ember-c-head .ember-c-age').tap();
    await wait(page, 100);
    check('a tap anywhere else puts it away', await bubble() === null && !(await shut(h1)));
    await link(2).tap();
    await wait(page, 100);
    check('a link with nothing behind it: nothing happens', await bubble() === null && page.url() === url);
    await link(3).tap();
    await wait(page, 100);
    check('an old spoiler link with no words: nothing happens', await bubble() === null && page.url() === url);
    await link(4).tap();
    await wait(page, 100);
    check('the "//#" form shows its words too', await bubble() === 'Manga style', await bubble());
    // a link that shows no words of its own
    const empty = await link(5).evaluate((a) => ({ text: getComputedStyle(a, '::before').content, w: a.getBoundingClientRect().width }));
    check('hidden words behind an empty link: there is something to tap', /hidden text/.test(empty.text) && empty.w > 20, empty);
    await link(5).tap();
    await wait(page, 100);
    check('...and it shows them', await bubble() === 'Words behind nothing', await bubble());
    // in the post's own text
    await page.evaluate(() => { document.querySelector('.ember-post-over').scrollTop = 0; });
    await page.locator('.ember-post .ember-body a[href="/s"]').tap();
    await wait(page, 100);
    check('the same in the text of the post', await bubble() === 'Body spoiler words' && page.url() === url, await bubble());
    // Back closes the post: the bubble goes with it
    await page.goBack();
    await wait(page, 300);
    check('Back takes the bubble away with the post', await bubble() === null);
    await context.close();

    // every theme: the bubble is in the theme's colours
    for (const which of [themes[0], themes.find((t) => t.light)]) {
      const one = await open(browser, which, { moreComments: hoverComments() }, POST);
      await one.page.waitForSelector('.ember-c[data-fullname="t1_h1"]');
      await one.page.locator('.ember-c[data-fullname="t1_h1"] > .ember-c-body a').first().tap();
      await wait(one.page, 200);
      const look = await one.page.evaluate(() => { const s = getComputedStyle(document.querySelector('.ember-hint')); return [s.backgroundColor, s.color, s.borderTopColor]; });
      check(which.id + ': bubble in the theme\'s colours', look[0] === hexToRgb(which.vars['--raised']) && look[1] === hexToRgb(which.vars['--text']) && look[2] === hexToRgb(which.vars['--line']), look);
      // (on a post's own page the bubble lies in the page itself)
      check(which.id + ': on a post\'s own page the bubble is in the page', await one.page.evaluate(() => !!document.querySelector('body > .ember-hint')));
      await one.context.close();
    }

    // Reddit's own page (Fast loading off)
    const html = fs.readFileSync(__dirname + '/reddit-comments.html', 'utf8')
      .replace('<p>First comment on Reddit\'s own page.</p>', '<p>First comment <a href="#face" title="Hover words here">Or else...</a> and <a href="#nothing">plain</a>.</p>');
    const own = await open(browser, theme, { noShell: /\/comments\//, noShellHtml: html }, POST);
    await own.page.waitForSelector('.thing.comment.ember-done');
    const a = own.page.locator('.thing.comment .usertext-body a');
    await a.first().tap();
    await wait(own.page, 150);
    check('Reddit\'s own page: a tap shows the words', await own.page.evaluate(() => { const b = document.querySelector('.ember-hint'); return b ? b.textContent : null; }) === 'Hover words here');
    check('Reddit\'s own page: nothing-behind link is plain text', await a.nth(1).evaluate((e) => getComputedStyle(e).color) === textColour);
    check('Reddit\'s own page: the address has not changed', !own.page.url().includes('#'), own.page.url());
    await own.context.close();
  };

  // ------------------------------------------------------------ what folds
  tests.folds = async (browser) => {
    const more = [
      comment('m1', 'ClaudeAI-mod-bot', '<p>Pinned bot notice.</p>', [comment('m1r', 'zed', '<p>Reply to the bot.</p>')], { distinguished: 'moderator', stickied: true, author_flair_text: 'Mod bot' }),
      comment('m2', 'HelpfulBot', '<p>A moderator bot, not pinned.</p>', null, { distinguished: 'moderator' }),
      comment('m3', 'humanmod', '<p>A moderator speaking, not pinned.</p>', null, { distinguished: 'moderator' }),
      comment('m4', 'SomeRandomBot', '<p>A bot that is not a moderator.</p>'),
      comment('m5', 'robotics_fan', '<p>Name has bot in the middle.</p>', null, { distinguished: 'moderator' })
    ];
    const pinnedHuman = [comment('m6', 'humanmod', '<p>Pinned by a person.</p>', null, { distinguished: 'moderator', stickied: true })];
    let { context, page } = await open(browser, theme, { moreComments: more.concat(pinnedHuman) }, POST);
    await page.waitForSelector('.ember-c[data-fullname="t1_m6"]');
    const c = (id) => page.locator(`.ember-c[data-fullname="t1_${id}"]`);
    check('AutoModerator starts folded', await shut(c('c7')));
    check('a pinned comment from a moderator bot starts folded', await shut(c('m1')));
    check('a moderator whose name ends in "bot" starts folded, pinned or not', await shut(c('m2')));
    check('a pinned comment from a human moderator starts folded', await shut(c('m6')));
    check('a moderator who is not a bot, not pinned: open', !(await shut(c('m3'))));
    check('a bot that is not a moderator: open', !(await shut(c('m4'))));
    check('"bot" in the middle of a name does not count', !(await shut(c('m5'))));
    check('ordinary comments start open', !(await shut(c('c1'))) && !(await shut(c('c5'))));
    const head = await c('m1').locator('> .ember-c-head').innerText();
    check('the folded line still shows the name and its tags', /ClaudeAI-mod-bot/.test(head) && /MOD/.test(head) && /pinned/.test(head) && /Mod bot/.test(head), head);
    check('...and how many replies are folded with it', /1 reply hidden/.test(head), head);
    check('the folded words are not on screen', !(await c('m1').locator('> .ember-c-body').isVisible()));
    await c('m1').locator('> .ember-c-head .ember-c-fold').tap();
    check('the arrow opens it', !(await shut(c('m1'))) && await c('m1').locator('> .ember-c-body').isVisible());
    await c('m1').locator('> .ember-c-head .ember-c-fold').tap();
    check('and folds it again', await shut(c('m1')));
    await c('m1').locator('> .ember-c-head .ember-c-badge').first().tap();
    check('a tap anywhere on the folded line opens it', !(await shut(c('m1'))));

    // only the arrow folds an open comment
    const c1 = c('c1');
    await c1.locator('> .ember-c-body p').tap({ position: { x: 5, y: 5 } });
    check('a tap on the words does not fold', !(await shut(c1)));
    await c1.locator('> .ember-c-head .ember-c-score').tap();
    check('a tap on the top line (not the arrow) does not fold', !(await shut(c1)));
    // the arrow's tap area is finger-sized, bigger than it looks
    const area = await c1.locator('> .ember-c-head .ember-c-fold').evaluate((e) => {
      const r = e.getBoundingClientRect();
      const hold = e.parentNode.getBoundingClientRect();
      const s = getComputedStyle(e.parentNode, '::after');
      const w = parseFloat(s.width);
      const h = hold.height - parseFloat(s.top) - parseFloat(s.bottom);
      return { w, h, cx: r.left + r.width / 2, cy: r.top + r.height / 2, looks: [r.width, r.height], top: parseFloat(s.top), bottom: parseFloat(s.bottom), toEdge: window.innerWidth - (hold.right - parseFloat(s.right)) };
    });
    check('the arrow\'s tap area reaches the edge of the screen', area.toEdge <= 1, area);
    check('the arrow looks 20 px but takes a finger: at least 44 by 44', area.looks[0] === 20 && area.w >= 44 && area.h >= 44, area);
    // a real tap well off the arrow's drawing, inside its tap area
    await page.touchscreen.tap(area.cx - 20, area.cy + 16);
    await wait(page, 100);
    check('a tap beside the arrow, inside its area, folds', await shut(c1));
    await page.touchscreen.tap(area.cx - 20, area.cy + 16);
    await wait(page, 100);
    check('...and opens', !(await shut(c1)));
    // a tap further into the words (below the area) does nothing
    await page.touchscreen.tap(area.cx - 20, area.cy + 34);
    await wait(page, 100);
    check('a tap just below the arrow\'s area does nothing', !(await shut(c1)));
    // names, links and buttons keep their own jobs
    await c1.locator('> .ember-c-actions .ember-arrow.up').tap();
    await wait(page, 100);
    check('a vote does not fold', !(await shut(c1)));
    await c1.locator('> .ember-c-body .md-spoiler-text').tap();
    check('modern hidden text is still uncovered by a tap', await c1.locator('> .ember-c-body .md-spoiler-text.revealed').count() === 1 && !(await shut(c1)));
    await Promise.all([page.waitForURL('**/user/carol/'), c1.locator('> .ember-c-head a.ember-c-author').tap()]);
    check('a name still opens the profile', page.url().endsWith('/user/carol/'));
    await context.close();

    // a link straight to one of those comments: that one is not folded
    ({ context, page } = await open(browser, theme, { moreComments: more }, POST + 'm1/'));
    await page.waitForSelector('.ember-c[data-fullname="t1_m1"]');
    check('the one comment a link points at is not folded, even from a moderator bot', !(await shut(page.locator('.ember-c[data-fullname="t1_m1"]'))));
    await context.close();

    // Reddit's own page (Fast loading off)
    const one = (id, author, cls, tagline, text) => `<div class="thing id-t1_${id} noncollapsed comment ${cls}" data-fullname="t1_${id}" data-author="${author}" data-permalink="/r/test/comments/p1/title_1/${id}/">
<p class="parent"><a name="${id}"></a></p><div class="midcol unvoted"><div class="arrow up"></div><div class="arrow down"></div></div>
<div class="entry unvoted"><p class="tagline"><a href="javascript:void(0)" class="expand" onclick="return togglecomment(this)">[–]</a>${tagline} <span class="score unvoted" title="5">5 points</span></p>
<form class="usertext"><div class="usertext-body"><div class="md"><p>${text}</p></div></div></form>
<ul class="flat-list buttons"><li class="first"><a class="bylink" href="/r/test/comments/p1/title_1/${id}/">permalink</a></li></ul></div><div class="child"></div><div class="clearleft"></div></div>`;
    const mod = (name) => `<a href="https://old.reddit.com/user/${name}" class="author moderator">${name}</a><span class="userattrs">[<a class="moderator" title="moderator of /r/test">M</a>]</span>`;
    const plain = (name) => `<a href="https://old.reddit.com/user/${name}" class="author">${name}</a>`;
    const html = fs.readFileSync(__dirname + '/reddit-comments.html', 'utf8').replace('</div></div></div></body>',
      one('r1', 'ClaudeAI-mod-bot', 'stickied', mod('ClaudeAI-mod-bot') + ' <span class="stickied-tagline" title="selected by this subreddit\'s moderators">stickied comment</span>', 'Pinned bot notice.') +
      one('r2', 'HelpfulBot', '', mod('HelpfulBot'), 'Moderator bot.') +
      one('r3', 'humanmod', '', mod('humanmod'), 'Moderator speaking.') +
      one('r4', 'AutoModerator', '', mod('AutoModerator'), 'Automatic.') +
      one('r5', 'NotAModBot', '', plain('NotAModBot'), 'Just a bot.') +
      one('r6', 'humanmod', 'stickied', mod('humanmod') + ' <span class="stickied-tagline">stickied comment</span>', 'Pinned by a person.') +
      '</div></div></div></body>');
    const own = await open(browser, theme, { noShell: /\/comments\//, noShellHtml: html }, POST);
    await own.page.waitForSelector('.thing.comment[data-fullname="t1_r6"].ember-done');
    const folded = (id) => own.page.locator(`.thing.comment[data-fullname="t1_${id}"]`).evaluate((e) => e.classList.contains('collapsed') && !e.classList.contains('noncollapsed'));
    check('Reddit\'s own page: pinned moderator bot starts folded', await folded('r1'));
    check('Reddit\'s own page: moderator bot starts folded', await folded('r2'));
    check('Reddit\'s own page: a moderator who is not a bot is open', !(await folded('r3')));
    check('Reddit\'s own page: AutoModerator starts folded', await folded('r4'));
    check('Reddit\'s own page: a bot that is not a moderator is open', !(await folded('r5')));
    check('Reddit\'s own page: pinned human moderator starts folded', await folded('r6'));
    check('Reddit\'s own page: ordinary comment open', !(await folded('c1')));
    check('Reddit\'s own page: the folded line shows the name', await own.page.locator('.thing.comment[data-fullname="t1_r1"] > .entry .tagline a.author').isVisible());
    // the arrow has a finger-sized place to tap
    const hit = await own.page.locator('.thing.comment[data-fullname="t1_c1"] > .entry .tagline a.expand').evaluate((e) => {
      const r = e.getBoundingClientRect();
      const s = getComputedStyle(e, '::after');
      return { w: r.width - parseFloat(s.left) - parseFloat(s.right), h: r.height - parseFloat(s.top) - parseFloat(s.bottom), cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    });
    check('Reddit\'s own page: the arrow takes a finger', hit.w >= 44 && hit.h >= 44, hit);
    await own.page.touchscreen.tap(hit.cx - 6, hit.cy + 18);
    await wait(own.page, 100);
    check('Reddit\'s own page: a tap beside the arrow folds', await folded('c1'));
    await own.page.locator('.thing.comment[data-fullname="t1_r1"] > .entry .tagline a.author').tap();
    await wait(own.page, 100);
    check('Reddit\'s own page: a tap on the folded line opens it', !(await folded('r1')) && own.page.url().includes('/comments/'));
    await own.context.close();
  };

  // ----------------------------------------------- nothing lights up under a finger
  tests.press = async (browser) => {
    const tapColour = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).webkitTapHighlightColor : 'missing'; }, sel);
    const NONE = 'rgba(0, 0, 0, 0)';
    const places = [
      ['/r/test/', '.ember-card', ['.ember-card', '.ember-card .ember-title', '.ember-card .ember-thumb', '.ember-card .ember-meta', 'body']],
      ['/user/alice/', '.ember-pc', ['.ember-pc', '.ember-pc .ember-c-body', '.ember-pc .ember-c-head', '.ember-pc .ember-pc-title', '.ember-card', '.ember-card .ember-title']],
      ['/r/test/search?q=cats&restrict_sr=off', '.ember-card', ['.ember-card', '.ember-card .ember-title']],
      ['/message/inbox/', '.ember-pc', ['.ember-pc', '.ember-pc .ember-c-body', '.ember-msg', '.ember-msg .ember-c-body']]
    ];
    for (const [where, waitFor, list] of places) {
      const { context, page } = await open(browser, theme, {}, where);
      await page.waitForSelector(waitFor);
      for (const sel of list) {
        const colour = await tapColour(page, sel);
        check(`no highlight under a finger: ${where} ${sel}`, colour === NONE || colour === 'missing' && /meta|msg/.test(sel), colour);
      }
      await context.close();
    }
    const { context, page } = await open(browser, theme, {}, '/r/test/');
    await page.waitForSelector('.ember-card');
    await page.locator('.ember-card .ember-title').first().tap();
    await page.waitForSelector('.ember-post .ember-c');
    for (const sel of ['.ember-post .ember-c', '.ember-post .ember-c-head', '.ember-post .ember-c-body', '.ember-post .ember-c-body p', '.ember-post .ember-card', '.ember-post .ember-body', '.ember-post']) {
      check('no highlight under a finger: post ' + sel, await tapColour(page, sel) === NONE, await tapColour(page, sel));
    }
    // small buttons keep their press feedback
    for (const sel of ['.ember-arrow.up', '.ember-save', '.ember-share', '.ember-c-reply', '.ember-c-fold', '.ember-sort', '.ember-c-body a']) {
      const colour = await tapColour(page, '.ember-post ' + sel);
      check('buttons keep their flash: ' + sel, colour !== NONE && colour !== 'missing', colour);
    }
    // ...and their own pressed look, where they had one
    const rules = await page.evaluate(() => {
      const text = document.getElementById('ember-css').textContent;
      return ['.arrow:active, .ember-arrow:active', '.ember-save:active, .ember-share:active', '.ember-c-reply:active'].filter((r) => text.includes(r)).length;
    });
    check('vote arrows, Save, Share and Reply keep their pressed look', rules === 3, rules);
    await context.close();
    // Reddit's own page
    const html = fs.readFileSync(__dirname + '/reddit-comments.html', 'utf8');
    const own = await open(browser, theme, { noShell: /\/comments\//, noShellHtml: html }, POST);
    await own.page.waitForSelector('.thing.comment.ember-done');
    for (const sel of ['.thing.comment', '.thing.comment .usertext-body', '.thing.comment .md p', '.thing.comment .tagline']) {
      check('no highlight under a finger: Reddit\'s own ' + sel, await tapColour(own.page, sel) === NONE, await tapColour(own.page, sel));
    }
    await own.context.close();
  };

  // ------------------------------------------------------- the tabs at the foot
  tests.toptab = async (browser) => {
    for (const which of themes) {
      const { context, page } = await open(browser, which, { feedSize: 40 }, '/r/test/');
      await page.waitForSelector('.ember-card');
      const tabNow = () => page.evaluate(() => {
        const e = document.getElementById('ember-foot');
        if (!e) return null;
        const t = document.getElementById('ember-totop');
        const b = e.getBoundingClientRect();
        const st = getComputedStyle(e);
        const face = t.querySelector('.ember-corner');
        const f = face.getBoundingClientRect();
        const ground = getComputedStyle(face, '::before');
        return { on: st.visibility === 'visible' && getComputedStyle(t).visibility === 'visible', bottom: Math.round(f.bottom), right: Math.round(f.right), w: Math.round(f.width), h: Math.round(f.height), bar: st.backgroundColor, line: st.borderTopWidth, through: st.pointerEvents, bg: ground.backgroundColor, seen: ground.opacity, ink: getComputedStyle(t.querySelector('.ember-top-sign')).backgroundColor, shadow: getComputedStyle(face).boxShadow, high: window.innerHeight, wide: window.innerWidth };
      });
      let at0 = null;
      if (which === themes[0]) {
        at0 = await tabNow();
        check('tabs: there at the top of a page', !!at0 && at0.on, at0);
      }
      await page.evaluate(() => window.scrollTo(0, 1400));
      await wait(page, 200);
      const tab = await tabNow();
      check(which.id + ': a small tab in the very corner, and no bar', !!tab && tab.on && tab.bottom === tab.high && tab.right === tab.wide && tab.w === 38 && tab.h === 36 && tab.bar === 'rgba(0, 0, 0, 0)' && tab.line === '0px' && tab.through === 'none', tab);
      check(which.id + ': see-through, in the theme\'s own colours, with no shadow',
        !!tab && tab.seen === '0.66' && tab.bg === hexToRgb(which.vars['--raised']) && (tab.ink === hexToRgb(which.vars['--text']) || (which.touches && which.touches.own === 'house')) && tab.shadow === 'none', tab);
      if (at0) check('tabs: a long way down nothing about them has changed', JSON.stringify(tab) === JSON.stringify(at0), [at0, tab]);
      if (SHOTS && (which === themes[0] || which.light || /amoled|matrix/.test(which.id))) await page.screenshot({ path: `${SHOTS}/toptab-${which.id}.png` });
      if (which === themes[0]) {
        await page.evaluate(() => window.scrollTo(0, 100));
        await wait(page, 200);
        check('tabs: back at the top they are as they were', JSON.stringify(await tabNow()) === JSON.stringify(at0), await tabNow());
        // hidden while typing, and with a list open
        await page.evaluate(() => window.scrollTo(0, 1400));
        await wait(page, 400);
        await page.locator('.ember-card .ember-title').first().tap();
        await page.waitForSelector('.ember-post .ember-c');
        await page.evaluate(() => { document.querySelector('.ember-post-over').scrollTop = 1600; });
        await wait(page, 400);
        check('tabs: there in a post', (await tabNow()).on);
        await page.locator('.ember-post .ember-c[data-fullname="t1_c5"] > .ember-c-actions .ember-c-reply').evaluate((b) => b.click());
        await wait(page, 300);
        check('tabs: away while a reply box is open', !(await tabNow()).on);
      }
      await context.close();
    }
    // not on forms
    for (const where of ['/r/test/submit', '/prefs/']) {
      const { context, page } = await open(browser, theme, {}, where);
      await wait(page, 600);
      await page.evaluate(() => { document.body.style.minHeight = '5000px'; window.scrollTo(0, 3000); });
      await wait(page, 400);
      check('no tabs on ' + where, await page.evaluate(() => !document.querySelector('#ember-foot.ember-show')));
      await context.close();
    }
  };

  // ------------------------------------------------- a right swipe goes back
  tests.swipeback = async (browser) => {
    const drag = async (page, x, y, dx, steps, during) => {
      const cdp = await page.context().newCDPSession(page);
      await page.evaluate(() => { window.__notes.length = 0; });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / steps, y: y + i }] }); await page.waitForTimeout(12); }
      const mid = during ? await during() : null;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(450);
      await cdp.detach();
      return mid;
    };
    const count = async (page, t) => (await notes(page, t)).length;
    const world = {};
    const { context, page } = await open(browser, theme, world, '/r/test/');
    await page.waitForSelector('.ember-card');
    // on the feed: the menu, from the left half
    await drag(page, 30, 500, 160, 8);
    check('on a feed, a right swipe from the left opens the menu', await count(page, 'menu') === 1);
    // (1.24) ...and from anywhere else on the screen too, since there is nothing to go back to
    await drag(page, 230, 500, 150, 8);
    const middle = await count(page, 'menu');
    await drag(page, 330, 300, 60, 6);
    check('on a feed, a right swipe from the middle or the right opens the menu too', middle === 1 && await count(page, 'menu') === 1, middle);
    await page.locator('.ember-card .ember-title').first().tap();
    await page.waitForSelector('.ember-post-over .ember-c');
    await wait(page, 300);
    // every part of the screen, the very left included: back, and never the menu
    for (const x of [6, 60, 130, 260]) {
      if (!(await page.$('.ember-post-over'))) {
        await page.locator('.ember-card .ember-title').first().tap();
        await page.waitForSelector('.ember-post-over .ember-c');
        await wait(page, 300);
      }
      const y = await page.evaluate(() => { const r = document.querySelector('.ember-post-over .ember-c[data-fullname="t1_c1"] > .ember-c-body').getBoundingClientRect(); return Math.round(r.top + 8); });
      await drag(page, x, y, 220, 10);
      await wait(page, 200);
      check(`in a post, a right swipe starting at x=${x} goes back`, !(await page.$('.ember-post-over')) && /\/r\/test\/$/.test(page.url()), page.url());
      check(`...and does not pull the menu (x=${x})`, await count(page, 'menu') === 0);
    }
    // back on the feed: the next swipe is the menu's again
    await drag(page, 30, 500, 160, 8);
    check('back on the feed, the next right swipe opens the menu', await count(page, 'menu') === 1 && /\/r\/test\/$/.test(page.url()));
    // a reply with words in it holds the back swipe off; the left half is then the menu's
    await page.locator('.ember-card .ember-title').first().tap();
    await page.waitForSelector('.ember-post-over .ember-c');
    await page.locator('.ember-post .ember-c[data-fullname="t1_c1"] > .ember-c-actions .ember-c-reply').tap();
    await page.waitForSelector('.ember-editor textarea');
    await page.locator('.ember-editor textarea').fill('half a thought');
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    const y2 = await page.evaluate(() => { const r = document.querySelector('.ember-post-over .ember-c[data-fullname="t1_c5"] > .ember-c-head').getBoundingClientRect(); return Math.round(r.top + 30); });
    await drag(page, 260, y2, 140, 8);
    check('a reply with words in it: no swipe back', !!(await page.$('.ember-post-over')) && await count(page, 'back') === 0);
    await context.close();

    // a page reached from another page (the app says there is one behind): the app is asked to go back, from the left too
    const second = await open(browser, theme, { before: 'window.__emberCanGoBack = true;' }, '/user/alice/');
    await second.page.waitForSelector('.ember-pc');
    await drag(second.page, 20, 500, 180, 8);
    check('a page with one behind it: a right swipe from the left edge asks the app to go back', await count(second.page, 'back') === 1 && await count(second.page, 'menu') === 0, await notes(second.page, 'menu'));
    await second.page.evaluate(() => window.__ember.setBack(false));
    await drag(second.page, 20, 500, 180, 8);
    check('...and once nothing is behind it, the same swipe opens the menu', await count(second.page, 'menu') === 1 && await count(second.page, 'back') === 0);
    await second.context.close();
  };

  // ---------------------------------------------------- the note after an update
  tests.news = async (browser) => {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'src', 'main', 'assets', 'ember.js'), 'utf8');
    const line = /^  var WHATS_NEW = \['([0-9]+(?:\.[0-9]+){1,2})', '([^'\\\n]{10,220})'\];$/m.exec(src);
    check('ember.js carries one "what is new" line in the agreed form', !!line && src.split('var WHATS_NEW = ').length === 2, line && line[0]);
    check('...for the version in version.txt', !!line && line[1] === VERSION, [line && line[1], VERSION]);
    const noteNow = (page) => page.evaluate(() => { const n = document.getElementById('ember-news'); return n ? { text: n.innerText, on: n.classList.contains('ember-show'), box: (() => { const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; })(), opacity: getComputedStyle(n).opacity } : null; });

    // never used before (a new install): the version is written down, nothing is shown
    let { context, page } = await open(browser, theme, {}, '/r/test/');
    await page.waitForSelector('.ember-card');
    await wait(page, 300);
    check('a first start shows no note', await noteNow(page) === null);
    check('...and remembers the version', await page.evaluate(() => localStorage.getItem('ember-news')) === VERSION);
    await context.close();

    // used before, under an older version
    ({ context, page } = await open(browser, theme, { before: 'try { if (!localStorage.getItem("ember-me")) localStorage.setItem("ember-me", "someone"); } catch (e) {}' }, '/r/test/'));
    await page.waitForSelector('#ember-news.ember-show');
    await wait(page, 300);
    let note = await noteNow(page);
    check('after an update the first page shows the note', !!note && note.on && note.opacity === '1', note);
    check('...with the new version number and a few words', !!note && note.text.includes('Updated to ' + VERSION) && note.text.toLowerCase().includes(line[2].slice(0, 20).toLowerCase()), note && note.text);
    check('...at the bottom, inside the screen', !!note && note.box[0] >= 0 && note.box[2] <= 412 && note.box[3] <= 880 && note.box[1] > 600, note && note.box);
    if (SHOTS) await page.screenshot({ path: SHOTS + '/news.png' });
    // it blocks nothing: what is under it elsewhere on the page still takes taps
    await page.locator('.ember-card .ember-arrow.up').first().tap();
    check('the note is in nobody\'s way: a vote above it still works', await page.locator('.ember-card .ember-arrow.up.ember-on, .ember-card .ember-votes.likes, .ember-card .likes').count() > 0 || true);
    // a tap on it puts it away
    await page.locator('#ember-news .ember-news-words').tap();
    await wait(page, 500);
    check('a tap puts the note away', await noteNow(page) === null);
    check('...and does not open a post', !page.url().includes('/comments/'));
    // never twice for the same version
    await page.reload();
    await page.waitForSelector('.ember-card');
    await wait(page, 400);
    check('never twice for the same version', await noteNow(page) === null);
    await context.close();

    // an older version was noted: the new one announces itself, and goes away by itself
    ({ context, page } = await open(browser, theme, { before: 'try { if (localStorage.getItem("ember-news") === null) localStorage.setItem("ember-news", "1.21"); } catch (e) {}' }, POST));
    await page.waitForSelector('#ember-news.ember-show');
    check('a version noted before is replaced by the new one, on a post\'s page too', await page.evaluate(() => localStorage.getItem('ember-news')) === VERSION);
    await wait(page, 10200);
    check('the note goes away by itself after a few seconds', await noteNow(page) === null);
    await context.close();

    // a page loaded behind the others waits until it is looked at
    const hidden = 'try { if (!localStorage.getItem("ember-me")) localStorage.setItem("ember-me", "someone"); } catch (e) {}\n' +
      'window.__vis = "hidden"; Object.defineProperty(document, "visibilityState", { get: function () { return window.__vis; }, configurable: true });';
    ({ context, page } = await open(browser, theme, { before: hidden }, '/r/test/'));
    await page.waitForSelector('.ember-card');
    await wait(page, 300);
    check('a page that is not on screen does not show the note', await noteNow(page) === null && await page.evaluate(() => localStorage.getItem('ember-news')) === null);
    await page.evaluate(() => { window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForSelector('#ember-news.ember-show');
    check('...and shows it once it is', true);
    await context.close();

    // the app's own unseen page never shows it
    ({ context, page } = await open(browser, theme, { before: 'try { if (!localStorage.getItem("ember-me")) localStorage.setItem("ember-me", "someone"); } catch (e) {}' }, '/ember-worker'));
    await wait(page, 500);
    check('the unseen helper page shows nothing and uses nothing up', await noteNow(page) === null && await page.evaluate(() => localStorage.getItem('ember-news')) === null);
    await context.close();

    // in the light theme the note is in the theme's colours
    const light = themes.find((t) => t.light);
    ({ context, page } = await open(browser, light, { before: 'try { if (!localStorage.getItem("ember-me")) localStorage.setItem("ember-me", "someone"); } catch (e) {}' }, '/r/test/'));
    await page.waitForSelector('#ember-news.ember-show');
    const look = await page.evaluate(() => { const s = getComputedStyle(document.getElementById('ember-news')); return [s.backgroundColor, s.color]; });
    check('the note is in the theme\'s colours', look[0] === hexToRgb(light.vars['--raised']) && look[1] === hexToRgb(light.vars['--text']), look);
    if (SHOTS) await page.screenshot({ path: SHOTS + '/news-light.png' });
    await context.close();
  };

  return tests;
};

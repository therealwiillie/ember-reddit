// Checks for Ember 1.26, in the same headless browser and against the same stand-in
// for Reddit as run.js (which loads this file):
//
//   talk        Context and Thread on inbox and profile comments, and the screen
//               that shows one conversation
//   layout      the compact feed layout
//   readmark    opening a post's picture, video or link marks it as read
//
//   node tools/pagetest/run.js talk | layout | readmark
//
// Nothing here is from a real account: the codes and names are made up, in the shape
// Reddit uses (a comment's code has had 13 characters since 2026).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { comment, serve } = require('./mock.js');

module.exports = ({ check, open, css, notes, themes, script, hexToRgb, strayColours, SHOTS }) => {
  const theme = themes[0];
  const wait = (page, ms) => page.waitForTimeout(ms);
  /** A finger pulled `by` pixels up (less than 0) or down the screen, slowly enough to be a drag. */
  async function drag(page, x, y, by) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + by * i / 6 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  }
  const closed = (page, left) => page.waitForFunction((left) => document.querySelectorAll('.ember-post').length === left, left || 0);
  const tests = {};
  const LONG = (i) => '19abcdefghj' + String(10 + i);               // 13 characters
  const THREAD = '/r/test/comments/1ab2cd3/a_made_up_title/';
  const now = () => Date.now() / 1000;
  const asked = (world) => world.log.filter((l) => !/^GET \/(user\/[^/]+|message\/[a-z]+)\/$/.test(l));

  /** A comment as the inbox has it. `kind` is Reddit's word for what it is. */
  function mail(i, kind, extra) {
    const id = LONG(i);
    return { kind: 't1', data: Object.assign({ name: 't1_' + id, id, author: 'carol', body_html: '<div class="md"><p>Inbox comment ' + i + '.</p></div>', body: 'Inbox comment ' + i + '.', subject: kind === 'post_reply' ? 'post reply' : (kind === 'username_mention' ? 'username mention' : 'comment reply'), type: kind, was_comment: true, new: i === 1, context: THREAD + id + '/?context=3', parent_id: kind === 'post_reply' ? 't3_1ab2cd3' : 't1_' + LONG(70), link_title: 'A made up title', subreddit: 'test', created_utc: now() - 600 * i, likes: null, score: 3, dest: 'me', replies: '' }, extra || {}) };
  }
  const letter = (id) => ({ kind: 't4', data: { name: 't4_' + id, id, author: 'erin', dest: 'me', subject: 'About the meetup', body_html: '<div class="md"><p>Are you coming?</p></div>', new: false, was_comment: false, created_utc: now() - 4000, replies: '' } });
  const manyMails = (n) => { const list = []; for (let i = 1; i <= n; i++) list.push(mail(i, ['comment_reply', 'post_reply', 'username_mention'][i % 3])); return list; };

  const words = (page) => page.evaluate(() => [...document.querySelectorAll('.ember-pc')].map((card) => ({
    links: [...card.querySelectorAll('.ember-context')].map((a) => a.textContent + ' ' + a.getAttribute('href')),
    title: (card.querySelector('.ember-pc-title') || {}).tagName + ' ' + ((card.querySelector('.ember-pc-title') || { getAttribute() {} }).getAttribute('href') || '')
  })));
  /** Where the marked comment and what is above it are, on the post in front. */
  const placed = (page) => page.evaluate(() => {
    const front = [...document.querySelectorAll('.ember-post')].pop();
    const box = front.querySelector('.ember-c-focus');
    if (!box) return null;
    const bar = front.querySelector('.ember-single').getBoundingClientRect();
    const head = box.querySelector('.ember-c-head').getBoundingClientRect();
    const end = box.querySelector(':scope > .ember-c-actions').getBoundingClientRect();
    const above = box.parentNode.closest('.ember-c');
    const aboveEnd = above && above.querySelector(':scope > .ember-c-actions').getBoundingClientRect();
    return { barTop: Math.round(bar.top), barEnd: Math.round(bar.bottom), head: Math.round(head.top), end: Math.round(end.bottom), aboveEnd: above ? Math.round(aboveEnd.bottom) : null, high: innerHeight };
  });

  // ------------------------------------------------------------------ talk

  tests.talk = async (browser) => {
    // ---- the buttons, in the shapes Reddit's answers come in
    {
      const cases = [
        {},                                                                   // 1: as Reddit writes it today
        { permalink: 'https://old.reddit.com' + THREAD + LONG(2) + '/' },
        { permalink: undefined },                                             // 3: only the post's address
        { permalink: undefined, link_permalink: undefined },                  // 4: only the codes
        { permalink: 'http://www.reddit.com' + THREAD + LONG(5) },            // 5: http, no slash at the end
        { permalink: undefined, link_permalink: 'https://www.reddit.com/r/test/comments/1ab2cd3/' },   // 6: no title in it
        { permalink: undefined, link_permalink: undefined, link_id: undefined },   // 7: nothing at all
        { permalink: 'https://evil.example' + THREAD + 'xx/', link_permalink: undefined, link_id: undefined }
      ];
      const world = { listSize: 8, listed: (i) => Object.assign({ name: 't1_' + LONG(i), id: LONG(i), permalink: THREAD + LONG(i) + '/', link_permalink: 'https://old.reddit.com' + THREAD, link_id: 't3_1ab2cd3' }, cases[i - 1]) };
      const { context, page } = await open(browser, theme, world, '/user/alice/comments/');
      await page.waitForSelector('.ember-pc');
      const cards = await words(page);
      const want = (i, base) => ['Context ' + base + LONG(i) + '/?context=3', 'Thread ' + base];
      for (const i of [1, 2, 3, 5]) {
        check('profile comment ' + i + ' has Context and Thread', JSON.stringify(cards[i - 1].links) === JSON.stringify(want(i, THREAD)) && cards[i - 1].title === 'A ' + THREAD, cards[i - 1]);
      }
      check('...also when Reddit gives only the codes', cards[3].links[0] === 'Context /r/test/comments/1ab2cd3/_/' + LONG(4) + '/?context=3' && /^Thread \/r\/test\/comments\/1ab2cd3\//.test(cards[3].links[1]), cards[3]);
      check('...or the post without its title', cards[5].links[0] === 'Context /r/test/comments/1ab2cd3/_/' + LONG(6) + '/?context=3', cards[5]);
      check('with nothing to go on there is no button that leads nowhere', cards[6].links.length === 0 && cards[7].links.length === 0, [cards[6], cards[7]]);
      check('...and Diagnostics says so', (await notes(page, 'timing')).some((n) => /2 comments came without an address/.test(n.text)), await notes(page, 'timing'));
      await context.close();
    }

    // ---- the inbox: what gets them, one request, and Back
    {
      const world = { mail: manyMails(16).concat([letter('m1')]) };
      const { context, page } = await open(browser, theme, world, '/message/inbox/');
      await page.waitForSelector('.ember-pc');
      const cards = await words(page);
      check('every comment reply, post reply and mention has both buttons', cards.slice(0, 16).every((c, i) => c.links.length === 2 && c.links[0] === 'Context ' + THREAD + LONG(i + 1) + '/?context=3' && c.links[1] === 'Thread ' + THREAD && c.title === 'A ' + THREAD), cards.slice(0, 3));
      check('a private message has neither', cards[16].links.length === 0, cards[16]);
      check('nothing was fetched for the buttons', asked(world).length === 1, world.log);

      // from the middle of the list, so there is a place to return to
      const card = page.locator('.ember-pc').nth(9);
      await card.scrollIntoViewIfNeeded();
      await wait(page, 200);
      const y = await page.evaluate(() => scrollY);
      check('(the list is scrolled)', y > 200, y);
      world.focusAuthor = 'carol';
      let before = world.log.length;
      await card.locator('.ember-context').first().tap();
      await page.waitForSelector('.ember-post .ember-c-focus');
      await wait(page, 400);
      check('Context makes one request, for that comment with three above it', world.log.length === before + 1 && world.log[before] === 'GET ' + THREAD + LONG(10) + '/.json?raw_json=1&context=3&sort=top', world.log.slice(before));
      check('the bar says what this is', (await page.locator('.ember-post .ember-single').textContent()).startsWith('You are looking at one conversation.') && await page.locator('.ember-single-all').textContent() === 'View all comments', await page.locator('.ember-post .ember-single').textContent());
      let at = await placed(page);
      check('the comment is on screen, under the bar, with what it answers above it', at && at.barTop === 0 && at.head >= at.barEnd && at.end <= at.high && at.aboveEnd > at.barEnd && at.aboveEnd <= at.head, at);
      check('only that comment is marked', await page.locator('.ember-c-focus').count() === 1 && await page.locator('.ember-c-focus').getAttribute('data-fullname') === 't1_' + LONG(10));
      check('its replies are under it', await page.locator('.ember-c-focus > .ember-c-kids > .ember-c').count() === 1);
      const tint = await css(page, '.ember-c-focus > .ember-c-body', 'backgroundColor');
      check('it stands out from the others', tint !== await css(page, '.ember-c', 'backgroundColor') && tint !== 'rgba(0, 0, 0, 0)' && /3px 0px 0px/.test(await css(page, '.ember-c-focus > .ember-c-body', 'boxShadow')), tint);
      const kid = await page.evaluate(() => getComputedStyle(document.querySelector('.ember-c-focus .ember-c .ember-c-body')).backgroundColor);
      check('...and its replies do not', kid === 'rgba(0, 0, 0, 0)', kid);
      await page.screenshot({ path: `${SHOTS}/conversation.png` });
      before = world.log.length;
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('.ember-post'));
      await wait(page, 500);
      check('Back returns to the same place in the inbox, with nothing loaded', await page.evaluate(() => scrollY) === y && world.log.length === before && page.url().endsWith('/message/inbox/'), [await page.evaluate(() => scrollY), y, world.log.slice(before)]);

      // Thread, and the title, open the whole post from the top
      for (const [name, sel] of [['Thread', '.ember-context:nth-of-type(2)'], ['the title', '.ember-pc-title']]) {
        before = world.log.length;
        await card.locator(sel).tap();
        await page.waitForSelector('.ember-post .ember-c');
        await wait(page, 300);
        const got = await page.evaluate(() => ({ top: document.querySelector('.ember-post').scrollTop, bar: document.querySelector('.ember-post .ember-single').textContent, all: document.querySelectorAll('.ember-post .ember-clist > .ember-c').length, path: location.pathname + location.search }));
        // (The copy saved a moment ago serves the second one.)
        check(name + ' opens the whole post, from the top, with at most one request', got.top === 0 && got.bar === '' && got.all >= 4 && got.path === THREAD && world.log.slice(before).length <= 1 && world.log.slice(before).every((l) => l.startsWith('GET ' + THREAD + '.json?')), [got, world.log.slice(before)]);
        await page.goBack();
        await page.waitForFunction(() => !document.querySelector('.ember-post'));
      }

      // the unread one: opening it takes its mark away
      const unread = page.locator('.ember-pc.ember-unread');
      check('(one card is unread)', await unread.count() === 1);
      await page.evaluate(() => scrollTo(0, 0));
      await page.locator('.ember-pc').first().locator('.ember-c-body').tap();
      await page.waitForSelector('.ember-post .ember-c-focus');
      check('a tap on the words is the same as Context', new URL(page.url()).search === '?context=3' && await page.locator('.ember-c-focus').getAttribute('data-fullname') === 't1_' + LONG(1), page.url());
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('.ember-post'));
      check('a reply that was opened no longer stands out as unread', await unread.count() === 0 && await page.locator('.ember-new').count() === 0);
      check('nothing but reading was asked of Reddit', world.log.every((l) => l.startsWith('GET ')), world.log.filter((l) => !l.startsWith('GET ')));
      await context.close();
    }

    // ---- a post with a lot of text above its comments; "View all comments"; moving on from there
    {
      const long = '<p>' + 'A long text that goes on for a good while about one thing. '.repeat(40) + '</p>';
      const deep = { kind: 'more', data: { id: '_', name: 't1__', parent_id: 't1_' + LONG(41), children: [], count: 0 } };
      const rest = { kind: 'more', data: { id: LONG(42), name: 't1_' + LONG(42), parent_id: 't1_' + LONG(3), children: [LONG(42), LONG(43)], count: 2 } };
      const world = { mail: manyMails(3), postBody: '<div class="md">' + long + '</div>', focusReplies: [comment(LONG(41), 'heidi', '<p>An answer.</p>', [deep]), rest] };
      const { context, page } = await open(browser, theme, world, '/message/inbox/');
      await page.waitForSelector('.ember-pc');
      await page.locator('.ember-pc').nth(2).locator('.ember-context').first().tap();
      await page.waitForSelector('.ember-post .ember-c-focus');
      await wait(page, 300);
      let at = await placed(page);
      check('under a long post it is scrolled to, with the comment above it in view', at.barTop === 0 && at.head > at.barEnd && at.end <= at.high && at.aboveEnd > at.barEnd, at);
      await page.locator('.ember-c-more', { hasText: 'Load 2 more' }).tap();
      await page.waitForSelector('.ember-c[data-fullname="t1_' + LONG(43) + '"]');
      check('"Load more replies" works in a conversation', world.log.some((l) => l.includes('/api/morechildren') && l.includes(LONG(42) + '%2C' + LONG(43))), world.log.slice(-2));
      const count = await page.locator('.ember-post').count();
      await page.locator('.ember-c-more', { hasText: 'Continue this thread' }).tap();
      await page.waitForFunction((n) => document.querySelectorAll('.ember-post').length === n + 1, count);
      await page.waitForFunction(() => { const p = [...document.querySelectorAll('.ember-post')].pop(); return p.querySelector('.ember-c-focus'); });
      check('"Continue this thread" opens the deeper part', world.log[world.log.length - 1].includes('/' + LONG(41) + '/.json?'), world.log.slice(-1));
      await page.goBack();
      await page.waitForFunction((n) => document.querySelectorAll('.ember-post').length === n, count);
      let before = world.log.length;
      await page.locator('.ember-single-all').tap();
      await page.waitForFunction((n) => document.querySelectorAll('.ember-post').length === n + 1, count);
      await wait(page, 400);
      check('"View all comments" opens the whole post with one request', world.log.length === before + 1 && /comments\/p1\/title_1\/\.json\?/.test(world.log[before]) && !new URL(page.url()).search, world.log.slice(before));
      await page.goBack();
      await wait(page, 300);
      check('Back returns to the conversation', await page.locator('.ember-post').count() === 1 && await page.locator('.ember-post .ember-c-focus').count() === 1);
      await page.goBack();
      await wait(page, 300);
      check('...and then to the inbox', await page.locator('.ember-post').count() === 0 && page.url().endsWith('/message/inbox/'), page.url());
      await context.close();
    }

    // ---- a link to a comment in what someone wrote
    {
      const world = { listed: (i) => (i === 1 ? { body_html: '<div class="md"><p>See <a href="https://www.reddit.com' + THREAD + LONG(8) + '/">this</a></p></div>' } : {}) };
      const { context, page } = await open(browser, theme, world, '/user/alice/comments/');
      await page.waitForSelector('.ember-pc');
      await page.locator('.ember-pc .ember-c-body a').first().tap();
      await page.waitForSelector('.ember-post .ember-c-focus');
      check('a link to a single comment opens in Ember', page.url().includes(LONG(8)), page.url());
      await context.close();
    }

    // ---- what is done in the conversation shows on the card underneath
    {
      const mine = (i, extra) => mail(i, 'comment_reply', Object.assign({ author: 'willow_w' }, extra));
      const world = { set: { me: 'willow_w' }, mail: [mine(1, { new: false }), mine(2)], focusAuthor: 'willow_w', focusBody: '<p>My words.</p>', focusExtra: { body: 'My words.' } };
      const { context, page } = await open(browser, theme, world, '/message/inbox/');
      await page.waitForSelector('.ember-pc');
      const under = page.locator('.ember-pc').first();
      // a full copy of the thread first, so that it could be served stale afterwards
      await under.locator('.ember-context').nth(1).tap();
      await page.waitForSelector('.ember-post .ember-c');
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('.ember-post'));
      await under.locator('.ember-context').first().tap();
      await page.waitForSelector('.ember-post .ember-c-focus');
      const own = page.locator('.ember-c-focus > .ember-c-actions');
      check('vote, Edit, Delete, Reply and Save are there as on a full thread', (await own.locator('button').evaluateAll((b) => b.map((x) => x.textContent || x.getAttribute('aria-label')).join())) === 'upvote,downvote,Edit,Delete,Reply,Save', await own.locator('button').evaluateAll((b) => b.map((x) => x.textContent || x.getAttribute('aria-label')).join()));
      await own.locator('.ember-arrow.up').tap();
      await own.locator('.ember-save').tap();
      await page.waitForSelector('.ember-c-focus > .ember-c-actions .likes');
      await page.waitForSelector('.ember-c-focus > .ember-c-actions .ember-saved');
      check('a vote and a save show on the card underneath too', await under.locator('.ember-votes.likes').count() === 1 && await under.locator('.ember-saved').count() === 1);
      await own.locator('[data-own="edit"]').tap();
      await page.locator('.ember-c-focus textarea').fill('Changed words.');
      await page.locator('.ember-c-focus .ember-editor-post').tap();
      await page.waitForFunction(() => /Changed words/.test(document.querySelector('.ember-c-focus > .ember-c-body').textContent));
      check('so do changed words', /Changed words/.test(await under.locator('.ember-c-body').textContent()) && /edited/.test(await under.locator('.ember-c-age').textContent()), await under.textContent());
      // a reply, then the whole thread: not from the copy saved before it
      await own.locator('.ember-c-reply:not(.ember-own)').tap();
      await page.locator('.ember-c-focus .ember-c-editor textarea').fill('One more thing.');
      await page.locator('.ember-c-focus .ember-c-editor .ember-editor-post').tap();
      await page.waitForFunction(() => /One more thing/.test(document.querySelector('.ember-c-focus > .ember-c-kids').textContent));
      const before = world.log.length;
      await page.locator('.ember-single-all').tap();
      await page.waitForFunction(() => document.querySelectorAll('.ember-post').length === 2 && document.querySelectorAll('.ember-post')[1].querySelector('.ember-c'));
      check('the whole thread is asked for afresh after a reply', world.log.slice(before).some((l) => /comments\/p1\/title_1\/\.json/.test(l)), world.log.slice(before));
      await page.goBack();
      await page.waitForFunction(() => document.querySelectorAll('.ember-post').length === 1);
      await own.locator('[data-own="delete"]').tap();
      await page.locator('.ember-sheet-danger').tap();
      await page.waitForFunction(() => document.querySelectorAll('.ember-pc').length === 1);
      check('a deleted comment goes from the list underneath', await page.locator('.ember-pc').getAttribute('data-fullname') === 't1_' + LONG(2));
      check('...and the bar says it was deleted', /You deleted this comment/.test(await page.locator('.ember-single').textContent()), await page.locator('.ember-single').textContent());
      await context.close();
    }

    // ---- a reply sent from the inbox is there when its conversation is opened again
    {
      const world = { mail: [mail(1, 'comment_reply'), mail(2, 'comment_reply')] };
      const { context, page } = await open(browser, theme, world, '/message/inbox/');
      await page.waitForSelector('.ember-pc');
      const card = page.locator('.ember-pc').first();
      await card.locator('.ember-context').first().tap();
      await page.waitForSelector('.ember-c-focus');
      await page.goBack();
      await closed(page);
      await card.locator('.ember-c-reply').tap();
      await card.locator('textarea').fill('My answer from the inbox');
      await card.locator('.ember-editor-post').tap();
      await page.waitForSelector('.ember-pc-sent');
      const before = world.log.length;
      await card.locator('.ember-context').first().tap();
      await page.waitForSelector('.ember-c-focus');
      check('after a reply from the inbox, Context asks afresh, once', world.log.slice(before).length === 1 && /comments\//.test(world.log[before]), world.log.slice(before));
      // read is read, also after going somewhere else and coming Back to the saved copy
      await page.goBack();
      await closed(page);
      await page.evaluate(() => { location.href = '/r/test/'; });
      await page.waitForSelector('.ember-card');
      const then = world.log.length;
      await page.goBack();
      await page.waitForSelector('.ember-pc');
      await wait(page, 500);
      check('a reply you opened is still read after going elsewhere and Back', await page.locator('.ember-unread').count() === 0 && await page.locator('.ember-new').count() === 0 && await page.locator('.ember-pc').count() === 2, world.log.slice(then));
      check('...with the inbox not asked for again', !world.log.slice(then).some((l) => /message/.test(l) && /json/.test(l)), world.log.slice(then));
      await context.close();
    }

    // ---- changed and deleted comments stay so in the copy that Back shows
    {
      const world = { set: { me: 'willow_w' }, listed: (i) => ({ name: 't1_' + LONG(i), id: LONG(i), permalink: THREAD + LONG(i) + '/', body: 'My words.' }), focusAuthor: 'willow_w', focusBody: '<p>My words.</p>', focusExtra: { body: 'My words.' } };
      const { context, page } = await open(browser, theme, world, '/user/willow_w/comments/');
      await page.waitForSelector('.ember-pc');
      const all = await page.locator('.ember-pc').count();
      const own = page.locator('.ember-c-focus > .ember-c-actions');
      await page.locator('.ember-pc').nth(1).locator('.ember-context').first().tap();
      await page.waitForSelector('.ember-c-focus');
      await own.locator('[data-own="edit"]').tap();
      await page.locator('.ember-c-focus textarea').fill('Changed words.');
      await page.locator('.ember-c-focus .ember-editor-post').tap();
      await page.waitForFunction(() => /Changed words/.test(document.querySelector('.ember-c-focus > .ember-c-body').textContent));
      await page.goBack();
      await closed(page);
      await page.locator('.ember-pc').first().locator('.ember-context').first().tap();
      await page.waitForSelector('.ember-c-focus');
      await own.locator('[data-own="delete"]').tap();
      await page.locator('.ember-sheet-danger').tap();
      await page.waitForFunction((n) => document.querySelectorAll('.ember-pc').length === n - 1, all);
      await page.goBack();
      await closed(page);
      await page.evaluate(() => { location.href = '/r/test/'; });
      await page.waitForSelector('.ember-card');
      const before = world.log.length;
      await page.goBack();
      await page.waitForSelector('.ember-pc');
      await wait(page, 500);
      const got = await page.evaluate(() => [...document.querySelectorAll('.ember-pc')].map((c) => c.getAttribute('data-fullname') + ' ' + c.querySelector('.ember-c-body').textContent.trim() + ' ' + /edited/.test(c.querySelector('.ember-c-age').textContent)));
      check('a deleted comment does not come back with Back, and a changed one keeps its new words', got.length === all - 1 && got[0].startsWith('t1_' + LONG(2) + ' Changed words.') && / true$/.test(got[0]) && !got.some((g) => g.includes(LONG(1))), [all, got, world.log.slice(before)]);
      check('...and nothing was asked for', !world.log.slice(before).some((l) => /json/.test(l)), world.log.slice(before));
      await context.close();
    }

    // ---- one post open twice: what is done in the whole thread, seen from the conversation under it
    {
      const words = 'A line that goes on for a while about one thing. ';
      const world = { set: { me: 'willow_w' }, mail: [mail(1, 'comment_reply', { author: 'willow_w' }), mail(2, 'comment_reply')], focusAuthor: 'willow_w', focusBody: '<p>Old words.</p>', focusExtra: { body: 'Old words.' },
        focusReplies: [...Array(20)].map((x, i) => comment('k' + (10 + i), 'heidi', '<p>' + words.repeat(4) + '</p>')), made: [{ id: LONG(1), author: 'willow_w', text: 'Old words.', parent: 't1_c2' }],
        postIs: { id: '1ab2cd3', name: 't3_1ab2cd3', permalink: THREAD } };
      const { context, page } = await open(browser, theme, world, '/message/inbox/');
      let slow = 0;
      await context.route(/comments\/.*\.json/, async (route) => { if (slow) await new Promise((r) => setTimeout(r, slow)); await route.fallback(); });
      await page.waitForSelector('.ember-pc');
      await page.locator('.ember-context').first().tap();
      await page.waitForSelector('.ember-c-focus');
      await page.goBack();
      await closed(page);
      // The saved copy shows first; the fresh one arrives while you write, and is held back.
      await page.evaluate(() => { const real = Date.now; Date.now = () => real() + 300000; });
      slow = 1200;
      await page.locator('.ember-context').first().tap();
      await page.waitForSelector('.ember-c-focus');
      await page.locator('.ember-c-focus > .ember-c-actions .ember-c-reply:not(.ember-own)').tap();
      await page.waitForSelector('.ember-news-bar');
      await page.locator('.ember-c-focus .ember-editor-cancel').first().tap();
      slow = 0;
      await page.locator('.ember-single-all').tap();
      await page.waitForFunction(() => document.querySelectorAll('.ember-post').length === 2 && document.querySelectorAll('.ember-post')[1].querySelector('.ember-c-mine'));
      const front = page.locator('.ember-post').nth(1);
      await front.locator('.ember-c-mine [data-own="edit"]').first().tap();
      await front.locator('textarea').first().fill('New words.');
      await front.locator('.ember-editor-post').first().tap();
      await page.waitForFunction(() => /New words/.test(document.querySelector('.ember-c-focus > .ember-c-body').textContent));
      check('words changed in the whole thread change in the conversation under it', true);
      check('...which no longer offers the copy from before that', await page.locator('.ember-news-bar').count() === 0);
      await front.locator('.ember-c-mine [data-own="delete"]').first().tap();
      await page.locator('.ember-sheet-danger').tap();
      await page.waitForFunction(() => document.querySelectorAll('.ember-pc').length === 1);
      await page.goBack();
      await closed(page, 1);
      check('deleted in the whole thread, the conversation under it says so', /You deleted this comment/.test(await page.locator('.ember-single').textContent()), await page.locator('.ember-single').textContent());
      await context.close();
    }

    // ---- not there any more
    for (const [name, extra, want] of [
      ['a comment Reddit no longer has', { gone: [LONG(1)] }, /not here any more/],
      ['a comment its writer deleted', { focusAuthor: '[deleted]', focusBody: '<p>[deleted]</p>' }, /deleted by the person who wrote it/],
      ['a comment a moderator removed', { focusAuthor: '[deleted]', focusBody: '<p>[removed]</p>' }, /removed by a moderator/],
      ['a comment Reddit removed', { focusAuthor: '[deleted]', focusBody: '<p>[ Removed by Reddit ]</p>' }, /removed by Reddit/]
    ]) {
      const world = Object.assign({ mail: manyMails(1) }, extra);
      const { context, page } = await open(browser, theme, world, '/message/inbox/');
      await page.waitForSelector('.ember-pc');
      await page.locator('.ember-context').first().tap();
      await page.waitForSelector('.ember-single-lost');
      const seen = await page.evaluate(() => { const r = document.querySelector('.ember-single-lost').getBoundingClientRect(); return { text: document.querySelector('.ember-single-lost').textContent, on: r.top >= 0 && r.bottom < innerHeight, card: !!document.querySelector('.ember-post .ember-card') }; });
      check(name + ': says so plainly, on screen, under its post', want.test(seen.text) && seen.on && seen.card, seen);
      await context.close();
    }
    for (const [name, where, want] of [['Context', 0, /comment is not on Reddit any more/], ['Thread', 1, /post is not on Reddit any more/]]) {
      const world = { mail: manyMails(1), postStatus: 404 };
      const { context, page } = await open(browser, theme, world, '/message/inbox/');
      await page.waitForSelector('.ember-pc');
      await page.locator('.ember-context').nth(where).tap();
      await page.waitForSelector('.ember-post .ember-more-note');
      const text = await page.locator('.ember-post .ember-more-text').first().textContent();
      check(name + ' on something that is gone altogether: plain words, no blank screen', want.test(text), text);
      check('...and it is asked for once', world.log.filter((l) => /comments\//.test(l)).length === 1, world.log);
      await context.close();
    }
    for (const [by, extra, want] of [['deleted', { removed_by_category: 'deleted', author: '[deleted]' }, /posted this has deleted it/], ['moderator', { removed_by_category: 'moderator', selftext: '[removed]' }, /removed by the subreddit's moderators/], ['reddit', { removed_by_category: 'reddit' }, /removed by Reddit/], ['nobody', {}, /^$/]]) {
      const world = { mail: manyMails(1), postIs: extra };
      const { context, page } = await open(browser, theme, world, '/message/inbox/');
      await page.waitForSelector('.ember-pc');
      await page.locator('.ember-context').nth(1).tap();
      await page.waitForSelector('.ember-post .ember-c');
      check('a post removed by ' + by + ' says so', want.test(await page.locator('.ember-post-gone').textContent()), await page.locator('.ember-post-gone').textContent());
      await context.close();
    }

    // ---- the address opened as a page of its own, and a saved copy brought up to date
    {
      const long = '<p>' + 'A long text that goes on for a good while about one thing. '.repeat(40) + '</p>';
      const world = { postBody: '<div class="md">' + long + '</div>' };
      const { context, page } = await open(browser, theme, world, THREAD + LONG(5) + '/?context=3');
      await page.waitForSelector('.ember-c-focus');
      await wait(page, 300);
      const at = await placed(page);
      check('as a page of its own: the bar is at the top and the comment on screen', at.barTop === 0 && at.head > at.barEnd && at.end <= at.high, at);
      await page.goto('https://old.reddit.com/r/test/');
      await page.waitForSelector('.ember-card');
      await context.close();
    }

    // ---- Reddit's own profile page (Fast loading off)
    {
      const world = { noShell: /^\/user/ };
      const { context, page } = await open(browser, theme, world, '/user/alice/');
      await page.waitForSelector('.ember-pc');
      const cards = await words(page);
      check("on Reddit's own profile page the comments have both too", cards.length === 2 && cards.every((c) => c.links.length === 2), cards);
      await context.close();
    }

    // ---- narrow screens
    for (const width of [412, 384, 360, 320]) {
      const world = { mail: manyMails(3) };
      const { context, page } = await open(browser, theme, world, '/message/inbox/');
      await page.setViewportSize({ width, height: 700 });
      await page.waitForSelector('.ember-pc');
      const fit = await page.evaluate(() => {
        const row = document.querySelector('.ember-pc-actions');
        const parts = [...row.querySelectorAll('button, a')].map((n) => n.getBoundingClientRect());
        return { right: Math.max(...parts.map((r) => r.right)), overlap: parts.some((r, i) => i && r.left < parts[i - 1].right - 0.5), wide: innerWidth, high: Math.min(...parts.map((r) => r.height)), lines: parts.every((r) => Math.abs(r.top + r.height / 2 - parts[0].top - parts[0].height / 2) < 2) };
      });
      check('at ' + width + ' wide the row of buttons fits', fit.right <= fit.wide && !fit.overlap && fit.lines && fit.high >= 40, fit);
      await context.close();
    }
  };

  // ---------------------------------------------------------------- layout

  // A feed as Reddit writes it, with every kind of post.
  const PICTURE = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="140" height="140"%3E%3Crect width="140" height="140" fill="%23888"/%3E%3C/svg%3E';
  const FEED = [
    { t: 'Weekly questions thread', self: 1, pin: 1, flair: 'Megathread' },
    { t: 'A video from Reddit itself', url: 'https://v.redd.it/abc123', d: 'v.redd.it', th: 1, flair: 'Video - OC' },
    { t: 'A story with a headline that is long enough to need a second line on any phone that is not a tablet, and then some more', url: 'https://news.example/a', d: 'news.example', th: 1 },
    { t: 'Several pictures', url: 'https://www.reddit.com/gallery/zz1', d: 'reddit.com', th: 1, gallery: 1, flair: 'OC' },
    { t: 'One picture', url: 'https://i.redd.it/a.jpg', d: 'i.redd.it', th: 1 },
    { t: 'A question for everyone?', self: 1 },
    { t: 'Something on YouTube', url: 'https://www.youtube.com/watch?v=abc', d: 'youtube.com', th: 1 },
    { t: 'A spoiler picture', url: 'https://i.redd.it/b.jpg', d: 'i.redd.it', th: 1, spoiler: 1 },
    { t: 'A picture not for work', url: 'https://i.redd.it/c.jpg', d: 'i.redd.it', th: 1, nsfw: 1 },
    { t: 'A clip on another site', url: 'https://streamable.com/abcd', d: 'streamable.com', th: 1 },
    { t: 'A link without a picture', url: 'https://en.example/wiki', d: 'en.example' },
    { t: 'Another picture', url: 'https://i.redd.it/d.jpg', d: 'i.redd.it', th: 1 }
  ];
  function row(p, i) {
    const id = 'z' + (i + 1);
    const there = '/r/somewhere/comments/' + id + '/post_' + (i + 1) + '/';
    const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    return `<div class="thing id-t3_${id} link ${p.self ? 'self' : ''} ${p.pin ? 'stickied' : ''} ${p.spoiler ? 'spoiler' : ''}" data-fullname="t3_${id}" data-author="somebody_here" data-subreddit="somewhere" data-permalink="${there}" data-url="${p.self ? there : p.url}" data-domain="${p.self ? 'self.somewhere' : p.d}" data-timestamp="${Date.now() - i * 3600000}" data-comments-count="${i * 31}" data-score="${i * 97}" ${p.gallery ? 'data-is-gallery="true"' : ''} ${p.nsfw ? 'data-nsfw="true"' : ''} ${p.spoiler ? 'data-spoiler="true"' : ''}>
    ${p.th ? `<a class="thumbnail" href="#"><img src='${PICTURE}'></a>` : ''}
    <div class="midcol unvoted"><div class="score unvoted" title="${i * 97}">${i * 97}</div></div>
    <div class="entry unvoted"><p class="title"><a class="title" href="${there}">${esc(p.t)}</a>${p.flair ? `<span class="linkflairlabel" title="${p.flair}">${p.flair}</span>` : ''}</p><ul class="flat-list buttons"><li><a class="comments" href="${there}">${i * 31} comments</a></li></ul></div></div>`;
  }
  const rows = (n) => { let out = ''; for (let i = 0; i < n; i++) out += row(FEED[i % FEED.length], i); return out; };
  // (feedSize 0 would be the stand-in's usual six posts; one is the fewest it adds.)
  const feed = (n, extra) => Object.assign({ feedFirst: rows(n || FEED.length), feedSize: 1 }, extra || {});
  const compact = { layout: 'compact' };
  const whole = (page) => page.evaluate(() => [...document.querySelectorAll('.ember-card')].filter((c) => c.getBoundingClientRect().top >= 0 && c.getBoundingClientRect().bottom <= innerHeight + 1).length);
  const push = (page, set) => page.evaluate((set) => { window.__emberSet = set; return window.__ember.setOptions(set); }, set);

  tests.layout = async (browser) => {
    // ---- cards are the default; what a page is told decides
    let cardsPerScreen = 0;
    for (const [set, want] of [[undefined, false], [{ layout: 'cards' }, false], [{ layout: 'something' }, false], [{}, false], [compact, true]]) {
      const { context, page } = await open(browser, theme, feed(0, { set }), '/r/test/');
      await page.setViewportSize({ width: 384, height: 702 });
      await page.waitForSelector('.ember-card');
      const on = await page.evaluate(() => document.documentElement.classList.contains('ember-compact'));
      check('layout ' + JSON.stringify(set) + (want ? ' is compact' : ' is cards'), on === want, on);
      if (!want) {
        cardsPerScreen = await whole(page);
        check('...with the card layout as it was', await page.evaluate(() => { const c = document.querySelectorAll('.ember-card')[1]; return getComputedStyle(c).display === 'block' && getComputedStyle(c.querySelector('.ember-kind')).display === 'none' && c.querySelector('.ember-thumb').offsetWidth === 72 && c.querySelector('.ember-arrow').offsetHeight === 40; }));
      } else {
        const n = await whole(page);
        check('compact shows at least twice as many posts as cards', n >= 8 && n >= 2 * cardsPerScreen, [n, cardsPerScreen]);
      }
      await context.close();
    }

    // ---- everything that has to be there, in every theme
    for (const one of themes) {
      const { context, page } = await open(browser, one, feed(0, { set: compact }), '/r/test/');
      await page.setViewportSize({ width: 384, height: 702 });
      await page.waitForSelector('.ember-card');
      const stray = await strayColours(page, one);
      check(one.id + ': the compact feed has no stray colours', Object.keys(stray).length === 0, stray);
      await page.screenshot({ path: `${SHOTS}/compact-${one.id}.png` });
      if (one !== theme) { await context.close(); continue; }
      const seen = await page.evaluate(() => [...document.querySelectorAll('.ember-card')].slice(0, 12).map((card) => {
        const shown = (sel) => { const n = card.querySelector(sel); if (!n) return ''; const r = n.getBoundingClientRect(); return r.width && r.height && getComputedStyle(n).visibility === 'visible' ? (n.textContent || 'yes') : ''; };
        const title = card.querySelector('.ember-title');
        const thumb = card.querySelector('.ember-thumb');
        const img = thumb && thumb.querySelector('img');
        const box = card.getBoundingClientRect();
        const inside = [...card.querySelectorAll('.ember-part *')].every((n) => { const r = n.getBoundingClientRect(); return !r.width || (r.left >= box.left - 0.5 && r.right <= box.right + 0.5); });
        return {
          sub: shown('.ember-sub'), by: shown('.ember-by'), age: shown('.ember-time'), pin: shown('.ember-pin'), kind: shown('.ember-kind'), label: shown('.ember-label'),
          title: title.textContent, clipped: title.scrollWidth > title.clientWidth + 1 && getComputedStyle(title).overflow !== 'visible',
          site: shown('.ember-domain'), flair: shown('.ember-flair'), nsfw: shown('.ember-nsfw'), spoiler: shown('.ember-spoiler'),
          score: shown('.ember-score'), count: shown('.ember-comments'), up: shown('.ember-arrow.up'), down: shown('.ember-arrow.down'), save: shown('.ember-save'), share: shown('.ember-share'),
          thumb: thumb ? thumb.offsetWidth + 'x' + thumb.offsetHeight : '', sign: thumb ? getComputedStyle(thumb, '::after').display : '', blur: img ? getComputedStyle(img).filter : '', high: box.height, inside
        };
      }));
      check('each has the subreddit, author, age and kind', seen.every((s) => s.sub === 'r/somewhere' && s.by === 'somebody_here' && s.age && s.kind && !s.label), seen.map((s) => [s.sub, s.by, s.age, s.kind, s.label]));
      check('...the kinds are right', seen.map((s) => s.kind).join() === 'Text,Video,Link,Gallery,Image,Text,Video,Image,Image,Video,Link,Image', seen.map((s) => s.kind).join());
      check('...the full title', seen.every((s, i) => s.title === FEED[i].t && !s.clipped), seen.map((s) => s.title));
      check('...score, comment count, both arrows, Save and Share', seen.every((s) => s.score && s.count && s.up && s.down && s.save && s.share), seen.map((s) => [s.score, s.count, s.up, s.down, s.save, s.share]));
      check('the pinned tag, the flair, NSFW and Spoiler show where they belong', seen[0].pin === 'pinned' && !seen[1].pin && seen[0].flair === 'Megathread' && seen[1].flair === 'Video - OC' && seen[8].nsfw === 'NSFW' && seen[7].spoiler === 'Spoiler' && !seen[4].nsfw);
      check('the site is named on what leads away', seen[2].site === 'news.example' && seen[6].site === 'youtube.com' && seen[9].site === 'streamable.com' && !seen[4].site && !seen[0].site, seen.map((s) => s.site));
      check('the thumbnail is smaller, and square', seen.every((s, i) => (FEED[i].self ? s.thumb === '' : s.thumb === '54x54')), seen.map((s) => s.thumb));
      check('...with its play, gallery or link sign', [1, 2, 3, 6, 9, 10].every((i) => seen[i].sign === 'block') && seen[4].sign === 'none', seen.map((s) => s.sign));
      check('a spoiler is blurred; NSFW only when switched on', /blur/.test(seen[7].blur) && !/blur/.test(seen[8].blur), [seen[7].blur, seen[8].blur]);
      check('nothing sticks out of a row', seen.every((s) => s.inside));
      await push(page, { layout: 'compact', blurNsfw: true });
      check('...then NSFW is blurred as well', /blur/.test(await page.evaluate(() => getComputedStyle(document.querySelectorAll('.ember-card')[8].querySelector('.ember-thumb img')).filter)));

      // ---- the places a finger can hit
      const hits = await page.evaluate(() => {
        const card = document.querySelectorAll('.ember-card')[4];
        const out = {};
        for (const [name, sel] of [['up', '.ember-arrow.up'], ['down', '.ember-arrow.down'], ['save', '.ember-save'], ['share', '.ember-share'], ['comments', '.ember-comments']]) {
          const node = card.querySelector(sel);
          const r = node.getBoundingClientRect();
          const x = r.left + r.width / 2;
          let top = r.top, end = r.bottom;
          while (document.elementFromPoint(x, top - 1) === node) top--;
          while (document.elementFromPoint(x, end + 1) === node) end++;
          out[name] = { w: Math.round(r.width), h: Math.round(end - top) };
        }
        const title = card.querySelector('.ember-title').getBoundingClientRect();
        out.title = document.elementFromPoint(title.left + 10, title.top + 9) === card.querySelector('.ember-title');
        // (To the foot of its letters: the last 3 of the line's 18 pixels are the gap under them.)
        out.words = document.elementFromPoint(title.left + 10, title.top + 14) === card.querySelector('.ember-title');
        return out;
      });
      check('the vote arrows are at least 36 by 36 to a finger', hits.up.w >= 36 && hits.up.h >= 36 && hits.down.w >= 36 && hits.down.h >= 36, hits);
      check('...so are Save and Share', hits.save.w >= 36 && hits.save.h >= 36 && hits.share.w >= 36 && hits.share.h >= 36, hits);
      check('...and they leave the title alone', hits.title && hits.words, hits);
      await context.close();
    }

    // ---- what a tap does
    {
      const world = feed(0, { set: compact });
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await page.setViewportSize({ width: 384, height: 702 });
      await page.waitForSelector('.ember-card');
      const card = page.locator('.ember-card').nth(4);
      await page.evaluate(() => { window.__notes.length = 0; });
      await card.locator('.ember-thumb').tap();
      await wait(page, 200);
      check('a tap on the thumbnail opens the viewer', (await notes(page, 'view')).some((n) => n.state === 'open') && await page.locator('.ember-post').count() === 0, await notes(page, 'view'));
      await card.locator('.ember-arrow.up').tap();
      await page.waitForFunction(() => document.querySelectorAll('.ember-card')[4].querySelector('.ember-votes.likes'));
      check('a vote works', world.log.some((l) => l === 'POST /api/vote'));
      await card.locator('.ember-share').tap();
      check('Share works', (await notes(page, 'share')).length === 1);
      // the row itself, beside the words
      const spot = await card.locator('.ember-top').boundingBox();
      await page.touchscreen.tap(spot.x + spot.width * 0.62, spot.y + 8);
      await page.waitForSelector('.ember-post .ember-c');
      check('a tap on the row opens the comments', await page.locator('.ember-post').count() === 1);
      const inCompact = await page.evaluate(() => { const c = document.querySelector('.ember-post .ember-card'); return { d: getComputedStyle(c).display, h: Math.round(c.getBoundingClientRect().height), c: Math.round(document.querySelector('.ember-post .ember-c').getBoundingClientRect().height) }; });
      await push(page, { layout: 'cards' });
      const inCards = await page.evaluate(() => { const c = document.querySelector('.ember-post .ember-card'); return { d: getComputedStyle(c).display, h: Math.round(c.getBoundingClientRect().height), c: Math.round(document.querySelector('.ember-post .ember-c').getBoundingClientRect().height) }; });
      check("a post's own screen and its comments are the same in both", JSON.stringify(inCompact) === JSON.stringify(inCards), [inCompact, inCards]);
      await context.close();
    }

    // ---- switching while the feed is on screen
    {
      const world = feed(26, { feedNext: '/r/test/?count=25&after=t3_z26' });
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await page.setViewportSize({ width: 384, height: 702 });
      await page.waitForSelector('.ember-card');
      await page.evaluate(() => scrollTo(0, document.querySelectorAll('.ember-card')[12].offsetTop - 30));
      await wait(page, 300);
      const first = () => page.evaluate(() => { const c = [...document.querySelectorAll('.ember-card')].find((n) => n.getBoundingClientRect().top >= 0); return [c.getAttribute('data-fullname'), Math.round(c.getBoundingClientRect().top)]; });
      const at = await first();
      const before = world.log.length;
      const cards = await page.evaluate(() => { window.__same = document.querySelectorAll('.ember-card')[12]; return document.querySelectorAll('.ember-card').length; });
      await push(page, compact);
      const after = await first();
      check('switching to Compact keeps the post you were at where it was', at[0] === after[0] && Math.abs(at[1] - after[1]) <= 1, [at, after]);
      await wait(page, 4000);
      check('...asks Reddit for nothing, although the end is now nearer', world.log.length === before, world.log.slice(before));
      check('...and draws nothing again', await page.evaluate(() => window.__same === document.querySelectorAll('.ember-card')[12] && document.querySelectorAll('.ember-card').length) === cards);
      check('...the place still holds', JSON.stringify(await first()) === JSON.stringify(after), [await first(), after]);
      await push(page, { layout: 'cards' });
      const back = await first();
      check('switching back does the same', back[0] === at[0] && Math.abs(at[1] - back[1]) <= 1, [at, back]);
      await push(page, compact);
      await push(page, compact);
      // a tap is no reason for it either
      await page.locator('.ember-card').nth(16).locator('.ember-save').tap();
      await wait(page, 3500);
      check('...nor when you tap something', !world.log.some((l) => l.includes('after=')), world.log.slice(before));
      // the next page still comes by itself once you scroll
      await drag(page, 192, 500, -120);
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
      await page.waitForFunction((n) => document.querySelectorAll('.ember-card').length > n, cards, { timeout: 8000 }).catch(() => {});
      check('the next page loads by itself as before once you scroll', await page.locator('.ember-card').count() > cards && world.log.some((l) => l.includes('after=t3_z26')), world.log.slice(before));
      check('...in the same layout', await page.evaluate(() => { const all = document.querySelectorAll('.ember-card'); return getComputedStyle(all[all.length - 1]).display; }) === 'grid');
      await context.close();
    }

    // ---- opening a feed asks for no more in Compact than in Cards, though its end is nearer
    {
      const text = (n) => { let out = ''; for (let i = 0; i < n; i++) out += row({ t: 'A short question', self: 1 }, i); return out; };
      const cases = [[17, 384, 780], [25, 412, 900], [25, 800, 1200]];
      const got = await Promise.all(cases.map(async ([n, width, height]) => {
        const world = { feedFirst: text(n), feedSize: 1, set: compact, feedNext: '/r/test/?count=25&after=t3_z26' };
        const { context, page } = await open(browser, theme, world, '/r/test/');
        await page.setViewportSize({ width, height });
        await page.waitForSelector('.ember-card');
        await wait(page, 4000);
        const alone = world.log.filter((l) => l.includes('after=')).length;
        await drag(page, 192, 500, -120);
        await page.waitForFunction((n) => document.querySelectorAll('.ember-card').length > n, n, { timeout: 8000 }).catch(() => {});
        const scrolled = world.log.filter((l) => l.includes('after=')).length;
        await context.close();
        return [alone, scrolled];
      }));
      check('a compact feed asks for its second page only once you scroll', got.every((g) => g[0] === 0 && g[1] >= 1), got);
    }

    // ---- left in Cards, come back to in Compact: not a reason to load either
    {
      // (What the app tells each new page: changed further down, as if in Settings.)
      const before = () => { window.__emberSet = { layout: localStorage.getItem('test-layout') || 'cards' }; };
      const world = feed(26, { feedNext: '/r/test/?count=25&after=t3_z26', before });
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await page.setViewportSize({ width: 384, height: 702 });
      await page.waitForSelector('.ember-card');
      await page.evaluate(() => scrollTo(0, document.querySelectorAll('.ember-card')[12].offsetTop - 30));
      await wait(page, 500);
      const early = world.log.some((l) => l.includes('after='));
      await page.evaluate(() => { location.href = '/user/alice/'; });
      await page.waitForSelector('.ember-pc');
      await page.evaluate(() => localStorage.setItem('test-layout', 'compact'));
      await page.goBack();
      await page.waitForSelector('.ember-card');
      await wait(page, 4000);
      const at = await page.evaluate(() => { const c = [...document.querySelectorAll('.ember-card')].find((n) => n.getBoundingClientRect().bottom > 40); return [c.getAttribute('data-fullname'), getComputedStyle(c).display]; });
      check('Back to a feed that is Compact by now keeps the post and asks for nothing', !early && /^t3_z1[234]$/.test(at[0]) && at[1] === 'grid' && !world.log.some((l) => l.includes('after=')), [early, at, world.log]);
      await context.close();
    }

    // ---- Reddit's ads, which only its own pages have, stay hidden
    {
      const ad = row({ t: 'Something for sale', url: 'https://ad.example/', d: 'ad.example', th: 1 }, 1).replace('class="thing ', 'class="thing promoted promotedlink ');
      const html = '<!DOCTYPE html><html><head><title>t</title></head><body class="listing-page loggedin"><div class="content"><div id="siteTable" class="sitetable linklisting">' + row({ t: 'First', self: 1 }, 0) + ad + row({ t: 'Second', self: 1 }, 2) + '</div></div></body></html>';
      const { context, page } = await open(browser, theme, { set: compact, noShell: /^\/r\/test/, noShellHtml: html }, '/r/test/');
      await page.waitForSelector('.ember-card');
      await wait(page, 300);
      const got = await page.evaluate(() => [...document.querySelectorAll('.thing')].map((c) => getComputedStyle(c).display));
      check("Reddit's ads stay hidden in the compact layout", got.join() === 'grid,none,grid', got);
      await context.close();
    }

    // ---- at the very top nothing moves
    {
      const world = feed(26);
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await page.waitForSelector('.ember-card');
      await push(page, compact);
      check('switching at the top stays at the top', await page.evaluate(() => scrollY) === 0);
      await context.close();
    }

    // ---- going to another page and Back, in both layouts, and with the choice changed in between
    for (const [name, set] of [['cards', { layout: 'cards' }], ['compact', compact]]) {
      const world = feed(26, { set, feedNext: '/r/test/?count=25&after=t3_z26' });
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await page.setViewportSize({ width: 384, height: 702 });
      await page.waitForSelector('.ember-card');
      await page.evaluate(() => scrollTo(0, document.querySelectorAll('.ember-card')[15].offsetTop - 60));
      await wait(page, 600);
      const top = () => page.evaluate(() => { const c = [...document.querySelectorAll('.ember-card')].find((n) => n.getBoundingClientRect().bottom > 40); return [c.getAttribute('data-fullname'), Math.round(c.getBoundingClientRect().top)]; });
      const at = await top();
      // over the feed, then a whole other page
      await page.evaluate(() => { location.href = '/user/alice/'; });
      await page.waitForSelector('.ember-pc');
      const before = world.log.length;
      await page.goBack();
      await page.waitForSelector('.ember-card');
      await wait(page, 700);
      check(name + ': Back returns to the same post, from what was saved', JSON.stringify(await top()) === JSON.stringify(at), [at, await top(), world.log.slice(before)]);
      check(name + ': a saved copy of a feed is drawn in the layout in use', await page.evaluate(() => getComputedStyle(document.querySelector('.ember-card')).display) === (name === 'compact' ? 'grid' : 'block'));
      await context.close();
    }

    // ---- search results, posts on a profile, and Reddit's own pages; on narrow screens too
    for (const [what, address, extra] of [['search', '/search?q=cats&include_over_18=on', {}], ['a profile', '/user/alice/submitted/', {}], ["Reddit's own feed page", '/r/test/', { noShell: /^\/r\/test\/$/ }], ["Reddit's own search page", '/search?q=cats', { noShell: /^\/search/ }]]) {
      for (const width of [384, 320]) {
        const { context, page } = await open(browser, theme, Object.assign({ set: compact }, extra), address);
        await page.setViewportSize({ width, height: 702 });
        await page.waitForSelector('.ember-card');
        const got = await page.evaluate(() => [...document.querySelectorAll('.ember-card')].map((c) => ({ d: getComputedStyle(c).display, h: Math.round(c.getBoundingClientRect().height), wide: c.scrollWidth <= c.clientWidth + 1, share: c.querySelector('.ember-share').getBoundingClientRect().right <= innerWidth })));
        check(what + ' is compact at ' + width + ' wide', got.length > 0 && got.every((c) => c.d === 'grid' && c.h < 125 && c.wide && c.share), got);
        await context.close();
      }
    }
  };

  // -------------------------------------------------------------- readmark

  // "Read" is the browser's own record of visited addresses, which a page cannot ask
  // about: getComputedStyle always answers as if nothing had been visited. So the
  // titles are looked at the way you would, on a picture of the screen. The record
  // only exists in a browser with a profile of its own, not in the usual test windows.
  async function realBrowser(world, address) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ember-profile-'));
    const context = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 384, height: 2400 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    await serve(context, world);
    // What opens outside Ember goes nowhere here, as when the app hands it to the browser.
    await context.route(/^https:\/\/(news\.example|example\.com|www\.youtube\.com)\//, (route) => route.fulfill({ status: 204, body: '' }));
    if (world.set) await context.addInitScript('window.__emberSet = ' + JSON.stringify(world.set) + ';');
    await context.addInitScript(script(theme));
    await context.addInitScript(() => { try { if (!localStorage.getItem('ember-uh')) localStorage.setItem('ember-uh', 'hash123'); } catch (e) {} });
    const page = await context.newPage();
    page.on('pageerror', (e) => check('no page error', false, e.message));
    await page.goto('https://old.reddit.com' + address);
    return { context, page, done: async () => { await context.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
  }

  /** For each card on screen: is its title drawn in the colour for read ones? */
  async function readTitles(page, eye) {
    const boxes = await page.evaluate(() => [...document.querySelectorAll('.ember-card .ember-title')].map((t) => { const r = t.getClientRects()[0]; return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }));
    const picture = 'data:image/png;base64,' + (await page.screenshot()).toString('base64');
    const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
    return eye.evaluate(async ({ picture, boxes, read, text }) => {
      const img = new Image();
      img.src = picture;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width; canvas.height = img.height;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const far = (d, i, c) => Math.abs(d[i] - c[0]) + Math.abs(d[i + 1] - c[1]) + Math.abs(d[i + 2] - c[2]);
      return boxes.map(([x, y, w, h]) => {
        if (y < 0 || y + h > img.height) return null;
        const d = g.getImageData(x, y, w, h).data;
        let asRead = 0, asText = 0;
        for (let i = 0; i < d.length; i += 4) { if (far(d, i, read) < 24) asRead++; if (far(d, i, text) < 24) asText++; }
        return asRead > asText;
      });
    }, { picture, boxes, read: rgb(theme.vars['--read']), text: rgb(theme.vars['--text']) });
  }

  tests.readmark = async (browser) => {
    const helper = await browser.newContext();
    const eye = await helper.newPage();
    const VIDEO = 1, LINK = 2, GALLERY = 3, IMAGE = 4, TEXT = 5, YOUTUBE = 6, HOSTED = 9;
    const marks = (list) => list.map((r, i) => (r ? i : -1)).filter((i) => i >= 0);

    for (const [name, set] of [['cards', {}], ['compact', compact]]) {
      const world = feed(0, { set });
      const { page, done } = await realBrowser(world, '/r/test/');
      await page.waitForSelector('.ember-card');
      check(name + ': nothing is dimmed at first', marks(await readTitles(page, eye)).length === 0, await readTitles(page, eye));
      const before = await page.evaluate(() => [history.length, location.href, JSON.stringify(history.state)]);
      const asks = world.log.length;
      const thumb = (i) => page.locator('.ember-card').nth(i).locator('.ember-thumb');
      const want = [];
      for (const i of [VIDEO, GALLERY, IMAGE, HOSTED, LINK, YOUTUBE]) {
        await thumb(i).tap();
        want.push(i);
        await wait(page, 700);
        const got = marks(await readTitles(page, eye));
        check(name + ': opening ' + FEED[i].t.toLowerCase() + ' dims its title at once, and only that', got.join() === want.slice().sort((a, b) => a - b).join(), got);
      }
      const after = await page.evaluate(() => [history.length, location.href, JSON.stringify(history.state)]);
      check(name + ': the page is where it was, with no extra step for Back', JSON.stringify(after) === JSON.stringify(before), [before, after]);
      const more = world.log.slice(asks).filter((l) => !/comments\/z4\/.*\.json/.test(l));
      check(name + ': marking asks Reddit for nothing', more.length === 0, world.log.slice(asks));
      // the comments kind, then both after a refresh
      await page.locator('.ember-card').nth(TEXT).locator('.ember-title').tap();
      await page.waitForSelector('.ember-post .ember-c');
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('.ember-post'));
      await wait(page, 500);
      const all = marks(await readTitles(page, eye)).join();
      check(name + ': the same dimming as after opening the comments', all === '1,2,3,4,5,6,9', all);
      await page.reload();
      await page.waitForSelector('.ember-card');
      await wait(page, 400);
      check(name + ': still dimmed after a refresh', marks(await readTitles(page, eye)).join() === all, marks(await readTitles(page, eye)));
      // a saved copy of the feed: Reddit does not answer this time
      world.feedStatus = 500;
      await page.goto('https://old.reddit.com/user/alice/');
      await page.goto('https://old.reddit.com/r/test/');
      await page.waitForSelector('.ember-card');
      await wait(page, 400);
      check(name + ': and on a saved copy of the feed', marks(await readTitles(page, eye)).join() === all, marks(await readTitles(page, eye)));
      await done();
    }

    // ---- search results and a profile's posts (with the address written differently there)
    for (const [what, address] of [['search results', '/search?q=cats&include_over_18=on'], ["a profile's posts", '/user/alice/submitted/']]) {
      const world = { set: {}, postExtra: (i) => ({ url: 'https://i.redd.it/x' + i + '.jpg', domain: 'i.redd.it', permalink: 'https://www.reddit.com/r/test/comments/q' + i + '/listed_' + i + '?utm=x' }) };
      const { page, done } = await realBrowser(world, address);
      await page.waitForSelector('.ember-card');
      await page.locator('.ember-card').nth(1).locator('.ember-thumb').tap();
      await wait(page, 700);
      check(what + ': opening the picture dims that title', marks(await readTitles(page, eye)).join() === '1', await readTitles(page, eye));
      await page.locator('.ember-card').nth(0).locator('.ember-title').tap();
      await page.waitForSelector('.ember-post .ember-c');
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('.ember-post'));
      await wait(page, 500);
      check(what + ': and so do its comments', marks(await readTitles(page, eye)).join() === '0,1', await readTitles(page, eye));
      await done();
    }

    // ---- the app is told again whose panel this is, since it saw the address change
    {
      const world = { set: {}, postExtra: (i) => ({ url: 'https://i.redd.it/x' + i + '.jpg', domain: 'i.redd.it' }) };
      const { context, page } = await open(browser, theme, world, '/user/alice/submitted/');
      await page.waitForSelector('.ember-card');
      await page.evaluate(() => { window.__notes.length = 0; });
      await page.locator('.ember-card .ember-thumb').first().tap();
      await wait(page, 500);
      check('the panel on the right keeps belonging to this page', (await notes(page, 'user')).some((n) => n.name === 'alice'), await notes(page, 'user'));
      check('...and the address is the profile\'s', page.url() === 'https://old.reddit.com/user/alice/submitted/', page.url());
      await context.close();
    }
    await helper.close();
  };

  return tests;
};

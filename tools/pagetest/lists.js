// Page tests for the pages Ember draws from Reddit's data (a person's profile and
// search results), for what the user panel asks of the page, for the order of
// comments, and for the site name on a card.
//
//   node tools/pagetest/run.js lists | panel | search | order | sites
//
// run.js hands over its own helpers, so the checks here are counted with the others.
const fs = require('fs');

module.exports = ({ check, open, css, notes, themes, strayColours, SHOTS }) => {
  const theme = themes[0];
  const wait = (page, ms) => page.waitForTimeout(ms);
  const gets = (world, re) => world.log.filter((l) => l.startsWith('GET ') && re.test(l));
  const text = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); return e ? e.innerText : ''; }, sel);
  const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.body.scrollWidth <= window.innerWidth + 1);
  const toEnd = (page) => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  /** Opens the list behind a "Sort: New" kind of button and gives the words in it. */
  async function sheetOf(page, button) {
    await button.tap();
    await page.waitForSelector('.ember-sheet-row');
    return page.locator('.ember-sheet-row').allTextContents();
  }

  const tests = {};

  // ------------------------------------------------------------ a profile
  tests.lists = async (browser) => {
    let world = {};
    let { context, page } = await open(browser, theme, world, '/user/alice/');
    await page.waitForSelector('.ember-pc');
    await wait(page, 300);
    check('profile: one request for the list', gets(world, /\.json/).length === 1, gets(world, /\.json/));
    check('profile: asked for the newest first', /^GET \/user\/alice\/overview\.json\?.*sort=new/.test(gets(world, /\.json/)[0] || ''), gets(world, /\.json/));
    check('profile: details not asked for until the panel opens', !world.asked);
    check('profile: posts are cards', await page.locator('#siteTable > .ember-card').count() === 3);
    check('profile: comments are comments', await page.locator('#siteTable > .ember-pc').count() === 3);
    const words = await text(page, 'body');
    check('profile: none of Reddit\'s raw links', !/\[–\]|\[-\]|permalink|full comments|\bcontext\b/.test(words), words.slice(0, 300));
    check('profile: tabs', (await page.locator('#header .tabmenu li').allTextContents()).join('|') === 'Overview|Posts|Comments', await page.locator('#header .tabmenu li').allTextContents());
    check('profile: the tab you are on', (await page.locator('#header .tabmenu li.selected').textContent()) === 'Overview');
    check('profile: fits the screen', await fits(page));
    const said = await notes(page, 'user');
    check('profile: the app is told whose it is', said.length === 1 && said[0].name === 'alice' && said[0].partial === true && said[0].loggedIn === true, said);
    // a tap on the comment opens the post at that comment
    await page.locator('.ember-pc > .ember-c-body p').first().tap({ position: { x: 4, y: 4 } });
    await page.waitForSelector('.ember-post-over .ember-c');
    check('profile: comment tap opens the post at that comment', page.url().endsWith('/r/test/comments/p1/title_1/c1/'), page.url());
    await page.goBack();
    await wait(page, 300);
    check('profile: back on the profile', page.url().endsWith('/user/alice/') && await page.locator('.ember-pc').count() === 3);
    await page.locator('.ember-pc > .ember-c-head .ember-c-age').nth(1).tap();
    await page.waitForSelector('.ember-post-over .ember-c');
    check('profile: top line opens it too', page.url().endsWith('/c2/'), page.url());
    await page.goBack();
    await wait(page, 300);
    // a link in the comment does its own job
    await Promise.all([page.waitForURL('https://example.com/in-listed'), page.locator('.ember-pc > .ember-c-body a').first().tap()]);
    await page.goBack();
    await page.waitForSelector('.ember-pc');
    // save and vote stay on the page
    await page.locator('.ember-pc .ember-save').first().tap();
    await page.locator('.ember-pc .ember-arrow.up').nth(2).tap();
    await wait(page, 200);
    check('profile: save sent', world.log.some((l) => l.startsWith('POST /api/save')));
    check('profile: vote sent', world.log.some((l) => l.startsWith('POST /api/vote')));
    check('profile: neither left the page', page.url().endsWith('/user/alice/') && await page.locator('.ember-post-over').count() === 0);
    check('profile: score follows the vote', (await page.locator('.ember-pc .ember-c-score').nth(2).textContent()) === '8 points', await page.locator('.ember-pc .ember-c-score').allTextContents());
    // order
    const sort = page.locator('.ember-ltools .ember-pick').first();
    check('profile: sort button says the order', (await sort.textContent()) === 'Sort: New');
    check('profile: only one button while the order is New', await page.locator('.ember-ltools .ember-pick').count() === 1);
    check('profile: the orders offered', (await sheetOf(page, sort)).join('|') === 'New|Hot|Top|Controversial');
    await Promise.all([page.waitForURL('**/user/alice/?sort=top'), page.locator('.ember-sheet-row', { hasText: 'Top' }).tap()]);
    await page.waitForSelector('.ember-pc');
    check('profile: Top asked of Reddit', gets(world, /overview\.json\?.*sort=top&t=all/).length === 1, gets(world, /\.json/));
    check('profile: Top shown on the button', (await page.locator('.ember-ltools .ember-pick').first().textContent()) === 'Sort: Top');
    const from = page.locator('.ember-ltools .ember-pick').nth(1);
    check('profile: time button appears with Top', (await from.textContent()) === 'From: All time');
    check('profile: the times offered', (await sheetOf(page, from)).join('|') === 'Past hour|Past day|Past week|Past month|Past year|All time');
    await Promise.all([page.waitForURL('**/user/alice/?sort=top&t=week'), page.locator('.ember-sheet-row', { hasText: 'Past week' }).tap()]);
    await page.waitForSelector('.ember-pc');
    check('profile: the time asked of Reddit', gets(world, /overview\.json\?.*sort=top&t=week/).length === 1);
    // tabs
    await Promise.all([page.waitForURL('**/user/alice/submitted/?sort=top&t=week'), page.locator('#header .tabmenu li', { hasText: 'Posts' }).locator('a').tap()]);
    await page.waitForSelector('.ember-card');
    check('posts tab: only posts', await page.locator('#siteTable > .ember-card').count() === 3 && await page.locator('.ember-pc').count() === 0);
    check('posts tab: asked for', gets(world, /^GET \/user\/alice\/submitted\.json/).length === 1);
    await Promise.all([page.waitForURL('**/user/alice/comments/?sort=top&t=week'), page.locator('#header .tabmenu li', { hasText: 'Comments' }).locator('a').tap()]);
    await page.waitForSelector('.ember-pc');
    check('comments tab: only comments', await page.locator('#siteTable > .ember-pc').count() === 3 && await page.locator('.ember-card').count() === 0);
    check('comments tab: not taken for a post\'s page', await page.locator('.ember-post').count() === 0 && (await page.locator('#header .tabmenu li.selected').textContent()) === 'Comments');
    await context.close();

    // more pages as you near the end
    world = { listPages: 3, listSize: 5 };
    ({ context, page } = await open(browser, theme, world, '/user/alice/'));
    await page.waitForSelector('.ember-pc');
    await toEnd(page);
    await page.waitForFunction(() => document.querySelectorAll('.ember-pc').length >= 10);
    const second = gets(world, /after=/)[0] || '';
    check('profile: next page asked from where the first ended', /after=t1_c5/.test(second) && /count=10/.test(second) && /sort=new/.test(second), second);
    await toEnd(page);
    await page.waitForFunction(() => document.querySelectorAll('.ember-pc').length >= 15);
    check('profile: third page counts on', /after=t1_c10.*count=20|count=20.*after=t1_c10/.test(gets(world, /after=/)[1] || ''), gets(world, /after=/));
    await toEnd(page);
    await wait(page, 600);
    check('profile: the end is said', /That is everything/.test(await text(page, '.ember-more')), await text(page, '.ember-more'));
    await context.close();

    // your own profile: more tabs
    world = {};
    ({ context, page } = await open(browser, theme, world, '/user/alice/'));
    await page.waitForSelector('.ember-pc');
    await page.evaluate(() => localStorage.setItem('ember-me', 'Alice'));
    await page.reload();
    await page.waitForSelector('.ember-pc');
    check('own profile: its own tabs', (await page.locator('#header .tabmenu li').allTextContents()).join('|') === 'Overview|Posts|Comments|Saved|Upvoted|Downvoted|Hidden', await page.locator('#header .tabmenu li').allTextContents());
    await Promise.all([page.waitForURL('**/user/alice/saved/'), page.locator('#header .tabmenu li', { hasText: 'Saved' }).locator('a').tap()]);
    await page.waitForSelector('.ember-more-text');
    // (the stand-in only shows these lists to "me", so this is also someone else's private list)
    check('private list: says why', /only be seen by the person/.test(await text(page, '.ember-more')), await text(page, '.ember-more'));
    check('private list: offers Reddit\'s page', await page.locator('.ember-more button').count() === 2);
    check('private list: no order buttons', await page.locator('.ember-ltools .ember-pick').count() === 0);
    await page.evaluate(() => localStorage.setItem('ember-me', 'me'));
    await page.goto('https://old.reddit.com/user/me/saved/');
    await page.waitForSelector('.ember-pc');
    check('saved: posts and comments', await page.locator('#siteTable > .ember-card').count() === 3 && await page.locator('#siteTable > .ember-pc').count() === 3);
    check('saved: the tab is marked', (await page.locator('#header .tabmenu li.selected').textContent()) === 'Saved');
    await context.close();

    // other ways an address can be written, and ones Reddit refuses
    ({ context, page } = await open(browser, theme, {}, '/u/alice'));
    await page.waitForSelector('.ember-pc');
    check('/u/name is written the usual way', page.url().endsWith('/user/alice/'), page.url());
    await context.close();
    ({ context, page } = await open(browser, theme, {}, '/user/nobody/'));
    await page.waitForSelector('.ember-more-text');
    check('missing person: says so', /suspended or deleted/.test(await text(page, '.ember-more')), await text(page, '.ember-more'));
    await context.close();
    world = { listStatus: 429 };
    ({ context, page } = await open(browser, theme, world, '/user/alice/'));
    await page.waitForSelector('.ember-more-text');
    check('profile: slow down is said', /slow down/.test(await text(page, '.ember-more')));
    await wait(page, 500);
    check('profile: and not asked again', gets(world, /\.json/).length === 1, gets(world, /\.json/));
    await context.close();
    world = { listSize: 0.5 };   // an empty list
    ({ context, page } = await open(browser, theme, world, '/user/alice/comments/'));
    await page.waitForSelector('.ember-more-text');
    check('empty list: says so', /nothing here/.test(await text(page, '.ember-more')), await text(page, '.ember-more'));
    await context.close();

    // Reddit's own profile page (Fast loading off), the comments tab among them
    for (const path of ['/user/alice/', '/user/alice/comments/']) {
      ({ context, page } = await open(browser, theme, { noShell: /^\/user/ }, path));
      await page.waitForSelector('.ember-pc');
      const shown = await text(page, '#siteTable');
      check(`Reddit's own ${path}: no raw links`, !/\[–\]|permalink|full comments|\bcontext\b/.test(shown), shown.slice(0, 300));
      check(`Reddit's own ${path}: comments in Ember's style`, await page.locator('.ember-pc-host .ember-pc .ember-context').count() === 2 && await page.locator('.ember-pc .ember-save').count() === 2);
      check(`Reddit's own ${path}: the post is a card`, await page.locator('.ember-card').count() === 1);
      check(`Reddit's own ${path}: fits the screen`, await fits(page));
      const told = await notes(page, 'user');
      check(`Reddit's own ${path}: the app is told whose it is`, told.length >= 1 && told[0].name === 'alice', told);
      await context.close();
    }
  };

  // ------------------------------------------- what the user panel asks for
  tests.panel = async (browser) => {
    let world = {};
    let { context, page } = await open(browser, theme, world, '/user/alice/');
    await page.waitForSelector('.ember-pc');
    const last = async (t) => { const all = await notes(page, t); return all[all.length - 1]; };
    await page.evaluate(() => window.__ember.userAsk('alice'));
    await page.waitForFunction(() => window.__notes.some((n) => n.t === 'user' && !n.partial));
    let got = await last('user');
    check('panel: details', got.name === 'alice' && got.postKarma === 1234 && got.commentKarma === 56789 && got.created > 0 && got.following === false && got.blocked === false && got.loggedIn === true && !got.gone && !got.error, got);
    check('panel: one request', world.asked === 1);
    await page.evaluate(() => { window.__ember.userAsk('alice'); window.__ember.userAsk('ALICE'); });
    await wait(page, 200);
    check('panel: asked again, answered from what is known', world.asked === 1 && (await notes(page, 'user')).length === 4, (await notes(page, 'user')).length);
    // follow
    const act = async (name, what) => {
      const before = (await notes(page, 'useracted')).length;
      await page.evaluate(([name, what]) => window.__ember.userAct(name, what), [name, what]);
      await page.waitForFunction((n) => window.__notes.filter((x) => x.t === 'useracted').length > n, before);
      return last('useracted');
    };
    let done = await act('alice', 'follow');
    check('follow: Reddit asked', world.acts.length === 1 && world.acts[0].api === 'subscribe' && world.acts[0].action === 'sub' && world.acts[0].sr_name === 'u_alice' && world.acts[0].uh === 'hash123', world.acts);
    check('follow: the app is told it worked', done.ok === true && done.name === 'alice' && done.act === 'follow', done);
    await page.evaluate(() => window.__ember.userAsk('alice'));
    await wait(page, 100);
    check('follow: remembered on this page', (await last('user')).following === true && world.asked === 1);
    done = await act('alice', 'unfollow');
    check('unfollow: Reddit asked', world.acts[1].api === 'subscribe' && world.acts[1].action === 'unsub' && world.acts[1].sr_name === 'u_alice' && done.ok === true, world.acts[1]);
    done = await act('alice', 'block');
    check('block: Reddit asked', world.acts[2].api === 'block_user' && world.acts[2].name === 'alice' && world.acts[2].uh === 'hash123' && done.ok === true, world.acts[2]);
    done = await act('alice', 'unblock');
    check('unblock: Reddit asked, with your own account named', world.acts[3].api === 'unfriend' && world.acts[3].container === 't2_abc12' && world.acts[3].name === 'alice' && world.acts[3].type === 'enemy' && done.ok === true, world.acts[3]);
    check('unblock: your account looked up once', gets(world, /\/api\/me\.json/).length === 1);
    await act('alice', 'unblock');
    check('unblock again: not looked up again', gets(world, /\/api\/me\.json/).length === 1);
    // Reddit says no
    world.actError = 'that user does not exist';
    done = await act('alice', 'follow');
    check('refused: the app is told, with Reddit\'s words', done.ok === false && /Reddit says: that user does not exist/.test(done.why), done);
    await page.evaluate(() => window.__ember.userAsk('alice'));
    await wait(page, 100);
    check('refused: nothing changed', (await last('user')).following === false);
    world.actError = null;
    world.actStatus = 500;
    done = await act('alice', 'block');
    check('error: told', done.ok === false && /500/.test(done.why), done);
    done = await act('alice', 'something');
    check('unknown action: refused without asking Reddit', done.ok === false && world.acts.length === 7, world.acts.length);
    done = await act('a b', 'follow');
    check('bad name: refused without asking Reddit', done.ok === false && world.acts.length === 7);
    world.actStatus = 429;
    done = await act('alice', 'follow');
    check('slow down: told', done.ok === false && /slow down/.test(done.why), done);
    // a post opened over the profile and closed again: the panel is the person's once more
    const before = (await notes(page, 'user')).length;
    await page.locator('.ember-pc .ember-pc-title').first().tap();
    await page.waitForSelector('.ember-post-over .ember-c');
    await page.goBack();
    await wait(page, 400);
    const after = await notes(page, 'user');
    check('closing a post: the app is told whose profile it is again', after.length > before && after[after.length - 1].name === 'alice' && after[after.length - 1].partial === false, after.length - before);
    await context.close();

    // people who are not there
    world = {};
    ({ context, page } = await open(browser, theme, world, '/user/nobody/'));
    await page.waitForSelector('.ember-more-text');
    await page.evaluate(() => window.__ember.userAsk('nobody'));
    await page.waitForFunction(() => window.__notes.some((n) => n.t === 'user' && !n.partial));
    check('missing person', (await last('user')).gone === 'missing', await last('user'));
    await context.close();
    world = { person: { is_suspended: true } };
    ({ context, page } = await open(browser, theme, world, '/user/alice/'));
    await page.waitForSelector('.ember-pc');
    await page.evaluate(() => window.__ember.userAsk('alice'));
    await page.waitForFunction(() => window.__notes.some((n) => n.t === 'user' && !n.partial));
    check('suspended person', (await last('user')).gone === 'suspended');
    await context.close();
    world = { person: null };
    ({ context, page } = await open(browser, theme, world, '/user/alice/'));
    await page.waitForSelector('.ember-pc');
    await page.evaluate(() => window.__ember.userAsk('alice'));
    await page.waitForFunction(() => window.__notes.some((n) => n.t === 'user' && n.error));
    got = await last('user');
    check('details failed: said, and still to be asked', got.partial === true && /500/.test(got.error), got);
    world.person = {};
    await page.evaluate(() => window.__ember.userAsk('alice'));
    await page.waitForFunction(() => window.__notes.some((n) => n.t === 'user' && !n.partial));
    check('details failed: the next opening asks again', world.asked === 2 && (await last('user')).postKarma === 1234);
    await context.close();

    // logged out
    world = { noHash: true, loggedOut: true };
    ({ context, page } = await open(browser, theme, world, '/user/alice/'));
    await page.waitForSelector('.ember-pc');
    await page.evaluate(() => window.__ember.userAsk('alice'));
    await page.waitForFunction(() => window.__notes.some((n) => n.t === 'user' && !n.partial));
    got = await last('user');
    check('logged out: nothing claimed about following or blocking', got.loggedIn === false && got.following === null && got.blocked === null && got.postKarma === 1234, got);
    await page.evaluate(() => window.__ember.userAct('alice', 'follow'));
    await page.waitForFunction(() => window.__notes.some((n) => n.t === 'useracted'));
    done = await last('useracted');
    check('logged out: follow refused without asking Reddit', done.ok === false && /Log in/.test(done.why) && !world.acts, done);
    await context.close();
  };

  // --------------------------------------------------------------- search
  tests.search = async (browser) => {
    let world = {};
    let { context, page } = await open(browser, theme, world, '/search?q=cats');
    await page.waitForSelector('.ember-card');
    await wait(page, 300);
    check('search: one request', world.searches.length === 1 && gets(world, /\.json/).length === 1, world.searches);
    const first = new URLSearchParams(world.searches[0]);
    check('search: what was asked', first.get('q') === 'cats' && first.get('sort') === 'relevance' && first.get('t') === 'all' && first.get('type') === 'link,sr,user' && !first.get('include_over_18') && !first.get('restrict_sr'), world.searches[0]);
    check('search: NSFW results left out', await page.locator('#siteTable > .ember-card').count() === 3 && !/NSFW result/.test(await text(page, '#siteTable')));
    check('search: subreddits and people above the posts', (await page.locator('.ember-match-name').allTextContents()).join('|') === 'r/cats|u/catperson', await page.locator('.ember-match-name').allTextContents());
    check('search: their section has a heading', (await page.locator('.ember-matches-head').textContent()) === 'Subreddits and people');
    check('search: the notes beside them', (await page.locator('.ember-match-note').allTextContents()).join('|') === '4.2M members|1.5k karma', await page.locator('.ember-match-note').allTextContents());
    check('search: matches stand above the posts', await page.evaluate(() => document.querySelector('.ember-matches').getBoundingClientRect().bottom <= document.querySelector('.ember-card').getBoundingClientRect().top));
    check('search: fits the screen', await fits(page));
    const widths = await page.evaluate(() => [...document.querySelectorAll('#siteTable > .ember-card')].map((c) => { const r = c.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }));
    check('search: cards as wide as the screen allows', widths.every((w) => w[0] <= 12 && w[1] >= 400 && w[1] <= 412), widths);
    check('search: the box holds the words', await page.locator('.ember-search-box').inputValue() === 'cats');
    check('search: no "Only in" switch outside a subreddit', await page.locator('.ember-switch-row').count() === 1 && (await page.locator('.ember-switch-row').textContent()) === 'Include NSFW');
    check('search: tips folded away', !(await page.locator('.ember-tips-list').isVisible()));
    check('search: nothing of Reddit\'s form', !/advanced search|limit my search/.test(await text(page, 'body')));
    // the tips
    await page.locator('.ember-tips-row').tap();
    check('tips: unfold', await page.locator('.ember-tips-list').isVisible() && await page.locator('.ember-tip').count() === 9);
    check('tips: still fits', await fits(page));
    await page.locator('.ember-tip-chip', { hasText: 'title:' }).tap();
    check('tips: a tap puts the word in the box', await page.locator('.ember-search-box').inputValue() === 'cats title:');
    check('tips: nothing is searched until you say', /\/search\?q=cats&include_over_18=off$/.test(page.url()) && world.searches.length === 1);
    await page.locator('.ember-search-clear').tap();
    check('clear button empties the box', await page.locator('.ember-search-box').inputValue() === '');
    await page.locator('.ember-tips-row').tap();
    check('tips: fold again', !(await page.locator('.ember-tips-list').isVisible()));
    // new words
    await page.locator('.ember-search-box').fill('small dogs & cats');
    await Promise.all([page.waitForURL(/q=small%20dogs%20%26%20cats/), page.locator('.ember-search-box').press('Enter')]);
    await page.waitForSelector('.ember-card');
    check('new words: asked of Reddit', new URLSearchParams(world.searches[1]).get('q') === 'small dogs & cats', world.searches[1]);
    // order and time
    const sort = page.locator('.ember-ltools .ember-pick').first();
    check('search: sort button says the order', (await sort.textContent()) === 'Sort: Relevance');
    check('search: the orders offered', (await sheetOf(page, sort)).join('|') === 'Relevance|Top|New|Comments');
    await Promise.all([page.waitForURL(/[?&]sort=top/), page.locator('.ember-sheet-row', { hasText: 'Top' }).tap()]);
    await page.waitForSelector('.ember-card');
    check('search: Top asked of Reddit', new URLSearchParams(world.searches[2]).get('sort') === 'top', world.searches[2]);
    const from = page.locator('.ember-ltools .ember-pick').nth(1);
    check('search: time button', (await from.textContent()) === 'From: All time');
    check('search: the times offered', (await sheetOf(page, from)).join('|') === 'Past hour|Past day|Past week|Past month|Past year|All time');
    await Promise.all([page.waitForURL(/[?&]t=month/), page.locator('.ember-sheet-row', { hasText: 'Past month' }).tap()]);
    await page.waitForSelector('.ember-card');
    const third = new URLSearchParams(world.searches[3]);
    check('search: the time asked of Reddit, the order kept', third.get('t') === 'month' && third.get('sort') === 'top' && third.get('q') === 'small dogs & cats', world.searches[3]);
    check('search: buttons show both', (await page.locator('.ember-ltools .ember-pick').allTextContents()).join('|') === 'Sort: Top|From: Past month');
    // Include NSFW
    await Promise.all([page.waitForURL(/include_over_18=on/), page.locator('.ember-switch-row', { hasText: 'Include NSFW' }).tap()]);
    await page.waitForSelector('.ember-card');
    check('NSFW on: asked of Reddit', new URLSearchParams(world.searches[4]).get('include_over_18') === 'on', world.searches[4]);
    check('NSFW on: those results show', await page.locator('#siteTable > .ember-card').count() === 4 && (await page.locator('.ember-match-name').allTextContents()).join('|') === 'r/cats|r/spicycats|u/catperson');
    check('NSFW on: the switch shows it', (await page.locator('.ember-switch-row').getAttribute('aria-checked')) === 'true');
    check('NSFW on: order and time kept', new URLSearchParams(world.searches[4]).get('sort') === 'top' && new URLSearchParams(world.searches[4]).get('t') === 'month');
    await page.goto('https://old.reddit.com/search?q=birds');
    await page.waitForSelector('.ember-card');
    check('NSFW: remembered for the next search', new URLSearchParams(world.searches[5]).get('include_over_18') === 'on' && await page.locator('#siteTable > .ember-card').count() === 4);
    await page.goto('https://old.reddit.com/search?q=birds&include_over_18=off');
    await page.waitForSelector('.ember-card');
    check('NSFW: an address that says off wins', !new URLSearchParams(world.searches[6]).get('include_over_18') && await page.locator('#siteTable > .ember-card').count() === 3);
    await context.close();

    // inside a subreddit
    world = {};
    ({ context, page } = await open(browser, theme, world, '/r/test/search?q=cats'));
    await page.waitForSelector('.ember-card');
    check('in a subreddit: both switches', (await page.locator('.ember-switch-row').allTextContents()).join('|') === 'Only in r/test|Include NSFW');
    check('in a subreddit: all of Reddit until you say', /^GET \/search\.json/.test(gets(world, /search\.json/)[0]) && (await page.locator('.ember-switch-row').first().getAttribute('aria-checked')) === 'false', gets(world, /search\.json/));
    await Promise.all([page.waitForURL(/restrict_sr=on/), page.locator('.ember-switch-row').first().tap()]);
    await page.waitForSelector('.ember-card');
    const inside = gets(world, /search\.json/)[1] || '';
    check('only in r/test: asked of that subreddit', /^GET \/r\/test\/search\.json/.test(inside) && /restrict_sr=on/.test(inside) && !/type=/.test(inside), inside);
    check('only in r/test: no subreddits or people', await page.locator('.ember-matches').count() === 0);
    check('only in r/test: the switch shows it', (await page.locator('.ember-switch-row').first().getAttribute('aria-checked')) === 'true' && (await page.locator('.ember-search-box').getAttribute('placeholder')) === 'Search r/test');
    await Promise.all([page.waitForURL((u) => !/restrict_sr/.test(u.search)), page.locator('.ember-switch-row').first().tap()]);
    await page.waitForSelector('.ember-card');
    check('switched off again: all of Reddit', /^GET \/search\.json/.test(gets(world, /search\.json/)[2] || ''));
    // a result opens over the list
    await page.locator('.ember-card .ember-title').first().tap();
    await page.waitForSelector('.ember-post-over .ember-c');
    await page.goBack();
    await wait(page, 300);
    check('a result opens and closes over the list', await page.locator('#siteTable > .ember-card').count() === 3 && /\/r\/test\/search\?/.test(page.url()));
    await context.close();

    // nothing typed yet
    world = {};
    ({ context, page } = await open(browser, theme, world, '/search'));
    await page.waitForSelector('.ember-more-text');
    await wait(page, 400);
    check('no words: Reddit is not asked', !world.searches && /Type what you are looking for/.test(await text(page, '.ember-more')));
    check('no words: the box is ready', await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('ember-search-box')));
    await page.locator('.ember-switch-row').tap();
    await page.locator('.ember-search-go').tap();
    await wait(page, 200);
    check('no words: nothing happens', page.url().endsWith('/search') && !world.searches);
    await context.close();

    // more results as you near the end
    world = { searchPages: 3 };
    ({ context, page } = await open(browser, theme, world, '/search?q=cats&include_over_18=on'));
    await page.waitForSelector('.ember-card');
    await toEnd(page);
    await page.waitForFunction(() => document.querySelectorAll('#siteTable > .ember-card').length >= 8);
    const next = new URLSearchParams(world.searches[1] || '');
    check('more results: asked from where the first ended', next.get('after') === 't3_q4' && next.get('count') === '4' && next.get('type') === 'link' && next.get('q') === 'cats' && next.get('include_over_18') === 'on', world.searches[1]);
    await toEnd(page);
    await page.waitForFunction(() => document.querySelectorAll('#siteTable > .ember-card').length >= 12);
    check('more results: third page', new URLSearchParams(world.searches[2]).get('after') === 't3_q8' && new URLSearchParams(world.searches[2]).get('count') === '8', world.searches[2]);
    check('more results: the section above is not repeated', await page.locator('.ember-matches').count() === 1);
    await context.close();

    // the shapes Reddit's answer can take
    world = { searchFlat: true };
    ({ context, page } = await open(browser, theme, world, '/search?q=cats'));
    await page.waitForSelector('.ember-card');
    check('one mixed list: read as well', await page.locator('#siteTable > .ember-card').count() === 3 && await page.locator('.ember-match').count() === 2);
    await context.close();
    world = { searchPlainOnly: true };
    ({ context, page } = await open(browser, theme, world, '/search?q=cats'));
    await page.waitForSelector('.ember-card');
    check('Reddit refuses the wide question: asked once more for posts alone', world.searches.length === 2 && !/type=/.test(world.searches[1]) && await page.locator('#siteTable > .ember-card').count() === 3, world.searches);
    await page.goto('https://old.reddit.com/search?q=dogs');
    await page.waitForSelector('.ember-card');
    await wait(page, 300);
    check('and from then on only posts are asked for', world.searches.length === 3 && !/type=/.test(world.searches[2]), world.searches);
    await context.close();
    // a fuller question answered with no posts at all: the plain one is asked, once
    world = { searchWideEmpty: true };
    ({ context, page } = await open(browser, theme, world, '/search?q=cats'));
    await page.waitForSelector('.ember-card');
    await wait(page, 300);
    check('wide answer without posts: asked once more for posts alone', world.searches.length === 2 && !/type=/.test(world.searches[1]) && await page.locator('#siteTable > .ember-card').count() === 3, world.searches);
    await context.close();
    world = {};
    ({ context, page } = await open(browser, theme, world, '/search?q=nothingatall'));
    await page.waitForSelector('.ember-more-text');
    await wait(page, 400);
    check('nothing found anywhere: two requests at most, and Reddit\'s page on offer', world.searches.length === 2 && /Nothing was found/.test(await text(page, '.ember-more')) && await page.locator('.ember-more .ember-reddit-page').count() === 1, world.searches);
    await context.close();
    ({ context, page } = await open(browser, theme, {}, '/r/test/search?q=nothingatall&restrict_sr=on'));
    await page.waitForSelector('.ember-more-text');
    check('nothing found: says so', /Nothing was found/.test(await text(page, '.ember-more')), await text(page, '.ember-more'));
    await context.close();
    // a server error is not asked about twice, and does not switch subreddits and people off
    world = { searchStatus: 500 };
    ({ context, page } = await open(browser, theme, world, '/search?q=cats'));
    await page.waitForSelector('.ember-more-text');
    await wait(page, 400);
    check('search error: asked once', world.searches.length === 1 && /error \(500\)/.test(await text(page, '.ember-more')), world.searches);
    world.searchStatus = 0;
    await page.goto('https://old.reddit.com/search?q=dogs');
    await page.waitForSelector('.ember-card');
    check('search error: subreddits and people still asked for afterwards', /type=link/.test(world.searches[1]) && await page.locator('.ember-match').count() === 2, world.searches);
    await context.close();
    // words in capitals are a different search
    world = {};
    ({ context, page } = await open(browser, theme, world, '/search?q=cats%20OR%20dogs'));
    await page.waitForSelector('.ember-card');
    await page.goto('https://old.reddit.com/search?q=cats%20or%20dogs');
    await page.waitForSelector('.ember-card');
    await wait(page, 300);
    check('OR and or are kept apart', world.searches.length === 2 && /cats%20or%20dogs/.test(world.searches[1]), world.searches);
    check('the address now says whether NSFW is included', /include_over_18=off/.test(page.url()), page.url());
    await context.close();
    // several subreddits at once
    world = {};
    ({ context, page } = await open(browser, theme, world, '/r/test+cats/search?q=x&restrict_sr=on'));
    await page.waitForSelector('.ember-card');
    check('several subreddits: searched together', /^GET \/r\/test\+cats\/search\.json/.test(gets(world, /search\.json/)[0] || '') && (await page.locator('.ember-switch-row').first().textContent()) === 'Only in r/test+cats', gets(world, /search\.json/));
    await context.close();
    // Reddit sends NSFW results although they were not asked for: nothing loads on and on
    world = { searchPages: 6, allNsfw: true };
    ({ context, page } = await open(browser, theme, world, '/search?q=cats'));
    await page.waitForSelector('.ember-more-text');
    await wait(page, 4500);
    check('every result hidden: stops and says why', world.searches.length <= 2 && /Include NSFW/.test(await text(page, '.ember-more')), [world.searches.length, await text(page, '.ember-more')]);
    await context.close();
    world = { searchStatus: 429 };
    ({ context, page } = await open(browser, theme, world, '/search?q=cats'));
    await page.waitForSelector('.ember-more-text');
    await wait(page, 500);
    check('search: slow down is said, and not asked again', /slow down/.test(await text(page, '.ember-more')) && world.searches.length === 1, world.searches);
    await context.close();
    world = { searchStatus: 403 };
    ({ context, page } = await open(browser, theme, world, '/r/test/search?q=cats&restrict_sr=on'));
    await page.waitForSelector('.ember-more-text');
    check('search refused: says so and offers Reddit\'s page', /did not show these results/.test(await text(page, '.ember-more')) && await page.locator('.ember-more button').count() === 2);
    await context.close();

    // Reddit's own search page (Fast loading off): held to the width of the screen
    ({ context, page } = await open(browser, theme, { noShell: /search/ }, '/search?q=cats'));
    await page.waitForSelector('.ember-card');
    check('Reddit\'s own search page: fits the screen', await fits(page), await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]));
    const own = await page.evaluate(() => [...document.querySelectorAll('.ember-card')].map((c) => { const r = c.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }));
    check('Reddit\'s own search page: full-width cards', own.length === 3 && own.every((w) => w[0] <= 12 && w[1] >= 400 && w[1] <= 412), own);
    await context.close();
  };

  // ---------------------------------------------------------------- inbox
  tests.inbox = async (browser) => {
    let world = {};
    let { context, page } = await open(browser, theme, world, '/message/inbox/');
    await page.waitForSelector('.ember-pc');
    await wait(page, 300);
    check('inbox: one request', gets(world, /\.json/).length === 1 && /^GET \/message\/inbox\.json/.test(gets(world, /\.json/)[0]), gets(world, /\.json/));
    check('inbox: tabs', (await page.locator('#header .tabmenu li').allTextContents()).join('|') === 'All|Unread|Messages|Comment replies|Post replies|Mentions|Sent');
    check('inbox: four things, in Ember\'s frames', await page.locator('#siteTable > .ember-pc').count() === 4 && await page.locator('#siteTable > .ember-msg').count() === 2);
    const first = page.locator('#siteTable > .ember-pc').first();
    check('reply: says what and where', (await first.locator('.ember-pc-on').innerText()).replace(/\s+/g, ' ').trim() === 'r/test Post number 1 with a title Comment reply', await first.locator('.ember-pc-on').innerText());
    check('reply: who, and that it is new', (await first.locator('.ember-c-author').textContent()) === 'carol' && (await first.locator('.ember-new').textContent()) === 'New');
    check('mention: labelled, not new', (await page.locator('#siteTable > .ember-pc').nth(2).locator('.ember-pc-on .ember-tag').textContent()) === 'Mention' && await page.locator('#siteTable > .ember-pc').nth(2).locator('.ember-new').count() === 0);
    const letter = page.locator('#siteTable > .ember-msg').first();
    check('message: subject and sender', (await letter.locator('.ember-msg-subject').textContent()) === 'About the meetup' && (await letter.locator('.ember-c-author').textContent()) === 'erin' && await letter.locator('.ember-new').count() === 1);
    check('message from a subreddit: named', (await page.locator('#siteTable > .ember-msg').nth(1).locator('.ember-c-head .ember-sub').textContent()) === 'r/test');
    check('inbox: the app is told nothing is unread now', (await notes(page, 'mail')).some((n) => n.unread === false));
    check('inbox: fits the screen', await fits(page));
    check('inbox: none of Reddit\'s raw links', !/\[–\]|permalink|full comments|mark unread|block user/.test(await text(page, 'body')));
    // answering a message where it stands
    await letter.locator('.ember-c-reply').tap();
    await page.waitForSelector('.ember-msg .ember-editor textarea');
    await letter.locator('.ember-editor textarea').fill('Yes, see you there.');
    await letter.locator('.ember-editor-post').tap();
    await page.waitForSelector('.ember-pc-sent');
    check('message reply: sent to Reddit under that message', world.said.length === 1 && world.said[0].thing_id === 't4_m1' && world.said[0].text === 'Yes, see you there.' && world.said[0].uh === 'hash123', world.said);
    check('message reply: the box is gone and it says sent', await letter.locator('.ember-editor').count() === 0 && (await letter.locator('.ember-pc-sent').textContent()) === 'Reply sent.');
    // answering a comment reply; a failure keeps what you wrote
    world.commentStatus = 500;
    await first.locator('.ember-c-reply').tap();
    await first.locator('.ember-editor textarea').fill('Thanks.');
    await first.locator('.ember-editor-post').tap();
    await wait(page, 400);
    check('reply that fails: your words stay', await first.locator('.ember-editor textarea').inputValue() === 'Thanks.' && await first.locator('.ember-pc-sent').count() === 0);
    world.commentStatus = 0;
    await first.locator('.ember-editor-post').tap();
    await first.locator('.ember-pc-sent').waitFor();
    check('comment reply: sent under that comment', world.said[world.said.length - 1].thing_id === 't1_r1', world.said);
    // vote, and opening the conversation
    await first.locator('.ember-arrow.up').tap();
    await wait(page, 150);
    check('inbox: vote sent', world.log.some((l) => l.startsWith('POST /api/vote')));
    await first.locator('.ember-c-body p').tap({ position: { x: 4, y: 4 } });
    await page.waitForSelector('.ember-post-over .ember-c');
    check('reply tap: opens the post at that comment', page.url().endsWith('/r/test/comments/p1/title_1/r1/'), page.url());
    await page.goBack();
    await wait(page, 300);
    check('context button', (await first.locator('.ember-context').getAttribute('href')) === '/r/test/comments/p1/title_1/r1/?context=3');
    // tabs
    await Promise.all([page.waitForURL('**/message/messages/'), page.locator('#header .tabmenu li', { hasText: 'Messages' }).locator('a').tap()]);
    await page.waitForSelector('.ember-msg');
    check('messages tab: a conversation in one frame', await page.locator('#siteTable > .ember-msg').count() === 1 && await page.locator('.ember-msg-part').count() === 3);
    await page.locator('.ember-msg .ember-c-reply').tap();
    await page.locator('.ember-msg .ember-editor textarea').fill('And mine again.');
    await page.locator('.ember-msg .ember-editor-post').tap();
    await page.waitForSelector('.ember-pc-sent');
    check('conversation: the answer goes under its newest message', world.said[world.said.length - 1].thing_id === 't4_m4', world.said[world.said.length - 1]);
    check('messages tab: nothing said about unread', (await notes(page, 'mail')).length === 0);
    await Promise.all([page.waitForURL('**/message/selfreply/'), page.locator('#header .tabmenu li', { hasText: 'Post replies' }).locator('a').tap()]);
    await page.waitForSelector('.ember-more-text');
    check('empty tab: says so', /Nothing here yet/.test(await text(page, '.ember-more')));
    check('new message button', (await page.locator('.ember-compose').getAttribute('href')) === '/message/compose/');
    await context.close();

    // refused (logged out), and slow down
    world = { inboxStatus: 403 };
    ({ context, page } = await open(browser, theme, world, '/message/inbox'));
    await page.waitForSelector('.ember-more-text');
    check('inbox refused: says so, offers Reddit\'s page', /logged out/.test(await text(page, '.ember-more')) && await page.locator('.ember-more button').count() === 2 && page.url().endsWith('/message/inbox/'));
    check('inbox refused: the dot is left alone', (await notes(page, 'mail')).length === 0);
    await context.close();
    world = { inboxStatus: 429 };
    ({ context, page } = await open(browser, theme, world, '/message/unread/'));
    await page.waitForSelector('.ember-more-text');
    await wait(page, 500);
    check('inbox: slow down said, asked once', /slow down/.test(await text(page, '.ember-more')) && world.inboxAsked.length === 1);
    await context.close();
    // every theme's colours
    for (const t of [themes.find((x) => x.id === 'wall_e'), themes.find((x) => x.id === 'spider_verse')]) {
      ({ context, page } = await open(browser, t, {}, '/message/inbox/'));
      await page.waitForSelector('.ember-pc');
      await page.locator('.ember-msg .ember-c-reply').first().tap();
      const stray = await strayColours(page, t);
      check(t.id + ' inbox has no stray colours', Object.keys(stray).length === 0, stray);
      await page.screenshot({ path: `${SHOTS}/inbox-${t.id}.png` });
      await context.close();
    }
  };

  // ------------------------------------------------ the order of comments
  tests.order = async (browser) => {
    let world = {};
    let { context, page } = await open(browser, theme, world, '/r/test/');
    await page.waitForSelector('.ember-card');
    const asked = () => gets(world, /\/comments\/[a-z0-9]+\/.*\.json/);
    await page.locator('.ember-card .ember-title').first().tap();
    await page.waitForSelector('.ember-post .ember-c');
    check('a post opens in Top order', asked().length === 1 && /[?&]sort=top(&|$)/.test(asked()[0]), asked());
    const pick = page.locator('.ember-post .ember-sort');
    check('the button says Top', (await pick.textContent()) === 'Top' && (await pick.getAttribute('aria-label')) === 'Order of comments: Top');
    const offered = await sheetOf(page, pick);
    check('the orders offered: no "Default order"', offered.join('|') === 'Top|Best|New|Controversial|Old|Q&A', offered);
    check('Top is marked as the one in use', (await page.locator('.ember-sheet-row.ember-sheet-on').textContent()) === 'Top');
    await page.locator('.ember-sheet-row', { hasText: 'New' }).tap();
    await page.waitForFunction(() => { const b = document.querySelector('.ember-post .ember-sort'); return b && b.textContent === 'New'; });
    await page.waitForSelector('.ember-post .ember-c');
    check('New: asked of Reddit', asked().length === 2 && /[?&]sort=new(&|$)/.test(asked()[1]), asked());
    await wait(page, 300);
    await page.goBack();
    await wait(page, 400);
    if (await page.locator('.ember-post-over').count()) { await page.goBack(); await wait(page, 400); }
    // another post: Top again
    await page.locator('.ember-card .ember-title').nth(1).tap();
    await page.waitForSelector('.ember-post .ember-c');
    check('the next post opens in Top again', /[?&]sort=top(&|$)/.test(asked()[asked().length - 1]) && (await page.locator('.ember-post .ember-sort').textContent()) === 'Top', asked());
    await page.goBack();
    await wait(page, 400);
    // the first post again: Top, not the New chosen before, and never New's saved copy
    const before = asked().length;
    await page.locator('.ember-card .ember-title').first().tap();
    await page.waitForSelector('.ember-post .ember-c');
    await wait(page, 300);
    const since = asked().slice(before);
    check('the same post later: Top again', (await page.locator('.ember-post .ember-sort').textContent()) === 'Top' && since.every((l) => /[?&]sort=top(&|$)/.test(l)), since);
    // the saved copies are kept apart by order
    const keys = await page.evaluate(() => new Promise((resolve) => {
      const open = indexedDB.open('ember-cache');
      open.onerror = () => resolve(['no store']);
      open.onsuccess = () => {
        const db = open.result;
        const names = [...db.objectStoreNames];
        if (!names.length) return resolve([]);
        const all = db.transaction(names[0]).objectStore(names[0]).getAllKeys();
        all.onsuccess = () => resolve(all.result.map(String));
        all.onerror = () => resolve(['unreadable']);
      };
    }));
    const forPost = keys.filter((k) => /p1/.test(k));
    check('saved copies: one for each order', forPost.some((k) => /\?top$/.test(k)) && forPost.some((k) => /\?new$/.test(k)) && forPost.every((k) => /\?[a-z]+$/.test(k)), keys);
    await context.close();

    // a link straight to a post (a page of its own)
    world = {};
    ({ context, page } = await open(browser, theme, world, '/r/test/comments/p1/title_1/'));
    await page.waitForSelector('.ember-post .ember-c');
    check('a post reached by a link: Top', /[?&]sort=top(&|$)/.test(asked()[0]) && (await page.locator('.ember-post .ember-sort').textContent()) === 'Top', asked());
    await context.close();

    // Reddit's own pages: never loaded a second time to change the order; a link to a
    // post is given Top as it is tapped, so the page it opens is in Top from the start
    const html = fs.readFileSync(__dirname + '/reddit-comments.html', 'utf8');
    const menu = '<div class="commentarea"><div class="menuarea"><div class="spacer"><span class="dropdown-title lightdrop">sorted by: </span><div class="dropdown lightdrop"><span class="selected">best</span></div></div></div>';
    check('fixture has a comment area', html.includes('<div class="commentarea">'));
    world = { noShell: /\/comments\//, noShellHtml: html.replace('<div class="commentarea">', menu) };
    ({ context, page } = await open(browser, theme, world, '/r/test/comments/p1/title_1/'));
    await page.waitForSelector('.thing.comment.ember-done');
    await wait(page, 500);
    check('Reddit\'s own post page: not loaded again by itself', world.log.filter((l) => /^GET \/r\/test\/comments\/p1\/title_1\//.test(l)).length === 1 && !page.url().includes('sort='), world.log);
    const tapped = await page.evaluate(() => {
      const out = [];
      for (const href of ['/r/test/comments/p2/another/', 'https://www.reddit.com/r/test/comments/p2/another/c9/?context=3', '/r/test/comments/p2/another/?sort=new', '/r/test/', 'https://example.com/comments/p2/x/', '/user/alice/comments/']) {
        const a = document.createElement('a');
        a.href = href;
        a.addEventListener('click', (e) => e.preventDefault());
        document.body.appendChild(a);
        a.click();
        out.push(a.getAttribute('href'));
        a.remove();
      }
      return out;
    });
    check('a tapped link to a post asks for Top', tapped[0] === 'https://old.reddit.com/r/test/comments/p2/another/?sort=top' && tapped[1] === 'https://www.reddit.com/r/test/comments/p2/another/c9/?context=3&sort=top', tapped);
    check('a link that names an order keeps it', tapped[2] === '/r/test/comments/p2/another/?sort=new', tapped);
    check('other links are left as they are', tapped[3] === '/r/test/' && tapped[4] === 'https://example.com/comments/p2/x/' && tapped[5] === '/user/alice/comments/', tapped);
    await context.close();

    // changing the order while Reddit cannot be reached: the button and the comments still agree
    world = {};
    ({ context, page } = await open(browser, theme, world, '/r/test/comments/p1/title_1/'));
    await page.waitForSelector('.ember-post .ember-c');
    world.postStatus = 503;
    await page.locator('.ember-post .ember-sort').tap();
    await page.waitForSelector('.ember-sheet-row');
    await page.locator('.ember-sheet-row', { hasText: 'New' }).tap();
    await wait(page, 1200);
    check('order change that fails: back to the order on screen', (await page.locator('.ember-post .ember-sort').textContent()) === 'Top' && await page.locator('.ember-post .ember-c').count() > 0, await page.locator('.ember-post .ember-sort').textContent());
    await context.close();
  };

  // ------------------------------------- the site an outside post comes from
  tests.sites = async (browser) => {
    const world = { feedSize: 6, links: {
      1: 'https://www.youtube.com/watch?v=abc', 2: 'https://i.redd.it/abc.jpg', 3: 'https://v.redd.it/abc',
      4: 'https://www.reddit.com/gallery/abc', 5: 'https://m.imgur.com/abc.jpg'
    } };
    const { context, page } = await open(browser, theme, world, '/r/test/');
    await page.waitForSelector('.ember-card');
    const site = (n) => page.evaluate((n) => { const s = document.querySelector(`.ember-card[data-fullname="t3_p${n}"] .ember-domain`); return s ? s.textContent : null; }, n);
    check('YouTube post names its site', await site(1) === 'youtube.com', await site(1));
    check('Reddit\'s own picture: no site', await site(2) === null, await site(2));
    check('Reddit\'s own video: no site', await site(3) === null, await site(3));
    check('Reddit\'s own gallery: no site', await site(4) === null, await site(4));
    check('an outside picture names its site', /imgur\.com$/.test(await site(5) || ''), await site(5));
    check('a written post: no site', await site(6) === null, await site(6));
    const order = await page.evaluate(() => {
      const card = document.querySelector('.ember-card[data-fullname="t3_p1"]');
      const site = card.querySelector('.ember-domain');
      return { before: site.previousElementSibling ? site.previousElementSibling.textContent : '', sameRow: site.parentNode.children.length };
    });
    check('the site stands beside the type label', /video/i.test(order.before), order);
    check('the site is in a theme colour', [theme.vars['--muted'], theme.vars['--text'], theme.vars['--link']].map((h) => { const n = parseInt(h.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; }).includes(await css(page, '.ember-card[data-fullname="t3_p1"] .ember-domain', 'color')));
    // the same on the card at the top of the post's own screen
    await page.locator('.ember-card[data-fullname="t3_p1"] .ember-title').tap();
    await page.waitForSelector('.ember-post .ember-c');
    check('pinch zoom is off on a post', !/pinch-zoom/.test(await css(page, '.ember-post-over', 'touchAction') || ''), await css(page, '.ember-post-over', 'touchAction'));
    await context.close();
    // (the post's own data, in the stand-in, is always the written post p1)
    const two = await open(browser, theme, {}, '/search?q=cats');
    await two.page.waitForSelector('.ember-card');
    check('search results name the site too', (await two.page.locator('.ember-card .ember-domain').allTextContents()).includes('youtube.com'), await two.page.locator('.ember-card .ember-domain').allTextContents());
    check('pinch and double-tap zoom are off on pages', await css(two.page, 'html', 'touchAction') === 'pan-x pan-y' && await css(two.page, 'body', 'touchAction') === 'pan-x pan-y', await css(two.page, 'html', 'touchAction'));
    await two.context.close();
  };

  return tests;
};

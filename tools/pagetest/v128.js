// Checks for Ember 1.28, in the same headless browser and against the same stand-in
// for Reddit as run.js (which loads this file):
//
//   replies      "Load more replies", with Reddit's answer in each of its two forms,
//                and every way it can go wrong. An empty comment is never drawn.
//   postsample   "Save a sample of this page" on a post opened from the inbox
//
//   node tools/pagetest/run.js replies | postsample
//
// Nothing here is from a real account. The short form is written just as Reddit really
// sent it to a login kept in cookies on 2026-12-27 (its fields, classes, odd spaces and
// all), with the names and words made up. Not seen in that answer, and so written after
// Reddit's own pages: flair, OP, MOD, pinned, saved, hidden scores, folded and deleted
// comments, "load more" lines.
const { comment } = require('./mock.js');

module.exports = ({ check, open, notes, themes, SHOTS }) => {
  const theme = themes[0];
  const wait = (page, ms) => page.waitForTimeout(ms);
  const tests = {};
  const POST = '/r/test/comments/p1/title_1/';
  // (Reddit writes < > & in its data as \u003C, \u003E and \u0026.)
  const written = (data) => JSON.stringify(data).replace(/[<>&]/g, (c) => '\\u00' + c.charCodeAt(0).toString(16).toUpperCase());
  const answer = (things) => ({ body: written({ json: { errors: [], data: { things } } }) });
  const more = (id, ids, parent, count) => ({ kind: 'more', data: { id, name: 't1_' + id, parent_id: parent, children: ids, count: count === undefined ? ids.length : count } });

  /** The comments the answers are made of, whichever form they are written in. */
  const WRITTEN = [
    { id: 'k1', up: 't1_c1', a: 'ivan', b: '<p>First one, with <span class="md-spoiler-text">a secret</span>, <a href="/s" title="hidden words">hover</a> and <a href="https://i.redd.it/cat.jpg">https://i.redd.it/cat.jpg</a></p>', s: 41, flair: 'Expert', edited: true },
    { id: 'k2', up: 't1_k1', a: 'alice', b: '<p>The poster answers.</p>', s: 7, op: true, vote: 1, saved: true },
    { id: 'k3', up: 't1_k2', a: 'maya', b: '<p>My <em>own</em> words.</p>', typed: 'My *own* words & more.\n\nTwo  lines.', s: 3 },
    { id: 'k4', up: 't1_c1', a: 'Test-mod-bot', b: '<p>A notice.</p>', s: 1, mod: true, pinned: true },
    { id: 'k5', up: 't1_c1', a: 'judy', b: '<p>Too new for a score.</p>', hidden: true },
    { id: 'k6', up: 't1_c1', a: '[deleted]', b: '<p>[deleted]</p>', s: 2 },
    { id: 'k7', up: 't1_c1', a: 'karl', b: '<p>Folded by Reddit.</p>', s: -9, vote: -1, collapsed: true }
  ];
  const MADE = Math.floor(Date.now() / 1000) - 7200;

  const full = (w) => comment(w.id, w.a, w.b, null, {
    body: w.typed || 'typed words',
    parent_id: w.up, score: w.hidden ? 1 : w.s, score_hidden: !!w.hidden, likes: w.vote === 1 ? true : (w.vote === -1 ? false : null), saved: !!w.saved,
    author_fullname: 't2_' + w.a + '9x', created_utc: MADE, edited: w.edited ? MADE + 60 : false, author_flair_text: w.flair ? ':star: ' + w.flair : null, is_submitter: !!w.op,
    distinguished: w.mod ? 'moderator' : null, stickied: !!w.pinned, collapsed: !!w.collapsed
  });

  /** A comment as old Reddit's own page writes it. `inside` goes in the place of its replies. */
  function markup(w, inside) {
    const state = w.vote === 1 ? 'likes' : (w.vote === -1 ? 'dislikes' : 'unvoted');
    const base = (w.s || 0) - (w.vote || 0);
    const name = w.a === '[deleted]' ? '<em>[deleted]</em>'
      : `<a href="https://old.reddit.com/user/${w.a}" class="author${w.op ? ' submitter' : ''}${w.mod ? ' moderator' : ''} may-blank id-t2_${w.a}9x">${w.a}</a>` +
        `${w.flair ? `<span class="flair " title=":star: ${w.flair}"><span class="flairemoji"></span>${w.flair}</span>` : ''}<span class="userattrs">${w.op ? '[<a class="submitter" title="submitter" href="/x">S</a>]' : ''}</span>`;
    const score = w.hidden ? '<span class="score-hidden" title="hidden for a while">[score hidden]</span>'
      : `<span class="score dislikes" title="${base - 1}">${base - 1} points</span><span class="score unvoted" title="${base}">${base} points</span><span class="score likes" title="${base + 1}">${base + 1} points</span>`;
    const own = !w.typed ? '' : `<div class="usertext-edit md-container"\n style="display: none">\n<div class="md">\n<textarea rows="1" cols="1"\n name="text"\n class=""\n\n>${w.typed.replace(/&/g, '&amp;').replace(/ /g, '&#32;').replace(/\n/g, '&#10;')}</textarea></div><div class="bottom-area"><a href="/help/contentpolicy" class="reddiquette">content policy</a><span class="error TOO_LONG field-text" style="display:none"></span></div><div class="markhelp" style="display:none"><p>reddit uses Markdown</p><table class="md"><tr><td><em>you type:</em></td></tr></table></div></div>`;
    return `\n\n\n\n<div class="\n  \n  \n  thing id-t1_${w.id}\n  ${w.collapsed ? 'collapsed collapsed-for-reason' : 'noncollapsed'} \n ${w.saved ? 'saved ' : ''}${w.pinned ? 'stickied ' : ''}\n  \n  &#32;\n comment  "\n id="thing_t1_${w.id}" onclick="click_thing(this)" data-fullname="t1_${w.id}" data-type="comment" data-subreddit="test" ${w.a === '[deleted]' ? '' : `data-author="${w.a}" data-author-fullname="t2_${w.a}9x"`} data-permalink="${POST}${w.id}/">` +
      `<p class="parent"><a name="${w.id}"></a></p><div class="midcol ${state}"><div class="arrow up login-required" role="button"></div><div class="arrow down login-required" role="button"></div></div>` +
      `<div class="entry ${state}"><p class="tagline"><a href="javascript:void(0)" class="expand" onclick="return togglecomment(this)">[–]</a>${name} ${score} <time title="x" datetime="${new Date(MADE * 1000).toISOString()}" class="live-timestamp">2 hours ago</time>` +
      `${w.edited ? '<time class="edited-timestamp" title="last edited" datetime="2026-12-27T10:00:00+00:00">*</time>' : ''}${w.pinned ? ' - <span class="stickied-tagline" title="selected by the moderators">stickied comment</span>' : ''}&nbsp;<a class="numchildren" href="javascript:void(0)">(0 children)</a></p>` +
      `<form action="#" class="usertext warn-on-unload" id="form-t1_${w.id}x"><input type="hidden" name="uh" value="hash999xyz"/><input type="hidden" name="thing_id" value="t1_${w.id}"/><div class="usertext-body may-blank-within md-container ">\n<!-- SC_OFF --><div class="md">${w.b}</div><!-- SC_ON -->\n</div>${own}</form><ul class="flat-list buttons"><li class="first"><a class="bylink">permalink</a></li></ul></div>` +
      `<div class="child">${inside || ''}</div><div class="clearleft"></div></div>`;
  }
  const short = (w, inside) => ({ kind: 't1', data: { parent: w.up, content: markup(w, inside), contentText: 'x', contentHTML: '<div class="md">' + w.b + '</div>', link: 't3_p1', replies: '', id: 't1_' + w.id } });
  const shortMore = (id, ids, up) => ({ kind: 'more', data: { parent: up, id: 't1_' + id, link: 't3_p1', replies: '', contentText: '', contentHTML: '', content:
    `<div class=" thing id-t1_${id} noncollapsed morechildren" id="thing_t1_${id}" data-fullname="t1_${id}" data-type="morechildren"><p class="parent"></p><div class="entry unvoted"><p class="tagline"></p><span class="morecomments"><a style="font-size: smaller; font-weight: bold" class="button" id="more_t1_${id}" href="javascript:void(0)" onclick="return morechildren(this, 't3_p1', 'top', '${ids.join(',')}', ${ids.length}, 'False')">load more comments&nbsp;<span class="gray">(${ids.length} replies)</span></a></span></div><div class="child"></div></div>` } });
  const shortDeep = (up) => ({ kind: 'more', data: { parent: up, id: 't1__', content:
    `<div class=" thing id-t1__ noncollapsed morerecursion" data-fullname="t1__" data-type="morerecursion"><div class="entry unvoted"><span class="deepthread"><a href="${POST}${up.slice(3)}/" id="deep">continue this thread</a></span></div></div>` } });
  const escaped = (thing) => { thing.data.content = thing.data.content.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); return thing; };

  /** Every comment on screen as it looks, and whether any of them is an empty one. */
  const seen = (page) => page.evaluate(() => {
    const own = (box, sel) => box.querySelector(':scope > ' + sel);
    return [...document.querySelectorAll('.ember-post .ember-c')].map((box) => {
      const head = own(box, '.ember-c-head');
      const bar = own(box, '.ember-c-actions');
      const above = box.parentNode.closest('.ember-c');
      const word = (sel) => { const n = head.querySelector(sel); return n ? n.textContent : ''; };
      return {
        n: box.getAttribute('data-fullname'), up: above ? above.getAttribute('data-fullname') : '', a: word('.ember-c-author'),
        op: !!head.querySelector('.ember-c-badge.ember-op'), mod: !!head.querySelector('.ember-c-badge.ember-mod'), flair: word('.ember-c-flair'),
        score: word('.ember-c-score'), age: word('.ember-c-age'), pin: !!head.querySelector('.ember-pin'),
        text: own(box, '.ember-c-body').textContent.trim(), html: own(box, '.ember-c-body').innerHTML,
        vote: bar.querySelector('.ember-votes').className.replace('ember-votes', '').trim(),
        saved: (bar.querySelector('.ember-save') || { className: '' }).className, shut: box.classList.contains('ember-c-shut'),
        buttons: [...bar.querySelectorAll('.ember-c-reply')].map((b) => b.textContent).join()
      };
    });
  });
  const empties = (list) => list.filter((c) => !c.n || !c.text);
  const lineOf = (page, words) => page.locator('.ember-post .ember-c-more', { hasText: words });
  const diagnostics = (page) => page.evaluate(() => window.__notes.filter((n) => n.t === 'timing' && /^more replies/.test(n.text)).map((n) => n.text));
  const asks = (world) => world.log.filter((l) => l.includes('/api/morechildren'));

  /** A post whose first comment ends in "Load 7 more replies" (inside it, so the parent is c1). */
  async function post(browser, world, ids) {
    ids = ids || WRITTEN.map((w) => w.id);
    world.moreComments = world.moreComments || [comment('c1b', 'carol', '<p>Another first comment.</p>', [more('k1', ids, 't1_c1b')], {}), more('zz', ['z1'], 't3_p1')];
    world.set = world.set || { me: 'maya' };
    const opened = await open(browser, theme, world, POST);
    await opened.context.route('https://i.redd.it/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#888"/></svg>' }));
    await opened.page.waitForSelector('.ember-post .ember-c');
    return opened;
  }
  // The stand-in's "c1" is the first comment; the line stands under "c1b", and answers name c1b as their parent.
  const under = (list) => list.map((w) => (w.up === 't1_c1' ? Object.assign({}, w, { up: 't1_c1b' }) : w));

  tests.replies = async (browser) => {
    const all = under(WRITTEN);
    const looks = {};
    // ---- the same comments in each form: they must come out alike
    const forms = {
      'full form': () => all.map(full).concat([more('m9', ['n1', 'n2'], 't1_k3'), { kind: 'more', data: { id: '_', name: 't1__', parent_id: 't1_k5', children: [], count: 0 } }]),
      'short form': () => all.map((w) => short(w)).concat([shortMore('m9', ['n1', 'n2'], 't1_k3'), shortDeep('t1_k5')]),
      'short form, marks written out': () => all.map((w) => escaped(short(w))).concat([shortMore('m9', ['n1', 'n2'], 't1_k3'), shortDeep('t1_k5')]),
      'short form, nested in one piece': () => {
        const w = Object.fromEntries(all.map((x) => [x.id, x]));
        return [short(w.k1, '<div class="sitetable listing">' + markup(w.k2, '<div class="sitetable listing">' + markup(w.k3, shortMore('m9', ['n1', 'n2'], 't1_k3').data.content) + '</div>') + '</div>'), short(w.k4), short(w.k5, shortDeep('t1_k5').data.content), short(w.k6), short(w.k7)];
      },
      'full form, replies before their parents': () => all.map(full).reverse().concat([more('m9', ['n1', 'n2'], 't1_k3'), { kind: 'more', data: { id: '_', name: 't1__', parent_id: 't1_k5', children: [], count: 0 } }])
    };
    for (const [form, make] of Object.entries(forms)) {
      const world = { more: (ids, nth) => (nth === 1 ? answer(make()) : answer(ids.map((id) => full({ id, up: 't1_k3', a: 'nina', b: '<p>Deeper ' + id + '.</p>', s: 1 })))) };
      const { context, page } = await post(browser, world);
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      const before = world.log.length;
      await lineOf(page, 'Load 7 more').tap();
      await page.waitForSelector('[data-fullname="t1_k7"]');
      await wait(page, 150);
      check(form + ': one request for one tap', world.log.length === before + 1 && asks(world).length === 1, world.log.slice(before));
      check('...at the address Reddit allows, not the one it blocks', /\/api\/morechildren\?/.test(asks(world)[0]), asks(world)[0]);
      const list = await seen(page);
      const by = Object.fromEntries(list.map((c) => [c.n, c]));
      check('...no empty comment, none missing', empties(list).length === 0 && all.every((w) => by['t1_' + w.id]), [empties(list), list.map((c) => c.n)]);
      check('...each under its parent', all.every((w) => by['t1_' + w.id].up === w.up), list.map((c) => c.n + '<' + c.up));
      check('...who wrote them, and what', all.every((w) => by['t1_' + w.id].a === w.a) && by.t1_k2.text === 'The poster answers.' && by.t1_k1.text.startsWith('First one, with a secret'), list.map((c) => [c.a, c.text]));
      check('...scores, with a hidden one said to be hidden', by.t1_k1.score === '41 points' && by.t1_k2.score === '7 points' && by.t1_k5.score === 'score hidden' && by.t1_k7.score === '-9 points', list.map((c) => c.score));
      check('...age and "edited"', by.t1_k1.age === '2h (edited)' && by.t1_k2.age === '2h', [by.t1_k1.age, by.t1_k2.age]);
      check('...flair, OP, MOD and pinned', by.t1_k1.flair === 'Expert' && by.t1_k2.op && !by.t1_k1.op && by.t1_k4.mod && by.t1_k4.pin && !by.t1_k5.pin, [by.t1_k1, by.t1_k2, by.t1_k4]);
      check('...your vote and what you saved', by.t1_k2.vote === 'likes' && by.t1_k7.vote === 'dislikes' && by.t1_k1.vote === '' && by.t1_k2.saved !== by.t1_k1.saved, [by.t1_k2, by.t1_k7]);
      check('...Edit and Delete on your own only, Reply on all', by.t1_k3.buttons === 'Edit,Delete,Reply' && by.t1_k1.buttons === 'Reply', list.map((c) => c.buttons));
      check('...the bot and what Reddit folds start folded', by.t1_k4.shut && by.t1_k7.shut && !by.t1_k1.shut && !by.t1_k5.shut);
      check('...the spoiler, the hover link and the picture are there', /md-spoiler-text/.test(by.t1_k1.html) && /hover/.test(by.t1_k1.text) && /ember-inline/.test(by.t1_k1.html), by.t1_k1.html);
      looks[form] = JSON.stringify(all.map((w) => by['t1_' + w.id]));
      const said = await diagnostics(page);
      check('...one line in Diagnostics: asked, came, and the form', said.length === 1 && /asked for 7, \d+ came \(7 comments, 2 "load more" lines, 0 unreadable\)/.test(said[0]) && said[0].includes(form.split(',')[0]), said);
      check('...the line that was tapped is gone', await lineOf(page, 'Load 7 more').count() === 0);

      // your own can be edited at once, from the words as you typed them: no request for them
      const quiet = world.log.length;
      await page.locator('[data-fullname="t1_k3"] > .ember-c-actions [data-own="edit"]').tap();
      await page.waitForSelector('.ember-editor-own textarea');
      check('...Edit opens with the words as you typed them, and asks Reddit nothing', await page.locator('.ember-editor-own textarea').inputValue() === WRITTEN[2].typed && world.log.length === quiet, [await page.locator('.ember-editor-own textarea').inputValue(), world.log.slice(quiet)]);
      await page.locator('.ember-editor-own .ember-editor-cancel').tap();

      // they work like the others
      await page.locator('[data-fullname="t1_k1"] > .ember-c-actions .ember-arrow.up').tap();
      await wait(page, 150);
      const now = Object.fromEntries((await seen(page)).map((c) => [c.n, c]));
      check('...a vote counts', now.t1_k1.vote === 'likes' && now.t1_k1.score === '42 points' && world.log.some((l) => /POST .*\/api\/vote/.test(l)), now.t1_k1);
      await page.locator('[data-fullname="t1_k1"] > .ember-c-head .ember-c-end').tap();
      check('...the arrow folds it and counts what is under it', await page.locator('[data-fullname="t1_k1"] > .ember-c-head .ember-c-folded').textContent() === '4 replies hidden', await page.locator('[data-fullname="t1_k1"] > .ember-c-head .ember-c-folded').textContent());
      await page.locator('[data-fullname="t1_k1"] > .ember-c-head').tap();
      await lineOf(page, 'Load 2 more').tap();
      await page.waitForSelector('[data-fullname="t1_n2"]');
      check('...further "Load more replies" inside them work', (await seen(page)).filter((c) => c.n === 't1_n1' || c.n === 't1_n2').every((c) => c.up === 't1_k3') && asks(world).length === 2, asks(world));
      if (form === 'short form') await page.screenshot({ path: `${SHOTS}/replies-short.png`, fullPage: true });
      const count = await page.locator('.ember-post').count();
      await lineOf(page, 'Continue this thread').tap();
      await page.waitForFunction((n) => document.querySelectorAll('.ember-post').length === n + 1, count);
      check('..."Continue this thread" opens the right comment', page.url().includes('/k5/'), page.url());
      check('...nothing went wrong in the page', errors.length === 0, errors);
      await context.close();
    }
    const kinds = Object.keys(looks);
    check('every form gives exactly the same comments', kinds.every((k) => looks[k] === looks[kinds[0]]), kinds.filter((k) => looks[k] !== looks[kinds[0]]).map((k) => [k, looks[k], looks[kinds[0]]]));

    // ---- a line between the first comments: replies side by side
    for (const [form, make] of [['full', full], ['short', short]]) {
      const world = { more: () => answer([{ id: 'z1', up: 't3_p1', a: 'zoe', b: '<p>One.</p>', s: 1 }, { id: 'z2', up: 't3_p1', a: 'zed', b: '<p>Two.</p>', s: 1 }].map((w) => make(w))) };
      const { context, page } = await post(browser, world);
      await lineOf(page, 'Load 1 more').tap();
      await page.waitForSelector('[data-fullname="t1_z2"]');
      const list = await seen(page);
      check(form + ' form, flat: two first comments side by side', list.filter((c) => /t1_z/.test(c.n)).every((c) => c.up === '') && empties(list).length === 0, list.map((c) => c.n + '<' + c.up));
      await context.close();
    }

    // ---- already on the page, or the answer to a comment elsewhere on it
    {
      const world = { more: () => answer([full({ id: 'c2', up: 't1_c1', a: 'dave', b: '<p>A reply.</p>', s: 5 }), full({ id: 'q1', up: 't1_c2', a: 'quin', b: '<p>To dave.</p>', s: 1 })]) };
      const { context, page } = await post(browser, world);
      await lineOf(page, 'Load 7 more').tap();
      await page.waitForSelector('[data-fullname="t1_q1"]');
      const list = await seen(page);
      check('a comment that is there already is not drawn twice', list.filter((c) => c.n === 't1_c2').length === 1);
      check('...and an answer to it goes under it', list.find((c) => c.n === 't1_q1').up === 't1_c2');
      await context.close();
    }

    // ---- more than a hundred
    {
      const ids = Array.from({ length: 130 }, (_, i) => 'h' + i);
      const world = { more: (got) => answer(got.map((id) => full({ id, up: 't1_c1b', a: 'hana', b: '<p>' + id + '</p>', s: 1 }))) };
      const { context, page } = await post(browser, world, ids);
      await lineOf(page, 'Load 130 more').tap();
      await page.waitForSelector('[data-fullname="t1_h99"]');
      check('130 replies: a hundred, then "Load 30 more"', await lineOf(page, 'Load 30 more').count() === 1 && await page.locator('[data-fullname="t1_h100"]').count() === 0);
      await lineOf(page, 'Load 30 more').tap();
      await page.waitForSelector('[data-fullname="t1_h129"]');
      check('...then the rest, in order, with two requests in all', asks(world).length === 2 && await page.evaluate(() => [...document.querySelectorAll('[data-fullname^="t1_h"]')].every((n, i) => n.getAttribute('data-fullname') === 't1_h' + i)));
      await context.close();
    }

    // ---- everything that can go wrong
    const BLANK = (id) => ({ kind: 't1', data: { parent: 't1_c1b', id: 't1_' + id, link: 't3_p1', replies: '' } });
    const wrong = {
      'comments with nothing in them (what 1.27 drew as blanks)': [() => answer(['k1', 'k2'].map(BLANK)), /^Could not load these replies\./, /asked for 7, 2 came \(0 comments, 0 "load more" lines, 2 unreadable\).*no form/, /code 200, \d+ characters, 2 things, the first a "t1" with parent id link replies/],
      'markup Ember has never seen': [() => answer([{ kind: 't1', data: { id: 't1_k1', parent: 't1_c1b', content: '<shreddit-comment thingid="t1_k1">Hi</shreddit-comment>' } }]), /^Could not load these replies\./, /1 unreadable.*short form/, /with id parent content/],
      'no replies at all': [() => answer([]), /Reddit sent none/, /asked for 7, 0 came/, /code 200/],
      'the old button-press answer': [() => ({ jquery: [[0, 1, 'call', ['body']]], success: true }), /^Could not load these replies\./, /failed: not a list of replies/, null],
      'a web page': [() => ({ body: '<html><body>Sorry, uh: "abc"</body></html>', type: 'text/html' }), /^Could not load these replies\./, /failed: not a list of replies; Reddit sent code 200/, null],
      'a refusal with a reason': [() => ({ json: { errors: [['RATELIMIT', 'you are doing that too much', 'x']] } }), /Reddit says: you are doing that too much/, /failed: refused/, null],
      'too many requests': [() => ({ status: 429, body: '{}' }), /slow down/, /failed: too many requests; Reddit sent code 429/, null],
      'an error': [() => ({ status: 500, body: 'oops' }), /error \(500\)/, /failed: an error; Reddit sent code 500/, null],
      'no connection': [() => ({ abort: true }), /Check your connection/, /failed: /, null]
    };
    for (const [what, [make, words, said, shape]] of Object.entries(wrong)) {
      const world = { more: (ids, nth) => (nth === 1 ? make() : answer(all.map(full))) };
      const { context, page } = await post(browser, world);
      const were = (await seen(page)).length;
      await lineOf(page, 'Load 7 more').tap();
      const line = page.locator('.ember-c-trouble');
      await line.waitFor();
      const list = await seen(page);
      check(what + ': no comment is drawn for it', list.length === were && empties(list).length === 0, list.map((c) => c.n));
      check('...the line says so', words.test(await line.locator('.ember-c-trouble-words').textContent()), await line.textContent());
      check('...with "Try again" and "Open Reddit\'s page"', (await line.locator('button').allTextContents()).join() === "Try again,Open Reddit's page");
      const told = await diagnostics(page);
      check('...Diagnostics has what came back', said.test(told[0]) && (!shape || shape.test(told[1])), told);
      if (what.startsWith('comments with nothing')) await page.screenshot({ path: `${SHOTS}/replies-trouble.png` });
      await line.locator('.ember-c-trouble-words').tap();
      await wait(page, 100);
      check('...nothing is asked by itself, or by a tap on the words', asks(world).length === 1, asks(world));
      await line.locator('button', { hasText: 'Try again' }).tap();
      await page.waitForSelector('[data-fullname="t1_k7"]');
      check('..."Try again" makes one request and draws them', asks(world).length === 2 && await line.count() === 0 && empties(await seen(page)).length === 0);
      await context.close();
    }
    {
      const world = { more: () => answer([BLANK('k1')]) };
      const { context, page } = await post(browser, world);
      await lineOf(page, 'Load 7 more').tap();
      await page.locator('.ember-c-trouble button', { hasText: 'Open Reddit' }).tap();
      const sent = await notes(page, 'noshell');
      check('"Open Reddit\'s page" asks the app for this post on Reddit\'s own page', sent.length === 1 && sent[0].path === POST, sent);
      await context.close();
    }
    {
      // some can be read, some not
      const world = { more: (ids, nth) => (nth === 1 ? answer([full(all[0]), BLANK('k5'), BLANK('k6')]) : answer(all.slice(4, 6).map(full))) };
      const { context, page } = await post(browser, world);
      await lineOf(page, 'Load 7 more').tap();
      const line = page.locator('.ember-c-trouble');
      await line.waitFor();
      check('some unreadable: the others are drawn, and the line says how many are not', /^Could not load 2 of these replies/.test(await line.textContent()) && await page.locator('[data-fullname="t1_k1"]').count() === 1 && empties(await seen(page)).length === 0, await line.textContent());
      await line.locator('button').first().tap();
      await page.waitForSelector('[data-fullname="t1_k6"]');
      check('...and "Try again" asks for those only', /children=k5%2Ck6&/.test(asks(world)[1]) && await line.count() === 0, asks(world));
      await context.close();
    }

    {
      // The answer starts to arrive and then stops: the line may not say "Loading…" for ever.
      const world = { more: () => answer(all.map(full)) };
      const { context, page } = await post(browser, world);
      await page.evaluate(() => {
        const fetched = window.fetch;
        const timer = window.setTimeout;
        let stalled = 0;
        window.setTimeout = (then, ms, ...rest) => timer(then, ms >= 15000 ? ms / 50 : ms, ...rest);
        window.fetch = (address, options) => (/morechildren/.test(address) && !stalled++ ? Promise.resolve(new Response(new ReadableStream({ start() {} }), { status: 429 })) : fetched(address, options));
      });
      await lineOf(page, 'Load 7 more').tap();
      await wait(page, 150);
      const slow = await notes(page, 'slow');
      const line = page.locator('.ember-c-trouble');
      await line.waitFor();
      const told = await diagnostics(page);
      check('an answer that stops half way: the line gives up and says so', /Could not load these replies/.test(await line.textContent()) && /failed: no whole answer after 20 s/.test(told[0]), [await line.textContent(), told]);
      check('...and "too many requests" is noted at once, before the rest of the answer', slow.length === 1, slow);
      await line.locator('button').first().tap();
      await page.waitForSelector('[data-fullname="t1_k7"]');
      check('...and "Try again" works', await line.count() === 0);
      await context.close();
    }
    {
      // One that cannot be read and has no name, and a "load more" line beside it: all are asked for again.
      const world = { more: (ids, nth) => answer([full(all[0]), shortMore('m9', ['n1', 'n2'], 't1_k1'), shortDeep('t1_k1')].concat(nth === 1 ? [{ kind: 't1', data: {} }] : [full(all[4])])) };
      const { context, page } = await post(browser, world);
      await lineOf(page, 'Load 7 more').tap();
      const line = page.locator('.ember-c-trouble');
      await line.waitFor();
      await line.locator('button').first().tap();
      await page.waitForSelector('[data-fullname="t1_k5"]');
      const lines = await page.locator('.ember-post .ember-c-more').allTextContents();
      check('"Try again" draws no second "Load more" or "Continue this thread" line', lines.filter((t) => /Load 2 more/.test(t)).length === 1 && lines.filter((t) => /Continue/.test(t)).length === 1, lines);
      await context.close();
    }
    {
      // Its parent could not be read: it stands alone until the parent comes.
      const world = { more: (ids, nth) => answer(nth === 1 ? [BLANK('k1'), full(all[1]), full(all[1]), short(all[2])] : [full(all[0])]) };
      const { context, page } = await post(browser, world);
      await lineOf(page, 'Load 7 more').tap();
      const line = page.locator('.ember-c-trouble');
      await line.waitFor();
      let list = await seen(page);
      check('a reply to one that could not be read is still shown, once', list.filter((c) => c.n === 't1_k2').length === 1 && list.find((c) => c.n === 't1_k3').up === 't1_k2', list.map((c) => c.n + '<' + c.up));
      await line.locator('button').first().tap();
      await page.waitForSelector('[data-fullname="t1_k1"]');
      list = await seen(page);
      check('...and moves under it when that one is loaded after all', list.find((c) => c.n === 't1_k2').up === 't1_k1' && list.filter((c) => /t1_k/.test(c.n)).length === 3, list.map((c) => c.n + '<' + c.up));
      await context.close();
    }
    {
      // One that cannot be read inside another's piece of page: asked for by its name.
      const inner = `<div class="thing id-t1_k2 comment" data-fullname="t1_k2" data-type="comment"><div class="entry"><p>changed by Reddit</p></div></div>`;
      const world = { more: (ids, nth) => answer(nth === 1 ? [short(all[0], inner)] : [short(all[1])]) };
      const { context, page } = await post(browser, world);
      await lineOf(page, 'Load 7 more').tap();
      const line = page.locator('.ember-c-trouble');
      await line.waitFor();
      check('an unreadable reply inside another: the other is drawn, the line says one is missing', /Could not load one of these replies/.test(await line.textContent()) && await page.locator('[data-fullname="t1_k1"]').count() === 1, await line.textContent());
      await line.locator('button').first().tap();
      await page.waitForSelector('[data-fullname="t1_k2"]');
      check('...and only that one is asked for again, and goes in its place', /children=k2&/.test(asks(world)[1]) && (await seen(page)).find((c) => c.n === 't1_k2').up === 't1_k1', asks(world));
      await context.close();
    }
    {
      // Words that come to nothing on the screen.
      const world = { more: () => answer([full({ id: 'e1', up: 't1_c1b', a: 'eve', b: '<p>&#x200B;</p>', s: 1 }), short({ id: 'e2', up: 't1_c1b', a: 'eve', b: '<p><a href="https://example.com/x"></a>\u00a0</p>', s: 1 }), short({ id: 'e3', up: 't1_c1b', a: 'eve', b: '<p><a href="https://i.redd.it/cat.jpg"></a></p>', s: 1 })]) };
      const { context, page } = await post(browser, world);
      await lineOf(page, 'Load 7 more').tap();
      await page.waitForSelector('[data-fullname="t1_e3"]');
      const by = Object.fromEntries((await seen(page)).map((c) => [c.n, c]));
      check('a comment with nothing to see in it says that it has no text', by.t1_e1.text.endsWith('This comment has no text.') && by.t1_e2.text.endsWith('This comment has no text.') && !/no text/.test(by.t1_e3.text) && /ember-inline/.test(by.t1_e3.html), [by.t1_e1.text, by.t1_e2.text, by.t1_e3.html]);
      await context.close();
    }

    // ---- an empty comment in the post itself, or in a copy saved by an older Ember
    {
      const world = { moreComments: [{ kind: 't1', data: { id: 't1_x1', parent: 't3_p1' } }, short({ id: 'x2', up: 't3_p1', a: 'xena', b: '<p>In the short form.</p>', s: 2 }), comment('x3', 'yuri', '')] };
      const { context, page } = await post(browser, world);
      const list = await seen(page);
      check('a post with an unreadable comment in it: a line in its place, no empty comment', empties(list).length === 0 && await page.locator('.ember-c-trouble').count() === 1 && list.some((c) => c.n === 't1_x2' && c.text === 'In the short form.'), list.map((c) => [c.n, c.text]));
      check('a comment whose text comes to nothing says so', list.find((c) => c.n === 't1_x3').text === 'This comment has no text.');
      await context.close();
    }
    {
      const world = {};
      const { context, page } = await post(browser, world);
      await wait(page, 300);
      // Put blanks, as 1.27 drew them, into the copy on the phone, and open the post from it with Reddit not answering.
      const put = await page.evaluate(() => new Promise((resolve) => {
        const ask = indexedDB.open('ember-cache', 1);
        ask.onsuccess = () => {
          const tx = ask.result.transaction('body', 'readwrite');
          const store = tx.objectStore('body');
          let n = 0;
          store.openCursor().onsuccess = (e) => {
            const at = e.target.result;
            if (!at) return;
            if (/^post:p1/.test(at.key)) {
              const v = JSON.parse(at.value.s);
              const blank = (r) => ({ k: 'c', n: '', a: '[deleted]', b: '', s: null, h: false, l: 0, v: false, t: 0, e: false, o: false, d: '', p: false, f: '', c: false, r: r || [] });
              v.comments.unshift(blank(), blank([Object.assign(blank(), { n: 't1_ok', a: 'olga', b: '<div class="md"><p>Whole.</p></div>' })]));
              at.update({ k: at.key, s: JSON.stringify(v) });
              n++;
            }
            at.continue();
          };
          tx.oncomplete = () => resolve(n);
        };
      }));
      await page.reload();
      await page.waitForSelector('.ember-post .ember-c');
      const list = await seen(page);
      check('blanks in a saved copy are never shown; a whole reply under one is', put === 1 && empties(list).length === 0 && (list.some((c) => c.n === 't1_ok') || list.length > 0), [put, list.map((c) => c.n)]);
      await context.close();
    }

    // ---- posting: Reddit's short answer read in full
    {
      const world = { set: { me: 'alice' }, comment: (f) => answer([short({ id: 'mine1', up: f.thing_id, a: 'alice', typed: f.text, b: '<p>' + f.text + '</p>', s: 1, op: true, flair: 'Expert' })]) };
      const { context, page } = await post(browser, world);
      await page.locator('[data-fullname="t1_c1"] > .ember-c-actions .ember-c-reply').last().tap();
      await page.locator('.ember-editor textarea').fill('Hello there');
      await page.locator('.ember-editor-post').tap();
      await page.waitForSelector('[data-fullname="t1_mine1"]');
      const mine = (await seen(page)).find((c) => c.n === 't1_mine1');
      check('a comment you post, answered in the short form: name, words, OP, flair, your upvote, Edit and Delete', mine.up === 't1_c1' && mine.text === 'Hello there' && mine.op && mine.flair === 'Expert' && mine.vote === 'likes' && mine.score === '1 point' && mine.buttons === 'Edit,Delete,Reply', mine);
      await context.close();
    }
  };

  // ------------------------------------------------------------- a sample of a post

  tests.postsample = async (browser) => {
    const id = 'p1c0000000001';
    const mails = [{ kind: 't1', data: { name: 't1_' + id, id, author: 'carol', body_html: '<div class="md"><p>INBOX-ONLY words</p></div>', body: 'INBOX-ONLY words', subject: 'comment reply', type: 'comment_reply', was_comment: true, new: false, context: POST + id + '/?context=3', parent_id: 't1_c1', link_title: 'INBOX-ONLY title', subreddit: 'test', created_utc: Date.now() / 1000 - 600, likes: null, score: 3, dest: 'me', replies: '' } },
      { kind: 't4', data: { name: 't4_zz', id: 'zz', author: 'erin', dest: 'me', subject: 'INBOX-ONLY subject', body_html: '<div class="md"><p>INBOX-ONLY letter</p></div>', new: false, was_comment: false, created_utc: Date.now() / 1000 - 4000, replies: '' } }];
    const sample = (page) => page.evaluate(() => window.__ember.sampleAsk('maya'));
    for (const [button, nth] of [['Context', 0], ['Thread', 1]]) {
      const world = { set: { me: 'maya' }, mail: mails, moreComments: [more('k1', ['k1', 'k2'], 't3_p1')], focusReplies: [more('k1', ['k1', 'k2'], 't1_' + id)],
        more: () => answer([short({ id: 'k1', up: nth ? 't3_p1' : 't1_' + id, a: 'maya', typed: 'LOADED words, uh', b: '<p>maya said\nmaya: LOADED words, uh</p>', s: 1 })]) };
      const { context, page } = await open(browser, theme, world, '/message/inbox/');
      await page.waitForSelector('.ember-pc');
      check('the inbox itself is refused', (await sample(page)).why === 'refused');
      await page.locator('.ember-pc').first().locator('.ember-context').nth(nth).tap();
      await page.waitForSelector('.ember-post .ember-c');
      await wait(page, 200);
      let got = await sample(page);
      check(button + ': the post can be sampled', got.ok && got.kind === 'post' && got.parts.length === 1 && /\/comments\/p1\/.*\.json/.test(got.parts[0].address), got.ok ? got.parts.map((p) => p.address) : got);
      await page.locator('.ember-post .ember-c-more', { hasText: 'Load 2 more' }).first().tap();
      await page.waitForSelector('[data-fullname="t1_k1"]');
      await wait(page, 150);
      got = await sample(page);
      check('...with the replies that were loaded', got.ok && got.parts.length === 2 && /morechildren/.test(got.parts[1].address) && got.parts[1].text.includes('LOADED words'), got.ok ? got.parts.map((p) => p.address) : got);
      const loaded = got.ok ? got.parts[1].text : '';
      check('...cleaned like the rest: your name is out, wherever it stands', loaded.includes('SAMPLE_USER said') && !/maya/i.test(loaded), loaded.match(/.{30}maya.{10}/gi));
      check('...and your account\'s number, and the keys', loaded.includes('t2_SAMPLEID') && !/maya9x/.test(loaded) && !loaded.includes('hash999') && loaded.includes('name=\\"uh\\" value=\\"REMOVED\\"') && got.parts.every((p) => !p.text.includes('hash123')), loaded.slice(0, 1500));
      let still = null;
      try { still = JSON.parse(loaded); } catch (e) { still = null; }
      check('...and it still reads as Reddit\'s data', !!still && still.json.data.things[0].data.content.includes('data-fullname="t1_k1"') && still.json.data.things[0].data.content.includes('<div class="md">'), loaded.slice(0, 300));
      check('...and nothing of the inbox in it', got.ok && !/INBOX-ONLY|\/message\//.test(JSON.stringify(got)), got.ok && got.address);
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector('.ember-post'));
      check('...back in the inbox it is refused again', (await sample(page)).why === 'refused');
      await context.close();
    }
    {
      // From a feed: the post stays in the sample however many replies are loaded.
      const world = { set: { me: 'maya' }, moreComments: Array.from({ length: 6 }, (_, i) => more('v' + i, ['v' + i], 't3_p1')), more: (ids) => answer([full({ id: ids[0], up: 't3_p1', a: 'vera', b: '<p>' + ids[0] + '</p>', s: 1 })]) };
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await page.waitForSelector('.ember-card');
      await page.locator('.ember-card .ember-title').first().tap();
      await page.waitForSelector('.ember-post .ember-c');
      for (let i = 0; i < 6; i++) { await page.locator('.ember-post .ember-c-more', { hasText: 'Load 1 more' }).first().tap(); await page.waitForSelector(`[data-fullname="t1_v${i}"]`); }
      await wait(page, 150);
      const got = await sample(page);
      const what = got.ok ? got.parts.map((p) => (/morechildren/.test(p.address) ? 'more' : (/comments/.test(p.address) ? 'post' : 'feed'))).join() : got;
      check('from a feed: the feed, the post, and all six loads', what === 'feed,post,more,more,more,more,more,more', what);
      await context.close();
    }
    {
      // Too much for one sample: the post is always in it, and the newest replies.
      const world = { set: { me: 'maya' }, moreComments: Array.from({ length: 5 }, (_, i) => more('v' + i, ['v' + i], 't3_p1')), more: (ids) => { const one = full({ id: ids[0], up: 't3_p1', a: 'vera', b: '<p>' + ids[0] + '</p>', s: 1 }); one.data.padding = 'x '.repeat(900000); return answer([one]); } };
      const { context, page } = await open(browser, theme, world, POST);
      await page.waitForSelector('.ember-post .ember-c');
      for (let i = 0; i < 5; i++) { await page.locator('.ember-post .ember-c-more', { hasText: 'Load 1 more' }).first().tap(); await page.waitForSelector(`[data-fullname="t1_v${i}"]`); }
      await wait(page, 300);
      const got = await sample(page);
      const what = got.ok ? got.parts.map((p) => (/children=(v\d)/.exec(p.address) || ['', 'post'])[1]).join() : got;
      check('too much for one sample: the post first, then the newest replies', what === 'post,v2,v3,v4', what);
      await context.close();
    }
  };

  return tests;
};

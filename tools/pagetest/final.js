// Page tests for the final patch: Reddit's "log in to use old Reddit" page, the
// jobs the app's unseen page does (who is logged in, your subreddits, forgetting,
// logging out), the safety net, the NSFW switch, changing and deleting what you
// wrote, the inbox's extras and the new message form, the colouring of Reddit's
// login page, and the tidied search page of Reddit's own.
//
//   node tools/pagetest/run.js wall | jobs | net | nsfw | own | mail | loginpage | tidy | viewerfull
//
// run.js hands over its own helpers, so the checks here are counted with the others.
module.exports = ({ check, open, css, notes, themes, script }) => {
  const theme = themes[0];
  const wait = (page, ms) => page.waitForTimeout(ms);
  const gets = (world, re) => world.log.filter((l) => l.startsWith('GET ') && re.test(l));
  const posts = (world, re) => world.log.filter((l) => l.startsWith('POST ') && re.test(l));
  const text = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); return e ? e.innerText : ''; }, sel);
  const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.body.scrollWidth <= window.innerWidth + 1);
  const clearNotes = (page) => page.evaluate(() => { window.__notes.length = 0; });
  /** Asks the unseen page for one job and waits for its answer. */
  async function job(page, id, kind, arg) {
    await page.evaluate(([id, kind, arg]) => window.__ember.job(id, kind, arg), [id, kind, arg || null]);
    await page.waitForFunction((id) => (window.__notes || []).some((n) => n.t === 'job' && n.id === id), id, { timeout: 8000 });
    return (await notes(page, 'job')).find((n) => n.id === id);
  }

  const tests = {};

  // ------------------------------------------------ nobody is logged in
  tests.wall = async (browser) => {
    // a feed's fast page
    let world = { wall: true };
    let { context, page } = await open(browser, theme, world, '/r/test/');
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'who'));
    let who = await notes(page, 'who');
    check('logged out, feed: the app is told', who.length === 1 && who[0].state === 'out', who);
    check('logged out, feed: not handed to Reddit\'s page', (await notes(page, 'noshell')).length === 0, await notes(page, 'noshell'));
    check('logged out, feed: one request, no retries', gets(world, /^GET \/r\/test\//).length === 2, world.log);   // (the bare page, then the one request)
    await context.close();

    // a post, a profile, the inbox
    for (const [name, path] of [['post', '/r/test/comments/p1/title_1/'], ['profile', '/user/alice/'], ['inbox', '/message/inbox/']]) {
      world = { wall: true };
      ({ context, page } = await open(browser, theme, world, path));
      await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'who'), null, { timeout: 8000 }).catch(() => {});
      who = await notes(page, 'who');
      check('logged out, ' + name + ': the app is told', who.length >= 1 && who[0].state === 'out', [who, world.log]);
      check('logged out, ' + name + ': not handed to Reddit\'s page', (await notes(page, 'noshell')).filter((n) => n.auto).length === 0);
      await context.close();
    }

    // one of Reddit's own pages
    world = { wall: true, noShell: /./ };
    ({ context, page } = await open(browser, theme, world, '/r/test/'));
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'who'));
    who = await notes(page, 'who');
    check('logged out, Reddit\'s own page: the app is told', who.length === 1 && who[0].state === 'out', who);
    check('logged out, Reddit\'s own page: nothing asked of Reddit for it', world.log.length === 1, world.log);
    await context.close();

    // a page that only looks like a login page: Reddit is asked
    world = { noShell: /./, noShellHtml: '<!DOCTYPE html><html><body><form action="/login"><input type="password"></form></body></html>', loggedOut: true };
    ({ context, page } = await open(browser, theme, world, '/r/test/'));
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'who'), null, { timeout: 8000 }).catch(() => {});
    who = await notes(page, 'who');
    check('a login form with no words: Reddit is asked, then the app is told', who.length === 1 && who[0].state === 'out' && gets(world, /^GET \/api\/me\.json/).length === 1, [who, world.log]);
    await context.close();

    // logged in: silence
    world = {};
    ({ context, page } = await open(browser, theme, world, '/r/test/'));
    await page.waitForSelector('.ember-card');
    await wait(page, 300);
    check('logged in: nothing said about logging out', (await notes(page, 'who')).length === 0 && gets(world, /me\.json/).length === 0);
    await context.close();
  };

  // ------------------------------------------ the unseen page and its jobs
  tests.jobs = async (browser) => {
    let world = {};
    let { context, page } = await open(browser, theme, world, '/ember-worker');
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'worker'));
    await wait(page, 200);
    check('unseen page: says it is ready and asks Reddit nothing', world.log.length === 1 && (await notes(page, 'worker')).length === 1, world.log);
    check('unseen page: draws nothing', await page.evaluate(() => document.body.children.length === 0 || !document.querySelector('#siteTable, .ember-card')));

    let answer = await job(page, 1, 'who');
    check('who: logged in, by name, one request', answer.ok === true && answer.state === 'in' && answer.name === 'me' && gets(world, /me\.json/).length === 1 && world.log.length === 2, [answer, world.log]);

    // your subreddits
    world.subsPages = 2;
    answer = await job(page, 2, 'subs', { what: 'list', after: '' });
    check('subs: first hundred', answer.ok === true && answer.status === 200 && answer.names.join(',') === 'cats,Dogs,news' && answer.after === 't5_abc', answer);
    check('subs: icons, the newer one preferred', answer.icons.cats === 'https://example.com/icons/cats.png' && answer.icons.Dogs === 'https://example.com/icons/dogs-new.png' && !('news' in answer.icons), answer.icons);
    check('subs: asked a hundred at a time', /limit=100/.test(world.subsAsked[0]) && !/after=/.test(world.subsAsked[0]), world.subsAsked);
    answer = await job(page, 3, 'subs', { what: 'list', after: 't5_abc' });
    check('subs: next hundred from where the first ended', answer.ok === true && /after=t5_abc/.test(world.subsAsked[1]) && answer.names.join(',') === 'zebras,cats' && answer.after === '', [answer, world.subsAsked]);
    check('subs: one request per step', world.subsAsked.length === 2);
    answer = await job(page, 4, 'subs', { what: 'multis' });
    check('subs: multireddits, bad ones left out', answer.ok === true && answer.multis.length === 1 && answer.multis[0].path === '/user/alice/m/news/' && answer.multis[0].name === 'News', answer);
    answer = await job(page, 5, 'subs', { what: 'page', address: '' });
    check('subs: Reddit\'s own page gives the names', answer.ok === true && answer.names.join(',') === 'cats,birds' && answer.next === '', answer);

    // nothing joined
    world.subsNone = true;
    answer = await job(page, 6, 'subs', { what: 'list', after: '' });
    check('subs: an account with none is an answer, not a failure', answer.ok === true && answer.names.length === 0 && answer.after === '', answer);
    world.subsNone = false;

    // failures, each told apart
    world.subsStatus = 429;
    await clearNotes(page);
    answer = await job(page, 7, 'subs', { what: 'list', after: '' });
    check('subs: too many requests', answer.ok === false && answer.problem === 'slow' && answer.status === 429 && (await notes(page, 'slow')).length === 1, [answer, await notes(page, 'slow')]);
    world.subsStatus = 403;
    answer = await job(page, 8, 'subs', { what: 'list', after: '' });
    check('subs: refused', answer.ok === false && answer.problem === 'refused' && answer.status === 403, answer);
    world.subsStatus = 500;
    answer = await job(page, 9, 'subs', { what: 'list', after: '' });
    check('subs: Reddit\'s own error counts as the network', answer.ok === false && answer.problem === 'network', answer);
    world.subsStatus = 0;
    world.subsJunk = true;
    answer = await job(page, 10, 'subs', { what: 'list', after: '' });
    check('subs: an unreadable answer', answer.ok === false && answer.problem === 'shape', answer);
    world.subsJunk = false;
    world.wall = true;
    answer = await job(page, 11, 'subs', { what: 'list', after: '' });
    check('subs: the login page', answer.ok === false && answer.problem === 'out', answer);
    answer = await job(page, 12, 'who');
    check('who: nobody', answer.state === 'out' && answer.name === '', answer);
    world.wall = false;
    world.meStatus = 500;
    world.feedStatus = 500;
    answer = await job(page, 13, 'who');
    check('who: no clear answer is not "logged out"', answer.ok === false && answer.state === 'unknown', answer);
    world.meStatus = 0;
    world.feedStatus = 0;
    answer = await job(page, 14, 'nonsense');
    check('an unknown job is answered too', answer.ok === false && answer.problem === 'unknown job', answer);

    // logging out
    const before = world.log.length;
    answer = await job(page, 15, 'logout');
    check('logout: sent with the key, and counted as done', answer.ok === true && world.loggedOutWith && world.loggedOutWith.uh && posts(world, /^POST \/logout/).length === 1, [answer, world.loggedOutWith, world.log.slice(before)]);
    await context.close();

    // forgetting what was kept for an account
    world = {};
    ({ context, page } = await open(browser, theme, world, '/r/test/'));
    await page.waitForSelector('.ember-card');
    await wait(page, 400);
    const kept = await page.evaluate(async () => (await caches.keys()).length);
    await page.evaluate(() => { localStorage.setItem('ember-me', 'me'); });
    await context.newPage().then(async (helper) => {
      await helper.goto('https://old.reddit.com/ember-worker');
      await helper.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'worker'));
      const gen = await helper.evaluate(() => localStorage.getItem('ember-gen'));
      const done = await job(helper, 1, 'wipe');
      const left = await helper.evaluate(async () => {
        let entries = 0;
        for (const name of await caches.keys()) entries += (await (await caches.open(name)).keys()).length;
        return { entries, me: localStorage.getItem('ember-me'), uh: localStorage.getItem('ember-uh'), gen: localStorage.getItem('ember-gen') };
      });
      check('wipe: answered', done.ok === true, done);
      check('wipe: saved pages gone', left.entries === 0, [kept, left]);
      check('wipe: the account\'s name and key gone', left.me === null && left.uh === null, left);
      check('wipe: older saved feeds can never come back', Number(left.gen) === Number(gen || 0) + 1, [gen, left.gen]);
    });
    await context.close();
  };

  // ------------------------------------------------------ the safety net
  tests.net = async (browser) => {
    // a feed that makes no sense
    let world = { feedJunk: true };
    let { context, page } = await open(browser, theme, world, '/r/test/');
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'noshell'), null, { timeout: 8000 }).catch(() => {});
    let said = (await notes(page, 'noshell'));
    check('feed nobody can read: handed over, with what and why', said.length === 1 && said[0].auto === true && said[0].kind === 'feed' && said[0].path === '/r/test/' && said[0].stay === false && typeof said[0].why === 'string' && said[0].why.length > 3, said);
    check('feed nobody can read: asked once', gets(world, /^GET \/r\/test\//).length === 2, world.log);   // (the bare page, then the one request)
    check('feed nobody can read: not taken for a logout', (await notes(page, 'who')).length === 0);
    await context.close();

    // a post
    world = { postJunk: true };
    ({ context, page } = await open(browser, theme, world, '/r/test/comments/p1/title_1/'));
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'noshell'), null, { timeout: 8000 }).catch(() => {});
    said = await notes(page, 'noshell');
    check('post nobody can read: handed over', said.length === 1 && said[0].auto === true && said[0].kind === 'post' && said[0].path === '/r/test/comments/p1/title_1/', said);
    await context.close();

    // a profile and the inbox that Reddit refuses as data
    world = { listStatus: 400 };
    ({ context, page } = await open(browser, theme, world, '/user/alice/'));
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'noshell'), null, { timeout: 8000 }).catch(() => {});
    said = await notes(page, 'noshell');
    check('profile Reddit refuses: handed over with the code', said.length === 1 && said[0].kind === 'profile' && said[0].code === 400, said);
    await context.close();
    world = { inboxStatus: 403 };
    ({ context, page } = await open(browser, theme, world, '/message/inbox/'));
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'noshell'), null, { timeout: 8000 }).catch(() => {});
    said = await notes(page, 'noshell');
    check('inbox Reddit refuses: Reddit is asked who is logged in first, then it is handed over', said.length === 1 && said[0].kind === 'inbox' && said[0].code === 403 && gets(world, /me\.json/).length === 1, [said, world.log]);
    await context.close();

    // search results that are not a search page
    world = { searchJunk: true };
    ({ context, page } = await open(browser, theme, world, '/search?q=cats'));
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'noshell'), null, { timeout: 8000 }).catch(() => {});
    said = await notes(page, 'noshell');
    check('search nobody can read: handed over', said.length === 1 && said[0].kind === 'search' && said[0].auto === true, said);
    await context.close();

    // what is NOT handed over: the connection, Reddit's own errors, too many requests, things that are not there
    for (const [name, w, path] of [
      ['Reddit\'s own error', { feedStatus: 503 }, '/r/test/'],
      ['too many requests', { feedStatus: 429 }, '/r/test/'],
      ['a missing person', {}, '/user/nobody/'],
      ['Reddit\'s error on a post', { postStatus: 500 }, '/r/test/comments/p1/title_1/']
    ]) {
      world = w;
      ({ context, page } = await open(browser, theme, world, path));
      await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'fed'), null, { timeout: 8000 }).catch(() => {});
      await wait(page, 500);
      check('not handed over: ' + name, (await notes(page, 'noshell')).length === 0, await notes(page, 'noshell'));
      await context.close();
    }

    // the note on Reddit's own page, and kinds the app has switched over
    world = { noShell: /./ };
    ({ context, page } = await open(browser, theme, world, '/r/test/'));
    await page.waitForSelector('.ember-card');
    const told = await page.evaluate(() => window.__ember.fellBack());
    await page.waitForSelector('#ember-fellback');
    check('the note on Reddit\'s page', told === 'ok' && (await text(page, '#ember-fellback')) === 'Showing Reddit\'s page');
    check('the note: once only', (await page.evaluate(() => window.__ember.fellBack())) === 'no' && await page.locator('#ember-fellback').count() === 1);
    check('the note: out of the way of taps', (await css(page, '#ember-fellback', 'pointerEvents')) === 'none');
    await context.close();

    // posts shown as Reddit's pages: a tap on a card loads the page instead of drawing over the feed
    world = { set: { off: ['post'] } };
    ({ context, page } = await open(browser, theme, world, '/r/test/'));
    await page.waitForSelector('.ember-card');
    await Promise.all([page.waitForURL('**/comments/p1/**'), page.locator('.ember-card .ember-title').first().tap()]);
    await wait(page, 300);
    check('posts switched over: a card tap is a page load, not a post drawn over the feed', world.log.filter((l) => /^GET \/r\/test\/comments\/p1\/title_1\/(\?|$)/.test(l)).length === 1, world.log);
    await context.close();
  };

  // ------------------------------------------------------ NSFW thumbnails
  tests.nsfw = async (browser) => {
    const extra = (i) => (i === 1 ? { over_18: true, thumbnail: 'https://example.com/t1.jpg', url: 'https://i.redd.it/one.jpg', domain: 'i.redd.it' }
      : i === 2 ? { spoiler: true, thumbnail: 'https://example.com/t2.jpg', url: 'https://i.redd.it/two.jpg', domain: 'i.redd.it' }
        : { thumbnail: 'https://example.com/t3.jpg', url: 'https://i.redd.it/three.jpg', domain: 'i.redd.it' });
    const blur = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).filter : 'missing'; }, sel);

    // off by default
    let world = { postExtra: extra };
    let { context, page } = await open(browser, theme, world, '/user/alice/submitted/');
    await page.waitForSelector('.ember-card .ember-thumb img');
    check('by default: NSFW thumbnail is not blurred', (await blur(page, '.ember-thumb[data-nsfw] img')) === 'none', await blur(page, '.ember-thumb[data-nsfw] img'));
    check('by default: the NSFW label is there', await page.locator('.ember-card .ember-nsfw').count() === 1);
    check('a spoiler stays blurred whatever the switch says', /blur/.test(await blur(page, '.ember-thumb[data-spoiler] img')));
    check('an ordinary thumbnail is not blurred', (await blur(page, '.ember-thumb:not([data-nsfw]):not([data-spoiler]) img')) === 'none');

    // switched on while the page is open: no reload
    const before = world.log.length;
    await page.evaluate(() => window.__ember.setOptions({ blurNsfw: true, me: '', off: [] }));
    check('switched on: blurred at once', /blur/.test(await blur(page, '.ember-thumb[data-nsfw] img')));
    check('switched on: the label stays', await page.locator('.ember-card .ember-nsfw').count() === 1);
    check('switched on: nothing loaded again', world.log.length === before);
    // a tap opens the viewer (the app shows the picture unblurred); the thumbnail is still blurred afterwards
    await clearNotes(page);
    await page.locator('.ember-thumb[data-nsfw]').first().tap();
    await wait(page, 200);
    const view = await notes(page, 'view');
    check('blurred thumbnail: one tap opens the viewer', view.filter((n) => n.state === 'open').length === 1 && view.some((n) => n.state === 'pictures'), view);
    check('blurred thumbnail: blurred again behind the viewer', /blur/.test(await blur(page, '.ember-thumb[data-nsfw] img')));
    await clearNotes(page);
    await page.locator('.ember-thumb[data-spoiler]').first().tap();
    await wait(page, 200);
    check('spoiler: one tap opens the viewer too', (await notes(page, 'view')).filter((n) => n.state === 'open').length === 1, await notes(page, 'view'));
    await page.evaluate(() => window.__ember.setOptions({ blurNsfw: false, me: '', off: [] }));
    check('switched off again: clear at once', (await blur(page, '.ember-thumb[data-nsfw] img')) === 'none');
    await context.close();

    // switched on before the page starts, and on the post's own card
    world = { postExtra: extra, set: { blurNsfw: true, me: '', off: [] } };
    ({ context, page } = await open(browser, theme, world, '/user/alice/submitted/'));
    await page.waitForSelector('.ember-card .ember-thumb img');
    check('on from the start: blurred', /blur/.test(await blur(page, '.ember-thumb[data-nsfw] img')));
    check('on from the start: the page is marked', await page.evaluate(() => document.documentElement.classList.contains('ember-blur-nsfw')));
    await page.locator('.ember-card .ember-title').first().tap();
    await page.waitForSelector('.ember-post-over');
    await wait(page, 300);
    const onPost = await page.locator('.ember-post-over .ember-thumb[data-nsfw] img').count();
    check('post card: its thumbnail is blurred too', onPost === 0 || /blur/.test(await blur(page, '.ember-post-over .ember-thumb[data-nsfw] img')), onPost);
    await context.close();
  };

  // --------------------------------- changing and deleting what you wrote
  tests.own = async (browser) => {
    const post = '/r/test/comments/p1/title_1/';
    // somebody else's: nothing offered
    let world = { set: { me: 'zed' } };
    let { context, page } = await open(browser, theme, world, post);
    await page.waitForSelector('.ember-c');
    check('not yours: no Edit or Delete anywhere', await page.locator('button.ember-own').count() === 0);
    await context.close();

    // your comment (c3, written by alice, has no replies)
    world = { set: { me: 'Alice' } };
    ({ context, page } = await open(browser, theme, world, post));
    await page.waitForSelector('.ember-c');
    const mine = page.locator('.ember-c', { has: page.locator(':scope > .ember-c-head .ember-c-author', { hasText: /^alice$/ }) }).last();
    const buttons = mine.locator(':scope > .ember-c-bar .ember-own, :scope > * > .ember-own');
    check('your comment: Edit and Delete', (await buttons.allTextContents()).join('|') === 'Edit|Delete', await buttons.allTextContents());
    check('your post: Edit and Delete', (await page.locator('.ember-own-row .ember-own').allTextContents()).join('|') === 'Edit|Delete', await page.locator('.ember-own-row .ember-own').allTextContents());
    check('others\' comments: none', await page.locator('.ember-c .ember-own').count() === 2, await page.locator('.ember-c .ember-own').count());

    // Edit, then Cancel: nothing sent, the words are back
    await buttons.first().tap();
    await page.waitForSelector('.ember-editor-own textarea');
    check('edit: the words as typed are fetched once', (world.infoAsked || []).join() === 't1_c3', world.infoAsked);
    check('edit: the box holds them', (await page.locator('.ember-editor-own textarea').inputValue()) === 'The words as **typed**.');
    check('edit: Save and Cancel', (await page.locator('.ember-editor-own button').allTextContents()).join('|') === 'Cancel|Save');
    await page.locator('.ember-editor-own .ember-editor-cancel').tap();
    check('cancel: box gone, nothing sent', await page.locator('.ember-editor-own').count() === 0 && !world.edits);
    check('cancel: the comment is as it was', /Nested reply by the poster/.test(await mine.locator(':scope > .ember-c-body').innerText()));

    // Edit and Save, with Reddit slow to answer: nothing changes until it has
    await buttons.first().tap();
    await page.waitForSelector('.ember-editor-own textarea');
    await page.locator('.ember-editor-own textarea').fill('My new words.');
    let release;
    const held = new Promise((r) => { release = r; });
    await context.route('https://old.reddit.com/api/editusertext', async (route) => { await held; route.fallback(); });
    await page.locator('.ember-editor-own .ember-editor-post').tap();
    await wait(page, 300);
    check('save: waits for Reddit', (await page.locator('.ember-editor-own .ember-editor-post').textContent()) === 'Saving…' && !/My new words/.test(await mine.innerText().catch(() => '')) || await page.locator('.ember-editor-own').count() === 1);
    release();
    await page.waitForFunction(() => !document.querySelector('.ember-editor-own'));
    check('save: sent as Reddit wants it', world.edits.length === 1 && world.edits[0].thing_id === 't1_c3' && world.edits[0].text === 'My new words.' && world.edits[0].uh === 'hash123', world.edits);
    check('save: shows what Reddit sent back', /My new words\. \(as Reddit shows it\)/.test(await mine.locator(':scope > .ember-c-body').innerText()), await mine.locator(':scope > .ember-c-body').innerText());
    check('save: marked as edited', /edited/.test(await mine.locator(':scope > .ember-c-head').innerText()), await mine.locator(':scope > .ember-c-head').innerText());
    await context.unroute('https://old.reddit.com/api/editusertext');

    // Reddit says no: the box stays with the words in it
    world.editStatus = 500;
    await buttons.first().tap();
    await page.waitForSelector('.ember-editor-own textarea');
    await page.locator('.ember-editor-own textarea').fill('Words that will not save.');
    await page.locator('.ember-editor-own .ember-editor-post').tap();
    await wait(page, 500);
    check('save refused: box and words stay', await page.locator('.ember-editor-own').count() === 1 && (await page.locator('.ember-editor-own textarea').inputValue()) === 'Words that will not save.');
    check('save refused: the comment is unchanged', /as Reddit shows it/.test(await mine.locator(':scope > .ember-c-body').innerText()));
    await page.locator('.ember-editor-own .ember-editor-cancel').tap();
    world.editStatus = 0;

    // Delete asks first
    const count = await page.locator('.ember-c').count();
    await buttons.nth(1).tap();
    await page.waitForSelector('.ember-sheet-row');
    check('delete: asks first', /Delete this comment\?/.test(await text(page, 'body')) && (await page.locator('.ember-sheet-row').allTextContents()).join('|') === 'Delete|Cancel', await page.locator('.ember-sheet-row').allTextContents());
    await page.locator('.ember-sheet-row', { hasText: 'Cancel' }).tap();
    await wait(page, 300);
    check('delete, cancelled: nothing sent, comment still there', !world.dels && await page.locator('.ember-c').count() === count);
    await buttons.nth(1).tap();
    await page.waitForSelector('.ember-sheet-row');
    world.delStatus = 500;
    await page.locator('.ember-sheet-danger').tap();
    await wait(page, 500);
    check('delete refused: comment still there', world.dels.length === 1 && await page.locator('.ember-c').count() === count);
    world.delStatus = 0;
    await page.locator('.ember-sheet-danger').tap();
    await page.waitForFunction((n) => document.querySelectorAll('.ember-c').length === n - 1, count);
    check('delete: sent with the comment\'s name', world.dels.length === 2 && world.dels[1].id === 't1_c3' && world.dels[1].uh === 'hash123', world.dels);

    // your written post: edit its text
    await page.locator('.ember-own-row .ember-own', { hasText: 'Edit' }).tap();
    await page.waitForSelector('.ember-own-row ~ .ember-editor-own textarea, .ember-editor-own textarea');
    check('post edit: the text as typed', (await page.locator('.ember-editor-own textarea').inputValue()) === 'The post as *typed*.');
    await page.locator('.ember-editor-own textarea').fill('A better post.');
    await page.locator('.ember-editor-own .ember-editor-post').tap();
    await page.waitForFunction(() => !document.querySelector('.ember-editor-own'));
    check('post edit: sent', world.edits[world.edits.length - 1].thing_id === 't3_p1' && world.edits[world.edits.length - 1].text === 'A better post.', world.edits);
    check('post edit: shown as Reddit sent it back', /A better post\. \(as Reddit shows it\)/.test(await text(page, '.ember-post, body')), (await text(page, 'body')).slice(0, 300));
    await context.close();

    // a comment of yours with replies under it: they stay
    world = { set: { me: 'carol' } };
    ({ context, page } = await open(browser, theme, world, post));
    await page.waitForSelector('.ember-c');
    const top = page.locator('.ember-c', { has: page.locator(':scope > .ember-c-head .ember-c-author', { hasText: /^carol$/ }) }).first();
    await top.locator('.ember-own', { hasText: 'Delete' }).first().tap();
    await page.waitForSelector('.ember-sheet-danger');
    await page.locator('.ember-sheet-danger').tap();
    await page.waitForSelector('.ember-c-gone');
    check('delete with replies: says deleted, replies stay', /\[deleted\]/.test(await text(page, '.ember-c-gone')) && /A reply\./.test(await text(page, '.ember-c-gone')) && world.dels[0].id === 't1_c1', await text(page, '.ember-c-gone'));
    await context.close();
  };

  // -------------------------------------------- the inbox, and a new message
  tests.mail = async (browser) => {
    let world = {};
    let { context, page } = await open(browser, theme, world, '/message/inbox/');
    await page.waitForSelector('.ember-pc');
    await wait(page, 300);
    check('inbox: asked in the way that marks it read, as Reddit\'s page does', /mark=true/.test(gets(world, /inbox\.json/)[0] || ''), gets(world, /\.json/));
    check('inbox: unread things stand out', await page.locator('#siteTable > .ember-unread').count() === 2, await page.locator('#siteTable > .ember-unread').count());
    check('inbox: the rest do not', await page.locator('#siteTable > .ember-pc:not(.ember-unread)').count() === 2);
    const bar = (await css(page, '#siteTable > .ember-unread', 'borderLeftColor')) || (await css(page, '#siteTable > .ember-unread', 'boxShadow'));
    check('inbox: unread has a mark of its own', (await css(page, '#siteTable > .ember-unread', 'borderLeftWidth')) !== (await css(page, '#siteTable > .ember-pc:not(.ember-unread)', 'borderLeftWidth')) || (await css(page, '#siteTable > .ember-unread', 'boxShadow')) !== (await css(page, '#siteTable > .ember-pc:not(.ember-unread)', 'boxShadow')) || (await css(page, '#siteTable > .ember-unread', 'backgroundColor')) !== (await css(page, '#siteTable > .ember-pc:not(.ember-unread)', 'backgroundColor')), bar);
    check('inbox: Mark all as read is offered', (await page.locator('.ember-readall').textContent()) === 'Mark all as read');
    await clearNotes(page);
    await page.locator('.ember-readall').tap();
    await page.waitForFunction(() => !document.querySelector('.ember-unread'));
    check('mark all: asked of Reddit once, with the key', world.readAll === 1 && posts(world, /read_all_messages/).length === 1, world.log.slice(-3));
    check('mark all: the marks go, the messages stay', await page.locator('#siteTable > .ember-pc').count() === 4 && await page.locator('#siteTable .ember-new').count() === 0);
    check('mark all: the app\'s orange dot goes', (await notes(page, 'mail')).some((n) => n.unread === false), await notes(page, 'mail'));
    check('inbox: fits the screen', await fits(page));
    await context.close();

    // Reddit refuses: nothing changes
    world = { readAllStatus: 500 };
    ({ context, page } = await open(browser, theme, world, '/message/unread/'));
    await page.waitForSelector('.ember-pc');
    await page.locator('.ember-readall').tap();
    await wait(page, 500);
    check('mark all refused: the marks stay', await page.locator('#siteTable > .ember-unread').count() === 2);
    await context.close();
    // not offered where nothing can be unread
    world = {};
    ({ context, page } = await open(browser, theme, world, '/message/sent/'));
    await page.waitForSelector('.ember-pc');
    check('sent: no Mark all as read', await page.locator('.ember-readall').count() === 0);
    await context.close();

    // a new message
    world = {};
    ({ context, page } = await open(browser, theme, world, '/message/compose/?to=erin'));
    await page.waitForSelector('.ember-compose-form');
    await wait(page, 200);
    check('new message: nothing asked of Reddit to show the form', world.log.length === 1, world.log);
    check('new message: addressed', (await page.locator('.ember-compose-to').inputValue()) === 'erin');
    check('new message: the inbox tabs lead back', (await page.locator('#header .tabmenu li').allTextContents()).join('|') === 'All|Unread|Messages|Comment replies|Post replies|Mentions|Sent');
    check('new message: fits the screen', await fits(page));
    check('new message: the app is told it has loaded', (await notes(page, 'fed')).some((n) => n.ok === true));
    await page.locator('.ember-submit-post').tap();
    await wait(page, 300);
    check('new message: nothing sent while it is empty', !world.composed, world.composed);
    await page.locator('.ember-compose-subject').fill('Friday');
    await page.locator('.ember-compose-text').fill('Are you coming?');
    await wait(page, 700);
    check('new message: a pull must not wipe it', (await notes(page, 'nopull')).some((n) => n.on === true), await notes(page, 'nopull'));
    // kept if the page is loaded again
    await page.reload();
    await page.waitForSelector('.ember-compose-form');
    check('new message: the draft is kept', (await page.locator('.ember-compose-subject').inputValue()) === 'Friday' && (await page.locator('.ember-compose-text').inputValue()) === 'Are you coming?');
    world.composeError = 'that user doesn\'t exist';
    await page.locator('.ember-submit-post').tap();
    await wait(page, 500);
    check('new message: Reddit\'s refusal is shown, the words stay', world.composed.length === 1 && /doesn.t exist/.test(await text(page, '.ember-compose-form')) && (await page.locator('.ember-compose-text').inputValue()) === 'Are you coming?', await text(page, '.ember-compose-form'));
    world.composeError = null;
    await page.locator('.ember-submit-post').tap();
    await page.waitForFunction(() => /Message sent/.test(document.body.innerText), null, { timeout: 5000 }).catch(() => {});
    const sent = world.composed[world.composed.length - 1];
    check('new message: sent as Reddit wants it', world.composed.length === 2 && sent.to === 'erin' && sent.subject === 'Friday' && sent.text === 'Are you coming?' && sent.uh === 'hash123', world.composed);
    check('new message: says it was sent', /Message sent/.test(await text(page, 'body')) && /erin/.test(await text(page, '.ember-compose-form')), (await text(page, 'body')).slice(0, 200));
    check('new message: the draft is gone', await page.evaluate(() => !sessionStorage.getItem('ember-draft-message')));
    await context.close();

    // Reddit's own form on request
    world = {};
    ({ context, page } = await open(browser, theme, world, '/message/compose/'));
    await page.waitForSelector('.ember-compose-form');
    await page.locator('.ember-submit-own').tap();
    await wait(page, 200);
    const own = await notes(page, 'noshell');
    check('new message: "Use Reddit\'s own form" asks the app for it', own.length === 1 && !own[0].auto && own[0].path === '/message/compose/', own);
    await context.close();
  };

  // ------------------------------------------- Reddit's login page, coloured
  tests.loginpage = async (browser) => {
    const html = `<!DOCTYPE html><html class="theme-light"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>
      body { background: #fff; color: #111; margin: 0; font-family: sans-serif; }
      a { color: #0045ac; }
      .wide { width: 900px; height: 4px; }
    </style></head><body><div class="wide"></div><h1>Log In</h1>
    <auth-box></auth-box>
    <p>By continuing you agree to our <a id="terms" href="https://www.redditinc.com/policies">User Agreement</a>.</p>
    <script>
      customElements.define('auth-box', class extends HTMLElement {
        connectedCallback() {
          const root = this.attachShadow({ mode: 'open' });
          root.innerHTML = '<style>input{background:#f6f8f9;color:#111;border:1px solid #ccc}button{background:#eee;color:#111;border:0}.go{background:#d93900;color:#fff}a{color:#0045ac}</style>' +
            '<button id="google" type="button">Continue with Google</button><button id="apple" type="button">Continue with Apple</button>' +
            '<button id="phone" type="button">Continue With Phone Number</button><button id="link" type="button">Email me a one-time link</button>' +
            '<form><input id="user" type="text" placeholder="Email or username"><input id="pass" type="password" placeholder="Password">' +
            '<a id="forgot" href="/password">Forgot password?</a><button id="go" class="go" type="submit">Log In</button></form>';
        }
      });
    </script></body></html>`;
    for (const which of [themes[0], themes.find((t) => t.light) || themes[1]]) {
      const context = await browser.newContext({ viewport: { width: 412, height: 880 }, hasTouch: true, isMobile: true });
      await context.route('https://www.reddit.com/**', (route) => route.fulfill({ contentType: 'text/html', body: html }));
      await context.addInitScript('window.__loginNotes = []; window.EmberLogin = { postMessage: function (m) { window.__loginNotes.push(JSON.parse(m)); } }; window.__emberLoginView = true;');
      await context.addInitScript(script(which));
      const page = await context.newPage();
      let errors = 0;
      page.on('pageerror', (e) => { errors++; console.log('PAGE ERROR  ' + e.message); });
      await page.goto('https://www.reddit.com/login/');
      await page.waitForTimeout(1200);
      const name = 'login page (' + which.id + '): ';
      const v = which.vars;
      const rgb = (c) => page.evaluate((c) => { const s = document.createElement('span'); s.style.color = c; document.body.appendChild(s); const out = getComputedStyle(s).color; s.remove(); return out; }, c);
      const inside = (id, prop) => page.evaluate(([id, prop]) => { const e = document.querySelector('auth-box').shadowRoot.getElementById(id); return e ? getComputedStyle(e)[prop] : null; }, [id, prop]);
      check(name + 'no errors', errors === 0);
      check(name + 'the page takes the theme\'s background', (await css(page, 'body', 'backgroundColor')) === await rgb(v['--bg']), await css(page, 'body', 'backgroundColor'));
      check(name + 'and its text colour', (await css(page, 'h1', 'color')) === await rgb(v['--text']), await css(page, 'h1', 'color'));
      check(name + 'links in the accent', (await css(page, '#terms', 'color')) === await rgb(v['--accent']) && (await inside('forgot', 'color')) === await rgb(v['--accent']), [await css(page, '#terms', 'color'), await inside('forgot', 'color')]);
      check(name + 'fields inside Reddit\'s closed boxes', (await inside('user', 'backgroundColor')) === await rgb(v['--raised']) && (await inside('pass', 'color')) === await rgb(v['--text']), [await inside('user', 'backgroundColor'), await inside('pass', 'color')]);
      check(name + 'the Log In button in the accent', (await inside('go', 'backgroundColor')) === await rgb(v['--accent']), await inside('go', 'backgroundColor'));
      check(name + 'other buttons in the theme too', (await inside('phone', 'backgroundColor')) === await rgb(v['--raised']) && (await inside('phone', 'color')) === await rgb(v['--text']), [await inside('phone', 'backgroundColor'), await inside('phone', 'color')]);
      check(name + 'Google and Apple are hidden', (await inside('google', 'display')) === 'none' && (await inside('apple', 'display')) === 'none', [await inside('google', 'display'), await inside('apple', 'display')]);
      check(name + 'the one-time email link is hidden', (await inside('link', 'display')) === 'none', await inside('link', 'display'));
      check(name + 'phone number and password stay', (await inside('phone', 'display')) !== 'none' && (await inside('pass', 'display')) !== 'none' && (await inside('go', 'display')) !== 'none');
      check(name + 'no sideways scrolling', await page.evaluate(() => { window.scrollTo(500, 0); return window.scrollX === 0; }));
      // what is typed is never looked at: nothing typed appears in anything the page says to the app
      await page.evaluate(() => { const root = document.querySelector('auth-box').shadowRoot; root.getElementById('user').value = 'someone'; root.getElementById('pass').value = 'hunter2secret'; root.getElementById('pass').dispatchEvent(new Event('input', { bubbles: true })); });
      await page.waitForTimeout(600);
      const saidAll = JSON.stringify(await page.evaluate(() => window.__loginNotes));
      check(name + 'nothing that was typed is passed on', !/hunter2secret|someone/.test(saidAll), saidAll.slice(0, 300));
      check(name + 'what was typed is left alone', await page.evaluate(() => document.querySelector('auth-box').shadowRoot.getElementById('pass').value === 'hunter2secret'));
      // a change of theme while the page is open
      const other = themes.find((t) => t.id !== which.id && !t.light);
      await page.evaluate((t) => { window.__emberTheme = t; window.__emberOther(t); }, other);
      await page.waitForTimeout(500);
      check(name + 'follows a change of theme', (await css(page, 'body', 'backgroundColor')) === await rgb(other.vars['--bg']) && (await inside('go', 'backgroundColor')) === await rgb(other.vars['--accent']), [await css(page, 'body', 'backgroundColor'), await inside('go', 'backgroundColor')]);
      await context.close();
    }

    // In the login screen, a page of old Reddit that says "logged in" tells the app, and nothing else runs there.
    const context = await browser.newContext({ viewport: { width: 412, height: 880 } });
    const asked = [];
    await context.route('https://old.reddit.com/**', (route) => { asked.push(route.request().url()); return route.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html><html><body class="loggedin"><div id="header-bottom-right"><span class="user"><a href="/user/me">me</a></span></div><div id="siteTable"></div></body></html>' }); });
    await context.addInitScript('window.__loginNotes = []; window.EmberLogin = { postMessage: function (m) { window.__loginNotes.push(JSON.parse(m)); } }; window.__emberLoginView = true;');
    await context.addInitScript(script(theme));
    const page = await context.newPage();
    await page.goto('https://old.reddit.com/');
    await page.waitForFunction(() => window.__loginNotes.some((n) => n.t === 'loggedin'), null, { timeout: 5000 }).catch(() => {});
    check('login screen, old Reddit logged in: the app is told', (await page.evaluate(() => window.__loginNotes)).some((n) => n.t === 'loggedin'), await page.evaluate(() => window.__loginNotes));
    check('login screen: the rest of ember.js does not run there', await page.evaluate(() => !window.__ember) && asked.length === 1, asked);
    await context.close();
  };

  // ------------------- the picture the viewer fetches when you zoom in
  // Each picture handed to the viewer comes as { src, full }: src is a lighter copy
  // shown first, full the untouched original. full must never be a lighter copy.
  //   node tools/pagetest/run.js viewerfull
  tests.viewerfull = async (browser) => {
    const pictures = async (page, nth) => {
      await clearNotes(page);
      await page.locator('.ember-thumb').nth(nth).tap();
      await wait(page, 250);
      const view = (await notes(page, 'view')).find((n) => n.state === 'pictures');
      return view ? view.items : null;
    };

    // cards drawn from the page: links straight to a picture file
    let world = { feedSize: 3, links: { 1: 'http://i.redd.it/oldlink1.jpg', 2: 'https://i.redd.it/newlink2.png', 3: 'http://example.org/pic3.jpg' } };
    let { context, page } = await open(browser, theme, world, '/r/test/');
    await page.waitForSelector('.ember-card .ember-thumb');
    let items = await pictures(page, 0);
    check('an old http:// link to i.redd.it: the original is fetched over https', items && items.length === 1 && items[0].full === 'https://i.redd.it/oldlink1.jpg' && items[0].src === 'https://i.redd.it/oldlink1.jpg', items);
    items = await pictures(page, 1);
    check('an https link to i.redd.it: the original, exactly as given', items && items[0].full === 'https://i.redd.it/newlink2.png', items);
    await context.close();

    // posts drawn from Reddit's data (a person's posts): Reddit's list of sizes
    const preview = (name) => ({
      images: [{
        source: { url: 'https://preview.redd.it/' + name + '.jpg?width=4000&format=pjpg&auto=webp&s=orig', width: 4000, height: 3000 },
        resolutions: [
          { url: 'https://preview.redd.it/' + name + '.jpg?width=640&format=pjpg&auto=webp&s=small', width: 640, height: 480 },
          { url: 'https://preview.redd.it/' + name + '.jpg?width=1080&format=pjpg&auto=webp&s=phone', width: 1080, height: 810 }
        ]
      }]
    });
    const extra = (i) => (i === 1 ? { url: 'http://i.redd.it/aaa111.jpg', domain: 'i.redd.it', thumbnail: 'https://example.com/t1.jpg', preview: preview('aaa111') }
      : i === 2 ? { url: 'http://example.org/photo.jpg', domain: 'example.org', thumbnail: 'https://example.com/t2.jpg', preview: preview('bbb222') }
        : {
          url: 'https://www.reddit.com/gallery/ccc333', domain: 'reddit.com', thumbnail: 'https://example.com/t3.jpg', is_gallery: true,
          gallery_data: { items: [{ media_id: 'Gal1x' }, { media_id: 'Gal2y' }] },
          media_metadata: {
            Gal1x: { status: 'valid', m: 'image/jpg', s: { u: 'https://preview.redd.it/Gal1x.jpg?width=3000&s=o1', x: 3000, y: 2000 }, p: [{ u: 'https://preview.redd.it/Gal1x.jpg?width=1080&s=p1', x: 1080, y: 720 }] },
            Gal2y: { status: 'valid', m: 'image/png', s: { u: 'https://preview.redd.it/Gal2y.png?width=800&s=o2', x: 800, y: 600 }, p: [{ u: 'https://preview.redd.it/Gal2y.png?width=640&s=p2', x: 640, y: 480 }] }
          }
        });
    world = { postExtra: extra };
    ({ context, page } = await open(browser, theme, world, '/user/alice/submitted/'));
    await page.waitForSelector('.ember-card .ember-thumb');
    items = await pictures(page, 0);
    check('Reddit\'s data, an http:// i.redd.it link: shown from the phone-sized copy, the original over https', items && items.length === 1 && items[0].src === 'https://preview.redd.it/aaa111.jpg?width=1080&format=pjpg&auto=webp&s=phone' && items[0].full === 'https://i.redd.it/aaa111.jpg', items);
    items = await pictures(page, 1);
    check('Reddit\'s data, an old http:// link elsewhere: the full-size source, exactly as given (it is signed)', items && items[0].full === 'https://preview.redd.it/bbb222.jpg?width=4000&format=pjpg&auto=webp&s=orig', items);
    items = await pictures(page, 2);
    check('a gallery: each original on i.redd.it, under its own name', items && items.length === 2 && items[0].full === 'https://i.redd.it/Gal1x.jpg' && items[1].full === 'https://i.redd.it/Gal2y.png', items);
    check('a gallery: shown first from the phone-sized copies', items && items[0].src === 'https://preview.redd.it/Gal1x.jpg?width=1080&s=p1' && items[1].src === 'https://preview.redd.it/Gal2y.png?width=800&s=o2', items);
    await context.close();
  };

  // ---------------------------- Reddit's own search page (Fast loading off)
  tests.tidy = async (browser) => {
    const world = { noShell: /./ };
    const { context, page } = await open(browser, theme, world, '/search?q=cats');
    await page.waitForSelector('.search-result');
    await wait(page, 500);
    const box = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }; }, sel);
    check('search page: fits the screen', await fits(page));
    const input = await box('#search input[type="text"]');
    check('search page: the box fits', input && input.left >= 0 && input.right <= 412, input);
    const pane = await box('.searchpane');
    check('search page: its frame fits', pane && pane.right <= 412.5 && pane.left >= 0, pane);
    const headers = await page.evaluate(() => Array.from(document.querySelectorAll('.search-result-group-header')).map((h) => { const s = getComputedStyle(h); const a = getComputedStyle(h, '::after'); const b = getComputedStyle(h, '::before'); return { bottom: s.borderBottomWidth, top: s.borderTopWidth, after: a.content, before: b.content, afterH: a.height, text: h.textContent.trim(), rect: h.getBoundingClientRect().bottom }; }));
    check('search page: no line under the headings', headers.length === 2 && headers.every((h) => parseFloat(h.bottom) === 0 && parseFloat(h.top) === 0), headers);
    const menu = await box('.search-result-listing .menuarea');
    const heading = headers[1];
    check('search page: "sorted by" on a row of its own, under the heading', menu && menu.top >= heading.rect - 1 && menu.left >= 0 && menu.right <= 412.5, [menu, heading]);
    const first = await box('.search-result-group .search-result');
    check('search page: results start under the controls', first && menu && first.top >= menu.bottom - 1, [first, menu]);
    const lines = await page.evaluate(() => Array.from(document.querySelectorAll('.search-result-listing hr, .searchpane hr')).filter((e) => getComputedStyle(e).display !== 'none').length);
    check('search page: no stray rules', lines === 0, lines);
    await context.close();
  };

  return tests;
};

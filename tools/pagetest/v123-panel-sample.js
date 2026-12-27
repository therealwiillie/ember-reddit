// Checks for the subreddit panel and for "Save a sample of this page", in the same
// headless browser and against the same stand-in for Reddit as run.js (which loads
// this file):
//
//   sidepanel   what the panel on the right is told about a subreddit: numbers,
//               title, icon, both descriptions, the rules (asked for only when their
//               section opens), the links; what is asked of Reddit, and when; and
//               how the panel's words look in a dark and a light theme
//   sample      the sample of a page: what goes in it, everything that is taken out
//               of it first, and the pages that are never sampled
//
//   node tools/pagetest/run.js sidepanel | sample
const fs = require('fs');
const path = require('path');
const { about: mockAbout, SIDE_COLUMN } = require('./mock.js');

module.exports = ({ check, open, notes, themes, hexToRgb, strayColours, SHOTS }) => {
  const theme = themes[0];
  const light = themes.find((t) => t.light) || themes[1];
  const wait = (page, ms) => page.waitForTimeout(ms);
  const gets = (world, re) => world.log.filter((l) => l.startsWith('GET ') && re.test(l));
  const ABOUT = /\/r\/test\/about\.json/;
  const RULES = /\/r\/test\/about\/rules\.json/;
  const tests = {};

  /** The last note "side", once there are more than `count` of them. */
  async function nextSide(page, count, test) {
    await page.waitForFunction(([n, test]) => {
      const all = (window.__notes || []).filter((x) => x.t === 'side');
      return all.length > n && (!test || new Function('n', 'return ' + test)(all[all.length - 1]));
    }, [count, test || '']);
    const all = await notes(page, 'side');
    return all[all.length - 1];
  }
  const sideCount = async (page) => (await notes(page, 'side')).length;
  const aboutWith = (extra) => ({ kind: 't5', data: Object.assign({}, mockAbout.data, extra) });

  // The panel's small page, as InfoPanel.panelPage writes it (kept in step: see the check on InfoPanel.kt below).
  function panelPage(t, body, marks) {
    const v = t.vars;
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">' +
      '<style>:root{color-scheme:' + (t.light ? 'light' : 'dark') + ';--bg:' + v['--bg'] + ';--text:' + v['--text'] +
      ';--muted:' + v['--muted'] + ';--line:' + v['--line'] + ';--raised:' + v['--raised'] + ';--link:' + v['--link'] +
      ';--accent:' + v['--accent'] + ';--on-accent:' + v['--on-accent'] + ';--danger:' + v['--danger'] + ';--danger-soft:' + v['--danger-soft'] + '}' +
      'html,body{background:' + v['--bg'] + ';color:' + v['--text'] + ';margin:0}' +
      "body{font:15px/1.5 Roboto,'Noto Sans',sans-serif;padding:4px 16px 28px;overflow-wrap:anywhere;-webkit-tap-highlight-color:transparent}" +
      'a{color:' + v['--link'] + ';text-decoration:none}p{margin:0 0 10px}' +
      'ul,ol{margin:0 0 10px;padding-left:22px}img{max-width:100%;height:auto}.quiet{color:' + v['--muted'] + '}' +
      '</style></head><body class="' + marks + '">' + body + '</body></html>';
  }

  // ------------------------------------------------------------------ the panel
  tests.sidepanel = async (browser) => {
    let world = {};
    let { context, page } = await open(browser, theme, world, '/r/test/');
    await page.waitForSelector('.ember-card');
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'side'));
    let side = (await notes(page, 'side')).pop();
    // What the page's own side column gives, at once. (The stand-in's column has no numbers, like the real ones lately.)
    check('side column: told at once', side.sub === 'test' && side.partial === false && side.about === false, side);
    check('side column: its text', /About test/.test(side.html), side.html.slice(0, 300));
    check('side column: no numbers made up', side.members === '' && side.online === '' && side.created === '' && side.title === '' && side.icon === '', side);
    check('side column: links to the wiki, the moderators and a message', side.html.includes('href="/r/test/wiki/"') &&
      side.html.includes('href="/r/test/about/moderators/"') && side.html.includes('href="/message/compose/?to=%2Fr%2Ftest"'), side.html.slice(-400));
    check('side column: a Rules section, not a link out', side.html.includes('href="ember-panel:rules"') && !side.html.includes('/about/rules"'));
    check('nothing asked before the panel opens', gets(world, ABOUT).length === 0 && gets(world, RULES).length === 0, world.log);

    // The panel opens: Reddit's details, one request.
    let count = await sideCount(page);
    await page.evaluate(() => window.__ember.sideAsk('test'));
    side = await nextSide(page, count, 'n.about');
    check('details: one request to about.json', gets(world, ABOUT).length === 1, gets(world, ABOUT));
    check('details: numbers', side.members === '1,234' && side.online === '12', side);
    check('details: created', side.created === 'Created 12 Mar 2021', side.created);
    check('details: title', side.title === 'A subreddit for testing Ember', side.title);
    check('details: icon, signature and all', side.icon === mockAbout.data.community_icon, side.icon);
    check('details: not NSFW', side.nsfw === false);
    check('details: subscribed as Reddit says', side.subscribed === true);
    check('details: the short description first, the sidebar folded under More', /The short description/.test(side.html) &&
      side.html.indexOf('The short description') < side.html.indexOf('ember-panel:more') &&
      side.html.indexOf('ember-panel:more') < side.html.indexOf('<p>About</p>'), side.html.slice(0, 2500));
    check('details: rules not asked for yet', gets(world, RULES).length === 0 && side.rules === '');
    check('details: the rules section says it is loading until it is opened', /Loading the rules/.test(side.html));
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.sideAsk('Test'));
    side = await nextSide(page, count);
    check('details: asked again, answered from what is known', gets(world, ABOUT).length === 1 && side.members === '1,234');

    // The Rules section opens: one request.
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.rulesAsk('test'));
    side = await nextSide(page, count, "n.rules === 'list'");
    check('rules: one request', gets(world, RULES).length === 1);
    const ruleNames = await page.evaluate((html) => {
      const d = new DOMParser().parseFromString(html, 'text/html');
      return [...d.querySelectorAll('.ember-side-rule-list > li .ember-side-rule-name')].map((e) => e.textContent);
    }, side.html);
    check('rules: listed in the panel, with what they are about', JSON.stringify(ruleNames) === JSON.stringify(['Be kindPosts only', 'Comment-only ruleComments only', 'No reposts']), ruleNames);
    check('rules: their words, made safe', /No personal attacks/.test(side.html) && /Search first/.test(side.html));
    check('rules: the details are kept', side.members === '1,234' && side.title === 'A subreddit for testing Ember');
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.rulesAsk('test'));
    side = await nextSide(page, count);
    check('rules: asked again, answered from what is known', gets(world, RULES).length === 1 && side.rules === 'list');

    // A post opened over the feed: the same panel, nothing asked.
    const before = world.log.length;
    count = await sideCount(page);
    await page.locator('.ember-card .ember-title').first().tap();
    await page.waitForSelector('.ember-post .ember-c');
    side = await nextSide(page, count);
    check('a post over the feed: the panel keeps its details', side.about === true && side.rules === 'list' && side.members === '1,234', side);
    check('a post over the feed: no new question about the subreddit', gets({ log: world.log.slice(before) }, /about/).length === 0, world.log.slice(before));

    // The panel's words, drawn as the app draws them, in a dark and a light theme.
    const kotlin = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'src', 'main', 'java', 'app', 'ember', 'reader', 'InfoPanel.kt'), 'utf8');
    const used = [...new Set([...side.html.matchAll(/var\((--[a-z-]+)\)/g)].map((m) => m[1]))];
    check('every colour the panel uses is given by the app', used.length > 3 && used.every((name) => kotlin.includes(name + ':')), used);
    check('the app marks the body to open the sections', kotlin.includes('ember-more-open') && kotlin.includes('ember-rules-open') && kotlin.includes('<body class='));
    const html = side.html;
    await context.close();

    for (const t of [theme, light]) {
      const ctx = await browser.newContext({ viewport: { width: 304, height: 900 }, deviceScaleFactor: 1 });
      const p = await ctx.newPage();
      await p.setContent(panelPage(t, html, ''));
      const shut = await p.evaluate(() => ({
        more: getComputedStyle(document.querySelector('.ember-side-more')).display,
        rules: getComputedStyle(document.querySelector('.ember-side-rules')).display,
        word: document.querySelector('.ember-side-fold-more').innerText.trim()
      }));
      check(`${t.id}: both sections start shut`, shut.more === 'none' && shut.rules === 'none' && shut.word === 'More', shut);
      await p.setContent(panelPage(t, html, 'ember-more-open ember-rules-open'));
      const openNow = await p.evaluate(() => ({
        more: getComputedStyle(document.querySelector('.ember-side-more')).display,
        rules: getComputedStyle(document.querySelector('.ember-side-rules')).display,
        word: document.querySelector('.ember-side-fold-more').innerText.trim(),
        arrow: getComputedStyle(document.querySelector('.ember-side-fold-rules .ember-side-chev')).transform,
        name: getComputedStyle(document.querySelector('.ember-side-rule-name')).color,
        link: getComputedStyle(document.querySelector('.ember-side-links a')).color,
        fold: getComputedStyle(document.querySelector('.ember-side-fold-rules')).color,
        wide: document.documentElement.scrollWidth <= 304
      }));
      check(`${t.id}: the marks open both sections`, openNow.more === 'block' && openNow.rules === 'block' && openNow.word === 'Less', openNow);
      check(`${t.id}: the arrow turns down when open`, openNow.arrow !== 'none' && !/matrix\(0\.7\d+, -0\.7/.test(openNow.arrow), openNow.arrow);
      check(`${t.id}: words in the theme's colours`, openNow.name === hexToRgb(t.vars['--text']) && openNow.link === hexToRgb(t.vars['--link']) && openNow.fold === hexToRgb(t.vars['--text']), openNow);
      check(`${t.id}: fits the panel`, openNow.wide);
      const stray = await strayColours(p, t);
      check(`${t.id}: no colour from outside the theme`, Object.keys(stray).length === 0, stray);
      if (SHOTS) await p.screenshot({ path: SHOTS + '/side-panel-' + t.id + '.png', fullPage: true });
      await ctx.close();
    }

    // Kept for a day: a new page asks nothing.
    world = {};
    ({ context, page } = await open(browser, theme, world, '/r/test/'));
    await page.waitForSelector('.ember-card');
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'side'));
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.sideAsk('test'));
    side = await nextSide(page, count, 'n.about');
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.rulesAsk('test'));
    side = await nextSide(page, count, "n.rules === 'list'");
    // (A new context has a new store, so this is a first visit: one request each.)
    check('a new phone: one request each', gets(world, ABOUT).length === 1 && gets(world, RULES).length === 1);
    await page.reload();
    await page.waitForSelector('.ember-card');
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'side'));
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.sideAsk('test'));
    side = await nextSide(page, count, 'n.about');
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.rulesAsk('test'));
    side = await nextSide(page, count, "n.rules === 'list'");
    check('the second opening, on another page: nothing asked again', gets(world, ABOUT).length === 1 && gets(world, RULES).length === 1, world.log.filter((l) => /about/.test(l)));
    check('...and the same details', side.members === '1,234' && side.created === 'Created 12 Mar 2021' && /Be kind/.test(side.html));
    await context.close();

    // An empty old sidebar: the short description is shown, with no fold.
    const descriptions = async (extra, sideColumn, label) => {
      const w = { about: aboutWith(extra), side: sideColumn };
      const opened = await open(browser, theme, w, '/r/test/');
      await opened.page.waitForSelector('.ember-card');
      await opened.page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'side'));
      const n = await sideCount(opened.page);
      await opened.page.evaluate(() => window.__ember.sideAsk('test'));
      const got = await nextSide(opened.page, n, 'n.about || n.html.includes("could not")');
      await opened.context.close();
      return got;
    };
    const emptyColumn = '<div class="side"><div class="titlebox"><div class="usertext-body"><div class="md"></div></div></div></div>';
    side = await descriptions({ description_html: '<!-- SC_OFF --><div class="md"></div><!-- SC_ON -->' }, emptyColumn);
    check('empty sidebar: the short description shows', /The short description/.test(side.html) && !side.html.includes('ember-panel:more') && !/no description/.test(side.html), side.html.slice(0, 2600));
    side = await descriptions({ description_html: null, public_description_html: null, public_description: 'Plain words <b>not bold</b>\nsecond line' }, emptyColumn);
    check('only the plain short description: shown as words', side.html.includes('Plain words &lt;b&gt;not bold&lt;/b&gt;') && side.html.includes('ember-side-plain'), side.html.slice(1800, 2600));
    side = await descriptions({ description_html: '', public_description_html: '', public_description: '' }, emptyColumn);
    check('both empty: says so', /This subreddit has no description\./.test(side.html) && !side.html.includes('ember-panel:more'));
    side = await descriptions({ public_description_html: '', public_description: '' }, undefined);
    check('only the sidebar: shown as it is, no fold', /<p>About<\/p>/.test(side.html) && !side.html.includes('ember-panel:more'));
    side = await descriptions({ public_description_html: '<div class="md"><p>About</p></div>' }, undefined);
    check('the same words twice: shown once', (side.html.match(/<p>About<\/p>/g) || []).length === 1 && !side.html.includes('ember-panel:more'));
    side = await descriptions({ over18: true, community_icon: '', icon_img: 'https://b.thumbs.redditmedia.com/abc.png' }, undefined);
    check('NSFW, and the older icon when there is no newer one', side.nsfw === true && side.icon === 'https://b.thumbs.redditmedia.com/abc.png', side);
    side = await descriptions({ subscribers: undefined, accounts_active: undefined, active_user_count: 77, created_utc: undefined, title: undefined, community_icon: 'http://insecure.example/x.png', icon_img: undefined }, undefined);
    check('what Reddit does not give is left out', side.members === '' && side.online === '77' && side.created === '' && side.title === '' && side.icon === '', side);
    side = await descriptions({ description_html: '<div class="md"><p>Hi<script>window.__bad=1</script><img src="x" onerror="window.__bad=1"><a href="javascript:alert(1)">x</a><iframe src="https://example.com"></iframe></p></div>' }, undefined);
    check('Reddit\'s HTML is made safe', !/<script|onerror|javascript:|<iframe|__bad/i.test(side.html) && side.html.includes('<p>Hi<a>x</a></p>'), side.html.slice(-900));

    // A post opened from elsewhere: only the name, the rest when the panel opens.
    world = {};
    ({ context, page } = await open(browser, theme, world, '/r/test/comments/p1/title_1/'));
    await page.waitForSelector('.ember-post .ember-c');
    await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'side'));
    side = (await notes(page, 'side')).pop();
    check('a post on its own: only the name, "Loading…"', side.partial === true && side.about === false && /Loading…/.test(side.html) && /ember-side-links/.test(side.html), side);
    check('a post on its own: nothing asked yet', gets(world, /about/).length === 0, world.log);
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.sideAsk('test'));
    side = await nextSide(page, count, 'n.about');
    check('a post on its own: the panel opens, the details come', side.partial === false && side.members === '1,234' && gets(world, ABOUT).length === 1);
    await context.close();

    // Reddit says slow down, or fails.
    world = { aboutStatus: 429, rulesStatus: 429 };
    ({ context, page } = await open(browser, theme, world, '/r/test/comments/p1/title_1/'));
    await page.waitForSelector('.ember-post .ember-c');
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.sideAsk('test'));
    side = await nextSide(page, count, 'n.html.includes("slow down")');
    check('429 on the details: said, and the app told to slow down', side.about === false && (await notes(page, 'slow')).length === 1, side.html.slice(-1200));
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.rulesAsk('test'));
    side = await nextSide(page, count, "n.rules === 'slow'");
    check('429 on the rules: never asked, because Reddit already said slow down', gets(world, RULES).length === 0 && /Try again/.test(side.html), world.log);
    await page.evaluate(() => localStorage.removeItem('ember-slow'));
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.rulesAsk('test'));
    side = await nextSide(page, count, "n.rules === 'slow'");
    check('429 on the rules: said, and the app told to slow down', gets(world, RULES).length === 1 && (await notes(page, 'slow')).length === 2);
    await page.evaluate(() => localStorage.removeItem('ember-slow'));
    world.rulesStatus = 500;
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.rulesAsk('test'));
    side = await nextSide(page, count, "n.rules === 'failed'");
    check('rules failed: said, with Try again', /could not be loaded/.test(side.html) && side.html.includes('href="ember-panel:rules-retry"'));
    world.rulesStatus = 0;
    world.rules = { rules: [] };
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.rulesAsk('test'));
    side = await nextSide(page, count, "n.rules === 'none'");
    const states = (await notes(page, 'side')).slice(count).map((n) => n.rules);
    check('Try again: "Loading" while it waits, then the answer', states[0] === 'loading' && states[states.length - 1] === 'none', states);
    check('no rules listed: said', /This subreddit lists no rules\./.test(side.html));
    world.aboutStatus = 0;
    world.about = null;
    await page.evaluate(() => localStorage.removeItem('ember-slow'));
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.sideAsk('test'));
    side = await nextSide(page, count, 'n.html.includes("could not be loaded. Close")');
    check('details failed: said, and asked again next time', side.about === false && side.partial === true);
    world.about = undefined;
    count = await sideCount(page);
    await page.evaluate(() => window.__ember.sideAsk('test'));
    side = await nextSide(page, count, 'n.about');
    check('details failed: the next opening gets them', side.members === '1,234');
    await context.close();

    // Bad names are refused without asking anything.
    world = {};
    ({ context, page } = await open(browser, theme, world, '/r/test/'));
    await page.waitForSelector('.ember-card');
    await page.evaluate(() => { window.__ember.sideAsk('../x'); window.__ember.rulesAsk('a b'); window.__ember.rulesAsk(5); });
    await wait(page, 300);
    check('bad names: nothing asked', gets(world, /about/).length === 0);
    await context.close();
  };

  // ------------------------------------------------------------------ the sample

  // Made-up Reddit pages and data, with made-up secrets only.
  const NAME = 'FakeUser';
  const HASH = 'fakemodhash0123456789abcdef';
  const PICTURE = 'https://preview.redd.it/abcdef.jpg?width=640&amp;crop=smart&amp;auto=webp&amp;s=0123456789abcdef0123456789abcdef01234567';
  const ICON = 'https://styles.redditmedia.com/t5_2qh1i/styles/communityIcon_abc.png?width=256&format=png&s=fedcba9876543210';
  const RETINA = 'https://www.redditstatic.com/desktop2x/img/icon@2x.png';
  const SECRETS = [HASH, 'fakevotehash55', 'fakeuserhash66', 'fakeaccess77token', 'fakesession88', 'fakeloid99', 'fakecsrf11',
    'faketracker22', 'fakeajax33', 'fake.person@example.com', 'eyJhbGciOiJIUzI1NiJ9', 'fakebearer123456', 'fakequoted44', 'fakeslashed55',
    'fakedata66', 'fakequery77', 'fakesingle88', 'mail.me@example.org', 't2_fake12'];
  const HTML_FIXTURE = `<!DOCTYPE html><html><head><title>r/test</title>
<script id="config">r.setup({"ajax_domain": "old.reddit.com", "modhash": "${HASH}", "logged": "${NAME}", "vote_hash": "fakevotehash55", "user_hash": "fakeuserhash66", "user_id": "t2_fake12", "cur_domain": "reddit.com", "ajax_id": "fakeajax33"});
window.config = { access_token: "fakeaccess77token", 'session': 'fakesingle88', loid: "fakeloid99", csrf_token: "fakecsrf11", tracking_id: "faketracker22" };
var blob = "{\\"token\\": \\"fakeslashed55\\"}";</script></head>
<body class="loggedin"><div id="header-bottom-right"><span class="user"><a href="https://old.reddit.com/user/${NAME}/">${NAME}</a></span>
<form class="logout" method="post" action="/logout?uh=fakequery77&amp;top=off"><input type="hidden" name="uh" value="${HASH}"><input value='${HASH}' name='uh' type='hidden'></form></div>
<div class="side" data-modhash="fakedata66" data-json="{&quot;token&quot;: &quot;fakequoted44&quot;}"><p>Write to fake.person@example.com</p></div>
<div class="thing" data-author="${NAME}" data-author-fullname="t2_fake12"><a href="/user/fakeuser/comments/">u/fakeuser</a> and <a href="/search?q=author%3A${NAME}">search</a>
<img src="${PICTURE}"><img src="${ICON}"><img src="${RETINA}"> FAKEUSER said hi. Not to be touched: ${NAME}2 x${NAME} ${NAME}-bot %2Fuser%2F${NAME}%2F
<pre>Authorization: Bearer fakebearer123456 and eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.c2lnbmF0dXJlZmFrZQ</pre></div></body></html>`;
  const JSON_FIXTURE = JSON.stringify([{ kind: 'Listing', data: { modhash: HASH, dist: 1, children: [{ kind: 't3', data: {
    author: NAME, author_fullname: 't2_fake12', title: 'Hello from u/' + NAME, permalink: '/r/test/comments/p1/hello/', email: 'mail.me@example.org',
    preview: { images: [{ source: { url: PICTURE.replace(/&amp;/g, '&'), width: 640 }, resolutions: [{ url: ICON }] }] },
    url: 'https://old.reddit.com/user/' + NAME + '/', user_reports: [], is_self: true
  } }] } }, { kind: 'Listing', data: { modhash: HASH, children: [] } }]);

  tests.sample = async (browser) => {
    let world = {};
    let { context, page } = await open(browser, theme, world, '/r/test/');
    await page.waitForSelector('.ember-card');
    const scrub = (text, who) => page.evaluate(([text, who]) => window.__ember.sampleScrub(text, who), [text, who]);
    const who = { name: NAME, id: 't2_fake12', secrets: [HASH] };

    // ---- the scrubber, on a page of Reddit's
    let done = await scrub(HTML_FIXTURE, who);
    let out = done.text;
    const left = SECRETS.filter((s) => out.includes(s));
    check('scrub HTML: every made-up secret is gone', left.length === 0, left);
    check('scrub HTML: the name is gone, in any letters', !/fakeuser(?![2-]|-bot)/i.test(out.replace(/x?FakeUser(2|-bot)/g, '').replace(/xFakeUser/g, '')), out.match(/.{20}fakeuser.{20}/ig));
    check('scrub HTML: SAMPLE_USER in its place', (out.match(/SAMPLE_USER/g) || []).length === 8 && out.includes('/user/SAMPLE_USER/') && out.includes('u/SAMPLE_USER') &&
      out.includes('%2Fuser%2FSAMPLE_USER%2F') && out.includes('author%3ASAMPLE_USER'), (out.match(/.{12}SAMPLE_USER.{4}/g) || []));
    check('scrub HTML: other names left alone', out.includes(NAME + '2') && out.includes('x' + NAME) && out.includes(NAME + '-bot'));
    check('scrub HTML: pictures\' addresses intact, signatures and all', out.includes(PICTURE) && out.includes(ICON) && out.includes(RETINA));
    check('scrub HTML: harmless values kept', out.includes('"ajax_domain": "old.reddit.com"') && out.includes('"cur_domain": "reddit.com"'));
    check('scrub HTML: the shape is kept', out.includes('name="uh" value="REMOVED"') && out.includes('"modhash": "REMOVED"') && out.includes('data-modhash="REMOVED"') &&
      out.includes('Bearer REMOVED') && out.includes('removed@example.invalid') && out.includes('t2_SAMPLEID'), out.slice(0, 900));
    const shape = await page.evaluate(([a, b]) => {
      const count = (html) => new DOMParser().parseFromString(html, 'text/html').querySelectorAll('*').length;
      return [count(a), count(b)];
    }, [HTML_FIXTURE, out]);
    check('scrub HTML: the same elements', shape[0] === shape[1], shape);
    check('scrub HTML: counts of what was taken out', done.removed.modhash >= 3 && done.removed.token >= 8 && done.removed.email === 1 && done.removed.jwt === 2 &&
      done.removed.username === 8 && done.removed.userid >= 1, done.removed);

    // ---- the scrubber, on Reddit's data
    done = await scrub(JSON_FIXTURE, who);
    out = done.text;
    let parsed = null;
    try { parsed = JSON.parse(out); } catch (e) { parsed = null; }
    check('scrub data: still data', !!parsed, out.slice(0, 300));
    if (parsed) {
      const post = parsed[0].data.children[0].data;
      check('scrub data: the keys are gone', parsed[0].data.modhash === 'REMOVED' && parsed[1].data.modhash === 'REMOVED' && post.email === 'REMOVED', parsed[0].data);
      check('scrub data: the name is gone', post.author === 'SAMPLE_USER' && post.title === 'Hello from u/SAMPLE_USER' && post.url === 'https://old.reddit.com/user/SAMPLE_USER/' && post.author_fullname === 't2_SAMPLEID', post);
      check('scrub data: pictures intact', post.preview.images[0].source.url === PICTURE.replace(/&amp;/g, '&') && post.preview.images[0].resolutions[0].url === ICON);
      check('scrub data: everything else as it was', post.permalink === '/r/test/comments/p1/hello/' && post.is_self === true && parsed[0].data.dist === 1);
    }
    check('scrub data: no made-up secret left', SECRETS.filter((s) => out.includes(s)).length === 0, SECRETS.filter((s) => out.includes(s)));
    const twice = await scrub(out, who);
    check('scrub: a second time finds nothing more', twice.text === out && Object.keys(twice.removed).length === 0, twice.removed);
    done = await scrub('Short name me and the word Nobody', { name: 'me' });
    check('scrub: a name too short to be one is not used', done.text === 'Short name me and the word Nobody');

    // ---- a fast feed: what Reddit sent for it
    let sample = await page.evaluate(() => window.__ember.sampleAsk('alice'));
    check('feed: a sample', sample.ok === true && sample.kind === 'feed' && sample.parts.length === 1, sample.ok ? { kind: sample.kind, parts: sample.parts.map((p) => p.address) } : sample);
    if (sample.ok) {
      const part = sample.parts[0];
      check('feed: Reddit\'s page for the feed, as it came', part.what === 'response' && part.address === '/r/test/' && part.status === 200 && /text\/html/.test(part.type) &&
        part.text.includes('class="thing') && part.text.includes('About test'), { what: part.what, address: part.address, type: part.type });
      check('feed: its keys taken out', !part.text.includes('hash123') && part.text.includes('name="uh" value="REMOVED"') && part.text.includes('vote_hash: "REMOVED"'), part.text.slice(0, 500));
      check('feed: the name taken out', !/alice/i.test(part.text) && part.text.includes('data-author="SAMPLE_USER"') && sample.removed.username > 0, sample.removed);
      check('feed: the address given', sample.address === 'https://old.reddit.com/r/test/');
    }
    // a vote is sent: not kept (only what was fetched to show the page is)
    await page.locator('.ember-card .ember-arrow.up').first().tap();
    await page.waitForFunction(() => true);
    await wait(page, 300);
    // a post opened over the feed: its data joins the sample
    await page.locator('.ember-card .ember-title').first().tap();
    await page.waitForSelector('.ember-post .ember-c');
    await wait(page, 200);
    sample = await page.evaluate(() => window.__ember.sampleAsk('alice'));
    const addresses = sample.ok ? sample.parts.map((p) => p.address) : [];
    check('feed with a post: both are in it', sample.ok && sample.kind === 'feed-post' && addresses.length === 2 && /\/comments\/p1\/.*\.json/.test(addresses[1]), addresses);
    check('feed with a post: nothing that was sent to Reddit', !addresses.some((a) => /\/api\//.test(a)), addresses);
    if (sample.ok) {
      const data = JSON.parse(sample.parts[1].text);
      check('feed with a post: the post\'s data still reads as data, keys gone', data[0].data.modhash === 'REMOVED' && data[0].data.children[0].data.author === 'SAMPLE_USER', data[0].data.modhash);
    }
    // only the last few are kept
    for (let i = 0; i < 3; i++) {
      await page.goBack();
      await wait(page, 150);
      await page.locator('.ember-card .ember-title').nth(i + 1).tap();
      await page.waitForSelector('.ember-post .ember-c');
      await wait(page, 200);
    }
    sample = await page.evaluate(() => window.__ember.sampleAsk('alice'));
    check('after several posts: the feed, and the post in front, not the ones closed before it', sample.ok && sample.parts.length === 2 && sample.parts[0].address === '/r/test/' && /\/comments\/p4\//.test(sample.parts[1].address), sample.ok ? sample.parts.map((p) => p.address) : sample);
    await context.close();

    // ---- a profile: the address too
    world = {};
    ({ context, page } = await open(browser, theme, world, '/user/alice/'));
    await page.waitForSelector('.ember-pc');
    sample = await page.evaluate(() => window.__ember.sampleAsk('alice'));
    check('profile: a sample, the name out of every address', sample.ok && sample.kind === 'profile' && sample.address === 'https://old.reddit.com/user/SAMPLE_USER/' &&
      sample.parts.every((p) => !/alice/i.test(p.address) && !/alice/i.test(p.text)), sample.ok ? sample.parts.map((p) => p.address) : sample);
    await context.close();

    // ---- one of Reddit's own pages: the page itself
    world = { noShell: /^\/r\/test\/$/ };
    ({ context, page } = await open(browser, theme, world, '/r/test/'));
    await page.waitForSelector('.ember-card');
    sample = await page.evaluate(() => window.__ember.sampleAsk('alice'));
    check('Reddit\'s own page: the page itself', sample.ok && sample.kind === 'reddit-feed' && sample.parts.length === 1 && sample.parts[0].what === 'page' &&
      /^<!DOCTYPE html>/.test(sample.parts[0].text), sample.ok ? sample.parts.map((p) => [p.what, p.address]) : sample);
    if (sample.ok) {
      const text = sample.parts[0].text;
      check('Reddit\'s own page: keys and name taken out', !text.includes('hash123') && !/alice/i.test(text) && text.includes('modhash: "REMOVED"'), text.slice(0, 400));
      check('Reddit\'s own page: without Ember\'s stylesheet', !text.includes('id="ember-css"') && !text.includes('id="ember-theme"'));
    }
    await context.close();

    // ---- never the inbox, messages, writing one, preferences
    for (const where of ['/message/inbox/', '/message/messages/', '/message/compose/?to=alice', '/prefs/', '/message/unread/']) {
      world = {};
      ({ context, page } = await open(browser, theme, world, where));
      await wait(page, 700);
      sample = await page.evaluate(() => window.__ember && window.__ember.sampleAsk ? window.__ember.sampleAsk('alice') : 'no script');
      check(`${where}: refused by the page`, sample && sample.ok === false && sample.why === 'refused', sample);
      await context.close();
    }

    // ---- a fast page with nothing fetched yet
    world = { feedStatus: 0 };
    ({ context, page } = await open(browser, theme, world, '/r/test/comments/p1/title_1/'));
    await page.waitForSelector('.ember-post .ember-c');
    sample = await page.evaluate(() => window.__ember.sampleAsk(''));
    check('a post on its own: its data, kind "post"', sample.ok && sample.kind === 'post' && sample.parts.length === 1 && /\.json/.test(sample.parts[0].address), sample.ok ? sample.parts.map((p) => p.address) : sample);
    await context.close();
  };

  return tests;
};

// Checks ember.js and ember.css in a headless browser against a stand-in for Reddit
// (mock.js): every theme on every kind of page, what taps do in comments, profiles,
// and the new post form including uploads.
//
//   node tools/pagetest/run.js            run everything
//   node tools/pagetest/run.js submit     run one group (themes, comments, redditComments,
//                                         submit, review, upload, nav, back, lists, panel, search, inbox, order, sites,
//                                         wall, jobs, net, nsfw, own, mail, loginpage, tidy, prefs,
//                                         mine, foldarrow, noflash, loginfit,
//                                         nowhere, folds, press, toptab, swipeback, news,
//                                         sidepanel, sample, viewerfull, inline, spoilerthumb,
//                                         talk, layout, hide, hidehold, replies, postsample,
//                                         samething, readlist, readown, changesnote,
//                                         giftwice, youtube, clipshape, betanote)
//
// Needs Playwright with Chromium. Screenshots go to $EMBER_SHOTS (default: a folder
// in the system's temp directory). It never talks to the real Reddit.
const { chromium } = require('playwright');
const fs = require('fs');
const { script, serve } = require('./mock.js');
const themes = require('./themes.js');
const only = process.argv[2] || '';
const SHOTS = process.env.EMBER_SHOTS || require('path').join(require('os').tmpdir(), 'ember-shots');
let passed = 0, failed = 0;
function check(name, ok, detail) {
  if (ok) { passed++; } else { failed++; console.log('FAIL  ' + name + (detail !== undefined ? '  -> ' + JSON.stringify(detail) : '')); }
}
const hexToRgb = (h) => { const n = parseInt(h.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };

async function open(browser, theme, world, path) {
  const context = await browser.newContext({ viewport: { width: 412, height: 880 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  await serve(context, world);
  // What the app tells every page about its settings (see "options" in ember.js).
  if (world.set) await context.addInitScript('window.__emberSet = ' + JSON.stringify(world.set) + ';');
  // Something a test wants running in every page before ember.js (a watcher, say).
  if (world.before) await context.addInitScript(world.before);
  await context.addInitScript(script(theme));
  // The key Reddit wants with each request is normally left by the feed you came from.
  if (!world.noHash) await context.addInitScript(() => { try { if (!localStorage.getItem('ember-uh')) localStorage.setItem('ember-uh', 'hash123'); } catch (e) {} });
  await context.routeWebSocket('wss://ws.example/**', (ws) => { if (world.ws) world.ws(ws); else ws.close(); });
  const page = await context.newPage();
  page.on('pageerror', (e) => { failed++; console.log('PAGE ERROR  ' + e.message); });
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|CORS|net::/.test(m.text())) console.log('console: ' + m.text()); });
  await page.goto('https://old.reddit.com' + path);
  return { context, page };
}
const notes = (page, t) => page.evaluate((t) => (window.__notes || []).filter((n) => n.t === t), t);
const css = (page, sel, prop) => page.evaluate(([sel, prop]) => { const e = document.querySelector(sel); return e ? getComputedStyle(e)[prop] : null; }, [sel, prop]);

/** Every colour in use on the page that is not one of the theme's own. */
async function strayColours(page, theme) {
  return page.evaluate((vars) => {
    const allowed = new Set();
    const probe = document.createElement('div');
    document.body.appendChild(probe);
    for (const name in vars) { probe.style.color = vars[name]; allowed.add(getComputedStyle(probe).color); }
    probe.remove();
    allowed.add('rgba(0, 0, 0, 0)');
    const stray = {};
    const props = ['color', 'backgroundColor', 'borderTopColor', 'borderBottomColor', 'borderLeftColor', 'borderRightColor'];
    for (const node of document.querySelectorAll('body, body *')) {
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      if (node.closest('.ember-element')) continue;   // (a tile has the colour of its kind of element, not the theme's: see Elements.kt)
      if (document.documentElement.classList.contains('ember-own-blackboard') && node.matches('.ember-addbar, .ember-editor textarea')) continue;   // (chalk on a school blackboard: see Touches.own)
      if (document.documentElement.classList.contains('ember-own-censored') && node.matches('.ember-c-nobody')) continue;   // (blacked out)
      if (document.documentElement.classList.contains('ember-own-player') && node.matches('.ember-player')) continue;   // (a number on a green badge)
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      for (const prop of props) {
        const value = style[prop];
        if (allowed.has(value)) continue;
        if (prop.startsWith('border')) {
          const side = prop.replace('Color', 'Width');
          if (parseFloat(style[side]) === 0) continue;
        }
        if (node.tagName === 'INPUT' && (node.type === 'file' || node.type === 'checkbox')) continue;   // never seen
        if (prop === 'color' && !node.textContent.trim() && !['INPUT', 'TEXTAREA'].includes(node.tagName)) {
          // colour only matters where there are words or a currentColor drawing
          if (!/ember-(arrow|save|share|comments)/.test(node.className)) continue;
        }
        const key = prop + ' ' + value;
        (stray[key] = stray[key] || []).push((node.tagName + '.' + String(node.className).split(' ').slice(0, 2).join('.')).slice(0, 60));
      }
    }
    const out = {};
    for (const key in stray) out[key] = [...new Set(stray[key])].slice(0, 4);
    return out;
  }, theme.vars);
}

const tests = {};

tests.themes = async (browser) => {
  for (const theme of themes) {
    const world = {};
    const { context, page } = await open(browser, theme, world, '/r/test/');
    await page.waitForSelector('.ember-card');
    // (With a background of its own, the cards are see-through: see touches.js.)
    const ground = !!(theme.touches && theme.touches.ground);
    check(theme.id + ' page background', await css(page, ground ? 'html' : 'body', 'backgroundColor') === hexToRgb(theme.vars[ground ? '--card' : '--bg']), await css(page, 'body', 'backgroundColor'));
    check(theme.id + ' card background', await css(page, '.ember-card', 'backgroundColor') === (ground ? 'rgba(0, 0, 0, 0)' : hexToRgb(theme.vars['--card'])));
    // (Where titles arrive as signs they are words again after half a second.)
    await page.waitForFunction(() => !document.querySelector('.ember-coded'));
    check(theme.id + ' title colour', await css(page, '.ember-title', 'color') === hexToRgb(theme.vars['--text']));
    check(theme.id + ' color-scheme', await css(page, 'html', 'colorScheme') === (theme.light ? 'light' : 'dark'), await css(page, 'html', 'colorScheme'));
    let stray = await strayColours(page, theme);
    check(theme.id + ' feed has no stray colours', Object.keys(stray).length === 0, stray);
    await page.screenshot({ path: `${SHOTS}/feed-${theme.id}.png` });
    // a post over the feed
    await page.locator('.ember-card .ember-title').first().tap();
    await page.waitForSelector('.ember-post .ember-c');
    await page.locator('.ember-post .ember-c-reply').first().tap();
    await page.waitForSelector('.ember-editor textarea');
    stray = await strayColours(page, theme);
    check(theme.id + ' post has no stray colours', Object.keys(stray).length === 0, stray);
    await page.screenshot({ path: `${SHOTS}/post-${theme.id}.png` });
    await context.close();
    // the new post form
    const second = await open(browser, theme, {}, '/r/test/submit');
    await second.page.waitForSelector('.ember-flair-row .ember-rowbutton-none');
    await second.page.locator('.ember-rules-row').tap();
    await second.page.waitForSelector('.ember-rules-list');
    await second.page.locator('.ember-submit-post').tap();     // shows a field error
    await second.page.waitForSelector('.ember-field-bad');
    stray = await strayColours(second.page, theme);
    check(theme.id + ' form has no stray colours', Object.keys(stray).length === 0, stray);
    await second.page.screenshot({ path: `${SHOTS}/submit-${theme.id}.png`, fullPage: true });
    await second.context.close();
    // a profile, drawn by Ember
    const third = await open(browser, theme, {}, '/user/alice/');
    await third.page.waitForSelector('.ember-pc');
    stray = await strayColours(third.page, theme);
    check(theme.id + ' profile has no stray colours', Object.keys(stray).length === 0, stray);
    await third.page.screenshot({ path: `${SHOTS}/profile-${theme.id}.png` });
    await third.context.close();
    // search results, drawn by Ember, with the tips unfolded
    const fourth = await open(browser, theme, {}, '/r/test/search?q=cats&restrict_sr=off&include_over_18=on');
    await fourth.page.waitForSelector('.ember-card');
    await fourth.page.locator('.ember-tips-row').tap();
    stray = await strayColours(fourth.page, theme);
    check(theme.id + ' search has no stray colours', Object.keys(stray).length === 0, stray);
    await fourth.page.screenshot({ path: `${SHOTS}/search-${theme.id}.png` });
    await fourth.context.close();
    // Reddit's own pages (Fast loading off): a profile and search results
    for (const [what, path, wait] of [['profile', '/user/alice/', '.ember-pc'], ['search', '/search?q=cats', '.ember-card']]) {
      const own = await open(browser, theme, { noShell: /^\/(user|search)/ }, path);
      await own.page.waitForSelector(wait);
      stray = await strayColours(own.page, theme);
      const text = {};
      for (const key in stray) if (key.startsWith('color ')) text[key] = stray[key];
      check(theme.id + ` Reddit's own ${what} page: every word in a theme colour`, Object.keys(text).length === 0, text);
      await own.page.screenshot({ path: `${SHOTS}/own-${what}-${theme.id}.png` });
      await own.context.close();
    }
  }
  // changing theme on a page that is already open, with no reload
  const { context, page } = await open(browser, themes[0], {}, '/r/test/');
  await page.waitForSelector('.ember-card');
  const loads = (await notes(page, 'fed')).length;
  const ok = await page.evaluate((t) => window.__ember.setTheme(t), themes[9]);
  check('setTheme accepted', ok === true);
  check('live switch: background', await css(page, 'body', 'backgroundColor') === hexToRgb(themes[9].vars['--bg']));
  check('live switch: card', await css(page, '.ember-card', 'backgroundColor') === hexToRgb(themes[9].vars['--card']));
  check('live switch: light class', await page.evaluate(() => document.documentElement.classList.contains('ember-light')));
  check('live switch: no reload', (await notes(page, 'fed')).length === loads);
  check('setTheme refuses junk', await page.evaluate(() => window.__ember.setTheme({ vars: { '--bg': 'url(javascript:1)', 'x': '#fff' } })) === false);
  check('junk left the theme alone', await css(page, 'body', 'backgroundColor') === hexToRgb(themes[9].vars['--bg']));
  await context.close();
  // no theme from the app at all: the stylesheet's own (AMOLED) values
  const bare = await open(browser, null, {}, '/r/test/');
  await bare.page.waitForSelector('.ember-card');
  check('no theme: AMOLED defaults', await css(bare.page, 'body', 'backgroundColor') === 'rgb(0, 0, 0)' && await css(bare.page, '.ember-sub', 'color') === 'rgb(255, 138, 76)');
  await bare.context.close();
};

tests.comments = async (browser) => {
  const world = {};
  const { context, page } = await open(browser, themes[0], world, '/r/test/');
  await page.waitForSelector('.ember-card');
  // feed: the poster's name
  const by = page.locator('.ember-card a.ember-by').first();
  check('feed: poster name is a link', await by.getAttribute('href') === '/user/alice/');
  check('feed: deleted poster is not a link', await page.locator('.ember-card span.ember-by').count() > 0);
  await page.locator('.ember-card .ember-title').first().tap();
  await page.waitForSelector('.ember-post .ember-c');
  const c1 = page.locator('.ember-c[data-fullname="t1_c1"]');
  const shut = async (loc) => (await loc.getAttribute('class')).includes('ember-c-shut');
  check('comment starts open', !(await shut(c1)));
  check('AutoModerator starts folded', await shut(page.locator('.ember-c[data-fullname="t1_c7"]')));
  check('commenter name is a link', await c1.locator('> .ember-c-head a.ember-c-author').getAttribute('href') === '/user/carol/');
  check('deleted commenter is not a link', await page.locator('.ember-c[data-fullname="t1_c4"] > .ember-c-head span.ember-c-author').count() === 1);
  // vote, reply, save do not fold
  await c1.locator('> .ember-c-actions .ember-arrow.up').tap();
  await page.waitForTimeout(150);
  check('vote does not fold', !(await shut(c1)));
  check('vote was sent', world.log.some((l) => l.startsWith('POST /api/vote')));
  await c1.locator('> .ember-c-actions .ember-save').tap();
  check('save does not fold', !(await shut(c1)));
  await c1.locator('> .ember-c-actions .ember-c-reply').tap();
  check('reply does not fold', !(await shut(c1)) && await c1.locator('> .ember-c-editor textarea').count() === 1);
  await c1.locator('> .ember-c-editor textarea').tap();
  check('typing box does not fold', !(await shut(c1)));
  await c1.locator('> .ember-c-editor .ember-editor-cancel').tap();
  // hidden text: first tap uncovers, does not fold
  await c1.locator('> .ember-c-body .md-spoiler-text').tap();
  check('spoiler tap uncovers', await c1.locator('> .ember-c-body .md-spoiler-text.revealed').count() === 1);
  check('spoiler tap does not fold', !(await shut(c1)));
  // a tap on the words does nothing; the arrow folds with replies, the folded line opens
  await c1.locator('> .ember-c-body p').tap({ position: { x: 5, y: 5 } });
  check('body tap does not fold', !(await shut(c1)));
  await c1.locator('> .ember-c-head .ember-c-fold').tap();
  check('the arrow folds', await shut(c1));
  check('replies hidden with it', !(await page.locator('.ember-c[data-fullname="t1_c2"]').isVisible()));
  check('folded line says how many', (await c1.locator('> .ember-c-head .ember-c-folded').textContent()) === '2 replies hidden', await c1.locator('> .ember-c-head .ember-c-folded').textContent());
  await c1.locator('> .ember-c-head .ember-c-author').tap();   // even the name opens a folded comment
  check('folded line (name) opens it', !(await shut(c1)) && page.url().includes('/comments/'));
  await c1.locator('> .ember-c-head .ember-c-age').tap();
  check('the top line of an open comment does not fold it', !(await shut(c1)));
  await c1.locator('> .ember-c-head .ember-c-fold').tap();
  await c1.locator('> .ember-c-head .ember-c-age').tap();
  check('the top line of a folded one opens it', !(await shut(c1)));
  // a nested reply folds alone
  const c2 = page.locator('.ember-c[data-fullname="t1_c2"]');
  await c2.locator('> .ember-c-head .ember-c-fold').tap();
  check('reply folds alone', await shut(c2) && !(await shut(c1)));
  await c2.locator('> .ember-c-head').tap();
  check('and its folded line opens it', !(await shut(c2)));
  // selecting text must not fold
  await page.evaluate(() => {
    const p = document.querySelector('.ember-c[data-fullname="t1_c1"] > .ember-c-body p');
    const range = document.createRange(); range.selectNodeContents(p);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
  });
  await page.waitForTimeout(50);
  await page.evaluate(() => document.querySelector('.ember-c[data-fullname="t1_c1"] > .ember-c-body p').click());
  check('tap with text selected does not fold', !(await shut(c1)));
  await page.evaluate(() => getSelection().removeAllRanges());
  await page.waitForTimeout(800);
  // long comment folded from half-way down: its top line comes back into view
  const c5 = page.locator('.ember-c[data-fullname="t1_c5"]');
  await page.evaluate(() => {
    const post = document.querySelector('.ember-post-over');
    const c = document.querySelector('.ember-c[data-fullname="t1_c5"]');
    post.scrollTop += c.getBoundingClientRect().top + 600;
  });
  await page.waitForTimeout(100);
  await page.evaluate(() => {
    // (Its arrow is above the screen by now; it is pressed all the same.)
    document.querySelector('.ember-c[data-fullname="t1_c5"] > .ember-c-head .ember-c-fold').click();
  });
  await page.waitForTimeout(100);
  const top = await page.evaluate(() => document.querySelector('.ember-c[data-fullname="t1_c5"] > .ember-c-head').getBoundingClientRect().top);
  check('long comment folded: head in view', await shut(c5) && top >= -1 && top < 800, top);
  await page.evaluate(() => { document.querySelector('.ember-post-over').scrollTop = 0; });
  // link inside a comment does its own job
  const y0 = 0;
  await Promise.all([page.waitForURL('https://example.com/in-comment'), c1.locator('> .ember-c-body a').tap()]);
  check('link in comment navigates', page.url() === 'https://example.com/in-comment');
  await page.goBack();
  await page.waitForSelector('.ember-post .ember-c');
  check('back from link: post again', page.url().includes('/comments/p1/'));
  // commenter's name opens the profile; Back returns to the same place
  await page.evaluate(() => { window.scrollTo(0, 300); const o = document.querySelector('.ember-post-over'); if (o) o.scrollTop = 300; });
  await page.waitForTimeout(400);
  const before = await page.evaluate(() => { const o = document.querySelector('.ember-post-over'); return o ? o.scrollTop : window.scrollY; });
  const dave = page.locator('.ember-c[data-fullname="t1_c2"] > .ember-c-head a.ember-c-author');
  await Promise.all([page.waitForURL('**/user/dave/'), dave.tap()]);
  await page.waitForSelector('.ember-pc');
  check('name opened the profile', page.url().endsWith('/user/dave/'));
  check('profile: posts are cards', await page.locator('#siteTable > .ember-card').count() === 3);
  check('profile: comments are drawn as comments', await page.locator('#siteTable > .ember-pc').count() === 3);
  check('profile: comment parts', await page.locator('.ember-pc .ember-pc-title').first().textContent() === 'Post number 1 with a title' &&
    await page.locator('.ember-pc .ember-sub').first().textContent() === 'r/test' &&
    await page.locator('.ember-pc .ember-c-author').first().textContent() === 'dave' &&
    (await page.locator('.ember-pc .ember-c-score').nth(1).textContent()) === '6 points' &&
    (await page.locator('.ember-pc .ember-c-score').first().textContent()) === '6 points', await page.locator('.ember-pc .ember-c-score').allTextContents());   // c1 was upvoted above: 5 + 1
  check('profile: comment text shown', await page.locator('.ember-pc > .ember-c-body').first().isVisible());
  check('profile: context link', (await page.locator('.ember-pc .ember-context').first().getAttribute('href')) === '/r/test/comments/p1/title_1/c1/?context=3');
  await page.goBack();
  await page.waitForSelector('.ember-post .ember-c');
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => { const o = document.querySelector('.ember-post-over'); return o ? o.scrollTop : window.scrollY; });
  check('back from profile: same post', page.url().includes('/comments/p1/'));
  check('back from profile: same place', Math.abs(after - before) < 40, { before, after });
  // post card at the top of the post: the poster's name
  const poster = page.locator('.ember-post-card a.ember-by');
  check('post card: poster link', await poster.getAttribute('href') === '/user/alice/');
  await Promise.all([page.waitForURL('**/user/alice/'), poster.tap()]);
  check('post card name opened profile', page.url().endsWith('/user/alice/'));
  // on the profile: tapping the comment card's post title opens the post over the page
  await page.waitForSelector('.ember-pc');
  await page.locator('.ember-pc .ember-pc-title').first().tap();
  await page.waitForSelector('.ember-post-over .ember-c');
  check('profile: title opens post over the page', page.url().includes('/comments/p1/title_1/') && !page.url().includes('c1'));
  await page.goBack();
  await page.waitForTimeout(300);
  check('profile still there after closing post', await page.locator('.ember-pc').count() === 3 && page.url().endsWith('/user/alice/'));
  await page.locator('.ember-pc .ember-context').first().tap();
  await page.waitForSelector('.ember-post-over .ember-c-focus');
  check('profile: context opens the comment thread', page.url().includes('/c1/'));
  await page.goBack();
  // feed: tapping the poster's name opens profile and Back returns to the feed
  await context.close();
  const two = await open(browser, themes[0], {}, '/r/test/');
  await two.page.waitForSelector('.ember-card');
  await Promise.all([two.page.waitForURL('**/user/alice/'), two.page.locator('.ember-card a.ember-by').first().tap()]);
  check('feed: name opens profile (not the post)', two.page.url().endsWith('/user/alice/'));
  await two.page.goBack();
  await two.page.waitForSelector('.ember-card');
  check('feed: back to the feed', two.page.url().endsWith('/r/test/'));
  await two.context.close();
};

// Reddit's own comment page (Fast loading off): the same taps
tests.redditComments = async (browser) => {
  const html = fs.readFileSync(__dirname + '/reddit-comments.html', 'utf8');
  const world = { noShell: /\/comments\//, noShellHtml: html };
  const { context, page } = await open(browser, themes[0], world, '/r/test/comments/p1/title_1/');
  await page.waitForSelector('.thing.comment.ember-done');
  const c = page.locator('.thing.comment[data-fullname="t1_c1"]');
  const collapsed = async () => (await c.getAttribute('class')).includes('collapsed') && !(await c.getAttribute('class')).includes('noncollapsed');
  await c.locator('> .entry .usertext-body p').first().tap({ position: { x: 4, y: 4 } });
  check('reddit page: body tap does not fold', !(await collapsed()));
  await c.locator('> .entry .tagline a.expand').tap();
  check('reddit page: the arrow folds', await collapsed());
  await c.locator('> .entry .tagline a.author').tap();
  check('reddit page: folded line (name) opens', !(await collapsed()) && page.url().includes('/comments/'));
  await c.locator('> .entry .ember-actions .ember-arrow.up').tap();
  check('reddit page: vote does not fold', !(await collapsed()));
  await Promise.all([page.waitForURL('**/user/carol/'), c.locator('> .entry .tagline a.author').tap()]);
  check('reddit page: name opens profile', page.url().endsWith('/user/carol/'));
  await context.close();
};

tests.submit = async (browser) => {
  let world = {};
  let { context, page } = await open(browser, themes[0], world, '/r/test/submit');
  await page.waitForSelector('.ember-submit');
  await page.waitForSelector('.ember-flair-field:not([hidden])');
  check('header', await page.locator('.ember-submit-head').textContent() === 'Post to r/Test');
  check('no subreddit chooser', await page.locator('#suggested-reddits, input[name="sr"]').count() === 0);
  check('three tabs', (await page.locator('.ember-tab').allTextContents()).join('|') === 'Text|Link|Image/Video');
  const vis = async (sel) => page.locator(sel).isVisible();
  check('text tab: only its fields', await vis('.ember-submit-title') && await vis('.ember-submit-text') && !(await vis('.ember-submit-url')) && !(await vis('.ember-choose')));
  await page.locator('.ember-tab').nth(1).tap();
  check('link tab: only its fields', await vis('.ember-submit-title') && !(await vis('.ember-submit-text')) && await vis('.ember-submit-url') && !(await vis('.ember-choose')));
  await page.locator('.ember-tab').nth(2).tap();
  check('media tab: only its fields', await vis('.ember-submit-title') && !(await vis('.ember-submit-text')) && !(await vis('.ember-submit-url')) && await vis('.ember-choose'));
  check('choose file button text', await page.locator('.ember-choose').textContent() === 'Choose file');
  check('told the app: no pull to refresh', (await notes(page, 'nopull')).some((n) => n.on === true));
  check('told the app: page is in', (await notes(page, 'fed')).length === 1);
  check('asked Reddit twice only', world.log.filter((l) => !l.includes('submit')).length === 2, world.log);
  // tick boxes
  check('tick boxes', (await page.locator('.ember-check-text').allTextContents()).join('|') === 'NSFW|Spoiler|Send replies to my inbox');
  check('replies ticked by default', await page.locator('.ember-check input').nth(2).isChecked() && !(await page.locator('.ember-check input').nth(0).isChecked()));
  // rules
  check('rules folded', !(await vis('.ember-rules')));
  await page.locator('.ember-rules-row').tap();
  await page.waitForSelector('.ember-rules-list');
  check('rules open', await vis('.ember-rules') && (await page.locator('.ember-rule-name').allTextContents()).join('|') === 'Be kind|No reposts');
  check('subreddit note shown with rules', (await page.locator('.ember-rules-note').textContent()).includes('Please read the rules'));
  await page.locator('.ember-rules-row').tap();
  check('rules fold again', !(await vis('.ember-rules')));
  // validation
  await page.locator('.ember-tab').nth(0).tap();
  await page.locator('.ember-submit-post').tap();
  check('empty title refused locally', (await page.locator('.ember-field-error').first().textContent()).includes('title') && world.posts.length === 0);
  await page.locator('.ember-tab').nth(1).tap();
  await page.locator('.ember-submit-title').fill('A link post');
  await page.locator('.ember-submit-url').fill('not a link');
  await page.locator('.ember-submit-post').tap();
  check('bad link refused locally', world.posts.length === 0 && (await page.locator('.ember-field-bad .ember-field-error').textContent()).includes('web address'));
  // title: counter, no line breaks, limit
  await page.locator('.ember-submit-title').fill('x'.repeat(400));
  check('title stops at 300', (await page.locator('.ember-submit-title').inputValue()).length === 300);
  // flair
  await page.locator('.ember-tab').nth(0).tap();
  await page.locator('.ember-submit-title').fill('My   first\npost');
  await page.locator('.ember-flair-row').tap();
  await page.waitForSelector('.ember-sheet');
  check('flair sheet rows', (await page.locator('.ember-sheet-row').allTextContents()).join('|') === 'No flair|Discussion|Custom|News');
  await page.goBack();                                 // the phone's Back button closes the sheet
  await page.waitForTimeout(200);
  check('Back closes the sheet, form stays', await page.locator('.ember-sheet').count() === 0 && await vis('.ember-submit') && page.url().endsWith('/submit'));
  check('form kept what was typed', (await page.locator('.ember-submit-title').inputValue()).startsWith('My'));
  await page.locator('.ember-flair-row').tap();
  await page.locator('.ember-sheet-row').nth(2).tap();
  await page.waitForTimeout(200);
  check('flair chosen', await page.locator('.ember-sheet').count() === 0 && (await page.locator('.ember-flair-row .ember-rowbutton-value').textContent()) === 'Custom');
  check('editable flair shows its box', await vis('.ember-flair-text') && await page.locator('.ember-flair-text').inputValue() === 'Custom');
  await page.locator('.ember-flair-text').fill('My words');
  await page.locator('.ember-submit-text').fill('Body text');
  await page.locator('.ember-check').nth(0).tap();
  // Reddit refuses: several reasons
  world.submit = { json: { errors: [['RATELIMIT', 'you are doing that too much. try again in 9 minutes.', 'ratelimit'], ['TOO_LONG', 'this is too long (max: 300)', 'title']] } };
  await page.locator('.ember-submit-post').tap();
  await page.waitForSelector('.ember-submit-error div');
  check('rate limit shown', (await page.locator('.ember-submit-error').textContent()).includes('try again in 9 minutes'));
  check('title error by the title', (await page.locator('.ember-field-bad .ember-field-error').first().textContent()).includes('max: 300'));
  check('button usable again', await page.locator('.ember-submit-post').textContent() === 'Post');
  let sent = world.posts[world.posts.length - 1];
  check('fields sent', sent.sr === 'test' && sent.kind === 'self' && sent.title === 'My first post' && sent.text === 'Body text' && sent.nsfw === 'true' && sent.spoiler === 'false' && sent.sendreplies === 'true' && sent.flair_id === 'f2' && sent.flair_text === 'My words' && sent.uh && sent.api_type === 'json', sent);
  world.submit = { json: { errors: [['SUBMIT_VALIDATION_FLAIR_REQUIRED', 'Your post must contain post flair.', 'flair']] } };
  await page.locator('.ember-submit-post').tap();
  await page.waitForSelector('.ember-flair-field.ember-field-bad');
  check('flair error by the flair row', (await page.locator('.ember-flair-field .ember-field-error').textContent()).includes('flair'));
  world.submit = { status: 500 };
  await page.locator('.ember-submit-post').tap();
  await page.waitForSelector('.ember-submit-error div');
  check('server error shown', (await page.locator('.ember-submit-error').textContent()).includes('500'));
  // a stale key: Reddit says 403 once, a fresh key is fetched, the post goes through
  world.submit = (fields, n) => (fields.uh === 'fresh456' ? null : { status: 403 });
  const count = world.posts.length;
  await Promise.all([page.waitForURL('**/comments/new1/**'), page.locator('.ember-submit-post').tap()]);
  check('stale key: retried once with the fresh key', world.posts.length === count + 2 && world.posts[world.posts.length - 1].uh === 'fresh456');
  check('went to the new post', page.url() === 'https://old.reddit.com/r/test/comments/new1/my_new_post/');
  await page.goBack().catch(() => {});
  await page.waitForTimeout(300);
  check('Back from the new post does not return to the form', !page.url().endsWith('/submit'), page.url());
  await context.close();

  // draft survives leaving and coming back; link post
  world = {};
  ({ context, page } = await open(browser, themes[0], world, '/r/test/'));
  await page.waitForSelector('.ember-card');
  await page.goto('https://old.reddit.com/r/test/submit');
  await page.waitForSelector('.ember-submit');
  await page.locator('.ember-tab').nth(1).tap();
  await page.locator('.ember-submit-title').fill('Kept title');
  await page.locator('.ember-submit-url').fill('example.com/page');
  await page.waitForTimeout(600);
  await page.goBack();
  await page.waitForSelector('.ember-card');
  await page.goForward();
  await page.waitForSelector('.ember-submit');
  check('draft kept', await page.locator('.ember-submit-title').inputValue() === 'Kept title' && await page.locator('.ember-submit-url').inputValue() === 'example.com/page' && await vis('.ember-submit-url'));
  await Promise.all([page.waitForURL('**/comments/new1/**'), page.locator('.ember-submit-post').tap()]);
  sent = world.posts[0];
  check('link post fields', sent.kind === 'link' && sent.url === 'https://example.com/page' && sent.title === 'Kept title' && !('text' in sent) && !('flair_id' in sent), sent);
  const draft = await page.evaluate(() => sessionStorage.getItem('ember-draft:test'));
  check('draft cleared after posting', draft === null);
  await context.close();

  // what the subreddit accepts
  world = { about: { kind: 't5', data: { display_name: 'TextOnly', submission_type: 'self', link_flair_enabled: false, spoilers_enabled: false, over18: true, user_is_banned: true } } };
  ({ context, page } = await open(browser, themes[0], world, '/r/textonly/submit'));
  await page.waitForFunction(() => document.querySelector('.ember-submit-head').textContent === 'Post to r/TextOnly');
  check('text-only subreddit: one tab', await page.locator('.ember-tab:visible').count() === 1);
  check('no flair row, no request for flairs', !(await vis('.ember-flair-row')) && !world.log.some((l) => l.includes('link_flair')));
  check('spoiler box hidden', await page.locator('.ember-check:visible').count() === 2);
  check('NSFW subreddit: box starts ticked', await page.locator('.ember-check input').nth(0).isChecked());
  check('ban notice', (await page.locator('.ember-submit-notice').textContent()).includes('banned'));
  await context.close();
  world = { about: null, flairs: null, noHash: true, loggedOut: true };
  ({ context, page } = await open(browser, themes[0], world, '/r/test/submit'));
  await page.waitForSelector('.ember-submit');
  await page.waitForTimeout(400);
  check('logged out: says so', (await page.locator('.ember-submit-notice').textContent()).includes('logged out'));
  check('about failed: form still usable', await page.locator('.ember-tab:visible').count() === 3 && !(await vis('.ember-flair-row')));
  // "Use Reddit's own form"
  await page.locator('.ember-submit-own').tap();
  check('own form: app asked', (await notes(page, 'noshell')).some((n) => n.path === '/r/test/submit'));
  await context.close();
};

// Found by review before 1.13 went out.
tests.review = async (browser) => {
  let world = {};
  let { context, page } = await open(browser, themes[9], world, '/r/test/');
  await page.waitForSelector('.ember-card');
  await page.locator('.ember-card .ember-title').first().tap();
  await page.waitForSelector('.ember-post .ember-c');
  const c1 = page.locator('.ember-c[data-fullname="t1_c1"]');
  const shut = async (loc) => (await loc.getAttribute('class')).includes('ember-c-shut');
  // text selected a while ago: the real tap that puts the selection away must not fold
  await page.evaluate(() => {
    const p = document.querySelector('.ember-c[data-fullname="t1_c1"] > .ember-c-body p');
    const range = document.createRange(); range.selectNodeContents(p);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
  });
  await page.waitForTimeout(1500);
  await c1.locator('> .ember-c-body p').tap({ position: { x: 5, y: 5 } });
  await page.waitForTimeout(200);
  check('tap that ends an old selection does not fold', !(await shut(c1)));
  await page.evaluate(() => getSelection().removeAllRanges());
  await page.waitForTimeout(800);
  await c1.locator('> .ember-c-body p').tap({ position: { x: 5, y: 5 } });
  check('nor does the next tap', !(await shut(c1)));
  // order of comments: Ember's own list, not a <select>
  check('no <select> for the order', await page.locator('.ember-post select').count() === 0);
  const before = page.url();
  await page.locator('.ember-sort').tap();
  await page.waitForSelector('.ember-sheet');
  check('order list', (await page.locator('.ember-sheet-row').allTextContents()).join('|') === 'Top|Best|New|Controversial|Old|Q&A');
  check('order list: current one marked', await page.locator('.ember-sheet-row.ember-sheet-on').textContent() === 'Top' && await page.locator('.ember-sort').textContent() === 'Top');
  check('order list follows the theme', await css(page, '.ember-sheet', 'backgroundColor') !== 'rgb(0, 0, 0)');
  await page.goBack();
  await page.waitForTimeout(200);
  check('Back closes the order list, post stays', await page.locator('.ember-sheet').count() === 0 && await page.locator('.ember-post .ember-c').count() > 0 && page.url() === before);
  world.log.length = 0;
  await page.locator('.ember-sort').tap();
  await page.locator('.ember-sheet-row', { hasText: 'New' }).tap();
  await page.waitForFunction(() => document.querySelector('.ember-sort') && document.querySelector('.ember-sort').textContent === 'New');
  await page.waitForSelector('.ember-post .ember-c');
  check('order chosen: one request, with the order', world.log.filter((l) => l.includes('.json')).length === 1 && world.log.some((l) => l.includes('sort=new')), world.log);
  check('order chosen: post still open', await page.locator('.ember-sheet').count() === 0 && page.url() === before);
  await context.close();

  // rules stay when the subreddit's details arrive after them
  world = {};
  ({ context, page } = await open(browser, themes[0], world, '/r/test/submit'));
  await page.waitForSelector('.ember-submit');
  await page.locator('.ember-rules-row').tap();
  await page.waitForSelector('.ember-rules-list');
  await page.waitForTimeout(600);
  check('rules still listed', await page.locator('.ember-rule-name').count() === 2);
  // closing a list twice in one go leaves the form in place
  await page.waitForSelector('.ember-flair-row:visible');
  await page.locator('.ember-flair-row').tap();
  await page.waitForSelector('.ember-sheet');
  await page.evaluate(() => { const b = document.querySelector('.ember-sheet-close'); b.click(); b.click(); });
  await page.waitForTimeout(300);
  check('double close: still on the form', await page.locator('.ember-submit').count() === 1 && page.url().endsWith('/r/test/submit') && await page.locator('.ember-sheet').count() === 0);
  // flair text is only sent where you may write it
  await page.locator('.ember-submit-title').fill('With flair');
  await page.locator('.ember-flair-row').tap();
  await page.locator('.ember-sheet-row').nth(1).tap();
  await page.waitForTimeout(200);
  world.submit = { json: { errors: [['RATELIMIT', 'you are doing that too much. try again in 2 minutes.', 'ratelimit']] } };
  await page.locator('.ember-submit-post').tap();
  await page.waitForFunction(() => document.querySelector('.ember-submit-error').textContent.length > 0);
  check('fixed flair: its words are not sent', world.posts[0].flair_id && !('flair_text' in world.posts[0]), world.posts[0]);
  await context.close();

  // a subreddit that wants a flair, when the list of flairs did not arrive the first time
  world = { flairs: null };
  ({ context, page } = await open(browser, themes[0], world, '/r/test/submit'));
  await page.waitForSelector('.ember-submit');
  await page.waitForTimeout(400);
  await page.locator('.ember-submit-title').fill('Needs flair');
  world.submit = { json: { errors: [['SUBMIT_VALIDATION_FLAIR_REQUIRED', 'Your post must contain post flair.', 'flair']] } };
  world.flairs = undefined;       // Reddit answers this time
  world.log.length = 0;
  await page.locator('.ember-submit-post').tap();
  await page.waitForSelector('.ember-flair-row:visible');
  check('flair wanted: the list is fetched once and offered', world.log.filter((l) => l.includes('link_flair')).length === 1 && (await page.locator('.ember-field-bad .ember-field-error').textContent()).includes('flair'));
  await context.close();
  world = { flairs: null };
  ({ context, page } = await open(browser, themes[0], world, '/r/test/submit'));
  await page.waitForSelector('.ember-submit');
  await page.waitForTimeout(400);
  await page.locator('.ember-submit-title').fill('Needs flair');
  world.submit = { json: { errors: [['SUBMIT_VALIDATION_FLAIR_REQUIRED', 'Your post must contain post flair.', 'flair']] } };
  world.log.length = 0;
  await page.locator('.ember-submit-post').tap();
  await page.waitForFunction(() => /did not give Ember its list/.test(document.querySelector('.ember-submit-error').textContent));
  await page.locator('.ember-submit-post').tap();
  await page.waitForTimeout(400);
  check('flair wanted, no list: says so, asks once only', world.log.filter((l) => l.includes('link_flair')).length === 1 && await page.locator('.ember-submit-own.ember-submit-own-on').count() === 1, world.log);
  await context.close();

  // a link to the form can carry a title and a link
  world = {};
  ({ context, page } = await open(browser, themes[0], world, '/r/test/submit?title=Hello%20there&url=https%3A%2F%2Fexample.com%2Fa'));
  await page.waitForSelector('.ember-submit');
  check('form filled from its address', await page.locator('.ember-submit-title').inputValue() === 'Hello there' && await page.locator('.ember-submit-url').inputValue() === 'https://example.com/a' && await page.locator('.ember-submit-url').isVisible());
  // Back from the new post goes to the subreddit
  await Promise.all([page.waitForURL('**/comments/new1/**'), page.locator('.ember-submit-post').tap()]);
  await page.goBack();
  await page.waitForSelector('.ember-card');
  check('Back from the new post: the subreddit', new URL(page.url()).pathname === '/r/test/');
  await context.close();

  // a picture that went up is not sent again when Reddit refuses the post
  world = { cors: true };
  ({ context, page } = await open(browser, themes[0], world, '/r/test/submit'));
  await page.waitForSelector('.ember-submit');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.locator('.ember-tab').nth(2).tap();
  await page.locator('.ember-submit-title').fill('A picture');
  await page.locator('.ember-file-input').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
  world.submit = (fields, n) => (n === 1 ? { json: { errors: [['RATELIMIT', 'you are doing that too much. try again in 1 minute.', 'ratelimit']] } } : null);
  world.ws = (ws) => { setTimeout(() => ws.send(JSON.stringify({ type: 'success', payload: { redirect: 'https://www.reddit.com/r/test/comments/img1/a_picture/' } })), 200); };
  await page.locator('.ember-submit-post').tap();
  await page.waitForFunction(() => document.querySelector('.ember-submit-error').textContent.length > 0);
  await Promise.all([page.waitForURL('**/comments/img1/**'), page.locator('.ember-submit-post').tap()]);
  check('refused then posted: the file went up once', world.leases === 1 && world.uploads.length === 1 && world.posts.length === 2 && world.posts[0].url === world.posts[1].url, [world.leases, world.uploads.length]);
  await context.close();
};

tests.upload = async (browser) => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  for (const cors of [true, false]) {
    const tag = cors ? 'upload (store answers this page)' : 'upload (store does not answer this page)';
    const world = { cors };
    const { context, page } = await open(browser, themes[0], world, '/r/test/submit');
    await page.waitForSelector('.ember-submit');
    world.ws = (ws) => {
      setTimeout(() => ws.send(JSON.stringify({ type: 'success', payload: { redirect: 'https://www.reddit.com/r/test/comments/img1/a_picture/' } })), 300);
    };
    await page.locator('.ember-tab').nth(2).tap();
    await page.locator('.ember-submit-title').fill('A picture');
    await page.locator('.ember-submit-post').tap();
    check(tag + ': no file refused locally', (await page.locator('.ember-field-bad .ember-field-error').textContent()).includes('Choose a picture'));
    // a file Reddit does not take
    await page.locator('.ember-file-input').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    check(tag + ': wrong kind of file refused', (await page.locator('.ember-field-bad .ember-field-error').textContent()).includes('does not take this kind'));
    await page.locator('.ember-file-input').setInputFiles({ name: 'my pic (1).png', mimeType: 'image/png', buffer: png });
    await page.waitForSelector('img.ember-chosen-preview');
    check(tag + ': preview and name shown', (await page.locator('.ember-chosen-name').textContent()).includes('my pic (1).png') && await page.locator('.ember-choose').textContent() === 'Choose another file');
    await Promise.all([page.waitForURL('**/comments/img1/**'), page.locator('.ember-submit-post').tap()]);
    const sent = world.posts[0];
    check(tag + ': one lease, one upload', world.leases === 1 && world.uploads.length === (cors ? 1 : 1), { leases: world.leases, uploads: world.uploads.length });
    check(tag + ': upload carried Reddit\'s fields then the file', /name="key"[\s\S]*name="file"; filename="my_pic_1_.png"/.test(world.uploads[world.uploads.length - 1].text), world.uploads[world.uploads.length - 1].text.slice(0, 300));
    check(tag + ': post fields', sent.kind === 'image' && /^https:\/\/reddit-uploaded-media\.s3-accelerate\.amazonaws\.com\/rte_images\//.test(sent.url) && sent.title === 'A picture' && sent.sr === 'test', sent);
    check(tag + ': went to the new post', page.url() === 'https://old.reddit.com/r/test/comments/img1/a_picture/');
    await context.close();
  }
  // a video: a still picture is made (or a plain one) and uploaded too
  let world = { cors: true, ws: (ws) => {} };
  let { context, page } = await open(browser, themes[0], world, '/r/test/submit');
  await page.waitForSelector('.ember-submit');
  await page.locator('.ember-tab').nth(2).tap();
  await page.locator('.ember-submit-title').fill('A video');
  await page.locator('.ember-file-input').setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(5000, 1) });
  await page.waitForSelector('video.ember-chosen-preview');
  // no word from Reddit's side channel: after the wait the app goes to the subreddit's newest posts
  await page.evaluate(() => { const real = window.setTimeout; window.setTimeout = (f, ms) => real(f, ms === 45000 ? 500 : ms); });
  await Promise.all([page.waitForURL('**/r/test/new/'), page.locator('.ember-submit-post').tap()]);
  let sent = world.posts[0];
  check('video: two leases, two uploads', world.leases === 2 && world.uploads.length === 2, { l: world.leases, u: world.uploads.length });
  check('video: post fields', sent.kind === 'video' && /amazonaws\.com\/rte_images\//.test(sent.url) && /amazonaws\.com\/rte_images\//.test(sent.video_poster_url) && sent.url !== sent.video_poster_url, sent);
  check('video: poster is a jpeg', /filename="poster.jpg"/.test(world.uploads[1].text) && /image\/jpeg/.test(world.uploads[1].text));
  await context.close();
  // Reddit will not hand out a place for the file
  world = { cors: true, asset: 404 };
  ({ context, page } = await open(browser, themes[0], world, '/r/test/submit'));
  await page.waitForSelector('.ember-submit');
  await page.locator('.ember-tab').nth(2).tap();
  await page.locator('.ember-submit-title').fill('A picture');
  await page.locator('.ember-file-input').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
  await page.locator('.ember-submit-post').tap();
  await page.waitForSelector('.ember-submit-error div');
  check('no lease: says so and points at Reddit\'s form', (await page.locator('.ember-submit-error').textContent()).includes('Use Reddit\'s own form') && await page.locator('.ember-submit-own-on').count() === 1 && world.posts.length === 0);
  check('no lease: form usable again', await page.locator('.ember-submit-post').textContent() === 'Post' && !(await page.locator('.ember-submit-title').isDisabled()));
  // the store refuses the file
  world.asset = 200; world.storeStatus = 403;
  await page.locator('.ember-submit-post').tap();
  await page.waitForFunction(() => /refused the upload/.test(document.querySelector('.ember-submit-error').textContent));
  check('store refused: said so, nothing posted', world.posts.length === 0);
  // Reddit takes the post, then says the file failed
  world.storeStatus = 0;
  world.ws = (ws) => { setTimeout(() => ws.send(JSON.stringify({ type: 'failed', payload: {} })), 200); };
  await page.locator('.ember-submit-post').tap();
  await page.waitForFunction(() => /could not use that file/.test(document.querySelector('.ember-submit-error').textContent));
  check('processing failed: said so, stays on the form', page.url().endsWith('/submit') && world.posts.length === 1);
  await context.close();
  // too large
  ({ context, page } = await open(browser, themes[0], { cors: true }, '/r/test/submit'));
  await page.waitForSelector('.ember-submit');
  await page.locator('.ember-tab').nth(2).tap();
  await page.locator('.ember-file-input').setInputFiles({ name: 'big.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(21 * 1024 * 1024, 1) });
  check('too large: refused locally with the limit', (await page.locator('.ember-field-bad .ember-field-error').textContent()).includes('up to 20 MB'));
  await context.close();
};

// The menu's mark and the place kept for it, "back to top" in the bar at the foot, and toTop().
tests.nav = async (browser) => {
  const amoled = themes[0];
  const light = themes.find((t) => t.light);
  const world = { feedSize: 60 };
  const { context, page } = await open(browser, amoled, world, '/r/test/#ember-menu');
  await page.waitForSelector('.ember-card');
  check('menu mark: taken off the address', page.url() === 'https://old.reddit.com/r/test/', page.url());
  check('menu mark: noted with the history step', await page.evaluate(() => history.state && history.state.menu === 1));
  check('menu mark: Reddit never saw it', !world.log.some((l) => l.includes('ember-menu')));
  const asked = () => world.log.filter((l) => l === 'GET /r/test/' ).length;
  const before = asked();

  // ---- the button
  // The tab is there all the time, also where there is no top to go back to.
  const there = () => page.evaluate(() => { const b = document.getElementById('ember-totop'); return !!b && getComputedStyle(b).visibility === 'visible'; });
  check('top button: there at the top too', await there());
  await page.evaluate(() => window.scrollTo(0, 3000));
  await page.waitForTimeout(350);
  check('top button: there a good way down', await there() && await page.locator('#ember-totop').isVisible());
  // a small tab in the corner; what is above it and beside it is the page's
  const clear = async (where) => {
    const tab = await page.evaluate(() => {
      const t = document.getElementById('ember-totop').getBoundingClientRect();
      const f = document.querySelector('#ember-totop .ember-corner').getBoundingClientRect();
      const mid = document.elementFromPoint(window.innerWidth / 2, window.innerHeight - 10);
      return { right: window.innerWidth - t.right, bottom: window.innerHeight - t.bottom, w: Math.round(t.width), h: Math.round(t.height), drawn: [Math.round(f.width), Math.round(f.height), Math.round(window.innerHeight - f.bottom)].join(), between: !!mid && !mid.closest('#ember-foot') };
    });
    check('tabs: in the very corner (' + where + ')', tab.right === 0 && tab.bottom === 0, tab);
    check('tabs: small, and a finger hits just what is drawn (' + where + ')', tab.w === 38 && tab.h === 36 && tab.drawn === '38,36,0', tab);
    check('tabs: between them there is only the page (' + where + ')', tab.between, tab);
  };
  await clear('feed 412');
  await page.setViewportSize({ width: 360, height: 760 });
  await page.waitForTimeout(150);
  await clear('feed 360');
  await page.setViewportSize({ width: 412, height: 880 });
  await page.waitForTimeout(150);
  check('top button: theme colours only', Object.keys(await strayColours(page, amoled)).length === 0, await strayColours(page, amoled));
  if (SHOTS) await page.screenshot({ path: SHOTS + '/totop-feed-amoled.png' });
  await page.evaluate((t) => window.__ember.setTheme(t), light);
  await page.waitForTimeout(100);
  check('top button: theme colours only (light)', Object.keys(await strayColours(page, light)).length === 0, await strayColours(page, light));
  if (SHOTS) await page.screenshot({ path: SHOTS + '/totop-feed-light.png' });
  await page.evaluate((t) => window.__ember.setTheme(t), amoled);

  // ---- the place is kept for the menu
  const y1 = await page.evaluate(() => window.scrollY);
  await page.goto('https://old.reddit.com/r/other/#ember-menu');
  await page.waitForSelector('.ember-card');
  check('another feed starts at its top', await page.evaluate(() => window.scrollY) === 0);
  await page.goto('https://old.reddit.com/r/test/#ember-menu');
  await page.waitForSelector('.ember-card');
  await page.waitForTimeout(600);
  const y2 = await page.evaluate(() => window.scrollY);
  check('menu return: back at the place you left', Math.abs(y2 - y1) < 6, [y1, y2]);
  // (The log counts the page itself, which the app answers with its bare page, and the request ember.js makes.)
  check('menu return: Reddit was not asked again so soon', asked() === before + 1, [before, asked()]);
  check('menu return: mark taken off again', page.url() === 'https://old.reddit.com/r/test/');
  check('menu return: button shows at once', await there());
  // A second round trip keeps working (the place was noted again on leaving).
  await page.evaluate(() => window.scrollTo(0, 4200));
  await page.waitForTimeout(200);
  await page.goto('https://old.reddit.com/r/other/#ember-menu');
  await page.waitForSelector('.ember-card');
  await page.goto('https://old.reddit.com/r/test/#ember-menu');
  await page.waitForSelector('.ember-card');
  await page.waitForTimeout(600);
  check('menu return: second time too', Math.abs(await page.evaluate(() => window.scrollY) - 4200) < 6, await page.evaluate(() => window.scrollY));
  // Arriving by a link (no mark) is a new visit: the top.
  await page.goto('https://old.reddit.com/r/other/#ember-menu');
  await page.waitForSelector('.ember-card');
  await page.goto('https://old.reddit.com/r/test/');
  await page.waitForSelector('.ember-card');
  await page.waitForTimeout(500);
  check('arriving by a link starts at the top', await page.evaluate(() => window.scrollY) === 0);
  // ...and scrolling there does not disturb the place kept for the menu.
  await page.evaluate(() => window.scrollTo(0, 900));
  await page.waitForTimeout(200);
  await page.goto('https://old.reddit.com/r/other/#ember-menu');
  await page.waitForSelector('.ember-card');
  await page.goto('https://old.reddit.com/r/test/#ember-menu');
  await page.waitForSelector('.ember-card');
  await page.waitForTimeout(600);
  check('a visit by link does not move the menu\'s place', Math.abs(await page.evaluate(() => window.scrollY) - 4200) < 6, await page.evaluate(() => window.scrollY));

  // ---- a feed left at its very top is opened as usual, so it is brought up to date
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  await page.goto('https://old.reddit.com/r/other/#ember-menu');
  await page.waitForSelector('.ember-card');
  const t0 = asked();
  await page.goto('https://old.reddit.com/r/test/#ember-menu');
  await page.waitForSelector('.ember-card');
  await page.waitForTimeout(400);
  check('menu return to a feed left at its top: Reddit is asked for the newest', asked() === t0 + 2, [t0, asked()]);
  // ---- the second mark: a fresh start, and the place is forgotten
  await page.evaluate(() => window.scrollTo(0, 3300));
  await page.waitForTimeout(200);
  await page.goto('https://old.reddit.com/r/other/#ember-menu');
  await page.waitForSelector('.ember-card');
  await page.goto('https://old.reddit.com/r/test/#ember-menu-new');
  await page.waitForSelector('.ember-card');
  await page.waitForTimeout(500);
  check('fresh-start mark: taken off the address', page.url() === 'https://old.reddit.com/r/test/', page.url());
  check('fresh-start mark: at the top', await page.evaluate(() => window.scrollY) === 0);
  check('fresh-start mark: still the menu\'s feed', await page.evaluate(() => history.state && history.state.menu === 1));
  await page.goto('https://old.reddit.com/r/other/#ember-menu');
  await page.waitForSelector('.ember-card');
  await page.goto('https://old.reddit.com/r/test/#ember-menu');
  await page.waitForSelector('.ember-card');
  await page.waitForTimeout(500);
  check('fresh-start mark: the old place is not put back later', await page.evaluate(() => window.scrollY) === 0, await page.evaluate(() => window.scrollY));
  // ---- the note the app leaves when the page is already at the address
  await page.evaluate(() => window.scrollTo(0, 2600));
  await page.waitForTimeout(200);
  await page.evaluate(() => sessionStorage.setItem('ember-menu-next', location.pathname + location.search));
  await page.reload();
  await page.waitForSelector('.ember-card');
  await page.waitForTimeout(400);
  check('reload with the note: at the top, as the menu\'s feed', await page.evaluate(() => window.scrollY === 0 && history.state && history.state.menu === 1 && !sessionStorage.getItem('ember-menu-next')));
  // ---- "Clear cache" (and a change of login) voids every kept place
  await page.evaluate(() => window.scrollTo(0, 3100));
  await page.waitForTimeout(200);
  await page.goto('https://old.reddit.com/r/other/#ember-menu');
  await page.waitForSelector('.ember-card');
  await page.evaluate(() => window.__ember.clearCache(7));
  await page.waitForTimeout(300);
  await page.goto('https://old.reddit.com/r/test/#ember-menu');
  await page.waitForSelector('.ember-card');
  await page.waitForTimeout(500);
  check('after Clear cache: no place is put back', await page.evaluate(() => window.scrollY) === 0, await page.evaluate(() => window.scrollY));
  // put the page back where the next checks expect it
  await page.evaluate(() => window.scrollTo(0, 4200));
  await page.waitForTimeout(200);
  await page.goto('https://old.reddit.com/r/other/#ember-menu');
  await page.waitForSelector('.ember-card');
  await page.goto('https://old.reddit.com/r/test/#ember-menu');
  await page.waitForSelector('.ember-card');
  await page.waitForTimeout(500);

  // ---- a refresh starts the feed again from the top, with fresh posts
  const n0 = asked();
  await page.reload();
  await page.waitForSelector('.ember-card');
  await page.waitForTimeout(500);
  check('refresh: at the top', await page.evaluate(() => window.scrollY) === 0);
  check('refresh: Reddit was asked once', asked() === n0 + 2, [n0, asked()]);
  check('refresh: still the menu\'s feed', await page.evaluate(() => history.state && history.state.menu === 1));

  // ---- a refresh Reddit refuses: the saved copy stays and a message says so
  world.feedStatus = 429;
  await page.reload();
  await page.waitForSelector('.ember-card');
  await page.waitForTimeout(300);
  check('refused refresh: saved copy shown', await page.locator('.ember-card').count() > 5);
  check('refused refresh: a message says so', /slow down/i.test(await page.locator('#ember-toast').textContent()), await page.locator('#ember-toast').textContent());
  check('refused refresh: the app is told', (await notes(page, 'fed')).some((n) => n.ok === false && n.status === 429));
  world.feedStatus = 0;
  await page.evaluate(() => localStorage.removeItem('ember-slow'));

  // ---- toTop(), as the title bar uses it
  await page.evaluate(() => window.scrollTo(0, 9000));
  await page.waitForTimeout(200);
  check('toTop: sets off', await page.evaluate(() => window.__ember.toTop()) === 'moved');
  await page.waitForFunction(() => window.scrollY === 0, null, { timeout: 4000 }).catch(() => {});
  check('toTop: arrives', await page.evaluate(() => window.scrollY) === 0, await page.evaluate(() => window.scrollY));
  check('toTop: says so when already there', await page.evaluate(() => window.__ember.toTop()) === 'top');
  await page.waitForTimeout(300);
  check('top button: still there at the top', await there());
  // at the very end of the feed nothing stays under the button
  await page.evaluate(() => window.scrollTo(0, 3000));
  await page.waitForTimeout(300);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(400);
  check('top button: clear of the last line of the feed', await page.evaluate(() => {
    const b = document.getElementById('ember-totop').getBoundingClientRect();
    const more = document.querySelector('.ember-more').getBoundingClientRect();
    return more.bottom <= b.top + 1;
  }));
  // tapping the button
  await page.evaluate(() => window.scrollTo(0, 3000));
  await page.waitForTimeout(350);
  await page.locator('#ember-totop').tap();
  await page.waitForFunction(() => window.scrollY === 0, null, { timeout: 4000 }).catch(() => {});
  check('top button: a tap goes to the top', await page.evaluate(() => window.scrollY) === 0);
  check('top button: a tap opens nothing', !page.url().includes('/comments/'));

  // ---- inside a post open over the feed
  await page.locator('.ember-card .ember-title').first().tap();
  await page.waitForSelector('.ember-post .ember-c');
  check('post: toTop at its top', await page.evaluate(() => window.__ember.toTop()) === 'top');
  check('post: the button is there at its top', await there());
  await page.evaluate(() => { document.querySelector('.ember-post-over').scrollTop = 2400; });
  await page.waitForTimeout(350);
  const deep = await page.evaluate(() => document.querySelector('.ember-post-over').scrollTop);
  if (deep > 1800) {
    check('post: and a good way down', await there());
    await clear('post 412');
    if (SHOTS) await page.screenshot({ path: SHOTS + '/totop-post-amoled.png' });
    await page.locator('#ember-totop').tap();
    await page.waitForFunction(() => document.querySelector('.ember-post-over').scrollTop === 0, null, { timeout: 4000 }).catch(() => {});
    check('post: a tap goes to its top', await page.evaluate(() => document.querySelector('.ember-post-over').scrollTop) === 0);
  } else {
    check('post: long enough to test', false, deep);
  }
  // a comment box open: the button keeps out of the way
  await page.evaluate(() => { document.querySelector('.ember-post-over').scrollTop = 2400; });
  await page.waitForTimeout(350);
  await page.evaluate(() => { document.querySelector('.ember-post-over').scrollTop = 0; });
  await page.waitForTimeout(200);
  await page.goBack();
  await page.waitForTimeout(300);
  check('back on the feed, at the top: there', await there());
  await context.close();

  // ---- the swipe that opens the menu, on every kind of page
  const swipeRight = async (pg, x, y) => {
    const cdp = await pg.context().newCDPSession(pg);
    await pg.evaluate(() => { window.__notes.length = 0; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + i * 20, y: y + i }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await pg.waitForTimeout(80);
    await cdp.detach();
    return (await notes(pg, 'menu')).length;
  };
  const swipeDown = async (pg, x, y) => {
    const cdp = await pg.context().newCDPSession(pg);
    await pg.evaluate(() => { window.__notes.length = 0; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + i * 3, y: y + i * 20 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await pg.waitForTimeout(80);
    await cdp.detach();
    return (await notes(pg, 'menu')).length;
  };
  const places = [
    ['feed', '/r/test/', '.ember-card'], ['profile', '/user/alice/', '.ember-card'],
    ['new post form', '/r/test/submit', 'body'], ['preferences', '/prefs/', '.content'],
    ['preferences: apps', '/prefs/apps/', '.content'], ['preferences: friends', '/prefs/friends/', '.content'],
    ['preferences: password', '/prefs/update/', '.content'], ['preferences: delete', '/prefs/deactivate/', '.content']
  ];
  for (const [name, path, wait] of places) {
    const o = await open(browser, amoled, {}, path);
    await o.page.waitForSelector(wait);
    await o.page.waitForTimeout(400);
    let opened = 0;
    const tries = [[20, 200], [100, 330], [190, 470], [60, 610], [150, 760]];
    const missed = [];
    for (const [x, y] of tries) {
      if (await swipeRight(o.page, x, y) === 1) opened++; else missed.push([x, y]);
    }
    check('swipe opens the menu on ' + name + ' (five places down the left half)', opened === tries.length, missed);
    check('a swipe from the right half opens it too (1.24), on ' + name, await swipeRight(o.page, 260, 400) === 1);
    check('scrolling down does not, on ' + name, await swipeDown(o.page, 80, 300) === 0);
    if (name === 'new post form') {
      // The box you are typing in keeps its sideways drags (they move the cursor).
      await o.page.locator('.ember-submit-title').tap();
      const box = await o.page.locator('.ember-submit-title').boundingBox();
      check('a swipe inside the box being typed in does not open the menu', await swipeRight(o.page, box.x + 20, box.y + box.height / 2) === 0);
      check('...but one beside it still does', await swipeRight(o.page, 60, box.y + box.height + 150) === 1);
    }
    if (name === 'feed') {
      await o.page.locator('.ember-card .ember-title').first().tap();
      await o.page.waitForSelector('.ember-post .ember-c');
      check('a swipe from the left side of an open post does not open the menu', await swipeRight(o.page, 60, 500) === 0);
      check('scrolling a post does not', await swipeDown(o.page, 80, 300) === 0);
    }
    await o.context.close();
  }

  // ---- not on pages whose bottom edge belongs to a form
  for (const path of ['/r/test/submit', '/prefs/']) {
    const w = {};
    const o = await open(browser, amoled, w, path);
    await o.page.waitForTimeout(500);
    await o.page.evaluate(() => { document.body.style.minHeight = '9000px'; window.scrollTo(0, 5000); });
    await o.page.waitForTimeout(300);
    check('no top button on ' + path, await o.page.evaluate(() => !document.querySelector('#ember-foot.ember-show')));
    await o.context.close();
  }
};

// ---- the swipe that goes back, and posts kept on other sites
tests.back = async (browser) => {
  const amoled = themes[0];
  /** Drags one finger through the given points. `during` runs before the finger lifts. */
  const drag = async (pg, points, during) => {
    const cdp = await pg.context().newCDPSession(pg);
    await pg.evaluate(() => { window.__notes.length = 0; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: points[0][0], y: points[0][1] }] });
    for (let i = 1; i < points.length; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: points[i][0], y: points[i][1] }] });
      await pg.waitForTimeout(16);
    }
    const seen = during ? await during() : null;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await pg.waitForTimeout(450);
    await cdp.detach();
    return seen;
  };
  const line = (x, y, dx, dy, steps) => { const out = []; for (let i = 0; i <= steps; i++) out.push([x + dx * i / steps, y + dy * i / steps]); return out; };
  const shiftOf = (pg) => pg.evaluate(() => { const p = document.querySelector('.ember-post-over'); return p ? Math.round(p.getBoundingClientRect().left) : null; });
  /** A height on screen where the front post has a comment with no wide table or code in it. */
  const clearY = (pg) => pg.evaluate(() => {
    const posts = document.querySelectorAll('.ember-post-over');
    const post = posts[posts.length - 1];
    for (const b of post.querySelectorAll('.ember-c-body')) {
      if (b.querySelector('pre, table')) continue;
      const r = b.getBoundingClientRect();
      const y = Math.round(r.top + r.height / 2);
      if (y > 100 && y < window.innerHeight - 60 && document.elementFromPoint(200, y) && b.contains(document.elementFromPoint(200, y))) return y;
    }
    return 0;
  });
  const noted = async (pg, t) => (await notes(pg, t)).length;

  // ---- a post open over the feed slides away under the finger
  {
    const world = { feedSize: 30, wide: true };
    const { context, page } = await open(browser, amoled, world, '/r/test/');
    await page.waitForSelector('.ember-card');
    await page.waitForTimeout(300);
    check('the page says once that it has drawn', await noted(page, 'shown') === 1, await notes(page, 'shown'));
    await page.evaluate(() => window.scrollTo(0, 420));
    await page.waitForTimeout(200);
    const placeBefore = await page.evaluate(() => window.scrollY);
    const asked = world.log.length;
    await page.locator('.ember-card .ember-title').nth(4).tap();
    await page.waitForSelector('.ember-post-over .ember-c');
    await page.waitForTimeout(300);
    check('an open post keeps sideways drags for the swipe', /pan-y/.test(await css(page, '.ember-post-over', 'touchAction')), await css(page, '.ember-post-over', 'touchAction'));
    check('...and so does the text of a comment in it', /pan-y/.test(await css(page, '.ember-post-over .ember-c-body', 'touchAction')));
    check('...but a wide table inside a comment keeps its own', await css(page, '.ember-post-over .md table', 'touchAction') === 'auto', await css(page, '.ember-post-over .md table', 'touchAction'));

    const Y = await clearY(page);
    check('(test) there is a plain comment on screen to drag on', Y > 0, Y);
    // from the left side too: the post follows the finger, and the menu stays shut
    let left = await drag(page, line(40, Y, 70, 4, 7), () => shiftOf(page));
    check('left side of a post: the post follows the finger', left > 30 && left <= 70, left);
    check('...the menu does not open', await noted(page, 'menu') === 0);
    check('...and letting go early leaves the post where it was', await shiftOf(page) === 0 && /\/comments\//.test(page.url()), await shiftOf(page));

    // a short drag from the middle, let go early: it follows the finger, then springs back
    let mid = await drag(page, line(200, Y, 70, 4, 7), () => shiftOf(page));
    check('the post follows the finger', mid > 30 && mid <= 70, mid);
    check('letting go early leaves the post open', await shiftOf(page) === 0 && /\/comments\//.test(page.url()), [await shiftOf(page), page.url()]);
    check('...with nothing left on it', await page.evaluate(() => { const p = document.querySelector('.ember-post-over'); return !p.style.transform && !p.style.transition && !p.classList.contains('ember-sliding'); }));
    check('no menu from the middle of a post', await noted(page, 'menu') === 0);

    // scrolling up and down does nothing sideways
    mid = await drag(page, line(250, 600, 14, -260, 8), () => shiftOf(page));
    check('scrolling a post does not slide it', mid === 0 && await shiftOf(page) === 0, mid);
    check('...and it did scroll', await page.evaluate(() => document.querySelector('.ember-post-over').scrollTop) > 100);
    await page.evaluate(() => { document.querySelector('.ember-post-over').scrollTop = 0; });
    await page.waitForTimeout(100);

    // a drag along the wide block of code, and along the wide table: theirs, not the swipe's
    for (const sel of ['.ember-post-over .md pre', '.ember-post-over .md table']) {
      const box = await page.locator(sel).first().boundingBox();
      mid = await drag(page, line(box.x + 150, box.y + box.height / 2, 180, 3, 8), () => shiftOf(page));
      check('a sideways drag on ' + sel.split(' ').pop() + ' does not slide the post', mid === 0 && await shiftOf(page) === 0, mid);
      check('...or go back, or open the menu', /\/comments\//.test(page.url()) && await noted(page, 'menu') === 0 && await noted(page, 'back') === 0);
    }

    // the right edge, leftwards: the subreddit panel as before
    await drag(page, line(405, Y, -150, 5, 8));
    check('right edge, to the left: the panel', await noted(page, 'panel') === 1 && await shiftOf(page) === 0);

    // a second finger lets go of the post
    {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 220, y: Y, id: 1 }] });
      for (let i = 1; i <= 5; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 220 + i * 16, y: Y, id: 1 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 300, y: Y, id: 1 }, { x: 100, y: 300, id: 2 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(450);
      await cdp.detach();
      check('a second finger: the post stays', await shiftOf(page) === 0 && /\/comments\//.test(page.url()), await shiftOf(page));
    }

    // far enough from the middle: back to the feed, at the same place, nothing asked of Reddit
    const before = world.log.length;
    mid = await drag(page, line(30, Y, 200, 8, 10), () => shiftOf(page));
    check('dragged well across from the left side, the post is well across', mid > 150, mid);
    await page.waitForTimeout(300);
    check('...and letting go there goes back to the feed', !(await page.$('.ember-post-over')) && /\/r\/test\/$/.test(page.url()), page.url());
    check('...at the same place', Math.abs(await page.evaluate(() => window.scrollY) - placeBefore) < 3, [placeBefore, await page.evaluate(() => window.scrollY)]);
    check('...with nothing asked of Reddit', world.log.length === before, world.log.slice(before));
    check('the feed is whole again (no leftover class)', await page.evaluate(() => !document.documentElement.classList.contains('ember-post-open')));
    void asked;

    // a quick flick goes back too
    await page.locator('.ember-card .ember-title').nth(4).tap();
    await page.waitForSelector('.ember-post-over .ember-c');
    await page.waitForTimeout(250);
    {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 520 }] });
      for (let i = 1; i <= 4; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200 + i * 22, y: 520 }] }); await page.waitForTimeout(8); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(600);
      await cdp.detach();
    }
    check('a quick flick to the right goes back', !(await page.$('.ember-post-over')) && /\/r\/test\/$/.test(page.url()), page.url());

    // on the feed itself, with nothing behind it: the menu keeps the whole left half, and nothing goes back
    await drag(page, line(190, 500, 160, 5, 8));
    check('feed with nothing behind it: left half still opens the menu', await noted(page, 'menu') === 1);
    await drag(page, line(260, 500, 140, 5, 8));
    check('...and so does the right half (1.24), and nothing goes back', await noted(page, 'menu') === 1 && await noted(page, 'back') === 0);

    // a post over a post: the swipe takes off the top one only
    await page.locator('.ember-card .ember-title').nth(4).tap();
    await page.waitForSelector('.ember-post-over .ember-c');
    await page.evaluate(() => {
      const a = document.createElement('a');
      a.href = 'https://old.reddit.com/r/test/comments/p9/another/';
      a.textContent = 'another post';
      a.id = 'second-post';
      document.querySelector('.ember-post-over .ember-c-body').prepend(a);
    });
    const under = page.url();
    await page.locator('#second-post').tap();
    await page.waitForFunction(() => document.querySelectorAll('.ember-post-over').length === 2);
    await page.waitForTimeout(300);
    await drag(page, line(180, await clearY(page), 220, 6, 10));
    await page.waitForTimeout(300);
    check('two posts open: a swipe closes the top one only', await page.evaluate(() => document.querySelectorAll('.ember-post-over').length) === 1 && page.url() === under && /\/comments\//.test(under), [under, page.url()]);
    await context.close();
  }

  // ---- a page of its own (a profile): the app slides it, and is told when
  {
    const { context, page } = await open(browser, amoled, {}, '/user/alice/');
    await page.waitForSelector('.ember-card');
    await page.waitForTimeout(300);
    check('a profile says once that it has drawn', await noted(page, 'shown') === 1);
    // nothing behind it (opened from the menu): as on a feed
    await drag(page, line(190, 500, 160, 5, 8));
    check('profile with nothing behind it: left half opens the menu', await noted(page, 'menu') === 1 && await noted(page, 'back') === 0);
    await drag(page, line(260, 500, 140, 5, 8));
    check('...and so does the right half (1.24), and nothing goes back', await noted(page, 'menu') === 1 && await noted(page, 'back') === 0);
    // opened from a comment: the app says there is a page behind it
    check('the app can say there is a page behind', await page.evaluate(() => window.__ember.setBack(true)) === true);
    await drag(page, line(260, 500, 140, 5, 8));
    check('profile opened from elsewhere: a swipe from the middle asks the app to go back', await noted(page, 'back') === 1 && await noted(page, 'menu') === 0, await page.evaluate(() => window.__notes));
    await drag(page, line(380, 300, 30, 2, 8));
    check('...also from the right side', await noted(page, 'back') === 1);
    await drag(page, line(190, 500, 160, 5, 8));
    check('...from the left half too', await noted(page, 'back') === 1 && await noted(page, 'menu') === 0);
    await drag(page, line(60, 500, 160, 5, 8));
    check('...and from the left side: back, never the menu', await noted(page, 'back') === 1 && await noted(page, 'menu') === 0);
    await drag(page, line(250, 300, 10, 300, 8));
    check('...and scrolling does neither', await noted(page, 'menu') === 0 && await noted(page, 'back') === 0);
    await drag(page, line(300, 500, -160, 5, 8));
    check('...nor does a swipe to the left from the middle', await noted(page, 'menu') === 0 && await noted(page, 'back') === 0 && await noted(page, 'panel') === 0);
    // the sort tabs scroll sideways themselves
    await page.evaluate(() => window.__ember.setBack(false));
    await context.close();
  }

  // ---- the app's word arrives before ember.js starts (a page loaded after a link)
  {
    const context = await browser.newContext({ viewport: { width: 412, height: 880 }, hasTouch: true, isMobile: true });
    await serve(context, {});
    await context.addInitScript('window.__emberCanGoBack = true;');
    await context.addInitScript(script(amoled));
    const page = await context.newPage();
    await page.goto('https://old.reddit.com/user/alice/');
    await page.waitForSelector('.ember-card');
    await page.waitForTimeout(200);
    await drag(page, line(260, 500, 140, 5, 8));
    check('told before it started, the page still knows there is a page behind', await noted(page, 'back') === 1);
    await context.close();
  }

  // ---- things the review before release found
  {
    // the post's answer arrives in the middle of the swipe and redraws what the finger is on
    const world = { feedSize: 30 };
    const { context, page } = await open(browser, amoled, world, '/r/test/');
    await context.route(/\/comments\/.*\.json/, async (r) => { await new Promise((f) => setTimeout(f, 700)); return r.fallback(); });
    await page.waitForSelector('.ember-card');
    await page.waitForTimeout(300);
    await page.locator('.ember-card .ember-title').nth(4).tap();
    await page.waitForSelector('.ember-post-over');
    await page.waitForTimeout(350);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 400 }] });
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200 + i * 20, y: 400 }] }); await page.waitForTimeout(45); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(1000);
    check('a post redrawn in the middle of the swipe still goes back', !(await page.$('.ember-post-over')) && /\/r\/test\/$/.test(page.url()), [await shiftOf(page), page.url()]);

    // a quick start, then the finger rests: that is not a flick
    await page.locator('.ember-card .ember-title').nth(4).tap();
    await page.waitForSelector('.ember-post-over .ember-c');
    await page.waitForTimeout(900);
    const Y = await clearY(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: Y }] });
    for (let i = 1; i <= 3; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200 + i * 20, y: Y }] });
    await page.waitForTimeout(700);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(500);
    check('a quick start and then a rest springs back', await shiftOf(page) === 0 && /\/comments\//.test(page.url()), [await shiftOf(page), page.url()]);

    // one single quick movement is a flick all the same
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: Y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 320, y: Y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(700);
    check('a flick that arrives as one movement goes back', !(await page.$('.ember-post-over')), await shiftOf(page));
    // (The test browser swallows the first tap after a flick; a real touch in between clears that.)
    await page.waitForTimeout(600);
    await drag(page, line(250, 600, 0, -30, 3));

    // a reply being written is not swiped away
    await page.locator('.ember-card .ember-title').nth(4).tap();
    await page.waitForSelector('.ember-post-over .ember-c');
    await page.waitForTimeout(900);
    await page.locator('.ember-post-over .ember-addbar').tap();
    await page.waitForSelector('.ember-post-over .ember-editor textarea');
    await page.locator('.ember-post-over .ember-editor textarea').fill('A long reply I have been writing for five minutes.');
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.waitForTimeout(300);
    const y2 = await clearY(page);
    check('(test) a plain comment to drag on', y2 > 0, y2);
    await drag(page, line(200, y2, 200, 4, 10));
    await page.waitForTimeout(400);
    check('with a reply half written, a swipe does not go back', !!(await page.$('.ember-post-over')) && await shiftOf(page) === 0 && /\/comments\//.test(page.url()), [await shiftOf(page), page.url()]);
    check('...and the words are still there', await page.locator('.ember-post-over .ember-editor textarea').inputValue() === 'A long reply I have been writing for five minutes.');
    await cdp.detach();
    await context.close();
  }
  {
    // a post page that fails says at once that it has drawn (its message)
    const context = await browser.newContext({ viewport: { width: 412, height: 880 }, hasTouch: true, isMobile: true });
    const world = {};
    await serve(context, world);
    await context.route(/\/comments\/.*\.json/, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    await context.addInitScript(script(amoled));
    const page = await context.newPage();
    await page.goto('https://old.reddit.com/r/test/comments/p5/title_5/');
    await page.waitForTimeout(600);
    check('a post that could not be loaded says it has drawn without waiting', await noted(page, 'shown') === 1, await page.evaluate(() => window.__notes.map((n) => n.t)));
    await page.waitForTimeout(1000);
    check('...and says it only once', await noted(page, 'shown') === 1);
    await context.close();
  }

  // ---- posts kept on other sites go to the app's viewer
  {
    const links = {
      1: 'https://www.redgifs.com/watch/somehappyclip', 2: 'https://imgur.com/a/AbCdE12', 3: 'https://streamable.com/abc12',
      4: 'https://giphy.com/gifs/cat-3o7TKSjRrfIPjeiVyM', 5: 'https://tenor.com/view/cat-gif-123456', 6: 'https://example.org/clips/movie.mp4',
      7: 'https://www.youtube.com/watch?v=abcdefghijk', 8: 'https://www.twitch.tv/videos/1', 9: 'https://imgur.com/abc1234',
      10: 'https://i.imgur.com/abc1234.gifv', 11: 'https://i.imgur.com/abc1234.jpg', 12: 'http://example.org/old/movie.mp4',
      13: 'http://imgur.com/a/OldOne1', 14: 'http://www.youtube.com/watch?v=abcdefghijk'
    };
    const world = { feedSize: 14, links };
    const { context, page } = await open(browser, amoled, world, '/r/test/');
    await page.waitForSelector('.ember-card');
    await page.waitForTimeout(300);
    const cards = await page.evaluate(() => [...document.querySelectorAll('.ember-done[data-kind]')].map((c) => [c.getAttribute('data-kind'), (c.querySelector('.ember-label') || {}).textContent, (c.querySelector('.ember-domain') || {}).textContent || '']));
    const want = [
      ['hosted', 'Video'], ['hosted', 'Gallery'], ['hosted', 'Video'], ['hosted', 'GIF'], ['hosted', 'GIF'], ['hosted', 'Video'],
      ['youtube', 'Video'], ['video', 'Video'], ['hosted', 'Image'], ['clip', 'Video'], ['image', 'Image'], ['video', 'Video'],
      ['hosted', 'Gallery'], ['youtube', 'Video']
    ];
    for (let i = 0; i < want.length; i++) {
      check('post ' + (i + 1) + ' (' + new URL(links[i + 1]).hostname + ') is ' + want[i].join(' / '), cards[i] && cards[i][0] === want[i][0] && cards[i][1] === want[i][1], cards[i]);
    }
    const signs = await page.evaluate(() => [...document.querySelectorAll('.ember-done[data-kind]')].map((c) => { const t = c.querySelector('.ember-thumb'); t.classList.remove('ember-blank'); const a = getComputedStyle(t, '::after'); const sign = getComputedStyle(t).getPropertyValue('--sign'); return [a.display, /M8 5v14/.test(sign) ? 'play' : /M3 7h2/.test(sign) ? 'stack' : '']; }));
    check('a Redgifs thumbnail carries the play sign, like a Reddit video', signs[0][0] === 'block' && signs[0][1] === 'play', signs[0]);
    check('...a Streamable one and a GIF too', signs[2][1] === 'play' && signs[3][1] === 'play', [signs[2], signs[3]]);
    check('...an Imgur album the gallery sign', signs[1][0] === 'block' && signs[1][1] === 'stack', signs[1]);
    check('...and a single Imgur picture none, like any picture', signs[8][0] === 'none', signs[8]);
    check('a hosted post names its site', cards[0][2] === 'redgifs.com', cards[0]);
    const before = world.log.length;
    await page.evaluate(() => { window.__notes.length = 0; });
    await page.locator('.ember-thumb').nth(0).tap();
    await page.waitForTimeout(250);
    let view = await notes(page, 'view');
    check('tapping a Redgifs post hands its link to the app, in one note', view.length === 1 && view[0].state === 'host' && view[0].link === links[1] && view[0].id > 0, view);
    check('...and asks Reddit nothing', world.log.length === before, world.log.slice(before));
    await page.evaluate(() => { window.__notes.length = 0; });
    await page.locator('.ember-thumb').nth(1).tap();
    await page.waitForTimeout(150);
    view = await notes(page, 'view');
    check('an Imgur album likewise', view.length === 1 && view[0].state === 'host' && view[0].link === links[2], view);
    await page.evaluate(() => { window.__notes.length = 0; });
    await page.locator('.ember-thumb').nth(9).tap();
    await page.waitForTimeout(150);
    view = await notes(page, 'view');
    await page.evaluate(() => { window.__notes.length = 0; });
    await page.locator('.ember-thumb').nth(12).tap();
    await page.waitForTimeout(150);
    check('an old http:// Imgur link is handed over as https', (await notes(page, 'view')).some((n) => n.state === 'host' && n.link === 'https://imgur.com/a/OldOne1'), await notes(page, 'view'));
    await page.evaluate(() => { window.__notes.length = 0; });
    await page.locator('.ember-thumb').nth(9).tap();
    await page.waitForTimeout(150);
    view = await notes(page, 'view');
    check('an Imgur .gifv still plays at once, as before', view.some((n) => n.state === 'video' && n.mp4 === 'https://i.imgur.com/abc1234.mp4'), view);
    await context.close();
  }
};

Object.assign(tests, require('./lists.js')({ check, open, css, notes, themes, strayColours, SHOTS }));   // profiles, search, the user panel, comment order, site names

Object.assign(tests, require('./final.js')({ check, open, css, notes, themes, script, SHOTS }));

Object.assign(tests, require('./patch.js')({ check, open, css, notes, themes, script, hexToRgb, SHOTS }));   // your own comments, the fold arrow, no flashes of Reddit's own look, the login page on one screen
   // login wall, the unseen page's jobs, safety net, NSFW switch, edit and delete, inbox extras, login page colours

Object.assign(tests, require('./v122.js')({ check, open, css, notes, themes, script, hexToRgb, SHOTS }));   // 1.22: links that go nowhere, what folds, no press highlight, the corner tab, swipe back, the note after an update
Object.assign(tests, require('./v123-panel-sample.js')({ check, open, css, notes, themes, script, hexToRgb, strayColours, SHOTS }));   // the subreddit panel; a sample of a page for testing
Object.assign(tests, require('./v123-inline.js')({ check, open, css, notes, themes, script, hexToRgb, SHOTS }));   // pictures and GIFs shown inside what people wrote
Object.assign(tests, require('./v126.js')({ check, open, css, notes, themes, script, hexToRgb, strayColours, SHOTS }));   // 1.26: Context and Thread, the compact layout
Object.assign(tests, require('./v127.js')({ check, open, css, notes, themes, strayColours, SHOTS }));   // 1.27: subreddits hidden from r/all and Popular
Object.assign(tests, require('./v128.js')({ check, open, notes, themes, SHOTS }));   // 1.28: more replies in both of Reddit's forms, samples of a post opened from the inbox
Object.assign(tests, require('./v129.js')({ check, open, css, notes, themes, hexToRgb, SHOTS }));   // 1.29: read marks that follow the source and last a day
Object.assign(tests, require('./v130.js')({ check, open, css, notes, themes, SHOTS }));   // 1.30: a link wrapped around a picture is one thing, YouTube links, the shape of clips
Object.assign(tests, require('./v131.js')({ check, open, css, notes, themes, strayColours, SHOTS }));   // 1.31: the thumbnails' side, read marks for good, read posts hidden
Object.assign(tests, require('./touches.js')({ check, open, themes, SHOTS }));   // what a theme has of its own besides colours
Object.assign(tests, require('./v133.js')({ check, open, themes, SHOTS }));   // 1.33: the note after an update, in Ember Beta

tests.prefs = require('./prefs.js')({ check, strayColours, css, notes, hexToRgb, themes, SHOTS });   // Reddit's own preferences pages

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  // (Everything is answered here: the browser has no way to reach a real site, not even to say hello early.)
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
  for (const name of Object.keys(tests)) {
    if (only && only !== name) continue;
    try { await tests[name](browser); } catch (e) { failed++; console.log('CRASH in ' + name + ': ' + (e.stack || e).split('\n').slice(0, 6).join('\n')); }
  }
  await browser.close();
  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();

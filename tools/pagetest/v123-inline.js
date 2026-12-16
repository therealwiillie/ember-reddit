// Checks for pictures and GIFs shown inside what people wrote (Ember 1.23), in the
// same headless browser and against the same stand-in for Reddit as run.js (which
// loads this file). The picture sites are stood in for here too: nothing real is asked.
//
//   node tools/pagetest/run.js inline
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { comment } = require('./mock.js');

// A picture, a GIF and a small silent video, made once with ffmpeg where there is
// one. Without it the picture and GIF are one-dot stand-ins and the video checks
// that need a playable file are left out (and said so).
function files() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ember-inline-'));
  const made = { png: null, tall: null, gif: null, webm: null };
  const run = (args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y'].concat(args), { stdio: 'ignore' });
  try {
    run(['-f', 'lavfi', '-i', 'color=c=red:s=640x360', '-frames:v', '1', path.join(dir, 'a.png')]);
    run(['-f', 'lavfi', '-i', 'color=c=blue:s=300x1200', '-frames:v', '1', path.join(dir, 'tall.png')]);
    run(['-f', 'lavfi', '-i', 'testsrc=s=200x150:r=5:d=1', path.join(dir, 'a.gif')]);
    run(['-f', 'lavfi', '-i', 'testsrc=s=320x240:r=10:d=2', '-c:v', 'libvpx', '-an', path.join(dir, 'a.webm')]);
    made.png = fs.readFileSync(path.join(dir, 'a.png'));
    made.tall = fs.readFileSync(path.join(dir, 'tall.png'));
    made.gif = fs.readFileSync(path.join(dir, 'a.gif'));
    made.webm = fs.readFileSync(path.join(dir, 'a.webm'));
  } catch (e) { /* no ffmpeg, or not that codec */ }
  const dot = Buffer.from('R0lGODlhAQABAIAAAP8AAP///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64');
  if (!made.png) made.png = dot;
  if (!made.tall) made.tall = dot;
  if (!made.gif) made.gif = dot;
  return made;
}

module.exports = ({ check, open, css, notes, themes, script, hexToRgb, SHOTS }) => {
  const theme = themes[0];
  const wait = (page, ms) => page.waitForTimeout(ms);
  const tests = {};
  const media = files();

  const SIGNED = 'https://preview.redd.it/abc123.png?width=640&auto=webp&s=0123456789abcdef';
  const esc = (t) => t.replace(/&/g, '&amp;');
  const bare = (address) => '<a href="' + esc(address) + '">' + esc(address) + '</a>';

  /** Stands in for the picture sites, and keeps a list of what was asked of them. */
  async function sites(context, asked, extra) {
    await context.route(/^https:\/\/([a-z0-9.-]+\.)?(redd\.it|giphy\.com|gph\.is|tenor\.com|imgur\.com|pics\.test|redgifs\.com|streamable\.com|youtube\.com)\//, (route) => {
      const url = route.request().url();
      asked.push(url);
      const u = new URL(url);
      if (extra) { const answer = extra(u); if (answer) return route.fulfill(answer); }
      if (/missing/.test(u.pathname)) return route.fulfill({ status: 404, body: '' });
      if (/tall/.test(u.pathname)) return route.fulfill({ contentType: 'image/png', body: media.tall });
      if (/\.(png|jpe?g|webp)$/.test(u.pathname)) return route.fulfill({ contentType: 'image/png', body: media.png });
      if (/\.gif$/.test(u.pathname)) return route.fulfill({ contentType: 'image/gif', body: media.gif });
      if (/\.webm$/.test(u.pathname) && media.webm) return route.fulfill({ contentType: 'video/webm', body: media.webm });
      // An ".mp4" is not something this browser can play: it stands for a video that will not play.
      return route.fulfill({ status: 404, body: '' });
    });
  }

  const POST_TITLE = '.ember-card .ember-title';
  async function openPost(browser, world, asked, extra) {
    const { context, page } = await open(browser, theme, world, '/r/test/');
    await sites(context, asked, extra);
    await page.waitForSelector('.ember-card');
    await page.locator(POST_TITLE).first().tap();
    await page.waitForSelector('.ember-post .ember-c');
    return { context, page };
  }
  const c = (page, id) => page.locator('.ember-post .ember-c[data-fullname="t1_' + id + '"]');
  const body = (page, id) => page.locator('.ember-post .ember-c[data-fullname="t1_' + id + '"] > .ember-c-body');
  const shown = (page, id, n) => page.waitForFunction(([id, n]) => document.querySelectorAll('.ember-post .ember-c[data-fullname="t1_' + id + '"] > .ember-c-body .ember-inline-shown').length >= n, [id, n || 1], { timeout: 8000 });
  const filler = (n) => Array.from({ length: n }, (_, i) => comment('f' + i, 'filler' + i, '<p>' + 'Words to fill the screen. '.repeat(30) + '</p>'));

  tests.inline = async (browser) => {
    // ---- which links become pictures, and where they go
    {
      const asked = [];
      const world = {
        postBody: '<div class="md"><p>Post text first.</p><p>' + bare('https://i.redd.it/inpost.jpg') + '</p></div>',
        moreComments: [
          comment('i1', 'gina', '<p>' + bare(SIGNED) + '</p>'),
          comment('i2', 'hal', '<p>Look at <a href="https://i.redd.it/cat.jpg">this cat</a> and <a href="https://pics.test/dog.png">this dog</a>, both good.</p><p>After.</p>'),
          comment('i3', 'ida', '<p>Videos stay links: <a href="https://www.youtube.com/watch?v=abc">yt</a> ' + bare('https://www.redgifs.com/watch/someclip') + ' ' + bare('https://streamable.com/abc12') + ' ' + bare('https://pics.test/film.mp4') + ' <a href="https://example.com/page">a page</a> ' + bare('https://www.reddit.com/r/test/') + ' ' + bare('http://pics.test/insecure.png') + '</p><pre><code>' + bare('https://pics.test/incode.png') + '</code></pre>'),
          comment('i4', 'jo', '<p>Hidden: <span class="md-spoiler-text">' + bare('https://i.redd.it/secret.png') + '</span></p>'),
          comment('i5', 'kit', '<p>' + bare('https://pics.test/missing.png') + '</p><p>Words <a href="https://pics.test/missing-too.png">with a name</a>.</p>'),
          comment('i6', 'lou', '<p>' + bare('https://pics.test/tall.png') + '</p>'),
          comment('i7', 'max', '<ul><li>In a list <a href="http://i.redd.it/old.png">old link</a></li></ul><p>' + bare('https://i.imgur.com/abc1234.jpg') + '</p>')
        ]
      };
      const { context, page } = await openPost(browser, world, asked);
      // the post's own text
      await page.waitForFunction(() => !!document.querySelector('.ember-post .ember-card .ember-inline-shown'), null, { timeout: 8000 });
      check('a picture link in the post text is a picture', await page.locator('.ember-post .ember-card .ember-inline-shown img').getAttribute('src') === 'https://i.redd.it/inpost.jpg');

      await c(page, 'i1').scrollIntoViewIfNeeded();
      await shown(page, 'i1');
      const first = body(page, 'i1');
      check('a bare address is replaced by the picture', await first.locator('a').count() === 0 && await first.locator('p > .ember-inline > img').count() === 1, await first.innerHTML());
      check("Reddit's signed address is used exactly as written", await first.locator('img').getAttribute('src') === SIGNED && asked.includes(SIGNED), await first.locator('img').getAttribute('src'));
      check('no referrer is sent with it', await first.locator('img').getAttribute('referrerpolicy') === 'no-referrer');
      const size = await first.locator('.ember-inline').boundingBox();
      const bodyBox = await first.boundingBox();
      check('the picture is small: no wider than 320 or the text, no taller than 240', size.width <= 320.5 && size.width <= bodyBox.width + 0.5 && size.height <= 240.5 && size.height > 20, size);
      check('...and keeps its shape (640x360)', media.png.length < 200 || Math.abs(size.width / size.height - 640 / 360) < 0.05, size);

      await c(page, 'i2').scrollIntoViewIfNeeded();
      await shown(page, 'i2', 2);
      const second = body(page, 'i2');
      const order = await second.evaluate((b) => Array.from((b.querySelector('.md') || b).children).map((n) => n.tagName + (n.classList.contains('ember-inline') ? ':' + n.querySelector('img').getAttribute('src') : '')));
      check('a link with words keeps its words, and the pictures go under the paragraph in order',
        await second.locator('p a').count() === 2 && JSON.stringify(order) === JSON.stringify(['P', 'SPAN:https://i.redd.it/cat.jpg', 'SPAN:https://pics.test/dog.png', 'P']), order);
      check('...the words are still a link', await second.locator('p a').first().getAttribute('href') === 'https://i.redd.it/cat.jpg');

      await c(page, 'i3').scrollIntoViewIfNeeded();
      await wait(page, 500);
      const third = body(page, 'i3');
      check('videos with sound, pages, Reddit links, http files and code stay links', await third.locator('.ember-inline').count() === 0 && await third.locator('a').count() === 8, await third.locator('a').count());
      check('...and nothing was asked of those sites', !asked.some((a) => /youtube|redgifs|streamable|film\.mp4|insecure|incode/.test(a)), asked);

      // hidden text
      await c(page, 'i4').scrollIntoViewIfNeeded();
      await wait(page, 500);
      const fourth = body(page, 'i4');
      check('a picture link inside hidden text is left alone', await fourth.locator('.ember-inline').count() === 0 && !asked.some((a) => /secret/.test(a)));
      await fourth.locator('.md-spoiler-text').tap();
      await shown(page, 'i4');
      check('...and becomes a picture once the text is uncovered', await fourth.locator('.md-spoiler-text.revealed .ember-inline-shown img').count() === 1);

      // failures
      await c(page, 'i5').scrollIntoViewIfNeeded();
      await page.waitForFunction(() => !document.querySelector('.ember-c[data-fullname="t1_i5"] .ember-inline'), null, { timeout: 8000 });
      const fifth = body(page, 'i5');
      check('a picture that will not load gives the link back as it was',
        await fifth.locator('p').first().locator('a').getAttribute('href') === 'https://pics.test/missing.png' && await fifth.locator('p').first().locator('a').textContent() === 'https://pics.test/missing.png');
      check('...and a worded one just loses its box', await fifth.locator('p').nth(1).locator('a').textContent() === 'with a name' && await fifth.locator('.ember-inline').count() === 0);

      await c(page, 'i6').scrollIntoViewIfNeeded();
      await shown(page, 'i6');
      const tall = await body(page, 'i6').locator('.ember-inline').boundingBox();
      check('a very tall picture stops at 240 high', tall.height <= 240.5 && (media.tall.length < 200 || tall.width < 80), tall);

      await c(page, 'i7').scrollIntoViewIfNeeded();
      await shown(page, 'i7', 2);
      const seventh = body(page, 'i7');
      check('an old http link to i.redd.it is fetched over https, under its list item', await seventh.locator('li > .ember-inline img').getAttribute('src') === 'https://i.redd.it/old.png' && await seventh.locator('li > a').count() === 1);
      check('a direct Imgur picture is shown', await seventh.locator('p .ember-inline img').getAttribute('src') === 'https://i.imgur.com/abc1234.jpg');
      if (SHOTS) await page.screenshot({ path: SHOTS + '/inline.png' });

      // a tap opens the viewer, and does nothing else
      await c(page, 'i1').scrollIntoViewIfNeeded();
      await page.evaluate(() => { window.__notes.length = 0; });
      const url = page.url();
      await first.locator('.ember-inline').tap();
      await wait(page, 200);
      const views = await notes(page, 'view');
      check('a tap opens the picture full screen', views.length === 2 && views[0].state === 'open' && views[1].state === 'pictures' && views[1].items[0].src === SIGNED && views[1].items[0].full === SIGNED, views);
      check('...without folding the comment or leaving the page', page.url() === url && !(await c(page, 'i1').getAttribute('class')).includes('ember-c-shut'));
      await context.close();
    }

    // ---- nothing is fetched until it is about to be seen
    {
      const asked = [];
      const world = { moreComments: filler(14).concat([comment('far', 'zed', '<p>' + bare('https://i.redd.it/far.png') + '</p>')]) };
      const { context, page } = await openPost(browser, world, asked);
      await wait(page, 700);
      check('a picture far down the thread is not fetched', !asked.some((a) => /far\.png/.test(a)), asked);
      const box = await page.evaluate(() => { const b = document.querySelector('.ember-c[data-fullname="t1_far"] .ember-inline'); const r = b.getBoundingClientRect(); return { w: r.width, h: r.height, shown: b.classList.contains('ember-inline-shown') }; });
      check('...but its place is kept, at a set size', !box.shown && Math.round(box.w) === 168 && Math.round(box.h) === 126, box);
      await c(page, 'far').scrollIntoViewIfNeeded();
      await shown(page, 'far');
      check('...and it is fetched when scrolled to', asked.some((a) => /far\.png/.test(a)));
      await context.close();
    }

    // ---- GIF pages: the app is asked, once, when about to be seen
    {
      const asked = [];
      const GIPHY = 'https://giphy.com/gifs/Y8qORNMWLfEKF9zGuK';
      const world = { moreComments: [
        comment('g1', 'gina', '<p>' + bare(GIPHY) + '</p>'),
        comment('g2', 'hal', '<p>' + bare('https://tenor.com/view/some-words-gif-12345678') + '</p>'),
        comment('g3', 'ida', '<p>' + bare('https://imgur.com/abc1234') + '</p>'),
        comment('g4', 'jo', '<p>' + bare('http://gph.is/2abCdEf') + '</p>'),
        comment('g5', 'kit', '<p>' + bare('https://i.imgur.com/moving.gifv') + '</p>'),
        comment('g6', 'lou', '<p>' + bare('https://preview.redd.it/anim.gif?width=320&format=mp4&s=abc') + '</p>'),
        comment('g7', 'max', '<p>' + bare('https://i.redd.it/moving.gif') + '</p>')
      ].concat(filler(10)) };
      const { context, page } = await openPost(browser, world, asked);
      const answer = (found) => page.evaluate((found) => window.__ember.inlineFound(found), found);
      const question = async (address) => (await notes(page, 'inline')).filter((n) => n.url === address);

      await c(page, 'g1').scrollIntoViewIfNeeded();
      await page.waitForFunction((u) => (window.__notes || []).some((n) => n.t === 'inline' && n.url === u), GIPHY);
      let q = await question(GIPHY);
      check('a Giphy page link asks the app where the file is, once', q.length === 1 && q[0].id > 0, q);
      check('...and nothing is asked of Giphy by the page meanwhile', !asked.some((a) => /giphy/.test(a)), asked);
      // The video will not play here (mp4 stands for "does not play"): second address, then the GIF.
      await answer({ id: q[0].id, ok: true, kind: 'clip', mp4: 'https://media2.giphy.com/media/v1.x/Y8qORNMWLfEKF9zGuK/giphy.mp4', other: 'https://i.giphy.com/media/Y8qORNMWLfEKF9zGuK/giphy.mp4', gif: 'https://media2.giphy.com/media/v1.x/Y8qORNMWLfEKF9zGuK/giphy.gif' });
      await shown(page, 'g1');
      const tried = asked.filter((a) => /giphy/.test(a)).map((a) => new URL(a).hostname + new URL(a).pathname.replace(/.*\//, '/'));
      check('a video that will not play falls to its second address, then to the GIF', JSON.stringify(tried) === JSON.stringify(['media2.giphy.com/giphy.mp4', 'i.giphy.com/giphy.mp4', 'media2.giphy.com/giphy.gif']), tried);
      check('...which is shown as a picture', await body(page, 'g1').locator('.ember-inline-shown img').count() === 1 && await body(page, 'g1').locator('video').count() === 0);
      await body(page, 'g1').locator('.ember-inline').tap();
      await wait(page, 150);
      let views = await notes(page, 'view');
      check('a tap on it hands the link to the viewer', views.length === 1 && views[0].state === 'host' && views[0].link === GIPHY, views);

      const TENOR = 'https://tenor.com/view/some-words-gif-12345678';
      await c(page, 'g2').scrollIntoViewIfNeeded();
      await page.waitForFunction((u) => (window.__notes || []).some((n) => n.t === 'inline' && n.url === u), TENOR);
      q = await question(TENOR);
      if (media.webm) {
        await answer({ id: q[0].id, ok: true, kind: 'clip', mp4: 'https://media.tenor.com/abcdefghijPo/clip.webm', other: '', gif: 'https://media.tenor.com/abcdefghijAC/clip.gif' });
        await shown(page, 'g2');
        await wait(page, 600);
        const state = await body(page, 'g2').locator('video').evaluate((v) => ({ muted: v.muted, loop: v.loop, inline: v.playsInline, controls: v.controls, paused: v.paused, time: v.currentTime }));
        check('a GIF kept as a video plays silently, round and round, with no controls', state.muted && state.loop && state.inline && !state.controls && !state.paused && state.time > 0, state);
        // off the screen it stops; back on, it goes again
        await page.locator('.ember-post .ember-c[data-fullname="t1_f9"]').scrollIntoViewIfNeeded();
        await wait(page, 500);
        check('...and stops when it leaves the screen', await body(page, 'g2').locator('video').evaluate((v) => v.paused));
        await c(page, 'g2').scrollIntoViewIfNeeded();
        await wait(page, 500);
        check('...and goes again when it comes back', await body(page, 'g2').locator('video').evaluate((v) => !v.paused));
        const box = await body(page, 'g2').locator('.ember-inline').boundingBox();
        check('...at the same small size as a picture', box.width <= 320.5 && box.height <= 240.5 && box.height > 40, box);
      } else {
        console.log('  (no ffmpeg with VP8 here: the checks of a playing video were left out)');
        await answer({ id: q[0].id, ok: false, why: 'failed' });
      }

      // the app says no: the link comes back
      const IMGUR = 'https://imgur.com/abc1234';
      await c(page, 'g3').scrollIntoViewIfNeeded();
      await page.waitForFunction((u) => (window.__notes || []).some((n) => n.t === 'inline' && n.url === u), IMGUR);
      q = await question(IMGUR);
      await answer({ id: q[0].id, ok: false, why: 'sound' });
      await wait(page, 100);
      check('when the app cannot hand over a silent picture the link comes back', await body(page, 'g3').locator('.ember-inline').count() === 0 && await body(page, 'g3').locator('a').getAttribute('href') === IMGUR);
      await answer({ id: q[0].id, ok: true, kind: 'picture', src: 'https://i.imgur.com/late.png' });
      check('...and a second answer changes nothing', await body(page, 'g3').locator('.ember-inline').count() === 0);

      await c(page, 'g4').scrollIntoViewIfNeeded();
      await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'inline' && /gph\.is/.test(n.url)));
      q = (await notes(page, 'inline')).filter((n) => /gph\.is/.test(n.url));
      check('a short http link is asked for over https', q.length === 1 && q[0].url === 'https://gph.is/2abCdEf', q);
      await answer({ id: q[0].id, ok: true, kind: 'picture', src: 'https://media1.giphy.com/media/abcdefgh1234/giphy.gif' });
      await shown(page, 'g4');
      check('an answer that is a picture is shown as one', await body(page, 'g4').locator('img').getAttribute('src') === 'https://media1.giphy.com/media/abcdefgh1234/giphy.gif');

      // addresses that say what they are: nothing is asked of the app
      await c(page, 'g5').scrollIntoViewIfNeeded();
      await page.waitForFunction(() => !document.querySelector('.ember-c[data-fullname="t1_g5"] .ember-inline'), null, { timeout: 8000 });
      check("Imgur's .gifv is fetched as its silent video (and the link comes back when that will not play)", asked.includes('https://i.imgur.com/moving.mp4') && await body(page, 'g5').locator('a').count() === 1, asked.filter((a) => /imgur/.test(a)));
      await c(page, 'g6').scrollIntoViewIfNeeded();
      await page.waitForFunction(() => !document.querySelector('.ember-c[data-fullname="t1_g6"] .ember-inline'), null, { timeout: 8000 });
      check("Reddit's own GIF preview kept as a video is fetched exactly as signed", asked.includes('https://preview.redd.it/anim.gif?width=320&format=mp4&s=abc'));
      check('...and none of those asked the app', (await notes(page, 'inline')).length === 4, await notes(page, 'inline'));

      // a GIF as a picture moves only on screen
      await c(page, 'g7').scrollIntoViewIfNeeded();
      await shown(page, 'g7');
      const gif = body(page, 'g7').locator('img');
      const before = await gif.boundingBox();
      check('a GIF is shown', await gif.getAttribute('src') === 'https://i.redd.it/moving.gif');
      await page.locator('.ember-post .ember-c[data-fullname="t1_f9"]').scrollIntoViewIfNeeded();
      await wait(page, 400);
      const away = await gif.evaluate((i) => ({ src: i.getAttribute('src'), w: i.getBoundingClientRect().width, h: i.getBoundingClientRect().height }));
      check('off the screen a GIF is swapped for a still nothing of the same size', /^data:/.test(away.src) && Math.abs(away.w - before.width) < 1 && Math.abs(away.h - before.height) < 1, away);
      await c(page, 'g7').scrollIntoViewIfNeeded();
      await page.waitForFunction(() => document.querySelector('.ember-c[data-fullname="t1_g7"] img').getAttribute('src') === 'https://i.redd.it/moving.gif');
      await wait(page, 300);
      const back = await gif.boundingBox();
      check('...and comes back, the same size, when scrolled to again', Math.abs(back.width - before.width) < 1 && Math.abs(back.height - before.height) < 1 && await body(page, 'g7').locator('.ember-inline-shown').count() === 1, back);
      await context.close();
    }

    // ---- the blur switch
    {
      const asked = [];
      const world = { set: { blurNsfw: true, me: 'me', off: {} }, nsfwPost: true, moreComments: [comment('n1', 'gina', '<p>' + bare('https://i.redd.it/nsfw.png') + '</p>')] };
      const { context, page } = await open(browser, theme, world, '/r/test/');
      await sites(context, asked);
      await page.waitForSelector('.ember-card');
      // Mark the post NSFW the way a feed card says it.
      const nsfw = await page.evaluate(() => { const b = document.createElement('div'); b.innerHTML = '<span class="ember-inline" data-nsfw="1"><img></span><span class="ember-inline"><img></span>'; document.body.appendChild(b); const f = (n) => getComputedStyle(b.children[n].firstChild).filter; const out = [f(0), f(1)]; b.remove(); return out; });
      check('with the blur switch on, a picture under an NSFW post is blurred and others are not', /blur/.test(nsfw[0]) && nsfw[1] === 'none', nsfw);
      await context.close();
    }

    // ---- a person's comments, and the inbox
    {
      const asked = [];
      const world = { listBody: '<div class="md"><p>' + bare('https://i.redd.it/listed.png') + '</p></div>', mailBody: '<div class="md"><p>See <a href="https://i.redd.it/mail.png">this</a>.</p></div>' };
      const { context, page } = await open(browser, theme, world, '/user/alice/comments/');
      await sites(context, asked);
      await page.waitForSelector('.ember-pc');
      await page.waitForFunction(() => !!document.querySelector('.ember-pc .ember-inline-shown'), null, { timeout: 8000 });
      check("a picture link in a person's listed comment is a picture", await page.locator('.ember-pc .ember-inline-shown img').first().getAttribute('src') === 'https://i.redd.it/listed.png');
      await page.evaluate(() => { window.__notes.length = 0; });
      const url = page.url();
      await page.locator('.ember-pc .ember-inline').first().tap();
      await wait(page, 300);
      const views = await notes(page, 'view');
      check('...and a tap on it opens the viewer, not the post the comment is on', views.some((v) => v.state === 'pictures') && page.url() === url && await page.locator('.ember-post').count() === 0, page.url());
      await page.goto('https://old.reddit.com/message/inbox/');
      await page.waitForFunction(() => !!document.querySelector('.ember-inline-shown'), null, { timeout: 8000 });
      const inboxPicture = await page.evaluate(() => { const b = document.querySelector('.ember-inline-shown'); const p = b.previousElementSibling; return { src: b.querySelector('img').getAttribute('src'), afterWords: !!p && p.tagName === 'P' && !!p.querySelector('a') }; });
      check('a worded picture link in the inbox keeps its words, with the picture under them', inboxPicture.src === 'https://i.redd.it/mail.png' && inboxPicture.afterWords, inboxPicture);
      await context.close();
    }
  };

  // ---- a post marked as a spoiler: Reddit gives no small picture, its preview stands in, blurred
  tests.spoilerthumb = async (browser) => {
    const asked = [];
    const cached = '&lt;div class=&quot;media-preview&quot;&gt;&lt;a href=&quot;https://i.redd.it/hidden.jpg&quot;&gt;&lt;img class=&quot;preview&quot; src=&quot;https://preview.redd.it/hidden.jpg?width=640&amp;amp;s=abc&quot; width=&quot;640&quot; height=&quot;360&quot;&gt;&lt;/a&gt;&lt;/div&gt;';
    const spoilerThing = `<div class="thing id-t3_sp1 link spoiler" data-fullname="t3_sp1" data-author="alice" data-subreddit="test" data-permalink="/r/test/comments/sp1/a_spoiler/" data-url="https://i.redd.it/hidden.jpg" data-domain="i.redd.it" data-spoiler="true" data-timestamp="${Date.now() - 3600000}" data-comments-count="3">
      <a class="thumbnail spoiler may-blank" href="https://i.redd.it/hidden.jpg"></a>
      <div class="midcol unvoted"><div class="arrow up"></div><div class="score unvoted" title="10">10</div><div class="arrow down"></div></div>
      <div class="entry unvoted"><div class="top-matter"><p class="title"><a class="title" href="https://i.redd.it/hidden.jpg">A post marked as a spoiler</a></p>
      <p class="tagline">submitted by <a class="author" href="https://old.reddit.com/user/alice">alice</a></p>
      <ul class="flat-list buttons"><li class="first"><a class="comments" href="/r/test/comments/sp1/a_spoiler/">3 comments</a></li></ul></div>
      <div class="expando expando-uninitialized" style="display: none" data-cachedhtml="${cached}"></div></div><div class="child"></div><div class="clearleft"></div></div>`;
    {
      const { context, page } = await open(browser, theme, { feedFirst: spoilerThing }, '/r/test/');
      await sites(context, asked);
      await page.waitForSelector('.ember-card[data-fullname="t3_sp1"], .ember-card');
      const card = page.locator('.ember-card').first();
      const seen = await card.evaluate((c) => { const t = c.querySelector('.ember-thumb'); const i = t && t.querySelector('img'); return { title: c.querySelector('.ember-title').textContent, src: i ? i.getAttribute('src') : null, spoiler: !!t && t.hasAttribute('data-spoiler'), blur: i ? getComputedStyle(i).filter : '', blank: !!t && t.classList.contains('ember-blank') }; });
      check('on a feed, a spoiler post with no small picture shows its preview', seen.title === 'A post marked as a spoiler' && seen.src === 'https://preview.redd.it/hidden.jpg?width=640&s=abc' && !seen.blank, seen);
      check('...blurred', seen.spoiler && /blur/.test(seen.blur), seen);
      const other = await page.locator('.ember-card').nth(1).evaluate((c) => { const i = c.querySelector('.ember-thumb img'); return i ? getComputedStyle(i).filter : 'no picture'; });
      check('...and other posts are as they were', !/blur/.test(other), other);
      await context.close();
    }
    {
      const preview = { images: [{ source: { url: 'https://preview.redd.it/big.jpg?s=1', width: 1080, height: 800 }, resolutions: [
        { url: 'https://preview.redd.it/big.jpg?width=108&s=a', width: 108, height: 80 }, { url: 'https://preview.redd.it/big.jpg?width=216&s=b', width: 216, height: 160 }, { url: 'https://preview.redd.it/big.jpg?width=320&s=c', width: 320, height: 237 }] }] };
      const world = { postExtra: (i) => i === 1 ? { spoiler: true, thumbnail: 'spoiler', url: 'https://i.redd.it/big.jpg', domain: 'i.redd.it', preview }
        : i === 2 ? { spoiler: true, thumbnail: 'spoiler', is_self: true, url: 'https://old.reddit.com/r/test/comments/q102/x/', domain: 'self.test' }
        : i === 3 ? { spoiler: true, thumbnail: 'spoiler', url: 'https://i.redd.it/tiny.jpg', domain: 'i.redd.it', preview: { images: [{ source: { url: 'https://preview.redd.it/tiny.jpg?s=2', width: 120, height: 90 }, resolutions: [{ url: 'https://preview.redd.it/tiny.jpg?width=108&s=d', width: 108, height: 81 }] }] } } : {} };
      const { context, page } = await open(browser, theme, world, '/user/alice/submitted/');
      await sites(context, asked);
      await page.waitForSelector('.ember-card');
      const thumbs = await page.evaluate(() => Array.from(document.querySelectorAll('.ember-card')).slice(0, 3).map((c) => { const t = c.querySelector('.ember-thumb'); const i = t && t.querySelector('img'); return { has: !!t, src: i ? i.getAttribute('src') : null, spoiler: !!t && t.hasAttribute('data-spoiler') }; }));
      check("from Reddit's data, the lightest copy at least 200 across is used", thumbs[0].src === 'https://preview.redd.it/big.jpg?width=216&s=b' && thumbs[0].spoiler, thumbs);
      check('...a written spoiler post gets no picture', !thumbs[1].src, thumbs[1]);
      check('...and a small picture uses the widest there is', thumbs[2].src === 'https://preview.redd.it/tiny.jpg?s=2', thumbs[2]);
      await context.close();
    }
  };

  return tests;
};

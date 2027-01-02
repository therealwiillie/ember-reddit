// Checks for Ember 1.30, in the same headless browser and against the same stand-in
// for Reddit as run.js (which loads this file):
//
//   giftwice   a link wrapped around a picture is one thing, never two: GIFs from
//              Reddit's own GIF button, uploaded pictures, emotes, hidden text
//   youtube    a YouTube link reaches the app, whole, wherever it is tapped, and
//              the page that holds YouTube's own player (assets/youtube.html),
//              against a stand-in for YouTube's script
//   clipshape  a clip inside a comment is never drawn in a wrong shape
//
//   node tools/pagetest/run.js giftwice
//
// Nothing here is from a real account. The markup of a GIF put in with Reddit's GIF
// button, and the data beside it, have the shape Reddit really sent on 2027-01-01,
// with every id, address and word made up.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { comment } = require('./mock.js');

// A GIF and a small silent video of the same shape (468 by 200), and a picture.
function files() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ember-130-'));
  const made = {};
  const run = (args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y'].concat(args), { stdio: 'ignore' });
  try {
    run(['-f', 'lavfi', '-i', 'testsrc=s=468x200:r=5:d=1', path.join(dir, 'a.gif')]);
    run(['-f', 'lavfi', '-i', 'testsrc=s=468x200:r=10:d=2', '-c:v', 'libvpx', '-an', path.join(dir, 'a.webm')]);
    run(['-f', 'lavfi', '-i', 'color=c=red:s=640x360', '-frames:v', '1', path.join(dir, 'a.png')]);
    for (const kind of ['gif', 'webm', 'png']) made[kind] = fs.readFileSync(path.join(dir, 'a.' + kind));
    made.shapes = {};
    for (const [name, size] of [['wide', '480x270'], ['upright', '270x480'], ['square', '320x320'], ['banner', '600x120']]) {
      run(['-f', 'lavfi', '-i', 'testsrc=s=' + size + ':r=10:d=2', '-c:v', 'libvpx', '-an', path.join(dir, name + '.webm')]);
      made.shapes[name] = fs.readFileSync(path.join(dir, name + '.webm'));
    }
  } catch (e) { /* no ffmpeg, or not that codec */ }
  const dot = Buffer.from('R0lGODlhAQABAIAAAP8AAP///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64');
  if (!made.gif) made.gif = dot;
  if (!made.png) made.png = dot;
  return made;
}

module.exports = ({ check, open, notes, themes, SHOTS }) => {
  const theme = themes[0];
  const wait = (page, ms) => page.waitForTimeout(ms);
  const tests = {};
  const media = files();
  const esc = (t) => t.replace(/&/g, '&amp;');

  // ---- what Reddit sends for a GIF from its GIF button

  const pass = (id, n) => (id + '0123456789abcdef0123456789abcdef01234567').toLowerCase().replace(/[^0-9a-f]/g, '0').slice(0, 39) + n;
  const gifOf = (id) => `https://external-preview.redd.it/${id}MadeUpName.gif?width=468&height=200&s=${pass(id, 1)}`;
  const mp4Of = (id) => `https://external-preview.redd.it/${id}MadeUpName.gif?width=468&height=200&format=mp4&s=${pass(id, 2)}`;
  const pageOf = (id) => 'https://giphy.com/gifs/' + id;
  /** Reddit's own copy of the GIF, with the link to Giphy's page wrapped around it. */
  const button = (id) => `<a href="${pageOf(id)}" target="_blank"><img src="${esc(gifOf(id))}" width="468" height="200"></a>`;
  const details = (...ids) => Object.fromEntries(ids.map((id) => ['giphy|' + id, { status: 'valid', e: 'AnimatedImage', m: 'image/gif', ext: pageOf(id), s: { y: 200, gif: gifOf(id), mp4: mp4Of(id), x: 468 }, t: 'giphy', id: 'giphy|' + id }]));
  const withGif = (id, author, body, ...ids) => comment(id, author, body, null, { media_metadata: details(...ids) });

  // ---- an uploaded picture, and an uploaded GIF

  const UPLOAD = 'https://preview.redd.it/madeupupload1.jpeg?width=640&format=pjpg&auto=webp&s=00112233445566778899aabbccddeeff00112233';
  const UPGIF = 'https://i.redd.it/madeupgif01.gif';
  const UPMP4 = 'https://preview.redd.it/madeupgif01.gif?width=468&format=mp4&s=99112233445566778899aabbccddeeff00112233';
  const link = (address, words) => `<a href="${esc(address)}">${words || esc(address)}</a>`;
  const upDetails = { madeupgif01: { status: 'valid', e: 'AnimatedImage', m: 'image/gif', s: { y: 200, gif: UPGIF, mp4: UPMP4, x: 468 }, id: 'madeupgif01' } };

  async function sites(context, asked) {
    await context.route(/^https:\/\/([a-z0-9.-]+\.)?(redd\.it|giphy\.com|redditstatic\.com|reddit-econ\.test|evil\.test)\//, (route) => {
      const url = route.request().url();
      asked.push(url);
      const u = new URL(url);
      if (/gone/i.test(u.pathname)) return route.fulfill({ status: 404, body: '' });
      if (/heavy/i.test(u.pathname) && /format=mp4/.test(u.search)) return route.fulfill({ status: 404, body: '' });
      if (/[?&]format=mp4(&|$)/.test(u.search)) return media.webm ? route.fulfill({ contentType: 'video/webm', body: media.webm }) : route.fulfill({ status: 404, body: '' });
      if (/\.gif$/.test(u.pathname)) return route.fulfill({ contentType: 'image/gif', body: media.gif });
      return route.fulfill({ contentType: 'image/png', body: media.png });
    });
  }

  /** What is drawn in one written text: every picture and video, and whether each is in Ember's box. */
  const drawn = (place) => place.evaluate((b) => ({
    media: [...b.querySelectorAll('img, video')].map((m) => ({ tag: m.tagName, src: m.getAttribute('src'), boxed: !!m.closest('.ember-inline') })),
    boxes: b.querySelectorAll('.ember-inline').length,
    links: [...b.querySelectorAll('a')].map((a) => ({ href: a.getAttribute('href'), words: a.textContent })),
    words: b.textContent.trim()
  }));
  const body = (page, id) => page.locator('.ember-post .ember-c[data-fullname="t1_' + id + '"] > .ember-c-body');
  /** Brings it onto the screen and waits until all its boxes are filled (a GIF off the screen rests as a blank). */
  const settle = async (place) => {
    for (let i = 0; i < 2; i++) {
      await place.evaluate((b) => { b.scrollIntoView({ block: 'center' }); });
      await place.evaluate((b) => new Promise((done) => {
        const until = Date.now() + 8000;
        (function look() {
          const boxes = [...b.querySelectorAll('.ember-inline')];
          const full = (x) => x.classList.contains('ember-inline-shown') && !/^data:/.test((x.querySelector('img') || { getAttribute: () => '' }).getAttribute('src'));
          if ((boxes.length && boxes.every(full)) || Date.now() > until) done();
          else setTimeout(look, 30);
        })();
      }));
    }
  };
  /** A tap on the first words of the hidden text. */
  const uncover = async (page, place) => {
    const at = await place.locator('.md-spoiler-text').evaluate((h) => { const r = h.getClientRects()[0]; return [r.x + 8, r.y + r.height / 2]; });
    await page.touchscreen.tap(at[0], at[1]);
  };
  /** How many colours the middle of something has on the screen. A cover has one. */
  const colours = async (page, place) => {
    const at = await place.first().boundingBox();
    const shot = await page.screenshot({ clip: { x: at.x + at.width * 0.15, y: at.y + at.height * 0.15, width: at.width * 0.7, height: at.height * 0.7 } });
    return page.evaluate((data) => new Promise((done) => {
      const image = new Image();
      image.onload = () => {
        const c = document.createElement('canvas'); c.width = image.width; c.height = image.height;
        const g = c.getContext('2d'); g.drawImage(image, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data; const seen = new Set();
        for (let i = 0; i < d.length; i += 4) seen.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]);
        done(seen.size);
      };
      image.src = 'data:image/png;base64,' + data;
    }), shot.toString('base64'));
  };
  const lightest = (id) => (media.webm ? { tag: 'VIDEO', src: mp4Of(id), boxed: true } : { tag: 'IMG', src: gifOf(id), boxed: true });
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  async function post(browser, world) {
    const asked = [];
    const { context, page } = await open(browser, theme, world, '/r/test/comments/p1/title_1/');
    await sites(context, asked);
    await page.reload();
    await page.waitForSelector('.ember-post .ember-c');
    return { context, page, asked };
  }

  tests.giftwice = async (browser) => {
    // ---- Reddit's GIF button, in a comment
    {
      const world = {
        postBody: '<div class="md"><p>In the post itself: ' + button('inPostGif01') + '</p></div>',
        postIs: { media_metadata: details('inPostGif01') },
        moreComments: [
          withGif('b1', 'gina', '<p>' + button('alphaGif001') + '</p>', 'alphaGif001'),
          withGif('b2', 'hal', '<p>Some words first ' + button('bravoGif002') + ' and after</p>\n<p>Second paragraph.</p>', 'bravoGif002'),
          withGif('b3', 'ida', '<p>' + button('carolGif003') + ' ' + button('deltaGif004') + '</p>', 'carolGif003', 'deltaGif004'),
          comment('b4', 'jo', '<p>' + link(pageOf('plainGif005')) + '</p>'),
          withGif('b5', 'kit', '<p>' + button('heavyGif006') + '</p>', 'heavyGif006'),
          withGif('b6', 'lou', '<p>' + button('goneGif0007') + '</p>', 'goneGif0007'),
          comment('b7', 'max', '<p>' + button('nodataGif08') + '</p>'),
          withGif('b8', 'ned', '<p><a href="' + pageOf('wordsGif009') + '">my words <img src="' + esc(gifOf('wordsGif009')) + '" width="468" height="200"></a></p>', 'wordsGif009'),
          comment('b9', 'oz', '<p>' + link('https://i.redd.it/compare.gif') + '</p>')
        ]
      };
      const { context, page, asked } = await post(browser, world);
      await body(page, 'b1').scrollIntoViewIfNeeded();
      await settle(body(page, 'b1'));
      const one = await drawn(body(page, 'b1'));
      check("a GIF from Reddit's GIF button is shown once", one.media.length === 1 && one.boxes === 1, one);
      check("...from Reddit's own copy, in its lighter video form", same(one.media[0], lightest('alphaGif001')), one);
      check('...and the link around it is not shown as well', one.links.length === 0 && one.words === '', one);
      check('...nothing was asked of Giphy, by the page or by the app', !asked.some((a) => /giphy/.test(a)) && !(await notes(page, 'inline')).some((n) => /alphaGif001/.test(n.url)), [asked.filter((a) => /giphy/.test(a)), await notes(page, 'inline')]);
      check('...and the heavier GIF was not fetched too', !media.webm || !asked.includes(gifOf('alphaGif001')), asked);

      // just like every other GIF in a comment
      await body(page, 'b9').scrollIntoViewIfNeeded();
      await settle(body(page, 'b9'));
      const look = (place) => place.locator('.ember-inline').evaluate((b) => { const r = b.getBoundingClientRect(); const s = getComputedStyle(b); const m = getComputedStyle(b.firstChild); return { w: Math.round(r.width), h: Math.round(r.height), corners: s.borderRadius, fit: m.objectFit, cover: s.overflow, margin: s.margin, cls: b.className }; });
      const mine = await look(body(page, 'b1'));
      const usual = await look(body(page, 'b9'));
      check('it has the size, corners and place of every other GIF in a comment', same(mine, usual) && mine.w <= 320 && mine.h <= 240, [mine, usual]);

      await body(page, 'b2').scrollIntoViewIfNeeded();
      await settle(body(page, 'b2'));
      const two = await drawn(body(page, 'b2'));
      check('with words around it: the words stay, and the GIF stands once among them', two.media.length === 1 && two.boxes === 1 && /^Some words first\s+and after\s+Second paragraph\.$/.test(two.words) && two.links.length === 0, two);
      const three = await (async () => { await body(page, 'b3').scrollIntoViewIfNeeded(); await settle(body(page, 'b3')); return drawn(body(page, 'b3')); })();
      check('two GIFs are two, each once', same(three.media, [lightest('carolGif003'), lightest('deltaGif004')]) && three.boxes === 2, three);

      await body(page, 'b4').scrollIntoViewIfNeeded();
      await page.waitForFunction(() => (window.__notes || []).some((n) => n.t === 'inline' && /plainGif005/.test(n.url)));
      const four = await drawn(body(page, 'b4'));
      check('a plain Giphy address is still one box, found by the app as before', four.boxes === 1 && four.links.length === 0, four);

      await body(page, 'b5').scrollIntoViewIfNeeded();
      await settle(body(page, 'b5'));
      const five = await drawn(body(page, 'b5'));
      check("when the video form will not play, Reddit's GIF is shown in the same box", same(five.media, [{ tag: 'IMG', src: gifOf('heavyGif006'), boxed: true }]), five);

      await body(page, 'b6').scrollIntoViewIfNeeded();
      await page.waitForFunction(() => !document.querySelector('.ember-c[data-fullname="t1_b6"] .ember-inline'), null, { timeout: 8000 });
      const six = await drawn(body(page, 'b6'));
      check('when neither will load, the link stands there in words: no broken picture, no second try at Giphy', six.media.length === 0 && same(six.links, [{ href: pageOf('goneGif0007'), words: pageOf('goneGif0007') }]) && !asked.some((a) => /giphy/.test(a)), six);

      await body(page, 'b7').scrollIntoViewIfNeeded();
      await settle(body(page, 'b7'));
      const seven = await drawn(body(page, 'b7'));
      check('with no video form in the data, the GIF itself is shown, once', same(seven.media, [{ tag: 'IMG', src: gifOf('nodataGif08'), boxed: true }]), seven);

      await body(page, 'b8').scrollIntoViewIfNeeded();
      await settle(body(page, 'b8'));
      const eight = await drawn(body(page, 'b8'));
      check('words in the same link stay a link, with the GIF once under them', same(eight.media, [lightest('wordsGif009')]) && same(eight.links.map((l) => [l.href, l.words.trim()]), [[pageOf('wordsGif009'), 'my words']]), eight);

      const own = page.locator('.ember-post .ember-card .ember-selftext, .ember-post .ember-card .md').first();
      await own.scrollIntoViewIfNeeded();
      await settle(own);
      const inPost = await drawn(own);
      check('in the text of a post as well', same(inPost.media, [lightest('inPostGif01')]) && inPost.links.length === 0, inPost);

      // a tap opens the viewer with Reddit's copy, and the GIF to fall back on
      await body(page, 'b1').scrollIntoViewIfNeeded();
      await settle(body(page, 'b1'));
      await page.evaluate(() => { window.__notes.length = 0; });
      const url = page.url();
      await body(page, 'b1').locator('.ember-inline').tap();
      await wait(page, 200);
      const views = await notes(page, 'view');
      check('a tap opens it full screen, once', views.filter((v) => v.state === 'open').length === 1 && page.url() === url, views);
      const shown = views.find((v) => v.state === 'video' || v.state === 'pictures');
      check("...with Reddit's video form, and its GIF in case that will not play", !media.webm || (shown && shown.state === 'video' && shown.mp4 === mp4Of('alphaGif001') && shown.gif === gifOf('alphaGif001') && shown.loops), shown);
      await context.close();
    }

    // ---- far down the thread: not fetched until near, moving only on screen
    {
      const filler = Array.from({ length: 14 }, (_, i) => comment('f' + i, 'filler' + i, '<p>' + 'Words to fill the screen. '.repeat(30) + '</p>'));
      const { context, page, asked } = await post(browser, { moreComments: filler.concat([withGif('far', 'zed', '<p>' + button('farawayGif1') + '</p>', 'farawayGif1')]).concat(filler.map((f, i) => comment('g' + i, 'after' + i, '<p>' + 'More words. '.repeat(60) + '</p>'))) });
      await wait(page, 600);
      check("a GIF from the GIF button far down the thread is not fetched", !asked.some((a) => /farawayGif1/.test(a)), asked);
      await body(page, 'far').scrollIntoViewIfNeeded();
      await settle(body(page, 'far'));
      await wait(page, 400);
      if (media.webm) {
        const playing = () => body(page, 'far').locator('video').evaluate((v) => ({ on: !v.paused, muted: v.muted, loop: v.loop }));
        const near = await playing();
        check('...it is fetched when scrolled to, and plays silently, round and round', near.on && near.muted && near.loop, near);
        await body(page, 'g9').scrollIntoViewIfNeeded();
        await wait(page, 500);
        check('...and stops off the screen', !(await playing()).on);
      }
      await context.close();
    }

    // ---- hidden text, emotes, uploads, and addresses that are not Reddit's
    {
      const EMOTE = '<img src="https://www.redditstatic.com/desktop2x/img/snoomoji/laughing.gif" width="20" height="20">';
      const SUBEMOTE = '<img src="https://reddit-econ.test/images/t5_madeup/emote-1.gif" width="60" height="60">';
      const world = { moreComments: [
        withGif('h1', 'gina', '<p>Look: <span class="md-spoiler-text">ending ' + button('secretGif01') + '</span></p>', 'secretGif01'),
        comment('h2', 'hal', '<p>Ha ' + EMOTE + ' and ' + SUBEMOTE + ' ha</p>'),
        comment('h3', 'ida', '<p>' + link(UPLOAD) + '</p>', null, { media_metadata: { madeupupload1: { status: 'valid', e: 'Image', m: 'image/jpeg', s: { y: 360, x: 640, u: UPLOAD }, id: 'madeupupload1' } } }),
        comment('h4', 'jo', '<p>' + link(UPGIF) + '</p>', null, { media_metadata: upDetails }),
        comment('h5', 'kit', '<p>' + link(UPLOAD, '&lt;image&gt;') + '</p>'),
        comment('h6', 'lou', '<p><img src="' + esc(UPLOAD) + '" width="640" height="360"></p>'),
        comment('h7', 'max', '<p><a href="https://giphy.com/gifs/evilGif0001" data-mp4="https://evil.test/x.mp4?format=mp4"><img src="' + esc(gifOf('evilGif0001')) + '" data-mp4="https://evil.test/y.mp4?format=mp4" width="468" height="200"></a></p>'),
        comment('h8', 'ned', '<p><a href="https://example.com/page"><img src="https://www.redditstatic.com/small.png" width="16" height="16"> a page</a></p>'),
        withGif('h9', 'oz', '<p>A quote:</p><blockquote><p>' + button('quoteGif001') + '</p></blockquote>', 'quoteGif001')
      ] };
      const { context, page, asked } = await post(browser, world);
      await body(page, 'h1').scrollIntoViewIfNeeded();
      await wait(page, 500);
      const hidden = await drawn(body(page, 'h1'));
      check('a GIF in hidden text is not shown, and not even fetched', hidden.boxes === 0 && !asked.some((a) => /secretGif01/.test(a)) && hidden.media.every((m) => /^data:/.test(m.src)), [hidden, asked.filter((a) => /secret/.test(a))]);
      check('...nor is there a trace of it to see', (await colours(page, body(page, 'h1').locator('img'))) === 1, await colours(page, body(page, 'h1').locator('img')));
      await uncover(page, body(page, 'h1'));
      await settle(body(page, 'h1'));
      const bared = await drawn(body(page, 'h1'));
      check('...uncovered, it is there once', same(bared.media, [lightest('secretGif01')]) && bared.links.length === 0, bared);

      const emotes = await drawn(body(page, 'h2'));
      check('emotes stay where they are, among the words', emotes.boxes === 0 && emotes.media.length === 2 && emotes.media.every((m) => !m.boxed), emotes);
      const sizes = await body(page, 'h2').locator('img').evaluateAll((all) => all.map((i) => Math.round(i.getBoundingClientRect().width)));
      check('...at their own small size', sizes[0] <= 20 && sizes[1] <= 60, sizes);

      for (const [id, what, want] of [
        ['h3', 'an uploaded picture', { tag: 'IMG', src: UPLOAD, boxed: true }],
        ['h4', 'an uploaded GIF, in its lighter video form,', media.webm ? { tag: 'VIDEO', src: UPMP4, boxed: true } : { tag: 'IMG', src: UPGIF, boxed: true }],
        ['h5', 'an uploaded picture the way Reddit\'s own pages write it, as "<image>",', { tag: 'IMG', src: UPLOAD, boxed: true }],
        ['h6', 'a picture with no link around it', { tag: 'IMG', src: UPLOAD, boxed: true }]
      ]) {
        await settle(body(page, id));
        const got = await drawn(body(page, id));
        check(what + ' is shown once, with no words left over', same(got.media, [want]) && got.words === '', got);
      }

      await body(page, 'h7').scrollIntoViewIfNeeded();
      await settle(body(page, 'h7'));
      const evil = await drawn(body(page, 'h7'));
      check("a video address that is not one of Reddit's own is never used", same(evil.media, [{ tag: 'IMG', src: gifOf('evilGif0001'), boxed: true }]) && !asked.some((a) => /evil\.test/.test(a)), evil);
      const small = await drawn(body(page, 'h8'));
      check('a small picture inside a link with words leaves the link alone', small.boxes === 0 && small.links.length === 1 && small.media.length === 1, small);
      await body(page, 'h9').scrollIntoViewIfNeeded();
      const quoted = body(page, 'h9').locator('blockquote');
      await settle(quoted);
      check('in a quote it is shown once too', same((await drawn(quoted)).media, [lightest('quoteGif001')]), await drawn(quoted));
      if (SHOTS) await page.screenshot({ path: SHOTS + '/giftwice.png', fullPage: true });
      await context.close();
    }

    // ---- hidden text that is nothing but a GIF, and other corners
    {
      const held = (id) => '<span class="md-spoiler-text">' + button(id) + '</span>';
      const pic = (n, extra) => '<img src="' + esc(gifOf(n)) + '" ' + (extra || 'width="468" height="200"') + '>';
      const world = { moreComments: [
        withGif('e1', 'gina', '<p>' + held('onlyGif0001') + '</p>', 'onlyGif0001'),
        withGif('e2', 'hal', '<p><a href="' + pageOf('inLinkGif01') + '"><span class="md-spoiler-text">' + pic('inLinkGif01') + '</span></a></p>', 'inLinkGif01'),
        withGif('e3', 'ida', '<p><a href="' + pageOf('pairGif0001') + '">' + pic('pairGif0001') + pic('pairGif0002') + '</a></p>', 'pairGif0001', 'pairGif0002'),
        withGif('e4', 'jo', '<p><a href="' + pageOf('besideGif01') + '">' + pic('besideGif01') + '<img src="https://www.redditstatic.com/emote.gif" width="20" height="20"></a></p>', 'besideGif01'),
        withGif('e5', 'kit', '<p><a href="' + pageOf('smallGif001') + '">' + pic('smallGif001', 'width="60" height="50"') + '</a></p>', 'smallGif001'),
        withGif('e6', 'lou', '<p><a href="' + pageOf('wordsGif001') + '">two: ' + pic('wordsGif001') + pic('wordsGif002') + '</a></p>', 'wordsGif001', 'wordsGif002'),
        withGif('e7', 'max', '<p><a href="' + pageOf('goneGif0011') + '">' + pic('goneGif0011') + pic('goneGif0012') + '</a></p>', 'goneGif0011', 'goneGif0012')
      ] };
      const { context, page, asked } = await post(browser, world);
      for (const [id, name, what] of [['e1', 'onlyGif0001', 'hidden text that is only a GIF'], ['e2', 'inLinkGif01', 'a GIF hidden inside its own link']]) {
        await body(page, id).scrollIntoViewIfNeeded();
        await wait(page, 300);
        const frame = await body(page, id).locator('img').boundingBox();
        check(what + ': a cover is there, no larger than a picture not loaded yet, and nothing is fetched', frame.width >= 48 && frame.width <= 169 && frame.height >= 36 && frame.height <= 127 && !asked.some((a) => a.includes(name)) && (await colours(page, body(page, id).locator('img'))) === 1, frame);
        const url = page.url();
        await page.touchscreen.tap(frame.x + frame.width / 2, frame.y + frame.height / 2);
        await settle(body(page, id));
        const got = await drawn(body(page, id));
        check('...a tap in the middle of it uncovers it, once, and leads nowhere', same(got.media, [lightest(name)]) && got.links.length === 0 && page.url() === url && !asked.some((a) => /giphy/.test(a)), got);
      }
      const look = async (id) => { await body(page, id).scrollIntoViewIfNeeded(); await settle(body(page, id)); return drawn(body(page, id)); };
      const pair = await look('e3');
      check('two GIFs in one link are both there, each once', same(pair.media, [lightest('pairGif0001'), lightest('pairGif0002')]) && pair.links.length === 0, pair);
      const beside = await look('e4');
      check('an emote beside a GIF in its link stays', beside.media.length === 2 && beside.media.filter((m) => m.boxed).length === 1 && beside.media.some((m) => /emote/.test(m.src)), beside);
      const small = await look('e5');
      check('a small GIF is shown once as well', same(small.media, [lightest('smallGif001')]) && small.links.length === 0, small);
      const words = await look('e6');
      check('two GIFs in a link with words: the words stay a link, both GIFs under them, in their order', same(words.media, [lightest('wordsGif001'), lightest('wordsGif002')]) && words.links.length === 1 && words.links[0].words.trim() === 'two:', words);
      await body(page, 'e7').scrollIntoViewIfNeeded();
      await page.waitForFunction(() => !document.querySelector('.ember-c[data-fullname="t1_e7"] .ember-inline'), null, { timeout: 8000 });
      const gone = await drawn(body(page, 'e7'));
      check('when neither of two will load, each leaves its address', gone.media.length === 0 && gone.links.length === 2 && gone.links[0].href === pageOf('goneGif0011') && gone.links[1].href === gifOf('goneGif0012'), gone);
      check('nothing at all was asked of Giphy', !asked.some((a) => /giphy/.test(a)) && (await notes(page, 'inline')).length === 0, asked.filter((a) => /giphy/.test(a)));
      await context.close();
    }

    // ---- the blur switch covers them in a post marked NSFW, also after hidden text is uncovered
    {
      const world = { set: { blur: true }, postIs: { over_18: true }, moreComments: [withGif('n1', 'gina', '<p>' + button('nsfwGif0001') + '</p>', 'nsfwGif0001'), withGif('n2', 'hal', '<p><span class="md-spoiler-text">' + button('nsfwGif0002') + '</span></p>', 'nsfwGif0002')] };
      const { context, page } = await post(browser, world);
      await settle(body(page, 'n1'));
      const frame = async () => { await body(page, 'n2').scrollIntoViewIfNeeded(); return body(page, 'n2').locator('img').boundingBox(); };
      const f = await frame();
      await page.touchscreen.tap(f.x + f.width / 2, f.y + f.height / 2);
      await settle(body(page, 'n2'));
      const marks = await page.evaluate(() => [...document.querySelectorAll('.ember-post .ember-c .ember-inline')].map((b) => [b.getAttribute('data-nsfw'), getComputedStyle(b.firstChild).filter]));
      check('in an NSFW post every GIF is marked for the blur switch', marks.length === 2 && marks.every((m) => m[0] === '1'), marks);
      await context.close();
    }

    // ---- a thread with more GIFs than a phone can hold players for
    if (media.webm) {
      const ids = Array.from({ length: 40 }, (_, i) => 'crowdGif' + String(100 + i));
      const { context, page } = await post(browser, { moreComments: ids.map((id, i) => withGif('q' + i, 'many', '<p>' + 'Words. '.repeat(40) + '</p><p>' + button(id) + '</p>', id)) });
      const live = () => page.evaluate(() => [...document.querySelectorAll('.ember-inline video')].filter((v) => v.hasAttribute('src')).length);
      let most = 0;
      for (let i = 0; i < ids.length; i += 3) { await body(page, 'q' + i).scrollIntoViewIfNeeded(); await wait(page, 130); most = Math.max(most, await live()); }
      await settle(body(page, 'q39'));
      await wait(page, 300);
      const held = await live();
      check('in a thread of 40 GIFs only those near the screen are kept loaded', held <= 20 && most <= 24 && await page.locator('.ember-inline video').count() === 40, [held, most]);
      const scroller = () => page.evaluate(() => (document.querySelector('.ember-post-over') || document.scrollingElement).scrollHeight);
      const tall = await scroller();
      await body(page, 'q0').scrollIntoViewIfNeeded();
      await page.waitForFunction(() => { const v = document.querySelector('.ember-c[data-fullname="t1_q0"] video'); return v && v.hasAttribute('src') && v.readyState >= 2 && !v.paused; }, null, { timeout: 8000 });
      const first = await drawn(body(page, 'q0'));
      check('...back at the top the first one plays again, and nothing has moved', same(first.media, [lightest(ids[0])]) && Math.abs(await scroller() - tall) < 3, [first, tall, await scroller()]);
      await context.close();
    }

    // ---- "Load more replies", in both of Reddit's forms
    {
      const written = (data) => JSON.stringify(data).replace(/[<>&]/g, (c) => '\\u00' + c.charCodeAt(0).toString(16).toUpperCase());
      const answer = (things) => ({ body: written({ json: { errors: [], data: { things } } }) });
      const md = '<p>' + button('loadedGif01') + '</p>';
      const full = comment('k1', 'ivan', md, null, { parent_id: 't1_c1b', media_metadata: details('loadedGif01') });
      const markup = `\n<div class=" thing id-t1_k1 noncollapsed  comment " id="thing_t1_k1" data-fullname="t1_k1" data-type="comment" data-author="ivan" data-permalink="/r/test/comments/p1/title_1/k1/"><p class="parent"><a name="k1"></a></p><div class="midcol unvoted"><div class="arrow up"></div><div class="arrow down"></div></div><div class="entry unvoted"><p class="tagline"><a href="javascript:void(0)" class="expand">[–]</a><a href="https://old.reddit.com/user/ivan" class="author">ivan</a> <span class="score unvoted" title="3">3 points</span> <time datetime="2027-01-01T08:00:00+00:00">1 hour ago</time></p><form action="#" class="usertext" id="form-t1_k1x"><div class="usertext-body md-container ">\n<div class="md">${md}\n</div>\n</div></form></div><div class="child"></div><div class="clearleft"></div></div>`;
      const short = { kind: 't1', data: { parent: 't1_c1b', content: markup, contentText: 'x', contentHTML: '<div class="md">' + md + '</div>', link: 't3_p1', replies: '', id: 't1_k1' } };
      for (const [form, thing, want] of [['full', full, lightest('loadedGif01')], ['short', short, { tag: 'IMG', src: gifOf('loadedGif01'), boxed: true }]]) {
        const world = { set: { me: 'maya' }, more: () => answer([thing]), moreComments: [comment('c1b', 'carol', '<p>Another first comment.</p>', [{ kind: 'more', data: { id: 'k1', name: 't1_k1', parent_id: 't1_c1b', children: ['k1', 'k2'], count: 2 } }])] };
        const { context, page, asked } = await post(browser, world);
        await page.locator('.ember-post .ember-c-more').first().scrollIntoViewIfNeeded();
        await page.locator('.ember-post .ember-c-more').first().tap();
        await page.waitForSelector('[data-fullname="t1_k1"]');
        await body(page, 'k1').scrollIntoViewIfNeeded();
        await settle(body(page, 'k1'));
        const got = await drawn(body(page, 'k1'));
        check(`in replies loaded afterwards (Reddit's ${form} form) it is shown once`, same(got.media, [want]) && got.links.length === 0 && !asked.some((a) => /giphy/.test(a)), got);
        await context.close();
      }
    }

    // ---- a person's comments, the inbox, and Reddit's own page with Fast loading off
    {
      const asked = [];
      const listBody = '<div class="md"><p>' + button('listedGif01') + '</p></div>';
      const world = { listed: () => ({ body_html: listBody, media_metadata: details('listedGif01') }), mailBody: '<div class="md"><p>' + button('mailedGif01') + '</p></div>' };
      const { context, page } = await open(browser, theme, world, '/');
      await sites(context, asked);
      await page.goto('https://old.reddit.com/user/alice/comments/');
      await page.waitForSelector('.ember-pc .ember-inline-shown');
      const listed = await drawn(page.locator('.ember-pc').first());
      check("in a person's list of comments it is shown once", same(listed.media, [lightest('listedGif01')]) && !listed.links.some((l) => /giphy/.test(l.href)), listed);
      await page.goto('https://old.reddit.com/message/inbox/');
      await page.waitForSelector('.ember-inline-shown');
      const mailed = await page.evaluate(() => [...document.querySelectorAll('.ember-inline')].map((b) => [...b.querySelectorAll('img, video')].map((m) => m.tagName + ' ' + m.getAttribute('src'))));
      const loose = await page.evaluate(() => [...document.querySelectorAll('.md img, .md video')].filter((m) => !m.closest('.ember-inline')).length);
      check('in the inbox it is shown once', same(mailed, [['IMG ' + gifOf('mailedGif01')]]) && loose === 0, [mailed, loose]);
      check('...and nothing was asked of Giphy', !asked.some((a) => /giphy/.test(a)) && (await notes(page, 'inline')).length === 0, asked);
      await context.close();
    }
    {
      const asked = [];
      const thing = (id, md) => `<div class=" thing id-t1_${id} noncollapsed  comment " id="thing_t1_${id}" data-fullname="t1_${id}" data-type="comment" data-author="ivan" data-permalink="/r/test/comments/p1/title_1/${id}/"><p class="parent"><a name="${id}"></a></p><div class="midcol unvoted"><div class="arrow up"></div><div class="arrow down"></div></div><div class="entry unvoted"><p class="tagline"><a href="javascript:void(0)" class="expand">[–]</a><a href="https://old.reddit.com/user/ivan" class="author">ivan</a> <span class="score unvoted" title="3">3 points</span> <time datetime="2027-01-01T08:00:00+00:00">1 hour ago</time></p><form action="#" class="usertext" id="form-t1_${id}x"><div class="usertext-body md-container ">\n<div class="md">${md}\n</div>\n</div></form><ul class="flat-list buttons"><li class="first"><a class="bylink" href="/r/test/comments/p1/title_1/${id}/">permalink</a></li></ul></div><div class="child"></div><div class="clearleft"></div></div>`;
      const page0 = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>page</title><script>window.r = { config: { modhash: "hash123" } }; document.addEventListener('click', function (e) { var s = e.target.closest && e.target.closest('.md-spoiler-text'); if (s) s.classList.add('revealed'); });</script></head><body class="comments-page loggedin"><div id="header"></div><div class="content" role="main"><div id="siteTable" class="sitetable linklisting"><div class="thing id-t3_p1 link self" data-fullname="t3_p1" data-author="alice" data-subreddit="test" data-permalink="/r/test/comments/p1/title_1/" data-url="/r/test/comments/p1/title_1/" data-domain="self.test" data-timestamp="${Date.now()}"><div class="midcol unvoted"><div class="arrow up"></div><div class="score unvoted" title="10">10</div><div class="arrow down"></div></div><div class="entry unvoted"><div class="top-matter"><p class="title"><a class="title" href="/r/test/comments/p1/title_1/">Post number 1</a></p><p class="tagline">submitted by <a class="author" href="https://old.reddit.com/user/alice">alice</a></p><ul class="flat-list buttons"><li class="first"><a class="comments" href="/r/test/comments/p1/title_1/">2 comments</a></li></ul></div><div class="expando"><form action="#" class="usertext" id="form-t3_p1x"><div class="usertext-body md-container "><div class="md"><p>${button('theirPost01')}</p></div></div></form></div></div><div class="child"></div><div class="clearleft"></div></div></div><div class="commentarea"><div class="sitetable nestedlisting">${thing('o1', '<p>' + button('theirsGif01') + '</p>')}${thing('o2', '<p>Hidden <span class="md-spoiler-text">so ' + button('theirSecret') + '</span></p>')}${thing('o3', '<p>' + link(UPLOAD, '&lt;image&gt;') + '</p>')}</div></div></div></body></html>`;
      const { context, page } = await open(browser, theme, { set: { off: ['feed'] } }, '/');
      await sites(context, asked);
      await context.route('https://old.reddit.com/r/test/comments/p1/title_1/', (route) => (route.request().resourceType() === 'document' ? route.fulfill({ contentType: 'text/html', body: page0 }) : route.fallback()));
      await page.goto('https://old.reddit.com/r/test/comments/p1/title_1/');
      await page.waitForSelector('.thing.comment .ember-inline-shown');
      const theirs = (id) => page.locator('.thing.id-t1_' + id + ' .usertext-body .md').first();
      const first = await drawn(theirs('o1'));
      check("on Reddit's own page (Fast loading off) it is shown once", same(first.media, [{ tag: 'IMG', src: gifOf('theirsGif01'), boxed: true }]) && first.links.length === 0, first);
      const third = await (async () => { await theirs('o3').scrollIntoViewIfNeeded(); await settle(theirs('o3')); return drawn(theirs('o3')); })();
      check('...and an uploaded picture too', same(third.media, [{ tag: 'IMG', src: UPLOAD, boxed: true }]) && third.words === '', third);
      await theirs('o2').scrollIntoViewIfNeeded();
      await page.waitForFunction(() => { const i = document.querySelector('.md-spoiler-text img'); return i.complete && i.naturalWidth > 1; });
      check('...one in hidden text cannot be seen, though Reddit has loaded it', (await colours(page, theirs('o2').locator('.md-spoiler-text img'))) === 1);
      await theirs('o2').scrollIntoViewIfNeeded();
      await uncover(page, theirs('o2'));
      await settle(theirs('o2'));
      const second = await drawn(theirs('o2'));
      check('...until it is uncovered, and then it is there once', same(second.media, [{ tag: 'IMG', src: gifOf('theirSecret'), boxed: true }]), second);
      const text = page.locator('.thing.link .usertext-body .md').first();
      await settle(text);
      const top = await drawn(text);
      check("...and the same in the post's own text there", same(top.media, [{ tag: 'IMG', src: gifOf('theirPost01'), boxed: true }]) && top.links.length === 0, top);
      check('...and nothing was asked of Giphy', !asked.some((a) => /giphy/.test(a)) && (await notes(page, 'inline')).length === 0, asked);
      if (SHOTS) await page.screenshot({ path: SHOTS + '/giftwice-theirs.png', fullPage: true });
      // wherever Reddit's own script listens, and whatever it does with the tap
      for (const [where, first] of [['on the page\'s body', "document.addEventListener('DOMContentLoaded', function () { document.body.addEventListener('click', REVEAL); });"], ['before Ember', "document.addEventListener('click', REVEAL);"], ['and stops the tap there', "document.addEventListener('DOMContentLoaded', function () { document.body.addEventListener('click', function (e) { if (REVEAL(e)) { e.preventDefault(); e.stopPropagation(); } }); });"]]) {
        const html = page0.replace(/document\.addEventListener\('click', function \(e\) \{.*?\}\);<\/script>/, '</script>').replace('<p>' + link(UPLOAD, '&lt;image&gt;') + '</p>', '<p><span class="md-spoiler-text">' + button('theirOnly01') + '</span></p>');
        const { context: c2, page: p2 } = await open(browser, theme, { set: { off: ['feed'] }, before: "function REVEAL(e) { var s = e.target.closest && e.target.closest('.md-spoiler-text'); if (!s || s.classList.contains('revealed')) return false; s.classList.add('revealed'); return true; }\n" + first }, '/');
        const went = [];
        await sites(c2, went);
        await c2.route('https://old.reddit.com/r/test/comments/p1/title_1/', (route) => (route.request().resourceType() === 'document' ? route.fulfill({ contentType: 'text/html', body: html }) : route.fallback()));
        await p2.goto('https://old.reddit.com/r/test/comments/p1/title_1/');
        const only = p2.locator('.thing.id-t1_o3 .usertext-body .md').first();
        await only.scrollIntoViewIfNeeded();
        const f = await only.locator('img').boundingBox();
        await p2.touchscreen.tap(f.x + f.width / 2, f.y + f.height / 2);
        await settle(only);
        const got = await drawn(only);
        check(`when Reddit's own script listens ${where}: uncovered, there once, and the tap leads nowhere`, same(got.media, [{ tag: 'IMG', src: gifOf('theirOnly01'), boxed: true }]) && got.links.length === 0 && !went.some((a) => /giphy/.test(a)), [got, went]);
        await c2.close();
      }
      // Reddit's own inbox page
      await context.route('https://old.reddit.com/message/inbox/', (route) => (route.request().resourceType() === 'document' ? route.fulfill({ contentType: 'text/html', body: page0.replace(/<div id="siteTable"[\s\S]*<\/body>/, `<div id="siteTable" class="sitetable"><div class=" thing id-t1_m1 was-comment message" data-fullname="t1_m1"><p class="subject">comment reply</p><div class="entry unvoted"><div class="noncollapsed"><p class="tagline">from ivan</p><form action="#" class="usertext"><div class="usertext-body"><div class="md"><p>${button('theirMail01')}</p></div></div></form></div></div><div class="child"></div></div></div></div></body>`) }) : route.fallback()));
      await page.goto('https://old.reddit.com/message/inbox/');
      await page.waitForSelector('.thing.message .ember-inline-shown');
      const mail = await drawn(page.locator('.thing.message .usertext-body .md').first());
      check("...and on Reddit's own inbox page", same(mail.media, [{ tag: 'IMG', src: gifOf('theirMail01'), boxed: true }]) && mail.links.length === 0, mail);
      await context.close();
    }
  };

  // --------------------------------------------------------------- youtube

  const TUBE = 'dQw4w9WgXcQ';
  /** Every address the page tried to leave for, as the app would be asked about it. */
  const leavings = async (context) => {
    const left = [];
    await context.route(/^https?:\/\/([a-z0-9.-]+\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com|ytimg\.com|google\.com)\//, (route) => {
      left.push({ url: route.request().url(), by: route.request().resourceType() });
      return route.fulfill({ status: 204, body: '' });
    });
    return left;
  };

  tests.youtube = async (browser) => {
    // ---- a post, from its thumbnail, in a feed, in a list of posts and on its own screen
    for (const layout of ['cards', 'compact']) {
      const links = { 1: `https://www.youtube.com/watch?v=${TUBE}&t=1m30s`, 2: `https://youtu.be/${TUBE}?si=abc&t=42`, 3: `https://www.youtube.com/shorts/${TUBE}`, 4: `http://www.youtube.com/watch?v=${TUBE}`, 5: 'https://www.youtube.com/playlist?list=PL123', 6: `https://www.youtube.com/live/${TUBE}` };
      const { context, page } = await open(browser, theme, { feedSize: 6, links, set: layout === 'compact' ? { layout: 'compact' } : {} }, '/r/test/');
      const left = await leavings(context);
      await page.waitForSelector('.ember-card');
      await wait(page, 300);
      check(`${layout}: a feed with YouTube posts loads nothing from YouTube`, left.length === 0, left);
      for (let i = 1; i <= 6; i++) {
        await page.evaluate(() => { window.__notes.length = 0; });
        const thumb = page.locator('.ember-thumb').nth(i - 1);
        await thumb.scrollIntoViewIfNeeded();
        await thumb.tap();
        await wait(page, 120);
        const view = await notes(page, 'view');
        check(`${layout}: the thumbnail of ${links[i]} hands the whole link to the app, once`, view.length === 1 && view[0].state === 'host' && view[0].link === links[i].replace('http:', 'https:') && view[0].id > 0 && left.length === 0, [view, left]);
        check('...and the post looks read', await page.locator('.ember-card').nth(i - 1).evaluate((c) => c.classList.contains('ember-read')));
      }
      await context.close();
    }
    {
      const world = { postIs: { url: `https://youtu.be/${TUBE}?t=61`, domain: 'youtu.be', is_self: false, selftext_html: null } };
      const { context, page } = await open(browser, theme, world, '/r/test/comments/p1/title_1/');
      const left = await leavings(context);
      await page.waitForSelector('.ember-post .ember-top-card .ember-thumb, .ember-post .ember-card .ember-thumb');
      await page.evaluate(() => { window.__notes.length = 0; });
      await page.locator('.ember-post .ember-card .ember-thumb').first().tap();
      await wait(page, 150);
      const view = await notes(page, 'view');
      check('on its own screen too', view.length === 1 && view[0].state === 'host' && view[0].link === `https://youtu.be/${TUBE}?t=61` && left.length === 0, [view, left]);
      await context.close();
    }

    // ---- links in what people wrote: the page goes to the address itself, and the app catches that
    const forms = [`https://www.youtube.com/watch?v=${TUBE}&t=90`, `https://youtu.be/${TUBE}?t=90`, `https://www.youtube.com/shorts/${TUBE}`, `https://www.youtube.com/live/${TUBE}?t=5`];
    const md = '<div class="md"><p>' + forms.map((f, i) => (i % 2 ? link(f, 'see this') : link(f))).join(' and ') + '</p></div>';
    const tapAll = async (where, page, left, scope) => {
      const all = page.locator(scope + ' a[href*="youtu"]');
      check(`${where}: a YouTube link stays a link, and nothing is loaded for it`, await all.count() === forms.length && left.length === 0, [await all.count(), left]);
      for (let i = 0; i < forms.length; i++) {
        left.length = 0;
        await all.nth(i).scrollIntoViewIfNeeded();
        await all.nth(i).tap();
        await wait(page, 150);
        check(`${where}: ${forms[i]} leaves whole, once, and nothing else with it`, left.length === 1 && left[0].url === forms[i] && left[0].by === 'document', left);
      }
    };
    {
      const world = { postBody: md, moreComments: [comment('y1', 'gina', md)] };
      const { context, page } = await open(browser, theme, world, '/r/test/comments/p1/title_1/');
      const left = await leavings(context);
      await page.waitForSelector('.ember-post .ember-c[data-fullname="t1_y1"]');
      await wait(page, 300);
      left.length = 0;
      await tapAll("a post's own text", page, left, '.ember-post .ember-card');
      left.length = 0;
      await tapAll('a comment', page, left, '.ember-post .ember-c[data-fullname="t1_y1"] > .ember-c-body');
      await context.close();
    }
    {
      const { context, page } = await open(browser, theme, { listed: () => ({ body_html: md }), mailBody: md }, '/user/alice/comments/');
      const left = await leavings(context);
      await page.waitForSelector('.ember-pc');
      await wait(page, 200);
      await tapAll("a person's comments", page, left, '.ember-pc:first-child');
      left.length = 0;
      await page.goto('https://old.reddit.com/message/inbox/');
      await page.waitForSelector('a[href*="youtu"]');
      await wait(page, 200);
      const mail = page.locator('a[href*="youtu"]').first();
      await mail.tap();
      await wait(page, 150);
      check('the inbox: a YouTube link leaves whole, once', left.length === 1 && left[0].url === forms[0] && left[0].by === 'document', left);
      await context.close();
    }

    // ---- the page that holds YouTube's own player
    const html = fs.readFileSync(path.join(__dirname, '../../app/src/main/assets/youtube.html'), 'utf8').replace('__APP__', 'app.ember.reader').replace('__VIDEO__', TUBE).replace('__START__', '90');
    const SCRIPT = `window.YT = { Player: function (id, options) {
      window.__made = { id: id, was: document.getElementById(id).tagName, events: Object.keys(options.events).sort() };
      window.__events = options.events; window.__calls = [];
      var self = this; this.at = 90.7;
      this.playVideo = function () { window.__calls.push('play'); };
      this.pauseVideo = function () { window.__calls.push('pause'); };
      this.getCurrentTime = function () { return self.at; };
      window.__player = this;
    } }; setTimeout(function () { window.onYouTubeIframeAPIReady(); }, 20);`;
    async function player(script) {
      const context = await browser.newContext({ viewport: { width: 412, height: 232 }, hasTouch: true, isMobile: true });
      const asked = [];
      await context.addInitScript(() => { if (window.top === window) { window.__told = []; window.EmberTube = { postMessage: (t) => window.__told.push(JSON.parse(t)) }; } });
      await context.route('**/*', (route) => {
        const request = route.request();
        const url = request.url();
        asked.push({ url, from: request.headers().referer || '' });
        if (url === 'https://app.ember.reader/') return route.fulfill({ contentType: 'text/html', body: html });
        if (/^https:\/\/www\.youtube\.com\/iframe_api$/.test(url)) return script ? route.fulfill({ contentType: 'text/javascript', body: script }) : route.abort();
        if (/^https:\/\/www\.youtube-nocookie\.com\/embed\//.test(url)) return route.fulfill({ contentType: 'text/html', body: '<body style="margin:0;background:#234">the player</body>' });
        return route.abort();
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto('https://app.ember.reader/');
      const told = () => page.evaluate(() => window.__told.splice(0));
      return { context, page, asked, told, errors };
    }
    {
      const { context, page, asked, told, errors } = await player(SCRIPT);
      await page.waitForFunction(() => window.__made);
      const embeds = asked.filter((a) => /nocookie/.test(a.url));
      const at = new URL(embeds[0].url);
      check('the player asked for is the right video, from where the link said, in the more private form', embeds.length === 1 && at.hostname === 'www.youtube-nocookie.com' && at.pathname === '/embed/' + TUBE && at.searchParams.get('start') === '90', embeds);
      check('...playing in its place, with its script listening to this page only', at.searchParams.get('playsinline') === '1' && at.searchParams.get('enablejsapi') === '1' && at.searchParams.get('origin') === 'https://app.ember.reader', at.search);
      check("...told who shows it, as YouTube's rules ask", embeds[0].from === 'https://app.ember.reader/', embeds[0]);
      check('...and only YouTube was asked for anything', asked.every((a) => /^https:\/\/(app\.ember\.reader\/$|www\.youtube\.com\/iframe_api$|www\.youtube-nocookie\.com\/embed\/)/.test(a.url)), asked);
      const room = await page.evaluate(() => { const f = document.getElementById('player'); const r = f.getBoundingClientRect(); const spots = [[2, 2], [innerWidth - 2, 2], [2, innerHeight - 2], [innerWidth - 2, innerHeight - 2], [innerWidth / 2, innerHeight / 2]]; return { fills: r.left === 0 && r.top === 0 && r.width === innerWidth && r.height === innerHeight, free: spots.every((p) => document.elementFromPoint(p[0], p[1]) === f), full: f.allowFullscreen, allow: f.allow, scrolls: document.documentElement.scrollHeight > innerHeight }; });
      check('the player fills the page and nothing lies over it', room.fills && room.free && !room.scrolls, room);
      check('...and may fill the screen and start by itself', room.full && /fullscreen/.test(room.allow) && /autoplay/.test(room.allow), room);
      check("YouTube's script is given the player that is there", await page.evaluate(() => window.__made.id === 'player' && window.__made.was === 'IFRAME'));
      check('nothing is said before the player is ready', (await told()).length === 0);
      await page.evaluate(() => { window.__events.onReady({}); window.__events.onReady({}); });
      check('ready is said once', same(await told(), [{ t: 'ready' }]));
      await page.evaluate(() => { window.emberTube.play(); window.emberTube.pause(); });
      check('the app can ask it to play and to pause', same(await page.evaluate(() => window.__calls), ['play', 'pause']));
      check('...and where it is', await page.evaluate(() => window.emberTube.now()) === 90);
      await page.evaluate(() => { window.__events.onStateChange({ data: 1 }); window.__player.at = 125.2; window.__events.onStateChange({ data: 2 }); window.__events.onStateChange({ data: 0 }); });
      check('playing, paused and ended are told, with the second', same(await told(), [{ t: 'state', state: 1, at: 90 }, { t: 'state', state: 2, at: 125 }, { t: 'state', state: 0, at: 125 }]));
      await page.evaluate(() => { window.__events.onError({ data: 150 }); window.__events.onAutoplayBlocked({}); });
      check("YouTube's own numbers for what went wrong are passed on", same(await told(), [{ t: 'error', code: 150 }, { t: 'blocked' }]));
      check('no errors in the page', errors.length === 0, errors);
      await page.evaluate(() => { window.__player.getCurrentTime = () => { throw new Error('gone'); }; });
      check('a player that does not answer is at 0, not an error', await page.evaluate(() => window.emberTube.now()) === 0);
      await context.close();
    }
    {
      const { context, page, told, errors } = await player(null);
      await page.waitForFunction(() => window.__told.length > 0);
      check("when YouTube's script does not come, that is said at once", same(await told(), [{ t: 'broken', why: 'its script did not come' }]));
      await page.evaluate(() => { window.emberTube.play(); window.emberTube.pause(); });
      check('...and asking it to play then does no harm', errors.length === 0 && await page.evaluate(() => window.emberTube.now()) === 0, errors);
      await context.close();
    }
    {
      const { context, page, told } = await player('window.YT = { Player: function () { throw new Error("no such thing"); } }; window.onYouTubeIframeAPIReady();');
      await page.waitForFunction(() => window.__told.length > 0);
      check('...and when it fails, why', same(await told(), [{ t: 'broken', why: 'no such thing' }]));
      await context.close();
    }
  };

  // ------------------------------------------------------------- clipshape

  tests.clipshape = async (browser) => {
    if (!media.shapes || !media.shapes.banner) { console.log('(no ffmpeg with libvpx: clipshape left out)'); return; }
    const names = Object.keys(media.shapes);
    const clip = (name) => `https://preview.redd.it/${name}clip01.gif?width=480&format=mp4&s=99112233445566778899aabbccddeeff00112233`;
    const world = {
      moreComments: names.map((name) => comment('s' + name, 'gina', '<p>' + link(`https://i.redd.it/${name}clip01.gif`) + '</p>', null, { media_metadata: { [name + 'clip01']: { status: 'valid', e: 'AnimatedImage', m: 'image/gif', s: { y: 100, x: 100, gif: `https://i.redd.it/${name}clip01.gif`, mp4: clip(name) }, id: name + 'clip01' } } })),
      // Looks at every clip on the page each time the screen is drawn, from before the page is made.
      before: `(function look() {
        window.__seen = window.__seen || {};
        document.querySelectorAll('.ember-inline video').forEach(function (v) {
          var name = (/it\\/([a-z]+)clip/.exec(v.getAttribute('src') || '') || [])[1];
          if (!name) return;
          var r = v.getBoundingClientRect(), s = getComputedStyle(v);
          var can = s.opacity !== '0' && s.visibility !== 'hidden' && r.width > 0;
          var seen = window.__seen[name] = window.__seen[name] || { looks: 0, visible: 0, wrong: [], early: 0 };
          seen.looks++;
          if (!can) return;
          seen.visible++;
          if (!v.videoWidth || v.readyState < 2) seen.early++;
          if (Math.abs(r.width / r.height - v.videoWidth / v.videoHeight) > 0.03) seen.wrong.push([r.width, r.height, s.objectFit]);
          seen.box = [Math.round(r.width), Math.round(r.height)]; seen.real = [v.videoWidth, v.videoHeight];
        });
        requestAnimationFrame(look);
      })();`
    };
    const { context, page } = await open(browser, theme, world, '/');
    await context.route(/^https:\/\/([a-z0-9.-]+\.)?redd\.it\//, async (route) => {
      const name = (/\/([a-z]+)clip01/.exec(route.request().url()) || [])[1];
      await new Promise((done) => setTimeout(done, 120));           // as over a phone's network
      return route.fulfill(media.shapes[name] ? { contentType: 'video/webm', body: media.shapes[name] } : { status: 404, body: '' });
    });
    await page.goto('https://old.reddit.com/r/test/comments/p1/title_1/');
    for (const name of names) {
      await body(page, 's' + name).scrollIntoViewIfNeeded();
      await settle(body(page, 's' + name));
      await wait(page, 200);
      const turned = { width: 880, height: 412 };
      const seen = await page.evaluate((n) => window.__seen[n], name);
      check(`a clip in a comment (${name}) is not to be seen before it has a picture and a shape`, seen && seen.visible > 0 && seen.early === 0 && seen.looks > seen.visible, seen);
      check('...and never for a moment in a wrong shape', seen && seen.wrong.length === 0 && Math.abs(seen.box[0] / seen.box[1] - seen.real[0] / seen.real[1]) < 0.03, seen);
      await page.setViewportSize(turned);
      await wait(page, 120);
      await page.setViewportSize({ width: 412, height: 880 });
      await wait(page, 60);
      const after = await page.evaluate((n) => window.__seen[n], name);
      check('...nor while the phone is turned', after.wrong.length === 0 && Math.abs(after.box[0] / after.box[1] - after.real[0] / after.real[1]) < 0.03, after);
    }
    await context.close();
  };

  return tests;
};

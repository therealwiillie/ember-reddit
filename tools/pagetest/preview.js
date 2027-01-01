// Makes one picture that shows chosen themes: for each a feed in both layouts, an open
// post with its comments and a reply box, and the app's menu and a box of its own. The
// pages are drawn by ember.js and ember.css against the stand-in for Reddit (mock.js),
// in the very colours Themes.kt holds; the last picture is a drawing of the app's own
// screens in the same colours.
//
//   node tools/pagetest/preview.js out.png utopia squid_game twin_peaks severance loki
//   node tools/pagetest/preview.js --scale 2 out.png utopia
//
// It never talks to the real Reddit: every post in it is made up (lifelike.js).
const { chromium } = require('playwright');
const { script, serve } = require('./mock.js');
const themes = require('./themes.js');
const life = require('./lifelike.js');

const WIDE = 380, HIGH = 760, HEAD = 74;      // (HEAD: the phone's own bar and the app's title bar)
const READ = [1, 4, 8];   // these have been opened already

/** `top` laid over `under`, as Themes.blend does. */
function blend(top, under, strength) {
  const part = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
  return '#' + [1, 3, 5].map((i) => Math.round(part(top, i) * strength + part(under, i) * (1 - strength)).toString(16).padStart(2, '0')).join('');
}

/** The app's menu, with one of its dialogs over the lower part, drawn in the theme's colours. */
function menu(theme) {
  const v = (name) => theme.vars['--' + name];
  const star = (on) => `<svg viewBox="0 0 24 24" width="20" height="20"><path d="M12 3.6l2.6 5.5 6 .8-4.4 4.1 1.1 5.9L12 17l-5.3 2.9 1.1-5.9L3.4 9.9l6-.8z" fill="${on ? v('accent') : 'none'}" stroke="${on ? v('accent') : v('muted')}" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
  const row = (name, on, starred, disc) => `<div style="display:flex;align-items:center;gap:14px;height:46px;margin:0 8px;padding:0 10px;border-radius:12px;color:${on ? v('accent') : v('text')};${on ? 'background:' + blend(v('accent'), v('bg'), 0.17) : ''}">
    <span style="width:26px;height:26px;border-radius:13px;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;color:#fff;background:${disc || 'transparent'};${disc ? '' : 'border:2px solid ' + (on ? v('accent') : v('text'))}">${disc ? name[2].toUpperCase() : ''}</span>
    <span style="flex:1;font-size:15px;font-weight:${on ? 700 : 400}">${name}</span>${starred === undefined ? '' : star(starred)}</div>`;
  const choice = (name, note, on) => `<div style="display:flex;gap:12px;align-items:center;padding:9px 0"><span style="width:18px;height:18px;border-radius:10px;border:2px solid ${on ? v('accent') : v('muted')};display:flex;align-items:center;justify-content:center"><i style="width:9px;height:9px;border-radius:5px;background:${on ? v('accent') : 'none'}"></i></span><span><b style="font-weight:500;font-size:15px;color:${v('text')}">${name}</b><br><small style="font-size:12.5px;color:${v('muted')}">${note}</small></span></div>`;
  return `<div class="app" style="background:${v('bg')};color:${v('text')}">
    <div style="margin:14px 14px 10px;height:42px;border-radius:21px;background:${v('raised')};color:${v('muted')};display:flex;align-items:center;padding:0 18px;font-size:14.5px">Find a subreddit or a person</div>
    ${row('r/all', true)}${row('Home', false)}${row('Inbox', false)}
    <div style="padding:14px 18px 6px;font-size:12.5px;font-weight:700;color:${v('muted')}">Favourites</div>
    ${row('r/ireland', false, true, '#4a8a6a')}${row('r/simracing', false, true, '#8a5a4a')}
    <div style="margin:10px 0 0;border-top:1px solid ${v('line')};padding:12px 18px 6px;font-size:12.5px;font-weight:700;color:${v('muted')}">Subreddits</div>
    ${row('r/Breadit', false, false, '#7a6a3a')}${row('r/comics', false, false, '#5a5a9a')}${row('r/houseplants', false, false, '#3a7a5a')}
    <div style="position:absolute;left:18px;right:18px;bottom:18px;border-radius:22px;background:${theme.bar};padding:20px 22px 12px;box-shadow:0 8px 30px #0008">
      <div style="font-size:18px;font-weight:700;margin-bottom:6px">Feed layout</div>
      ${choice('Cards', 'Larger pictures and titles', true)}${choice('Compact', 'About twice as many posts on a screen', false)}
      <div style="font-size:13px;color:${v('danger')};margin:4px 0 6px">Could not reach Reddit. <span style="color:${v('link')}">Open Reddit's page</span></div>
      <div style="display:flex;justify-content:flex-end;gap:22px;align-items:center;padding:6px 0;font-size:14.5px;font-weight:500"><span style="color:${v('accent')}">Cancel</span><span style="background:${v('accent')};color:${v('on-accent')};border-radius:18px;padding:8px 18px">Done</span></div>
    </div></div>`;
}

/** The app's title bar, under the phone's own. */
function titleBar(theme, title) {
  const ink = theme.vars['--text'];
  const line = (d) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  return `<div style="height:${HEAD}px;background:${theme.vars['--bg']};color:${ink}">
    <div style="height:26px;padding:6px 16px 0;font-size:12px;font-weight:600;display:flex;justify-content:space-between"><span>21:04</span><span style="display:flex;gap:5px;align-items:center"><i style="width:10px;height:10px;border-radius:5px;background:${ink}"></i><i style="width:18px;height:9px;border-radius:3px;background:${ink}"></i></span></div>
    <div style="height:48px;display:flex;align-items:center;padding:0 12px 0 16px">${line('<path d="M4 7h16M4 12h16M4 17h10"/>')}<b style="flex:1;margin-left:16px;font-size:18px;color:${theme.title}">${title}</b>${line('<path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.9"/>')}<span style="width:22px"></span>${line('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>')}</div></div>`;
}

async function shots(browser, theme, scale) {
  const out = [];
  for (const layout of ['cards', 'compact']) {
    const context = await browser.newContext({ viewport: { width: WIDE, height: HIGH - HEAD }, hasTouch: true, isMobile: true, deviceScaleFactor: scale });
    await serve(context, life.world());
    await life.pictures(context);
    await context.addInitScript('window.__emberSet=' + JSON.stringify({ layout }));
    await context.addInitScript(script(theme));
    const page = await context.newPage();
    await page.goto('https://old.reddit.com/r/all/');
    await page.waitForSelector('.ember-card');
    await page.evaluate((list) => document.querySelectorAll('.ember-feed-card').forEach((card, i) => { if (list.includes(i)) card.classList.add('ember-read'); }), READ);
    // one upvote and one downvote, so both colours show
    await page.locator('.ember-card .ember-arrow.up').nth(0).tap();
    await page.locator('.ember-card .ember-arrow.down').nth(1).tap();
    await page.waitForTimeout(300);
    out.push((await page.screenshot()).toString('base64'));
    if (layout === 'compact') {
      await page.locator('.ember-card .ember-title').first().tap();
      await page.waitForSelector('.ember-post .ember-c');
      await page.locator('.ember-post .ember-c .ember-arrow.up').nth(0).tap();
      await page.locator('.ember-post .ember-c .ember-arrow.down').nth(1).tap();
      await page.locator('.ember-post .ember-c-reply').first().tap();
      await page.waitForSelector('.ember-editor textarea');
      await page.locator('.ember-editor textarea').fill('We bought a second printer too.');
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await page.waitForTimeout(300);
      out.push((await page.screenshot()).toString('base64'));
    }
    await context.close();
  }
  return out;
}

async function preview(out, ids, scale) {
  const browser = await chromium.launch();
  const rows = [];
  for (const id of ids) {
    const theme = themes.find((t) => t.id === id);
    if (!theme) throw new Error('no theme called ' + id);
    rows.push({ theme, pictures: await shots(browser, theme, scale) });
  }
  const swatch = (c) => `<i style="background:${c}"></i>`;
  const html = `<!DOCTYPE html><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 30px; background: #26282d; font-family: Roboto, "Noto Sans", system-ui, sans-serif; color: #f1f1f3; width: max-content; display: grid; gap: 40px; }
    .head { display: flex; align-items: center; gap: 18px; margin: 0 0 12px; }
    .head h2 { margin: 0; font-size: 32px; }
    .head p { margin: 0; font-size: 17px; color: #b6b9c1; }
    .sw { display: flex; gap: 6px; margin-left: auto; }
    .sw i { width: 34px; height: 34px; border-radius: 9px; border: 1px solid #ffffff33; }
    .shots { display: flex; gap: 14px; }
    .shots > * { width: ${WIDE}px; height: ${HIGH}px; border-radius: 16px; box-shadow: 0 0 0 1px #ffffff2b; display: block; overflow: hidden; }
    .shots img { width: ${WIDE}px; height: ${HIGH - HEAD}px; display: block; }
    .app { position: relative; }
  </style>` + rows.map(({ theme, pictures }) => `<div><div class="head"><h2>${theme.name}</h2><p>${theme.light ? 'Light theme' : 'Dark theme'}</p>
    <div class="sw">${['--bg', '--card', '--raised', '--line', '--text', '--muted', '--link', '--accent', '--up', '--down', '--good', '--danger'].map((n) => swatch(theme.vars[n])).join('')}</div></div>
    <div class="shots">${pictures.map((p, i) => `<div>${titleBar(theme, i === 2 ? 'r/cats' : 'r/all')}<img src="data:image/png;base64,${p}"></div>`).join('')}${menu(theme)}</div></div>`).join('');
  const sheet = await (await browser.newContext({ viewport: { width: 1660, height: 900 }, deviceScaleFactor: scale })).newPage();
  await sheet.setContent(html);
  await sheet.waitForTimeout(300);
  await sheet.screenshot({ path: out, fullPage: true });
  await browser.close();
}

module.exports = { preview };
if (require.main === module) {
  const words = process.argv.slice(2);
  const scale = words[0] === '--scale' ? Number(words.splice(0, 2)[1]) : 1;
  const [out, ...ids] = words;
  if (!out || !ids.length) { console.error('usage: preview.js [--scale 2] out.png <theme id>...'); process.exit(2); }
  preview(out, ids, scale).then(() => console.log('wrote ' + out), (error) => { console.error(error.message); process.exit(1); });
}

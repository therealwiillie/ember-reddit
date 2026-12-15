// Makes one picture that shows chosen themes side by side: for each, a feed and an
// open post with a reply box, drawn by ember.js and ember.css against the stand-in
// for Reddit (mock.js), in the very colours Themes.kt holds.
//
//   node tools/pagetest/preview.js out.png utopia squid_game twin_peaks severance loki
//
// It never talks to the real Reddit.
const { chromium } = require('playwright');
const { script, serve } = require('./mock.js');
const themes = require('./themes.js');

(async () => {
  const [out, ...ids] = process.argv.slice(2);
  if (!out || !ids.length) { console.error('usage: preview.js out.png <theme id>...'); process.exit(2); }
  const browser = await chromium.launch();
  const cells = [];
  for (const id of ids) {
    const theme = themes.find((t) => t.id === id);
    if (!theme) { console.error('no theme called ' + id); process.exit(2); }
    const context = await browser.newContext({ viewport: { width: 380, height: 760 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await serve(context, {});
    await context.addInitScript(script(theme));
    const page = await context.newPage();
    await page.goto('https://old.reddit.com/r/test/');
    await page.waitForSelector('.ember-card');
    // one upvote and one downvote, so both colours show
    await page.locator('.ember-card .ember-arrow.up').nth(0).tap();
    await page.locator('.ember-card .ember-arrow.down').nth(1).tap();
    await page.waitForTimeout(250);
    const feed = (await page.screenshot()).toString('base64');
    await page.locator('.ember-card .ember-title').first().tap();
    await page.waitForSelector('.ember-post .ember-c');
    await page.locator('.ember-post .ember-c .ember-arrow.up').first().tap();
    await page.locator('.ember-post .ember-c-reply').first().tap();
    await page.waitForSelector('.ember-editor textarea');
    await page.locator('.ember-editor textarea').fill('Writing a reply');
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.waitForTimeout(250);
    const post = (await page.screenshot()).toString('base64');
    cells.push({ theme, feed, post });
    await context.close();
  }
  const swatch = (c) => `<i style="background:${c}"></i>`;
  const html = `<!DOCTYPE html><meta charset="utf-8"><style>
    body { margin: 0; padding: 28px; background: #16171a; font-family: Roboto, "Noto Sans", system-ui, sans-serif; color: #f1f1f3; display: grid; grid-template-columns: repeat(3, max-content); gap: 32px 28px; width: max-content; }
    .cell h2 { margin: 0 0 4px; font-size: 26px; }
    .cell p { margin: 0 0 10px; font-size: 15px; color: #a9abb3; }
    .cell .sw { display: flex; gap: 6px; margin: 0 0 12px; }
    .cell .sw i { width: 30px; height: 30px; border-radius: 8px; border: 1px solid #ffffff33; }
    .shots { display: flex; gap: 10px; }
    .shots img { width: 380px; height: 760px; border-radius: 14px; border: 1px solid #ffffff22; display: block; }
  </style>` + cells.map(({ theme, feed, post }) => `<div class="cell"><h2>${theme.name}</h2><p>${theme.light ? 'Light theme' : 'Dark theme'}</p>
    <div class="sw">${['--bg', '--card', '--raised', '--text', '--link', '--accent', '--up', '--down'].map((n) => swatch(theme.vars[n])).join('')}</div>
    <div class="shots"><img src="data:image/png;base64,${feed}"><img src="data:image/png;base64,${post}"></div></div>`).join('');
  const sheet = await (await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 })).newPage();
  await sheet.setContent(html);
  await sheet.waitForTimeout(300);
  await sheet.screenshot({ path: out, fullPage: true });
  await browser.close();
  console.log('wrote ' + out);
})();

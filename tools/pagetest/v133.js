// Checks for Ember 1.33, in the same headless browser and against the same stand-in for
// Reddit as run.js (which loads this file):
//
//   betanote    the note after an update in Ember Beta: for every test version once, by the
//               name of that test version, and in Ember never a word of a beta
//
//   node tools/pagetest/run.js betanote
//
// Which update each of the two apps gets is checked in tools/updatertest.
const fs = require('fs');
const path = require('path');

module.exports = ({ check, open, themes, SHOTS }) => {
  const theme = themes[0];
  const wait = (page, ms) => page.waitForTimeout(ms);
  const VERSION = fs.readFileSync(path.join(__dirname, '..', '..', 'version.txt'), 'utf8').trim();
  const tests = {};

  tests.betanote = async (browser) => {
    /** A phone where `seen` was the last version whose note was shown (null: the app is new). */
    const world = (set, seen) => ({
      set, before: seen === null ? '' : `try { if (localStorage.getItem('ember-news') === null) { localStorage.setItem('ember-me', 'someone'); ${seen ? `localStorage.setItem('ember-news', ${JSON.stringify(seen)});` : ''} } } catch (e) {}`
    });
    const title = (page) => page.evaluate(() => { const n = document.querySelector('#ember-news .ember-news-version'); return n && n.textContent; });
    const kept = (page) => page.evaluate(() => localStorage.getItem('ember-news'));

    const cases = [
      ['Ember Beta, updated from one beta to the next', { beta: 2 }, VERSION + ' beta 1', VERSION + ' beta 2'],
      ['Ember Beta, from the last version to the first beta of this one', { beta: 1 }, '1.0 beta 4', VERSION + ' beta 1'],
      ['Ember Beta, from beta 1 to beta 10', { beta: 10 }, VERSION + ' beta 1', VERSION + ' beta 10'],
      ['Ember, from the version before', {}, '1.0', VERSION],
      ['Ember, told of no beta (0)', { beta: 0 }, '1.0', VERSION],
      ['Ember, told nonsense', { beta: 'x' }, '1.0', VERSION]
    ];
    for (const [what, set, seen, now] of cases) {
      const { context, page } = await open(browser, theme, world(set, seen), '/r/test/');
      await page.waitForSelector('#ember-news.ember-show');
      check(`${what}: "Updated to ${now}"`, await title(page) === 'Updated to ' + now, await title(page));
      check('...remembered under that name', await kept(page) === now, await kept(page));
      if (SHOTS && set.beta === 2) await page.screenshot({ path: SHOTS + '/beta-note.png' });
      await page.reload();
      await page.waitForSelector('.ember-card');
      await wait(page, 400);
      check('...and never twice', await title(page) === null);
      await context.close();
    }

    for (const [what, set, now] of [['Ember Beta', { beta: 1 }, VERSION + ' beta 1'], ['Ember', {}, VERSION]]) {
      const { context, page } = await open(browser, theme, world(set, null), '/r/test/');
      await page.waitForSelector('.ember-card');
      await wait(page, 400);
      check(`${what}, just installed: no note, and the version is written down`, await title(page) === null && await kept(page) === now, await kept(page));
      await context.close();
    }

    // The same beta again, once more opened: nothing new to say.
    const { context, page } = await open(browser, theme, world({ beta: 2 }, VERSION + ' beta 2'), '/r/test/');
    await page.waitForSelector('.ember-card');
    await wait(page, 400);
    check('Ember Beta, no update since: no note', await title(page) === null);
    await context.close();
  };

  return tests;
};

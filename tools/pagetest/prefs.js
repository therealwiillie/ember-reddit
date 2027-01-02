// Page tests for Reddit's own preferences pages (/prefs/ and the tabs beside it):
// that ember.css and ember.js turn the desktop pages of prefs-mock.js into one column
// that fits a phone, in the theme's colours, with a Save button that says what happened.
//
//   node tools/pagetest/run.js prefs
//
// run.js hands over its own helpers (check, strayColours and so on), so the checks
// here are counted with all the others. Screenshots: prefs-<tab>-<theme>.png.
const { script, serve } = require('./mock.js');
const prefsMock = require('./prefs-mock.js');

// tab name, as in the screenshots' names -> its address
const TABS = [
  ['options', '/prefs/'], ['apps', '/prefs/apps/'], ['feeds', '/prefs/feeds/'], ['friends', '/prefs/friends/'],
  ['blocked', '/prefs/blocked/'], ['update', '/prefs/update/'], ['deactivate', '/prefs/deactivate/']
];
const WIDTHS = [[360, 740], [412, 880]];

module.exports = ({ check, strayColours, css, notes, hexToRgb, themes, SHOTS }) => {
  const theme = (id) => themes.find((t) => t.id === id);
  const rgba = (value) => value.replace(/,(?! )/g, ', ');      // "rgba(1,2,3,0.16)" as the browser writes it

  /**
   * Opens one preferences page. A redirect after saving is a real one unless
   * `plainRouting` is set (see prefs-mock.js). The page has no way out to the
   * network at all: anything the mock does not answer fails on the spot.
   */
  async function open(browser, themeToUse, world, path, width, height, plainRouting) {
    const context = await browser.newContext({
      viewport: { width: width || 412, height: height || 880 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1,
      proxy: { server: 'http://127.0.0.1:9' }
    });
    await serve(context, world);
    // With no connection, nothing at all answers (ember.js asks Reddit one small thing to find out).
    await context.route('https://old.reddit.com/api/me.json*', (route) => (world.saveAnswer === 'fail' ? route.abort('internetdisconnected') : route.fallback()));
    await context.addInitScript(script(themeToUse));
    // Was the page already marked when its body began to arrive? (No flash of the desktop layout.)
    await context.addInitScript(() => {
      new MutationObserver((list, watcher) => {
        if (!document.body) return;
        window.__markedAtBody = document.documentElement.className;
        watcher.disconnect();
      }).observe(document, { childList: true, subtree: true });
    });
    const page = await context.newPage();
    if (!plainRouting) await prefsMock.attach(page, world);
    page.on('pageerror', (e) => check('no script error on ' + path + ' (' + e.message + ')', false));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|net::/.test(m.text())) console.log('console: ' + m.text()); });
    await page.goto('https://old.reddit.com' + path);
    await page.waitForFunction(() => document.readyState === 'complete');
    return { context, page };
  }

  /** Everything inside the page that sticks out past either edge of the screen. */
  const sticksOut = (page) => page.evaluate(() => {
    const out = [];
    for (const node of document.querySelectorAll('body > .content, body > .content *, #header ul.tabmenu')) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = node.getBoundingClientRect();
      if (!rect.width && !rect.height) continue;
      if (rect.right > innerWidth + 0.5 || rect.left < -0.5) out.push(node.tagName + '.' + String(node.className).slice(0, 40) + ' ' + Math.round(rect.left) + '..' + Math.round(rect.right));
    }
    return out.slice(0, 6);
  });
  const pageWidths = (page) => page.evaluate(() => ({ root: document.documentElement.scrollWidth, body: document.body.scrollWidth, content: document.querySelector('body > .content').scrollWidth, screen: innerWidth }));

  /**
   * Every control Reddit means to show must be on screen, inside the width of the
   * phone. Returns the ones that are not. (Left out: what Reddit itself keeps
   * hidden until a tap, a list that Ember has swapped for its own button, and
   * Reddit's Save button where Ember has drawn its own.)
   */
  const lostControls = (page) => page.evaluate(() => {
    const bad = [];
    const hiddenByReddit = '#create-app, .edit-app.collapsed, .edit-app-button.collapsed, form.toggle .option:not(.active), form.rel-note:not(.edited) button, .ember-prefs-gone';
    for (const node of document.querySelectorAll('.content input:not([type="hidden"]), .content select, .content textarea, .content button, .content a.togglebutton, .content a.feedlink, .content .btn')) {
      if (node.closest(hiddenByReddit) || node.style.display === 'none') continue;
      const name = node.tagName + '[' + (node.name || node.id || node.className || node.textContent.trim().slice(0, 20)) + ']';
      if (node.tagName === 'SELECT' && node.classList.contains('ember-prefs-picked')) {
        const pick = node.nextElementSibling;
        if (!pick || !pick.classList.contains('ember-prefs-pick') || !pick.getBoundingClientRect().width) bad.push(name + ' has no button');
        continue;
      }
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      if (!rect.width || !rect.height || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) bad.push(name + ' not shown');
      else if (rect.left < -0.5 || rect.right > innerWidth + 0.5) bad.push(name + ' ' + Math.round(rect.left) + '..' + Math.round(rect.right));
    }
    return bad;
  });

  /** The colours of the controls themselves (strayColours does not look inside a tick box). */
  async function controlColours(page, t, tag) {
    const v = t.vars;
    const found = await page.evaluate(() => {
      const look = (node, ...props) => { if (!node) return null; const s = getComputedStyle(node); return props.map((p) => s[p]).join(' | '); };
      const q = (sel) => document.querySelector('.content ' + sel);
      return {
        off: look(q('input[type="checkbox"]:not(:checked):not(:disabled)'), 'borderTopColor', 'backgroundColor', 'appearance'),
        on: look(q('input[type="checkbox"]:checked:not(:disabled)'), 'borderTopColor', 'backgroundColor'),
        radioOff: look(q('input[type="radio"]:not(:checked)'), 'borderTopColor', 'borderTopLeftRadius', 'appearance'),
        radioOn: look(q('input[type="radio"]:checked'), 'borderTopColor'),
        radioDot: (() => { const n = q('input[type="radio"]:checked'); return n ? getComputedStyle(n).backgroundImage : null; })(),
        tick: (() => { const n = q('input[type="checkbox"]:checked'); return n ? getComputedStyle(n, '::after').backgroundColor : null; })(),
        pick: look(q('.ember-prefs-pick'), 'backgroundColor', 'borderTopColor', 'color'),
        text: look(q('input[type="text"], input[type="password"], input:not([type]), textarea'), 'backgroundColor', 'borderTopColor', 'color', 'fontSize'),
        label: look(q('input[type="checkbox"] + label:not(.disabled)'), 'color'),
        head: look(q('th'), 'color')
      };
    });
    const c = (name) => hexToRgb(v[name]);
    if (found.off) check(tag + ' empty tick box: theme border, drawn by Ember', found.off === `${c('--muted')} | rgba(0, 0, 0, 0) | none`, found.off);
    if (found.on) check(tag + ' ticked box: accent', found.on === `${c('--accent')} | ${c('--accent')}` && found.tick === c('--on-accent'), [found.on, found.tick]);
    if (found.radioOff) check(tag + ' round button: theme border, round, drawn by Ember', found.radioOff === `${c('--muted')} | 50% | none`, found.radioOff);
    if (found.radioOn) check(tag + ' chosen round button: accent', found.radioOn === c('--accent') && found.radioDot.includes(c('--accent')), [found.radioOn, found.radioDot]);
    if (found.pick) check(tag + ' list button: raised pill', found.pick === `${c('--raised')} | ${c('--line')} | ${c('--text')}`, found.pick);
    if (found.text) check(tag + ' box to type in: raised, 16px', found.text === `${c('--raised')} | ${c('--line')} | ${c('--text')} | 16px`, found.text);
    if (found.label) check(tag + ' words beside a box: text colour', found.label === c('--text'), found.label);
    if (found.head) check(tag + ' group name: accent', found.head === c('--accent'), found.head);
  }

  return async (browser) => {
    const amoled = theme('amoled');
    const light = themes.find((t) => t.light);

    // ---- the stand-in really is a desktop page: without Ember's rules it does not fit
    {
      const { context, page } = await open(browser, amoled, {}, '/prefs/', 412, 880);
      const before = await page.evaluate(() => {
        document.documentElement.classList.remove('ember-prefs');
        const th = document.querySelector('.content th'), td = document.querySelector('.content td.prefright');
        const a = th.getBoundingClientRect(), b = td.getBoundingClientRect();
        let widest = 0;
        for (const node of document.querySelectorAll('.content *')) widest = Math.max(widest, node.getBoundingClientRect().right);
        document.documentElement.classList.add('ember-prefs');
        return { sideBySide: b.left >= a.right - 1 && Math.abs(a.top - b.top) < 30, widest, screen: innerWidth };
      });
      check('stand-in, Ember\'s rules off: a two-column desktop table wider than the phone', before.sideBySide && before.widest > before.screen + 200, before);
      await context.close();
    }

    // ---- every tab, at both widths
    for (const [width, height] of WIDTHS) {
      for (const [tab, path] of TABS) {
        const tag = `${tab} @${width}:`;
        const world = {};
        const { context, page } = await open(browser, amoled, world, path, width, height);
        check(`${tag} page is marked`, await page.evaluate((tab) => document.documentElement.classList.contains('ember-prefs') && document.documentElement.classList.contains('ember-prefs-' + tab), tab));
        check(`${tag} marked before any of the page was drawn`, /(^| )ember-prefs( |$)/.test(await page.evaluate(() => window.__markedAtBody || '')));
        const widths = await pageWidths(page);
        check(`${tag} no sideways scrolling`, widths.root <= widths.screen && widths.body <= widths.screen && widths.content <= widths.screen, widths);
        let out = await sticksOut(page);
        check(`${tag} nothing past the edge of the screen`, out.length === 0, out);
        let lost = await lostControls(page);
        check(`${tag} every control shown, inside the screen`, lost.length === 0, lost);
        // the tabs: seven pills, the selected one in view
        const tabs = await page.evaluate(() => {
          const menu = document.querySelector('#header ul.tabmenu');
          const on = menu.querySelector('li.selected').getBoundingClientRect();
          return { count: menu.querySelectorAll('li').length, left: on.left, right: on.right, screen: innerWidth, scrolls: getComputedStyle(menu).overflowX };
        });
        check(`${tag} selected tab is in view`, tabs.count === 7 && tabs.left >= 0 && tabs.right <= tabs.screen && tabs.scrolls === 'auto', tabs);
        check(`${tag} selected tab in the accent colour`, await css(page, '#header ul.tabmenu li.selected a', 'backgroundColor') === hexToRgb(amoled.vars['--accent']));
        // boxes to type in must not make the phone zoom, and tick rows must be easy to hit
        const sizes = await page.evaluate(() => {
          const small = [];
          const hidden = '#create-app, .edit-app.collapsed';
          for (const node of document.querySelectorAll('.content input[type="text"], .content input[type="password"], .content input:not([type]), .content textarea')) {
            if (parseFloat(getComputedStyle(node).fontSize) < 16) small.push(node.name);
          }
          const low = [];
          for (const node of document.querySelectorAll('.content input[type="checkbox"] + label, .content input[type="radio"] + label')) {
            if (node.closest(hidden)) continue;
            const rect = node.getBoundingClientRect();
            const box = node.previousElementSibling.getBoundingClientRect();
            // the row is 44px tall at least, starts at the left edge of its box, and the box sits on its first line
            if (rect.height < 44 || rect.left > box.left + 0.5 || box.top < rect.top || box.bottom > rect.top + 44) low.push(node.htmlFor + ' ' + Math.round(rect.height));
          }
          return { small, low };
        });
        check(`${tag} boxes to type in are 16px`, sizes.small.length === 0, sizes.small);
        check(`${tag} tick rows are 44px tall with the box on the first line`, sizes.low.length === 0, sizes.low);
        await controlColours(page, amoled, tag);

        if (tab === 'options') {
          // the name of each group above its options, in one column
          const rows = await page.evaluate(() => {
            const bad = [];
            let groups = 0;
            for (const row of document.querySelectorAll('.content table.preftable tr')) {
              const th = row.querySelector('th'), td = row.querySelector('td');
              if (!th || !td) continue;
              groups++;
              const a = th.getBoundingClientRect(), b = td.getBoundingClientRect();
              if (!(a.bottom <= b.top + 1) || Math.abs((a.left + 12) - b.left) > 1 || b.width < innerWidth - 30) bad.push(th.textContent.trim());
              for (const node of td.querySelectorAll('input:not([type="hidden"]), .ember-prefs-pick, label')) {
                if (node.getBoundingClientRect().top < a.bottom - 1) bad.push(th.textContent.trim() + ': ' + (node.name || node.htmlFor || node.textContent));
              }
            }
            return { groups, bad };
          });
          check(`${tag} each group's name is above its options, one column`, rows.groups >= 10 && rows.bad.length === 0, rows);
          // words must wrap, never be cut off
          const cut = await page.evaluate(() => {
            const bad = [];
            for (const node of document.querySelectorAll('.content label, .content .details, .content th, .content p')) {
              if (node.scrollWidth > node.clientWidth + 1 && node.clientWidth) bad.push(node.textContent.trim().slice(0, 30));
            }
            return bad;
          });
          check(`${tag} no words cut off`, cut.length === 0, cut);
          // the Save bar: in sight without scrolling, full width, main colour
          const bar = await page.evaluate(() => {
            const bar = document.querySelector('.ember-prefs-bar').getBoundingClientRect();
            const b = document.querySelector('.ember-prefs-save');
            const r = b.getBoundingClientRect(), s = getComputedStyle(b);
            return { fixed: getComputedStyle(document.querySelector('.ember-prefs-bar')).position, barBottom: bar.bottom, top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: innerHeight, w: innerWidth, bg: s.backgroundColor, color: s.color, text: b.textContent, y: scrollY,
              own: document.querySelectorAll('.content input[type="submit"]').length, ownShown: [...document.querySelectorAll('.content input[type="submit"]')].filter((n) => n.getBoundingClientRect().height > 0).length };
          });
          check(`${tag} Save button in sight without scrolling`, bar.y === 0 && bar.fixed === 'fixed' && bar.top > bar.h - 90 && bar.bottom <= bar.h && Math.round(bar.barBottom) === bar.h, bar);
          check(`${tag} Save button is full width and the main colour`, bar.left <= 12 && bar.right >= bar.w - 12 && bar.bg === hexToRgb(amoled.vars['--accent']) && bar.color === hexToRgb(amoled.vars['--on-accent']) && bar.text === 'Save options', bar);
          check(`${tag} Reddit's own small Save button is replaced, not shown twice`, bar.own === 1 && bar.ownShown === 0, bar);
          // scrolled to the very end: the last option is above the bar
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          await page.waitForTimeout(100);
          const end = await page.evaluate(() => {
            const bar = document.querySelector('.ember-prefs-bar').getBoundingClientRect();
            let lowest = 0, what = '';
            for (const node of document.querySelectorAll('.content table.preftable label, .content table.preftable .details, .content table.preftable input:not([type="hidden"]):not(.ember-prefs-gone *)')) {
              const rect = node.getBoundingClientRect();
              if (rect.height && rect.bottom > lowest) { lowest = rect.bottom; what = node.textContent.trim().slice(0, 30) || node.name; }
            }
            return { barTop: bar.top, lowest, what, atEnd: Math.abs(scrollY + innerHeight - document.documentElement.scrollHeight) < 2 };
          });
          check(`${tag} at the end of the page the bar does not cover the last option`, end.atEnd && end.lowest > 0 && end.lowest <= end.barTop, end);
          // the same with the "not saved yet" line showing, which makes the bar taller
          await page.locator('label[for="creddit_autorenew"]').scrollIntoViewIfNeeded();
          await page.locator('label[for="highlight_new_comments"]').tap();
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          await page.waitForTimeout(100);
          const tall = await page.evaluate(() => {
            const bar = document.querySelector('.ember-prefs-bar').getBoundingClientRect();
            const last = document.querySelector('label[for="creddit_autorenew"]').getBoundingClientRect();
            return { barTop: bar.top, last: last.bottom, note: document.querySelector('.ember-prefs-bar-note').textContent };
          });
          check(`${tag} the same with the "not saved yet" line showing`, tall.note.length > 10 && tall.last <= tall.barTop, tall);
          // Should Ember's own list ever not be put in, Reddit's list is still there, in the app's look
          const plainList = await page.evaluate(() => {
            const list = document.querySelector('select[name="default_comment_sort"]');
            list.classList.remove('ember-prefs-picked');
            list.nextElementSibling.style.display = 'none';
            const s = getComputedStyle(list), r = list.getBoundingClientRect();
            const found = { bg: s.backgroundColor, border: s.borderTopColor, color: s.color, look: s.appearance, arrow: s.backgroundImage.includes('gradient'), radius: s.borderTopLeftRadius, h: r.height, right: r.right, w: innerWidth };
            list.classList.add('ember-prefs-picked');
            list.nextElementSibling.style.display = '';
            return found;
          });
          check(`${tag} Reddit's own list, if ever shown, is a raised pill with an arrow`, plainList.bg === hexToRgb(amoled.vars['--raised']) && plainList.border === hexToRgb(amoled.vars['--line']) && plainList.color === hexToRgb(amoled.vars['--text']) &&
            plainList.look === 'none' && plainList.arrow && plainList.radius === '20px' && plainList.h >= 40 && plainList.right <= plainList.w, plainList);
          await page.evaluate(() => window.scrollTo(0, 0));
        } else {
          check(`${tag} no Save bar on this tab`, await page.locator('.ember-prefs-bar').count() === 0);
        }

        if (tab === 'apps') {
          check(`${tag} each app is a card`, await page.locator('.authorized-app, .developed-app').count() === 3 &&
            await css(page, '.authorized-app', 'borderTopWidth') === '1px' && await css(page, '.authorized-app', 'borderTopLeftRadius') === '12px');
          check(`${tag} "revoke access" in the danger colour`, await css(page, '.authorized-app a.togglebutton', 'color') === hexToRgb(amoled.vars['--danger']) && await css(page, '.authorized-app a.togglebutton', 'borderTopColor') === hexToRgb(amoled.vars['--danger']));
          check(`${tag} the form for a new app waits for a tap`, !(await page.locator('#create-app').isVisible()));
          // open everything Reddit keeps folded, then look again
          await page.locator('.authorized-app a.togglebutton').first().tap();
          check(`${tag} "are you sure?" shows yes and no`, await page.locator('.authorized-app').first().locator('a.yes').isVisible() && await page.locator('.authorized-app').first().locator('a.no').isVisible() &&
            !(await page.locator('.authorized-app').first().locator('a.togglebutton').isVisible()));
          await page.locator('a.edit-app-button').tap();
          await page.locator('#create-app-button').tap();
          await page.waitForSelector('#create-app input[name="name"]', { state: 'visible' });
          out = await sticksOut(page);
          check(`${tag} forms open: nothing past the edge of the screen`, out.length === 0, out);
          lost = await lostControls(page);
          check(`${tag} forms open: every control shown, inside the screen`, lost.length === 0, lost);
          const stacked = await page.evaluate(() => {
            const bad = [];
            for (const row of document.querySelectorAll('#create-app tr, .edit-app tr')) {
              const th = row.querySelector('th'), td = row.querySelector('td');
              if (th && td && th.getBoundingClientRect().bottom > td.getBoundingClientRect().top + 1) bad.push(th.textContent.trim());
            }
            return bad;
          });
          check(`${tag} forms open: names above their boxes`, stacked.length === 0, stacked);
          // Reddit's script writes what went wrong beside the box
          await page.locator('#create-app button[type="submit"]').tap();
          await page.waitForFunction(() => /something/.test(document.querySelector('#create-app .error.NO_TEXT').textContent));
          check(`${tag} Reddit's complaint is shown in the danger colour`, await page.locator('#create-app .error.NO_TEXT').isVisible() && await css(page, '#create-app .error.NO_TEXT', 'color') === hexToRgb(amoled.vars['--danger']));
          let stray = await strayColours(page, amoled);
          check(`${tag} forms open: no stray colours`, Object.keys(stray).length === 0, stray);
          await page.locator('#create-app input[name="name"]').fill('A new app');
          await page.locator('#create-app button[type="submit"]').tap();
          await page.waitForFunction(() => /created/.test(document.querySelector('#create-app .status').textContent));
          await page.waitForFunction(() => document.querySelector('#create-app .status').classList.contains('ember-prefs-ok'));
          check(`${tag} Reddit's good news is shown in the good colour`, await css(page, '#create-app .status', 'color') === hexToRgb(amoled.vars['--good']));
          // Straight after the question appears "yes" does not answer (so a second quick tap cannot confirm); a moment later it does.
          await page.waitForTimeout(800);
          await page.locator('.authorized-app').first().locator('a.yes').tap();
          check(`${tag} "yes" reaches Reddit's script`, (await page.evaluate(() => window.__changed || [])).join() === 'revokeapp');
          if (width === 412) await page.screenshot({ path: `${SHOTS}/prefs-apps-open-amoled.png`, fullPage: true });
        }

        if (tab === 'feeds') {
          const lines = await page.evaluate(() => {
            const links = [...document.querySelectorAll('.content a.feedlink')];
            const tops = new Set(links.map((a) => Math.round(a.getBoundingClientRect().top)));
            return { links: links.length, lines: tops.size, text: getComputedStyle(links[0]).color, bg: getComputedStyle(links[0]).backgroundColor };
          });
          check(`${tag} one line for each feed, two buttons on it`, lines.links === 38 && lines.lines === 19, lines);
          check(`${tag} feed buttons in the theme's colours`, lines.text === hexToRgb(amoled.vars['--text']) && lines.bg === hexToRgb(amoled.vars['--raised']), lines);
          check(`${tag} the feed links still lead to the feeds`, /\/saved\/\.rss\?feed=/.test(await page.locator('.content a.rss-link').nth(1).getAttribute('href')));
        }

        if (tab === 'friends' || tab === 'blocked') {
          const people = await page.evaluate(() => [...document.querySelectorAll('.usertable table tr')].map((row) => {
            const r = row.getBoundingClientRect();
            const name = row.querySelector('.user a').getBoundingClientRect(), remove = row.querySelector('a.togglebutton').getBoundingClientRect();
            return { h: r.height, name: name.left, removeRight: remove.right, removeBelow: remove.top >= name.top - 14, w: innerWidth };
          }));
          check(`${tag} a line for each person, with a remove button`, people.length === (tab === 'friends' ? 3 : 2) && people.every((p) => p.h >= 56 && p.name < 20 && p.removeBelow && p.removeRight <= p.w), people);
          check(`${tag} "remove" in the danger colour`, await css(page, '.usertable a.togglebutton', 'color') === hexToRgb(amoled.vars['--danger']));
          await page.locator('.usertable a.togglebutton').first().tap();
          check(`${tag} "are you sure?" fits and shows yes and no`, await page.locator('.usertable tr').first().locator('a.yes').isVisible() && await page.locator('.usertable tr').first().locator('a.no').isVisible() && (await sticksOut(page)).length === 0);
          await page.locator('.usertable tr').first().locator('a.no').tap();
          check(`${tag} "no" puts the button back`, await page.locator('.usertable tr').first().locator('a.togglebutton').isVisible());
        }
        if (tab === 'friends') {
          // adding: Reddit's script complains beside the box, then adds a line
          await page.locator('#friend button[type="submit"]').tap();
          await page.waitForFunction(() => /username/.test(document.querySelector('#friend .error.NO_USER').textContent));
          check(`${tag} Reddit's complaint is shown in the danger colour`, await page.locator('#friend .error.NO_USER').isVisible() && await css(page, '#friend .error.NO_USER', 'color') === hexToRgb(amoled.vars['--danger']));
          await page.locator('#friend input[name="name"]').fill('carol');
          check(`${tag} typing a name: no pull to refresh`, (await notes(page, 'nopull')).slice(-1)[0].on === true);
          await page.locator('#friend button[type="submit"]').tap();
          await page.waitForFunction(() => document.querySelectorAll('.usertable table tr').length === 4);
          await page.waitForFunction(() => (window.__notes || []).filter((n) => n.t === 'nopull').slice(-1)[0].on === false);
          check(`${tag} added: the new line fits, and pull to refresh works again`, (await sticksOut(page)).length === 0);
          // a note about a friend: the box is full width, its button appears once you type
          const noteBox = page.locator('form.rel-note input[name="note"]').nth(1);
          check(`${tag} note box says what it is for`, await noteBox.getAttribute('placeholder') === 'Add a note');
          await noteBox.fill('from work');
          await noteBox.dispatchEvent('change');
          check(`${tag} note typed: its button shows and fits`, await page.locator('form.rel-note').nth(1).locator('button').isVisible() && (await sticksOut(page)).length === 0 && (await lostControls(page)).length === 0);
        }

        if (tab === 'update') {
          const fields = await page.evaluate(() => [...document.querySelectorAll('.content .roundfield')].filter((f) => f.querySelector('.title').textContent.trim()).map((f) => {
            const title = f.querySelector('.title').getBoundingClientRect(), box = f.querySelector('input').getBoundingClientRect();
            return { above: title.bottom <= box.top + 1, wide: box.width >= innerWidth - 26 };
          }));
          check(`${tag} name above each box, boxes full width`, fields.length === 5 && fields.every((f) => f.above && f.wide), fields);
          check(`${tag} Reddit's mouse-over help is simply shown`, await page.locator('.hover-bubble').isVisible() && !(await page.locator('sup.help').isVisible()));
          await page.locator('#pref-update-email button[type="submit"]').tap();
          await page.waitForFunction(() => /invalid/.test(document.querySelector('#pref-update-email .error.WRONG_PASSWORD').textContent));
          check(`${tag} wrong password: said in the danger colour, box outlined`, await css(page, '#pref-update-email .error.WRONG_PASSWORD', 'color') === hexToRgb(amoled.vars['--danger']) &&
            await css(page, '#pref-update-email input[name="curpass"]', 'borderTopColor') === hexToRgb(amoled.vars['--danger']));
          await page.locator('#pref-update-email input[name="curpass"]').fill('secret');
          await page.locator('#pref-update-email button[type="submit"]').tap();
          await page.waitForFunction(() => document.querySelector('#pref-update-email .status').classList.contains('ember-prefs-ok'));
          check(`${tag} saved: said in the good colour`, await page.locator('#pref-update-email .status').isVisible() && await css(page, '#pref-update-email .status', 'color') === hexToRgb(amoled.vars['--good']));
          check(`${tag} after messages: still fits`, (await sticksOut(page)).length === 0);
          check(`${tag} its Save buttons are the main colour`, await css(page, '#pref-update-password button[type="submit"]', 'backgroundColor') === hexToRgb(amoled.vars['--accent']));
          if (width === 412) await page.screenshot({ path: `${SHOTS}/prefs-update-messages-amoled.png`, fullPage: true });
        }

        if (tab === 'deactivate') {
          const button = await page.evaluate(() => {
            const b = document.querySelector('#pref-deactivate button[type="submit"]');
            const s = getComputedStyle(b), r = b.getBoundingClientRect();
            let fixed = false;
            for (let n = b; n && n.nodeType === 1; n = n.parentNode) if (/fixed|sticky/.test(getComputedStyle(n).position)) fixed = true;
            return { color: s.color, border: s.borderTopColor, bg: s.backgroundColor, wash: s.backgroundImage, fixed, wide: r.width >= innerWidth - 26, lastThing: r.top > document.querySelector('#confirm-deactivate').getBoundingClientRect().bottom };
          });
          check(`${tag} the delete button is in the danger colour`, button.color === hexToRgb(amoled.vars['--danger']) && button.border === hexToRgb(amoled.vars['--danger']) && button.bg === hexToRgb(amoled.vars['--card']) && button.wash.includes(rgba(amoled.vars['--danger-soft'])), button);
          check(`${tag} the delete button is not the main colour`, button.bg !== hexToRgb(amoled.vars['--accent']) && button.color !== hexToRgb(amoled.vars['--on-accent']) || amoled.vars['--on-accent'] === amoled.vars['--danger'], button);
          check(`${tag} the delete button is not kept on screen: it is the last thing on the page`, !button.fixed && button.lastThing && button.wide, button);
          check(`${tag} the warning stands out`, (await css(page, '.white-field > .md', 'backgroundImage')).includes(rgba(amoled.vars['--danger-soft'])));
          // pressing it with nothing filled in deletes nothing and says why
          await page.locator('#pref-deactivate button[type="submit"]').tap();
          await page.waitForFunction(() => /invalid/.test(document.querySelector('#pref-deactivate .error.NOT_USER').textContent));
          check(`${tag} pressed with nothing filled in: Reddit's complaint shows, nothing happens`, await page.locator('#pref-deactivate .error.NOT_USER').isVisible() && !(await page.evaluate(() => window.__deactivated)) && (await sticksOut(page)).length === 0);
          await page.locator('label[for="confirm-deactivate"]').tap();
          check(`${tag} the confirmation box ticks from its words`, await page.locator('#confirm-deactivate').isChecked());
        }
        await context.close();
      }
    }

    // ---- colours and screenshots: every theme on the options tab, the light one and a dark one on the rest
    for (const t of themes) {
      const { context, page } = await open(browser, t, {}, '/prefs/', 412, 880);
      let stray = await strayColours(page, t);
      check(`${t.id} options: no stray colours`, Object.keys(stray).length === 0, stray);
      await controlColours(page, t, t.id + ' options:');
      check(`${t.id} options: page background`, await css(page, t.touches && t.touches.ground ? 'html' : 'body', 'backgroundColor') === hexToRgb(t.vars[t.touches && t.touches.ground ? '--card' : '--bg']));
      // with a change waiting, and with a list open
      await page.locator('label[for="newwindow"]').tap();
      stray = await strayColours(page, t);
      check(`${t.id} options, a change waiting: no stray colours`, Object.keys(stray).length === 0, stray);
      if (t === amoled || t === light) {
        await page.waitForTimeout(500);      // the flash under the tap has gone
        await page.screenshot({ path: `${SHOTS}/prefs-options-${t.id}.png` });
        await page.evaluate(() => window.scrollTo(0, 1250));
        await page.waitForTimeout(100);
        await page.screenshot({ path: `${SHOTS}/prefs-options-middle-${t.id}.png` });
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(100);
        await page.screenshot({ path: `${SHOTS}/prefs-options-end-${t.id}.png` });
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      await page.locator('.ember-prefs-pick').first().tap();
      await page.waitForSelector('.ember-sheet');
      stray = await strayColours(page, t);
      delete stray['backgroundColor rgba(0, 0, 0, 0.55)'];     // the shade behind the list, the one colour ember.css names itself
      check(`${t.id} options, list open: no stray colours`, Object.keys(stray).length === 0, stray);
      if (t === amoled || t === light) {
        await page.waitForTimeout(400);      // the list has finished sliding up
        await page.screenshot({ path: `${SHOTS}/prefs-options-list-${t.id}.png` });
      }
      await context.close();
    }
    for (const t of [amoled, light]) {
      for (const [tab, path] of TABS) {
        if (tab === 'options') continue;
        const { context, page } = await open(browser, t, {}, path, 412, 880);
        if (tab === 'friends' || tab === 'blocked') await page.locator('.usertable a.togglebutton').nth(1).tap();   // "are you sure?" on one line
        const stray = await strayColours(page, t);
        check(`${t.id} ${tab}: no stray colours`, Object.keys(stray).length === 0, stray);
        await controlColours(page, t, `${t.id} ${tab}:`);
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${SHOTS}/prefs-${tab}-${t.id}.png`, fullPage: true });
        await context.close();
      }
    }

    // ---- changing things: tick rows, lists, and the note to the app about pull-to-refresh
    {
      const world = {};
      const { context, page } = await open(browser, amoled, world, '/prefs/', 412, 880);
      check('at rest: nothing said about pull to refresh', (await notes(page, 'nopull')).length === 0);
      check('at rest: no "not saved" line', await page.locator('.ember-prefs-bar-note').textContent() === '' && !(await page.locator('.ember-prefs-bar-note').isVisible()));
      await page.locator('label[for="newwindow"]').tap();
      check('tapping the words ticks the box', await page.locator('#newwindow').isChecked());
      check('a ticked box: the app is told not to reload on a pull', JSON.stringify(await notes(page, 'nopull')) === '[{"t":"nopull","on":true}]', await notes(page, 'nopull'));
      check('a ticked box: the bar says there are unsaved changes', (await page.locator('.ember-prefs-bar-note').textContent()).includes('not saved yet') && await page.locator('.ember-prefs-bar-note').isVisible());
      await page.locator('#newwindow').tap();
      check('tapping the box itself unticks it', !(await page.locator('#newwindow').isChecked()));
      check('everything back as it was: pulling works again', JSON.stringify((await notes(page, 'nopull')).slice(-1)) === '[{"t":"nopull","on":false}]' && await page.locator('.ember-prefs-bar-note').textContent() === '');
      await page.locator('label[for="media_off"]').tap();
      check('round buttons: tapping the words chooses', await page.locator('#media_off').isChecked() && !(await page.locator('#media_subreddit').isChecked()));
      check('a greyed-out box cannot be ticked', await page.locator('#email_messages').isDisabled() && await css(page, '#email_messages', 'opacity') === '0.45' && await css(page, 'label[for="email_messages"]', 'color') === hexToRgb(amoled.vars['--muted']));
      // typing a number
      await page.locator('input[name="min_link_score"]').fill('-10');
      check('number boxes sit in their sentence', await page.evaluate(() => { const box = document.querySelector('input[name="num_comments"]').getBoundingClientRect(); return box.width < 100 && box.left > 40; }));
      // lists: Ember's own, in the theme, and Back closes them without losing anything
      check('no list of Reddit\'s own is left showing', await page.evaluate(() => [...document.querySelectorAll('.content select')].every((s) => s.getBoundingClientRect().width === 0)) && await page.locator('.ember-prefs-pick').count() === 3);
      check('list buttons show what is chosen', (await page.locator('.ember-prefs-pick').allTextContents()).join('|') === 'English [en]|25|best (recommended)');
      await page.locator('.ember-prefs-pick').nth(1).tap();
      await page.waitForSelector('.ember-sheet');
      check('list: heading from the words around it', await page.locator('.ember-sheet-title').textContent() === 'Display … links at once');
      check('list: the choices, current one marked', (await page.locator('.ember-sheet-row').allTextContents()).join('|') === '10|25|50|100' && await page.locator('.ember-sheet-row.ember-sheet-on').textContent() === '25');
      check('list follows the theme', await css(page, '.ember-sheet', 'backgroundColor') === hexToRgb(amoled.vars['--card']) && await css(page, '.ember-sheet-row', 'color') === hexToRgb(amoled.vars['--text']));
      await page.goBack();
      await page.waitForTimeout(250);
      check('Back closes the list; the page and what was changed stay', await page.locator('.ember-sheet').count() === 0 && page.url() === 'https://old.reddit.com/prefs/' && await page.locator('#media_off').isChecked() && await page.locator('input[name="min_link_score"]').inputValue() === '-10');
      await page.locator('.ember-prefs-pick').nth(1).tap();
      await page.locator('.ember-sheet-row', { hasText: '100' }).tap();
      await page.waitForTimeout(250);
      check('list: choosing sets Reddit\'s own list and the button', await page.locator('.ember-sheet').count() === 0 && await page.locator('select[name="numsites"]').inputValue() === '100' && await page.locator('.ember-prefs-pick').nth(1).textContent() === '100');
      // the long list opens at the chosen language
      await page.evaluate(() => { const s = document.querySelector('select[name="lang"]'); s.value = 'sv'; s.dispatchEvent(new Event('change', { bubbles: true })); });
      check('a list changed by a script: its button follows', await page.locator('.ember-prefs-pick').first().textContent() === 'Svenska [sv]');
      await page.locator('.ember-prefs-pick').first().tap();
      await page.waitForSelector('.ember-sheet');
      await page.waitForTimeout(100);
      const inView = await page.evaluate(() => { const on = document.querySelector('.ember-sheet-row.ember-sheet-on').getBoundingClientRect(), list = document.querySelector('.ember-sheet-list').getBoundingClientRect(); return on.top >= list.top && on.bottom <= list.bottom; });
      check('long list: 62 languages, opened at the chosen one', await page.locator('.ember-sheet-row').count() === 62 && await page.locator('.ember-sheet-title').textContent() === 'Interface language' && inView);
      await page.locator('.ember-sheet-row', { hasText: 'Deutsch [de]' }).tap();
      await page.waitForTimeout(250);

      // ---- saving
      const before = world.log.length;
      world.saveDelay = 400;
      await page.locator('.ember-prefs-save').tap();
      check('Save pressed: says "Saving…" at once', await page.locator('.ember-prefs-save').textContent() === 'Saving…');
      await page.waitForURL('https://old.reddit.com/prefs/');
      await page.waitForSelector('.ember-prefs-saved');
      const sent = world.saves[0];
      check('saved: the form reached Reddit once, with everything in it', world.saves.length === 1 && sent.uh === 'hash123' && sent.numsites === '100' && sent.lang === 'de' && sent.media === 'off' && sent.min_link_score === '-10' && sent.organic === 'on' && !('newwindow' in sent) && !('email_messages' in sent), sent);
      check('saved: Reddit holds the new values', world.prefs.numsites === '100' && world.prefs.lang === 'de' && world.prefs.media === 'off');
      check('saved: Reddit redirected and the page was loaded afresh', world.log.slice(before).join(' ') === 'POST /post/options GET /prefs/?done=true GET /prefs/?done=true', world.log.slice(before));
      check('saved: a clear line at the top', await page.locator('.ember-prefs-saved').isVisible() && await page.locator('.ember-prefs-saved').textContent() === 'Your preferences have been saved.' &&
        await page.evaluate(() => { const r = document.querySelector('.ember-prefs-saved').getBoundingClientRect(); return r.top >= 0 && r.bottom < 200; }));
      check('saved: and the short message', await page.locator('#ember-toast.ember-show').textContent() === 'Preferences saved');
      check('saved: the message sits above the Save bar', await page.evaluate(() => document.querySelector('#ember-toast').getBoundingClientRect().bottom <= document.querySelector('.ember-prefs-bar').getBoundingClientRect().top));
      check('saved: Reddit\'s own line is not shown as well', await page.locator('p.green').count() === 1 && !(await page.locator('p.green').isVisible()));
      check('saved: the page shows what was saved', await page.locator('#media_off').isChecked() && await page.locator('.ember-prefs-pick').nth(1).textContent() === '100' && await page.locator('.ember-prefs-pick').first().textContent() === 'Deutsch [de]');
      check('saved: the address is tidy again', page.url() === 'https://old.reddit.com/prefs/');
      check('saved: pulling to refresh is allowed again', (await notes(page, 'nopull')).length === 0);
      let stray = await strayColours(page, amoled);
      check('saved: no stray colours', Object.keys(stray).length === 0, stray);
      await page.screenshot({ path: `${SHOTS}/prefs-options-saved-amoled.png` });
      // a list still works on the page that says "saved" (its address was tidied)
      await page.locator('.ember-prefs-pick').nth(1).tap();
      await page.waitForSelector('.ember-sheet');
      const loads = world.log.length;
      await page.locator('.ember-sheet-close').tap();
      await page.waitForTimeout(400);
      check('saved page: closing a list does not reload it', world.log.length === loads && await page.locator('.ember-prefs-saved').count() === 1 && await page.locator('.ember-sheet').count() === 0);
      // pull to refresh (a reload): not told "saved" a second time
      world.saveDelay = 0;
      await page.reload();
      await page.waitForFunction(() => document.readyState === 'complete' && !!document.querySelector('.ember-prefs-save'));
      check('reloaded: "saved" is not said again', await page.locator('.ember-prefs-saved').count() === 0 && await page.locator('#ember-toast.ember-show').count() === 0 && world.log.slice(-1)[0] === 'GET /prefs/');
      await context.close();
    }

    // ---- saving goes wrong
    {
      const world = { saveAnswer: 'fail' };
      const { context, page } = await open(browser, light, world, '/prefs/', 360, 740);
      await page.locator('label[for="compress"]').scrollIntoViewIfNeeded();
      await page.locator('label[for="compress"]').tap();
      await page.locator('.ember-prefs-save').tap();
      await page.waitForFunction(() => /nothing was saved/.test(document.querySelector('.ember-prefs-bar-note').textContent));
      check('no connection: the button is usable again', await page.locator('.ember-prefs-save').textContent() === 'Save options' && await page.locator('.ember-prefs-save').isEnabled());
      check('no connection: said so, in the danger colour', (await page.locator('.ember-prefs-bar-note').textContent()).includes('Could not reach Reddit') && await css(page, '.ember-prefs-bar-note', 'color') === hexToRgb(light.vars['--danger']));
      check('no connection: still on the page with the change', page.url() === 'https://old.reddit.com/prefs/' && await page.locator('#compress').isChecked() && world.saves.length === 0);
      check('no connection: the form was not sent a second time by loading a page', world.log.filter((l) => l.startsWith('POST /post/options')).length === 1, world.log);
      check('no connection: a pull still must not wipe the change', (await notes(page, 'nopull')).slice(-1)[0].on === true);
      check('no connection: the message fits', (await sticksOut(page)).length === 0);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(150);
      const under = await page.evaluate(() => ({ barTop: document.querySelector('.ember-prefs-bar').getBoundingClientRect().top, last: document.querySelector('label[for="creddit_autorenew"]').getBoundingClientRect().bottom, barHeight: document.querySelector('.ember-prefs-bar').getBoundingClientRect().height }));
      check('no connection: the taller bar still does not cover the last option', under.barHeight > 100 && under.last <= under.barTop, under);
      await page.locator('label[for="compress"]').scrollIntoViewIfNeeded();
      let stray = await strayColours(page, light);
      check('no connection: no stray colours', Object.keys(stray).length === 0, stray);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${SHOTS}/prefs-options-failed-${light.id}.png` });
      world.saveAnswer = 500;
      await page.locator('.ember-prefs-save').tap();
      await page.waitForFunction(() => /error 500/.test(document.querySelector('.ember-prefs-bar-note').textContent));
      check('Reddit in trouble: said so, button usable again', await page.locator('.ember-prefs-save').textContent() === 'Save options' && await page.locator('#compress').isChecked());
      world.saveAnswer = 429;
      await page.locator('.ember-prefs-save').tap();
      await page.waitForFunction(() => /slow down/.test(document.querySelector('.ember-prefs-bar-note').textContent));
      check('Reddit says slow down: said so', world.saves.length === 0);
      // and then it works
      world.saveAnswer = null;
      await page.locator('.ember-prefs-save').tap();
      await page.waitForSelector('.ember-prefs-saved');
      check('then it works: saved, with the change', world.saves.length === 1 && world.prefs.compress === true && await page.locator('#compress').isChecked());
      // two quick taps send the form once
      await page.locator('label[for="newwindow"]').tap();
      world.saveDelay = 300;
      await page.evaluate(() => { const b = document.querySelector('.ember-prefs-save'); b.click(); b.click(); });
      await page.waitForFunction(() => !!document.querySelector('.ember-prefs-saved') && document.querySelector('#newwindow').checked && !document.querySelector('.ember-prefs-bar-note').textContent);
      check('two quick taps: sent once', world.saves.length === 2, world.saves.length);
      await context.close();
    }

    // ---- Reddit answers the background request some other way: the form is sent
    //      again by loading a page, the way Reddit itself would, and that still ends in "saved"
    {
      const world = {};
      const { context, page } = await open(browser, amoled, world, '/prefs/', 412, 880, true);
      await page.locator('label[for="newwindow"]').tap();
      await page.locator('.ember-prefs-save').tap();
      await page.waitForSelector('.ember-prefs-saved');
      check('unexpected answer: sent again the plain way and saved', world.prefs.newwindow === true && await page.locator('#newwindow').isChecked() && page.url() === 'https://old.reddit.com/prefs/' &&
        world.log.filter((l) => l.startsWith('POST /post/options')).length === 2, world.log);
      await context.close();
    }

    // ---- the background request gets no answer although Reddit can be reached (Reddit sent the
    //      browser to another site, which a page's script is never shown): sent Reddit's own way
    {
      const world = { saveAnswer: (request) => (request.resourceType === 'document' ? null : 'fail') };
      const { context, page } = await open(browser, amoled, world, '/prefs/', 412, 880);
      await page.locator('label[for="newwindow"]').tap();
      await page.locator('.ember-prefs-save').tap();
      await page.waitForSelector('.ember-prefs-saved');
      check('no answer but Reddit is there: sent Reddit\'s own way and saved', world.saves.length === 1 && world.prefs.newwindow === true && await page.locator('#newwindow').isChecked() &&
        world.log.some((l) => l.startsWith('GET /api/me.json')), world.log);
      await context.close();
    }

    // ---- Reddit says "saved" only with its line on the page, once, and nothing in the address
    {
      const world = { doneStyle: 'line' };
      const { context, page } = await open(browser, amoled, world, '/prefs/', 412, 880);
      await page.locator('label[for="newwindow"]').tap();
      await page.locator('.ember-prefs-save').tap();
      await page.waitForSelector('.ember-prefs-saved');
      check('Reddit\'s line only: saved is still said, the form went once', world.saves.length === 1 && world.prefs.newwindow === true && await page.locator('#newwindow').isChecked() && await page.locator('#ember-toast.ember-show').count() === 1);
      await page.locator('label[for="compress"]').tap();
      check('changing something again takes the "saved" line away', await page.locator('.ember-prefs-saved').count() === 0 && (await page.locator('.ember-prefs-bar-note').textContent()).includes('not saved yet'));
      await context.close();
    }
    // ---- Reddit gives no sign at all: Ember does not guess. The form goes Reddit's own way and nothing is claimed
    {
      const world = { doneStyle: 'silent' };
      const { context, page } = await open(browser, amoled, world, '/prefs/', 412, 880);
      await page.locator('label[for="newwindow"]').tap();
      await page.locator('.ember-prefs-save').tap();
      await page.waitForFunction(() => document.querySelector('#newwindow') && document.querySelector('#newwindow').defaultChecked);
      await page.waitForTimeout(300);
      check('no sign from Reddit: sent Reddit\'s own way, page shown, "saved" not claimed', world.saves.length === 2 && await page.locator('.ember-prefs-saved').count() === 0 && await page.locator('.ember-prefs-save').textContent() === 'Save options' && page.url() === 'https://old.reddit.com/prefs/');
      await context.close();
    }

    // ---- Reddit's own line without the mark in the address, and the mark without the line
    {
      const { context, page } = await open(browser, amoled, {}, '/prefs/?done=true&x=1', 412, 880);
      check('arriving at a "done" address: says saved, keeps the rest of the address', await page.locator('.ember-prefs-saved').count() === 1 && page.url() === 'https://old.reddit.com/prefs/?x=1');
      await context.close();
      const other = await open(browser, amoled, {}, '/prefs/apps/', 412, 880);
      check('other tabs never say "saved"', await other.page.locator('.ember-prefs-saved').count() === 0);
      await other.context.close();
    }

    // ---- options Reddit does not have today: whatever it adds must still stack, fit and take the theme
    {
      const longUrl = 'https://example.com/' + 'a-very-long-address-without-any-break-in-it/'.repeat(6);
      const world = { extraRows: `
  <tr style="background: #ffd; color: #123456">
    <th style="width: 300px">something new</th>
    <td class="prefright" style="width: 900px; white-space: nowrap">
      <label><input type="checkbox" name="wrapped" checked> a box that sits inside its own words, which run on for long enough to need a second line on a phone</label>
      <input type="checkbox" name="bare"> bare words after a box, with <b>no label</b> at all
      <br>
      <div style="width: 900px; border: 3px solid #0a0; background: #eef; padding: 20px">a box of a fixed width, 900px, with a border and colours of its own</div>
      <select name="grouped" style="width: 700px"><optgroup label="first group"><option value="a">a choice whose words are far too long to fit across the screen of any phone that has ever been made</option><option value="b">b</option></optgroup><optgroup label="second group"><option value="c" disabled>c (not allowed)</option><option value="d">d</option></optgroup></select>
      <input type="number" name="anumber" value="5" style="width: 500px"> <input type="email" name="amail" value="me@example.com">
      <table style="width: 800px" border="1"><tr><td style="width: 400px">a table</td><td style="width: 400px"><font color="#ff00ff">inside a table</font></td></tr></table>
      <pre>a line of code that is long and has spaces but was never meant to wrap anywhere at all, honestly</pre>
      <p><a href="${longUrl}">${longUrl}</a></p>
      <button type="button" style="width: 600px; background: yellow">a wide button</button>
    </td>
  </tr>` };
      for (const [width, height] of WIDTHS) {
        const { context, page } = await open(browser, width === 360 ? light : amoled, world, '/prefs/', width, height);
        const t = width === 360 ? light : amoled;
        const tag = `unknown options @${width}:`;
        await page.locator('select[name="grouped"]').evaluate((node) => node.closest('tr').scrollIntoView());
        const widths = await pageWidths(page);
        check(`${tag} no sideways scrolling`, widths.root <= widths.screen && widths.body <= widths.screen && widths.content <= widths.screen, widths);
        const out = await sticksOut(page);
        check(`${tag} nothing past the edge of the screen`, out.length === 0, out);
        const lost = await lostControls(page);
        check(`${tag} every control shown, inside the screen`, lost.length === 0, lost);
        const stray = await strayColours(page, t);
        check(`${tag} no stray colours`, Object.keys(stray).length === 0, stray);
        const made = await page.evaluate(() => {
          const bare = document.querySelector('input[name="bare"]');
          const wrapped = document.querySelector('input[name="wrapped"]');
          const pick = document.querySelector('select[name="grouped"]').nextElementSibling;
          const box = wrapped.getBoundingClientRect(), words = wrapped.parentNode.getBoundingClientRect();
          return {
            bareLabel: bare.labels.length === 1 ? bare.labels[0].textContent.replace(/\s+/g, ' ').trim() : null,
            wrappedBeside: box.left < 20 && words.height >= 44 && box.top >= words.top && box.bottom <= words.bottom,
            pickCut: pick.scrollWidth > pick.clientWidth, pickRight: pick.getBoundingClientRect().right, screen: innerWidth
          };
        });
        check(`${tag} bare words after a box become its label`, made.bareLabel === 'bare words after a box, with no label at all', made);
        await page.locator('input[name="bare"] + label').tap();
        check(`${tag} and tapping them ticks the box`, await page.locator('input[name="bare"]').isChecked());
        check(`${tag} a box inside its words sits beside them`, made.wrappedBeside, made);
        check(`${tag} a list with long words is cut short with dots, not let off the screen`, made.pickCut && made.pickRight <= made.screen, made);
        await page.locator('select[name="grouped"] + .ember-prefs-pick').tap();
        await page.waitForSelector('.ember-sheet');
        check(`${tag} a grouped list: group names, and a choice that is not allowed cannot be tapped`, (await page.locator('.ember-prefs-sheet-group').allTextContents()).join('|') === 'first group|second group' &&
          await page.locator('.ember-sheet-row', { hasText: 'c (not allowed)' }).isDisabled() && (await sticksOut(page)).length === 0);
        await page.locator('.ember-sheet-row', { hasText: /^d$/ }).tap();
        await page.waitForTimeout(250);
        check(`${tag} a grouped list: choosing works`, await page.locator('select[name="grouped"]').inputValue() === 'd');
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${SHOTS}/prefs-unknown-${t.id}.png` });
        // and they are saved with the rest
        await page.locator('.ember-prefs-save').tap();
        await page.waitForSelector('.ember-prefs-saved');
        const sent = world.saves[world.saves.length - 1];
        check(`${tag} saved with the rest`, sent.wrapped === 'on' && sent.bare === 'on' && sent.grouped === 'd' && sent.anumber === '5' && sent.amail === 'me@example.com', sent);
        await context.close();
      }
    }

    // ---- nothing here touches other pages
    {
      const { context, page } = await open(browser, amoled, {}, '/user/alice/', 412, 880);
      await page.waitForSelector('.ember-pc');
      check('other pages are not marked', await page.evaluate(() => !/ember-prefs/.test(document.documentElement.className)) && await page.locator('.ember-prefs-bar').count() === 0);
      await context.close();
    }
  };
};

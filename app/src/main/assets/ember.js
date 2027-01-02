/*
 * Ember restyle script.
 *
 * Runs inside old.reddit.com pages only. It adds the stylesheet from ember.css
 * and draws every post as the same small card: subreddit and time on top, the
 * title beside a square thumbnail, a type label, and one row of buttons. It also
 * handles what a tap does (open the post over the feed, hand a picture or video
 * to the app's full-screen viewer, or hand a link to another app), sends your
 * votes and comments to Reddit, adds the next page of a feed when you scroll near
 * its end, and keeps copies of recent feeds and posts on the phone so they show
 * at once. It never touches your login details.
 *
 * It works on two kinds of page: Reddit's own pages, which it restyles, and the
 * bare "fast page" the app supplies for feeds and posts, which it draws from
 * scratch (see "fast pages" below).
 *
 * The app swaps the placeholder on the "style.textContent" line below for the
 * contents of ember.css before this script is injected.
 */
(function () {
  'use strict';

  if (window.top !== window.self) return;                 // not inside embedded frames

  // What is new in this version, in a few words. The first page you see after an
  // update shows it once, as a small note that goes away by itself (see announce),
  // and the app shows the same words in Settings beside the version number. Never
  // changed by hand: tools/changelog.py writes this one line, in this exact form,
  // from the newest entry in CHANGELOG.md, and the whole list at the foot of this file.
  var WHATS_NEW = ['1.33', 'two small see-through tabs in the bottom corners instead of the bar; themes start to get arrows, icons and quiet backgrounds and one idea each of their own, twenty-four of them so far'];
  var NEWS_KEY = 'ember-news';
  // The version by the name people know it. Ember Beta (the app beside Ember that tries
  // versions first) also has the number of the test version, and so shows the note
  // for each of them: "1.33 beta 2".
  var NEWS_NAME = WHATS_NEW[0];
  try { if (window.__emberSet.beta > 0) NEWS_NAME += ' beta ' + Number(window.__emberSet.beta); } catch (e) { /* not in the app */ }
  // Is there a note to show? Not on a phone where Ember has never been used: there
  // nothing "changed", so the version is simply written down. (This is the first
  // thing Ember ever does on Reddit's address, so an empty store means a new start.)
  var newsDue = false;
  if (location.hostname === 'old.reddit.com') {
    try {
      var newsSeen = localStorage.getItem(NEWS_KEY);
      if (newsSeen !== NEWS_NAME) {
        if (newsSeen === null && localStorage.length === 0) localStorage.setItem(NEWS_KEY, NEWS_NAME);
        else newsDue = true;
      }
    } catch (e) { /* storage is switched off: no note */ }
  }
  // Reddit's login page, its other pages that are not old Reddit, and whatever
  // Reddit shows inside the app's login screen: those are only coloured (see
  // otherRedditPage, near the end). Everything else below is for old Reddit.
  if (location.hostname !== 'old.reddit.com' || window.__emberLoginView) { otherRedditPage(); return; }
  if (window.__emberLoaded) return;                       // only once per page
  window.__emberLoaded = true;

  var doc = document;

  // The address this page was loaded for. A post opened over the page changes the
  // address the browser shows, so the page's own address is remembered here.
  var HOME_PATH = location.pathname;
  var HOME_SEARCH = location.search;
  var SUBMIT_PATH = /^\/r\/([A-Za-z0-9_]{2,24})\/submit\/?$/;   // the new post form
  // The address of the app's own unseen page (see "work the app asks for").
  var WORKER_PATH = '/ember-worker';

  // Going Back to this address sometimes has to be done by loading it afresh (see
  // the "popstate" handler). The page that did so left a note, so that this load is
  // treated as the return it is: saved copy, same place, nothing asked of Reddit.
  var RETURN_KEY = 'ember-return';
  var returned = false;
  var returnedFeed = '';
  try {
    var returnNote = JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null');
    sessionStorage.removeItem(RETURN_KEY);
    if (returnNote && returnNote.u === HOME_PATH + HOME_SEARCH) {
      returned = true;
      returnedFeed = typeof returnNote.fid === 'string' ? returnNote.fid : '';
    }
  } catch (e) { /* storage is switched off */ }

  // When the menu opens a feed, the app adds a mark to the end of the address.
  // It is taken off again at once (Reddit never sees it) and noted with this step
  // of the history instead, so that it survives a refresh. A page with the mark is
  // "the feed itself", the one the menu's entry stands for: where you were in it is
  // kept under the feed's address (PLACES_KEY), so that choosing it in the menu
  // again later, after looking at other feeds, brings you back to that place.
  //
  // There are two marks. "#ember-menu" means: this is the menu's feed, put me back
  // where I was. "#ember-menu-new" means: this is the menu's feed, but start it
  // afresh and forget the old place (after a change of login, for one). Where the
  // app cannot use a mark, because the page is already at that address, it leaves
  // a note in the page's short-lived storage (MENU_NEXT_KEY) and reloads instead.
  var MENU_MARK = '#ember-menu';
  var MENU_NEW_MARK = '#ember-menu-new';
  var MENU_NEXT_KEY = 'ember-menu-next';
  var PLACES_KEY = 'ember-places';
  var PLACES_MAX = 12;
  // Everything kept for Back and for the menu belongs to one login. "Clear cache"
  // and a change of login raise this number (kept where every page of the app can
  // read it), and nothing saved under an older number is ever put back.
  var GEN_KEY = 'ember-gen';
  var menuRoot = false;

  function generation() {
    try { return parseInt(localStorage.getItem(GEN_KEY), 10) || 0; } catch (e) { return 0; }
  }

  /** Takes the menu's mark off the address on screen. Answers 'back', 'new' or ''. */
  function takeMenuMark() {
    var mark = location.hash === MENU_MARK ? 'back' : (location.hash === MENU_NEW_MARK ? 'new' : '');
    if (!mark) {
      try {
        if (sessionStorage.getItem(MENU_NEXT_KEY) === location.pathname + location.search) mark = 'new';
        sessionStorage.removeItem(MENU_NEXT_KEY);
      } catch (e) { /* storage is switched off */ }
      if (!mark) return '';
    }
    try {
      var state = {};
      var now = history.state;
      if (now && typeof now === 'object') for (var name in now) state[name] = now[name];
      state.menu = 1;
      if (mark === 'new') delete state.fid;       // a fresh start: not the visit kept before
      history.replaceState(state, '', location.pathname + location.search);
    } catch (e) { /* the mark stays in the address, which does no harm */ }
    return mark;
  }

  // (Should a mark ever arrive on a page that is already showing, it is taken off the same way.)
  window.addEventListener('hashchange', function () { if (takeMenuMark()) menuRoot = true; });

  // Going back along the page's own trail to the feed the menu was asked for looks like
  // any other step back. The app leaves this word for the feed first, so that it can tell
  // the two apart (see "read posts, hidden"). The word is the time, and counts for a few
  // seconds only: one that came too late for its own step must not pass for the next.
  var MENU_BACK_KEY = 'ember-menu-back';
  var MENU_BACK_MS = 10000;
  function takeMenuBack() {
    try {
      var word = sessionStorage.getItem(MENU_BACK_KEY);
      if (word) sessionStorage.removeItem(MENU_BACK_KEY);
      return !!word && Math.abs(Date.now() - Number(word)) < MENU_BACK_MS;
    } catch (e) { return false; }
  }
  var menuBack = takeMenuBack();

  var menuArrival = takeMenuMark();
  try { menuRoot = !!menuArrival || !!(history.state && history.state.menu === 1); } catch (e) { menuRoot = !!menuArrival; }
  if (menuArrival === 'new') {
    // A fresh start was asked for: the place kept for this feed is forgotten.
    try {
      var kept = JSON.parse(sessionStorage.getItem(PLACES_KEY) || 'null');
      var address = HOME_PATH + HOME_SEARCH;
      if (kept && typeof kept[address] === 'string') {
        sessionStorage.removeItem('ember-feed:' + kept[address]);
        delete kept[address];
        sessionStorage.setItem(PLACES_KEY, JSON.stringify(kept));
      }
    } catch (e) { /* ignore */ }
  } else if (menuArrival === 'back' && !returned) {
    // The menu brought you here. If this feed was left part-way down a little while
    // ago, this counts as coming back to it: same posts, same place. A feed that was
    // left at its very top is simply opened as usual, so it is brought up to date.
    try {
      var places = JSON.parse(sessionStorage.getItem(PLACES_KEY) || 'null');
      var place = places && places[HOME_PATH + HOME_SEARCH];
      if (typeof place === 'string' && /^[a-z0-9]{6,24}$/.test(place)) {
        var left = JSON.parse(sessionStorage.getItem('ember-feed:' + place) || 'null');
        var deep = left && ((left.items && left.items.length > 0) || left.y > 80);
        if (deep && (left.g || 0) === generation()) {
          returned = true;
          returnedFeed = place;
        }
      }
    } catch (e) { /* storage is switched off: the feed starts at its top */ }
  }

  /** Adds to what the browser remembers for this step of the history, keeping what is there. */
  function mergeState(extra) {
    try {
      var state = {};
      var now = history.state;
      var name;
      if (now && typeof now === 'object') for (name in now) state[name] = now[name];
      for (name in extra) state[name] = extra[name];
      history.replaceState(state, '');
    } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------- styles

  var style = doc.createElement('style');
  style.id = 'ember-css';
  style.textContent = "__EMBER_CSS__";

  // The colours. ember.css is written against a set of variables (--bg, --text,
  // --accent and so on) and names no colour of its own. The app keeps the values for
  // each theme (Themes.kt) and hands the chosen one to every page as
  // window.__emberTheme before this script runs; it is written here as a second,
  // tiny stylesheet that comes after ember.css. When you pick another theme in
  // Settings the app calls setTheme() on the pages that are open, so they change
  // at once without loading anything.
  var themeStyle = doc.createElement('style');
  themeStyle.id = 'ember-theme';
  var THEME_NAME = /^--[a-z][a-z0-9-]{0,30}$/;
  var THEME_VALUE = /^(#[0-9a-fA-F]{3,8}|rgba?\([0-9., ]{5,40}\))$/;

  function setTheme(theme) {
    if (!theme || typeof theme !== 'object' || !theme.vars || typeof theme.vars !== 'object') return false;
    var lines = [];
    for (var name in theme.vars) {
      var value = theme.vars[name];
      // Only plain colours are let through, so nothing else can ride in on a theme.
      if (THEME_NAME.test(name) && typeof value === 'string' && THEME_VALUE.test(value)) lines.push(name + ':' + value);
    }
    if (!lines.length) return false;
    lines.push('color-scheme:' + (theme.light ? 'light' : 'dark'));
    themeLight = !!theme.light;
    touched = { marks: false, ground: false };
    try { lines = lines.concat(touchLines(theme.touches)); } catch (e) { touched = { marks: false, ground: false }; }
    themeStyle.textContent = ':root{' + lines.join(';') + '}';
    markTheme();
    var discs = doc.querySelectorAll('.ember-match-icon');
    for (var i = 0; i < discs.length; i++) if (discs[i].emberName) dressDisc(discs[i]);
    return true;
  }

  var themeLight = false;

  /** What the stylesheet has to know of the theme besides its colours, as marks on the page. */
  function markTheme() {
    var root = doc.documentElement;
    if (!root) return;                      // (not there yet: addStyle does it then)
    root.classList.toggle('ember-light', themeLight);
    root.classList.toggle('ember-marks', touched.marks);
    root.classList.toggle('ember-ground', touched.ground);
    for (var i = 0; i < OWN.length; i++) root.classList.toggle('ember-own-' + OWN[i], touched.own === OWN[i]);
    if (FILTERS[touched.own]) addFilter(touched.own);
    wearAgain();
    watchArrivals();
  }

  /** The filter a theme puts over its thumbnails (ember.css names it). */
  function addFilter(name) {
    if (!doc.body) { doc.addEventListener('DOMContentLoaded', function () { addFilter(name); }, { once: true }); return; }
    if (doc.getElementById('ember-' + name)) return;
    var holder = el('div', 'ember-filters');
    holder.setAttribute('aria-hidden', 'true');
    holder.innerHTML = '<svg width="0" height="0"><filter id="ember-' + name + '" color-interpolation-filters="sRGB">' + FILTERS[name] + '</filter></svg>';
    doc.body.appendChild(holder);
  }

  // ---- a theme's own touches
  // A theme may have vote arrows and a still background of its own (Touches.kt says which,
  // and how they are written down). They come with the colours, as plain numbers and
  // simple paths, and are turned into pictures here that the stylesheet uses by name. A
  // theme without any, or with decorations switched off in Settings, sends none: then
  // nothing below leaves a trace and the page is as it always was.
  var touched = { marks: false, ground: false };
  var elements = null;
  // The ideas that only one theme has (Touches.own); the stylesheet knows them by these names.
  var OWN = ['trail', 'hearts', 'blackboard', 'neon', 'sprout', 'curtain', 'censored', 'tracker', 'code', 'numbers', 'four', 'house', 'ring',
    'circuit', 'red', 'touch', 'arms', 'portal', 'player', 'power', 'sky', 'box', 'ink'];
  // (All of this is here, above what uses it, because the colours are put on first of all.)
  // What is done once to a post in a feed as it comes into view:
  var ARRIVALS = { code: arriveAsCode, numbers: arriveRestless };
  var arrivals = null, arrived = new WeakSet(), arriving = 0;
  // What stands before every name in a talk:
  var WORN = { arms: armsOf, player: numberOf };
  // What lies over thumbnails. Four greens; and hard black and white, but for what is red.
  var FILTERS = {
    four: '<feColorMatrix type="matrix" values=".3 .6 .1 0 0 .3 .6 .1 0 0 .3 .6 .1 0 0 0 0 0 1 0"/><feComponentTransfer>' +
      '<feFuncR type="discrete" tableValues=".06 .28 .53 .85"/><feFuncG type="discrete" tableValues=".17 .40 .64 .92"/>' +
      '<feFuncB type="discrete" tableValues=".06 .13 .14 .56"/></feComponentTransfer>',
    red: '<feColorMatrix in="SourceGraphic" type="matrix" values=".3 .59 .11 0 0 .3 .59 .11 0 0 .3 .59 .11 0 0 0 0 0 1 0" result="grey"/>' +
      '<feComponentTransfer in="grey" result="hard"><feFuncR type="table" tableValues="0 .03 .16 .5 .8 .95 1"/>' +
      '<feFuncG type="table" tableValues="0 .03 .16 .5 .8 .95 1"/><feFuncB type="table" tableValues="0 .03 .16 .5 .8 .95 1"/></feComponentTransfer>' +
      '<feColorMatrix in="SourceGraphic" type="matrix" values="1.1 0 0 0 .05 .1 0 0 0 .02 .12 0 0 0 .03 5 -5.4 -1.4 0 -.5" result="red"/>' +
      '<feComposite in="red" in2="SourceGraphic" operator="in" result="cut"/><feMerge><feMergeNode in="hard"/><feMergeNode in="cut"/></feMerge>'
  };
  var lastTap = null;
  var MARK_PATH = /^[MLCZ0-9 .-]{3,1500}$/;
  var ROW_PATH = /^[MLCZ0-9 .-]{3,12000}$/;
  var GROUND_COLOUR = /^#[0-9a-fA-F]{6}$/;

  function touchLines(touches) {
    elements = null;
    if (!touches || typeof touches !== 'object') return [];
    var lines = [];
    var up = markPictures(touches.up, false);
    // (With no downvote arrow of its own, a theme's upvote arrow stands on its head.)
    var down = touches.down ? markPictures(touches.down, false) : markPictures(touches.up, true);
    if (up && down) {
      lines.push('--arrow-up:' + up.off, '--arrow-up-on:' + up.on, '--arrow-down:' + down.off, '--arrow-down-on:' + down.on, '--arrow-turn:none');
      touched.marks = true;
    }
    elements = readElements(touches.elements);
    touched.own = OWN.indexOf(touches.own) >= 0 ? touches.own : '';
    var ground = groundLayers(touches.ground);
    if (ground) {
      lines.push('--ground:' + ground);
      touched.ground = true;
    }
    return lines;
  }

  /** The chemical elements as Elements.kt sends them: [symbols, the kind of each, a colour for each kind]. */
  function readElements(sent) {
    if (!Array.isArray(sent) || !/^[A-Za-z ]{1,600}$/.test(sent[0]) || !/^[0-9]{1,200}$/.test(sent[1]) || !/^(#[0-9a-fA-F]{6} ?){10}$/.test(sent[2])) return null;
    var out = { symbols: sent[0].split(' '), kinds: sent[1], colours: sent[2].split(' '), number: Object.create(null) };
    for (var i = 0; i < out.symbols.length; i++) out.number[out.symbols[i].toLowerCase()] = i + 1;
    return out.symbols.length === out.kinds.length ? out : null;
  }

  /** The element that stands for a subreddit without an icon: the same rule as Elements.of in the app. Number 0 and a letter where none fits. */
  function elementFor(name) {
    var letters = name.toLowerCase().replace(/[^a-z]/g, ''), first = letters.charAt(0), all = elements.number;
    var none = { symbol: (first || name.charAt(0)).toUpperCase(), number: 0, colour: elements.colours[0] };
    if (!first) return none;
    var number = all[letters.slice(0, 2)] || all[first] || 0;
    for (var i = 1; i < letters.length && !number; i++) number = all[first + letters.charAt(i)] || 0;
    for (i = 0; i < elements.symbols.length && !number; i++) if (elements.symbols[i].charAt(0).toLowerCase() === first) number = i + 1;
    return number ? { symbol: elements.symbols[number - 1], number: number, colour: elements.colours[elements.kinds.charAt(number - 1)] } : none;
  }

  /** What stands for a subreddit or person without an icon: the first letter on a disc, or in some themes an element's tile. */
  function dressDisc(disc) {
    var tile = elements && disc.emberSub ? elementFor(disc.emberName) : null;
    disc.classList.toggle('ember-element', !!tile);
    disc.style.background = tile ? tile.colour : '';
    disc.firstChild.textContent = tile ? tile.symbol : disc.emberName.charAt(0).toUpperCase();
    if (tile && tile.number) disc.setAttribute('data-number', tile.number); else disc.removeAttribute('data-number');
  }

  function pictureOf(wide, high, inside) {
    return 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + wide + ' ' + high +
      '" width="' + wide + '" height="' + high + '">' + inside + '</svg>') + '")';
  }

  /** A sign in its two states, { off, on }, each a list of [path, width of the line or 0 for filled]. */
  function markPictures(mark, turned) {
    if (!mark) return null;
    var out = {};
    for (var state in { off: 1, on: 1 }) {
      var inside = '';
      if (!Array.isArray(mark[state]) || !mark[state].length) return null;
      for (var i = 0; i < mark[state].length; i++) {
        var path = mark[state][i][0], width = Number(mark[state][i][1]);
        if (typeof path !== 'string' || !MARK_PATH.test(path) || !(width >= 0 && width <= 12)) return null;
        inside += '<path d="' + path + '"' + (width ? ' fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round" stroke-width="' + width + '"' : ' fill="#fff"') + '/>';
      }
      out[state] = pictureOf(24, 24, turned ? '<g transform="rotate(180 12 12)">' + inside + '</g>' : inside);
    }
    return out;
  }

  /** The background's layers the way a stylesheet writes them, the first on top; '' for none. */
  function groundLayers(list) {
    if (!Array.isArray(list)) return '';
    var layers = [];
    for (var i = 0; i < list.length && i < 12; i++) {
      var g = list[i];
      if (!Array.isArray(g) || !GROUND_COLOUR.test(g[1])) return '';
      if (g[0] === 'row' || g[0] === 'tile') {
        // One shape, filled or in lines: side by side along the foot of the screen, or from the top all over it.
        var wide = Number(g[3]), high = Number(g[4]), strength = Number(g[5]), line = Number(g[6] || 0);
        if (typeof g[2] !== 'string' || !ROW_PATH.test(g[2]) || !(wide >= 8 && wide <= 2000 && high > 0 && high <= 2000 && strength > 0 && strength <= 100 && line >= 0 && line <= 12)) return '';
        layers.push(pictureOf(wide, high, (line ?
          '<path fill="none" stroke="' + g[1] + '" stroke-opacity="' + strength / 100 + '" stroke-width="' + line + '" stroke-linecap="round" stroke-linejoin="round" d="' :
          '<path fill="' + g[1] + '" fill-opacity="' + strength / 100 + '" d="') + g[2] + '"/>') +
          ' left 0 ' + (g[0] === 'row' ? 'bottom' : 'top') + ' 0/' + wide + 'px ' + high + 'px ' + (g[0] === 'row' ? 'repeat-x' : 'repeat'));
        continue;
      }
      if (g[0] === 'rings') {
        var r = g.slice(2).map(Number);
        if (r.length !== 4 || !(r[0] >= 20 && r[0] <= 400 && r[1] >= 1 && r[1] <= 12 && r[2] >= 0 && r[2] <= 400 && r[3] > 0 && r[3] <= 100)) return '';
        layers.push(ringsPicture(g[1], r[0], r[1], r[2], r[3]));
        continue;
      }
      var n = g.slice(g[0] === 'dots' ? 3 : 2).map(Number);
      if (n.length !== 6 || !n.every(isFinite)) return '';
      if (g[0] === 'glow') {
        var c = [1, 3, 5].map(function (at) { return parseInt(g[1].slice(at, at + 2), 16); }).join(',');
        layers.push('radial-gradient(' + n[2] + '% ' + n[3] + '% at ' + n[0] + '% ' + n[1] + '%,rgba(' + c + ',' + n[5] / 100 + ') ' + n[4] + '%,rgba(' + c + ',0))');
      } else if (g[0] === 'dots' && /^(top|bottom) (left|right)$/.test(g[2])) {
        layers.push(dotsPicture(g[1], g[2], n[0], n[1], n[2], n[3], n[4], n[5]));
      } else return '';
    }
    return layers.join(',');
  }

  /** The screen of a tracker, round a point under the middle of the foot: the same lines as Rings.lines in Touches.kt. */
  function ringsPicture(colour, step, count, below, strength) {
    var reach = step * count, half = reach + 6, rings = '', lines = '';
    function line(degrees, from, to) {
      var x = Math.cos(degrees * Math.PI / 180), y = Math.sin(degrees * Math.PI / 180);
      lines += 'M' + (half + x * from).toFixed(1) + ' ' + (half - y * from).toFixed(1) + 'L' + (half + x * to).toFixed(1) + ' ' + (half - y * to).toFixed(1);
    }
    for (var d = 0; d <= 180; d += 30) line(d, step * 0.4, reach);
    for (var n = 1; n <= count; n++) {
      rings += '<circle cx="' + half + '" cy="' + half + '" r="' + step * n + '"/>';
      for (d = 6; d < 180; d += 6) if (d % 30) line(d, step * n - 5, step * n + 5);
    }
    return pictureOf(2 * half, half, '<g fill="none" stroke="' + colour + '" stroke-opacity="' + strength / 100 + '" stroke-width="1.8">' + rings +
      '<path stroke-width="1.3" d="' + lines + '"/></g>') + ' center bottom -' + below + 'px/' + 2 * half + 'px ' + half + 'px no-repeat';
  }

  /** Print dots that grow towards a corner: the same sum as Dots.each in Touches.kt. */
  function dotsPicture(colour, corner, wide, high, inset, step, largest, strength) {
    if (!(wide > 0 && wide <= 1000 && high > 0 && high <= 2000 && step >= 4 && largest > 0)) return 'none';
    var right = /right/.test(corner), bottom = /bottom/.test(corner), all = '';
    for (var row = 0; row * step * 0.867 < high; row++) {
      var y = row * step * 0.867;
      for (var x = row % 2 ? step / 2 : 0; x < wide; x += step) {
        var near = 1 - Math.sqrt((x / wide) * (x / wide) + (y / high) * (y / high));
        if (near <= 0.04) continue;
        var r = (largest * (0.16 + 0.84 * near)).toFixed(2), w = (2 * r).toFixed(2);
        all += 'M' + ((right ? wide - x : x) - r).toFixed(1) + ' ' + (bottom ? high - y : y).toFixed(1) + 'a' + r + ' ' + r + ' 0 1 0 ' + w + ' 0a' + r + ' ' + r + ' 0 1 0-' + w + ' 0';
      }
    }
    return pictureOf(wide, high, '<path fill="' + colour + '" fill-opacity="' + strength / 100 + '" d="' + all + '"/>') +
      (right ? ' right 0 ' : ' left 0 ') + (bottom ? 'bottom ' : 'top ') + inset + 'px/' + wide + 'px ' + high + 'px no-repeat';
  }

  try { setTheme(window.__emberTheme); } catch (e) { /* the colours in ember.css are used */ }

  // The choices made in the app's Settings that a page needs to know, and who is
  // logged in as the app knows it. The app hands them to every page as
  // window.__emberSet before this script runs, and calls setOptions() on the pages
  // that are open when one changes.
  //
  //   blurNsfw   thumbnails of NSFW posts are blurred (off unless switched on)
  //   compact    feeds are drawn in the compact layout (Settings > Feed layout; the
  //              app's word for it is layout: 'compact')
  //   me         the user name the app has for the account that is logged in
  //   off        the kinds of screen ('feed', 'post', 'profile', 'search', 'inbox',
  //              'submit', 'compose') that are being shown as Reddit's own pages for
  //              now, because Ember could not draw them (see "the safety net")
  //   hidden     the subreddits this account keeps out of r/all and Popular, by name in
  //              small letters (see "subreddits hidden from All")
  //   beta       in Ember Beta only: the number of the test version, 2 for "1.33 beta 2"
  //              (see NEWS_NAME, the one place it is used)
  //   hideRead   feeds leave out what you have read: the eye in the app's title bar (see
  //              "read posts, hidden")
  var options = { blurNsfw: false, compact: false, left: false, me: '', off: {}, hidden: Object.create(null), hideRead: false };

  // A subreddit's name, or "u_" and the name of a person who posts on their own
  // profile. (The same as in HiddenNames.kt.)
  var HIDDEN_NAME = /^(?:[A-Za-z0-9_]{2,24}|u_[A-Za-z0-9_-]{2,24})$/;
  var HIDDEN_MAX = 2000;

  function setOptions(next) {
    if (!next || typeof next !== 'object') return false;
    options.blurNsfw = !!next.blurNsfw;
    options.compact = next.layout === 'compact';
    options.left = next.side === 'left';
    // (Reddit's names have three letters or more. Anything shorter is the app's
    // stand-in for "logged in, name not known yet", and is not a name.)
    options.me = (typeof next.me === 'string' && /^[A-Za-z0-9_-]{3,24}$/.test(next.me)) ? next.me : '';
    options.off = {};
    if (Array.isArray(next.off)) {
      for (var i = 0; i < next.off.length && i < 12; i++) {
        if (typeof next.off[i] === 'string') options.off[next.off[i]] = true;
      }
    }
    options.hidden = Object.create(null);
    if (Array.isArray(next.hidden)) {
      for (i = 0; i < next.hidden.length && i < HIDDEN_MAX; i++) {
        if (typeof next.hidden[i] === 'string' && HIDDEN_NAME.test(next.hidden[i])) options.hidden[next.hidden[i].toLowerCase()] = true;
      }
    }
    if (doc.documentElement) doc.documentElement.classList.toggle('ember-blur-nsfw', options.blurNsfw);
    var hideRead = next.hideRead === true;
    var turned = hideRead !== options.hideRead;
    options.hideRead = hideRead;
    showLayout();
    showSide();
    applyHidden();
    if (turned) applyHideRead();
    return true;
  }

  /**
   * Shows feeds in the layout that is chosen. Every card holds the parts for both
   * layouts and the stylesheet sets them out (see "the compact layout" in
   * ember.css), so this only puts a mark on the page: nothing is drawn or loaded
   * again. In a feed that is on screen, the post you were at stays where it was.
   */
  function showLayout() {
    var root = doc.documentElement;
    if (!root || root.classList.contains('ember-compact') === options.compact) return;
    var hold = (feed && feed.box) ? holdPlace() : null;
    root.classList.toggle('ember-compact', options.compact);
    if (hold) hold();
    footSoon();
  }

  /**
   * Puts the thumbnails on the side that is chosen, and with them the "back to top"
   * button (see "the thumbnails' side"). Like the layout this is only a mark on the page:
   * nothing is drawn or loaded again, and the post you were at stays where it was.
   */
  function showSide() {
    var root = doc.documentElement;
    if (!root || root.classList.contains('ember-left') === options.left) return;
    var hold = (feed && feed.box) ? holdPlace() : null;
    root.classList.toggle('ember-left', options.left);
    if (hold) hold();
    footSoon();
  }

  try { setOptions(window.__emberSet); } catch (e) { /* the choices above stand */ }

  // ---- nothing of Reddit's own look, not even for a moment
  //
  // One of Reddit's own pages arrives piece by piece, and parts of it only look
  // right once this script has been over them. Until then the page shows nothing
  // but the theme's background (with a turning circle if that takes more than a
  // moment): the mark "ember-wait" on the page hides everything in it. It comes
  // off as soon as the first posts or comments have been drawn as cards, or, on a
  // page with none, when the page is all there and has been tidied (see ready).
  //
  // A page can never stay hidden. The mark comes off after four seconds whatever
  // has happened, and should this script stop half-way, the stylesheet itself lets
  // the page show after six (the "ember-uncover" rule in ember.css). Ember's own
  // fast pages hold nothing of Reddit's and are never hidden.
  var WAIT_MAX_MS = 4000;
  var waiting = false;
  var waitOver = false;
  var holdWait = false;

  function uncover() {
    waitOver = true;
    if (!waiting) return;
    waiting = false;
    if (doc.documentElement) doc.documentElement.classList.remove('ember-wait');
  }

  function cover() {
    var root = doc.documentElement;
    if (!root || waiting || waitOver) return;
    // (Only a page that is still arriving. Where this script was added late, by an
    // old WebView, the page is on screen already and hiding it would be the flash.)
    if (root.classList.contains('ember-shell') || doc.readyState !== 'loading') { waitOver = true; return; }
    waiting = true;
    root.classList.add('ember-wait');
    setTimeout(uncover, WAIT_MAX_MS);
  }

  function addStyle() {
    var parent = doc.head || doc.documentElement;
    if (!parent) return false;
    cover();
    parent.appendChild(style);
    parent.appendChild(themeStyle);
    // The root element did not exist yet when the theme was first read.
    markTheme();
    if (doc.documentElement) doc.documentElement.classList.toggle('ember-blur-nsfw', options.blurNsfw);
    if (doc.documentElement) doc.documentElement.classList.toggle('ember-compact', options.compact);
    if (doc.documentElement) doc.documentElement.classList.toggle('ember-left', options.left);
    markTabs();
    return true;
  }

  if (!addStyle()) {
    var waitForRoot = new MutationObserver(function () {
      if (addStyle()) waitForRoot.disconnect();
    });
    waitForRoot.observe(doc, { childList: true, subtree: true });
  }

  // --------------------------------------------------------------- helpers

  function el(tag, className, text) {
    var node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /** A piece of a card that Ember drew itself. Everything else in the card is hidden. */
  function part(tag, className, text) {
    return el(tag, 'ember-part ' + className, text);
  }

  /** First direct child of `parent` that has the given class. */
  function childWithClass(parent, className) {
    for (var c = parent.firstElementChild; c; c = c.nextElementSibling) {
      if (c.classList.contains(className)) return c;
    }
    return null;
  }

  function parseUrl(url) {
    try { return new URL(url, location.href); } catch (e) { return null; }
  }

  /** Is this page itself one of Reddit's own pages for a single post? */
  function isCommentsPage() {
    // (A person's list of comments, /user/name/comments/, is not one.)
    return /^\/(?:(?:r|user|u)\/[A-Za-z0-9_-]{2,24}\/)?comments\/[a-z0-9]{2,20}(\/|$)/.test(HOME_PATH);
  }

  /** Sends a note to the app itself. Returns false when the app cannot hear it. */
  function tellApp(message) {
    try {
      if (!window.EmberNative) return false;
      window.EmberNative.postMessage(JSON.stringify(message));
      return true;
    } catch (e) {
      return false;
    }
  }

  /** "3h", "2d" and so on, from a time in milliseconds. */
  function shortAge(ms) {
    if (!ms) return '';
    var s = Math.max(0, (Date.now() - ms) / 1000);
    if (s < 60) return 'now';
    if (s < 3600) return Math.floor(s / 60) + 'm';
    if (s < 86400) return Math.floor(s / 3600) + 'h';
    if (s < 86400 * 30) return Math.floor(s / 86400) + 'd';
    if (s < 86400 * 365) return Math.floor(s / (86400 * 30)) + 'mo';
    return Math.floor(s / (86400 * 365)) + 'y';
  }

  function shortCount(n) {
    if (typeof n !== 'number' || isNaN(n)) return '';
    if (n < 0) return '-' + shortCount(-n);
    if (n < 1000) return String(n);
    if (n < 100000) return (Math.round(n / 100) / 10) + 'k';
    if (n < 999500) return Math.round(n / 1000) + 'k';
    if (n < 100000000) return (Math.round(n / 100000) / 10) + 'M';
    return Math.round(n / 1000000) + 'M';
  }

  /** "12.3k", "1,234" or "57 points" as a number, or null when there is none. */
  function parseCount(text) {
    var match = /(-?[\d.,]+)\s*([km])?/i.exec(text || '');
    if (!match) return null;
    var n = parseFloat(match[1].replace(/,/g, ''));
    if (isNaN(n)) return null;
    if (match[2]) n *= (match[2].toLowerCase() === 'k') ? 1000 : 1000000;
    return Math.round(n);
  }

  function httpsOnly(url) {
    return (typeof url === 'string' && /^https:\/\//i.test(url)) ? url : '';
  }

  function loadJson(store, key) {
    try {
      var raw = store.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveJson(store, key, value) {
    try {
      store.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  /** fetch() that gives up after `ms`, so a request that never answers cannot leave a page waiting. */
  function timedFetch(address, options, ms) {
    var stop = null;
    try { stop = new AbortController(); } catch (e) { stop = null; }
    if (!stop) return fetch(address, options);
    options.signal = stop.signal;
    var timer = setTimeout(function () { stop.abort(); }, ms);
    return fetch(address, options).then(function (response) {
      clearTimeout(timer);
      keepForSample(address, options, response);    // see "a sample of this page"
      return response;
    }, function (error) {
      clearTimeout(timer);
      throw error;
    });
  }

  /** The same promise, but it fails after `ms` if nothing has come of it: for an answer that starts to arrive and then stops. */
  function within(ms, promise) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error('no whole answer after ' + Math.round(ms / 1000) + ' s')); }, ms);
      promise.then(function (value) { clearTimeout(timer); resolve(value); }, function (error) { clearTimeout(timer); reject(error); });
    });
  }

  /** A short message at the bottom of the screen that goes away by itself. */
  var toastTimer = 0;
  function toast(text) {
    if (!doc.body) return;
    var box = doc.getElementById('ember-toast');
    if (!box) {
      box = el('div');
      box.id = 'ember-toast';
      doc.body.appendChild(box);
    }
    box.textContent = text;
    box.classList.add('ember-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.classList.remove('ember-show'); }, 3200);
  }

  /**
   * "Updated to 1.22: ..." The small note after an update, shown once for each
   * version on the first page that is actually on screen. It is in nobody's way: it
   * takes no touches except a tap on itself, which puts it away, and it leaves by
   * itself after a few seconds. Its button opens the list of every version.
   */
  var NEWS_SHOW_MS = 9000;
  function announce() {
    if (!newsDue || !doc.body || HOME_PATH === WORKER_PATH) return;
    if (doc.visibilityState && doc.visibilityState !== 'visible') {
      // A page loaded behind the others: it waits until it is the one you look at.
      var later = function () {
        if (doc.visibilityState !== 'visible') return;
        doc.removeEventListener('visibilitychange', later);
        announce();
      };
      doc.addEventListener('visibilitychange', later);
      return;
    }
    newsDue = false;
    try {
      // (Another page may have shown it in the meantime.)
      if (localStorage.getItem(NEWS_KEY) === NEWS_NAME) return;
      localStorage.setItem(NEWS_KEY, NEWS_NAME);
    } catch (e) { return; }
    var note = el('div');
    note.id = 'ember-news';
    note.setAttribute('role', 'status');
    note.appendChild(el('span', 'ember-news-version', 'Updated to ' + NEWS_NAME));
    note.appendChild(el('span', 'ember-news-words', WHATS_NEW[1]));
    var timer = 0;
    function away() {
      clearTimeout(timer);
      note.classList.remove('ember-show');
      setTimeout(function () { note.remove(); }, 300);
    }
    if (window.EmberNative) {
      // The whole list is a screen of the app's own (Settings > What changed).
      var all = el('button', 'ember-news-all', 'See every version');
      all.type = 'button';
      all.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        tellApp({ t: 'news' });
        away();
      });
      note.appendChild(all);
    }
    note.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      away();
    });
    doc.body.appendChild(note);
    void note.offsetWidth;                  // drawn first where it starts from, so that it glides in
    note.classList.add('ember-show');
    timer = setTimeout(away, NEWS_SHOW_MS);
  }

  // ------------------------------------ what you did a moment ago, remembered

  // Going back to a feed shows the copy of the page the phone kept, which was made
  // before you voted or saved. This short list (kept on the phone, half an hour at
  // most) lets those posts still show what you did. For each post or comment:
  //
  //   v  your vote      s  whether you saved it
  //   and for a comment in a list (the inbox, a profile):
  //   r  you opened it, so it is not new any more
  //   b  its words since you edited it      x  you deleted it
  var MINE_KEY = 'ember-mine';
  var MINE_MAX_AGE = 30 * 60 * 1000;
  var MINE_MAX = 300;
  var recalled = null;

  function remember(fullname, field, value) {
    if (!fullname) return;
    try {
      var all = loadJson(localStorage, MINE_KEY) || {};
      var now = Date.now();
      var entry = all[fullname] || {};
      entry[field] = value;
      entry.t = now;
      all[fullname] = entry;
      var keys = Object.keys(all);
      for (var i = 0; i < keys.length; i++) {
        if (now - all[keys[i]].t > MINE_MAX_AGE) delete all[keys[i]];
      }
      keys = Object.keys(all);
      if (keys.length > MINE_MAX) {
        keys.sort(function (a, b) { return all[a].t - all[b].t; });
        for (i = 0; i < keys.length - MINE_MAX; i++) delete all[keys[i]];
      }
      saveJson(localStorage, MINE_KEY, all);
      recalled = all;
    } catch (e) { /* storage is switched off: nothing to remember */ }
  }

  function recall(fullname) {
    if (!fullname) return null;
    if (!recalled) {
      try { recalled = loadJson(localStorage, MINE_KEY) || {}; } catch (e) { recalled = {}; }
    }
    var entry = recalled[fullname];
    return (entry && Date.now() - entry.t <= MINE_MAX_AGE) ? entry : null;
  }

  // -------------------------------------------- when Reddit says slow down

  var SLOW_KEY = 'ember-slow';
  var SLOW_MS = 10 * 60 * 1000;

  /** Reddit answered "too many requests". Tell the app, and stop loading by ourselves. */
  function noteSlow() {
    tellApp({ t: 'slow' });
    try { localStorage.setItem(SLOW_KEY, String(Date.now())); } catch (e) { /* ignore */ }
  }

  /** This very page is Reddit's "too many requests" page: other feeds should hold off too. */
  function noteIfRefused() {
    try {
      var entries = performance.getEntriesByType('navigation');
      if (entries.length && entries[0].responseStatus === 429) {
        localStorage.setItem(SLOW_KEY, String(Date.now()));
      }
    } catch (e) { /* ignore */ }
  }

  function slowedDown() {
    try {
      var at = parseInt(localStorage.getItem(SLOW_KEY), 10) || 0;
      return at > 0 && Date.now() >= at && Date.now() - at < SLOW_MS;
    } catch (e) {
      return false;
    }
  }

  // ------------------------------------------------- what kind of post is it

  var IMAGE_PATH = /\.(jpe?g|png|webp|gif)$/i;
  var CLIP_PATH = /\.(gifv|mp4|webm)$/i;
  var YOUTUBE_HOST = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/;
  var VIDEO_HOST = /(^|\.)(twitch\.tv|vimeo\.com|dailymotion\.com|gfycat\.com|tiktok\.com|kick\.com|rumble\.com|medal\.tv)$/;
  var REDDIT_HOST = /(^|\.)(reddit\.com|redd\.it)$/;
  // Other sites whose pictures and videos the app's viewer can show. The app holds
  // the real list, one small piece per site, and does the finding; this only says
  // which posts are worth handing to it. A link it turns out not to know (a
  // person's page on one of these sites, say) is passed on to the browser.
  var HOSTED_HOST = /(^|\.)(redgifs\.com|imgur\.com|streamable\.com|giphy\.com|gph\.is|tenor\.com)$/;

  var LABELS = {
    text: 'Text', image: 'Image', gallery: 'Gallery', link: 'Link',
    rvideo: 'Video', youtube: 'Video', video: 'Video', clip: 'Video', hosted: 'Video'
  };

  /** The label for a post kept on another site, from what its address says it is. */
  function hostedLabel(info) {
    var u = parseUrl(info.url);
    var host = u ? u.hostname.toLowerCase() : '';
    var path = u ? u.pathname : '';
    if (/(^|\.)(giphy\.com|gph\.is|tenor\.com)$/.test(host)) return 'GIF';
    if (/(^|\.)imgur\.com$/.test(host) && !CLIP_PATH.test(path)) return /^\/(a|gallery|t)\//.test(path) ? 'Gallery' : 'Image';
    return 'Video';
  }

  /**
   * text    a written post                      opens the post
   * image   a picture or GIF                    opens in the full-screen viewer
   * gallery several pictures                    the viewer, swipe sideways
   * rvideo  a video kept on Reddit (v.redd.it)  the viewer's player, with sound
   * clip    a silent looping clip (imgur gifv)  the viewer's player
   * hosted  a picture, album, GIF or video on   the viewer; the app asks that site
   *         Redgifs, Imgur, Streamable, Giphy   where the file is, once, when you
   *         or Tenor, or a plain video file     open it
   * youtube / video / link                      handed to another app or the browser
   */
  function kindOf(info) {
    if (info.self) return 'text';
    var u = parseUrl(info.url);
    var host = u ? u.hostname.toLowerCase() : '';
    var path = u ? u.pathname : '';
    if (info.gallery || (REDDIT_HOST.test(host) && path.indexOf('/gallery/') === 0)) return 'gallery';
    if (host === 'v.redd.it' || info.domain === 'v.redd.it') return 'rvideo';
    if (YOUTUBE_HOST.test(host)) return 'youtube';
    if (host === 'i.redd.it' || IMAGE_PATH.test(path)) return 'image';
    if (CLIP_PATH.test(path) && /(^|\.)imgur\.com$/.test(host)) return 'clip';
    // (An old link written with http:// to one of those sites is asked for over https.)
    if (u && ((u.protocol === 'https:' && CLIP_PATH.test(path)) || (/^https?:$/.test(u.protocol) && HOSTED_HOST.test(host)))) return 'hosted';
    if (VIDEO_HOST.test(host) || CLIP_PATH.test(path)) return 'video';
    return 'link';
  }

  /**
   * The name of the site a post leads to, for its card: "youtube.com", "imgur.com".
   * Empty for a written post and for anything kept on Reddit itself (its own
   * pictures, galleries and videos, and links to other Reddit posts).
   */
  function siteOf(info) {
    if (info.self) return '';
    var u = parseUrl(info.url);
    var linked = (u && /^https?:$/.test(u.protocol)) ? u.hostname.toLowerCase() : '';
    var site = String(info.domain || linked || '').toLowerCase();
    if (!/^[a-z0-9.-]{3,80}$/.test(site) || site.indexOf('.') < 0) site = linked;
    if (!site || /^self\./.test(site)) return '';
    if (REDDIT_HOST.test(site) || (linked && REDDIT_HOST.test(linked))) return '';
    if (/(^|\.)(reddituploads\.com|redditmedia\.com|redditstatic\.com)$/.test(site)) return '';
    return site.replace(/^(www|m|mobile)\./, '');
  }

  function opensInViewer(kind) {
    return kind === 'image' || kind === 'gallery' || kind === 'rvideo' || kind === 'clip' || kind === 'hosted';
  }

  // -------------------------------------------- reading a post Reddit drew

  var EMOJI_CODE = /:[A-Za-z0-9_+-]*[A-Za-z_][A-Za-z0-9_+-]*:/g;

  /**
   * A post's flair as a list of pieces: words, and the addresses of small emoji
   * pictures. Reddit also keeps the flair as codes such as ":DC1::DC2:"; those are
   * never shown. A flair with nothing left to show gives an empty list.
   */
  function readFlair(label) {
    if (!label) return [];
    var parts = [];
    var words = '';

    function flushWords() {
      var clean = words.replace(EMOJI_CODE, ' ').replace(/\s+/g, ' ');
      if (clean.trim()) parts.push({ text: clean });
      words = '';
    }

    function pictureOf(node) {
      var address = '';
      if (node.tagName === 'IMG') {
        address = node.getAttribute('src') || '';
      } else {
        var match = /url\(\s*['"]?([^'")]+)['"]?\s*\)/i.exec(node.getAttribute('style') || '');
        if (match) address = match[1];
      }
      if (/^\/\//.test(address)) address = 'https:' + address;
      return httpsOnly(address);
    }

    (function walk(node) {
      for (var c = node.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) {
          words += c.nodeValue;
        } else if (c.nodeType === 1) {
          var picture = pictureOf(c);
          if (picture) {
            flushWords();
            parts.push({ img: picture });
          } else if (c.classList.contains('flairemoji')) {
            words += ' ';                               // an emoji with no picture
          } else {
            walk(c);
          }
        }
      }
    })(label);
    flushWords();

    if (!parts.length) {
      words = label.getAttribute('title') || '';
      flushWords();
    }
    if (parts.length) {
      if (parts[0].text) parts[0].text = parts[0].text.replace(/^\s+/, '');
      var last = parts[parts.length - 1];
      if (last.text) last.text = last.text.replace(/\s+$/, '');
    }
    return parts.slice(0, 24);
  }

  /** Your vote as Reddit drew it: 1, -1 or 0. */
  function markupVote(midcol, entry) {
    var places = [midcol, entry];
    for (var i = 0; i < places.length; i++) {
      if (!places[i]) continue;
      if (places[i].classList.contains('likes')) return 1;
      if (places[i].classList.contains('dislikes')) return -1;
    }
    return 0;
  }

  function applyRecalled(info) {
    var mine = recall(info.fullname);
    if (!mine) return;
    if (mine.v === 1 || mine.v === 0 || mine.v === -1) info.vote = mine.v;
    if (mine.s === true || mine.s === false) info.saved = mine.s;
  }

  /**
   * Fills in `info.vote` (yours: 1, 0 or -1), `info.base` (the score without your
   * vote, or null when Reddit is hiding it) and `info.saved`.
   */
  function readMine(info, post, entry, midcol) {
    var vote = markupVote(midcol, entry);
    var base = null;
    var unvoted = midcol && midcol.querySelector('.score.unvoted');
    if (unvoted) {
      // Reddit shows a dot in place of the number while a new post's score is hidden.
      if (/\d/.test(unvoted.textContent)) {
        base = parseCount(unvoted.getAttribute('title'));
        if (base === null) base = parseCount(unvoted.textContent);
      }
    } else {
      var known = parseInt(post.dataset.score, 10);
      if (!isNaN(known)) base = known - vote;
    }
    info.vote = vote;
    info.base = base;
    info.saved = post.classList.contains('saved') || !!entry.querySelector('.link-unsave-button');
    applyRecalled(info);
  }

  /** Details of a post from a normal feed, a profile or the top of a comments page. */
  function readThing(post, entry) {
    var data = post.dataset;
    var titleLink = entry.querySelector('a.title');
    var flair = entry.querySelector('p.title .linkflairlabel');
    var thumb = childWithClass(post, 'thumbnail');
    var thumbImg = thumb && thumb.querySelector('img');
    var expando = entry.querySelector('.expando');
    var permalink = data.permalink || '';
    if (!permalink) {
      var commentsLink = entry.querySelector('a.comments');
      if (commentsLink) permalink = commentsLink.getAttribute('href') || '';
    }
    var info = {
      fullname: data.fullname || '',
      title: titleLink ? titleLink.textContent : '',
      url: data.url || (titleLink ? titleLink.href : ''),
      permalink: permalink,
      subreddit: data.subreddit || '',
      author: data.author || '',
      time: parseInt(data.timestamp, 10) || 0,
      comments: parseInt(data.commentsCount, 10),
      domain: (data.domain || '').toLowerCase(),
      self: post.classList.contains('self') || /^self\./.test(data.domain || ''),
      gallery: data.isGallery === 'true',
      nsfw: data.nsfw === 'true' || post.classList.contains('over18'),
      spoiler: data.spoiler === 'true' || post.classList.contains('spoiler'),
      stickied: post.classList.contains('stickied'),
      flair: readFlair(flair),
      thumb: thumbImg ? thumbImg.src : '',
      // Reddit keeps its own preview either in an attribute or, on a comments page,
      // already drawn inside the (hidden) box.
      cachedHtml: expando
        ? (expando.getAttribute('data-cachedhtml') ||
           (expando.querySelector('img.preview') ? expando.innerHTML : null))
        : null
    };
    readOrigins(info);
    readMine(info, post, entry, childWithClass(post, 'midcol'));
    return info;
  }

  /** Details of a post from Reddit's search results, which are drawn differently. */
  function readSearchResult(result) {
    var titleLink = result.querySelector('a.search-title');
    var commentsLink = result.querySelector('a.search-comments');
    var outLink = result.querySelector('a.search-link');
    var subLink = result.querySelector('a.search-subreddit-link');
    var authorLink = result.querySelector('.search-author a');
    var time = result.querySelector('.search-time time');
    var score = result.querySelector('.search-score');
    var flair = result.querySelector('.linkflairlabel');
    var thumbImg = result.querySelector('.thumbnail img');
    var permalink = (commentsLink || titleLink || {}).href || '';
    var url = outLink ? outLink.href : permalink;
    var parsed = parseUrl(url);
    var info = {
      fullname: result.getAttribute('data-fullname') || '',
      title: titleLink ? titleLink.textContent : '',
      url: url,
      permalink: permalink,
      subreddit: subLink ? subLink.textContent.trim().replace(/^\/?r\//, '') : '',
      author: authorLink ? authorLink.textContent.trim() : '',
      time: time ? Date.parse(time.getAttribute('datetime')) || 0 : 0,
      comments: commentsLink ? parseInt(commentsLink.textContent.replace(/[^0-9]/g, ''), 10) : NaN,
      domain: parsed ? parsed.hostname.toLowerCase() : '',
      self: !outLink,
      gallery: false,
      nsfw: !!result.querySelector('.nsfw-stamp'),
      spoiler: !!result.querySelector('.spoiler-stamp'),
      stickied: false,
      flair: readFlair(flair),
      thumb: thumbImg ? thumbImg.src : '',
      cachedHtml: null,
      // Search results do not say how you voted, so only what was done here is known.
      vote: 0,
      base: score ? parseCount(score.textContent) : null,
      saved: false
    };
    applyRecalled(info);
    return info;
  }

  // ------------------------------------------------------- the same thing

  // Which posts are of the same thing? Worked out from addresses alone, the ones Reddit
  // sent with the posts: nothing is loaded to find out, and nothing is guessed from
  // titles or by comparing pictures. sameThing.at(address) gives what an address leads
  // to a short name, and two addresses are of the same thing when their names are equal:
  //
  //   post:<id>       a post on Reddit, however its address is written
  //   comment:<id>    one comment (a link to it is not a link to the whole post)
  //   pic:<name>      a picture kept on Reddit, the full file or any smaller copy
  //   vid:<name>      a video kept on Reddit
  //   youtube:<id>    and so on for the other sites that number what they hold
  //   at:<address>    anything else: the address itself, tidied
  //
  // A wrong read mark is worse than a missing one, so an address that is not surely the
  // same is given a name of its own. This part uses nothing from the rest of the file:
  // the tests take it out, from here to the note at its end, and try it on a table of
  // addresses (tools/pagetest/v129.js).
  // [the same thing: start]
  var sameThing = (function () {
    // Added to an address to tell a site where a visitor came from, and never to choose
    // the page. These are left out whatever the site...
    var TRACKING = new RegExp('^(?:' + [
      'utm_.+', 'fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'gad_source', 'gad_campaignid', '_ga', '_gl', 'srsltid',
      'msclkid', 'yclid', 'twclid', 'ttclid', 'li_fat_id', 'igshid', 'igsh', 'mibextid', 'epik', 'mc_cid', 'mc_eid', 'mkt_tok',
      '_hsenc', '_hsmi', '__hs.+', 'vero_.+', 'oly_.+', '_openstat', '_branch_.+', 'xtor', 'wprov', 'guccounter', 'guce_referrer',
      'guce_referrer_sig', 'ref_src', 'ref_url', 'ncid', 'cmpid'
    ].join('|') + ')$', 'i');
    // ...and these only on their own site, because on another the same letters could mean
    // something. (Among them the codes that let a friend read an article: same article.)
    var TRACKING_ON = [
      [/(^|\.)reddit\.com$/, /^(share_id|rdt|ref|ref_source)$/i],
      [/(^|\.)(youtube\.com|youtu\.be)$/, /^(si|pp|feature|app|ab_channel)$/i],
      [/(^|\.)spotify\.com$/, /^(si|nd)$/i],
      [/(^|\.)x\.com$/, /^(s|t)$/i],
      [/(^|\.)tiktok\.com$/, /^(_r|_t|is_from_webapp|sender_device|web_id)$/i],
      [/(^|\.)facebook\.com$/, /^(rdid|share_url)$/i],
      [/(^|\.)substack\.com$/, /^(r|showWelcomeOnShare|triedRedirect)$/i],
      [/(^|\.)medium\.com$/, /^(source|sk)$/i],
      [/(^|\.)nytimes\.com$/, /^(smid|smtyp|referringSource|unlocked_article_code)$/i],
      [/(^|\.)(wsj|barrons|marketwatch)\.com$/, /^(st|reflink|mod)$/i],
      [/(^|\.)theatlantic\.com$/, /^gift$/i],
      [/(^|\.)bloomberg\.com$/, /^(accessToken|leadSource|sref|srnd)$/i],
      [/(^|\.)ft\.com$/, /^(shareType|accessToken|segmentId|token)$/i],
      [/(^|\.)washingtonpost\.com$/, /^(pwapi_token|itid|wpisrc|wpmm)$/i],
      [/(^|\.)economist\.com$/, /^giftId$/i],
      [/(^|\.)theguardian\.com$/, /^CMP$/i],
      [/(^|\.)bbc\.(com|co\.uk)$/, /^(at_.+|ns_.+|ocid)$/i],
      [/(^|\.)telegraph\.co\.uk$/, /^WT\.mc_id$/i],
      [/(^|\.)dailymail\.co\.uk$/, /^ito$/i],
      [/(^|\.)cnn\.com$/, /^cid$/i],
      [/(^|\.)reuters\.com$/, /^taid$/i],
      [/(^|\.)msn\.com$/, /^(ocid|cvid|ei|pc)$/i]
    ];

    // Reddit under its many names: www, old, new, np, a language ("de") and so on.
    // (Not support.reddit.com and its like, which are other sites.)
    var REDDIT = /^(?:(?:[a-z]{2}|i|old|new|amp|ssl|pay)\.)?reddit\.com$/;
    var POST = /^\/(?:(?:r|u|user)\/[^\/]+\/)?comments\/([a-z0-9]{2,20})(?:\/[^\/]*(?:\/([a-z0-9]{2,20}))?)?\/?$/i;
    // The page and the sites that show the very same tweet.
    var TWEETS = /^(?:x|twitter|fxtwitter|vxtwitter|fixupx|fixvx|xcancel)\.com$|^nitter\.net$/;
    // Pages on imgur.com that are not a picture, whatever their name looks like. (As in ImgurHost.kt.)
    var IMGUR_PAGES = /^(user|upload|search|signin|register|account|about|rules|privacy|tos|apps|emerald|memegen|vidgif|random|hot|new|top|best|tag|tags|gallery|topics|signout|download|removalrequest|removed|upgrade|arcade)$/i;

    /** What `pattern` finds in `text`, or ''. */
    function pick(pattern, text) {
      var found = pattern.exec(text || '');
      return found ? found[1] : '';
    }

    function named(kind, id) { return id ? kind + ':' + id : ''; }

    /** The site's name without "www.", "m." or "mobile." in front. */
    function bareHost(host) {
      for (var i = 0; i < 2; i++) {
        var less = host.replace(/^(?:www|m|mobile)\./, '');
        if (less === host || less.indexOf('.') < 0) break;
        host = less;
      }
      return host;
    }

    /** The same path written the same way: "%28" is "(", "%c3" is "%C3". What would change its meaning ("%2F") stays. */
    function tidyPath(path) {
      return path.replace(/%[0-9a-f]{2}/gi, function (code) {
        var sign = String.fromCharCode(parseInt(code.slice(1), 16));
        return /[A-Za-z0-9._~!$'()*,:;@-]/.test(sign) ? sign : code.toUpperCase();
      });
    }

    /**
     * The same for a name or a value after the "?", where "+" is a space and more signs
     * mean the same with and without their code. It works on the codes themselves and
     * never on the letters they stand for: some older sites write those in an alphabet
     * of their own, and read as anything else, different words would look alike.
     */
    function tidyWord(word) {
      return word.replace(/\+/g, '%20').replace(/%[0-9a-f]{2}/gi, function (code) {
        var sign = String.fromCharCode(parseInt(code.slice(1), 16));
        return /[A-Za-z0-9._~!$'()*,:;@\/?-]/.test(sign) ? sign : code.toUpperCase();
      }).replace(/[\[\]{}|^`\\=]/g, encodeURIComponent);
    }

    /** What is asked for after the "?", without what is only there to follow visitors, in a fixed order. */
    function tidyQuery(url, host) {
      var own = null;
      TRACKING_ON.forEach(function (one) { if (one[0].test(host)) own = one[1]; });
      var kept = [];
      url.search.slice(1).split('&').forEach(function (part) {
        if (!part) return;
        var cut = part.indexOf('=');
        var name = tidyWord(cut < 0 ? part : part.slice(0, cut));
        if (!TRACKING.test(name) && !(own && own.test(name))) kept.push([name, cut < 0 ? '' : tidyWord(part.slice(cut + 1))]);
      });
      kept.sort(function (a, b) { return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0); });
      return kept.map(function (one) { return one[0] + '=' + one[1]; }).join('&');
    }

    /**
     * What follows "#" is a place on the page ("#comments") and says nothing about which
     * page it is, except where a site uses it to choose the page. That is so when there
     * is nothing else to choose it by; when it is a path or a list of settings
     * ("#/news/12", "#!12", "#code/abc", "#recipe=abc") and not only there to follow
     * visitors; and for shared albums on iCloud, which are told apart by it alone.
     */
    function route(url, host, path, query) {
      var hash = url.hash.replace(/:~:.*$/, '').replace(/^#/, '');      // (":~:text=" marks words on the page)
      if (!hash) return '';
      if (path.replace(/\/+$/, '') === '' && !query) return '#' + hash;
      if (host === 'icloud.com') return '#' + hash;
      if (/[\/!]/.test(hash)) return '#' + hash;
      if (hash.indexOf('=') < 0) return '';
      return hash.split('&').some(function (part) {
        var name = part.split('=')[0];
        return !TRACKING.test(name) && !/^(?:echobox|ref|source|cid|intcid|link)$/i.test(name);
      }) ? '#' + hash : '';
    }

    function onReddit(url, path, inside) {
      var post = POST.exec(path);
      if (post) return post[2] ? 'comment:' + post[2].toLowerCase() : 'post:' + post[1].toLowerCase();
      var id = pick(/^\/(?:r\/[^\/]+\/)?(?:gallery|poll|tb)\/([a-z0-9]{2,20})\/?$/i, path);
      if (id) return 'post:' + id.toLowerCase();
      id = pick(/^\/(?:link\/[a-z0-9]{2,20}\/)?video\/([a-z0-9]{6,40})(?:\/player)?\/?$/i, path);
      if (id) return 'vid:' + id;
      // Reddit's own page around a picture.
      if (/^\/media\/?$/.test(path) && !inside) return at(url.searchParams.get('url'), true);
      return '';
    }

    function onRedditFiles(host, path) {
      if (host === 'redd.it') return named('post', pick(/^\/([a-z0-9]{2,20})\/?$/i, path).toLowerCase());
      if (host === 'v.redd.it' || host === 'packaged-media.redd.it') return named('vid', pick(/^\/([a-z0-9]{6,40})(?:\/|$)/i, path));
      // "abc123.jpg", or with the post's words in front: "some-words-v0-abc123.jpeg".
      if (host === 'i.redd.it' || host === 'preview.redd.it') {
        return named('pic', pick(/^\/(?:[^\/]*-v\d-)?([a-z0-9]{8,40})(?:\.[a-z0-9]{2,5})?$/i, path));
      }
      // Reddit's copy of a picture kept elsewhere.
      if (host === 'external-preview.redd.it') {
        return named('ext', pick(/^\/(?:[^\/]*-v\d-)?([a-z0-9_-]{20,90})(?:\.[a-z0-9]{2,5})?$/i, path));
      }
      return '';
    }

    function onYouTube(url, host, path, inside) {
      if (path === '/attribution_link' && !inside) {
        var to = url.searchParams.get('u');
        return to ? at(to.charAt(0) === '/' ? 'https://youtube.com' + to : to, true) : '';
      }
      var id = host === 'youtu.be' ? pick(/^\/([^\/]+)\/?$/, path)
        : pick(/^\/(?:watch|shorts|live|embed|v|vi|e)\/([^\/]+)(?:\/|$)/, path) ||
          (/^\/watch(?:_popup)?\/?$/.test(path) ? url.searchParams.get('v') : '');
      // (A list of videos and "whatever this channel is showing now" are no video, though their names are as long.)
      if (/^(videoseries|live_stream)/.test(id)) return '';
      // (Some links have their other parts joined on wrongly: "?v=<id>?t=10".)
      return named('youtube', pick(/^([A-Za-z0-9_-]{11})(?:[?&].*)?$/, id));
    }

    function onImgur(host, path) {
      if (host !== 'imgur.com' && host !== 'i.imgur.com') return '';     // (i.stack.imgur.com and api.imgur.com are something else)
      var file = pick(/^\/(?:[^\/]+\/)*([a-z0-9]{5,10}(?:_d)?)\.(?:jpe?g|png|webp|gifv?|mp4|webm)$/i, path);
      if (file) {
        file = file.replace(/_d$/, '');
        // An id has 5 or 7 letters. One more at the end asks for a smaller copy.
        if (file.length === 6 || file.length === 8) file = file.replace(/[sbtmlh]$/, '');
        return 'imgur:' + file;
      }
      // "some-words-<id>": the id is what follows the last dash.
      var id = pick(/^\/(?:a|gallery|t\/[^\/]+|r\/[^\/]+)\/(?:[^\/]*-)?([a-z0-9]{5,10})\/?$/i, path) || pick(/^\/([a-z0-9]{5,10})\/?$/i, path);
      return IMGUR_PAGES.test(id) ? '' : named('imgur', id);
    }

    function onGiphy(host, path) {
      if (/^(?:media\d*|i)\.giphy\.com$/.test(host)) {
        return named('giphy', pick(/^\/media\/(?:[^\/]+\/)?([A-Za-z0-9]{8,40})\/[^\/]+$/, path) || pick(/^\/([A-Za-z0-9]{8,40})\.(?:gif|mp4|webp)$/i, path));
      }
      if (host !== 'giphy.com') return '';
      return named('giphy', pick(/^\/(?:gifs|stickers|clips|embed)\/(?:[^\/]*-)?([A-Za-z0-9]{8,40})(?:\/|$)/, path));
    }

    function onRedgifs(host, path) {
      var name = pick(/^\/(?:watch|ifr)\/([a-z]{6,80})\/?$/i, path) || pick(/^\/i\/([a-z]{6,80})(?:\.|\/?$)/i, path) ||
        // One of its files: "SomeHappyClip-mobile.mp4".
        (host !== 'redgifs.com' && host !== 'api.redgifs.com' ? pick(/^\/([a-z]{6,80})(?:-[a-z0-9]+)*\.[a-z0-9]{2,5}$/i, path) : '');
      return named('redgifs', name.toLowerCase());
    }

    function onTenor(host, path) {
      if (host === 'tenor.com') return named('tenor', pick(/^\/(?:[a-z]{2}(?:-[A-Za-z]{2})?\/)?view\/(?:[^\/]*-)?(\d{4,25})\/?$/, path));
      // A file's name is a code of 16 letters, of which the last five say which size it is.
      if (/^(?:media\d*|c)\.tenor\.com$/.test(host)) return named('tenor-file', pick(/^\/(?:m\/)?([A-Za-z0-9_-]{11})[A-Za-z0-9_-]{5}\/[^\/]+$/, path));
      return '';
    }

    /** What an address leads to, or '' when it is no address of a page or a file. `inside`: it was found inside another. */
    function at(address, inside) {
      var url;
      if (!address || typeof address !== 'string') return '';
      // (Reddit writes the addresses of its own pages without the site.)
      try { url = new URL(address, 'https://old.reddit.com/'); } catch (e) { return ''; }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
      var host = bareHost(url.hostname.replace(/\.$/, ''));
      var path = tidyPath(url.pathname);
      var name = '';

      if (host === 'out.reddit.com') {
        // Reddit's own way round for counting taps on a link.
        if (!inside) name = at(url.searchParams.get('url'), true);
      } else if (REDDIT.test(host)) {
        host = 'reddit.com';
        name = onReddit(url, path, inside);
        // The names of subreddits and people have no capitals of their own, and "/u/" is "/user/".
        path = path.replace(/^\/(r|u|user)\/([^\/]+)/i, function (all, kind, who) {
          return '/' + (kind.toLowerCase() === 'r' ? 'r' : 'user') + '/' + who.toLowerCase();
        });
      } else if (/(^|\.)redd\.it$/.test(host)) {
        name = onRedditFiles(host, path);
      } else if (/^(?:(?:music|gaming)\.)?youtube\.com$|^youtu\.be$|^youtube-nocookie\.com$/.test(host)) {
        name = onYouTube(url, host, path, inside);
      } else if (/(^|\.)redgifs\.com$/.test(host)) {
        name = onRedgifs(host, path);
      } else if (/(^|\.)imgur\.com$/.test(host)) {
        name = onImgur(host, path);
      } else if (/(^|\.)giphy\.com$/.test(host)) {
        name = onGiphy(host, path);
      } else if (host === 'streamable.com') {
        name = named('streamable', pick(/^\/(?:[eos]\/)?([a-z0-9]{3,12})\/?$/i, path).toLowerCase());
      } else if (/(^|\.)tenor\.com$/.test(host)) {
        name = onTenor(host, path);
      } else if (TWEETS.test(host)) {
        name = named('tweet', pick(/^\/(?:i\/web|[A-Za-z0-9_]{1,20})\/status(?:es)?\/(\d{5,25})(?:\/|$)/, path));
        if (host === 'twitter.com') host = 'x.com';
      } else if (host === 'instagram.com') {
        name = named('instagram', pick(/^\/(?:[^\/]+\/)?(?:p|reels?|tv)\/([A-Za-z0-9_-]{8,40})(?:\/|$)/, path));
      } else if (host === 'tiktok.com') {
        name = named('tiktok', pick(/^\/@[^\/]*\/(?:video|photo)\/(\d{8,25})(?:\/|$)/, path) || pick(/^\/v\/(\d{8,25})(?:\.html)?\/?$/, path));
      } else if (host === 'threads.net' || host === 'threads.com') {
        name = named('threads', pick(/^\/(?:@[^\/]+\/post|t)\/([A-Za-z0-9_-]{8,40})(?:\/|$)/, path));
        host = 'threads.com';
      } else if (host === 'open.spotify.com') {
        var song = /^\/(?:intl-[a-z-]+\/)?(?:embed\/)?(track|album|artist|playlist|episode|show)\/([A-Za-z0-9]{22})\/?$/.exec(path);
        if (song) name = 'spotify:' + song[1] + ':' + song[2];
      } else {
        // Wikipedia for phones, and the BBC's two names for its news.
        host = host.replace(/^([a-z-]+)\.m\.((?:wikipedia|wiktionary|wikiquote|wikisource|wikinews|wikibooks|wikivoyage|wikimedia)\.org)$/, '$1.$2');
        if (host === 'bbc.co.uk' && /^\/(news|sport)(\/|$)/.test(path)) host = 'bbc.com';
      }
      if (name) return name;

      var query = tidyQuery(url, host);
      return 'at:' + host + (url.port ? ':' + url.port : '') + path.replace(/\/+$/, '') + (query ? '?' + query : '') + route(url, host, path, query);
    }

    return { at: function (address) { return at(address, false); } };
  })();
  // [the same thing: end]

  // -------------------------------------------------- what you have opened

  // A post you have opened has a dimmed title, and so has every other post of the same
  // thing: its pictures or video in the viewer, its link, or its comments. (Scrolling
  // past, voting, saving and press and hold do not count.)
  //
  // The app keeps the list of what was opened, for good and for each account (ReadList.kt).
  // That list is the only thing that says what is read: every title is checked against it
  // as it is drawn, whether the post comes from Reddit or from a saved copy, and nothing
  // about it is ever saved with a post.
  //
  // It can be of any length, so a page is never given it. A page asks about the posts it
  // has just drawn, all of them in one question, and the app answers on the spot
  // (window.EmberReads): before the phone shows anything of them, so that no title is
  // ever seen unread first. What the app said is remembered for as long as the page is
  // open. The app calls addRead() on the pages that are open when something is opened,
  // and askReadAgain() when it has another list: an emptied one, or another account's.
  //
  // The list holds marks, not names or addresses: see markOf. Everything a post is known
  // by goes on it when that post is opened (marksOf), and a post looks read when anything
  // it is known by is there. Reddit's own scripts can see that there is something to ask,
  // but the app answers only to a key, which it gives to this script alone.

  var READ_MARK = /^[0-9a-z]{1,7}-[0-9a-z]{1,7}$/;
  var READ_ASK = 500;                  // marks in one question
  var readApp = null;                  // the app's side of the question
  var readKey = '';
  var readKnown = new Map();           // mark -> is it on the list, as the app last said
  var readWaiting = [];                // cards drawn since the last question

  /** A name (see "the same thing") as a pair of numbers, from which it cannot be read back. */
  function markOf(name) {
    var a = 0xdeadbeef;
    var b = 0x41c6ce57;
    for (var i = 0; i < name.length; i++) {
      var letter = name.charCodeAt(i);
      a = Math.imul(a ^ letter, 2654435761);
      b = Math.imul(b ^ letter, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
  }

  /** The names a post is known by: itself first, then what it was copied from and what it holds. */
  function thingsOf(info) {
    var names = [];
    function add(name) { if (name && names.indexOf(name) < 0) names.push(name); }
    var own = sameThing.at(info.permalink);
    if (/^post:/.test(own)) add(own);
    else if (/^t3_[a-z0-9]{2,20}$/.test(info.fullname || '')) add('post:' + info.fullname.slice(3));
    (info.from || []).forEach(function (id) { add('post:' + id); });
    // The pictures of a gallery: the same thing only as exactly the same pictures. A
    // gallery of one is that picture.
    var pics = info.pics || [];
    if (pics.length) add(pics.length === 1 ? 'pic:' + pics[0] : 'gallery:' + pics.slice().sort().join(' '));
    // (A written post's address is its own, so it is the same thing only as itself.)
    add(sameThing.at(info.url));
    return names;
  }

  var marksKnown = new WeakMap();      // a post's details -> its marks, worked out once

  function marksOf(info) {
    var marks = marksKnown.get(info);
    if (!marks) marksKnown.set(info, marks = thingsOf(info).map(markOf));
    return marks;
  }

  /** Asks the app about everything these posts are known by that it has not been asked yet. */
  function askRead(infos) {
    if (!readKey || !readApp) return;
    var marks = [];
    var asking = new Set();
    infos.forEach(function (info) {
      marksOf(info).forEach(function (mark) {
        if (readKnown.has(mark) || asking.has(mark)) return;
        asking.add(mark);
        marks.push(mark);
      });
    });
    for (var i = 0; i < marks.length; i += READ_ASK) {
      var some = marks.slice(i, i + READ_ASK);
      var said = '';
      try { said = String(readApp.ask(readKey, some.join(' '))); } catch (e) { /* asked again with the next drawing */ }
      if (said.length !== some.length) return;
      for (var j = 0; j < some.length; j++) {
        // (A "?": the app cannot say just now. It is asked again, and tells the page when it can.)
        if (said.charAt(j) !== '?') readKnown.set(some[j], said.charAt(j) === '1');
      }
    }
  }

  function isRead(info) {
    return marksOf(info).some(function (mark) { return readKnown.get(mark) === true; });
  }

  /**
   * Dims the title of a card, or does not: together with all the others that are drawn in
   * the same go, when that is done or at the latest just before the phone shows them.
   */
  function showRead(card, info) {
    if (!readWaiting.length) Promise.resolve().then(showWaitingRead);
    readWaiting.push({ card: card, info: info });
  }

  function showWaitingRead() {
    if (!readWaiting.length) return;
    var drawn = readWaiting;
    readWaiting = [];
    askRead(drawn.map(function (one) { return one.info; }));
    drawn.forEach(function (one) {
      // (At the top of its own screen a post never looks read.)
      one.card.classList.toggle('ember-read', !one.card.classList.contains('ember-top-card') && isRead(one.info));
      settleRead(one.card, one.info);
    });
  }

  function showAllRead() {
    var cards = doc.querySelectorAll('.ember-card');
    for (var i = 0; i < cards.length; i++) {
      var info = cardInfo.get(cards[i]);
      if (info) showRead(cards[i], info);
    }
    showWaitingRead();
  }

  /** The app's key for asking: with the page, or a moment later where the WebView is an old one. */
  function setReadKey(key) {
    if (typeof key !== 'string' || !key) return;
    var late = !readKey;
    readKey = key;
    showAllRead();
    // (What was drawn before there was anyone to ask could not be left out yet.)
    if (late) applyHideRead(namesFromBefore());
  }

  /** Something was opened, here or on another page of the app: marks with a space between them. */
  function addRead(text) {
    String(text || '').split(' ').forEach(function (mark) { if (READ_MARK.test(mark)) readKnown.set(mark, true); });
    showAllRead();
  }

  /** The app has another list: nothing it said before counts. What is no longer on it comes back to the feed. */
  function askReadAgain() {
    readKnown.clear();
    showAllRead();
    bringBackUnread();
  }

  /** You opened something: it shows at once, here, and the app puts it on the list. */
  function noteMarks(marks) {
    if (!marks.length) return;
    addRead(marks.join(' '));
    tellApp({ t: 'opened', marks: marks });
  }

  /** You opened a post's pictures, its video or its link. */
  function noteOpened(info) {
    noteMarks(marksOf(info));
  }

  /**
   * You opened an address in something people wrote. (A post is noted here too, although
   * its own screen will do that again: a link to a gallery or a poll opens on new Reddit,
   * where nothing does.)
   */
  function noteAddress(address) {
    var name = sameThing.at(address);
    if (name && !/^(?:comment:|at:reddit\.com(?:[\/?#]|$))/.test(name)) noteMarks([markOf(name)]);
  }

  /** What Reddit's data says about where a post comes from and which pictures it holds. True when that is news. */
  function learnOrigins(info, p) {
    var parents = (Array.isArray(p.crosspost_parent_list) ? p.crosspost_parent_list : []).slice(0, 4);
    var from = [p.crosspost_parent].concat(parents.map(function (one) { return one && one.name; }))
      .filter(function (name, i, all) { return typeof name === 'string' && /^t3_[a-z0-9]{2,20}$/.test(name) && all.indexOf(name) === i; })
      .map(function (name) { return name.slice(3); });
    var held = parents[0] || p;
    var pics = ((held.gallery_data && held.gallery_data.items) || [])
      .map(function (one) { return one && one.media_id; })
      .filter(function (id) { return typeof id === 'string' && /^[A-Za-z0-9]{8,40}$/.test(id); });
    var before = JSON.stringify([info.from, info.pics]);
    if (from.length) info.from = from;
    if (pics.length) info.pics = pics;
    if (JSON.stringify([info.from, info.pics]) === before) return false;
    marksKnown.delete(info);
    return true;
  }

  /**
   * The same from the piece of its page that Reddit keeps with a post in a feed: the
   * post it was crossposted from, and the pictures of a gallery. Only where it is
   * plain: one post named, or two pictures and more. (One picture could be the first
   * of a gallery whose others are not in that piece.)
   */
  function readOrigins(info) {
    var html = info.cachedHtml || '';
    var crossed = /crosspost/i.test(html);
    if (!crossed && !(info.gallery && html.indexOf('redd.it/') >= 0)) return;
    var page = new DOMParser().parseFromString(html, 'text/html');

    function named(selector, key, kind) {
      var found = [];
      var nodes = page.querySelectorAll(selector);
      for (var i = 0; i < nodes.length && found.length < 60; i++) {
        if (nodes[i].closest('.md')) continue;                // (something people wrote)
        var name = sameThing.at(nodes[i].getAttribute(key));
        if (name.indexOf(kind) === 0 && found.indexOf(name.slice(kind.length)) < 0) found.push(name.slice(kind.length));
      }
      return found;
    }

    if (crossed) {
      var from = named('[class*="crosspost"] a[href], a[class*="crosspost"][href]', 'href', 'post:');
      if (from.length === 1) info.from = from;
    } else {
      var pics = named('img[src]', 'src', 'pic:');
      if (pics.length > 1) info.pics = pics;
    }
  }

  try {
    // (Both taken before any script of Reddit's runs, and the key off the page at once.)
    if (window.EmberReads) readApp = window.EmberReads;
    if (typeof window.__emberReadKey === 'string') readKey = window.__emberReadKey;
    delete window.__emberReadKey;
  } catch (e) { /* nothing looks read on this page until something is opened */ }

  // --------------------------------------------------------- drawing a card

  var cardInfo = new WeakMap();

  // The same post can be on screen twice: as a card in the feed and at the top of
  // its own screen. Both are drawn from one set of details, and each part that can
  // change (the arrows, the score, the bookmark, the comment count) signs up here
  // to be redrawn when those details change.
  var infoViews = new WeakMap();

  function onInfoChange(info, node, redraw) {
    var list = infoViews.get(info);
    if (!list) infoViews.set(info, list = []);
    list.push({ node: node, redraw: redraw });
  }

  function infoChanged(info) {
    var list = infoViews.get(info);
    for (var i = 0; list && i < list.length; i++) {
      try { list[i].redraw(); } catch (e) { /* that part has gone */ }
    }
  }

  // The same comment can be on screen twice too: as a card in the inbox or on a
  // profile, and in the conversation opened from it. Each drawing of a comment says
  // here how it can be brought up to date, and what is done to one is done to the others.

  /** Notes on `node`, one drawing of the comment `name`, how to change it: its votes and save (`info`), its words, and taking it away. */
  function twin(node, name, info, words, gone) {
    node.setAttribute('data-comment', name);
    node.emberTwin = { info: info, words: words, gone: gone };
  }

  /** Runs `change` on every other drawing of the comment that `info` belongs to. */
  function eachTwin(info, change) {
    if (!info || !/^t1_[a-z0-9]+$/.test(info.fullname || '')) return;
    var all = doc.querySelectorAll('[data-comment="' + info.fullname + '"]');
    for (var i = 0; i < all.length; i++) {
      var other = all[i].emberTwin;
      if (!other || other.info === info) continue;
      try { change(other); } catch (e) { /* that drawing stays as it was */ }
    }
  }

  /** Your vote or your save changed: every place that shows it follows. */
  function mineChanged(info) {
    infoChanged(info);
    eachTwin(info, function (other) {
      other.info.vote = info.vote;
      other.info.saved = info.saved;
      infoChanged(other.info);
    });
  }

  /** Forgets the parts inside `container`, which is about to be thrown away. */
  function dropInfoViews(info, container) {
    var list = info && infoViews.get(info);
    if (!list) return;
    for (var i = list.length - 1; i >= 0; i--) {
      if (container.contains(list[i].node)) list.splice(i, 1);
    }
  }

  function drawFlair(parts) {
    var tag = el('span', 'ember-tag ember-flair');
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].img) {
        var picture = el('img', 'ember-emoji');
        picture.alt = '';
        picture.decoding = 'async';
        // An emoji that will not load is dropped; a flair left empty is dropped too.
        picture.addEventListener('error', function () {
          var parent = this.parentNode;
          if (!parent) return;
          parent.removeChild(this);
          if (!parent.firstChild) parent.remove();
        });
        picture.src = parts[i].img;
        tag.appendChild(picture);
      } else if (parts[i].text) {
        tag.appendChild(doc.createTextNode(parts[i].text));
      }
    }
    return tag.firstChild ? tag : null;
  }

  var USER_NAME = /^[A-Za-z0-9_-]{2,24}$/;

  /** Someone's name. A tap on it opens their profile, unless the account is gone. */
  function authorNode(name, className) {
    if (!USER_NAME.test(name)) return el('span', className, name);
    var link = el('a', className, name);
    link.href = '/user/' + name + '/';
    return link;
  }

  /**
   * Draws the card inside `host`: the post as Reddit sent it, or an empty box for a
   * post that came from a later page. `body` is a written post's own text.
   */
  function drawCard(host, info, body) {
    info.kind = kindOf(info);
    cardInfo.set(host, info);
    showRead(host, info);
    host.setAttribute('data-kind', info.kind);
    // What a post kept on another site holds, so its thumbnail can carry the same
    // sign as Reddit's own videos and galleries (see ember.css).
    if (info.kind === 'hosted') host.setAttribute('data-holds', hostedLabel(info).toLowerCase());
    else host.removeAttribute('data-holds');

    // Top line: where it was posted, by whom, how long ago.
    var top = part('div', 'ember-top');
    if (info.subreddit) {
      var sub = el('a', 'ember-sub', 'r/' + info.subreddit);
      sub.href = '/r/' + info.subreddit + '/';
      top.appendChild(sub);
    }
    if (info.author) top.appendChild(authorNode(info.author, 'ember-by'));
    if (info.stickied) top.appendChild(el('span', 'ember-pin', 'pinned'));
    top.appendChild(el('span', 'ember-time', shortAge(info.time)));
    var kindWord = info.kind === 'hosted' ? hostedLabel(info) : LABELS[info.kind];
    // (What the post is, for the compact layout, which has it at the end of this line.)
    top.appendChild(el('span', 'ember-kind', kindWord));

    // Title and labels on the left, thumbnail on the right.
    var main = part('div', 'ember-main');
    var text = el('div', 'ember-text');
    var title = el('a', 'ember-title', info.title);
    // The title's link is the post's plain address, however Reddit wrote it (search
    // results add things to it).
    var post = postTarget(info.permalink);
    var where = post ? post.path : (info.permalink || info.url || '');
    title.href = /^(https?:\/\/|\/)/i.test(where) ? where : '#';
    text.appendChild(title);

    var labels = el('div', 'ember-labels');
    labels.appendChild(el('span', 'ember-label', kindWord));
    // Every post that leads away from Reddit says where to, right beside what it is.
    var site = siteOf(info);
    if (site) labels.appendChild(el('span', 'ember-domain', site));
    if (info.nsfw) labels.appendChild(el('span', 'ember-tag ember-nsfw', 'NSFW'));
    if (info.spoiler) labels.appendChild(el('span', 'ember-tag ember-spoiler', 'Spoiler'));
    var flair = (info.flair && info.flair.length) ? drawFlair(info.flair) : null;
    if (flair) labels.appendChild(flair);
    text.appendChild(labels);
    main.appendChild(text);

    // Every post except a written one gets a square to tap, picture or not.
    if (info.thumb || info.kind !== 'text') {
      var thumb = el('div', 'ember-thumb');
      thumb.setAttribute('role', 'button');
      if (info.thumb) {
        var img = el('img');
        img.loading = 'lazy';
        img.decoding = 'async';
        img.alt = '';
        img.src = info.thumb;
        thumb.appendChild(img);
        // Blurred by the stylesheet: a spoiler always, an NSFW post only while "Blur
        // NSFW thumbnails" is switched on in Settings. A tap opens the picture or
        // video in the viewer, unblurred; the thumbnail itself stays as it is.
        if (info.nsfw) thumb.setAttribute('data-nsfw', '1');
        if (info.spoiler) thumb.setAttribute('data-spoiler', '1');
      } else {
        thumb.classList.add('ember-blank');
      }
      main.appendChild(thumb);
    }

    // One row: upvote, score, downvote, comments ... save, share.
    var actions = part('div', 'ember-actions');
    actions.appendChild(voteBox(info, true, null));
    var comments = el('a', 'ember-comments', shortCount(info.comments));
    comments.href = title.href;
    onInfoChange(info, comments, function () { comments.textContent = shortCount(info.comments); });
    actions.appendChild(comments);
    actions.appendChild(el('span', 'ember-gap'));
    if (info.fullname) actions.appendChild(saveButton(info, 'post'));
    var share = el('button', 'ember-share');
    share.type = 'button';
    share.setAttribute('aria-label', 'Share');
    actions.appendChild(share);

    host.insertBefore(top, host.firstChild);
    host.insertBefore(main, top.nextSibling);
    if (body) {
      body.classList.add('ember-part', 'ember-body');
      host.insertBefore(body, main.nextSibling);
    }
    host.insertBefore(actions, (body || main).nextSibling);
    // Only now hide what Reddit drew, so a post that failed half-way stays readable.
    host.classList.add('ember-card');
    // Only the cards of a feed follow the feed layout chosen in Settings.
    // (Not Reddit's ads on its own pages: those are drawn like the rest but stay hidden.)
    if (!host.classList.contains('ember-top-card') && !host.classList.contains('promoted') && !host.classList.contains('promotedlink')) {
      host.classList.add('ember-feed-card');
      host.classList.toggle('ember-bare', !main.querySelector('.ember-thumb'));
      watchArrivals(host);
    }
  }

  // ---- what happens once to a post in a feed as it comes into view (Touches.own)
  // Only the themes in ARRIVALS watch for it. Nothing on the page is changed but for the
  // moment it takes, and nothing else on it moves.

  function watchArrivals(card) {
    if (!ARRIVALS[touched.own] || !window.IntersectionObserver) return;
    if (!arrivals) {
      arrivals = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          arrivals.unobserve(entry.target);
          if (arrived.has(entry.target)) return;
          arrived.add(entry.target);
          // (When a fling brings in a great many at once, the rest just stand there.)
          if (ARRIVALS[touched.own] && arriving < 8) ARRIVALS[touched.own](entry.target);
        });
      });
    }
    var cards = card ? [card] : doc.querySelectorAll('.ember-feed-card');
    for (var i = 0; i < cards.length; i++) if (!arrived.has(cards[i])) arrivals.observe(cards[i]);
  }

  /**
   * "code": the title arrives as signs and settles into its words from the left, in half a
   * second. The title itself stays where it is, unseen for that long, so no line on the
   * page shifts and a tap or a screen reader finds the words at once.
   */
  function arriveAsCode(card) {
    var title = card.querySelector('.ember-title');
    var words = title && title.textContent;
    if (!words || !title.parentNode) return;
    var signs = '0123456789+=<>|:*^-ZTX';
    var cover = el('div', 'ember-code'), left = el('span', 'ember-code-done'), right = el('span');
    cover.setAttribute('aria-hidden', 'true');
    cover.appendChild(left);
    cover.appendChild(right);
    cover.style.top = title.offsetTop + 'px';
    cover.style.height = Math.ceil(title.getBoundingClientRect().height) + 'px';
    var step = 0, last = 12;
    function draw() {
      var done = Math.floor(words.length * step / last), rest = '';
      for (var i = done; i < words.length; i++) rest += words.charAt(i) === ' ' ? ' ' : signs.charAt(Math.floor(Math.random() * signs.length));
      left.textContent = words.slice(0, done);
      right.textContent = rest;
    }
    draw();
    title.classList.add('ember-coded');
    title.parentNode.appendChild(cover);
    arriving++;
    var timer = setInterval(function () {
      if (++step < last) { draw(); return; }
      clearInterval(timer);
      arriving--;
      title.classList.remove('ember-coded');
      cover.remove();
    }, 42);
  }

  /** "numbers": the digits of the score and of the comments wander about and come to rest. */
  function arriveRestless(card) {
    var places = card.querySelectorAll('.ember-score, .ember-comments');
    Array.prototype.forEach.call(places, function (place) {
      var was = place.textContent;
      if (!/^[0-9.]+[km]?$/i.test(was)) return;
      place.textContent = '';
      for (var i = 0; i < was.length; i++) {
        var digit = el('span', 'ember-digit', was.charAt(i));
        digit.style.setProperty('--x', (Math.random() * 5 - 2.5).toFixed(1) + 'px');
        digit.style.setProperty('--y', (Math.random() * 10 - 5).toFixed(1) + 'px');
        digit.style.setProperty('--s', (0.8 + Math.random() * 0.8).toFixed(2));
        place.appendChild(digit);
      }
      // (Unless a vote has written a new number there in the meantime.)
      setTimeout(function () { if (place.querySelector('.ember-digit')) place.textContent = was; }, 1900);
    });
  }

  // ---- more that one theme has and no other (Touches.own)

  /** A number that is always the same for the same words, and far apart for words nearly alike. */
  function spread(words) {
    var n = 7;
    for (var i = 0; i < words.length; i++) n = (n * 31 + words.charCodeAt(i)) % 999983;
    return n;
  }

  /** A few fixed shapes, drawn from text that is written here and nowhere else. */
  function drawn(className, inside) {
    var node = el('span', className);
    node.setAttribute('aria-hidden', 'true');
    node.innerHTML = inside;
    return node;
  }

  /** "circuit": a light runs once round the post or comment you voted on, the other way round for a downvote. */
  function runLight(arrow, vote) {
    var row = arrow.closest('.ember-actions');
    var box = row && row.parentNode;
    if (!box || !box.getBoundingClientRect) return;
    var all = box.getBoundingClientRect(), from = arrow.getBoundingClientRect();
    var wide = Math.round(all.width), high = Math.round(row.getBoundingClientRect().bottom - all.top), x = Math.round(from.left - all.left + from.width / 2), e = 2;
    if (wide < 40 || high < 20) return;
    var old = box.querySelector(':scope > .ember-racer');
    if (old) old.remove();
    var first = vote > 0 ? e : wide - e, then = vote > 0 ? wide - e : e;
    var path = '<path pathLength="1" d="M' + x + ' ' + (high - e) + 'H' + first + 'V' + e + 'H' + then + 'V' + (high - e) + 'H' + x + '"/>';
    var light = drawn('ember-part ember-racer' + (vote > 0 ? '' : ' ember-racer-down'), '<svg width="' + wide + '" height="' + high + '">' + path + path + path + '</svg>');
    box.appendChild(light);
    setTimeout(function () { light.remove(); }, 1300);
  }

  /** "arms": a shield worked out from a name, so the same person always has the same one. */
  function armsOf(head, view, name) {
    var n = spread(name), deep = ['#8E2F38', '#2F5E8E', '#3E6E4A', '#54415F', '#262D33', '#A85A2A'], pale = ['#D9E2E8', '#D3AC55', '#D9E2E8'];
    var field = deep[n % 6], other = pale[(n >> 3) % 3], sign = deep[(n % 6 + 1 + (n >> 6) % 5) % 6], shield = 'M0 0H20V11C20 17.5 15.5 21.5 10 24C4.5 21.5 0 17.5 0 11Z';
    var parts = ['M10 0H20V24H10Z', 'M0 0H20V9H0Z', 'M0 0L20 20V24H16L0 8Z', 'M10 0H20V11H10ZM0 11H10V24H0Z', 'M0 20L10 9L20 20V14L10 3L0 14Z', 'M7 0H13V24H7Z', 'M0 8H20V14H0Z',
      'M7.5 0H12.5V7.5H20V12.5H12.5V24H7.5V12.5H0V7.5H7.5Z', 'M4 0H8V24H4ZM12 0H16V24H12Z', 'M0 0H20L10 12Z'];
    var signs = ['', 'M6.6 10.5A3.4 3.4 0 1 1 13.4 10.5A3.4 3.4 0 1 1 6.6 10.5Z', 'M10 5.5L14 10.5L10 15.5L6 10.5Z', '', 'M12.6 6A5 5 0 1 0 12.6 15A6 6 0 0 1 12.6 6Z',
      'M10 5L11.5 8.8L15.5 9L12.4 11.5L13.5 15.4L10 13.2L6.5 15.4L7.6 11.5L4.5 9L8.5 8.8Z'];
    return drawn('ember-arms', '<svg viewBox="-1 -1 22 26"><g style="clip-path:path(\'' + shield + '\')"><path fill="' + field + '" d="M0 0H20V24H0Z"/><path fill="' + other + '" d="' + parts[(n >> 4) % 10] +
      '"/><path fill="' + sign + '" d="' + signs[(n >> 8) % 6] + '"/></g><path class="ember-arms-edge" d="' + shield + '"/></svg>');
  }

  /** "player": the number of each person in a talk, in the order they turn up. Whoever posted it is 001. */
  function numberOf(head, view, name) {
    var players = view.players || (view.players = { last: 1, of: Object.create(null) });
    if (head.querySelector('.ember-c-author.ember-op')) players.of[name] = 1;
    var n = players.of[name] || (players.of[name] = ++players.last);
    return el('span', 'ember-player', ('00' + n).slice(-Math.max(3, String(n).length)));
  }

  /** Puts before a name what the theme has for everybody in a talk. */
  function wear(head, view) {
    var author = head.querySelector('a.ember-c-author');               // (without a profile: deleted)
    var worn = author && WORN[touched.own](head, view, author.textContent);
    if (!worn) return;
    worn.classList.add('ember-worn');
    head.insertBefore(worn, head.firstChild);
  }

  /** The theme was changed while posts are open: off with the old, on with the new. */
  function wearAgain() {
    var old = doc.querySelectorAll('.ember-worn');
    for (var i = 0; i < old.length; i++) old[i].remove();
    if (!WORN[touched.own] || typeof posts === 'undefined' || !posts) return;
    posts.concat(basePost ? [basePost] : []).forEach(function (view) {
      var heads = view.list.querySelectorAll('.ember-c-head');
      for (var k = 0; k < heads.length; k++) if (heads[k].querySelector('.ember-c-end')) wear(heads[k], view);
    });
  }

  // Where your finger was last. Kept for two ideas: rings of light that spread from a button
  // ("touch"), and the portal that a post is opened through ("portal").
  var GLOWS = 'button, .ember-comments, .ember-addbar, .ember-c-more, .ember-c-end, [role="button"]:not(.ember-thumb):not(.ember-c-head):not(.ember-inline)';
  doc.addEventListener('click', function (event) {
    lastTap = (event.clientX || event.clientY) ? { x: event.clientX, y: event.clientY, at: Date.now() } : null;
    if (touched.own !== 'touch' || !doc.body || !event.target.closest) return;
    var on = event.target.closest(GLOWS);
    if (!on || doc.querySelectorAll('.ember-ripple').length > 2) return;
    var box = on.getBoundingClientRect(), dots = '';
    for (var i = 0; i < 22; i++) {
      var far = 26 + (i * 17) % 42;
      dots += '<circle cx="' + (75 + Math.cos(i * 2.4) * far).toFixed(1) + '" cy="' + (75 + Math.sin(i * 2.4) * far).toFixed(1) + '" r="' + (1 + i % 3 * 0.6).toFixed(1) + '"/>';
    }
    var ripple = drawn('ember-ripple', '<svg width="150" height="150" viewBox="0 0 150 150"><circle class="ember-ring" cx="75" cy="75" r="70"/><circle class="ember-ring" cx="75" cy="75" r="70"/>' +
      '<circle class="ember-ring" cx="75" cy="75" r="70"/><g class="ember-motes">' + dots + '</g></svg>');
    ripple.style.left = (lastTap ? lastTap.x : box.left + box.width / 2) + 'px';
    ripple.style.top = (lastTap ? lastTap.y : box.top + box.height / 2) + 'px';
    doc.body.appendChild(ripple);
    setTimeout(function () { ripple.remove(); }, 1000);
  }, true);

  /** "portal": a post opens through a ring of light that grows from where you tapped until it is off the screen. */
  function openThrough(node) {
    var wide = doc.documentElement.clientWidth, high = window.innerHeight;
    var at = lastTap && Date.now() - lastTap.at < 1500 ? lastTap : { x: wide / 2, y: high / 2 };
    // (The ring is taller than it is wide, and has to clear the corner furthest away.)
    var tall = Math.hypot(Math.max(at.x, wide - at.x) / 0.8, Math.max(at.y, high - at.y)) * 1.12;
    var arms = '';
    for (var a = 0; a < 7; a++) {
      var line = '';
      for (var i = 0; i <= 14; i++) {
        var turn = a * 6.283 / 7 + i * 0.2, out = 0.93 + i * 0.008;
        line += (i ? 'L' : 'M') + (160 + Math.cos(turn) * out * 120).toFixed(1) + ' ' + (200 + Math.sin(turn) * out * 150).toFixed(1);
      }
      arms += '<path d="' + line + '" stroke="' + (a % 2 ? '#D9FF9E' : '#4FC93A') + '" stroke-width="' + (a % 2 ? 2 : 4) + '"/>';
    }
    var ring = drawn('ember-portal', '<svg width="320" height="400" viewBox="0 0 320 400"><defs><radialGradient id="ember-portal-glow"><stop offset=".7" stop-color="#74EE55" stop-opacity="0"/>' +
      '<stop offset=".84" stop-color="#74EE55" stop-opacity=".7"/><stop offset=".95" stop-color="#74EE55" stop-opacity="0"/></radialGradient></defs>' +
      '<ellipse cx="160" cy="200" rx="156" ry="195" fill="url(#ember-portal-glow)"/><g fill="none" stroke-linecap="round"><ellipse cx="160" cy="200" rx="122" ry="152" stroke="#74EE55" stroke-width="7"/>' + arms + '</g></svg>');
    ring.style.left = at.x + 'px';
    ring.style.top = at.y + 'px';
    ring.style.setProperty('--grown', (tall / 150).toFixed(3));
    node.style.setProperty('--tap-x', at.x + 'px');
    node.style.setProperty('--tap-y', at.y + 'px');
    node.style.setProperty('--tall', Math.ceil(tall) + 'px');
    node.style.setProperty('--broad', Math.ceil(tall * 0.8) + 'px');
    node.classList.add('ember-through');
    doc.body.appendChild(ring);
    setTimeout(function () { node.classList.remove('ember-through'); ring.remove(); }, 640);
  }

  function setUpPost(post) {
    // (Before anything is drawn, so that a post kept out of this feed never shows.)
    if (!post.closest('.commentarea')) markHidden(post, post.dataset.subreddit);
    post.classList.add('ember-done');
    var entry = childWithClass(post, 'entry');
    if (!entry) return;
    var info = readThing(post, entry);

    // On its own comments page a written post shows its text under the title.
    var body = null;
    if (isCommentsPage() && !post.closest('.commentarea')) {
      post.classList.add('ember-top-card');
      var expando = entry.querySelector('.expando');
      if (expando && expando.querySelector('.usertext-body')) {
        body = expando;
        // Picture links in the text become small pictures, like those in the comments.
        inlinePictures(expando.querySelector('.usertext-body .md'), !!info.nsfw, true);
      } else if (expando) {
        // Reddit's own picture or player would keep loading (and could play) unseen.
        expando.remove();
      }
      noteOwnPage(info);
    }

    // The card keeps its small thumbnail here too; a tap opens the full-screen viewer.
    drawCard(post, info, body);
  }

  /** One of Reddit's own pages for a post: its comments are open, so it goes on the list of what you have opened. */
  function noteOwnPage(info) {
    var here = postTarget(location.href);
    var its = postTarget(info.permalink);
    if (!here || !its || here.id !== its.id) return;       // (an ad, for one)
    noteMarks(marksOf(info).concat(here.focus ? [markOf('comment:' + here.focus)] : []));
  }

  function setUpSearchResult(result) {
    result.classList.add('ember-done');
    drawCard(result, readSearchResult(result), null);
  }

  // ------------------------------------------------------- votes and save

  // Reddit wants a short key (it calls it the modhash) with everything done as
  // you. Its own pages carry it. A fast page learns it from Reddit's answer, and
  // until that arrives uses the one from last time.
  var HASH_KEY = 'ember-uh';
  var knownHash = null;        // what Reddit last said ('' when logged out); null until it has
  var knownVoteHash = '';

  function noteHash(hash) {
    if (typeof hash !== 'string') return;
    knownHash = hash;
    try {
      if (hash) localStorage.setItem(HASH_KEY, hash); else localStorage.removeItem(HASH_KEY);
    } catch (e) { /* storage is switched off */ }
  }

  function modhash() {
    try {
      if (window.r && window.r.config && window.r.config.modhash) return window.r.config.modhash;
    } catch (e) { /* fall through */ }
    var field = doc.querySelector('form.logout input[name="uh"]');
    if (field && field.value) return field.value;
    if (knownHash !== null) return knownHash;
    if (!isShell) return '';
    try { return localStorage.getItem(HASH_KEY) || ''; } catch (e) { return ''; }
  }

  /**
   * Asks Reddit to do something as you, the way its own buttons do. The promise only
   * succeeds when Reddit has said yes, and then carries Reddit's answer. When Reddit
   * says no and gives a reason, the error carries it as `forYou`.
   */
  function redditAction(name, fields) {
    var hash = modhash();
    if (!hash) return Promise.reject(new Error('logged out'));
    fields.uh = hash;
    fields.api_type = 'json';
    return fetch('/api/' + name, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: new URLSearchParams(fields).toString()
    }).then(function (response) {
      if (response.status === 429) noteSlow();
      if (!response.ok) {
        var failed = new Error('http ' + response.status);
        failed.status = response.status;
        throw failed;
      }
      return response.text();
    }).then(function (text) {
      text = text.trim();
      if (!text) return null;
      var answer;
      try { answer = JSON.parse(text); } catch (e) { throw new Error('not an answer'); }
      var errors = answer && answer.json && answer.json.errors;
      if (errors && errors.length) {
        var refused = new Error('refused');
        refused.errors = errors;                   // every reason, as [code, words, field]
        // Reddit's own words, such as "you are doing that too much. try again in 9 minutes."
        if (errors[0] && typeof errors[0][1] === 'string') refused.forYou = 'Reddit says: ' + errors[0][1].slice(0, 160);
        throw refused;
      }
      if (answer && answer.error) throw new Error('refused');
      return answer;
    });
  }

  /** Puts a class on for a moment, for a movement that plays once. */
  function once(node, name, time) {
    node.classList.add(name);
    setTimeout(function () { node.classList.remove(name); }, time);
  }

  /**
   * The up and down arrows, with the score between them on post cards.
   *
   * An arrow changes colour only after Reddit has accepted the vote. `info.vote` is
   * your vote and `info.base` the score without it. `onShown` lets a comment update
   * its own score line.
   */
  function voteBox(info, withScore, onShown) {
    var box = el('div', 'ember-votes');
    var up = el('button', 'ember-arrow up');
    var down = el('button', 'ember-arrow down');
    var score = withScore ? el('span', 'ember-score') : null;
    up.type = down.type = 'button';
    // (For the theme whose votes are splashes of ink: no two alike.)
    box.style.setProperty('--ink', spread(info.fullname || '') % 360 + 'deg');
    up.setAttribute('aria-label', 'upvote');
    down.setAttribute('aria-label', 'downvote');
    var busy = false;

    function show() {
      box.classList.toggle('likes', info.vote === 1);
      box.classList.toggle('dislikes', info.vote === -1);
      if (score) {
        // A dash stands in for a score Reddit is hiding.
        score.textContent = (typeof info.base === 'number') ? shortCount(info.base + info.vote) : '–';
        score.classList.toggle('ember-power', info.base + info.vote > 9000);
      }
      if (onShown) onShown(info.vote);
    }

    function vote(direction, arrow) {
      if (busy || !info.fullname) return;
      if (!modhash()) {
        toast('Log in to vote.');
        return;
      }
      var wanted = (info.vote === direction) ? 0 : direction;
      var fields = { id: info.fullname, dir: String(wanted), isTrusted: 'true' };
      try {
        if (window.r.config.vote_hash) fields.vh = window.r.config.vote_hash;
      } catch (e) {
        // Not one of Reddit's own pages. Reddit does not insist on this.
        if (knownVoteHash) fields.vh = knownVoteHash;
      }
      busy = true;
      arrow.classList.add('ember-busy');
      redditAction('vote', fields).then(function () {
        info.vote = wanted;
        remember(info.fullname, 'v', wanted);
        mineChanged(info);
        if (wanted) {
          once(arrow, 'ember-lit', 900);
          if (touched.own === 'circuit') runLight(arrow, wanted);
        }
      }, function () {
        toast('That vote did not go through.');
      }).then(function () {
        busy = false;
        arrow.classList.remove('ember-busy');
      });
    }

    up.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); vote(1, up); });
    down.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); vote(-1, down); });
    box.appendChild(up);
    if (score) box.appendChild(score);
    box.appendChild(down);
    onInfoChange(info, box, show);
    show();
    return box;
  }

  /** The bookmark. `what` is 'post' or 'comment', for the messages. */
  function saveButton(info, what) {
    var button = el('button', 'ember-save');
    button.type = 'button';
    button.setAttribute('aria-label', 'Save');
    var busy = false;
    function show() { button.classList.toggle('ember-saved', !!info.saved); }
    onInfoChange(info, button, show);
    show();
    button.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (busy) return;
      if (!modhash()) {
        toast('Log in to save ' + what + 's.');
        return;
      }
      var wanted = !info.saved;
      busy = true;
      redditAction(wanted ? 'save' : 'unsave', { id: info.fullname }).then(function () {
        info.saved = wanted;
        remember(info.fullname, 's', wanted);
        mineChanged(info);
      }, function () {
        toast('That ' + what + (wanted ? ' could not be saved.' : ' could not be unsaved.'));
      }).then(function () { busy = false; });
    });
    return button;
  }

  // ------------------------------------- finding the full picture or video

  /** The sensibly sized picture inside the preview markup old Reddit keeps for a post. */
  function previewFrom(cachedHtml) {
    if (!cachedHtml) return null;
    var parsed = new DOMParser().parseFromString(cachedHtml, 'text/html');
    var images = parsed.querySelectorAll('img.preview');
    if (images.length !== 1 || parsed.querySelector('video, iframe')) return null;
    var src = httpsOnly(images[0].getAttribute('src'));
    if (!src) return null;
    return {
      src: src,
      w: parseInt(images[0].getAttribute('width'), 10) || 0,
      h: parseInt(images[0].getAttribute('height'), 10) || 0
    };
  }

  /** Swaps the bulky preview markup for the one address in it that is ever used. */
  function slim(info) {
    if (info.cachedHtml) info.preview = previewFrom(info.cachedHtml);
    delete info.cachedHtml;
    // Reddit gives a post marked as a spoiler no small picture of its own. Its
    // preview stands in, and the stylesheet blurs it like any spoiler's thumbnail.
    if (!info.thumb && info.spoiler && info.preview && httpsOnly(info.preview.src)) info.thumb = info.preview.src;
    return info;
  }

  /**
   * A small picture for a post that Reddit's data gives none (it sends the word
   * "spoiler" in place of an address): the lightest copy in the post's preview
   * that is still wide enough for the square, or the first picture of a gallery.
   */
  function standInThumb(post) {
    var source = (post.crosspost_parent_list && post.crosspost_parent_list[0]) || post;
    function lightest(sizes, original, urlKey, wKey) {
      var best = null;
      var all = (sizes || []).concat(original ? [original] : []);
      for (var i = 0; i < all.length; i++) {
        if (!all[i] || !httpsOnly(all[i][urlKey])) continue;
        var wide = all[i][wKey] || 0;
        if (!best) { best = all[i]; continue; }
        var bestWide = best[wKey] || 0;
        // The smallest that is at least 200 across; failing that, the widest there is.
        if (bestWide < 200 ? wide > bestWide : (wide >= 200 && wide < bestWide)) best = all[i];
      }
      return best ? best[urlKey] : '';
    }
    var preview = source.preview && source.preview.images && source.preview.images[0];
    if (preview) {
      var found = lightest(preview.resolutions, preview.source, 'url', 'width');
      if (found) return found;
    }
    var list = source.gallery_data && source.gallery_data.items;
    var meta = list && list[0] && source.media_metadata && source.media_metadata[list[0].media_id];
    if (meta && meta.status === 'valid') return lightest(meta.p, meta.s && meta.s.u ? meta.s : null, 'u', 'x');
    return '';
  }

  /*
   * What the viewer is given:
   *   pictures  { type: 'images', items: [{ src, full, w, h }] }
   *             src is a copy about as wide as a phone, shown first; full is the
   *             original, fetched when you zoom in and when you download.
   *   a video   { type: 'video', hls, dash, mp4, gif, w, h, loops, guessed }
   *             hls and dash are Reddit's streams (picture and sound together);
   *             mp4 is a plain file, and gif the same clip as a GIF, for when that
   *             will not play. loops marks a GIF-like clip. guessed means
   *             the addresses were worked out from the post's link, not given by
   *             Reddit, so Reddit is asked if they turn out not to play.
   */

  /**
   * The address of the picture file a post links to, or '' when it does not link
   * straight to one. Only https is used; an old link written with http:// to
   * Reddit's own picture site (i.redd.it) is moved over to https, where the same
   * file is kept under the same name. Without that, such a post handed the viewer
   * the lighter preview copy as its "original", and a zoomed picture was soft.
   * Every other address is used exactly as given.
   */
  function pictureFile(u) {
    if (!u) return '';
    var host = u.hostname.toLowerCase();
    if (host !== 'i.redd.it' && !IMAGE_PATH.test(u.pathname)) return '';
    if (u.protocol === 'https:') return u.href;
    if (u.protocol === 'http:' && host === 'i.redd.it') return 'https://' + u.href.slice('http://'.length);
    return '';
  }

  /** The picture or video for a post when it can be worked out without asking Reddit. */
  function quickMedia(info) {
    var u = parseUrl(info.url);
    var host = u ? u.hostname.toLowerCase() : '';
    var path = u ? u.pathname : '';
    var direct = pictureFile(u);

    if (info.kind === 'image') {
      // Old Reddit keeps the markup for its own preview in an attribute. It holds a
      // sensibly sized picture, which is quicker to show than the original file.
      // A GIF's preview would be a still, so a GIF is always shown from the original.
      var preview = /\.gif$/i.test(path) ? null : (info.preview || previewFrom(info.cachedHtml));
      var shown = (preview && httpsOnly(preview.src)) ? preview : null;
      if (shown) return { type: 'images', items: [{ src: shown.src, full: direct || shown.src, w: shown.w, h: shown.h }] };
      if (direct) return { type: 'images', items: [{ src: direct, full: direct, w: 0, h: 0 }] };
      return null;
    }

    if (info.kind === 'clip' && u && u.protocol === 'https:') {
      return {
        type: 'video', hls: '', dash: '', mp4: u.href.replace(/\.gifv$/i, '.mp4'),
        w: 0, h: 0, loops: true, guessed: false
      };
    }

    if (info.kind === 'rvideo' && host === 'v.redd.it') {
      var id = path.split('/')[1];
      if (id && /^[A-Za-z0-9]+$/.test(id)) {
        return {
          type: 'video',
          hls: 'https://v.redd.it/' + id + '/HLSPlaylist.m3u8',
          dash: 'https://v.redd.it/' + id + '/DASHPlaylist.mpd',
          mp4: '', w: 0, h: 0, loops: false, guessed: true
        };
      }
    }
    return null;
  }

  /** Picks the picture closest to a phone's width from Reddit's list of sizes. */
  function pickSize(sizes, original, urlKey, wKey, hKey) {
    var best = null;
    for (var i = 0; sizes && i < sizes.length; i++) {
      if (sizes[i][wKey] <= 1080 && (!best || sizes[i][wKey] > best[wKey])) best = sizes[i];
    }
    if (!best || (original && original[wKey] <= 1080)) best = original || best;
    if (!best || !httpsOnly(best[urlKey])) return null;
    var full = (original && httpsOnly(original[urlKey])) || best[urlKey];
    return { src: best[urlKey], full: full, w: best[wKey] || 0, h: best[hKey] || 0 };
  }

  var GALLERY_ENDINGS = { 'image/jpg': 'jpg', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

  /** The pictures or video of a post, from the details Reddit sends about it. */
  function mediaFromPost(post) {
    // A crosspost keeps its pictures and video on the post it was copied from.
    var source = (post.crosspost_parent_list && post.crosspost_parent_list[0]) || post;
    var i;

    if (source.gallery_data && source.media_metadata) {
      var items = [];
      var list = source.gallery_data.items || [];
      for (i = 0; i < list.length; i++) {
        var id = list[i].media_id;
        var meta = source.media_metadata[id];
        if (!meta || meta.status !== 'valid' || !meta.s) continue;
        var item;
        if (meta.s.gif && httpsOnly(meta.s.gif)) {
          item = { src: meta.s.gif, full: meta.s.gif, w: meta.s.x || 0, h: meta.s.y || 0 };
        } else {
          item = pickSize(meta.p, meta.s, 'u', 'x', 'y');
          // The untouched original sits on i.redd.it under the picture's own name.
          var ending = GALLERY_ENDINGS[meta.m];
          if (item && ending && /^[A-Za-z0-9]+$/.test(id)) item.full = 'https://i.redd.it/' + id + '.' + ending;
        }
        if (item) items.push(item);
      }
      if (items.length) return { type: 'images', items: items };
    }

    var video = (source.secure_media && source.secure_media.reddit_video) ||
      (source.media && source.media.reddit_video) ||
      (source.preview && source.preview.reddit_video_preview);
    if (video && (httpsOnly(video.hls_url) || httpsOnly(video.dash_url) || httpsOnly(video.fallback_url))) {
      return {
        type: 'video',
        hls: httpsOnly(video.hls_url), dash: httpsOnly(video.dash_url), mp4: httpsOnly(video.fallback_url),
        w: video.width || 0, h: video.height || 0, loops: !!video.is_gif, guessed: false
      };
    }

    var direct = parseUrl(source.url_overridden_by_dest || source.url || '');
    var directHref = pictureFile(direct);
    if (directHref && /\.gif$/i.test(direct.pathname)) {
      return { type: 'images', items: [{ src: directHref, full: directHref, w: 0, h: 0 }] };
    }

    var preview = source.preview && source.preview.images && source.preview.images[0];
    if (preview) {
      var gif = preview.variants && preview.variants.gif;
      var picture = gif
        ? pickSize(null, gif.source, 'url', 'width', 'height')
        : pickSize(preview.resolutions, preview.source, 'url', 'width', 'height');
      if (picture) {
        if (directHref) picture.full = directHref;
        return { type: 'images', items: [picture] };
      }
    }

    if (directHref) return { type: 'images', items: [{ src: directHref, full: directHref, w: 0, h: 0 }] };
    return null;
  }

  /** Asks Reddit for the post's details. One small request, only after a tap (which opened the post). */
  function fetchMedia(info) {
    var link = parseUrl(info.permalink);
    if (!link || link.hostname !== 'old.reddit.com') return Promise.resolve(null);
    var address = link.pathname.replace(/\/?$/, '/') + '.json?limit=1&raw_json=1';
    return fetch(address, { credentials: 'same-origin' }).then(function (response) {
      if (response.status === 429) noteSlow();
      if (!response.ok) return null;
      return response.json().then(function (json) {
        var post = json && json[0] && json[0].data && json[0].data.children &&
          json[0].data.children[0] && json[0].data.children[0].data;
        // (It says more than the feed did about which other posts are of the same thing.)
        if (post && learnOrigins(info, post)) noteOpened(info);
        return post ? mediaFromPost(post) : null;
      });
    }).catch(function () { return null; });
  }

  function findMedia(info) {
    if (info.media) return Promise.resolve(info.media);
    var quick = quickMedia(info);
    var found = quick ? Promise.resolve(quick) : fetchMedia(info);
    return found.then(function (media) {
      if (media) info.media = media;
      return media;
    });
  }

  // ------------------------------------------------ the full-screen viewer

  // Pictures, galleries and videos are shown by the app itself, over everything,
  // not inside the page: ember.js only works out the addresses and hands them over.

  var viewerSeq = 0;
  var viewerNow = null;        // { id, info, asked } for the viewer that was opened last

  function sendMedia(id, media) {
    if (!media) {
      tellApp({ t: 'view', id: id, state: 'fail' });
    } else if (media.type === 'video') {
      tellApp({
        t: 'view', id: id, state: 'video',
        hls: media.hls || '', dash: media.dash || '', mp4: media.mp4 || '', gif: media.gif || '',
        w: media.w || 0, h: media.h || 0, loops: !!media.loops, guessed: !!media.guessed
      });
    } else {
      tellApp({ t: 'view', id: id, state: 'pictures', items: media.items.slice(0, 60), at: 0 });
    }
  }

  /** Opens the post's picture, gallery or video full screen. */
  function openViewer(info) {
    var id = ++viewerSeq;
    viewerNow = { id: id, info: info, asked: false };
    var page = parseUrl(info.permalink);
    var link = httpsOnly(info.url) || (page ? page.href : '');
    if (info.kind === 'hosted' || info.kind === 'youtube') {
      if (!httpsOnly(info.url) && /^http:\/\//i.test(info.url || '')) link = 'https://' + info.url.slice(7);
      // Kept on another site: the app asks that site where the file is (one
      // request, now that you have tapped) and shows it. Nothing is asked of Reddit.
      // A link the app has no piece for goes to the browser instead. A YouTube link
      // opens where Settings says: in the YouTube app, or in YouTube's own player
      // over this page.
      if (!tellApp({ t: 'view', id: id, state: 'host', thumb: httpsOnly(info.thumb), link: link })) {
        location.href = info.url || info.permalink;
      }
      return;
    }
    // The viewer opens at once with the small thumbnail; the real thing follows.
    if (!tellApp({ t: 'view', id: id, state: 'open', thumb: httpsOnly(info.thumb), link: link })) {
      location.href = info.url || info.permalink;     // an app too old to have a viewer
      return;
    }
    findMedia(info).then(function (media) {
      if (viewerNow && viewerNow.id === id) sendMedia(id, media);
    });
  }

  /**
   * Called by the app when a video's guessed address would not play: ask Reddit
   * where the video really is, once, and hand that over.
   */
  function viewerAsk(id) {
    var now = viewerNow;
    if (!now || now.id !== id || now.asked) {
      tellApp({ t: 'view', id: id, state: 'fail' });
      return;
    }
    now.asked = true;
    fetchMedia(now.info).then(function (found) {
      if (!viewerNow || viewerNow.id !== id) return;
      if (found && found.type === 'video') {
        now.info.media = found;
        sendMedia(id, found);
      } else {
        sendMedia(id, null);
      }
    });
  }

  // ------------------------------------------------------------------ taps

  function share(info) {
    var link = parseUrl(info.permalink);
    var address = link ? 'https://www.reddit.com' + link.pathname : info.url;
    if (tellApp({ t: 'share', title: info.title, url: address })) return;
    if (navigator.share) navigator.share({ title: info.title, url: address }).catch(function () {});
  }

  /** Opens the post a card stands for: over this page when possible, as a page otherwise. */
  function openCardPost(info) {
    if (!info.permalink) return;
    var target = postTarget(info.permalink);
    if (target && canOverlay()) { openPost(target, info); return; }
    noteOpened(info);
    location.href = withTop(info.permalink);
  }

  /**
   * Hidden ("spoiler") text is uncovered by a tap. Reddit's own script does this on
   * Reddit's pages; on the pages drawn here it is done here. Either may come first when
   * both are there, so what was hidden is noted before anything else hears of the tap.
   */
  var hiddenTapped = null;       // the hidden text that the tap now being handled is on
  function beforeTap(event) {
    var target = event.target;
    var hidden = hiddenTapped = (target && target.closest && target.closest('.md-spoiler-text:not(.revealed)')) || null;
    if (!hidden) return;
    // The pictures in it come once it has been uncovered, whoever did that.
    setTimeout(function () {
      if (hiddenTapped === hidden) hiddenTapped = null;
      if (hidden.classList.contains('revealed')) uncovered(hidden);
    }, 0);
  }
  doc.addEventListener('click', beforeTap, true);

  function onTap(event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var hidden = hiddenTapped;
    if (hidden && hidden.contains(target)) {
      if (isShell || hidden.closest('.ember-post')) hidden.classList.add('revealed');
      // That was all this tap was for: a link in there (the one around a GIF, say)
      // is not followed before anyone can see it.
      event.preventDefault();
      return;
    }
    if (event.defaultPrevented) return;
    // A tap may lead away from this page: note the place in an open post first.
    if (posts.length || basePost) keepPlace();

    var card = target.closest('.ember-card');
    var info = card ? cardInfo.get(card) : null;

    if (card && info) {
      if (target.closest('.ember-votes, .ember-save')) return;   // these look after themselves

      if (target.closest('.ember-share')) {
        event.preventDefault();
        share(info);
        return;
      }

      // Is this the post at the top of its own screen (not a card in a feed)?
      var isOpenPost = !!card.closest('.ember-post') || (isCommentsPage() && !card.closest('.commentarea'));

      var thumb = target.closest('.ember-thumb');
      if (thumb) {
        event.preventDefault();
        if (info.kind !== 'text') noteOpened(info);
        if (opensInViewer(info.kind) || info.kind === 'youtube') {
          openViewer(info);
        } else if (info.kind === 'text') {
          if (!isOpenPost) openCardPost(info);
        } else {
          // Other video sites and ordinary links: the app hands these to
          // the right app on the phone, or to the browser.
          if (/^https?:\/\//i.test(info.url)) location.href = info.url;
        }
        return;
      }

      if (target.closest('.ember-sub, a.ember-by')) return;     // go to that subreddit, or that person's profile

      if (!target.closest('.ember-body')) {
        // Anywhere else on the card opens the post.
        event.preventDefault();
        if (!isOpenPost) openCardPost(info);
        return;
      }
      // A link inside the post's own text: carry on below.
    }

    // A link to a post, wherever it is, opens over this page. That keeps this page
    // alive underneath, so Back is instant.
    var link = target.closest('a[href]');
    if (!link) return;
    // A link that goes nowhere (see "links that go nowhere"): its hidden words are
    // shown in a small bubble, if it has any. It is never followed.
    if (goesNowhere(link)) {
      event.preventDefault();
      var words = hintOf(link);
      if (words && hintClosedFor !== link) showHint(link, words);
      return;
    }
    // A link to a place on this same page (footnotes, Reddit's "parent") is not a
    // link to another post.
    if ((link.getAttribute('href') || '').charAt(0) === '#') {
      if (link.closest('.ember-post')) event.preventDefault();
      return;
    }
    if (link.closest('.md')) noteAddress(link.getAttribute('href'));
    if (!canOverlay()) return;
    var to = postTarget(link.getAttribute('href'));
    if (!to) return;
    event.preventDefault();
    openPost(to, null);
  }

  doc.addEventListener('click', onTap);

  // ---- links that go nowhere
  //
  // An old Reddit trick, from before Reddit had spoilers of its own: a link whose
  // address leads nowhere, carrying words that a mouse shows when it rests on the
  // link. Written "[Show name](/s "what happens")" for a spoiler, or
  // "[words](#name "more words")" for the small pictures some subreddits add with
  // their own stylesheet (which Ember does not use). A phone has no mouse, so a
  // tap shows those words in a small bubble under the link; the next tap anywhere
  // puts the bubble away. A link of this kind with no words behind it does nothing
  // at all, and the stylesheet draws it as ordinary text, not as a link.
  var NOWHERE = /^(#|\/\/#|\/(s|sp|spoiler|spoilers|b)\/?$)/i;

  /** Is this a link in something people wrote whose address leads nowhere? */
  function goesNowhere(link) {
    if (!link || link.tagName !== 'A' || !NOWHERE.test(link.getAttribute('href') || '')) return false;
    var text = link.closest('.md');
    // (A wiki page's own table of contents does lead somewhere: further down the page.)
    return !!text && !text.classList.contains('wiki') && !link.closest('.side, .wiki-page-content');
  }

  /** The words hidden behind such a link, or '' when there are none. */
  function hintOf(link) {
    return (link.getAttribute('title') || '').trim().slice(0, 2000);
  }

  var hintBox = null;
  var hintFor = null;
  var hintClosedFor = null;      // the link whose bubble the tap now being handled has just put away

  function hideHint() {
    if (hintBox) hintBox.remove();
    hintBox = null;
    hintFor = null;
  }

  function showHint(link, words) {
    hideHint();
    // The bubble belongs to whatever scrolls the link: the post open in front, or
    // the page. It is placed in there, so it moves with the words it is about.
    var post = link.closest('.ember-post-over');
    var holder = post || doc.body;
    if (!holder) return;
    var box = el('div', 'ember-hint', words);
    box.setAttribute('role', 'tooltip');
    holder.appendChild(box);
    var at = link.getBoundingClientRect();
    var frame = post ? post.getBoundingClientRect() : { left: 0, top: 0 };
    var scrolledX = post ? post.scrollLeft : window.scrollX;
    var scrolledY = post ? post.scrollTop : window.scrollY;
    var wide = doc.documentElement.clientWidth || window.innerWidth;
    var high = window.innerHeight;
    var size = box.getBoundingClientRect();
    // Under the link where there is room, over it otherwise, and never off either side.
    var left = Math.max(8, Math.min(at.left, wide - size.width - 8));
    var top = at.bottom + 6;
    if (top + size.height > high - 8 && at.top - 6 - size.height > 8) top = at.top - 6 - size.height;
    box.style.left = Math.round(left - frame.left + scrolledX) + 'px';
    box.style.top = Math.round(top - frame.top + scrolledY) + 'px';
    box.classList.add('ember-show');
    hintBox = box;
    hintFor = link;
  }

  // The next tap, wherever it lands, puts the bubble away (and then does whatever
  // that tap does). A tap on the same link again only puts it away.
  doc.addEventListener('click', function () {
    hintClosedFor = hintFor;
    if (hintBox) hideHint();
  }, true);
  window.addEventListener('popstate', hideHint);

  // -------------------------------------------------------------- comments

  /** Marks the buttons we want to keep visible; the stylesheet hides the rest. */
  function markButtons(list, shouldKeep) {
    for (var li = list.firstElementChild; li; li = li.nextElementSibling) {
      if (shouldKeep(li)) li.classList.add('ember-keep');
    }
  }

  function keepOnComment(li) {
    if (li.classList.contains('reply-button')) return true;
    if (li.classList.contains('comment-save-button')) return true;
    var link = li.querySelector('a.bylink');
    // "context" and "full comments" are useful on the inbox and profile pages;
    // plain "permalink" is just noise inside a thread.
    return !!link && link.textContent.trim() !== 'permalink';
  }

  /**
   * On one of Reddit's own post pages: the big empty comment box becomes a slim
   * "Add a comment" bar that opens the box when tapped, and its button says Post.
   */
  function slimCommentBox() {
    var buttons = doc.querySelectorAll('.usertext-buttons button.save');
    for (var i = 0; i < buttons.length; i++) {
      if (buttons[i].textContent.trim().toLowerCase() === 'save') buttons[i].textContent = 'Post';
    }
    var form = doc.querySelector('.commentarea > form.usertext');
    if (!form || form.classList.contains('ember-slimmed')) return;
    form.classList.add('ember-slimmed', 'ember-slim');
    var bar = el('div', 'ember-addbar', 'Add a comment');
    bar.setAttribute('role', 'button');
    bar.addEventListener('click', function (e) {
      e.preventDefault();
      form.classList.remove('ember-slim');
      bar.remove();
      var box = form.querySelector('textarea');
      if (box) box.focus();
    });
    form.parentNode.insertBefore(bar, form);
  }

  /**
   * Does a comment start folded away? Notices that are the same under every post
   * do: anything from AutoModerator, a comment a moderator has pinned to the top
   * (by a person or a bot), and anything from an account that is marked as a
   * moderator and whose name ends in "bot".
   */
  function startsFolded(author, moderator, pinned) {
    if (author === 'AutoModerator') return true;
    if (pinned) return true;                    // (only a moderator can pin a comment)
    return !!moderator && /bot$/i.test(author || '');
  }

  /** Something in Reddit's own inbox page: only the pictures in what was written are seen to. */
  function setUpMessage(message) {
    message.classList.add('ember-pictured');
    var entry = childWithClass(message, 'entry');
    var written = entry && entry.querySelector('.usertext-body .md');
    if (written) inlinePictures(written, false, true);
  }

  function setUpComment(comment) {
    comment.classList.add('ember-done');
    var entry = childWithClass(comment, 'entry');
    if (!entry) return;
    // Notices from moderators start folded away, the way Reddit folds a comment
    // itself (see startsFolded); the arrow, or a tap on the folded line, opens them.
    var picked = POST_PATH.exec(HOME_PATH);
    var writer = entry.querySelector('.tagline a.author');
    if (startsFolded(comment.getAttribute('data-author') || (writer ? writer.textContent.trim() : ''),
        !!writer && writer.classList.contains('moderator'),
        comment.classList.contains('stickied') || !!entry.querySelector('.tagline .stickied-tagline')) &&
        isCommentsPage() && !(picked && picked[3]) && comment.classList.contains('noncollapsed')) {
      comment.classList.remove('noncollapsed');
      comment.classList.add('collapsed');
      var opener = entry.querySelector('.tagline a.expand');
      if (opener) opener.textContent = '[+]';
    }
    // A comment listed on a profile (or any list that is not a discussion) is drawn
    // as a card, like the posts around it.
    if (!comment.closest('.commentarea') && !isCommentsPage()) {
      if (drawListedComment(comment, entry)) return;
    }
    // Picture links in what was written become small pictures (on Reddit's own page too).
    var written = entry.querySelector('.usertext-body .md');
    if (written) inlinePictures(written, !!doc.querySelector('.linklisting > .thing.link.over18, .linklisting > .thing.link[data-nsfw="true"]'), true);
    // The whole top line of a folded comment opens it, not only the small [+]. The
    // name on an open comment is a link to that person's profile and is left alone.
    var tagline = entry.querySelector('.tagline');
    var toggle = function () {
      var opener = tagline && tagline.querySelector('a.expand');
      if (opener) opener.click();
    };
    if (tagline) {
      tagline.addEventListener('click', function (e) {
        if (!comment.classList.contains('collapsed')) return;
        if (e.target.closest && e.target.closest('a.expand, a.numchildren')) return;   // these do it themselves
        e.preventDefault();
        toggle();
      });
    }
    // A tap on what they wrote does nothing: only the arrow at the end of the top
    // line, which is Reddit's own "[–]" drawn as an arrow, folds a comment. (The
    // words are still a place to tap in their own right, so that the browser does
    // not hand a tap on them to the nearest link: see commentNode.)
    var words = childWithClass(entry, 'usertext');
    if (words) words.addEventListener('click', function () {});
    var buttons = childWithClass(entry, 'buttons');
    if (!buttons) return;

    var bar = el('div', 'ember-actions');
    entry.insertBefore(bar, buttons);
    var fullname = comment.getAttribute('data-fullname') || '';
    if (fullname) {
      var info = { fullname: fullname, vote: markupVote(childWithClass(comment, 'midcol'), entry), base: null };
      applyRecalled(info);
      // Reddit writes the comment's score three ways and shows the one that matches
      // these names, so the "points" line follows the vote.
      bar.appendChild(voteBox(info, false, function (vote) {
        entry.classList.toggle('likes', vote === 1);
        entry.classList.toggle('dislikes', vote === -1);
        entry.classList.toggle('unvoted', vote === 0);
      }));
    }
    markButtons(buttons, keepOnComment);
    bar.appendChild(buttons);
  }

  /**
   * A comment in a list on one of Reddit's own pages (someone's profile with Fast
   * loading switched off): drawn the same way as on Ember's own profile page (see
   * listedCommentNode), from what Reddit wrote for it. Everything Reddit drew for
   * the comment is then hidden.
   *
   * Returns false, leaving Reddit's own drawing in place, if it is not what was expected.
   */
  function drawListedComment(comment, entry) {
    var c = commentFromMarkup(comment);
    var address = comment.getAttribute('data-permalink') || '';
    if (!address) {
      var own = entry.querySelector('ul.flat-list a.bylink');
      if (own) address = own.getAttribute('href') || '';
    }
    var link = parseUrl(address);
    if (!c || !link || !POST_HOSTS.test(link.hostname) || !POST_PATH.test(link.pathname) || !POST_PATH.exec(link.pathname)[3]) return false;
    var parent = childWithClass(comment, 'parent');
    var titleLink = parent && parent.querySelector('a.title');
    var node = listedCommentNode({
      n: c.n, a: c.a, b: c.b, s: c.s, h: c.h, l: c.l, v: c.v, t: c.t, e: c.e,
      sub: comment.getAttribute('data-subreddit') || '',
      lt: titleLink ? titleLink.textContent.trim().slice(0, 300) : '',
      lp: '',
      p: link.pathname,
      x: false
    }, true);
    comment.insertBefore(node, comment.firstChild);
    comment.classList.add('ember-pc-host');
    return true;
  }

  // ------------------------------------------ copies kept on the phone

  // Feeds and posts you opened lately are kept on the phone (in the page's own
  // database), so going back to one shows it at once while Reddit is asked for the
  // newest version. The store is small and looks after itself: at most 120 entries
  // and about 24 MB, nothing older than three days, least recently used out first.
  // "Clear cache" in Settings empties it.

  var CACHE_NAME = 'ember-cache';
  var CACHE_MAX_ITEMS = 120;
  var CACHE_MAX_CHARS = 24000000;
  var CACHE_MAX_ITEM_CHARS = 1500000;
  var CACHE_MAX_AGE = 3 * 24 * 60 * 60 * 1000;
  var cacheOpening = null;
  var cacheAnswered = false;
  var cacheBroken = false;

  function cacheDb() {
    if (cacheOpening) return cacheOpening;
    cacheOpening = new Promise(function (resolve) {
      try {
        var request = indexedDB.open(CACHE_NAME, 1);
        request.onupgradeneeded = function () {
          var db = request.result;
          // "meta" holds each entry's age and size; "body" holds the entry itself.
          // Keeping them apart means tidying up never has to read the big part.
          if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
          if (!db.objectStoreNames.contains('body')) db.createObjectStore('body', { keyPath: 'k' });
        };
        request.onsuccess = function () { resolve(request.result); };
        request.onerror = function () { resolve(null); };
        request.onblocked = function () { resolve(null); };
      } catch (e) {
        resolve(null);
      }
    });
    return cacheOpening;
  }

  /** Resolves with { t: when it was saved, v: the value }, or null. Never rejects. */
  function cacheGet(key) {
    var answer = cacheDb().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(['meta', 'body'], 'readwrite');
          var metaStore = tx.objectStore('meta');
          var found = null;
          var asked = metaStore.get(key);
          asked.onsuccess = function () {
            var meta = asked.result;
            if (!meta || !(Date.now() - meta.t < CACHE_MAX_AGE)) return;
            var body = tx.objectStore('body').get(key);
            body.onsuccess = function () {
              if (!body.result) return;
              try { found = { t: meta.t, v: JSON.parse(body.result.s) }; } catch (e) { found = null; }
              if (found) {
                meta.u = Date.now();
                metaStore.put(meta);
              }
            };
          };
          tx.oncomplete = function () { resolve(found); };
          tx.onerror = tx.onabort = function () { resolve(found); };
        } catch (e) {
          resolve(null);
        }
      });
    });
    // A database that is slow to open must never hold a page up, and one that did
    // not answer once is not waited for again on this page.
    if (cacheBroken) return Promise.resolve(null);
    var giveUp = new Promise(function (resolve) {
      setTimeout(function () {
        if (!cacheAnswered) cacheBroken = true;
        resolve(null);
      }, 600);
    });
    answer.then(function () { cacheAnswered = true; });
    return Promise.race([answer, giveUp]).catch(function () { return null; });
  }

  function cachePut(key, value) {
    var text;
    try { text = JSON.stringify(value); } catch (e) { return; }
    if (!text || text.length > CACHE_MAX_ITEM_CHARS) return;
    cacheDb().then(function (db) {
      if (!db) return;
      try {
        var now = Date.now();
        var tx = db.transaction(['meta', 'body'], 'readwrite');
        tx.objectStore('meta').put({ k: key, t: now, u: now, n: text.length });
        tx.objectStore('body').put({ k: key, s: text });
        tx.oncomplete = function () { cacheTidy(db); };
        tx.onerror = tx.onabort = function () { /* full or broken: go without */ };
      } catch (e) { /* go without */ }
    });
  }

  function cacheDelete(key) {
    cacheDb().then(function (db) {
      if (!db) return;
      try {
        var tx = db.transaction(['meta', 'body'], 'readwrite');
        tx.objectStore('meta').delete(key);
        tx.objectStore('body').delete(key);
      } catch (e) { /* ignore */ }
    });
  }

  /** Forgets every copy whose name starts with one of `starts`. */
  function cacheDeleteStarting(starts) {
    cacheDb().then(function (db) {
      if (!db) return;
      try {
        var tx = db.transaction(['meta', 'body'], 'readwrite');
        var asked = tx.objectStore('meta').getAllKeys();
        asked.onsuccess = function () {
          (asked.result || []).forEach(function (key) {
            if (!starts.some(function (start) { return String(key).indexOf(start) === 0; })) return;
            tx.objectStore('meta').delete(key);
            tx.objectStore('body').delete(key);
          });
        };
      } catch (e) { /* ignore */ }
    });
  }

  /** Keeps the store inside its limits. */
  function cacheTidy(db) {
    try {
      var tx = db.transaction(['meta', 'body'], 'readwrite');
      var metaStore = tx.objectStore('meta');
      var bodyStore = tx.objectStore('body');
      var all = metaStore.getAll();
      all.onsuccess = function () {
        var list = all.result || [];
        var now = Date.now();
        var total = 0;
        var keep = [];
        for (var i = 0; i < list.length; i++) {
          if (now - list[i].t < CACHE_MAX_AGE) {
            keep.push(list[i]);
            total += list[i].n || 0;
          } else {
            metaStore.delete(list[i].k);
            bodyStore.delete(list[i].k);
          }
        }
        keep.sort(function (a, b) { return (a.u || 0) - (b.u || 0); });
        while (keep.length > CACHE_MAX_ITEMS || total > CACHE_MAX_CHARS) {
          var oldest = keep.shift();
          total -= oldest.n || 0;
          metaStore.delete(oldest.k);
          bodyStore.delete(oldest.k);
        }
      };
    } catch (e) { /* tidy next time */ }
  }

  /** Empties the store. Resolves with roughly how many bytes that was. */
  function cacheClear() {
    return cacheDb().then(function (db) {
      if (!db) return 0;
      return new Promise(function (resolve) {
        var total = 0;
        try {
          var tx = db.transaction(['meta', 'body'], 'readwrite');
          var all = tx.objectStore('meta').getAll();
          all.onsuccess = function () {
            var list = all.result || [];
            for (var i = 0; i < list.length; i++) total += list[i].n || 0;
            tx.objectStore('meta').clear();
            tx.objectStore('body').clear();
          };
          tx.oncomplete = function () { resolve(total); };
          tx.onerror = tx.onabort = function () { resolve(0); };
        } catch (e) {
          resolve(0);
        }
      });
    }).catch(function () { return 0; });
  }

  /** Settings > Clear cache: the saved feeds and posts, and the feeds kept for Back. */
  function clearCache(run) {
    // At once, before anything that takes time: what is kept for Back and for the
    // menu (in this page and, through the number, in every other page) is void.
    var dropped = 0;
    try { localStorage.setItem(GEN_KEY, String(generation() + 1)); } catch (e) { /* ignore */ }
    try {
      var gone = [];
      for (var k = 0; k < sessionStorage.length; k++) {
        var kept = sessionStorage.key(k);
        if (kept && (kept.indexOf(FEED_PREFIX) === 0 || kept === PLACES_KEY)) gone.push(kept);
      }
      for (k = 0; k < gone.length; k++) {
        dropped += (sessionStorage.getItem(gone[k]) || '').length;
        sessionStorage.removeItem(gone[k]);
      }
    } catch (e) { /* ignore */ }
    var slow = new Promise(function (resolve) { setTimeout(function () { resolve(0); }, 3000); });
    Promise.race([cacheClear(), slow]).then(function (freed) {
      freed += dropped;
      try {
        var names = [];
        for (var i = 0; i < sessionStorage.length; i++) {
          var name = sessionStorage.key(i);
          if (name && name.indexOf(FEED_PREFIX) === 0) names.push(name);
        }
        for (i = 0; i < names.length; i++) {
          freed += (sessionStorage.getItem(names[i]) || '').length;
          sessionStorage.removeItem(names[i]);
        }
      } catch (e) { /* ignore */ }
      tellApp({ t: 'cache', run: run, freed: freed });
    });
  }

  // ------------------------------------------------------- a post's screen

  // A post opens on top of the page you were on, inside the same page: the card
  // you tapped is shown at once (title, thumbnail and score are already known),
  // and the comments are drawn underneath from the data Reddit sends for the post
  // (one request, with your login), not from a whole web page. Nothing is loaded
  // before you tap. The feed stays as it was underneath, so Back is instant and
  // returns to the same place.
  //
  // Each open post is one "view". Opening one adds an entry to the page's history,
  // so the phone's Back button closes it again.

  // The address of a post, with or without one comment picked out. Reddit's codes
  // for posts and comments grow with time: comments had 7 characters for years and
  // have had 13 since 2026. (Up to 1.25 only 12 were allowed for here, so every newer
  // comment seemed to have no address: no Context, no "Continue this thread".) There
  // is room to spare now. MainActivity.FAST_POST must allow for the same.
  var POST_PATH = /^\/(?:(?:r|user|u)\/[A-Za-z0-9_-]{2,24}\/)?comments\/([a-z0-9]{2,20})(?:\/([^\/]*))?(?:\/([a-z0-9]{2,20}))?\/?$/;
  var POST_HOSTS = /^(old\.|www\.|new\.|np\.)?reddit\.com$/;
  var POST_FRESH_MS = 60 * 1000;      // a copy saved this recently is not asked for again
  // The orders comments can be in. Every post opens in the first one, whatever the
  // subreddit suggests and whatever your Reddit preferences say: Ember names the
  // order in each request, so Reddit never chooses. Picking another order changes
  // the post on screen only.
  var SORTS = [
    ['top', 'Top'], ['confidence', 'Best'], ['new', 'New'],
    ['controversial', 'Controversial'], ['old', 'Old'], ['qa', 'Q&A']
  ];
  var FIRST_SORT = SORTS[0][0];

  var posts = [];           // the posts open over this page, the one in front last
  var basePost = null;      // the post this whole page is for, on a post's own address
  var postSeq = 0;
  var baseSeq = 0;          // the history number this page itself started with

  try {
    if (history.state && history.state.ember === 'post') baseSeq = postSeq = history.state.n || 0;
  } catch (e) { /* ignore */ }

  function canOverlay() {
    // (While posts are being shown as Reddit's own pages, a tap loads the page instead.)
    return !options.off.post && !!(window.history && history.pushState && window.fetch && doc.body);
  }

  /** What a link to a post points at, or null when the link is something else. */
  function postTarget(href) {
    var url = parseUrl(href || '');
    if (!url || url.protocol !== 'https:' || !POST_HOSTS.test(url.hostname)) return null;
    var match = POST_PATH.exec(url.pathname);
    if (!match) return null;
    var context = parseInt(url.searchParams.get('context'), 10);
    var sort = url.searchParams.get('sort') || '';
    var known = false;
    for (var i = 0; i < SORTS.length; i++) if (SORTS[i][0] === sort) known = true;
    return {
      path: url.pathname.replace(/\/?$/, '/'),
      id: match[1],
      focus: match[3] || '',                      // one comment picked out, if any
      context: (match[3] && context > 0 && context <= 8) ? context : 0,
      sort: known ? sort : ''
    };
  }

  /**
   * A post's address with Top named as the order of its comments, for when it
   * will open as one of Reddit's own pages (which would otherwise use whatever
   * order the subreddit or the account prefers). An address that already names
   * an order, or is not a post's, comes back as it was.
   */
  function withTop(href) {
    var url = parseUrl(href || '');
    if (!url || url.protocol !== 'https:' || !POST_HOSTS.test(url.hostname) || !POST_PATH.test(url.pathname)) return href;
    if (url.searchParams.get('sort')) return href;
    url.searchParams.set('sort', FIRST_SORT);
    return url.href;
  }

  function postKey(view) {
    var t = view.target;
    // The order is part of the name a copy is saved under, so a copy in one order
    // is never shown for another.
    return 'post:' + t.id + (t.focus ? ':' + t.focus + ':' + t.context : '') + '?' + (view.sort || FIRST_SORT);
  }

  /**
   * Something on this post was written, changed or deleted: every saved copy of it
   * is out of date, whether of the whole thread or of one conversation in it.
   */
  function dropCopies(view) {
    dropCopiesOf(view.target.id);
  }

  function dropCopiesOf(id) {
    cacheDeleteStarting(['post:' + id + '?', 'post:' + id + ':']);
    // Nor is a copy that arrived before the change offered any more, here or in a
    // screen of the same post underneath.
    openViews().forEach(function (view) {
      if (view.target.id !== id) return;
      view.pending = null;
      view.news.textContent = '';
    });
  }

  /** Every post's screen there is now: the ones open over this page, and the page itself where it is a post's own. */
  function openViews() {
    return basePost ? [basePost].concat(posts) : posts.slice();
  }

  function postAddress(view) {
    var t = view.target;
    return t.path + '.json?raw_json=1' + (t.context ? '&context=' + t.context : '') +
      '&sort=' + (view.sort || FIRST_SORT);
  }

  function points(n) {
    return n === 1 ? '1 point' : shortCount(n) + ' points';
  }

  // ---- Reddit's data, cut down to what is shown

  /** A flair from Reddit's data, as the same list of pieces readFlair() gives. */
  function flairFromJson(rich, plain) {
    var parts = [];
    if (rich && rich.length) {
      for (var i = 0; i < rich.length && parts.length < 24; i++) {
        if (rich[i].e === 'emoji' && httpsOnly(rich[i].u)) parts.push({ img: rich[i].u });
        else if (rich[i].e === 'text' && rich[i].t && rich[i].t.trim()) parts.push({ text: String(rich[i].t) });
      }
    } else if (plain) {
      var clean = String(plain).replace(EMOJI_CODE, ' ').replace(/\s+/g, ' ').trim();
      if (clean) parts.push({ text: clean });
    }
    return parts;
  }

  /** The details of a post, from Reddit's data, in the form cards are drawn from. */
  function infoFromJson(p) {
    var vote = p.likes === true ? 1 : (p.likes === false ? -1 : 0);
    var info = {
      fullname: p.name || '',
      title: p.title || '',
      url: p.url_overridden_by_dest || p.url || '',
      permalink: p.permalink || '',
      subreddit: p.subreddit || '',
      author: p.author || '',
      time: (p.created_utc || 0) * 1000,
      comments: typeof p.num_comments === 'number' ? p.num_comments : NaN,
      domain: (p.domain || '').toLowerCase(),
      self: !!p.is_self,
      gallery: !!p.is_gallery,
      nsfw: !!p.over_18,
      spoiler: !!p.spoiler,
      stickied: !!p.stickied,
      flair: flairFromJson(p.link_flair_richtext, p.link_flair_text),
      thumb: httpsOnly(p.thumbnail),
      vote: vote,
      base: (p.hide_score || typeof p.score !== 'number') ? null : p.score - vote,
      ratio: (p.hide_score || !(p.upvote_ratio > 0 && p.upvote_ratio <= 1)) ? undefined : p.upvote_ratio,
      saved: !!p.saved
    };
    learnOrigins(info, p);
    var media = null;
    try { media = mediaFromPost(p); } catch (e) { media = null; }
    if (media) info.media = media;
    if (!info.thumb && info.spoiler && !info.self) {
      try { info.thumb = standInThumb(p) || ''; } catch (e) { info.thumb = ''; }
    }
    return info;
  }

  // Your account's number, if something you wrote was among Reddit's answers: only so
  // that it can be taken out of a sample of this page (see scrubSample).
  var myIdSeen = '';
  function noteMyId(author, id) {
    if (!myIdSeen && /^t2_[a-z0-9]{2,20}$/.test(id) && isMe(author)) myIdSeen = id;
  }

  /**
   * What someone wrote, as Reddit's data gives it (`key` is its field: a comment's
   * body_html, a post's selftext_html), with one thing added. For a GIF put in with
   * Reddit's own buttons, the data names a small silent video of the same GIF beside
   * the words ("media_metadata"), many times lighter than the GIF itself. Its address
   * is written on the picture, or on the link that stands for it, as "data-mp4", so
   * that it stays with the words wherever they are kept and drawn (see inlinePictures).
   */
  function writtenHtml(d, key) {
    var html = typeof d[key] === 'string' ? d[key] : '';
    var all = html && d.media_metadata && typeof d.media_metadata === 'object' ? d.media_metadata : null;
    for (var id in all) {
      var it = all[id];
      var gif = it && it.status === 'valid' && it.s ? httpsOnly(it.s.gif) : '';
      var mp4 = gif ? redditClip(it.s.mp4) : '';
      if (!mp4) continue;
      var mark = ' data-mp4="' + mp4.replace(/&/g, '&amp;').replace(/"/g, '%22') + '"';
      // (Reddit writes the "&" in an address either way.)
      [gif, gif.replace(/&/g, '&amp;')].forEach(function (address, i, both) {
        if (i && address === both[0]) return;
        ['src', 'href'].forEach(function (where) {
          var said = where + '="' + address + '"';
          html = html.split(said).join(said + mark);
        });
      });
    }
    return html;
  }

  /** The address of a GIF kept as a silent video on Reddit's own picture sites, or ''. */
  function redditClip(address) {
    var u = parseUrl(httpsOnly(address));
    return u && /^(external-)?preview\.redd\.it$/.test(u.hostname) && /[?&]format=mp4(&|$)/.test(u.search) ? u.href : '';
  }

  function slimComment(d) {
    noteMyId(d.author, d.author_fullname);
    var vote = d.likes === true ? 1 : (d.likes === false ? -1 : 0);
    var flair = d.author_flair_text ? String(d.author_flair_text).replace(EMOJI_CODE, ' ').replace(/\s+/g, ' ').trim() : '';
    return {
      k: 'c',
      n: d.name || '',
      a: d.author || '[deleted]',
      b: writtenHtml(d, 'body_html'),
      // (The words as typed, kept only for your own comments: for editing them.)
      m: (typeof d.body === 'string' && isMe(d.author)) ? d.body : undefined,
      s: typeof d.score === 'number' ? d.score : null,
      h: !!d.score_hidden,
      l: vote,
      v: !!d.saved,
      t: (d.created_utc || 0) * 1000,
      e: !!d.edited,
      o: !!d.is_submitter,
      d: d.distinguished || '',
      p: !!d.stickied,
      f: flair.slice(0, 40),
      c: !!d.collapsed,
      r: slimListing(d.replies)
    };
  }

  function slimMore(d) {
    return { k: 'm', id: d.id || '', ids: (d.children || []).slice(0), c: d.count || 0, p: d.parent_id || '' };
  }

  // Reddit sends a comment in one of two forms. The full form has a field for each
  // thing about it (author, body_html, score...). The short form, which an answer
  // to an action can have for a login kept in the browser's cookies, has only a few
  // fields ("id", "parent") and the comment as a ready-made piece of Reddit's own
  // page ("content"). Every answer with comments in it is read through readThings(),
  // which takes both. A comment that is in neither form is never drawn as an empty
  // one: it is counted as unreadable, and the screen says so.

  var COMMENT_NAME = /^t1_[a-z0-9]{1,20}$/;

  /**
   * A comment as Reddit's own pages draw it (a ".thing"), in the form slimComment()
   * gives. The one reader of Reddit's comment markup, for its pages and for the
   * short form alike. Null when it is not a comment with its words.
   */
  function commentFromMarkup(thing) {
    var entry = childWithClass(thing, 'entry');
    var line = entry && entry.querySelector('.tagline');
    var words = entry && entry.querySelector('.usertext-body .md');
    if (!line || !words) return null;
    var writer = line.querySelector('a.author, span.author');
    var is = function (name) { return !!writer && writer.classList.contains(name); };
    var time = line.querySelector('time:not(.edited-timestamp)');
    var vote = markupVote(childWithClass(thing, 'midcol'), entry);
    var base = null;
    var scores = line.querySelectorAll('.score');
    for (var i = 0; i < scores.length; i++) {
      // Reddit writes the score three ways; the "unvoted" one is the score without your vote.
      if (!scores[i].classList.contains('unvoted')) continue;
      base = parseCount(scores[i].getAttribute('title'));
      if (base === null) base = parseCount(scores[i].textContent);
    }
    var flair = line.querySelector('.flair');
    // (With a comment of your own Reddit sends the words as you typed them, in its box for editing.)
    var typed = entry.querySelector('.usertext-edit textarea[name="text"]');
    var name = thing.getAttribute('data-fullname') || '';
    noteMyId(thing.getAttribute('data-author'), thing.getAttribute('data-author-fullname'));
    return {
      k: 'c',
      n: COMMENT_NAME.test(name) ? name : '',
      a: thing.getAttribute('data-author') || (writer ? writer.textContent.trim() : '') || '[deleted]',
      b: '<div class="md">' + words.innerHTML + '</div>',
      m: typed ? typed.textContent : undefined,
      s: base === null ? null : base + vote,
      h: base === null,
      l: vote,
      v: thing.classList.contains('saved'),
      t: time ? Date.parse(time.getAttribute('datetime')) || 0 : 0,
      e: !!line.querySelector('.edited-timestamp'),
      o: is('submitter'),
      d: is('admin') ? 'admin' : (is('moderator') ? 'moderator' : ''),
      p: thing.classList.contains('stickied') || !!line.querySelector('.stickied-tagline'),
      f: flair ? flair.textContent.replace(EMOJI_CODE, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) : '',
      c: thing.classList.contains('collapsed'),
      r: []
    };
  }

  /** "load more comments" and "continue this thread" as Reddit's own pages draw them, in the form slimMore() gives. */
  function moreFromMarkup(thing, parent) {
    var entry = childWithClass(thing, 'entry') || thing;
    var name = /^t1_([a-z0-9]{1,20})$/.exec(thing.getAttribute('data-fullname') || '');
    var button = entry.querySelector('.morecomments a[onclick]');
    var asks = button && /morechildren\(\s*this\s*,\s*'t3_[a-z0-9]+'\s*,\s*'[^']*'\s*,\s*'([a-z0-9,\s]+)'/.exec(button.getAttribute('onclick'));
    if (asks) {
      var ids = asks[1].split(',').map(function (id) { return id.trim(); }).filter(Boolean);
      var count = parseCount((/\(([^)]*)\)/.exec(button.textContent) || [])[1]);
      return { k: 'm', id: name ? name[1] : '', ids: ids, c: count === null ? ids.length : count, p: parent };
    }
    var deeper = entry.querySelector('.deepthread a[href]');
    var to = deeper && postTarget(deeper.getAttribute('href'));
    return to && to.focus ? { k: 'm', id: '_', ids: [], c: 0, p: 't1_' + to.focus } : null;
  }

  /**
   * Reads a list of things from one of Reddit's answers, in either form. Gives
   *   list      what could be read, flat and in order: { item, up: its parent's name }
   *   bad       how many comments (or "load more" lines) could not be read
   *   badIds    the ids of those, as far as Reddit gave them
   *   full, short   how many things came in each form
   */
  function readThings(things) {
    var got = { list: [], bad: 0, badIds: [], full: 0, short: 0 };
    for (var i = 0; i < things.length; i++) {
      var thing = things[i];
      var d = thing && thing.data;
      if (!d || typeof d !== 'object') { got.bad++; continue; }
      if (thing.kind === 't1' && COMMENT_NAME.test(d.name) && typeof d.body_html === 'string') {
        got.full++;
        got.list.push({ item: slimComment(d), up: d.parent_id || '' });
        continue;
      }
      if (thing.kind === 'more' && Array.isArray(d.children)) {
        got.full++;
        got.list.push({ item: slimMore(d), up: d.parent_id || '' });
        continue;
      }
      var before = got.list.length;
      if (typeof d.content === 'string') {
        got.short++;
        readContent(d, got);
      }
      if (got.list.length === before) {
        got.bad++;
        var id = /^(?:t1_)?([a-z0-9]{1,20})$/.exec(String(d.id || d.name || ''));
        if (id) got.badIds.push(id[1]);
      }
    }
    return got;
  }

  /** Reads the piece of a page in one thing of the short form, with anything nested inside it. */
  function readContent(d, got) {
    var html = d.content;
    if (/^\s*&lt;/.test(html)) {
      var box = doc.createElement('textarea');
      box.innerHTML = html;
      html = box.value;
    }
    // (A page of its own that is never shown: nothing in it loads or runs.)
    var all = new DOMParser().parseFromString(html, 'text/html').querySelectorAll('.thing');
    for (var i = 0; i < all.length; i++) {
      var around = all[i].parentElement && all[i].parentElement.closest('.thing');
      var up = around ? around.getAttribute('data-fullname') || '' : (typeof d.parent === 'string' ? d.parent : '');
      var item = commentFromMarkup(all[i]);
      if (item && !item.n && !around) item.n = madeName(d, 't1');
      if (item && !item.n) item = null;
      if (!item) item = moreFromMarkup(all[i], up);
      if (item) { got.list.push({ item: item, up: up }); continue; }
      if (!around) continue;                   // (the outermost is counted by readThings)
      got.bad++;
      var id = /^t1_([a-z0-9]{1,20})$/.exec(all[i].getAttribute('data-fullname') || '');
      if (id) got.badIds.push(id[1]);
    }
  }

  /** Puts a flat list from readThings() in its place: replies under the comment they answer. Gives those with no parent in the list. */
  function nestThings(list) {
    var byName = Object.create(null);
    var roots = [];
    for (var i = 0; i < list.length; i++) if (list[i].item.k === 'c') byName[list[i].item.n] = list[i].item;
    for (i = 0; i < list.length; i++) {
      var above = byName[list[i].up];
      if (above && above !== list[i].item) above.r.push(list[i].item); else roots.push(list[i]);
    }
    return roots;
  }

  /** A comment with nobody's name for it and no words: never to be drawn. (Ember 1.27 and older could make one.) */
  function isHollow(c) {
    return c.k === 'c' && !c.b && !c.me;
  }

  function slimListing(listing) {
    var children = listing && listing.data && listing.data.children;
    var out = [];
    for (var i = 0; children && i < children.length; i++) {
      var thing = children[i];
      if (!thing || !thing.data) continue;
      if (thing.kind !== 't1' && thing.kind !== 'more') continue;
      var read = readThings([thing]);
      nestThings(read.list).forEach(function (root) { out.push(root.item); });
      if (read.bad) out.push({ k: 'x' });         // the screen says that something is missing here
    }
    return out;
  }

  /** Says plainly that a post was deleted or removed, and by whom as far as Reddit tells. '' for one that is still there. */
  function goneWords(p) {
    var by = typeof p.removed_by_category === 'string' ? p.removed_by_category : '';
    var text = typeof p.selftext === 'string' ? p.selftext.trim() : '';
    if (by === 'deleted' || by === 'author') return 'The person who posted this has deleted it.';
    if (by === 'moderator' || by === 'automod_filtered') return 'This post was removed by the subreddit\'s moderators.';
    if (by === 'copyright_takedown') return 'This post was removed after a copyright complaint.';
    if (by) return 'This post was removed by Reddit.';
    if (p.author === '[deleted]' && text === '[deleted]') return 'The person who posted this has deleted it.';
    if (text === '[removed]') return 'This post was removed by the subreddit\'s moderators.';
    return '';
  }

  /** Everything a post's screen needs, from Reddit's answer. Null if it is not a post. */
  function slimPostData(json) {
    var post = json && json[0] && json[0].data && json[0].data.children && json[0].data.children[0];
    if (!post || post.kind !== 't3' || !post.data) return null;
    var p = post.data;
    return {
      info: infoFromJson(p),
      body: writtenHtml(p, 'selftext_html'),
      // (The words as typed, kept only for your own post: for editing it.)
      text: (typeof p.selftext === 'string' && isMe(p.author)) ? p.selftext : undefined,
      locked: !!p.locked,
      archived: !!p.archived,
      gone: goneWords(p),
      comments: slimListing(json[1])
    };
  }

  /** Brings what is known about a post up to date without swapping the object cards hold. */
  function mergeInfo(old, fresh) {
    var fields = ['fullname', 'title', 'url', 'permalink', 'subreddit', 'author', 'time', 'comments',
      'domain', 'self', 'gallery', 'nsfw', 'spoiler', 'stickied', 'flair', 'vote', 'base', 'ratio', 'saved'];
    for (var i = 0; i < fields.length; i++) {
      var value = fresh[fields[i]];
      if (value !== undefined && !(typeof value === 'number' && isNaN(value))) old[fields[i]] = value;
    }
    if (fresh.thumb) old.thumb = fresh.thumb;
    if (fresh.media) old.media = fresh.media;
    if (fresh.from) old.from = fresh.from;
    if (fresh.pics) old.pics = fresh.pics;
    marksKnown.delete(old);
  }

  // ---- text people wrote

  /**
   * Reddit's own rendering of a comment or post text, made safe to put on the
   * page: anything that could run or load by itself is taken out.
   */
  var CLEAN_ATTRIBUTES = {
    href: 1, title: 1, src: 1, alt: 1, width: 1, height: 1, 'class': 1,
    colspan: 1, rowspan: 1, align: 1, start: 1, rel: 1, 'data-mp4': 1      // (see writtenHtml)
  };
  var CLEAN_CLASSES = { md: 1, 'md-spoiler-text': 1 };

  function cleanHtml(html) {
    var fragment = doc.createDocumentFragment();
    if (!html) return fragment;
    // Answers to things you post yourself arrive with their marks still escaped.
    if (/^\s*&lt;/.test(html)) {
      var unescape = doc.createElement('textarea');
      unescape.innerHTML = html;
      html = unescape.value;
    }
    var parsed = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
    var root = parsed.body.firstElementChild;
    if (!root) return fragment;
    var bad = root.querySelectorAll(
      'script, style, iframe, object, embed, form, link, meta, base, svg, math, input, button, textarea, select, ' +
      'video, audio, source, picture, map, area, template, frame, frameset, applet, dialog'
    );
    for (var i = 0; i < bad.length; i++) bad[i].remove();
    var all = root.querySelectorAll('*');
    for (i = 0; i < all.length; i++) {
      var node = all[i];
      // Only the few attributes Reddit's own text uses are kept.
      for (var a = node.attributes.length - 1; a >= 0; a--) {
        var name = node.attributes[a].name.toLowerCase();
        if (!CLEAN_ATTRIBUTES[name]) node.removeAttribute(node.attributes[a].name);
      }
      if (node.hasAttribute('class')) {
        var kept = [];
        for (var c = 0; c < node.classList.length; c++) {
          if (CLEAN_CLASSES[node.classList[c]]) kept.push(node.classList[c]);
        }
        if (kept.length) node.className = kept.join(' '); else node.removeAttribute('class');
      }
      if (node.hasAttribute('href')) {
        var href = node.getAttribute('href') || '';
        if (node.tagName !== 'A' || !/^(https?:|mailto:|\/|#)/i.test(href)) node.removeAttribute('href');
      }
      if (node.hasAttribute('data-mp4') && !redditClip(node.getAttribute('data-mp4'))) node.removeAttribute('data-mp4');
      if (node.tagName === 'IMG') {
        var src = node.getAttribute('src') || '';
        if (!/^https:\/\//i.test(src)) node.remove();
        else node.loading = 'lazy';
      }
    }
    while (root.firstChild) fragment.appendChild(doc.adoptNode(root.firstChild));
    root.textContent = '';
    return fragment;
  }

  function escapeText(text) {
    var holder = doc.createElement('div');
    holder.textContent = text;
    return holder.innerHTML;
  }

  // ---- pictures inside what people wrote
  //
  // A link to a picture or a GIF, in a comment, a post's text or a message, is
  // shown as the picture itself, small, where the link stood:
  //
  //   a bare address (the link's words are the address)   the picture takes its place
  //   a link with words of its own                        the words stay a link, and the
  //                                                       picture goes under the paragraph
  //
  // Which links: Reddit's own picture sites (i.redd.it and preview.redd.it, whose
  // addresses are used exactly as written, since Reddit signs them), Giphy, Tenor,
  // Imgur, and any address that ends in a picture's file name. Videos with sound
  // (Redgifs, Streamable, YouTube, a plain video file) stay links.
  //
  // Nothing is fetched until the picture is about to scroll into view. A link to a
  // GIF's page (giphy.com/gifs/…, tenor.com/view/…, imgur.com/…) does not say where
  // the file is; the app finds that out, once, with the same pieces the viewer uses
  // (note "inline", answered through inlineFound) and remembers it for a while. A
  // GIF moves only while it is on screen, and never has sound. A tap opens it full
  // screen. A picture that will not load gives the link back, as it was.
  //
  // A link inside hidden ("spoiler") text is left alone until the text is uncovered.
  //
  // Sometimes the picture is there already: for a GIF put in with Reddit's own GIF
  // button Reddit sends its own copy of the picture, with a link to the GIF's page on
  // Giphy wrapped around it. A link wrapped around a picture is ONE thing, never two:
  // the picture inside is what is shown, in the same box as all the others, and where
  // the link leads is not shown as well. (Up to 1.29 it was, one under the other.)
  // The small pictures that are part of the words (emotes) are left where they are.
  var INLINE_ASK_HOST = /(^|\.)(giphy\.com|gph\.is|tenor\.com|imgur\.com)$/;
  var INLINE_NEVER_HOST = /(^|\.)(redgifs\.com|streamable\.com)$/;
  var INLINE_SKIP = 'pre, code, table, h1, h2, h3, h4, h5, h6, sup, .ember-inline';
  var PICTURE_HOST = /^(i|preview|external-preview)\.redd\.it$/;
  var EMOTE_SIDE = 64;              // a picture Reddit asks to be drawn no larger than this is one of the words
  var HIDDEN_TEXT = '.md-spoiler-text:not(.revealed)';
  var INLINE_WAIT_MS = 45 * 1000;
  // How far ahead of the screen a picture starts to load: about a screen and a half,
  // so it is usually there by the time you reach it. (350px until 1.23: GIFs came late.)
  var INLINE_AHEAD = '1300px 0px 1300px 0px';
  var BLANK_PICTURE = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  var inlineInfo = new WeakMap();   // the picture's box -> what is known about it
  var inlineWaiting = {};           // number of a question put to the app -> the box
  var inlineSeq = 0;
  var inlineNear = null;            // watches for boxes about to scroll into view
  var inlineSeen = null;            // watches which moving pictures are on screen

  /**
   * What a link's address holds, as far as the address alone says:
   *   { kind: 'picture', src, moving }   a file to show as it is
   *   { kind: 'clip', mp4 }              a GIF kept as a silent video
   *   { kind: 'ask', link }              a page on a GIF site: the app must find the file
   * or null for anything that stays a link.
   */
  function inlineKind(u) {
    if (!u || !/^https?:$/.test(u.protocol)) return null;
    var host = u.hostname.toLowerCase();
    var path = u.pathname;
    var secure = u.protocol === 'https:';
    if (host === 'i.redd.it' || host === 'preview.redd.it' || host === 'external-preview.redd.it') {
      // An old http:// link to i.redd.it is the same file over https.
      var address = pictureFile(u);
      if (host !== 'i.redd.it') {
        if (!secure || !IMAGE_PATH.test(path)) return null;
        // Reddit keeps a GIF's preview as a small silent video when the address says so.
        if (/[?&]format=mp4(&|$)/.test(u.search)) return { kind: 'clip', mp4: u.href };
        address = u.href;
      }
      return address ? { kind: 'picture', src: address, moving: /\.gif$/i.test(path) } : null;
    }
    if (REDDIT_HOST.test(host) || YOUTUBE_HOST.test(host) || INLINE_NEVER_HOST.test(host)) return null;
    if (INLINE_ASK_HOST.test(host)) {
      var asHttps = secure ? u.href : 'https://' + u.href.slice('http://'.length);
      if (/(^|\.)imgur\.com$/.test(host)) {
        // ".gifv" is Imgur's name for a GIF kept as a silent video.
        if (/\.gifv$/i.test(path)) return { kind: 'clip', mp4: asHttps.replace(/\.gifv(?=$|[?#])/i, '.mp4') };
        if (IMAGE_PATH.test(path)) return { kind: 'picture', src: asHttps, moving: /\.gif$/i.test(path) };
        // An ".mp4" there may have sound; the app knows how to tell.
      } else if (/(^|\.)tenor\.com$/.test(host) && IMAGE_PATH.test(path)) {
        return secure ? { kind: 'picture', src: u.href, moving: /\.gif$/i.test(path) } : null;
      }
      return { kind: 'ask', link: asHttps };
    }
    if (secure && IMAGE_PATH.test(path)) return { kind: 'picture', src: u.href, moving: /\.gif$/i.test(path) };
    return null;
  }

  /** Are the link's words nothing but an address (its own, or near enough)? */
  function inlineBare(link, u) {
    var words = (link.textContent || '').trim();
    if (!words) return !link.querySelector('img');
    // (What Reddit's own pages write for a picture put in with its picture button.)
    if (/^<(image|gif|img)>$/i.test(words)) return true;
    if (/\s/.test(words)) return false;
    var raw = link.getAttribute('href') || '';
    if (words === raw || words === u.href) return true;
    if (!/^(https?:\/\/|www\.)/i.test(words)) return false;
    var said = parseUrl(/^www\./i.test(words) ? 'https://' + words : words);
    return !!said && said.hostname.toLowerCase().replace(/^www\./, '') === u.hostname.toLowerCase().replace(/^www\./, '');
  }

  function inlineWatchers() {
    if (inlineNear || !window.IntersectionObserver) return !!inlineNear;
    inlineNear = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (!entries[i].isIntersecting) continue;
        inlineNear.unobserve(entries[i].target);
        var known = inlineInfo.get(entries[i].target);
        if (known && known.wake) known.wake();
        else inlineLoad(entries[i].target);
      }
    }, { rootMargin: INLINE_AHEAD });
    inlineSeen = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) inlineOnScreen(entries[i].target, entries[i].isIntersecting);
    }, { threshold: 0.15 });
    return true;
  }

  /** Is this one of the small pictures that are part of the words: Reddit's own emotes, or a subreddit's? */
  function isEmote(img) {
    var u = parseUrl(img.getAttribute('data-ember-held') || img.getAttribute('src') || '');
    if (u && /(^|\.)redditstatic\.com$/.test(u.hostname)) return true;
    // (What people upload, and Reddit's copies of GIFs, are pictures however small.)
    if (u && PICTURE_HOST.test(u.hostname)) return false;
    var w = parseInt(img.getAttribute('width'), 10) || 0;
    var h = parseInt(img.getAttribute('height'), 10) || 0;
    return (w > 0 || h > 0) && w <= EMOTE_SIDE && h <= EMOTE_SIDE;
  }

  /** The pictures (not emotes) that are in this link already. */
  function picturesIn(link) {
    return Array.prototype.filter.call(link.querySelectorAll('img'), function (img) { return !isEmote(img); });
  }

  /** The lighter form Reddit gives of a GIF, when its address came with the words (see writtenHtml). */
  function lighter(what, node) {
    var mp4 = what && what.kind === 'picture' && what.moving ? redditClip(node.getAttribute('data-mp4')) : '';
    return mp4 ? { kind: 'clip', mp4: mp4, gif: what.src } : what;
  }

  /** What to show for a picture that is in the words already: exactly that one, from the address Reddit gave it. */
  function readyKind(img) {
    var u = parseUrl(img.getAttribute('data-ember-held') || img.getAttribute('src') || '');
    if (!u || u.protocol !== 'https:') return null;
    return lighter({ kind: 'picture', src: u.href, moving: /\.gif$/i.test(u.pathname) }, img);
  }

  /** A picture in hidden text must not be fetched, let alone seen, before the text is uncovered. */
  function holdBack(img) {
    var src = img.getAttribute('src');
    if (!src || img.hasAttribute('data-ember-held')) return;
    img.setAttribute('data-ember-held', src);
    img.setAttribute('src', BLANK_PICTURE);
  }

  /** Hidden text has been uncovered: what was held back in it is shown now. */
  function uncovered(hidden) {
    var theirs = !isShell && !hidden.closest('.ember-post');
    // (A link around the hidden text was left alone with it.)
    var around = hidden.closest('a[href]');
    inlinePictures((around && around.parentNode) || hidden, hidden.getAttribute('data-ember-x') === '1', theirs);
    // Whatever did not become a small picture is at least put back as it was.
    var held = hidden.querySelectorAll('img[data-ember-held]');
    for (var i = 0; i < held.length; i++) {
      held[i].setAttribute('src', held[i].getAttribute('data-ember-held'));
      held[i].removeAttribute('data-ember-held');
    }
  }

  /** A link with its address for words, as people paste them: what stands there if the picture will not load. */
  function addressLink(href) {
    var link = el('a', '', href);
    link.href = href;
    return link;
  }

  /**
   * Turns the picture links inside `root` (a cleaned comment, post text or message),
   * and the pictures Reddit has put there itself, into small pictures. `nsfw` says the
   * post they belong to is marked NSFW, so that the blur switch in Settings covers them
   * too. `theirs`: this is one of Reddit's own pages, and its script uncovers hidden text.
   */
  function inlinePictures(root, nsfw, theirs) {
    if (!root || !root.querySelectorAll || !inlineWatchers()) return;
    var found = root.querySelectorAll('a[href], img');
    var lastUnder = new WeakMap();    // a paragraph -> the last picture put under it
    for (var i = 0; i < found.length; i++) {
      var link = found[i].tagName === 'A' ? found[i] : null;
      var ready = link ? picturesIn(link) : [found[i]];        // the pictures that are there already
      var skip = ready.length ? 'pre, code, .ember-inline' : INLINE_SKIP;
      if (!root.contains(found[i]) || found[i].closest(skip)) continue;      // (not there: dealt with already, with its link)
      if (link) {
        if (goesNowhere(link)) continue;
      } else {
        // One on its own, with no link around it. (One inside a link is looked at with the link.)
        var on = parseUrl(found[i].getAttribute('data-ember-held') || found[i].getAttribute('src') || '');
        if (found[i].closest('a[href]') || isEmote(found[i]) || !on || !PICTURE_HOST.test(on.hostname)) continue;
      }
      var hidden = found[i].closest(HIDDEN_TEXT);
      // (Or only the picture is hidden, inside the link.)
      for (var h = 0; h < ready.length && !hidden; h++) hidden = ready[h].closest(HIDDEN_TEXT);
      if (hidden) {
        // Uncovered later by a tap (see beforeTap), and looked at again then.
        if (nsfw) hidden.setAttribute('data-ember-x', '1');
        if (!theirs) ready.forEach(holdBack);
        continue;
      }
      var u = link && /^https?:\/\//i.test(link.getAttribute('href') || '') ? parseUrl(link.getAttribute('href')) : null;
      // Each picture that is there gets its own box; a link with none gets one for what it leads to.
      var shows = [];
      ready.forEach(function (img) { var kind = readyKind(img); if (kind) shows.push({ img: img, what: kind }); });
      if (!shows.length) {
        var led = u ? lighter(inlineKind(u), link) : null;
        if (!led) continue;
        shows.push({ img: null, what: led });
      }
      var taken = !!shows[0].img;
      // Nothing left in the link but the pictures: the boxes take its place.
      var bare = !link || (taken ? !link.textContent.trim() && link.querySelectorAll('img').length === shows.length : inlineBare(link, u));
      var para = bare ? null : link.closest('p, li, blockquote');
      var place = doc.createDocumentFragment();
      for (var n = 0; n < shows.length; n++) {
        var what = shows[n].what;
        // (The link leads to the page of the one picture in it; a second one only has an address of its own.)
        var href = what.link || (u && n === 0 ? u.href : (what.gif || what.src));
        var box = el('span', 'ember-inline');
        box.setAttribute('role', 'button');
        box.setAttribute('aria-label', 'Picture. Opens full screen.');
        if (nsfw) box.setAttribute('data-nsfw', '1');
        // `link` is what comes back if the picture will not load.
        inlineInfo.set(box, { what: what, shown: null, link: taken && bare ? addressLink(href) : link, href: href, bare: bare, state: 'wait', media: null, timer: 0 });
        box.addEventListener('click', inlineTapped);
        if (bare) {
          place.appendChild(box);
        } else {
          // The words stay where they are, and words in the same link stay a link; the
          // picture is taken out of it (it is shown once, in the box) and goes under
          // their paragraph.
          if (shows[n].img) shows[n].img.remove();
          box.classList.add('ember-inline-under');
          if (!para || !root.contains(para) || para === root) {
            var behind = n ? shows[n - 1].box : link;
            behind.parentNode.insertBefore(box, behind.nextSibling);
          } else if (para.tagName === 'P') {
            var after = lastUnder.get(para) || para;
            after.parentNode.insertBefore(box, after.nextSibling);
            lastUnder.set(para, box);
          } else {
            para.appendChild(box);
          }
        }
        shows[n].box = box;
      }
      if (bare) found[i].parentNode.replaceChild(place, found[i]);
      for (var m = 0; m < shows.length; m++) inlineNear.observe(shows[m].box);
    }
  }

  function inlineTapped(event) {
    // Never the link underneath, never a fold, never the post a listed comment leads to.
    event.preventDefault();
    event.stopPropagation();
    var s = inlineInfo.get(event.currentTarget);
    if (!s) return;
    var what = s.shown || s.what;
    var info = { url: s.href, permalink: s.href, thumb: '' };
    if (s.what.kind === 'ask') {
      // The viewer finds the file itself (remembered from a moment ago), all of it if there are several.
      info.kind = 'hosted';
    } else if (what.kind === 'clip') {
      info.kind = 'clip';
      info.media = { type: 'video', hls: '', dash: '', mp4: what.mp4, gif: what.gif || '', w: 0, h: 0, loops: true, guessed: false };
    } else {
      info.kind = 'image';
      info.media = { type: 'images', items: [{ src: what.src, full: what.src, w: 0, h: 0 }] };
    }
    noteAddress(s.href);
    openViewer(info);
  }

  /** The box is about to be seen: fetch what it shows, or ask the app where that is. */
  function inlineLoad(box) {
    var s = inlineInfo.get(box);
    if (!s || s.state !== 'wait') return;
    s.state = 'loading';
    if (s.what.kind !== 'ask') {
      inlineShow(box, s.what);
      return;
    }
    var id = ++inlineSeq;
    if (!tellApp({ t: 'inline', id: id, url: s.what.link })) {
      inlineFailed(box);
      return;
    }
    inlineWaiting[id] = box;
    s.timer = setTimeout(function () {
      if (inlineWaiting[id] !== box) return;
      delete inlineWaiting[id];
      inlineFailed(box);
    }, INLINE_WAIT_MS);
  }

  /** The app's answer to an "inline" note: { id, ok, kind, src | mp4, other, gif }. */
  function inlineFound(answer) {
    if (!answer || typeof answer.id !== 'number') return;
    var box = inlineWaiting[answer.id];
    delete inlineWaiting[answer.id];
    var s = box ? inlineInfo.get(box) : null;
    if (!s || s.state !== 'loading') return;
    clearTimeout(s.timer);
    if (answer.ok && answer.kind === 'clip' && httpsOnly(answer.mp4)) {
      inlineShow(box, { kind: 'clip', mp4: answer.mp4, other: httpsOnly(answer.other) || '', gif: httpsOnly(answer.gif) || '' });
    } else if (answer.ok && answer.kind === 'picture' && httpsOnly(answer.src)) {
      inlineShow(box, { kind: 'picture', src: answer.src, moving: /\.(gif|webp)(?=$|[?#])/i.test(answer.src) });
    } else {
      inlineFailed(box);
    }
  }

  function inlineShow(box, what) {
    var s = inlineInfo.get(box);
    if (!s) return;
    s.shown = what;
    if (what.kind === 'clip') inlineVideo(box, s, [what.mp4, what.other || ''].filter(function (a) { return !!httpsOnly(a); }), what.gif || '');
    else inlinePicture(box, s, what.src, !!what.moving);
  }

  function inlineShown(box, s) {
    if (s.state !== 'loading') return;
    s.state = 'shown';
    box.classList.add('ember-inline-shown');
  }

  function inlinePicture(box, s, address, moving) {
    var img = doc.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.draggable = false;
    img.addEventListener('load', function () {
      if (s.media !== img || s.frozen) return;
      inlineShown(box, s);
    });
    img.addEventListener('error', function () {
      // (Also a GIF that will not come back after its rest off screen.)
      if (s.media === img && (!s.frozen || img.getAttribute('src') !== BLANK_PICTURE)) inlineFailed(box);
    });
    box.textContent = '';
    box.appendChild(img);
    s.media = img;
    s.moving = moving;
    s.address = address;
    s.frozen = false;
    img.src = address;
    if (moving) inlineSeen.observe(box);
  }

  function inlineVideo(box, s, addresses, gif) {
    var video = doc.createElement('video');
    var at = 0;
    video.muted = true;
    video.defaultMuted = true;
    video.loop = true;
    video.playsInline = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('disableremoteplayback', '');
    video.disablePictureInPicture = true;
    video.controls = false;
    video.preload = 'auto';
    function giveUp() {
      if (s.media !== video) return;
      inlineSeen.unobserve(box);
      // The same clip as a GIF, when there is one; else the link comes back.
      if (gif) {
        s.shown = { kind: 'picture', src: gif, moving: true };
        inlinePicture(box, s, gif, true);
      } else {
        inlineFailed(box);
      }
    }
    s.giveUp = giveUp;
    video.addEventListener('loadeddata', function () {
      if (s.media !== video) return;
      video.style.width = video.style.height = '';
      inlineShown(box, s);
    });
    video.addEventListener('error', function () {
      if (s.media !== video) return;
      at++;
      if (at < addresses.length) {
        if (s.shown && s.shown.kind === 'clip') s.shown = { kind: 'clip', mp4: addresses[at], other: '', gif: gif };
        video.src = addresses[at];
        if (s.onScreen) inlinePlay(s, video);
      } else {
        giveUp();
      }
    });
    box.textContent = '';
    box.appendChild(video);
    s.media = video;
    s.moving = true;
    if (!addresses.length) { giveUp(); return; }
    video.src = addresses[0];
    inlineSeen.observe(box);
    // Put away when there are many (see keepFewClips): let go of by the phone, its place kept.
    s.rest = function () {
      if (s.media !== video || s.state !== 'shown' || s.wake) return false;
      var size = video.getBoundingClientRect();
      if (size.width > 0 && size.height > 0) {
        video.style.width = size.width + 'px';
        video.style.height = size.height + 'px';
      }
      s.wake = function () {
        s.wake = null;
        if (s.media !== video) return;
        video.src = addresses[at];
        if (s.onScreen) inlinePlay(s, video);
        keepFewClips(box);
      };
      video.removeAttribute('src');
      video.load();
      inlineNear.observe(box);
      return true;
    };
    keepFewClips(box);
  }

  // The clips whose videos are loaded, the one that came last at the end. A phone can
  // only hold a few dozen players for one page, and a long thread can have more GIFs
  // than that; so when there are many, those far from the screen are let go of. They
  // come back (from the phone's own copy) when they are near the screen again.
  var CLIPS_KEPT = 16;
  var clipsKept = [];
  function keepFewClips(box) {
    clipsKept = clipsKept.filter(function (b) { return b !== box; });
    clipsKept.push(box);
    if (clipsKept.length <= CLIPS_KEPT) return;
    var ahead = parseInt(INLINE_AHEAD, 10) + 200;
    var high = window.innerHeight;
    clipsKept = clipsKept.filter(function (b) {
      var s = inlineInfo.get(b);
      if (!s || !s.media || s.media.tagName !== 'VIDEO') return false;      // a GIF or a link by now
      if (b === box || clipsKept.length <= CLIPS_KEPT) return true;
      var at = b.getBoundingClientRect();
      var far = !b.isConnected || at.bottom < -ahead || at.top > high + ahead;
      return !(far && s.rest && s.rest());
    });
  }

  function inlinePlay(s, video) {
    var playing;
    try { playing = video.play(); } catch (e) { playing = null; }
    if (playing && playing.catch) {
      playing.catch(function (error) {
        // A phone that will not start even a silent video by itself: the GIF instead.
        if (error && error.name === 'NotAllowedError' && s.media === video && s.giveUp) s.giveUp();
      });
    }
  }

  /** A moving picture came onto the screen, or left it: it moves only while it is there. */
  function inlineOnScreen(box, on) {
    var s = inlineInfo.get(box);
    if (!s || !s.media || !s.moving) return;
    s.onScreen = on;
    if (s.media.tagName === 'VIDEO') {
      if (on) inlinePlay(s, s.media);
      else { try { s.media.pause(); } catch (e) {} }
      return;
    }
    // A GIF cannot be paused: off screen it is swapped for nothing, its box kept the
    // same size, and put back (from the phone's own copy) when it returns.
    if (s.state !== 'shown') return;
    if (!on && !s.frozen) {
      var size = s.media.getBoundingClientRect();
      if (size.width < 1 || size.height < 1) return;
      s.frozen = true;
      s.media.style.width = size.width + 'px';
      s.media.style.height = size.height + 'px';
      s.media.src = BLANK_PICTURE;
    } else if (on && s.frozen) {
      var img = s.media;
      var back = function () {
        img.removeEventListener('load', back);
        if (s.media !== img) return;
        s.frozen = false;
        img.style.width = '';
        img.style.height = '';
      };
      img.addEventListener('load', back);
      img.src = s.address;
    }
  }

  /** It would not load, or the app could not find it: the link is given back as it was. */
  function inlineFailed(box) {
    var s = inlineInfo.get(box);
    if (!s || s.state === 'failed') return;
    s.state = 'failed';
    clearTimeout(s.timer);
    if (inlineNear) inlineNear.unobserve(box);
    if (inlineSeen) inlineSeen.unobserve(box);
    if (s.media && s.media.tagName === 'VIDEO') { try { s.media.removeAttribute('src'); s.media.load(); } catch (e) {} }
    s.media = null;
    if (!box.parentNode) return;
    if (s.bare) box.parentNode.replaceChild(s.link, box);
    else box.parentNode.removeChild(box);
  }

  // ---- writing a comment

  /**
   * The box you type a comment or reply into. It only exists while you are
   * writing; until then there is just a slim "Add a comment" bar or a Reply button.
   */
  function openEditor(view, slot, parentName, hint, onPosted, onClosed) {
    var form = el('div', 'ember-editor');
    var text = el('textarea');
    text.placeholder = hint;
    text.rows = 4;
    var row = el('div', 'ember-editor-row');
    var cancel = el('button', 'ember-editor-cancel', 'Cancel');
    var post = el('button', 'ember-editor-post', 'Post');
    cancel.type = post.type = 'button';
    var busy = false;

    function close() {
      form.remove();
      if (onClosed) onClosed();
    }

    cancel.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (!busy) close();
    });
    post.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (busy) return;
      if (!text.value.trim()) { toast('Write something first.'); return; }
      if (!modhash()) { toast('Log in to comment.'); return; }
      busy = true;
      post.textContent = 'Posting…';
      post.classList.add('ember-busy');
      var written = text.value;
      redditAction('comment', { thing_id: parentName, text: written, raw_json: '1' }).then(function (answer) {
        var things = answer && answer.json && answer.json.data && answer.json.data.things;
        var made = things && things[0] && things[0].data;
        var first = things && things[0] ? readThings([things[0]]).list[0] : null;
        var comment = first && first.item.k === 'c' && !isHollow(first.item)
          ? first.item
          : { k: 'c', n: madeName(made, 't1'), a: myName() || 'you', b: madeHtml(made, 'body_html', written),
              s: 1, h: false, l: 1, v: false, t: Date.now(), e: false, o: false, d: '', p: false, f: '', c: false, r: [] };
        // It is yours whatever name the app has for you at this moment, so it gets
        // Edit and Delete at once, with the words as you typed them.
        comment.me = 1;
        if (!comment.l) comment.l = 1;             // (Reddit gives your own comment your upvote)
        if (typeof comment.m !== 'string') comment.m = written;
        if (!comment.n) {
          // Reddit confirmed the comment without saying what it is called. Should you
          // tap Edit or Delete, it is looked up then (one request, on your tap).
          comment.find = function () { return findMyComment(view, parentName, written); };
        }
        close();
        onPosted(commentNode(view, comment));
        // The copies made before this comment existed are out of date now.
        dropCopies(view);
        if (view.info && typeof view.info.comments === 'number' && !isNaN(view.info.comments)) {
          view.info.comments++;
          infoChanged(view.info);
        }
        toast('Comment posted.');
      }, function (error) {
        busy = false;
        post.textContent = 'Post';
        post.classList.remove('ember-busy');
        toast((error && error.forYou) || 'That comment could not be posted.');
      });
    });

    row.appendChild(cancel);
    row.appendChild(post);
    form.appendChild(text);
    form.appendChild(row);
    slot.appendChild(form);
    try { text.focus(); } catch (e) { /* ignore */ }
  }

  // ---- changing or deleting what you wrote yourself

  // When you post or change something, Reddit answers in one of two shapes: the
  // thing itself as it now is (its name, its words as a web page shows them), or,
  // for a login kept in the browser's cookies as Ember's is, a shorter note (an
  // "id" that is the thing's name, "contentHTML" for the words). Both are read.

  /** The name Reddit gave what was just made ('t1_abc' for a comment), or '' when its answer does not say. */
  function madeName(made, kind) {
    if (!made) return '';
    var name = typeof made.name === 'string' ? made.name : (typeof made.id === 'string' ? made.id : '');
    if (name.indexOf(kind + '_') === 0 && /^t[0-9]_[a-z0-9]{1,20}$/.test(name)) return name;
    return /^[a-z0-9]{1,20}$/.test(name) ? kind + '_' + name : '';
  }

  /** The words as Reddit now shows them, from its answer; failing that, the words as typed in plain paragraphs. */
  function madeHtml(made, key, written) {
    var html = '';
    if (made && typeof made[key] === 'string') html = writtenHtml(made, key);
    else if (made && typeof made.contentHTML === 'string') html = made.contentHTML;
    html = html.trim();
    if (/^&lt;/.test(html)) {
      // (Sent with its angle brackets written out: read back into what it stands for.)
      var box = doc.createElement('textarea');
      box.innerHTML = html;
      html = box.value.trim();
    }
    return /^</.test(html) ? html : plainHtml(written);
  }

  function sameWords(a, b) {
    return String(a || '').replace(/\s+/g, ' ').trim() === String(b || '').replace(/\s+/g, ' ').trim();
  }

  /**
   * Finds the name of a comment you posted a moment ago, for the rare case that
   * Reddit confirmed it without naming it: the newest comment under the same
   * parent with the same words (and your name, when that is known). One request,
   * made only when you tap Edit or Delete on that comment.
   */
  function findMyComment(view, parentName, written) {
    var parent = /^t1_([a-z0-9]+)$/.exec(parentName || '');
    var address = postBase(view) + (parent ? parent[1] + '/' : '') + '.json?raw_json=1&sort=new&limit=100';
    return timedFetch(address, { credentials: 'same-origin', cache: 'no-store' }, 15000).then(function (response) {
      if (response.status === 429) noteSlow();
      if (!response.ok) throw new Error('http ' + response.status);
      return response.json();
    }).then(function (json) {
      var best = null;
      var me = myName();
      (function walk(listing, depth) {
        var children = listing && listing.data && listing.data.children;
        for (var i = 0; children && i < children.length && depth < 12; i++) {
          var d = children[i] && children[i].kind === 't1' && children[i].data;
          if (!d) continue;
          if (d.parent_id === parentName && sameWords(d.body, written) && typeof d.name === 'string' &&
              (!me || String(d.author).toLowerCase() === me.toLowerCase()) &&
              (!best || (d.created_utc || 0) > (best.created_utc || 0))) {
            best = d;
          }
          walk(d.replies, depth + 1);
        }
      })(json && json[1], 0);
      var name = best ? madeName(best, 't1') : '';
      if (!name) throw new Error('not found');
      return name;
    });
  }

  /** Is this name the account that is logged in? */
  function isMe(name) {
    var me = myName();
    return !!me && typeof name === 'string' && name.toLowerCase() === me.toLowerCase();
  }

  /**
   * The words as you typed them (Reddit calls this the markdown), for the box you
   * edit in. The copy on this page has them when Reddit sent them along; when it
   * does not (a copy saved by an older Ember), Reddit is asked for them: one small
   * request, on your tap, for the post or the comment by its own address, the same
   * way every post is opened. (Not through /api/info: Reddit blocks some of those
   * addresses for a login kept in cookies.)
   */
  function rawTextOf(view, fullname, have) {
    if (typeof have === 'string') return Promise.resolve(have);
    var comment = /^t1_([a-z0-9]+)$/.exec(fullname);
    var address = postBase(view) + (comment ? comment[1] + '/' : '') + '.json?raw_json=1&limit=1';
    return within(20000, timedFetch(address, { credentials: 'same-origin' }, 15000).then(function (response) {
      if (response.status === 429) noteSlow();
      if (!response.ok) throw new Error('http ' + response.status);
      return response.json();
    })).then(function (json) {
      var d = thingNamed(json && json[comment ? 1 : 0], fullname);
      var text = d ? (comment ? d.body : d.selftext) : null;
      if (typeof text !== 'string') throw new Error('no text');
      return text;
    });
  }

  /** The data of the thing with this name in one of Reddit's lists, or among the replies in it. */
  function thingNamed(listing, name) {
    var children = listing && listing.data && listing.data.children;
    for (var i = 0; children && i < children.length; i++) {
      var d = children[i] && children[i].data;
      if (!d) continue;
      if (d.name === name) return d;
      var under = thingNamed(d.replies, name);
      if (under) return under;
    }
    return null;
  }

  /**
   * The box you change your own words in, in the place of those words. `onSaved`
   * gets Reddit's answer (the thing as it now is, or null if Reddit sent nothing
   * back) and the text that was sent. Nothing on screen changes until Reddit has
   * said yes.
   */
  function openOwnEditor(slot, fullname, startText, onSaved, onClosed) {
    var form = el('div', 'ember-editor ember-editor-own');
    var text = el('textarea');
    text.rows = Math.max(4, Math.min(14, String(startText).split('\n').length + 2));
    text.value = startText;
    var row = el('div', 'ember-editor-row');
    var cancel = el('button', 'ember-editor-cancel', 'Cancel');
    var save = el('button', 'ember-editor-post', 'Save');
    cancel.type = save.type = 'button';
    var busy = false;

    function close() {
      form.remove();
      if (onClosed) onClosed();
    }

    cancel.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (!busy) close();
    });
    save.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (busy) return;
      var written = text.value;
      if (fullname.indexOf('t1_') === 0 && !written.trim()) { toast('A comment cannot be empty. Delete it instead.'); return; }
      if (written === startText) { close(); return; }
      busy = true;
      save.textContent = 'Saving…';
      save.classList.add('ember-busy');
      asYou('editusertext', { thing_id: fullname, text: written, raw_json: '1' }).then(function (answer) {
        var things = answer && answer.json && answer.json.data && answer.json.data.things;
        var made = things && things[0] && things[0].data;
        close();
        onSaved(made || null, written);
        toast('Saved.');
      }, function (error) {
        busy = false;
        save.textContent = 'Save';
        save.classList.remove('ember-busy');
        toast((error && error.forYou) || (isLoginProblem(error) ? 'Reddit says you are not logged in.' : 'That change could not be saved.'));
      });
    });

    row.appendChild(cancel);
    row.appendChild(save);
    form.appendChild(text);
    form.appendChild(row);
    slot.appendChild(form);
    try { text.focus(); } catch (e) { /* ignore */ }
    return form;
  }

  /** Asks "are you sure", then asks Reddit to delete the thing. `onGone` runs only once Reddit has said yes. */
  function confirmDelete(what, fullname, onGone) {
    openSheet('Delete this ' + what + '?', function (list, close) {
      list.appendChild(el('div', 'ember-sheet-note', 'It cannot be brought back.'));
      var yes = el('button', 'ember-sheet-row ember-sheet-danger', 'Delete');
      var no = el('button', 'ember-sheet-row', 'Cancel');
      yes.type = no.type = 'button';
      var busy = false;
      no.addEventListener('click', function (e) { e.preventDefault(); if (!busy) close(); });
      yes.addEventListener('click', function (e) {
        e.preventDefault();
        if (busy) return;
        busy = true;
        yes.textContent = 'Deleting…';
        asYou('del', { id: fullname }).then(function () {
          afterSheet(close, onGone);
        }, function (error) {
          busy = false;
          yes.textContent = 'Delete';
          toast((error && error.forYou) || (isLoginProblem(error) ? 'Reddit says you are not logged in.' : 'That could not be deleted.'));
        });
      });
      list.appendChild(yes);
      list.appendChild(no);
    });
  }

  /** A small text button for the row under something you wrote. */
  function ownButton(label, onTap) {
    var button = el('button', 'ember-c-reply ember-own', label);
    button.type = 'button';
    button.setAttribute('data-own', label.toLowerCase());
    button.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      onTap(button);
    });
    return button;
  }

  /** Words turned into plain paragraphs, for when Reddit confirms a change without sending its own rendering. */
  function plainHtml(text) {
    var parts = String(text).split(/\n{2,}/);
    var html = '';
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].trim()) html += '<p>' + escapeText(parts[i]).replace(/\n/g, '<br>') + '</p>';
    }
    return '<div class="md">' + html + '</div>';
  }

  /**
   * Edit and Delete under a post that is yours, on its own screen. A written post
   * can have its text changed; any post of yours can be deleted. (Reddit lets
   * nobody change a title, or the link or picture of a post.)
   */
  function drawOwn(view) {
    view.own.textContent = '';
    var info = view.info;
    if (!info || !info.fullname || !isMe(info.author) || !view.data || view.gone) return;
    var row = el('div', 'ember-own-row');
    row.appendChild(el('span', 'ember-own-word', 'Your post'));
    row.appendChild(el('span', 'ember-gap'));
    if (info.self && !view.data.archived) {
      row.appendChild(ownButton('Edit', function (button) {
        if (view.own.querySelector('.ember-editor') || button.disabled) return;
        button.disabled = true;
        rawTextOf(view, info.fullname, view.data.text).then(function (raw) {
          button.disabled = false;
          if (view.own.querySelector('.ember-editor')) return;
          var body = view.cardSlot.querySelector('.ember-body');
          if (body) body.style.display = 'none';
          openOwnEditor(view.own, info.fullname, raw, function (made, written) {
            view.data.text = (made && typeof made.selftext === 'string') ? made.selftext : written;
            view.data.body = madeHtml(made, 'selftext_html', written);
            dropCopies(view);
            drawPostCard(view, view.data.body);
          }, function () {
            var shown = view.cardSlot.querySelector('.ember-body');
            if (shown) shown.style.display = '';
          });
        }, function () {
          button.disabled = false;
          toast('The text could not be fetched for editing. Try again.');
        });
      }));
    }
    row.appendChild(ownButton('Delete', function () {
      confirmDelete('post', info.fullname, function () {
        view.gone = true;
        dropCopies(view);
        // Its card in the feed underneath goes too.
        var cards = doc.querySelectorAll('#siteTable > [data-fullname]');
        for (var i = 0; i < cards.length; i++) {
          if (cards[i].getAttribute('data-fullname') === info.fullname) cards[i].remove();
        }
        toast('Post deleted.');
        if (view.over && view === frontPost()) {
          try { history.back(); return; } catch (e) { /* fall through */ }
        }
        // The post's own page: it says so, and Back leaves it.
        view.own.textContent = '';
        view.addSlot.textContent = '';
        view.cardSlot.textContent = '';
        view.cardSlot.appendChild(el('div', 'ember-more-text ember-empty', 'You deleted this post.'));
      });
    }));
    view.own.appendChild(row);
  }

  // ---- drawing comments

  // Was any text selected a moment ago? The tap that puts a selection away must
  // not also fold the comment under it.
  var selectedAt = 0;
  function textIsSelected() {
    try {
      var picked = window.getSelection();
      return !!(picked && !picked.isCollapsed && String(picked).length);
    } catch (e) { return false; }
  }
  doc.addEventListener('selectionchange', function () {
    if (textIsSelected()) selectedAt = Date.now();
  });
  // However long ago the text was selected: a touch that starts while it still is
  // selected is the one that puts the selection away, and the selection is already
  // gone by the time that touch counts as a tap.
  function noteSelectionAtTouch() { if (textIsSelected()) selectedAt = Date.now(); }
  doc.addEventListener('touchstart', noteSelectionAtTouch, { capture: true, passive: true });
  doc.addEventListener('pointerdown', noteSelectionAtTouch, { capture: true, passive: true });
  doc.addEventListener('mousedown', noteSelectionAtTouch, true);

  /**
   * Is this a plain tap on the words of a comment, and not on something inside
   * them that does a job of its own (a link, hidden "spoiler" text, a picture) or
   * the end of selecting text?
   */
  function isPlainTap(event) {
    var target = event.target;
    if (event.defaultPrevented || !target || !target.closest) return false;
    if (target.closest('a[href], button, input, textarea, select, summary, img, video, .md-spoiler-text:not(.revealed)')) return false;
    if (Date.now() - selectedAt < 700) return false;
    return !textIsSelected();
  }

  function appendComments(view, parent, items, before) {
    var fragment = doc.createDocumentFragment();
    for (var i = 0; i < items.length; i++) {
      try {
        if (items[i].k === 'x') { fragment.appendChild(unreadNode()); continue; }
        if (isHollow(items[i])) {
          // From a copy saved by an older Ember, perhaps. Its replies may be whole.
          fragment.appendChild(unreadNode());
          appendComments(view, fragment, items[i].r || []);
          continue;
        }
        fragment.appendChild(items[i].k === 'm' ? moreNode(view, items[i]) : commentNode(view, items[i]));
      } catch (e) { /* leave out a comment that cannot be drawn */ }
    }
    parent.insertBefore(fragment, before || null);
  }

  /** Is there anything to see in this? (Spaces, letters with no width and links with no words are nothing.) */
  function showsAnything(node) {
    return !!node.textContent.replace(/[\s\u200B-\u200F\u2060\u2800\uFEFF\u00AD]+/g, '') || !!node.querySelector('img, video, .ember-inline');
  }

  function commentNode(view, c) {
    var box = el('div', 'ember-c');
    if (c.n) box.setAttribute('data-fullname', c.n);
    var mine = { fullname: c.n, vote: c.l, base: (c.h || c.s === null) ? null : c.s - c.l, saved: !!c.v };
    applyRecalled(mine);

    // The line at the top: who, their score, how long ago. The name opens that
    // person's profile. Only the arrow at the end of the line folds the comment and
    // its replies away; a tap anywhere on the folded line opens it again.
    var head = el('div', 'ember-c-head');
    head.appendChild((USER_NAME.test(c.a) && c.a !== 'you' ? authorNode : function (name, cls) { return el('span', cls, name); })(c.a, 'ember-c-author' + (c.o ? ' ember-op' : '') +
      (c.d === 'moderator' ? ' ember-mod' : '') + (c.d === 'admin' ? ' ember-admin' : '') + (c.a === '[deleted]' ? ' ember-c-nobody' : '')));
    if (WORN[touched.own]) wear(head, view);
    if (c.o) head.appendChild(el('span', 'ember-c-badge ember-op', 'OP'));
    if (c.d === 'moderator') head.appendChild(el('span', 'ember-c-badge ember-mod', 'MOD'));
    if (c.d === 'admin') head.appendChild(el('span', 'ember-c-badge ember-admin', 'ADMIN'));
    if (c.f) head.appendChild(el('span', 'ember-tag ember-c-flair', c.f));
    var score = el('span', 'ember-c-score');
    head.appendChild(score);
    head.appendChild(el('span', 'ember-c-age', shortAge(c.t) + (c.e ? ' (edited)' : '')));
    if (c.p) head.appendChild(el('span', 'ember-pin', 'pinned'));
    // At the end of the line: a small arrow, the same as on the folding sections of
    // the menu. It points down while the comment is open and sideways once it is
    // folded, when the number of replies folded away with it is written beside it.
    var end = el('span', 'ember-c-end');
    var folded = el('span', 'ember-c-folded');
    var arrow = el('span', 'ember-c-fold');
    arrow.setAttribute('role', 'button');
    arrow.setAttribute('aria-label', 'Fold this comment');
    arrow.setAttribute('aria-expanded', 'true');
    end.appendChild(folded);
    end.appendChild(arrow);
    head.appendChild(end);

    var body = el('div', 'ember-c-body');
    function showWords() {
      body.textContent = '';
      body.appendChild(cleanHtml(c.b));
      inlinePictures(body, !!(view && view.info && view.info.nsfw));
      // (Nothing of it is left: one theme blacks it out.)
      box.classList.toggle('ember-c-void', /^\[(deleted|removed)\]$/.test(body.textContent.trim()));
      // Something is always there to see, even if what they wrote comes to nothing.
      if (!showsAnything(body)) body.appendChild(el('div', 'ember-c-still', 'This comment has no text.'));
    }
    showWords();

    /** The comment was changed (here, or where else it is on screen): its new words. */
    function changed(html) {
      c.b = html;
      c.e = true;
      showWords();
      head.querySelector('.ember-c-age').textContent = shortAge(c.t) + ' (edited)';
    }

    /** The comment was deleted, here or where else it is on screen. */
    function removed() {
      if (!box.parentNode) return;
      if (kids.querySelector('.ember-c, .ember-c-more')) {
        // It has replies: they stay, under a comment that now says "deleted", as on Reddit.
        var gone = el('div', 'ember-c ember-c-gone ember-c-void');
        var line = el('div', 'ember-c-head');
        line.appendChild(el('span', 'ember-c-author ember-c-nobody', '[deleted]'));
        var words = el('div', 'ember-c-body ember-c-still');
        words.appendChild(el('span', 'ember-c-stamp', '[deleted]'));
        gone.appendChild(line);
        gone.appendChild(words);
        gone.appendChild(kids);
        box.parentNode.replaceChild(gone, box);
      } else {
        box.remove();
      }
    }

    var bar = el('div', 'ember-actions ember-c-actions');
    bar.appendChild(voteBox(mine, false, function (vote) {
      score.textContent = (typeof mine.base === 'number') ? points(mine.base + vote) : 'score hidden';
      score.classList.toggle('likes', vote === 1);
      score.classList.toggle('dislikes', vote === -1);
      score.classList.toggle('ember-power', mine.base + vote > 9000);
      // (Below zero: one theme lets it freeze over.)
      box.classList.toggle('ember-c-below', typeof mine.base === 'number' && mine.base + vote < 0);
    }));
    bar.appendChild(el('span', 'ember-gap'));
    var slot = el('div', 'ember-c-editor');
    var kids = el('div', 'ember-c-kids');

    function fold(shut) {
      box.classList.toggle('ember-c-shut', shut);
      arrow.setAttribute('aria-expanded', shut ? 'false' : 'true');
      arrow.setAttribute('aria-label', shut ? 'Open this comment' : 'Fold this comment');
      if (shut) {
        // The replies on the page, and those Reddit has only counted so far ("load 12 more replies").
        var inside = kids.querySelectorAll('.ember-c:not(.ember-c-gone)').length;
        var waiting = kids.querySelectorAll('.ember-c-more[data-count]');
        for (var w = 0; w < waiting.length; w++) inside += parseInt(waiting[w].getAttribute('data-count'), 10) || 0;
        folded.textContent = inside ? inside + (inside === 1 ? ' reply hidden' : ' replies hidden') : '';
      } else {
        folded.textContent = '';
      }
    }

    /** A tap folded or opened the comment. */
    function tapFold() {
      var shut = !box.classList.contains('ember-c-shut');
      fold(shut);
      if (shut) once(folded, 'ember-eaten', 900);
      if (touched.own === 'box') once(box, shut ? 'ember-c-boxed' : 'ember-c-lifted', 600);
      // A long comment folded from half-way down would leave you looking at
      // whatever came after it: bring its top line back into view.
      if (shut && head.getBoundingClientRect().top < 0) {
        try { box.scrollIntoView(true); } catch (e) { /* ignore */ }
      }
    }

    var closed = view.data && (view.data.locked || view.data.archived);
    // Your own comment can be changed (unless the post is archived) and deleted.
    // Nothing on screen changes until Reddit has said yes.
    if ((c.n || c.find) && (c.me || isMe(c.a))) {
      box.classList.add('ember-c-mine');
      var finding = false;
      // Edit and Delete need Reddit's name for the comment. One you have only just
      // posted may not have it yet: it is looked up first, the comment is drawn
      // again with everything it should have, and the button's job carries on.
      var named = function (which) {
        if (finding || !c.find) return;
        finding = true;
        c.find().then(function (name) {
          c.n = name;
          c.find = null;
          var fresh = commentNode(view, c);
          if (box.parentNode) box.parentNode.replaceChild(fresh, box);
          var again = fresh.querySelector(':scope > .ember-c-actions [data-own="' + which + '"]');
          if (again) again.click();
        }, function () {
          finding = false;
          toast('Reddit has not listed this comment yet. Try again in a moment.');
        });
      };
      if (!(view.data && view.data.archived)) {
        bar.classList.add('ember-mine');
        bar.appendChild(ownButton('Edit', function (button) {
          if (!c.n) { named('edit'); return; }
          if (box.querySelector(':scope > .ember-editor-own') || button.disabled) return;
          button.disabled = true;
          rawTextOf(view, c.n, c.m).then(function (raw) {
            button.disabled = false;
            if (box.querySelector(':scope > .ember-editor-own')) return;
            fold(false);
            body.style.display = 'none';
            var holder = doc.createDocumentFragment();
            var form = openOwnEditor(holder, c.n, raw, function (made, written) {
              c.m = (made && typeof made.body === 'string') ? made.body : written;
              changed(madeHtml(made, 'body_html', written));
              eachTwin(mine, function (other) { other.words(c.b, c.m); });
              remember(c.n, 'b', c.b);
              dropCopies(view);
            }, function () { body.style.display = ''; });
            box.insertBefore(form, bar);
            try { form.querySelector('textarea').focus(); } catch (ignored) { /* ignore */ }
          }, function () {
            button.disabled = false;
            toast('The text could not be fetched for editing. Try again.');
          });
        }));
      }
      bar.classList.add('ember-mine');
      bar.appendChild(ownButton('Delete', function () {
        if (!c.n) { named('delete'); return; }
        confirmDelete('comment', c.n, function () {
          dropCopies(view);
          remember(c.n, 'x', true);
          if (view.info && typeof view.info.comments === 'number' && view.info.comments > 0) {
            view.info.comments--;
            infoChanged(view.info);
          }
          removed();
          eachTwin(mine, function (other) { other.gone(); });
          // (Also in the conversation underneath, when it was deleted from the whole thread.)
          openViews().forEach(function (open) {
            if (!open.target.focus || c.n !== 't1_' + open.target.focus) return;
            open.lost = 'You deleted this comment.';
            drawSingle(open);
          });
          toast('Comment deleted.');
        });
      }));
    }
    if (c.n && !closed) {
      var reply = el('button', 'ember-c-reply', 'Reply');
      reply.type = 'button';
      reply.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (!modhash()) { toast('Log in to reply.'); return; }
        var open = slot.querySelector('textarea');
        if (open) { open.focus(); return; }
        openEditor(view, slot, c.n, 'Reply to ' + c.a, function (node) {
          kids.insertBefore(node, kids.firstChild);
        }, null);
      });
      bar.appendChild(reply);
    }
    if (c.n) bar.appendChild(saveButton(mine, 'comment'));

    head.addEventListener('click', function (e) {
      // On a folded comment the whole line opens it, the name included. On an open
      // one only the arrow does anything (the name is a link and does its own job).
      // The arrow's holder is the place to tap: it is bigger than the arrow looks.
      if (!box.classList.contains('ember-c-shut') && !(e.target.closest && e.target.closest('.ember-c-end'))) return;
      e.preventDefault();
      tapFold();
    });
    // A tap on what they wrote does nothing. It is still a place to tap in its own
    // right: the browser gives a tap that lands on nothing to the nearest thing
    // that can be tapped, and would otherwise hand a tap on the first line of a
    // comment to the name above it, or to the arrow.
    body.addEventListener('click', function () {});

    appendComments(view, kids, c.r || []);
    box.appendChild(head);
    box.appendChild(body);
    box.appendChild(bar);
    box.appendChild(slot);
    box.appendChild(kids);
    // Notices from moderators start folded away (see startsFolded), as does
    // anything Reddit itself folds (heavily downvoted comments, for one). Not the
    // one comment a link pointed at, and not something you have only just written.
    var picked = !!view.target.focus && c.n === 't1_' + view.target.focus;
    if ((c.c || startsFolded(c.a, c.d === 'moderator', !!c.p)) && !picked && !c.me) fold(true);
    box.emberFold = fold;
    if (c.n) twin(box, c.n, mine, function (html, typed) { if (typed !== undefined) c.m = typed; changed(html); }, removed);
    return box;
  }

  /** What tells one "load more" line from another on the same screen. */
  function moreKey(m) {
    return m.id && m.id !== '_' ? m.id : 'under ' + m.p;
  }

  /** "Load 12 more replies", or "Continue this thread" where Reddit stops nesting. */
  function moreNode(view, m) {
    var node = el('div', 'ember-c-more');
    node.setAttribute('role', 'button');
    var deeper = !m.ids.length || m.id === '_';
    var busy = false;
    node.setAttribute('data-more', moreKey(m));

    function label() {
      if (deeper) return 'Continue this thread';
      return m.c > 0 ? 'Load ' + m.c + ' more ' + (m.c === 1 ? 'reply' : 'replies') : 'Load more replies';
    }
    /** The line as it is before a tap, with how many replies it stands for (for the count on a folded comment above it). */
    function show() {
      node.classList.remove('ember-c-trouble');
      node.setAttribute('role', 'button');
      node.textContent = label();
      if (m.c > 0) node.setAttribute('data-count', String(m.c)); else node.removeAttribute('data-count');
    }
    show();

    node.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (busy || node.classList.contains('ember-c-trouble')) return;
      if (deeper) {
        var parent = /^t1_([a-z0-9]+)$/.exec(m.p || '');
        var to = parent ? postTarget(postBase(view) + parent[1] + '/') : null;
        if (to) to.sort = view.sort;                 // the same post: the order you chose for it stays
        if (to && canOverlay()) openPost(to, view.info);
        return;
      }
      load();
    });

    function trouble(words) {
      drawTrouble(node, words, load);
    }

    /** One request to Reddit, for up to a hundred replies. Only ever made by a tap. */
    function load() {
      if (busy || !view.info || !view.info.fullname) return;
      busy = true;
      node.classList.remove('ember-c-trouble');
      node.textContent = 'Loading…';
      var ids = m.ids.slice(0, 100);
      var rest = m.ids.slice(100);
      var began = performance.now();
      loadReplies(view, ids).then(function (got) {
        busy = false;
        var comments = 0;
        var waiting = 0;
        for (var i = 0; i < got.list.length; i++) {
          if (got.list[i].item.k === 'c') comments++; else waiting += got.list[i].item.c || 0;
        }
        noteReplies('asked for ' + ids.length + ', ' + (got.list.length + got.bad) + ' came (' + comments + ' comments, ' +
          (got.list.length - comments) + ' "load more" lines, ' + got.bad + ' unreadable), ' + formWords(got) + ', ' +
          Math.round(performance.now() - began) + ' ms');
        if (got.bad || !got.list.length) noteReplies('Reddit sent ' + got.shape);
        if (!node.isConnected) return;               // the comments were drawn again meanwhile
        placeReplies(view, node, m.p, got.list);
        var left = rest.concat(got.badIds);
        if (!got.list.length) {
          // Nothing to show for it: the line stays, and says so.
          trouble(got.bad ? 'Could not load these replies.' : 'Could not load these replies. Reddit sent none: they may have been deleted.');
          return;
        }
        // (An unreadable reply that Reddit did not name: all of these can be asked for again. None is drawn twice.)
        if (got.bad > got.badIds.length) left = rest.concat(ids);
        if (!left.length) { node.remove(); return; }
        m.ids = left;
        m.c = got.bad ? Math.max(rest.length + got.bad, m.c - comments - waiting) : Math.max(rest.length, m.c - comments - waiting);
        show();
        if (got.bad) trouble('Could not load ' + (got.bad === 1 ? 'one of these replies.' : got.bad + ' of these replies.'));
      }).catch(function (error) {
        busy = false;
        noteReplies('asked for ' + ids.length + ', failed: ' + String((error && error.why) || (error && error.message) || error).slice(0, 200));
        trouble((error && error.forYou) || 'Could not load these replies. Check your connection.');
      });
    }
    return node;
  }

  function noteReplies(words) {
    tellApp({ t: 'timing', text: 'more replies: ' + words });
  }

  function formWords(got) {
    if (got.full && got.short) return 'both forms';
    return got.full ? 'full form' : (got.short ? 'short form' : 'no form Ember knows');
  }

  /**
   * Asks Reddit for replies by their ids: one request. Resolves with what
   * readThings() makes of the answer, and `shape`: a few words on what came, for
   * Diagnostics. Fails with `forYou` (words for the screen) and `why` (for Diagnostics).
   *
   * The address: Reddit answers this one in its short form for a login kept in
   * cookies. The same address with ".json" in it is said to give the full form, but
   * Reddit's network security blocks it for such a login (seen on 2026-12-27), so
   * it must not be used.
   */
  function loadReplies(view, ids) {
    var address = '/api/morechildren?api_type=json&raw_json=1&limit_children=false&link_id=' +
      encodeURIComponent(view.info.fullname) + '&children=' + encodeURIComponent(ids.join(',')) +
      '&sort=' + (view.sort || FIRST_SORT);
    return within(20000, timedFetch(address, { credentials: 'same-origin', samplePost: view.target.id }, 20000).then(function (response) {
      if (response.status === 429) noteSlow();       // (at once: the rest of the answer may never come)
      return response.text().then(function (text) {
        var fail = function (words, why) {
          var error = refuse(words, response.status);
          error.why = why + '; Reddit sent ' + shapeOf(text, response.status);
          return error;
        };
        if (response.status === 429) throw fail('Reddit asked Ember to slow down. Wait a few minutes, then try again.', 'too many requests');
        if (!response.ok) throw fail('Could not load these replies. Reddit answered with an error (' + response.status + ').', 'an error');
        var answer = null;
        try { answer = JSON.parse(text); } catch (e) { /* told below */ }
        var errors = answer && answer.json && answer.json.errors;
        if (errors && errors.length) {
          var says = errors[0] && typeof errors[0][1] === 'string' ? ' Reddit says: ' + errors[0][1].slice(0, 160) : '';
          throw fail('Could not load these replies.' + says, 'refused');
        }
        var things = answer && answer.json && answer.json.data && answer.json.data.things;
        if (!Array.isArray(things)) throw fail('Could not load these replies.', 'not a list of replies');
        var got = readThings(things);
        got.shape = shapeOf(text, response.status, things);
        return got;
      });
    }));
  }

  /** What an answer looked like, in a few words and with nothing private in it. */
  function shapeOf(text, status, things) {
    var words = 'code ' + status + ', ' + text.length + ' characters';
    var first = things && things[0];
    if (first && first.data && typeof first.data === 'object') {
      return words + ', ' + things.length + ' things, the first a "' + String(first.kind).slice(0, 10) + '" with ' + Object.keys(first.data).slice(0, 12).join(' ');
    }
    return words + ': ' + scrubSample(text.slice(0, 2000), sampleWho('')).text.replace(/\s+/g, ' ').slice(0, 110);
  }

  /**
   * Puts loaded replies on the page: each under the comment it answers, wherever on
   * this screen that is, and otherwise where the "Load more" line stands. Nothing
   * that is on this screen already is drawn a second time. A reply whose parent
   * could not be read stands where the line is until that parent is loaded after
   * all, and then moves under it.
   */
  function placeReplies(view, node, parentName, list) {
    var here = Object.create(null);
    var lines = Object.create(null);
    var each = function (selector, then) {
      var found = view.list.querySelectorAll(selector);
      for (var i = 0; i < found.length; i++) then(found[i]);
    };
    var noteHere = function () {
      each('.ember-c[data-fullname]', function (box) { here[box.getAttribute('data-fullname')] = box; });
    };
    noteHere();
    each('.ember-c-more[data-more]', function (line) { if (line !== node) lines[line.getAttribute('data-more')] = true; });
    var poster = view.info && view.info.author;
    var taken = Object.create(null);
    var fresh = list.filter(function (one) {
      var c = one.item;
      var key = c.k === 'c' ? c.n : moreKey(c);
      if (taken[key] || (c.k === 'c' ? here[key] : lines[key])) return false;
      taken[key] = true;
      // (The short form may leave the mark of the post's own writer out.)
      if (c.k === 'c' && !c.o && poster && poster !== '[deleted]' && c.a === poster) c.o = true;
      return true;
    });
    nestThings(fresh).forEach(function (root) {
      var above = root.up !== parentName && here[root.up];
      var kids = above && childWithClass(above, 'ember-c-kids');
      // (Its parent's own list, unless the line that was tapped stands in it.)
      if (kids && node.parentNode !== kids) { appendComments(view, kids, [root.item]); return; }
      appendComments(view, node.parentNode, [root.item], node);
      var drawn = node.previousElementSibling;
      if (!above && drawn && /^t1_/.test(root.up) && root.up !== parentName) drawn.setAttribute('data-waits', root.up);
    });
    noteHere();
    each('[data-waits]', function (box) {
      var parent = here[box.getAttribute('data-waits')];
      var kids = parent && !box.contains(parent) && childWithClass(parent, 'ember-c-kids');
      if (!kids) return;
      box.removeAttribute('data-waits');
      kids.appendChild(box);
    });
  }

  /** Turns a line between comments into one that says what went wrong, with a way on. */
  function drawTrouble(node, words, again) {
    node.classList.add('ember-c-trouble');
    node.removeAttribute('role');
    node.textContent = '';
    node.appendChild(el('div', 'ember-c-trouble-words', words));
    if (again) {
      var retry = el('button', 'ember-retry', 'Try again');
      retry.type = 'button';
      retry.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        again();
      });
      node.appendChild(retry);
    }
    node.appendChild(redditPageButton());
  }

  /** Stands where a comment should be that came with the post but could not be read. */
  function unreadNode() {
    var node = el('div', 'ember-c-more');
    drawTrouble(node, 'A comment here could not be loaded.', null);
    return node;
  }

  /** The post's own address without any comment picked out, ending in a slash. */
  function postBase(view) {
    var link = view.info && parseUrl(view.info.permalink);
    if (link && POST_PATH.test(link.pathname)) return link.pathname.replace(/\/?$/, '/');
    var path = view.target.path;
    if (view.target.focus) path = path.replace(new RegExp(view.target.focus + '/$'), '');
    return path.replace(/\/?$/, '/');
  }

  // ---- drawing the screen

  function makeView(target, info, over) {
    var view = {
      n: ++postSeq, target: target, info: info || null, over: over, sort: target.sort || FIRST_SORT,
      turn: 0, data: null, pending: null, loading: false, failed: '', atTop: true, fed: false, focused: false,
      lost: '',              // what became of the one comment this was opened for, if it is gone
      placedAt: null         // how far down this was scrolled to show that comment, until you scroll yourself
    };
    var root = view.el = el('div', 'ember-post' + (over ? ' ember-post-over' : ''));
    view.busy = root.appendChild(el('div', 'ember-post-busy'));
    view.single = root.appendChild(el('div', 'ember-single'));
    view.cardSlot = root.appendChild(el('div', 'ember-post-card'));
    view.goneSlot = root.appendChild(el('div', 'ember-post-gone'));
    view.own = root.appendChild(el('div', 'ember-own'));
    view.addSlot = root.appendChild(el('div', 'ember-add'));
    view.tools = root.appendChild(el('div', 'ember-ctools'));
    view.news = root.appendChild(el('div', 'ember-news'));
    view.list = root.appendChild(el('div', 'ember-clist'));
    view.state = root.appendChild(el('div', 'ember-more'));
    if (info) drawPostCard(view, '');
    if (target.focus) {
      root.classList.add('ember-post-one');
      // (On a post's own page the bar can only stay at the top of the screen when the
      // page's body is no scrolling box of its own: see ember.css.)
      if (!over) doc.documentElement.classList.add('ember-one');
      drawSingle(view);
    }
    if (over) {
      root.addEventListener('scroll', function () {
        noteTop(view);
        if (view === frontPost()) keepPlaceSoon();
        footSoon();
      }, { passive: true });
    }
    return view;
  }

  function drawPostCard(view, bodyHtml) {
    // (A post at the top of its own screen looks the same in either feed layout.)
    var host = el('div', 'ember-done ember-top-card');
    if (view.info.fullname) host.setAttribute('data-fullname', view.info.fullname);
    var body = null;
    if (bodyHtml) {
      body = el('div');
      body.appendChild(cleanHtml(bodyHtml));
      inlinePictures(body, !!view.info.nsfw);
    }
    dropInfoViews(view.info, view.cardSlot);
    drawCard(host, view.info, body);
    view.cardSlot.textContent = '';
    view.cardSlot.appendChild(host);
  }

  /** The slim "Add a comment" bar. It becomes the text box when tapped. */
  function drawAdd(view) {
    // Leave alone a comment you are in the middle of writing.
    if (view.addSlot.querySelector('textarea')) return;
    view.addSlot.textContent = '';
    var why = view.data.archived ? 'This post is archived, so it takes no new comments.'
      : (view.data.locked ? 'Comments on this post are locked.' : '');
    if (why) {
      view.addSlot.appendChild(el('div', 'ember-addbar ember-addbar-off', why));
      return;
    }
    var bar = el('div', 'ember-addbar', 'Add a comment');
    bar.setAttribute('role', 'button');
    bar.addEventListener('click', function (e) {
      e.preventDefault();
      if (!modhash()) { toast('Log in to comment.'); return; }
      if (!view.info || !view.info.fullname) return;
      bar.style.display = 'none';
      openEditor(view, view.addSlot, view.info.fullname, 'Add a comment', function (node) {
        var empty = view.list.querySelector('.ember-empty');
        if (empty) empty.remove();
        view.list.insertBefore(node, view.list.firstChild);
      }, function () { bar.style.display = ''; });
    });
    view.addSlot.appendChild(bar);
  }

  /** How many comments there are, and the order they are in. */
  function drawTools(view) {
    view.tools.textContent = '';
    var n = view.info.comments;
    var count = (typeof n === 'number' && !isNaN(n)) ? (n === 1 ? '1 comment' : shortCount(n) + ' comments') : 'Comments';
    view.tools.appendChild(el('span', 'ember-ccount', count));
    // How many liked the post, as hearts. Only one theme shows them (Touches.own).
    if (view.info.ratio) {
      var percent = Math.round(view.info.ratio * 100);
      var hearts = el('span', 'ember-hearts');
      hearts.setAttribute('role', 'img');
      hearts.setAttribute('aria-label', percent + '% upvoted');
      hearts.appendChild(el('span', 'ember-hearts-all')).appendChild(el('span', 'ember-hearts-full')).style.width = percent + '%';
      hearts.appendChild(el('span', '', percent + '%'));
      view.tools.appendChild(hearts);
    }
    var label = SORTS[0][1];
    for (var i = 0; i < SORTS.length; i++) if (SORTS[i][0] === view.sort) label = SORTS[i][1];
    // A list of Ember's own, and not a <select>: the list Android opens for one of
    // those does not follow the theme.
    var pick = el('button', 'ember-sort', label);
    pick.type = 'button';
    pick.setAttribute('aria-label', 'Order of comments: ' + label);
    pick.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      openSheet('Order of comments', function (list, close) {
        SORTS.forEach(function (sort) {
          var item = el('button', 'ember-sheet-row', sort[1]);
          item.type = 'button';
          if (sort[0] === view.sort) item.classList.add('ember-sheet-on');
          item.addEventListener('click', function (ev) {
            ev.preventDefault();
            close();
            if (sort[0] === view.sort) return;
            var was = view.sort;
            view.sort = sort[0];
            // A newer copy held back for you was in the old order.
            view.pending = null;
            view.news.textContent = '';
            view.list.textContent = '';
            drawTools(view);
            loadPost(view, { resort: true, was: was });
          });
          list.appendChild(item);
        });
      });
    });
    view.tools.appendChild(pick);
  }

  /**
   * On one comment's own address: a bar that stays at the top of the screen, says
   * that this is one conversation and not the whole thread, and offers the rest.
   * When the comment is not there any more, it says that too.
   */
  function drawSingle(view) {
    view.single.textContent = '';
    if (!view.target.focus) return;
    var words = el('div', 'ember-single-words');
    words.appendChild(el('div', '', 'You are looking at one conversation.'));
    if (view.lost) words.appendChild(el('div', 'ember-single-lost', view.lost));
    view.single.appendChild(words);
    var all = el('button', 'ember-single-all', 'View all comments');
    all.type = 'button';
    all.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      var to = postTarget(postBase(view));
      if (!to) return;
      to.sort = view.sort;
      if (canOverlay()) openPost(to, view.info); else location.href = withTop(to.path);
    });
    view.single.appendChild(all);
  }

  /** The comment a view was opened for, in the data that was drawn, or null. */
  function pickedIn(list, name) {
    for (var i = 0; list && i < list.length; i++) {
      if (list[i].k !== 'c') continue;
      if (list[i].n === name) return list[i];
      var under = pickedIn(list[i].r, name);
      if (under) return under;
    }
    return null;
  }

  /** What became of the comment a view was opened for: '' while it is there to read. */
  function lostWords(view, data) {
    var c = pickedIn(data.comments, 't1_' + view.target.focus);
    if (!c) return 'The comment you opened is not here any more. It was deleted or removed.';
    var says = el('div');
    says.appendChild(cleanHtml(c.b));
    var text = says.textContent.replace(/\s+/g, ' ').trim().toLowerCase();
    if (c.a !== '[deleted]' || !/^\[.*\]$/.test(text)) return '';
    if (text === '[deleted]') return 'The comment you opened was deleted by the person who wrote it.';
    if (/removed by reddit/.test(text)) return 'The comment you opened was removed by Reddit.';
    return text === '[removed]' ? 'The comment you opened was removed by a moderator.' : '';
  }

  /**
   * Marks the comment a view was opened for, and scrolls so that it is on screen
   * with the end of what it answers above it: from the top of its parent where the
   * two fit together, otherwise with the comment itself in the upper part.
   */
  function focusComment(view) {
    if (!view.target.focus) return;
    var box = null;
    var all = view.list.querySelectorAll('.ember-c');
    for (var i = 0; i < all.length && !box; i++) {
      if (all[i].getAttribute('data-fullname') === 't1_' + view.target.focus) box = all[i];
    }
    if (!box) return;
    box.classList.add('ember-c-focus');
    // It may sit under something folded (a reply to AutoModerator, say): open the way to it.
    for (var up = box; up && up !== view.list; up = up.parentNode) {
      if (up.emberFold && up.classList.contains('ember-c-shut')) up.emberFold(false);
    }
    // (Not when you have moved about in it already, or are coming Back to where you were.)
    if ((view.focused && view.placedAt === null) || view.wantY) { view.focused = true; return; }
    view.focused = true;
    var start = view.over ? view.el.getBoundingClientRect().top : 0;
    var high = view.over ? view.el.clientHeight : window.innerHeight;
    var bar = view.single.offsetHeight + 8;
    var own = childWithClass(box, 'ember-c-actions') || box;
    var top = box.getBoundingClientRect().top - start;
    var end = own.getBoundingClientRect().bottom - start;
    var above = box.parentNode && box.parentNode.closest ? box.parentNode.closest('.ember-c') : null;
    var by;
    if (end <= high) by = 0;                                // all of it is on the first screen already
    else if (above && end - (above.getBoundingClientRect().top - start) + bar <= high) by = above.getBoundingClientRect().top - start - bar;
    else by = top - bar - (above ? Math.round((high - bar) * 0.25) : 0);
    scrollViewTo(view, scrollTopOf(view) + Math.max(0, by));
    view.placedAt = scrollTopOf(view);
  }

  function scrollViewTo(view, y) {
    if (view.over) view.el.scrollTop = y; else window.scrollTo(0, y);
  }

  function drawPostData(view, data) {
    view.data = data;
    view.pending = null;
    view.failed = '';
    if (view.info) mergeInfo(view.info, data.info); else view.info = data.info;
    applyRecalled(view.info);
    infoChanged(view.info);
    noteComments(view);
    drawPostCard(view, data.body);
    view.goneSlot.textContent = data.gone || '';
    drawOwn(view);
    if (view === frontPost() || view === basePost) tellSideFor(view);
    view.lost = view.target.focus ? lostWords(view, data) : '';
    drawSingle(view);
    drawAdd(view);
    drawTools(view);
    view.news.textContent = '';
    view.list.textContent = '';
    appendComments(view, view.list, data.comments);
    if (!data.comments.length) {
      view.list.appendChild(el('div', 'ember-more-text ember-empty',
        view.target.focus ? 'There is nothing left of this conversation. "View all comments" shows the rest of the thread.' : 'No comments yet.'));
    }
    focusComment(view);
    if (view.wantY) {
      // Back to a post you had scrolled down in.
      scrollViewTo(view, view.wantY);
      view.wantY = 0;
    }
    if (view === basePost) tellShown();
  }

  /** What is under the comments: a turning circle, or what went wrong and "Try again". */
  function showPostState(view) {
    var box = view.state;
    box.textContent = '';
    box.className = 'ember-more';
    // A thin moving line at the top while a saved copy is being brought up to date.
    view.busy.classList.toggle('ember-on', view.loading && !!view.data);
    if (view.loading && !view.data) {
      box.classList.add('ember-more-busy');
      box.appendChild(el('div', 'ember-spin'));
    } else if (view.failed) {
      box.classList.add('ember-more-note');
      box.appendChild(el('div', 'ember-more-text', view.failed));
      var again = el('button', 'ember-retry', 'Try again');
      again.type = 'button';
      again.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (!view.loading) loadPost(view, { must: true });
      });
      box.appendChild(again);
      if (view.offer) box.appendChild(redditPageButton());
    }
  }

  function scrollTopOf(view) {
    return view.over ? view.el.scrollTop : window.scrollY;
  }

  /** Are you in the middle of something a redraw would disturb? */
  function isBusy(view) {
    if (view.el.querySelector('.ember-editor')) return true;
    // Scrolled down by Ember to show one comment, and not by you since: a fresh copy
    // is drawn and scrolled the same way.
    if (view.placedAt !== null) {
      if (Math.abs(scrollTopOf(view) - view.placedAt) <= 4) return false;
      view.placedAt = null;
    }
    return scrollTopOf(view) > 200;
  }

  function refuse(why, status) {
    var error = new Error(why);
    error.forYou = why;
    error.status = status || 0;
    return error;
  }

  /**
   * Fills a post's screen: at once from the copy saved on the phone if there is
   * one, then from Reddit. `how.fresh` skips the saved copy; `how.must` asks Reddit
   * even if the saved copy is only moments old; `how.pulled` means you pulled down.
   */
  function loadPost(view, how) {
    var turn = ++view.turn;
    var began = performance.now();
    var notes = [];
    // What is on screen already counts as a saved copy: it is not drawn again, and a
    // reply you are writing is not wiped when the fresh copy arrives.
    var showing = !!view.data && !how.resort;
    var showedSaved = showing;
    var drewSaved = false;      // a saved copy in the order now chosen was drawn this time
    if (view.pulling) tellApp({ t: 'refreshed' });       // an earlier pull is overtaken by this load
    view.pulling = !!how.pulled;
    view.loading = true;
    view.failed = '';
    view.offer = false;
    showPostState(view);
    var key = postKey(view);
    if (view.over) notes.push(view.info ? 'card shown at once' : 'opened');
    else notes.push('page ready ' + Math.round(began) + ' ms after the tap');

    function finish(ok, status) {
      if (view.turn !== turn) return;
      view.loading = false;
      showPostState(view);
      if (how.pulled) {
        view.pulling = false;
        tellApp({ t: 'refreshed' });
      }
      if (!view.over && !view.fed) {
        view.fed = true;
        tellApp({ t: 'fed', ok: ok, status: status || 0 });
      }
      // A page that is a post: whatever was drawn (the post, or why it is not there) is on.
      if (!view.over) tellShown();
      notes.push('total ' + Math.round(performance.now() - began) + ' ms');
      tellApp({ t: 'timing', text: 'post ' + view.target.path.slice(0, 60) + ': ' + notes.join(', ') });
    }

    ((how.fresh || showing) ? Promise.resolve(null) : cacheGet(key)).then(function (entry) {
      if (view.turn !== turn) return null;
      if (entry && entry.v && entry.v.info && entry.v.comments) {
        drawPostData(view, entry.v);
        showedSaved = true;
        drewSaved = true;
        showPostState(view);
        notes.push('saved copy shown after ' + Math.round(performance.now() - began) + ' ms');
        if (!how.must && Date.now() - entry.t < POST_FRESH_MS) {
          notes.push('saved a moment ago, so Reddit was not asked');
          finish(true, 0);
          return null;
        }
      }
      var asked = performance.now();
      var answered = 0;
      return timedFetch(postAddress(view), { credentials: 'same-origin', samplePost: view.target.id }, 20000).then(function (response) {
        answered = performance.now();
        notes.push('Reddit answered in ' + Math.round(answered - asked) + ' ms');
        if (response.status === 429) {
          noteSlow();
          throw refuse('Reddit asked Ember to slow down. Wait a few minutes, then try again.', 429);
        }
        if (response.status === 400 || response.status === 401 || response.status === 403 || response.status === 404 ||
            response.status === 406 || response.status === 451) {
          return failWith(response, response.status, 'Reddit answered ' + response.status);
        }
        if (!response.ok) throw refuse('Reddit answered with an error (' + response.status + ').', response.status);
        return response.text().then(function (text) {
          try { return JSON.parse(text); } catch (e) { throw undrawable(0, 'Reddit did not send the post as data', text); }
        });
      }).then(function (json) {
        var read = performance.now();
        notes.push('download ' + Math.round(read - answered) + ' ms');
        // (An empty key here does not mean logged out, so it never replaces a known one.)
        var hash = json && json[0] && json[0].data ? json[0].data.modhash : '';
        if (hash && typeof hash === 'string') noteHash(hash);
        var data = slimPostData(json);
        if (!data) throw undrawable(0, 'Reddit sent data without the post in it', '');
        cachePut(key, data);
        if (view.turn !== turn) return;
        if (showedSaved && isBusy(view)) {
          // You are reading or writing: keep the page still and offer the new copy.
          view.pending = data;
          mergeInfo(view.info, data.info);
          applyRecalled(view.info);
          infoChanged(view.info);
          showNews(view);
          notes.push('newer copy held back while you read');
        } else {
          drawPostData(view, data);
          notes.push('drawing ' + Math.round(performance.now() - read) + ' ms');
        }
        finish(true, 0);
      });
    }).catch(function (error) {
      if (view.turn !== turn) return;
      var why = (error && error.forYou) || 'This did not load. Check your connection.';
      var status = (error && error.status) || 0;
      // (Reddit answered, but not with something that can be drawn: see cannotShow.)
      var unreadable = status === -1;
      if (unreadable) status = (error && error.code) || 0;
      if (how.resort && drewSaved) {
        // A saved copy in the new order is on screen: the button and the comments agree.
        toast(status === 429 ? 'Reddit asked Ember to slow down. This is the saved copy.' : 'Could not refresh. This is the saved copy.');
        notes.push('failed' + (status ? ' (' + status + ')' : ''));
        finish(false, status);
        return;
      }
      if (how.resort && view.data) {
        // The new order could not be fetched: back to the one that was showing.
        view.sort = how.was || FIRST_SORT;
        drawPostData(view, view.data);
        toast(status === 429 ? 'Reddit asked Ember to slow down.' : 'Could not change the order.');
        notes.push('failed' + (status ? ' (' + status + ')' : ''));
        finish(false, status);
        return;
      }
      // A post Reddit will not hand over as data (a private subreddit, say) can be
      // opened as Reddit's own page, which explains why. Only on your tap.
      if (!view.data && unreadable) {
        why = status !== 404 ? 'Reddit did not show this post here. It may be private, removed, or need confirming on Reddit.'
          : (view.target.focus ? 'This comment is not on Reddit any more. It, or the post it was on, has been deleted or removed.'
            : 'This post is not on Reddit any more. It has been deleted or removed, or the link is wrong.');
        view.offer = true;
      }
      // Reddit's own page is shown in its place, unless a saved copy is on screen.
      if (unreadable) cannotShow('post', view.target.path, error, !!view.data);
      if (view.data) toast('Could not refresh. ' + (status === 429 ? 'Reddit asked Ember to slow down.' : 'This is the saved copy.'));
      else view.failed = why;
      notes.push('failed' + (status ? ' (' + status + ')' : ''));
      finish(false, status);
    });
  }

  /** A newer copy arrived while you were reading: a small bar offers it. */
  function showNews(view) {
    view.news.textContent = '';
    var bar = el('button', 'ember-news-bar', 'Show the newest comments');
    bar.type = 'button';
    bar.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (view.pending) drawPostData(view, view.pending);
    });
    view.news.appendChild(bar);
  }

  // ---- opening and closing

  function frontPost() {
    return posts.length ? posts[posts.length - 1] : null;
  }

  /** Tells the app whether a post is open and at its top, for pull-to-refresh. */
  function tellPost() {
    var front = frontPost();
    doc.documentElement.classList.toggle('ember-post-open', !!front);
    tellApp({ t: 'post', open: !!front, top: front ? front.atTop : true });
    footSoon();
  }

  function noteTop(view) {
    var top = view.el.scrollTop <= 0;
    if (top === view.atTop) return;
    view.atTop = top;
    if (view === frontPost()) tellPost();
  }

  function mount(view) {
    posts.push(view);
    doc.body.appendChild(view.el);
    tellPost();
    // A moment later, so the app has seen the page's new address first.
    setTimeout(function () { if (view === frontPost()) tellSideFor(view); }, 250);
  }

  function unmount(view) {
    view.turn++;                       // anything still on its way is ignored
    if (view.pulling) {
      view.pulling = false;
      tellApp({ t: 'refreshed' });
    }
    dropInfoViews(view.info, view.el);
    view.el.remove();
  }

  // Closing a post is a step back, and the browser then puts the page where it was when
  // the post was opened. In a feed that can be wrong by then: a subreddit hidden from
  // its panel while the post was open, or read posts hidden or shown again, has made the
  // feed under it shorter or longer, and Ember has already kept your place in it (see
  // changeLeftOut). So for as long as a post is open over a feed, the browser is told to
  // leave the place alone.
  var usualScroll = '';
  function keepOwnPlace() {
    if (posts.length || usualScroll || !(hidesHere() || FEED_ADDRESS.test(HOME_PATH))) return;
    try {
      usualScroll = history.scrollRestoration;
      history.scrollRestoration = 'manual';
    } catch (e) { usualScroll = ''; }
  }
  function usualPlaceAgain() {
    if (!usualScroll) return;
    // (A moment later, when the step back is quite done.)
    setTimeout(function () {
      if (posts.length || !usualScroll) return;
      try { history.scrollRestoration = usualScroll; } catch (e) { /* ignore */ }
      usualScroll = '';
    }, 300);
  }

  /**
   * The comments of a post were opened: it goes on the list of what you have opened (see
   * there). Once as its screen opens, with what is known by then, and once more if
   * Reddit's answer names other posts of the same thing.
   */
  function noteComments(view) {
    var marks = view.info ? marksOf(view.info).slice() : [markOf('post:' + view.target.id)];
    if (view.target.focus) marks.push(markOf('comment:' + view.target.focus));
    if (view.noted === marks.join(' ')) return;
    view.noted = marks.join(' ');
    noteMarks(marks);
  }

  /** Opens a post over this page. `info` is what its card already knows, if it came from one. */
  function openPost(target, info) {
    var view = makeView(target, info, true);
    keepOwnPlace();
    try {
      history.pushState({ ember: 'post', n: view.n }, '', target.path + (target.context ? '?context=' + target.context : ''));
    } catch (e) {
      // History is not available here: open the post as a page of its own.
      postSeq--;
      location.href = withTop(target.path);
      return;
    }
    mount(view);
    if (touched.own === 'portal') openThrough(view.el);
    noteComments(view);
    loadPost(view, {});
  }

  /** Tells the app again whose panel belongs to this page: a subreddit's, or that of the person whose profile it is. */
  function tellPanelAgain() {
    if (basePost) tellSideFor(basePost);
    else if (lastSide) tellApp(lastSide);
    if (lastUser) tellApp(lastUser);
  }

  // Back (and anything else that moves through the page's history) lands here.
  window.addEventListener('popstate', function (event) {
    clearTimeout(placeTimer);
    var state = event.state;
    var n = (state && state.ember === 'post') ? (state.n || 0) : 0;
    while (posts.length && (n <= baseSeq || frontPost().n > n)) unmount(posts.pop());
    if (n > baseSeq && !(posts.length && frontPost().n === n)) {
      // Forward again to a post that had been closed: open it from its address.
      var target = postTarget(location.href);
      if (target) {
        var view = makeView(target, null, true);
        view.n = n;
        if (state.y > 0) view.wantY = state.y;
        postSeq = Math.max(postSeq, n);
        mount(view);
        noteComments(view);
        loadPost(view, {});
      }
    }
    tellPost();
    if (n <= baseSeq) {
      usualPlaceAgain();
      if (location.pathname + location.search !== HOME_PATH + HOME_SEARCH) {
        // The history has moved to an address this page was not loaded for (you left
        // an open post for another page and came Back twice). Load it, as a return:
        // the saved copy and your place in it, without asking Reddit again.
        try {
          sessionStorage.setItem(RETURN_KEY, JSON.stringify({
            u: location.pathname + location.search,
            fid: (state && typeof state.fid === 'string') ? state.fid : ''
          }));
        } catch (e) { /* ignore */ }
        location.replace(location.href);
        return;
      }
      // (The step back may be the menu's: the post was open over the very feed you chose there.)
      if (takeMenuBack()) feedAgain();
      // A moment later, so the app has seen the page's address change first.
      setTimeout(function () {
        if (posts.length) return;
        tellPanelAgain();
      }, 250);
      onFeedScroll();
    } else if (frontPost()) {
      tellSideFor(frontPost());
    }
  });

  // Leaving for another page with a post on screen: remember how far down you were,
  // for when you come Back to it.
  // It is noted a moment after each scroll, with this step of the history.
  var placeTimer = 0;

  function keepPlace() {
    var front = frontPost() || basePost;
    if (front && front.data) mergeState({ y: Math.round(scrollTopOf(front)) });
  }

  function keepPlaceSoon() {
    clearTimeout(placeTimer);
    placeTimer = setTimeout(keepPlace, 300);
  }

  window.addEventListener('pagehide', function () {
    clearTimeout(placeTimer);
    keepPlace();
  });
  window.addEventListener('scroll', function () { if (basePost && !posts.length) keepPlaceSoon(); }, { passive: true });

  /** Pull-to-refresh while a post is open over the page. True when it has started. */
  function refreshPost() {
    var front = frontPost();
    if (!front) return false;
    if (!front.loading) loadPost(front, { must: true, pulled: true });
    else tellApp({ t: 'refreshed' });
    return true;
  }

  // ------------------------------------------- subreddits hidden from All

  // Subreddits you do not want in r/all and Popular. The app keeps the list, one for
  // each account, and tells every page (options.hidden). Ember leaves their posts out
  // itself, as it draws those two feeds: Reddit is asked for exactly the same pages as
  // before, and never for more of them to make up for what was left out.
  //
  // A hidden post is still drawn into the feed, but unseen (the mark "ember-hid"), so
  //
  //   - a change to the list shows at once, in place, with nothing loaded, and taking
  //     a subreddit off the list brings its posts straight back where they were;
  //   - the saved copies of a feed need no changing: whatever is put back from one
  //     goes through the same check. (Its thumbnail is not fetched while it is unseen.)
  //
  // Only these two feeds: everywhere else (Home, the subreddit itself, multireddits,
  // search, profiles, the inbox) everything shows. It works the same on Reddit's own
  // page for the feed (Fast loading off).
  //
  // Posts you have read can be left out as well (see "read posts, hidden"), in the same
  // way but with a mark of their own, "ember-hid-read". A post can have both, and shows
  // only when it has neither, so the two never undo each other.
  var HIDING_FEED = /^\/r\/(?:all(?:-[a-z0-9_-]+)?|popular)(?:\/(?:hot|new|rising|top|controversial|best|gilded))?\/?$/i;

  function hidesHere() { return HIDING_FEED.test(HOME_PATH); }

  function isHiddenHere(sub) {
    return hidesHere() && !!sub && options.hidden[String(sub).toLowerCase()] === true;
  }

  function markHidden(host, sub) {
    host.classList.toggle('ember-hid', isHiddenHere(sub));
  }

  /** Is this post left out of the feed on screen, by the list or as one you have read? */
  function leftOut(card) {
    return card.classList.contains('ember-hid') || card.classList.contains('ember-hid-read');
  }

  function nextShown(node) {
    for (var next = node.nextElementSibling; next && next !== feed.box; next = next.nextElementSibling) {
      if (next.hasAttribute('data-fullname') && !leftOut(next)) return next;
    }
    return null;
  }

  function lastShownBefore(node) {
    for (var last = node.previousElementSibling; last; last = last.previousElementSibling) {
      if (last.hasAttribute('data-fullname') && !leftOut(last)) return last;
    }
    return null;
  }

  // (Reddit's ads are never shown, so they do not count.)
  var NOT_AN_AD = ':not(.promoted):not(.promotedlink)';

  /**
   * How many posts of this feed are left out: by your list, and as read. One that is both
   * counts for the list, which would keep it out anyway.
   */
  function hiddenCounts() {
    var list = hidesHere() ? doc.querySelectorAll('#siteTable > .ember-hid' + NOT_AN_AD).length : 0;
    var read = doc.querySelectorAll('#siteTable > .ember-hid-read:not(.ember-hid)' + NOT_AN_AD).length;
    return { list: list, read: read, all: list + read };
  }

  function hiddenWords(count) {
    var all = count.all === 1 ? '1 post hidden' : count.all + ' posts hidden';
    if (!count.read) return all + ' by your list';
    if (!count.list) return count.read === 1 ? '1 read post hidden' : count.read + ' read posts hidden';
    return all + ': ' + count.read + ' you have read, ' + count.list + ' by your list';
  }

  /**
   * "12 posts hidden by your list", "34 read posts hidden", or both in one line, at the end
   * of the feed, so that a short feed is not a mystery. Read posts can be shown from here.
   */
  function showHiddenLine() {
    var box = feed.box;
    if (!box) return;
    var old = box.querySelector('.ember-hid-line');
    if (old) old.remove();
    var count = hiddenCounts();
    if (!count.all) return;
    var line = el('div', 'ember-hid-line', hiddenWords(count));
    box.insertBefore(line, box.firstChild);
    var ways = [];
    function way(words, go) {
      var button = el('button', 'ember-retry', words);
      button.type = 'button';
      button.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        go();
      });
      ways.push(button);
    }
    // A change has just left nothing at all to see, and so nothing to scroll: the next
    // page, which waits for you to move the feed, is a tap away.
    if (feed.held && feed.next && !feed.loading && !feed.stopped && !feed.failed &&
        !doc.querySelector('#siteTable > .ember-done:not(.ember-hid):not(.ember-hid-read)' + NOT_AN_AD)) {
      way('Load more', function () {
        if (feed.loading) return;
        feed.held = false;
        startLoading(true);
      });
    }
    // (Not while a page is on its way: this strip is about to move.)
    if (count.read && !feed.loading) way('Show read posts', showReadPosts);
    if (!ways.length) return;
    var row = el('div', 'ember-hid-ways');
    ways.forEach(function (button) { row.appendChild(button); });
    line.appendChild(row);
  }

  /**
   * Takes posts out of the feed on screen or brings them back (`mark` says on whose
   * account), all in one go and where the feed is. The post you are at stays at the same
   * height; if it is one of those that go, the next one that stays takes its place. As
   * with a change of layout, nothing is loaded, and a feed that has become shorter does
   * not load its next page until you move it yourself (see holdPlace).
   */
  function changeLeftOut(changing, mark) {
    if (!changing.length) return;
    var turning = new Set(changing);
    // (Those among them that now show are the ones that go.)
    function goes(card) { return turning.has(card) && !leftOut(card); }
    var stays = null;
    var top = 0;
    if (feed.box && window.scrollY > 0) {
      var first = firstInView(40);
      for (stays = first; stays && goes(stays);) stays = nextShown(stays);
      // (Past the last post, with only the strip at the end to see: the last post it is.)
      if (!first) for (stays = lastShownBefore(feed.box); stays && goes(stays);) stays = lastShownBefore(stays);
      if (stays) {
        top = stays.getBoundingClientRect().top;
        // Everything on the screen goes: what comes after it moves up into its place.
        if (first && stays !== first && top >= window.innerHeight) top = Math.max(0, first.getBoundingClientRect().top);
      }
    }
    changing.forEach(function (card) { card.classList.toggle(mark); });
    feed.held = true;
    showHiddenLine();
    if (stays) window.scrollTo(0, Math.max(0, window.scrollY + stays.getBoundingClientRect().top - top));
    footSoon();
  }

  /** Brings the feed on screen in step with the list, where it is. */
  function applyHidden() {
    if (!feed || !doc.body || !hidesHere()) return;
    // (Taken off the list elsewhere meanwhile, or the app could not keep it: nothing left to undo.)
    if (undoNote && !options.hidden[undoNote.name]) undoNote.away();
    var cards = doc.querySelectorAll('#siteTable > .ember-done');
    var changing = [];
    for (var i = 0; i < cards.length; i++) {
      var sub = (cardInfo.get(cards[i]) || {}).subreddit || cards[i].getAttribute('data-subreddit');
      if (cards[i].classList.contains('ember-hid') !== isHiddenHere(sub)) changing.push(cards[i]);
    }
    changeLeftOut(changing, 'ember-hid');
  }

  /** Puts a subreddit on the list, or takes it off: here at once, and in the app, which keeps it. */
  function setHidden(name, on) {
    if (!tellApp({ t: 'hidesub', sub: name, on: on })) {
      toast('Ember could not change your list.');
      return false;
    }
    if (on) options.hidden[name.toLowerCase()] = true;
    else delete options.hidden[name.toLowerCase()];
    applyHidden();
    return true;
  }

  function hideFromAll(name) {
    var from = window.scrollY;
    if (!setHidden(name, true)) return;
    var to = window.scrollY;
    offerUndo(name, function () {
      var unmoved = window.scrollY === to;
      // Not scrolled since: exactly where you were, posts and all.
      if (setHidden(name, false) && unmoved) window.scrollTo(0, from);
    });
  }

  // A short note with a way back. It stays longer than a plain message, and a tap on
  // anything but its button goes to what is underneath.
  var UNDO_SHOW_MS = 7000;
  var undoNote = null;           // { name, away } while one is showing
  function offerUndo(name, undo) {
    if (undoNote) undoNote.away();
    var note = el('div');
    note.id = 'ember-undo';
    note.setAttribute('role', 'status');
    note.appendChild(el('span', 'ember-undo-words', 'r/' + name + ' is hidden from All'));
    var button = el('button', 'ember-undo-button', 'Undo');
    button.type = 'button';
    note.appendChild(button);
    var timer = setTimeout(away, UNDO_SHOW_MS);
    function away() {
      clearTimeout(timer);
      note.remove();
      if (undoNote && undoNote.away === away) undoNote = null;
    }
    button.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      away();
      undo();
    });
    undoNote = { name: name.toLowerCase(), away: away };
    doc.body.appendChild(note);
  }

  // ------------------------------------------------- read posts, hidden

  // The eye in the app's title bar leaves the posts you have read out of every feed, and
  // brings them back: one switch, which the app remembers and tells every page
  // (options.hideRead). "Read" is what looks read, so another post of something you have
  // opened is left out as well (see "what you have opened").
  //
  // It works like the list above: the posts are drawn, but unseen, and Reddit is asked for
  // exactly the same pages as before. Nothing is ever loaded to make up for what is left
  // out, and the ceilings on pages that load by themselves are the same ones.
  //
  // Whether a post is left out is settled once, as it is drawn. So nothing vanishes while
  // you look at it: a post you open now looks read and stays, and so does another post of
  // the same thing further down. They go when the feed is drawn anew (you refresh, or tap
  // "Show new posts"), when you come to the feed again by the menu, or when you switch
  // the eye off and on. A step Back is not coming again: what was showing when you left
  // is still there.
  //
  // Two kinds of post always stay: those a moderator has pinned, which are there to be
  // come back to, and your own. Search, profiles, your saved posts and the inbox are never
  // touched: there you are looking for something you may well have read.
  var readSettled = new WeakSet();     // cards for which it has been settled
  var keptNames = null;                // posts that stay although you have read them (null: not looked up yet)

  function hidesReadHere() { return options.hideRead && FEED_ADDRESS.test(HOME_PATH); }

  /** The posts that were showing when you left this feed, if this is a step Back to it. */
  function namesFromBefore() {
    var names = Object.create(null);
    if (menuBack || menuArrival || !cameBack()) return names;
    try {
      var visit = (history.state && history.state.fid) || returnedFeed;
      var data = /^[a-z0-9]{6,24}$/.test(visit) ? loadJson(sessionStorage, FEED_PREFIX + visit) : null;
      if (data && Array.isArray(data.shown) && Date.now() - data.at < FEED_MAX_AGE && (data.g || 0) === generation()) {
        data.shown.forEach(function (mark) { names[mark] = true; });
      }
    } catch (e) { /* storage is switched off: they are settled like any other */ }
    return names;
  }

  /**
   * How a post that was showing is written down for a step Back. What is kept for that lies
   * where Reddit's own scripts could read it, and "was in the feed but did not show" says
   * that you have read something. So it is a mark that only Ember can make, with its key.
   */
  function shownMark(name) { return markOf(readKey + markOf(readKey + name)); }

  function leavesOutRead(info) {
    if (!hidesReadHere() || info.stickied || isMe(info.author) || !isRead(info)) return false;
    if (!keptNames) keptNames = namesFromBefore();
    return !keptNames[info.fullname] && !keptNames[shownMark(info.fullname)];
  }

  /** A post has just been drawn and checked against what you have opened: does the feed show it? */
  function settleRead(card, info) {
    if (readSettled.has(card) || !card.classList.contains('ember-feed-card')) return;
    readSettled.add(card);
    if (leavesOutRead(info)) card.classList.add('ember-hid-read');
  }

  /** The cards of this feed for which the mark "ember-hid-read" is not what it would be if they were drawn now. */
  function outOfStep() {
    var cards = doc.querySelectorAll('#siteTable > .ember-feed-card');
    var changing = [];
    for (var i = 0; i < cards.length; i++) {
      var info = cardInfo.get(cards[i]);
      if (info && cards[i].classList.contains('ember-hid-read') !== leavesOutRead(info)) changing.push(cards[i]);
    }
    return changing;
  }

  /** The switch was turned, or the feed starts anew where it is: every post in it is settled again. (`kept`: posts that stay all the same.) */
  function applyHideRead(kept) {
    if (!feed || !doc.body) return;
    keptNames = kept || Object.create(null);
    changeLeftOut(outOfStep(), 'ember-hid-read');
  }

  /** You came to this feed again by the menu, and it was still here: what you have read since is left out now. */
  function feedAgain() {
    if (!posts.length && feed.box && hidesReadHere()) applyHideRead();
  }

  /** What you have read was forgotten, or is another account's: posts left out for no reason any more come back. */
  function bringBackUnread() {
    if (!feed || !doc.body) return;
    changeLeftOut(outOfStep().filter(function (card) {
      // (Only where the app did answer.)
      return card.classList.contains('ember-hid-read') && marksOf(cardInfo.get(card)).every(function (mark) { return readKnown.has(mark); });
    }), 'ember-hid-read');
  }

  /** "Show read posts", at the end of a feed: the same switch as the eye, which follows. */
  function showReadPosts() {
    if (!tellApp({ t: 'hideread', on: false })) {
      toast('Ember could not change that.');
      return;
    }
    options.hideRead = false;
    applyHideRead();
  }

  /** The posts of this feed that show. */
  function shownNames() {
    var names = [];
    for (var node = feed.box.parentNode.firstElementChild; node && node !== feed.box; node = node.nextElementSibling) {
      if (node.hasAttribute('data-fullname') && !leftOut(node)) names.push(node.getAttribute('data-fullname'));
    }
    return names;
  }

  // ---- press and hold a post
  //
  // In r/all and Popular, resting a finger on a post opens a small sheet that offers to
  // hide its subreddit. The phone says when a press counts as a long one (the
  // "contextmenu" event, which follows the phone's own touch-and-hold setting); a
  // timer stands in where it does not. A finger that moves, a second finger, or a
  // scroll means it was something else. The vote arrows, Save and Share are left out.
  var HOLD_MS = 600;
  var HOLD_MOVE = 10;            // pixels a resting finger may drift
  var HOLD_AFTER_SCROLL = 150;   // a touch this soon after the feed moved only stops it
  var press = null;              // the finger that is down: { card, name, x, y, timer }
  var quietUntil = 0;            // lifting the finger after a hold is not a tap on what is there now
  var scrolledAt = 0;

  /** Marks the page as a feed where holding a post does something (its words then cannot be selected). */
  function markHoldFeed() {
    doc.documentElement.classList.toggle('ember-holds', hidesHere());
  }

  function endPress() {
    if (press) clearTimeout(press.timer);
    press = null;
  }

  function onHold() {
    var name = press && press.name;
    endPress();
    if (!name || posts.length || sheetNow || slide) return;
    swipe = null;
    quietUntil = Infinity;
    // The finger is still down. Until the sheet has gone, a pull must not refresh the page behind it.
    tellApp({ t: 'held' });
    tellApp({ t: 'nopull', on: true });
    openSheet('r/' + name, function (list, close) {
      var row = el('button', 'ember-sheet-row ember-hide-row', 'Hide r/' + name + ' from All');
      row.type = 'button';
      row.addEventListener('click', function (e) {
        e.preventDefault();
        afterSheet(close, function () { hideFromAll(name); });
      });
      list.appendChild(row);
      list.appendChild(el('div', 'ember-sheet-note', 'Keeps its posts out of r/all and Popular. You can still open r/' + name + ' itself. The list is in Settings, under Hidden from All.'));
    }, function () { tellApp({ t: 'nopull', on: false }); });
  }

  doc.addEventListener('touchstart', function (event) {
    endPress();
    quietUntil = 0;
    if (event.touches.length !== 1 || posts.length || sheetNow || !hidesHere()) return;
    if (Date.now() - scrolledAt < HOLD_AFTER_SCROLL) return;
    var target = fingerOn(event);
    var card = target && target.closest ? target.closest('#siteTable > .ember-feed-card') : null;
    if (!card || target.closest('.ember-votes, .ember-save, .ember-share')) return;
    var name = (cardInfo.get(card) || {}).subreddit || '';
    if (!HIDDEN_NAME.test(name)) return;
    press = { card: card, name: name, x: event.touches[0].clientX, y: event.touches[0].clientY, timer: setTimeout(onHold, HOLD_MS) };
  }, { passive: true, capture: true });
  doc.addEventListener('touchmove', function (event) {
    if (!press) return;
    var at = event.touches[0];
    if (event.touches.length !== 1 || Math.abs(at.clientX - press.x) > HOLD_MOVE || Math.abs(at.clientY - press.y) > HOLD_MOVE) endPress();
  }, { passive: true, capture: true });
  ['touchend', 'touchcancel'].forEach(function (what) {
    doc.addEventListener(what, function () {
      endPress();
      if (quietUntil === Infinity) quietUntil = Date.now() + 700;
    }, { passive: true, capture: true });
  });
  window.addEventListener('scroll', function () { scrolledAt = Date.now(); endPress(); }, { passive: true });
  doc.addEventListener('contextmenu', function (event) {
    if (press && (press.card.contains(event.target) || (footBar && footBar.contains(event.target)))) {
      event.preventDefault();
      onHold();
    } else if (Date.now() < quietUntil) {
      event.preventDefault();        // the timer was first
    }
  }, true);
  window.addEventListener('click', function (event) {
    if (Date.now() >= quietUntil) return;
    quietUntil = 0;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);

  // ------------------------------------------- feeds that load by themselves

  var FEED_PREFIX = 'ember-feed:';
  var FEED_GAP_MS = 3000;            // at least this long between two pages
  var FEED_MAX_PER_MINUTE = 8;       // pages loaded by themselves in any one minute
  var FEED_MAX_UNSCROLLED = 3;       // pages in a row without you scrolling
  var FEED_PAUSED = 'Paused so Reddit is not asked too often.';
  var FEED_MAX_AGE = 60 * 60 * 1000;
  var FEED_MAX_CHARS = 3000000;
  var FEED_KEEP = 6;                 // how many feeds are kept for Back and for the menu

  var feed = {
    box: null,        // the strip under the last post: loading circle, messages
    next: null,       // address of the next page, or null at the end
    loading: false,
    stopped: '',      // why loading by itself has stopped ('' while it has not)
    lastAt: 0,
    times: [],        // when recent pages were asked for
    unscrolled: 0,    // pages loaded in a row without you scrolling in between
    held: false,      // the layout was switched: no page loads by itself until you touch the feed
    trusted: false,   // you pressed "Try again" and Reddit answered
    empty: 0,         // pages in a row that added nothing
    seen: {},
    items: [],        // every post added after the first page, to rebuild on Back
    first: [],        // on a fast page: the cards of the first page, so they can be swapped
    epoch: 0,         // goes up when the feed is started again from a new first page
    refreshing: false,// on a fast page: the first page is still being brought up to date
    failed: '',       // on a fast page: why the first page could not be loaded
    offer: false,     // on a fast page: offer Reddit's own page with that message
    read: null,       // on a list drawn from Reddit's data: reads a later page (see bootList)
    noneText: ''      // on such a list: the words for "nothing here"
  };

  function isFeedPage() {
    return !isCommentsPage() && !/^\/(message|subreddits|prefs|submit|wiki|login)(\/|$)/.test(HOME_PATH);
  }

  function feedItemsIn(root) {
    return root.querySelectorAll(
      '#siteTable > .thing.link, #siteTable > .thing.comment, .search-result-link'
    );
  }

  function nextLinkIn(root) {
    var links = root.querySelectorAll('.nav-buttons a[rel~="next"]');
    if (!links.length) return null;
    var url = parseUrl(links[links.length - 1].getAttribute('href'));
    if (!url || url.hostname !== 'old.reddit.com' || url.protocol !== 'https:') return null;
    return url.pathname + url.search;
  }

  /** Posts from a page that was fetched but never shown, ready to draw or to store. */
  function recordsFrom(page) {
    var items = feedItemsIn(page);
    var records = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (item.classList.contains('promoted') || item.classList.contains('promotedlink')) continue;
      try {
        if (item.classList.contains('search-result-link')) {
          records.push({ i: slim(readSearchResult(item)) });
        } else if (item.classList.contains('link')) {
          var entry = childWithClass(item, 'entry');
          if (entry) records.push({ i: slim(readThing(item, entry)) });
        } else {
          // A comment on a profile page: kept as Reddit wrote it.
          records.push({ h: item.outerHTML, n: item.getAttribute('data-fullname') || '' });
        }
      } catch (e) { /* skip a post that cannot be read */ }
    }
    return records;
  }

  /**
   * Adds posts to the end of the feed. Returns how many were new. `first` marks
   * the first page of a fast page, which is kept apart from the pages added later.
   */
  function appendRecords(records, first) {
    var fragment = doc.createDocumentFragment();
    var added = 0;
    for (var i = 0; i < records.length; i++) {
      var record = records[i];
      var name = record.i ? record.i.fullname : (record.c ? record.c.n : (record.m ? record.m.n : record.n));
      if (name) {
        if (feed.seen[name]) continue;
        feed.seen[name] = true;
        // (A copy from before you deleted it.)
        var did = recall(name);
        if (did && did.x) continue;
      }
      try {
        if (record.i) {
          var host = el('div', 'ember-done');
          if (name) host.setAttribute('data-fullname', name);
          applyRecalled(record.i);
          drawCard(host, record.i, null);
          markHidden(host, record.i.subreddit);
          fragment.appendChild(host);
          if (first) feed.first.push(host);
        } else if (record.c) {
          // A comment in a list drawn from Reddit's data (a profile).
          var listed = listedCommentNode(record.c, false);
          fragment.appendChild(listed);
          if (first) feed.first.push(listed);
        } else if (record.m) {
          // A private message, in the inbox.
          var letter = messageNode(record.m);
          fragment.appendChild(letter);
          if (first) feed.first.push(letter);
        } else {
          var holder = doc.createElement('div');
          holder.innerHTML = record.h;
          if (!holder.firstElementChild) continue;
          fragment.appendChild(holder.firstElementChild);
        }
      } catch (e) {
        continue;
      }
      if (!first) feed.items.push(record);
      added++;
    }
    showWaitingRead();
    feed.box.parentNode.insertBefore(fragment, feed.box);
    footSoon();                 // (the switch at the foot comes with the first cards)
    return added;
  }

  /** On a fast page: draws the first page of the feed, in place of the one showing if any. */
  function drawFirstPage(records, next) {
    for (var i = 0; i < feed.first.length; i++) feed.first[i].remove();
    feed.first = [];
    if (!feed.items.length) feed.seen = {};
    appendRecords(records, true);
    feed.next = next || null;
    feed.stopped = '';
    feed.failed = '';
    feed.empty = 0;
    showFeedState();
  }

  var lastTouchAt = 0;
  var touching = false;
  doc.addEventListener('touchstart', function () { touching = true; }, { passive: true, capture: true });
  doc.addEventListener('touchend', function (e) { touching = e.touches.length > 0; lastTouchAt = Date.now(); }, { passive: true, capture: true });
  doc.addEventListener('touchcancel', function () { touching = false; lastTouchAt = Date.now(); }, { passive: true, capture: true });

  /** A newer first page arrived while you were reading: a small button offers it. */
  function offerNewFeed(records, next) {
    var old = doc.getElementById('ember-feed-news');
    if (old) old.remove();
    var bar = el('button', 'ember-news-bar', 'Show new posts');
    bar.id = 'ember-feed-news';
    bar.type = 'button';
    bar.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      bar.remove();
      // Start the feed again from the new first page.
      var table = feed.box.parentNode;
      while (table.firstChild && table.firstChild !== feed.box) table.removeChild(table.firstChild);
      feed.items = [];
      feed.first = [];
      feed.seen = {};
      feed.unscrolled = 0;
      feed.epoch++;                      // a next page still on its way belongs to the old feed
      keptNames = Object.create(null);
      var stopped = feed.stopped;
      var wasLoading = feed.loading;
      feed.loading = false;
      drawFirstPage(records, next);
      // A stop after an error still waits for "Try again".
      if (stopped && !wasLoading) feed.stopped = stopped;
      showFeedState();
      window.scrollTo(0, 0);
    });
    doc.body.appendChild(bar);
  }

  /** May the first page be swapped for a newer copy without disturbing you? */
  function maySwapFeed() {
    return !posts.length && !feed.items.length && window.scrollY < 80 && !touching && Date.now() - lastTouchAt > 400;
  }

  function showFeedState() {
    var box = feed.box;
    if (!box) return;
    box.textContent = '';
    box.className = 'ember-more';
    if (feed.loading) {
      box.classList.add('ember-more-busy');
      box.appendChild(el('div', 'ember-spin'));
    } else if (feed.failed) {
      box.classList.add('ember-more-note');
      box.appendChild(el('div', 'ember-more-text', feed.failed));
      var reload = el('button', 'ember-retry', 'Try again');
      reload.type = 'button';
      reload.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        location.reload();
      });
      box.appendChild(reload);
      if (feed.offer) box.appendChild(redditPageButton());
    } else if (feed.stopped) {
      box.classList.add('ember-more-note');
      box.appendChild(el('div', 'ember-more-text', feed.stopped));
      // (Nothing went wrong when it was only a pause, and posts left out are why it came so soon.)
      var again = el('button', 'ember-retry', feed.stopped === FEED_PAUSED && hiddenCounts().all ? 'Load more' : 'Try again');
      again.type = 'button';
      again.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (feed.loading) return;
        feed.stopped = '';
        startLoading(true);
      });
      box.appendChild(again);
    } else if (!feed.next) {
      box.classList.add('ember-more-note');
      var none = isShell && !feed.first.length && !feed.items.length;
      box.appendChild(el('div', 'ember-more-text', none ? (feed.noneText || 'There is nothing here.') : 'That is everything.'));
      if (none && feed.offerNone) box.appendChild(redditPageButton());
    }
    showHiddenLine();
  }

  function stopFeed(why) {
    feed.loading = false;
    feed.stopped = why;
    showFeedState();
  }

  function nearEnd() {
    // "Near" is one screen's height before the end comes into view. A feed in the
    // compact layout is about half as tall, so a short one, or one on a tall screen,
    // would be near its end the moment it opens. Until you scroll, its end has to be
    // in view itself: opening a feed asks Reddit for no more in Compact than in Cards.
    var ahead = (options.compact && window.scrollY <= 0) ? 1 : 2;
    return feed.box.getBoundingClientRect().top < window.innerHeight * ahead;
  }

  /** Loads the next page if you are near the end. One page at a time, never ahead. */
  function checkFeed() {
    if (!feed.box || feed.loading || feed.refreshing || feed.stopped || !feed.next || feed.held) return;
    if (doc.visibilityState === 'hidden' || posts.length) return;
    if (!nearEnd()) return;
    if (slowedDown() && !feed.trusted) {
      stopFeed('Reddit asked Ember to slow down. Wait a few minutes, then try again.');
      return;
    }
    // Ceilings, so that neither a very fast scroll nor a run of nearly empty pages
    // can send Reddit a burst of requests. Past them, the next page waits for a tap.
    var now = Date.now();
    while (feed.times.length && now - feed.times[0] > 60000) feed.times.shift();
    if (feed.times.length >= FEED_MAX_PER_MINUTE || feed.unscrolled >= FEED_MAX_UNSCROLLED) {
      stopFeed(FEED_PAUSED);
      return;
    }
    feed.unscrolled++;
    startLoading(false);
  }

  function startLoading(youAsked) {
    if (!feed.next) { showFeedState(); return; }
    feed.loading = true;
    showFeedState();
    if (youAsked) feed.unscrolled = 0;
    var wait = youAsked ? 0 : FEED_GAP_MS - (Date.now() - feed.lastAt);
    if (wait > 0) setTimeout(function () { loadMore(youAsked); }, wait); else loadMore(youAsked);
  }

  function loadMore(youAsked) {
    var address = feed.next;
    var epoch = feed.epoch;
    feed.lastAt = Date.now();
    feed.times.push(feed.lastAt);

    function refuse(why) {
      var error = new Error(why);
      error.forYou = why;
      return error;
    }

    fetch(address, { credentials: 'same-origin' }).then(function (response) {
      if (response.status === 429) {
        noteSlow();
        throw refuse('Reddit asked Ember to slow down. Wait a few minutes, then try again.');
      }
      if (response.status === 401 || response.status === 403) {
        // It may be that nobody is logged in any more. Reddit is asked, once.
        whoAmI(false).then(function (who) {
          if (who.state === 'out') tellApp({ t: 'who', state: 'out', why: who.why });
        });
      }
      if (!response.ok) throw refuse('Reddit answered with an error (' + response.status + ').');
      var landed = parseUrl(response.url);
      if (!landed || landed.hostname !== 'old.reddit.com' || /^\/login/.test(landed.pathname)) {
        throw refuse('Reddit did not send the next page.');
      }
      return response.text();
    }).then(function (html) {
      var got;
      if (feed.read) {
        // A list drawn from Reddit's data: the next page is data too.
        got = feed.read(html, address);
      } else {
        var page = new DOMParser().parseFromString(html, 'text/html');
        // A page with no posts at all is not the end of the feed: it is something
        // else (a warning page, say), so keep "Try again" on offer.
        if (!feedItemsIn(page).length) {
          if (loginWallIn(page) === 'out') tellApp({ t: 'who', state: 'out', why: 'Reddit asks for a login' });
          throw refuse('Reddit did not send the next page.');
        }
        got = { records: recordsFrom(page), next: nextLinkIn(page) };
      }
      if (epoch !== feed.epoch) { requestAnimationFrame(checkFeed); return; }   // the feed was started again meanwhile
      if (got.hidden && !got.records.length && got.next && got.next !== address) {
        // Everything on that page was left out. The page after it waits for your tap.
        feed.next = got.next;
        stopFeed(feed.hiddenText || 'Everything on the next page was left out.');
        return;
      }
      var added = appendRecords(got.records);
      var next = got.next;
      feed.next = (next === address) ? null : next;
      feed.empty = added ? 0 : feed.empty + 1;
      if (feed.empty >= 2) feed.next = null;        // going round in circles: stop
      feed.loading = false;
      showFeedState();
      // You asked and Reddit answered, so this feed may carry on by itself again.
      if (youAsked) feed.trusted = true;
      requestAnimationFrame(checkFeed);
    }).catch(function (error) {
      if (epoch !== feed.epoch) return;
      stopFeed((error && error.forYou) || 'The next page did not load. Check your connection.');
    });
  }

  // What is kept for Back belongs to one visit to a feed, not to its address: the
  // same subreddit can be in the history twice, at two different places. Each visit
  // gets a short name of its own, remembered with that step of the history.
  var feedId = '';

  function feedKey() {
    if (!feedId) {
      try { feedId = (history.state && typeof history.state.fid === 'string' && history.state.fid) || returnedFeed; } catch (e) { feedId = returnedFeed; }
      if (!/^[a-z0-9]{6,24}$/.test(feedId)) feedId = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      if (!posts.length) mergeState({ fid: feedId });
    }
    return FEED_PREFIX + feedId;
  }

  function cameBack() {
    if (returned) return true;
    try {
      var entries = performance.getEntriesByType('navigation');
      return !!entries.length && entries[0].type === 'back_forward';
    } catch (e) {
      return false;
    }
  }

  /** The first post or comment of the feed whose lower edge is more than `edge` pixels down the screen. */
  function firstInView(edge) {
    for (var node = feed.box.parentNode.firstElementChild; node && node !== feed.box; node = node.nextElementSibling) {
      if (node.hasAttribute('data-fullname') && node.getBoundingClientRect().bottom > edge) return node;
    }
    return null;
  }

  /**
   * Notes the post you are at. The function it returns puts that post back at the
   * same height after the posts have changed size (see showLayout).
   *
   * Smaller posts bring the end of the feed nearer, which would load the next page.
   * Choosing a layout must not ask Reddit for anything, so that waits until you
   * move the feed yourself.
   */
  function holdPlace() {
    var node = window.scrollY > 0 ? firstInView(40) : null;
    var top = node ? node.getBoundingClientRect().top : 0;
    // One you have half scrolled past gives way to the next, where there is one on screen.
    var next = node && nextShown(node);
    if (node && top < 0 && next && next.getBoundingClientRect().top < window.innerHeight / 2) {
      node = next;
      top = next.getBoundingClientRect().top;
    }
    return function () {
      feed.held = true;
      if (!node) return;
      var box = node.getBoundingClientRect();
      window.scrollTo(0, Math.max(0, window.scrollY + box.top - Math.max(top, 41 - box.height)));
    };
  }

  /** You moved the feed yourself: pages may load by themselves again. (A tap is not enough.) */
  function letGo() {
    if (!feed.held || sideHold) return;      // (nor is a finger resting on the tab that switches sides)
    feed.held = false;
    onFeedScroll();
  }

  /**
   * Keeps what was added to this feed, and where you were in it, for when you come
   * Back from a post. It stays on the phone, in the page's own short-lived storage.
   */
  function saveFeed() {
    if (!feed.box) return;
    var key = feedKey();
    try {
      var data = { at: Date.now(), next: feed.next, items: feed.items, y: window.scrollY, id: '', top: 0, g: generation(), compact: options.compact, hid: hiddenCounts().all };
      if (feed.stopped === FEED_PAUSED) data.paused = true;
      if (feed.unscrolled) data.unscrolled = feed.unscrolled;
      if (hidesReadHere() && readKey) data.shown = shownNames().map(shownMark);
      // Your place: the first post still (partly) on screen. Found by position, since
      // a post open over the feed would be in the way of asking what is "under" a point.
      var anchor = firstInView(40);
      if (anchor) {
        data.id = anchor.getAttribute('data-fullname');
        data.top = Math.round(anchor.getBoundingClientRect().top);
      }
      var text = JSON.stringify(data);
      if (text.length > FEED_MAX_CHARS) {
        sessionStorage.removeItem(key);
        return;
      }
      // Keep only the most recent few feeds.
      var others = [];
      for (var i = 0; i < sessionStorage.length; i++) {
        var name = sessionStorage.key(i);
        if (name && name.indexOf(FEED_PREFIX) === 0 && name !== key) {
          others.push({ name: name, at: (loadJson(sessionStorage, name) || {}).at || 0 });
        }
      }
      others.sort(function (a, b) { return a.at - b.at; });
      while (others.length > FEED_KEEP - 1) sessionStorage.removeItem(others.shift().name);
      try {
        sessionStorage.setItem(key, text);
      } catch (full) {
        // No room: the oldest kept feeds go, one at a time, until this one fits.
        var fits = false;
        while (!fits && others.length) {
          sessionStorage.removeItem(others.shift().name);
          try { sessionStorage.setItem(key, text); fits = true; } catch (stillFull) { /* drop another */ }
        }
        if (!fits) { sessionStorage.removeItem(key); return; }
      }
      notePlace();
    } catch (e) { /* storage is switched off: Back simply starts at the first page */ }
  }

  /**
   * On the feed the menu opened: notes under the feed's address which saved visit
   * holds your place, for the next time the menu brings you here.
   */
  function notePlace() {
    if (!menuRoot || !feedId) return;
    try {
      var places = loadJson(sessionStorage, PLACES_KEY) || {};
      var address = HOME_PATH + HOME_SEARCH;
      delete places[address];                 // so that it becomes the newest entry
      places[address] = feedId;
      var names = Object.keys(places);
      for (var i = 0; i < names.length - PLACES_MAX; i++) delete places[names[i]];
      saveJson(sessionStorage, PLACES_KEY, places);
    } catch (e) { /* ignore */ }
  }

  /** After Back, or a return through the menu: puts the later pages back without asking Reddit for them again. */
  function restoreFeed() {
    var key = feedKey();
    var data = null;
    try {
      if (cameBack()) data = loadJson(sessionStorage, key);
      else sessionStorage.removeItem(key);
    } catch (e) { /* ignore */ }
    if (!data || !data.items || !(Date.now() - data.at < FEED_MAX_AGE) || (data.g || 0) !== generation()) {
      // Nothing of ours to put back: leave finding your place to the browser. (An
      // earlier visit to this same page may have told it not to.)
      try { history.scrollRestoration = 'auto'; } catch (e) { /* ignore */ }
      return;
    }
    try { history.scrollRestoration = 'manual'; } catch (e) { /* ignore */ }
    appendRecords(data.items);
    feed.next = data.next || null;

    function place() {
      var anchor = null;
      if (data.id) {
        var all = doc.querySelectorAll('[data-fullname]');
        for (var i = 0; i < all.length; i++) {
          if (all[i].getAttribute('data-fullname') === data.id) { anchor = all[i]; break; }
        }
      }
      // It has been left out since (its subreddit is hidden from All, or you have read it): the post after it takes its place.
      if (anchor && leftOut(anchor)) anchor = nextShown(anchor) || lastShownBefore(anchor);
      if (anchor) {
        // (Should the feed be in the other layout by now, the post is still kept on screen.)
        var box = anchor.getBoundingClientRect();
        window.scrollTo(0, Math.max(0, box.top + window.scrollY - Math.max(data.top, 41 - box.height)));
      } else if (data.y > 0) {
        window.scrollTo(0, data.y);
      }
    }
    // (In the other layout by now: its end may be nearer than when you left it, and
    // that alone must not load the next page. See holdPlace.)
    // The same when posts have been hidden, or shown again, since you left.
    // And wherever posts are left out a feed can be all but empty: it then loads nothing
    // until you move it, or not before your tap if it had come to its limit when you left.
    if (options.compact !== !!data.compact || data.hid || hiddenCounts().all) feed.held = true;
    if (data.paused && feed.next) feed.stopped = FEED_PAUSED;
    feed.unscrolled = data.unscrolled || 0;
    showFeedState();
    place();
    // Once more when the first screen has settled, unless you have moved since.
    var placedAt = window.scrollY;
    setTimeout(function () {
      if (Math.abs(window.scrollY - placedAt) < 4) place();
    }, 350);
  }

  var feedCheckQueued = false;
  function onFeedScroll() {
    if (feedCheckQueued) return;
    feedCheckQueued = true;
    requestAnimationFrame(function () {
      feedCheckQueued = false;
      checkFeed();
    });
  }

  function onRealScroll() {
    if (feed.held) return;             // (not you: the place being kept after the layout was switched)
    feed.unscrolled = 0;
    onFeedScroll();
  }

  /** Starts watching the scroll position, and keeps the feed for Back when you leave. */
  function startFeed() {
    // From here on the stylesheet hides Reddit's own "next" button.
    doc.documentElement.classList.add('ember-auto');
    markHoldFeed();
    window.addEventListener('scroll', onRealScroll, { passive: true });
    ['touchmove', 'wheel', 'keydown'].forEach(function (what) {
      window.addEventListener(what, letGo, { passive: true, capture: true });
    });
    window.addEventListener('pagehide', saveFeed);
    doc.addEventListener('visibilitychange', function () {
      if (doc.visibilityState === 'hidden') saveFeed(); else onFeedScroll();
    });
  }

  /** A feed on one of Reddit's own pages. */
  function setUpFeed() {
    if (feed.box || !isFeedPage()) return;
    var items = feedItemsIn(doc);
    if (!items.length) return;
    for (var i = 0; i < items.length; i++) {
      var name = items[i].getAttribute('data-fullname');
      if (name) feed.seen[name] = true;
    }
    var last = items[items.length - 1];
    feed.box = el('div', 'ember-more');
    last.parentNode.insertBefore(feed.box, last.nextSibling);
    feed.next = nextLinkIn(doc);
    startFeed();
    restoreFeed();
    showFeedState();
    onFeedScroll();
  }

  // ------------------------------------------------------------ fast pages

  // For a feed or a post, the app hands the WebView a bare page of its own at once
  // (see MainActivity.shellFor) with no request to Reddit. This part draws on it:
  // first the copy of the feed saved on the phone last time, then what Reddit
  // answers to the one request made here. That request takes the place of the page
  // load, so Reddit is asked exactly as often as before.
  //
  // If a fast page cannot show an address (a private subreddit, an "are you over
  // 18" page, anything unexpected), it tells the app, which loads Reddit's own
  // page there instead.

  var isShell = false;
  var FEED_BACK_FRESH_MS = 10 * 60 * 1000;   // after Back, a copy this recent is not asked for again
  var FEED_SORTS = [['hot', 'Hot'], ['new', 'New'], ['rising', 'Rising'], ['top', 'Top'], ['controversial', 'Controversial']];
  var FEED_TIMES = [['hour', 'Hour'], ['day', 'Today'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['all', 'All time']];
  var FEED_ADDRESS = /^\/(r\/[^\/]+|user\/[^\/]+\/m\/[^\/]+)?(?:\/?(hot|new|rising|top|controversial|best))?\/?$/;
  var gaveUp = false;

  /** Hands this address back to Reddit's own page. False when that is not possible. */
  function giveUpShell() {
    if (!isShell || gaveUp) return gaveUp;
    gaveUp = tellApp({ t: 'noshell', path: HOME_PATH });
    return gaveUp;
  }

  /**
   * "Open Reddit's page": for an address Reddit would not hand over here (private,
   * needs confirming, gone). The app loads Reddit's own page for the address on
   * screen. That is a second request, so it only ever happens on your tap.
   */
  function redditPageButton() {
    var button = el('button', 'ember-retry ember-reddit-page', "Open Reddit's page");
    button.type = 'button';
    button.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (!tellApp({ t: 'noshell', path: location.pathname })) location.reload();
    });
    return button;
  }

  function navigationKind() {
    if (returned) return 'back_forward';
    try {
      var entries = performance.getEntriesByType('navigation');
      return entries.length ? entries[0].type : '';
    } catch (e) {
      return '';
    }
  }

  function pill(label, href, selected) {
    var item = el('li', selected ? 'selected' : '');
    var link = el('a', 'choice', label);
    link.href = href;
    item.appendChild(link);
    return item;
  }

  /** The row of sort tabs (and, for Top and Controversial, the row of time spans). */
  function drawFeedHeader() {
    var match = FEED_ADDRESS.exec(HOME_PATH) || [];
    var base = match[1] ? '/' + match[1] : '';
    var sort = match[2] || 'hot';
    var header = el('div');
    header.id = 'header';
    var left = el('div');
    left.id = 'header-bottom-left';
    var tabs = el('ul', 'tabmenu');
    for (var i = 0; i < FEED_SORTS.length; i++) {
      var name = FEED_SORTS[i][0];
      tabs.appendChild(pill(FEED_SORTS[i][1], base + '/' + (name === 'hot' ? '' : name + '/'), name === sort));
    }
    left.appendChild(tabs);
    if (sort === 'top' || sort === 'controversial') {
      var chosen = 'day';
      try { chosen = new URLSearchParams(HOME_SEARCH).get('t') || 'day'; } catch (e) { /* keep day */ }
      var times = el('ul', 'tabmenu ember-times');
      for (i = 0; i < FEED_TIMES.length; i++) {
        var span = FEED_TIMES[i][0];
        times.appendChild(pill(FEED_TIMES[i][1], base + '/' + sort + '/?sort=' + sort + '&t=' + span, span === chosen));
      }
      left.appendChild(times);
    }
    header.appendChild(left);
    // Reddit's own account strip is copied in here (unseen) once Reddit has answered.
    var strip = el('div');
    strip.id = 'header-bottom-right';
    header.appendChild(strip);
    return header;
  }

  /**
   * Takes from Reddit's page what the app reads from every page: whether you are
   * logged in and as whom, the log out button, unread mail, the subreddit's side
   * column, and the key Reddit wants with each vote.
   */
  function readChrome(page, html) {
    var hash = '';
    var field = page.querySelector('form.logout input[name="uh"]');
    if (field) hash = field.value || '';
    if (!hash) {
      var found = /"modhash":\s*"([A-Za-z0-9]*)"/.exec(html);
      if (found) hash = found[1];
    }
    noteHash(hash);
    var voteKey = /"vote_hash":\s*"([^"\\]{1,400})"/.exec(html);
    knownVoteHash = voteKey ? voteKey[1] : '';

    reportMail(page);
    reportSide(page);
    noteMe(page);
    var tabs = tabsIn(page);
    if (doc.body && page.body) doc.body.classList.toggle('loggedin', page.body.classList.contains('loggedin'));
    var theirs = page.getElementById('header-bottom-right');
    var ours = doc.getElementById('header-bottom-right');
    if (theirs && ours) {
      ours.textContent = '';
      var bad = theirs.querySelectorAll('script, style, link, iframe, img');
      for (var i = 0; i < bad.length; i++) bad[i].remove();
      var all = theirs.querySelectorAll('*');
      for (i = 0; i < all.length; i++) {
        for (var a = all[i].attributes.length - 1; a >= 0; a--) {
          if (all[i].attributes[a].name.toLowerCase().indexOf('on') === 0) all[i].removeAttribute(all[i].attributes[a].name);
        }
      }
      while (theirs.firstChild) ours.appendChild(doc.adoptNode(theirs.firstChild));
      theirs.textContent = '';
    }
    if (page.title) doc.title = page.title;
    return tabs;
  }

  /** The sort tabs as Reddit itself lists them for this feed, in place of the guessed ones. */
  function drawTabs(tabs) {
    var list = doc.querySelector('#header ul.tabmenu:not(.ember-times)');
    if (!list || !tabs || !tabs.length || tabs.length < 2) return;
    list.textContent = '';
    for (var i = 0; i < tabs.length && i < 12; i++) {
      if (typeof tabs[i].l !== 'string' || typeof tabs[i].h !== 'string' || tabs[i].h.charAt(0) !== '/') continue;
      list.appendChild(pill(tabs[i].l, tabs[i].h, !!tabs[i].s));
    }
    var chosen = list.querySelector('li.selected');
    if (chosen && chosen.scrollIntoView && list.scrollWidth > list.clientWidth) {
      list.scrollLeft = Math.max(0, chosen.offsetLeft - 12);
    }
  }

  function tabsIn(page) {
    var items = page.querySelectorAll('#header .tabmenu li');
    var tabs = [];
    for (var i = 0; i < items.length; i++) {
      var link = items[i].querySelector('a');
      var url = link && parseUrl(link.getAttribute('href') || '');
      var label = link ? link.textContent.trim().slice(0, 24) : '';
      if (!url || url.hostname !== 'old.reddit.com' || !label || /^promoted$/i.test(label)) continue;
      tabs.push({
        l: label.charAt(0).toUpperCase() + label.slice(1),
        h: url.pathname + url.search,
        s: items[i].classList.contains('selected')
      });
    }
    return tabs;
  }

  function sameAddress(landed) {
    if (!landed || landed.hostname !== 'old.reddit.com') return false;
    var strip = function (path) { return path.replace(/\/+$/, '').toLowerCase(); };
    return strip(landed.pathname) === strip(HOME_PATH);
  }

  /** A feed on a fast page. */
  function bootFeed() {
    var began = performance.now();
    var notes = ['page ready ' + Math.round(began) + ' ms after the tap'];
    var key = 'feed:' + HOME_PATH + HOME_SEARCH;
    var kind = navigationKind();
    var drawn = '';               // '', 'saved' or 'fresh'
    var settled = false;

    doc.body.classList.add('listing-page');
    doc.body.appendChild(drawFeedHeader());
    var content = el('div', 'content');
    content.setAttribute('role', 'main');
    var table = el('div', 'sitetable linklisting');
    table.id = 'siteTable';
    content.appendChild(table);
    doc.body.appendChild(content);

    feed.box = el('div', 'ember-more');
    table.appendChild(feed.box);
    feed.loading = true;
    startFeed();

    function finish(ok, status) {
      if (settled) return;
      settled = true;
      feed.refreshing = false;
      if (feed.loading) {
        feed.loading = false;
        showFeedState();
      }
      tellApp({ t: 'fed', ok: ok, status: status || 0 });
      tellShown();
      notes.push('total ' + Math.round(performance.now() - began) + ' ms');
      tellApp({ t: 'timing', text: 'feed ' + HOME_PATH.slice(0, 60) + ': ' + notes.join(', ') });
      requestAnimationFrame(checkFeed);
    }

    var held = null;              // a saved copy kept back while you refresh

    function show(records, next, from) {
      drawn = from;
      feed.loading = false;
      drawFirstPage(records, next);
      showFeedState();
      restoreFeed();
      tellShown();
    }

    /** The subreddit's panel, from the copy saved with the feed. */
    function showSavedSide(saved) {
      if (!saved.side || lastSide || saved.side.t !== 'side') return;
      lastSide = saved.side;
      lastSide.subscribed = null;            // may have changed since; the app knows better
      lastSide.loggedIn = !!modhash();
      tellApp(lastSide);
    }

    function ask() {
      var asked = performance.now();
      var answered = 0;
      var moved = null;
      return timedFetch(HOME_PATH + HOME_SEARCH, { credentials: 'same-origin', cache: 'no-cache' }, 20000).then(function (response) {
        answered = performance.now();
        notes.push('Reddit answered in ' + Math.round(answered - asked) + ' ms');
        if (response.status === 429) {
          noteSlow();
          throw refuse('Reddit asked Ember to slow down. Wait a few minutes, then pull down to refresh.', 429);
        }
        if (response.status === 401 || response.status === 403 || response.status === 404 || response.status === 451) {
          return failWith(response, response.status, 'Reddit answered ' + response.status);
        }
        if (!response.ok) throw refuse('Reddit answered with an error (' + response.status + ').', response.status);
        var landed = parseUrl(response.url);
        if (!sameAddress(landed)) {
          // Reddit sent another address. Another feed (a renamed subreddit, r/random)
          // is shown as that feed; anything else is for Reddit's own page.
          if (landed && landed.hostname === 'old.reddit.com' && landed.protocol === 'https:' &&
              FEED_ADDRESS.test(landed.pathname) && !drawn && !held && !posts.length) {
            moved = landed;
          } else {
            // (Code 302: this one address is the matter, not feeds as a whole.)
            return failWith(response, 302, 'Reddit sent another address in place of the feed');
          }
        }
        return response.text();
      }).then(function (html) {
        var read = performance.now();
        notes.push('download ' + Math.round(read - answered) + ' ms');
        var page = new DOMParser().parseFromString(html, 'text/html');
        // No posts and no list for them either: not a feed at all. Reddit's own page will say why.
        if (!feedItemsIn(page).length && !page.getElementById('siteTable')) {
          // A page Reddit puts in the way of one subreddit ("are you over 18", quarantined,
          // private, banned) is about that address only: code 303. Anything else: 0.
          var gate = page.querySelector('.interstitial, form[action*="over18"], .content.interstitial, #classy-error, .errorpage');
          throw undrawable(gate ? 303 : 0, gate ? 'Reddit put a page of its own in the way' : 'Reddit sent a page that is not a feed', html);
        }
        if (moved) {
          HOME_PATH = moved.pathname;
          HOME_SEARCH = moved.search;
          key = 'feed:' + HOME_PATH + HOME_SEARCH;
          try { history.replaceState(history.state, '', HOME_PATH + HOME_SEARCH); } catch (e) { /* ignore */ }
          var oldHeader = doc.getElementById('header');
          if (oldHeader) oldHeader.parentNode.replaceChild(drawFeedHeader(), oldHeader);
          markHoldFeed();
        }
        var records = recordsFrom(page);
        var next = nextLinkIn(page);
        var tabs = readChrome(page, html);
        drawTabs(tabs);
        // Saved as it arrived, before anything on screen can change it.
        cachePut(key, { records: records, next: next, side: lastSide, tabs: tabs });
        if (!drawn) {
          show(records, next, 'fresh');
        } else if (maySwapFeed()) {
          // (What you have opened from the saved copy in the meantime stays.)
          if (hidesReadHere()) {
            if (!keptNames) keptNames = namesFromBefore();
            shownNames().forEach(function (name) { keptNames[name] = true; });
          }
          drawFirstPage(records, next);
          drawn = 'fresh';
        } else {
          // You have started reading: nothing moves, and a button offers the new posts.
          var shown = [];
          var arrived = [];
          // (New posts that would be left out of this feed are no reason to offer it.)
          for (var f = 0; f < feed.first.length; f++) {
            if (!leftOut(feed.first[f])) shown.push((cardInfo.get(feed.first[f]) || {}).fullname || '');
          }
          if (hidesReadHere()) askRead(records.map(function (one) { return one.i; }).filter(Boolean));
          for (f = 0; f < records.length; f++) {
            var post = records[f].i;
            if (post && (isHiddenHere(post.subreddit) || (shown.indexOf(post.fullname) < 0 && leavesOutRead(post)))) continue;
            arrived.push(post ? post.fullname : records[f].n);
          }
          if (shown.join() !== arrived.join()) offerNewFeed(records, next);
          notes.push('newer copy held back while you read');
        }
        notes.push('drawing ' + Math.round(performance.now() - read) + ' ms');
        finish(true, 0);
      });
    }

    cacheGet(key).then(function (entry) {
      var saved = entry && entry.v && entry.v.records && entry.v.records.length ? entry.v : null;
      if (saved && kind === 'reload') {
        // You pulled down to refresh: wait for the new posts, and fall back on the
        // saved copy only if Reddit cannot be reached.
        held = saved;
        showSavedSide(saved);
      } else if (saved) {
        show(saved.records, saved.next || null, 'saved');
        showSavedSide(saved);
        drawTabs(saved.tabs);
        notes.push('saved copy shown after ' + Math.round(performance.now() - began) + ' ms');
        // Coming Back to a feed that was fetched minutes ago asks Reddit nothing.
        if (kind === 'back_forward' && Date.now() - entry.t < FEED_BACK_FRESH_MS) {
          notes.push('came Back, so Reddit was not asked');
          finish(true, 0);
          return null;
        }
        // The next page waits until the first one is up to date.
        feed.refreshing = true;
      }
      return ask();
    }).catch(function (error) {
      var status = (error && error.status) || 0;
      var why = (error && error.forYou) || 'This did not load. Check your connection, then pull down to refresh.';
      if (status === -1) {
        why = 'Reddit did not show this feed here. It may be private, need confirming on Reddit, or not exist.';
        feed.offer = true;
        // Reddit's own page is shown in its place, unless a saved copy is on screen.
        cannotShow('feed', HOME_PATH, error, !!drawn || !!held);
      }
      if (!drawn && held) {
        show(held.records, held.next || null, 'saved');
        drawTabs(held.tabs);
      }
      if (drawn) {
        toast(status === 429 ? 'Reddit asked Ember to slow down. This is the saved copy.' : 'Could not refresh. This is the saved copy.');
      } else {
        feed.loading = false;
        feed.next = null;
        feed.failed = why;
        showFeedState();
      }
      notes.push('failed' + (status > 0 ? ' (' + status + ')' : ''));
      finish(false, status > 0 ? status : 0);
    });
  }

  /** A post's own address on a fast page: the post's screen is the whole page. */
  function bootPost() {
    var target = postTarget(location.href);
    if (!target) {
      if (!giveUpShell()) showShellProblem();
      return;
    }
    basePost = makeView(target, null, false);
    basePost.n = baseSeq;
    try {
      if (navigationKind() === 'back_forward' && history.state && history.state.y > 0) basePost.wantY = history.state.y;
      history.scrollRestoration = 'manual';
    } catch (e) { /* ignore */ }
    postSeq = Math.max(postSeq - 1, baseSeq);
    doc.body.classList.add('comments-page');
    doc.body.appendChild(basePost.el);
    noteComments(basePost);
    // A reload (pull-to-refresh) always asks Reddit; otherwise a copy saved moments ago will do.
    loadPost(basePost, { must: navigationKind() === 'reload' });
  }

  function showShellProblem() {
    var box = el('div', 'ember-more ember-more-note');
    box.appendChild(el('div', 'ember-more-text', 'This page could not be shown. Pull down to try again.'));
    doc.body.appendChild(box);
    tellApp({ t: 'fed', ok: false, status: 0 });
    tellShown();
  }

  function bootShell() {
    if (!doc.body) throw new Error('no body');
    if (POST_PATH.test(HOME_PATH)) bootPost();
    else if (SUBMIT_PATH.test(HOME_PATH)) bootSubmit();
    else if (FEED_ADDRESS.test(HOME_PATH)) bootFeed();
    else if (USER_PATH.test(HOME_PATH)) bootUser();
    else if (SEARCH_PATH.test(HOME_PATH)) bootSearch();
    else if (INBOX_PATH.test(HOME_PATH)) bootInbox();
    else if (COMPOSE_PATH.test(HOME_PATH)) bootCompose();
    else if (!giveUpShell()) showShellProblem();
  }

  // ------------------------------------------- logged out, and the safety net

  // Old Reddit can only be used with an account. With nobody logged in, Reddit
  // answers every address with a page that asks you to log in, and the app shows
  // its login screen instead. This part recognises that page, wherever it turns
  // up: as one of Reddit's own pages in the app, or as the answer to something a
  // fast page asked for.

  /**
   * What a page of Reddit's says about being logged in: 'in', 'out', 'maybe' (it
   * looks like a request to log in, but does not say so in as many words) or ''
   * (it does not say: an error page, for one).
   */
  function loginWallIn(page) {
    try {
      var body = page && page.body;
      if (!body) return '';
      if (body.classList.contains('loggedin')) return 'in';
      var strip = page.querySelector('#header-bottom-right');
      if (strip && strip.querySelector('.user a.login-required')) return 'out';
      var words = (body.textContent || '').replace(/\s+/g, ' ').slice(0, 8000);
      if (/accounts? (are|is) required|log ?in to use old reddit/i.test(words)) return 'out';
      if (!strip && !page.getElementById('siteTable') &&
          page.querySelector('input[type="password"], form[action*="login"], a[href*="/login"], auth-flow-manager, faceplate-form')) {
        return 'maybe';
      }
    } catch (e) { /* it does not say */ }
    return '';
  }

  function pageFrom(text) {
    try { return new DOMParser().parseFromString(String(text || '').slice(0, 600000), 'text/html'); } catch (e) { return null; }
  }

  var whoAt = 0;
  var whoAnswer = null;
  var whoWaiting = null;

  /**
   * Asks Reddit whether anyone is logged in, and as whom. One small request; a
   * second (one post of r/all, as a page) only if the first does not settle it.
   * Not asked again within twenty seconds unless `force` is set. Resolves with
   * { state: 'in' | 'out' | 'unknown', name, why, codes }; never rejects.
   */
  function whoAmI(force) {
    if (whoWaiting) return whoWaiting;
    if (!force && whoAnswer && Date.now() - whoAt < 20000) return Promise.resolve(whoAnswer);
    whoAt = Date.now();
    var codes = [];

    function done(state, name, why) {
      whoAnswer = { state: state, name: name || '', why: why, codes: codes };
      whoWaiting = null;
      return whoAnswer;
    }

    function second() {
      return timedFetch('/r/all/?limit=1', { credentials: 'same-origin', cache: 'no-store' }, 15000).then(function (response) {
        codes.push('page ' + response.status);
        if (response.status === 429) {
          noteSlow();
          return done('unknown', '', 'Reddit asked Ember to slow down');
        }
        return response.text().then(function (html) {
          var page = pageFrom(html);
          var says = page ? loginWallIn(page) : '';
          if (says === 'in') {
            noteMe(page);
            var field = page.querySelector('form.logout input[name="uh"]');
            if (field && field.value) noteHash(field.value);
            var link = page.querySelector('#header-bottom-right .user a');
            var name = link ? link.textContent.trim() : '';
            return done('in', USER_NAME.test(name) ? name : '', 'a page of Reddit says so');
          }
          if (says === 'out') return done('out', '', 'Reddit asks for a login');
          // (A page that only looks like a login page is not taken as "logged out": a
          // "blocked" page of Reddit's looks like that too. Only Reddit's plain word counts.)
          return done('unknown', '', 'Reddit did not say');
        });
      }).catch(function () {
        codes.push('page failed');
        return done('unknown', '', 'Reddit could not be reached');
      });
    }

    whoWaiting = timedFetch('/api/me.json?raw_json=1', { credentials: 'same-origin', cache: 'no-store' }, 15000).then(function (response) {
      codes.push('me ' + response.status);
      if (response.status === 429) {
        noteSlow();
        return done('unknown', '', 'Reddit asked Ember to slow down');
      }
      return response.text().then(function (text) {
        var json = null;
        try { json = JSON.parse(text); } catch (e) { json = null; }
        var d = json && json.data;
        if (d && typeof d.name === 'string' && USER_NAME.test(d.name)) {
          if (typeof d.modhash === 'string' && d.modhash) noteHash(d.modhash);
          rememberMe(d.name);
          return done('in', d.name, 'Reddit says so');
        }
        // Reddit's answer to this question when nobody is logged in: an empty answer.
        if (response.ok && json && typeof json === 'object' && !Array.isArray(json) && !Object.keys(json).length) {
          return done('out', '', 'Reddit says nobody is logged in');
        }
        if (!json && loginWallIn(pageFrom(text)) === 'out') return done('out', '', 'Reddit asks for a login');
        return second();
      });
    }, function () {
      codes.push('me failed');
      return done('unknown', '', 'Reddit could not be reached');
    }).catch(function () {
      return done('unknown', '', 'Reddit could not be reached');
    });
    return whoWaiting;
  }

  // ---- the safety net

  // Every screen Ember draws itself (a feed, a post and its comments, a profile,
  // search results, the inbox, the forms) is drawn from an answer of Reddit's.
  // Reddit changes now and then, and an answer may one day be something this
  // script cannot read, or Reddit may stop answering that kind of question. Then
  // the screen is not left broken: the app is told, and it loads Reddit's own page
  // for that address (restyled as always) and notes in Settings > Diagnostics what
  // went wrong. Should the same kind of screen keep failing, the app shows that
  // kind as Reddit's pages for a few hours without trying; the other kinds carry
  // on as they are. Because this script arrives with every look update, a fix for
  // the broken screen needs no new app.
  //
  // What is NOT handed over: a failure of the connection, Reddit's own errors
  // (5xx) and "too many requests". Reddit's page would fail the same way, and
  // loading it would only be one request more.

  /** An error for an answer that cannot be drawn. `code` is Reddit's (0 when the answer came but made no sense). */
  function undrawable(code, why, text) {
    var error = refuse('', -1);
    error.code = code || 0;
    error.why = why;
    error.page = text ? pageFrom(text) : null;
    return error;
  }

  /** Reads what Reddit sent with a refusal (it may be the page that asks for a login), then fails with it. */
  function failWith(response, code, why) {
    return response.text().then(function (text) { return text; }, function () { return ''; }).then(function (text) {
      throw undrawable(code, why, text);
    });
  }

  var toldCannot = {};

  /**
   * Reddit answered, but not with something that can be drawn. `what` is the kind
   * of screen, `path` its address, `stay` true when something is on screen anyway
   * (a saved copy), so that nothing should be loaded in its place.
   */
  function cannotShow(what, path, error, stay) {
    var code = (error && error.code) || 0;
    var why = String((error && error.why) || 'Reddit sent something Ember could not read').slice(0, 120);
    var says = (error && error.page) ? loginWallIn(error.page) : '';
    if (toldCannot[path]) return;
    toldCannot[path] = true;

    function hand() {
      tellApp({ t: 'noshell', path: path, auto: true, kind: what, code: code, why: why, stay: !!stay });
    }
    function out(words) {
      tellApp({ t: 'who', state: 'out', why: words });
    }

    if (says === 'out') { out('Reddit asks for a login'); return; }
    // Something that is not there is not there on Reddit's own page either.
    if (code === 404) return;
    if (says === 'in' || !(says === 'maybe' || code === 401 || code === 403)) { hand(); return; }
    // It may be that nobody is logged in any more. Reddit is asked, once.
    whoAmI(false).then(function (who) {
      if (who.state === 'out') out(who.why); else hand();
    });
  }

  /** The small note on one of Reddit's own pages that is shown in place of a screen of Ember's. */
  function fellBack() {
    if (isShell || !doc.body || doc.getElementById('ember-fellback')) return 'no';
    var chip = el('div', '', "Showing Reddit's page");
    chip.id = 'ember-fellback';
    doc.body.appendChild(chip);
    requestAnimationFrame(function () { chip.classList.add('ember-show'); });
    setTimeout(function () { chip.classList.remove('ember-show'); }, 6000);
    setTimeout(function () { chip.remove(); }, 6600);
    return 'ok';
  }

  // --------------------------------------- lists drawn from Reddit's data

  // A person's profile and the search results are fast pages too. They are not
  // drawn from one of Reddit's web pages, as a feed is, but from the plain data
  // Reddit sends for the same address (the kind of answer a post's screen is
  // drawn from). That is why nothing of old Reddit's own layout can show on them:
  // every card, button and colour on these pages is Ember's.
  //
  // They use the feed's machinery all the same: one request for the first page,
  // the saved copy shown first, more pages added as you near the end under the
  // same ceilings, and the place kept for Back.

  var USER_PATH = /^\/(?:user|u)\/([A-Za-z0-9_-]{2,24})(?:\/(overview|submitted|comments|saved|upvoted|downvoted|hidden|gilded))?\/?$/;
  var SEARCH_PATH = /^\/(?:r\/([A-Za-z0-9_+]{2,300})\/)?search\/?$/;
  var LIST_TIMES = [['hour', 'Past hour'], ['day', 'Past day'], ['week', 'Past week'], ['month', 'Past month'], ['year', 'Past year'], ['all', 'All time']];
  var USER_SORTS = [['new', 'New'], ['hot', 'Hot'], ['top', 'Top'], ['controversial', 'Controversial']];
  var USER_TABS = [['overview', 'Overview'], ['submitted', 'Posts'], ['comments', 'Comments']];
  var MY_TABS = [['saved', 'Saved'], ['upvoted', 'Upvoted'], ['downvoted', 'Downvoted'], ['hidden', 'Hidden'], ['blocked', 'Blocked']];
  var SEARCH_SORTS = [['relevance', 'Relevance'], ['top', 'Top'], ['new', 'New'], ['comments', 'Comments']];

  // Your own user name, as Reddit's pages show it. It only decides small things
  // here (which tabs your own profile gets); the app keeps its own record.
  var ME_KEY = 'ember-me';

  function noteMe(page) {
    try {
      var strip = page.querySelector('#header-bottom-right');
      if (!strip || !page.body) return;
      if (page.body.classList.contains('loggedin')) {
        var link = strip.querySelector('.user a');
        var name = link ? link.textContent.trim() : '';
        rememberMe(name);
      } else if (strip.querySelector('.user a.login-required')) {
        localStorage.removeItem(ME_KEY);
        localStorage.removeItem(ME_ID_KEY);
      }
    } catch (e) { /* storage is switched off */ }
  }

  /** Reddit has named the account that is logged in: every page of the app can read it from here on. */
  function rememberMe(name) {
    if (!USER_NAME.test(name)) return;
    try {
      // Another account: the number kept for the last one is not this one's.
      if ((localStorage.getItem(ME_KEY) || '').toLowerCase() !== name.toLowerCase()) localStorage.removeItem(ME_ID_KEY);
      localStorage.setItem(ME_KEY, name);
    } catch (e) { /* storage is switched off */ }
  }

  function myName() {
    if (options.me) return options.me;
    try { return localStorage.getItem(ME_KEY) || ''; } catch (e) { return ''; }
  }

  function optionLabel(options, value) {
    for (var i = 0; i < options.length; i++) if (options[i][0] === value) return options[i][1];
    return options[0][1];
  }

  function oneOf(options, value, fallback) {
    for (var i = 0; i < options.length; i++) if (options[i][0] === value) return value;
    return fallback;
  }

  /** Closes a list that slid up, and does `then` once the page is back as it was. */
  function afterSheet(close, then) {
    var done = false;
    function go() {
      if (done) return;
      done = true;
      window.removeEventListener('popstate', go);
      setTimeout(then, 0);
    }
    window.addEventListener('popstate', go);
    setTimeout(go, 400);
    close();
  }

  /**
   * A button that shows the choice made ("Sort: Top") and opens a list of the
   * others. `onPick` gets the new value once the list has closed.
   */
  function pickButton(word, title, options, current, onPick) {
    var button = el('button', 'ember-sort ember-pick');
    button.type = 'button';
    function show() {
      button.textContent = '';
      button.appendChild(el('span', 'ember-pick-word', word + ': '));
      button.appendChild(el('span', 'ember-pick-value', optionLabel(options, current)));
      button.setAttribute('aria-label', title + ': ' + optionLabel(options, current));
    }
    show();
    button.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      openSheet(title, function (list, close) {
        options.forEach(function (option) {
          var item = el('button', 'ember-sheet-row', option[1]);
          item.type = 'button';
          if (option[0] === current) item.classList.add('ember-sheet-on');
          item.addEventListener('click', function (ev) {
            ev.preventDefault();
            if (option[0] === current) { close(); return; }
            afterSheet(close, function () {
              current = option[0];
              show();
              onPick(option[0]);
            });
          });
          list.appendChild(item);
        });
      });
    });
    return button;
  }

  // ---- Reddit's data, cut down to what is shown

  /**
   * Where a comment is: the path of its own address, from whichever part of
   * Reddit's answer says so. A profile gives it as "permalink" and the inbox as
   * "context"; failing both, it is put together from the post's address (or code)
   * and the comment's code. '' when Reddit gave nothing to go on.
   */
  function placeOf(d) {
    function pathOf(value) {
      var url = (typeof value === 'string' && value) ? parseUrl(value) : null;
      return (url && POST_HOSTS.test(url.hostname) && POST_PATH.test(url.pathname)) ? url.pathname.replace(/\/?$/, '/') : '';
    }
    var given = [pathOf(d.permalink), pathOf(d.context)];
    for (var i = 0; i < given.length; i++) {
      if (given[i] && POST_PATH.exec(given[i])[3]) return given[i];
    }
    var own = /^t1_([a-z0-9]{2,20})$/.exec(typeof d.name === 'string' ? d.name : '');
    if (!own) return '';
    var post = pathOf(d.link_permalink) || given[0] || given[1];
    if (!post) {
      var code = /^t3_([a-z0-9]{2,20})$/.exec(typeof d.link_id === 'string' ? d.link_id : (typeof d.parent_id === 'string' ? d.parent_id : ''));
      if (!code) return '';
      post = (/^[A-Za-z0-9_]{2,24}$/.test(d.subreddit || '') ? '/r/' + d.subreddit : '') + '/comments/' + code[1] + '/';
    }
    // (Between the post's code and the comment's stands the title in short. Reddit takes anything there.)
    return post + (POST_PATH.exec(post)[2] ? '' : '_/') + own[1] + '/';
  }

  /** A comment from a list (a profile, your saved things), with the post it is on. */
  function slimListed(d) {
    var vote = d.likes === true ? 1 : (d.likes === false ? -1 : 0);
    var on = parseUrl(typeof d.link_permalink === 'string' ? d.link_permalink : '');
    // In the inbox Reddit names the comment's place as "context", and says what
    // kind of notice it is.
    var place = (typeof d.context === 'string' && d.context) ? parseUrl(d.context) : null;
    var notice = '';
    if (d.was_comment || place) {
      notice = d.type === 'post_reply' ? 'Post reply' : (d.type === 'username_mention' ? 'Mention' : (d.type === 'comment_reply' ? 'Comment reply' : ''));
      if (!notice) notice = /post reply/i.test(d.subject || '') ? 'Post reply' : (/mention/i.test(d.subject || '') ? 'Mention' : 'Comment reply');
    }
    return {
      w: notice,
      u: !!d.new,
      n: d.name || '',
      a: d.author || '[deleted]',
      b: writtenHtml(d, 'body_html'),
      s: typeof d.score === 'number' ? d.score : null,
      h: !!d.score_hidden,
      l: vote,
      v: !!d.saved,
      t: (d.created_utc || 0) * 1000,
      e: !!d.edited,
      sub: typeof d.subreddit === 'string' ? d.subreddit : '',
      lt: typeof d.link_title === 'string' ? d.link_title.slice(0, 300) : '',
      lp: (on && POST_PATH.test(on.pathname)) ? on.pathname : '',
      p: placeOf(d),
      x: !!d.over_18
    };
  }

  function slimMatch(kind, d) {
    if (kind === 't5') {
      var name = typeof d.display_name === 'string' ? d.display_name : '';
      if (!/^[A-Za-z0-9_]{2,24}$/.test(name)) return null;
      var icon = httpsOnly(d.community_icon) || httpsOnly(d.icon_img) || '';
      return {
        k: 's', name: name, icon: icon.slice(0, 600), x: !!d.over18,
        note: typeof d.subscribers === 'number' ? shortCount(d.subscribers) + (d.subscribers === 1 ? ' member' : ' members') : ''
      };
    }
    var person = typeof d.name === 'string' ? d.name : '';
    if (!USER_NAME.test(person) || d.is_suspended) return null;
    var karma = (typeof d.link_karma === 'number' ? d.link_karma : 0) + (typeof d.comment_karma === 'number' ? d.comment_karma : 0);
    return {
      k: 'u', name: person, icon: (httpsOnly(d.icon_img) || '').slice(0, 600), x: false,
      note: (typeof d.link_karma === 'number' || typeof d.comment_karma === 'number') ? shortCount(karma) + ' karma' : ''
    };
  }

  /**
   * Reads Reddit's answer for a list. Reddit sends one list, or several (search
   * sends subreddits, people and posts as lists of their own). `ok` is false
   * when the answer is not a list at all.
   */
  function readListing(json) {
    var lists = Array.isArray(json) ? json : [json];
    var out = { ok: false, records: [], matches: [], after: null, hash: '', count: 0 };
    for (var i = 0; i < lists.length && i < 6; i++) {
      var list = lists[i];
      if (!list || list.kind !== 'Listing' || !list.data || !Array.isArray(list.data.children)) continue;
      out.ok = true;
      if (typeof list.data.modhash === 'string' && list.data.modhash) out.hash = list.data.modhash;
      var main = false;
      for (var c = 0; c < list.data.children.length; c++) {
        var thing = list.data.children[c];
        if (!thing || !thing.data) continue;
        try {
          if (thing.kind === 't3') {
            main = true;
            out.count++;
            out.records.push({ i: infoFromJson(thing.data) });
          } else if (thing.kind === 't1') {
            main = true;
            out.count++;
            out.records.push({ c: slimListed(thing.data) });
          } else if (thing.kind === 't4') {
            main = true;
            out.count++;
            out.records.push({ m: slimMessage(thing.data, 0) });
          } else if (thing.kind === 't5' || thing.kind === 't2') {
            var match = slimMatch(thing.kind, thing.data);
            if (match) out.matches.push(match);
          }
        } catch (e) { /* leave out one that cannot be read */ }
      }
      if (main) out.after = (typeof list.data.after === 'string' && /^t[0-9]_[a-z0-9]+$/.test(list.data.after)) ? list.data.after : null;
    }
    return out;
  }

  /** The address of the page after `after`, from the address of the one before. */
  function nextListAddress(address, after, got) {
    var url = parseUrl(address);
    if (!url || !after) return null;
    var count = (parseInt(url.searchParams.get('count'), 10) || 0) + got;
    url.searchParams.set('after', after);
    url.searchParams.set('count', String(count));
    // Later pages of a search are posts only: the subreddits and people came with the first.
    if (url.searchParams.get('type')) url.searchParams.set('type', 'link');
    return url.pathname + url.search;
  }

  // ---- a comment in a list

  // How many of the comments above it come along when a comment is opened in its
  // conversation: the one it answers, and a couple before that.
  var CONTEXT_ABOVE = 3;

  /** Opens the post a link points at over this page; as a page of its own where that cannot be done. */
  function openLink(href) {
    var to = postTarget(href);
    if (to && canOverlay()) openPost(to, null);
    else if (href) location.href = withTop(href);
  }

  /**
   * A comment in a list (someone's profile, your saved things), in the style of
   * the comments on a post's screen, under a line that says which post and
   * subreddit it is on:
   *
   *   r/subreddit  Title of the post it was written under
   *   author  12 points  3h
   *   What they wrote
   *   ^ v              Reply   Context   Thread   save       (Reply in the inbox only)
   *
   * Context, or a tap on the comment itself, opens the post's screen on that one
   * comment in its conversation: the ones it was answering above it, its replies
   * below. Thread, or a tap on the post's title, opens the whole post. Each is one
   * request, made on the tap.
   */
  function listedCommentNode(c, inside) {
    var box = el('div', inside ? 'ember-part ember-pc' : 'ember-done ember-pc');
    if (c.n && !inside) box.setAttribute('data-fullname', c.n);
    // In the inbox: something you have not read yet stands out.
    var did = recall(c.n);
    if (did && did.r) c.u = false;
    if (did && typeof did.b === 'string') {
      if (c.b !== did.b) c.e = true;
      c.b = did.b;
    }
    if (c.w && c.u) box.classList.add('ember-unread');
    var mine = { fullname: c.n, vote: c.l, base: (c.h || c.s === null) ? null : c.s - c.l, saved: !!c.v };
    applyRecalled(mine);

    var link = parseUrl(c.p || '');
    // (Reddit writes this address with or without its own name in front.)
    var own = (link && link.protocol === 'https:' && POST_HOSTS.test(link.hostname) && POST_PATH.test(link.pathname)) ? link.pathname.replace(/\/?$/, '/') : '';
    var parts = own ? POST_PATH.exec(own) : null;
    var postPath = c.lp || ((parts && parts[3]) ? own.replace(/[a-z0-9]+\/$/, '') : own);
    var inPlace = own ? own + '?context=' + CONTEXT_ABOVE : '';

    var on = el('div', 'ember-pc-on');
    if (/^[A-Za-z0-9_]{2,24}$/.test(c.sub)) {
      var sub = el('a', 'ember-sub', 'r/' + c.sub);
      sub.href = '/r/' + c.sub + '/';
      on.appendChild(sub);
    }
    // What a notice in the inbox opens counts as read, so it stops standing out.
    // (Reddit itself marked it read when the inbox was fetched.)
    function opened() {
      if (!c.u) return;
      c.u = false;
      remember(c.n, 'r', true);
      box.classList.remove('ember-unread');
      var tag = head.querySelector('.ember-new');
      if (tag) tag.remove();
    }
    var title = el(postPath ? 'a' : 'span', 'ember-pc-title', c.lt || 'a post');
    if (postPath) {
      title.href = postPath;
      title.addEventListener('click', opened);
    }
    on.appendChild(title);
    if (c.x) on.appendChild(el('span', 'ember-tag ember-nsfw', 'NSFW'));
    if (c.w) on.appendChild(el('span', 'ember-tag', c.w));

    var head = el('div', 'ember-c-head');
    head.appendChild(authorNode(c.a, 'ember-c-author'));
    var score = el('span', 'ember-c-score');
    head.appendChild(score);
    head.appendChild(el('span', 'ember-c-age', shortAge(c.t) + (c.e ? ' (edited)' : '')));
    if (c.w && c.u) head.appendChild(el('span', 'ember-tag ember-new', 'New'));

    var body = el('div', 'ember-c-body');
    function showWords() {
      body.textContent = '';
      body.appendChild(cleanHtml(c.b));
      inlinePictures(body, !!c.x);
      if (!showsAnything(body)) body.appendChild(el('div', 'ember-c-still', 'This comment has no text.'));
    }
    showWords();

    var bar = el('div', 'ember-actions ember-c-actions ember-pc-actions');
    if (c.n) {
      bar.appendChild(voteBox(mine, false, function (vote) {
        score.textContent = (typeof mine.base === 'number') ? points(mine.base + vote) : 'score hidden';
        score.classList.toggle('likes', vote === 1);
        score.classList.toggle('dislikes', vote === -1);
      }));
    }
    bar.appendChild(el('span', 'ember-gap'));
    var slot = null;
    if (c.w && c.n) {
      // A notice in the inbox can be answered where it stands.
      slot = el('div', 'ember-pc-slot');
      bar.appendChild(replyButton(slot, c.n, 'Reply to ' + c.a, function () {
        // Context and Thread must not show a copy from before your reply.
        if (parts) dropCopiesOf(parts[1]);
      }));
    }
    [['Context', inPlace], ['Thread', postPath]].forEach(function (way) {
      if (!way[1]) return;
      // (Links, so that where a post cannot open over this page the browser follows them.)
      var link = el('a', 'ember-context', way[0]);
      link.href = way[1];
      link.setAttribute('role', 'button');
      link.addEventListener('click', opened);
      bar.appendChild(link);
    });
    if (c.n) bar.appendChild(saveButton(mine, 'comment'));
    // The same comment may be open on a post's screen over this list: what is done
    // to it there shows here too.
    if (c.n) {
      twin(box, c.n, mine, function (html) {
        c.b = html;
        c.e = true;
        showWords();
        head.querySelector('.ember-c-age').textContent = shortAge(c.t) + ' (edited)';
      }, function () {
        var host = inside ? box.closest('.thing') : null;
        (host || box).remove();
        feed.items = feed.items.filter(function (record) { return record.c !== c; });
      });
    }

    if (own) {
      head.setAttribute('role', 'button');
      head.addEventListener('click', function (e) {
        if (e.defaultPrevented || (e.target.closest && e.target.closest('a'))) return;
        e.preventDefault();
        opened();
        openLink(inPlace);
      });
      body.addEventListener('click', function (e) {
        if (!isPlainTap(e)) return;
        e.preventDefault();
        opened();
        openLink(inPlace);
      });
    } else {
      body.classList.add('ember-c-still');
    }

    box.appendChild(on);
    box.appendChild(head);
    box.appendChild(body);
    box.appendChild(bar);
    if (slot) box.appendChild(slot);
    return box;
  }

  // ---- a message, and answering from a list

  /** A private message, cut down to what is shown. The messages under it (a conversation) come along once. */
  function slimMessage(d, depth) {
    var under = [];
    var kids = (!depth && d.replies && d.replies.data && Array.isArray(d.replies.data.children)) ? d.replies.data.children : [];
    for (var i = 0; i < kids.length && under.length < 100; i++) {
      if (kids[i] && kids[i].kind === 't4' && kids[i].data) under.push(slimMessage(kids[i].data, 1));
    }
    var sub = (typeof d.subreddit === 'string' && /^[A-Za-z0-9_]{2,24}$/.test(d.subreddit)) ? d.subreddit : '';
    return {
      n: typeof d.name === 'string' ? d.name : '',
      a: (typeof d.author === 'string' && d.author) ? d.author : '',
      to: (typeof d.dest === 'string' && d.dest) ? d.dest.slice(0, 40) : '',
      sub: sub,
      sj: typeof d.subject === 'string' ? d.subject.slice(0, 300) : '',
      b: writtenHtml(d, 'body_html'),
      t: (d.created_utc || 0) * 1000,
      u: !!d.new,
      r: under
    };
  }

  /** A Reply button that opens a box to write in, in `slot`. Sent the way Reddit's own page sends it; `sent` is called once it is. */
  function replyButton(slot, parentName, hint, sent) {
    var button = el('button', 'ember-c-reply', 'Reply');
    button.type = 'button';
    button.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (slot.querySelector('.ember-editor')) return;
      if (!modhash()) { toast('Log in to reply.'); return; }
      var form = el('div', 'ember-editor');
      var text = el('textarea');
      text.placeholder = hint;
      text.rows = 4;
      var row = el('div', 'ember-editor-row');
      var cancel = el('button', 'ember-editor-cancel', 'Cancel');
      var send = el('button', 'ember-editor-post', 'Send');
      cancel.type = send.type = 'button';
      var busy = false;
      cancel.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        if (!busy) form.remove();
      });
      send.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        if (busy) return;
        if (!text.value.trim()) { toast('Write something first.'); return; }
        busy = true;
        send.textContent = 'Sending…';
        send.classList.add('ember-busy');
        // Sent once only: Reddit turns down an out-of-date key before doing anything.
        asYou('comment', { thing_id: parentName, text: text.value, raw_json: '1' }).then(function () {
          form.remove();
          slot.appendChild(el('div', 'ember-pc-sent', 'Reply sent.'));
          if (sent) sent();
          toast('Reply sent.');
        }, function (error) {
          busy = false;
          send.textContent = 'Send';
          send.classList.remove('ember-busy');
          toast((error && error.forYou) || (isLoginProblem(error) ? 'Log in to reply.' : 'That reply could not be sent.'));
        });
      });
      row.appendChild(cancel);
      row.appendChild(send);
      form.appendChild(text);
      form.appendChild(row);
      slot.appendChild(form);
      try { text.focus(); } catch (ignored) { /* ignore */ }
    });
    return button;
  }

  /**
   * A private message in the inbox, in the same frame as a comment in a list:
   *
   *   Message  The subject
   *   sender  3h  New
   *   What they wrote
   *   (the rest of the conversation, where Reddit sends it along)
   *                                   Reply
   */
  function messageNode(m) {
    var box = el('div', 'ember-done ember-pc ember-msg');
    if (m.n) box.setAttribute('data-fullname', m.n);
    var unread = m.u;
    for (var u = 0; u < m.r.length; u++) if (m.r[u].u) unread = true;
    if (unread) box.classList.add('ember-unread');
    var on = el('div', 'ember-pc-on');
    on.appendChild(el('span', 'ember-tag', 'Message'));
    on.appendChild(el('span', 'ember-pc-title ember-msg-subject', m.sj || '(no subject)'));
    box.appendChild(on);
    var me = myName().toLowerCase();
    function part(one) {
      var piece = el('div', 'ember-msg-part');
      var head = el('div', 'ember-c-head');
      if (one.a) head.appendChild(authorNode(one.a, 'ember-c-author'));
      else if (one.sub) {
        var from = el('a', 'ember-sub', 'r/' + one.sub);
        from.href = '/r/' + one.sub + '/';
        head.appendChild(from);
      } else head.appendChild(el('span', 'ember-c-author', '[deleted]'));
      // What you sent says who it went to.
      if (one.to && one.a && me && one.a.toLowerCase() === me) head.appendChild(el('span', 'ember-c-score', 'to ' + one.to));
      head.appendChild(el('span', 'ember-c-age', shortAge(one.t)));
      if (one.u) head.appendChild(el('span', 'ember-tag ember-new', 'New'));
      var body = el('div', 'ember-c-body ember-c-still');
      body.appendChild(cleanHtml(one.b));
      inlinePictures(body, false);
      piece.appendChild(head);
      piece.appendChild(body);
      return piece;
    }
    box.appendChild(part(m));
    var last = m;
    for (var i = 0; i < m.r.length; i++) {
      box.appendChild(part(m.r[i]));
      last = m.r[i];
    }
    var bar = el('div', 'ember-actions ember-c-actions');
    bar.appendChild(el('span', 'ember-gap'));
    var slot = el('div', 'ember-pc-slot');
    // The answer goes under the newest message of the conversation.
    if (last.n) bar.appendChild(replyButton(slot, last.n, 'Reply to ' + (last.a && last.a.toLowerCase() !== me ? last.a : (m.a && m.a.toLowerCase() !== me ? m.a : (m.to || 'this message')))));
    box.appendChild(bar);
    box.appendChild(slot);
    return box;
  }

  // ---- the page

  /**
   * A fast page that is a list drawn from Reddit's data. `spec` says what is
   * particular to it:
   *
   *   key            the name its saved copy is kept under
   *   address        what to ask Reddit for ('' when there is nothing to ask yet)
   *   plain          (optional) a simpler address to ask instead, once, should
   *                  Reddit not answer the first one with a list
   *   header()       what goes above the list
   *   tools()        (optional) the row of buttons just above the cards
   *   above(slot, data)  (optional) draws what stands between the two
   *   keep(record)   (optional) false for a record that should not show
   *   landed(url)    (optional) told where Reddit's answer really came from
   *   refused        the words for an address Reddit will not show
   *   none           the words for an empty list
   *   idle           the words shown when there is nothing to ask
   */
  function bootList(spec) {
    var began = performance.now();
    var notes = ['page ready ' + Math.round(began) + ' ms after the tap'];
    var kind = navigationKind();
    var drawn = '';
    var settled = false;
    var held = null;

    doc.body.classList.add('listing-page');
    doc.body.appendChild(spec.header());
    var content = el('div', 'content');
    content.setAttribute('role', 'main');
    var above = el('div', 'ember-above');
    content.appendChild(above);
    if (spec.tools) content.appendChild(spec.tools());
    var table = el('div', 'sitetable linklisting');
    table.id = 'siteTable';
    content.appendChild(table);
    doc.body.appendChild(content);

    feed.box = el('div', 'ember-more');
    table.appendChild(feed.box);
    /** Reads Reddit's answer: its data, or (where `spec.parse` is given) one of its pages. */
    function understand(text, address, first) {
      if (spec.parse) return spec.parse(text, address, first);
      var json = null;
      try { json = JSON.parse(text); } catch (e) { json = null; }
      return json ? readListing(json) : null;
    }
    function nextOf(got, address) {
      return got.next !== undefined ? got.next : nextListAddress(address, got.after, got.count);
    }
    feed.read = function (text, address) {
      var got = understand(text, address, false);
      if (!got || !got.ok) throw refuse('Reddit did not send the next page.', 0);
      if (got.hash) noteHash(got.hash);
      var kept = spec.keep ? got.records.filter(spec.keep) : got.records;
      return { records: kept, hidden: got.records.length - kept.length, next: nextOf(got, address) };
    };
    feed.noneText = spec.none || '';
    feed.hiddenText = spec.hid || '';
    feed.offerNone = !!spec.offerNone;

    function finish(ok, status) {
      if (settled) return;
      settled = true;
      feed.refreshing = false;
      if (feed.loading) {
        feed.loading = false;
        showFeedState();
      }
      tellApp({ t: 'fed', ok: ok, status: status || 0 });
      tellShown();
      notes.push('total ' + Math.round(performance.now() - began) + ' ms');
      tellApp({ t: 'timing', text: 'list ' + HOME_PATH.slice(0, 60) + ': ' + notes.join(', ') });
      requestAnimationFrame(checkFeed);
    }

    if (!spec.address) {
      // Nothing to ask Reddit for yet (a search with no words).
      feed.next = null;
      feed.box.className = 'ember-more ember-more-note';
      feed.box.appendChild(el('div', 'ember-more-text', spec.idle || ''));
      finish(true, 0);
      return;
    }

    feed.loading = true;
    startFeed();
    feedKey();     // named now, on this page's own step of the history (a list that slides up later makes a step of its own)

    function show(data, from) {
      drawn = from;
      feed.loading = false;
      if (spec.above) spec.above(above, data);
      drawFirstPage(data.records, data.next);
      showFeedState();
      restoreFeed();
      tellShown();
    }

    var earlier = null;       // subreddits and people from a first answer that had no posts
    function ask(address, second) {
      var asked = performance.now();
      var answered = 0;
      var from = address;            // where the answer really came from, for the pages after it
      feed.lastAt = Date.now();      // the page after this one keeps the usual gap
      return timedFetch(address, { credentials: 'same-origin', cache: 'no-cache' }, 20000).then(function (response) {
        answered = performance.now();
        notes.push('Reddit answered in ' + Math.round(answered - asked) + ' ms');
        if (response.status === 429) {
          noteSlow();
          throw refuse('Reddit asked Ember to slow down. Wait a few minutes, then pull down to refresh.', 429);
        }
        var landed = parseUrl(response.url);
        if (!landed || landed.hostname !== 'old.reddit.com' || /^\/login/.test(landed.pathname)) {
          return failWith(response, 0, 'Reddit sent another address in place of the list');
        }
        if (response.status === 400 && spec.plain && !second && !slowedDown()) return null;
        if (response.status === 400 || response.status === 401 || response.status === 403 || response.status === 404 ||
            response.status === 406 || response.status === 451) {
          notes.push('Reddit refused (' + response.status + ')');
          return failWith(response, response.status, 'Reddit answered ' + response.status);
        }
        if (!response.ok) throw refuse('Reddit answered with an error (' + response.status + ').', response.status);
        if (spec.landed) spec.landed(landed);
        from = landed.pathname + landed.search;
        return response.text();
      }).then(function (text) {
        var read = performance.now();
        var got = null;
        if (text !== null) {
          notes.push('download ' + Math.round(read - answered) + ' ms');
          got = understand(text, from, true);
        }
        // For Settings > Diagnostics: what came, in a few words.
        if (got && got.ok) {
          notes.push('Reddit sent ' + got.count + ' things and ' + got.matches.length + ' matches');
          var lost = got.records.filter(function (record) { return record.c && !record.c.p; }).length;
          if (lost) notes.push(lost + ' comments came without an address (no Context there)');
        }
        else if (text !== null) notes.push('not a list: ' + String(text).slice(0, 80).replace(/[^\x20-\x7E]/g, ' '));
        if (got && got.ok && !got.count && spec.plain && !second && !slowedDown()) {
          // A list, but with no posts in it. It may be that Reddit does not answer
          // the fuller question properly, so the simpler one is asked, once.
          earlier = got.matches;
          notes.push('no posts; asked again the plain way');
          return ask(spec.plain(), true);
        }
        if (!got || !got.ok) {
          // Not a list. Where there is a simpler way to ask, it is tried once.
          if (spec.plain && !second && !slowedDown()) {
            notes.push('asked again the plain way');
            return ask(spec.plain(), true);
          }
          throw undrawable(0, 'Reddit sent something that is not a list', text);
        }
        if (got.hash) noteHash(got.hash);
        if (second && spec.plainWorked && got.count && !(earlier && earlier.length)) spec.plainWorked();
        if (second && earlier && earlier.length && !got.matches.length) got.matches = earlier;
        var data = {
          records: spec.keep ? got.records.filter(spec.keep) : got.records,
          next: nextOf(got, from),
          matches: got.matches
        };
        if (got.records.length && !data.records.length && spec.hid) feed.noneText = spec.hid;
        cachePut(spec.key, data);
        if (spec.fresh) spec.fresh(data);
        if (!drawn) {
          show(data, 'fresh');
        } else if (maySwapFeed()) {
          if (spec.above) spec.above(above, data);
          drawFirstPage(data.records, data.next);
          drawn = 'fresh';
        } else {
          // You have started reading: nothing moves, and a button offers what is new.
          var shown = [];
          var arrived = [];
          for (var f = 0; f < feed.first.length; f++) shown.push(feed.first[f].getAttribute('data-fullname') || '');
          for (f = 0; f < data.records.length; f++) arrived.push(data.records[f].i ? data.records[f].i.fullname : (data.records[f].c || data.records[f].m || {}).n);
          if (shown.join() !== arrived.join()) offerNewFeed(data.records, data.next);
          notes.push('newer copy held back while you read');
        }
        notes.push('drawing ' + Math.round(performance.now() - read) + ' ms');
        finish(true, 0);
      });
    }

    cacheGet(spec.key).then(function (entry) {
      var saved = entry && entry.v && Array.isArray(entry.v.records) && (entry.v.records.length || (entry.v.matches && entry.v.matches.length)) ? entry.v : null;
      if (saved && kind === 'reload') {
        held = saved;
      } else if (saved) {
        show(saved, 'saved');
        notes.push('saved copy shown after ' + Math.round(performance.now() - began) + ' ms');
        if (kind === 'back_forward' && Date.now() - entry.t < FEED_BACK_FRESH_MS) {
          notes.push('came Back, so Reddit was not asked');
          finish(true, 0);
          return null;
        }
        feed.refreshing = true;
      }
      return ask(spec.address, false);
    }).catch(function (error) {
      var status = (error && error.status) || 0;
      var why = (error && error.forYou) || 'This did not load. Check your connection, then pull down to refresh.';
      if (status === -1) {
        why = spec.refused;
        feed.offer = true;
        // Reddit's own page is shown in its place, unless a saved copy is on screen.
        cannotShow(spec.what || 'profile', HOME_PATH, error, !!drawn || !!held);
      }
      if (!drawn && held) show(held, 'saved');
      if (drawn) {
        toast(status === 429 ? 'Reddit asked Ember to slow down. This is the saved copy.' : 'Could not refresh. This is the saved copy.');
      } else {
        feed.loading = false;
        feed.next = null;
        feed.failed = why;
        showFeedState();
      }
      notes.push('failed' + (status > 0 ? ' (' + status + ')' : ''));
      finish(false, status > 0 ? status : 0);
    });
  }

  // ---- a person's profile

  var lastUser = null;         // what the app was last told about the person this page is for

  /** Tells the app whose profile this is, so the panel on the right can be theirs. Nothing is loaded. */
  function tellUser(name) {
    if (!USER_NAME.test(name) || name.toLowerCase() === 'me') return;
    var known = userKnown[name.toLowerCase()];
    lastUser = known || {
      t: 'user', name: name, partial: true, loggedIn: !!modhash(),
      postKarma: null, commentKarma: null, created: 0, following: null, blocked: null, gone: '', error: ''
    };
    tellApp(lastUser);
  }

  function bootUser() {
    var match = USER_PATH.exec(HOME_PATH);
    var name = match[1];
    var where = match[2] || 'overview';
    var params;
    try { params = new URLSearchParams(HOME_SEARCH); } catch (e) { params = null; }
    var sorted = where === 'overview' || where === 'submitted' || where === 'comments';
    var sort = oneOf(USER_SORTS, (params && params.get('sort')) || '', 'new');
    var time = oneOf(LIST_TIMES, (params && params.get('t')) || '', 'all');
    var timed = sorted && (sort === 'top' || sort === 'controversial');

    function pageAddress(tab, order, span) {
      var ordered = tab === 'overview' || tab === 'submitted' || tab === 'comments';
      var query = [];
      if (ordered && order !== 'new') query.push('sort=' + order);
      if (ordered && (order === 'top' || order === 'controversial') && span !== 'all') query.push('t=' + span);
      return '/user/' + name + '/' + (tab === 'overview' ? '' : tab + '/') + (query.length ? '?' + query.join('&') : '');
    }

    /** The address on screen is always written the one way: /user/Name/list/. */
    function settle() {
      var path = '/user/' + name + '/' + (where === 'overview' ? '' : where + '/');
      if (path === HOME_PATH) return;
      // Only this page's own step of the history is rewritten: never a post's or
      // a sliding list's that happens to be open when Reddit's answer comes.
      if (posts.length || sheetNow || location.pathname !== HOME_PATH) return;
      HOME_PATH = path;
      try { history.replaceState(history.state, '', HOME_PATH + HOME_SEARCH); } catch (e) { /* ignore */ }
    }
    settle();

    var header = null;
    function drawHeader() {
      var fresh = el('div');
      fresh.id = 'header';
      var left = el('div');
      left.id = 'header-bottom-left';
      var tabs = el('ul', 'tabmenu');
      var list = USER_TABS.slice();
      if (myName() && myName().toLowerCase() === name.toLowerCase()) list = list.concat(MY_TABS);
      var listed = false;
      for (var i = 0; i < list.length; i++) {
        if (list[i][0] === where) listed = true;
        // (The people you have blocked are on one of Reddit's own preferences pages.)
        tabs.appendChild(pill(list[i][1], list[i][0] === 'blocked' ? '/prefs/blocked/' : pageAddress(list[i][0], sort, time), list[i][0] === where));
      }
      // A list reached some other way (someone's "gilded", say) still gets its tab.
      if (!listed) tabs.appendChild(pill(where.charAt(0).toUpperCase() + where.slice(1), pageAddress(where, sort, time), true));
      left.appendChild(tabs);
      fresh.appendChild(left);
      if (header && header.parentNode) header.parentNode.replaceChild(fresh, header);
      header = fresh;
      var chosen = tabs.querySelector('li.selected');
      if (chosen) setTimeout(function () { if (tabs.scrollWidth > tabs.clientWidth) tabs.scrollLeft = Math.max(0, chosen.offsetLeft - 12); }, 0);
      return fresh;
    }

    function drawTools() {
      var row = el('div', 'ember-ltools');
      var words = { overview: 'Posts and comments', submitted: 'Posts', comments: 'Comments', saved: 'Saved', upvoted: 'Upvoted', downvoted: 'Downvoted', hidden: 'Hidden', gilded: 'Gilded' };
      row.appendChild(el('span', 'ember-ltools-word', words[where] || ''));
      if (sorted) {
        row.appendChild(pickButton('Sort', 'Order', USER_SORTS, sort, function (value) {
          location.href = pageAddress(where, value, time);
        }));
      }
      if (timed) {
        row.appendChild(pickButton('From', 'From when', LIST_TIMES, time, function (value) {
          location.href = pageAddress(where, sort, value);
        }));
      }
      return row;
    }

    function address() {
      return '/user/' + name + '/' + where + '.json?raw_json=1&limit=25' +
        (sorted ? '&sort=' + sort : '') + (timed ? '&t=' + time : '');
    }

    var privateList = where === 'saved' || where === 'upvoted' || where === 'downvoted' || where === 'hidden';
    tellUser(name);
    bootList({
      what: 'profile',
      key: 'list:' + address().toLowerCase(),
      address: address(),
      header: drawHeader,
      tools: drawTools,
      none: 'There is nothing here.',
      refused: privateList
        ? 'Reddit did not show this list. Saved, upvoted and hidden posts can only be seen by the person they belong to.'
        : 'Reddit did not show this profile. The account may be suspended or deleted, or the name may be wrong.',
      // Reddit sends "/user/me" on to your own name, and may spell a name differently.
      landed: function (url) {
        var real = /^\/user\/([A-Za-z0-9_-]{2,24})\//.exec(url.pathname);
        if (!real || real[1] === name || real[1].toLowerCase() === 'me') return;
        name = real[1];
        settle();
        drawHeader();
        tellUser(name);
      }
    });
  }

  // What the panel shows about a person. One small request, the first time the
  // panel is opened on their profile; kept while this page lives.
  var userKnown = {};
  var userAsking = {};

  /** Called by the app when the panel is opened and only the name is known. */
  function userAsk(name) {
    if (typeof name !== 'string' || !USER_NAME.test(name)) return;
    var lower = name.toLowerCase();
    if (userKnown[lower]) { tellApp(userKnown[lower]); return; }
    if (userAsking[lower]) return;
    userAsking[lower] = true;

    function answer(note, keep) {
      delete userAsking[lower];
      if (keep) userKnown[lower] = note;
      if (lastUser && lastUser.name.toLowerCase() === lower) lastUser = note;
      tellApp(note);
    }
    function blank(extra) {
      var note = {
        t: 'user', name: name, partial: false, loggedIn: !!modhash(),
        postKarma: null, commentKarma: null, created: 0, following: null, blocked: null, gone: '', error: ''
      };
      for (var field in extra) note[field] = extra[field];
      return note;
    }

    if (slowedDown()) {
      answer(blank({ partial: true, error: 'Reddit asked Ember to slow down. Close the panel and try again in a few minutes.' }), false);
      return;
    }
    timedFetch('/user/' + name + '/about.json?raw_json=1', { credentials: 'same-origin' }, 20000).then(function (response) {
      if (response.status === 429) {
        noteSlow();
        throw refuse('Reddit asked Ember to slow down. Close the panel and try again in a few minutes.', 429);
      }
      if (response.status === 404) { answer(blank({ gone: 'missing' }), true); return null; }
      if (!response.ok) throw refuse('Reddit answered with an error (' + response.status + '). Close the panel and open it again to retry.', response.status);
      return response.json();
    }).then(function (json) {
      if (json === null) return;
      var d = json && json.kind === 't2' && json.data;
      if (!d) throw refuse('Reddit did not send this person\'s details. Close the panel and open it again to retry.', 0);
      if (d.is_suspended) { answer(blank({ gone: 'suspended' }), true); return; }
      var loggedIn = !!modhash();
      var theirs = d.subreddit && typeof d.subreddit === 'object' ? d.subreddit : null;
      answer(blank({
        name: (typeof d.name === 'string' && d.name.toLowerCase() === lower) ? d.name : name,
        postKarma: typeof d.link_karma === 'number' ? d.link_karma : null,
        commentKarma: typeof d.comment_karma === 'number' ? d.comment_karma : null,
        created: typeof d.created_utc === 'number' ? Math.round(d.created_utc * 1000) : 0,
        // Following someone is joining the small subreddit that is their profile.
        following: (loggedIn && theirs && typeof theirs.user_is_subscriber === 'boolean') ? theirs.user_is_subscriber : null,
        blocked: loggedIn ? d.is_blocked === true : null
      }), true);
    }).catch(function (error) {
      var note = blank({ partial: true, error: (error && error.forYou) || 'This person\'s details did not load. Check your connection, then close the panel and open it again.' });
      answer(note, false);
    });
  }

  // Unblocking needs your own account's number. Reddit's own pages carry it; a
  // fast page asks for it once (one small request) and keeps it.
  var ME_ID_KEY = 'ember-me-id';

  function myFullname() {
    try {
      var id = window.r && window.r.config && window.r.config.user_id;
      if (typeof id === 'number' && id > 0) return Promise.resolve('t2_' + id.toString(36));
    } catch (e) { /* not one of Reddit's own pages */ }
    try {
      var kept = localStorage.getItem(ME_ID_KEY) || '';
      if (/^t2_[a-z0-9]{1,20}$/.test(kept)) return Promise.resolve(kept);
    } catch (e) { /* storage is switched off */ }
    return timedFetch('/api/me.json?raw_json=1', { credentials: 'same-origin' }, 20000).then(function (response) {
      if (response.status === 429) noteSlow();
      if (!response.ok) throw new Error('http ' + response.status);
      return response.json();
    }).then(function (json) {
      var id = json && json.data && json.data.id;
      if (typeof id !== 'string' || !/^[a-z0-9]{1,20}$/.test(id)) throw new Error('no id');
      try { localStorage.setItem(ME_ID_KEY, 't2_' + id); } catch (e) { /* ignore */ }
      return 't2_' + id;
    });
  }

  /**
   * Follow, unfollow, block or unblock someone, then tell the app whether Reddit
   * agreed. Nothing on screen changes until it has.
   */
  function userAct(name, act) {
    function done(ok, why) {
      if (ok) {
        var known = userKnown[String(name).toLowerCase()];
        if (known) {
          if (act === 'follow') known.following = true;
          if (act === 'unfollow') known.following = false;
          if (act === 'block') { known.blocked = true; known.following = false; }
          if (act === 'unblock') known.blocked = false;
        }
      }
      tellApp({ t: 'useracted', ok: ok, name: String(name), act: String(act), why: why || '' });
    }
    if (typeof name !== 'string' || !USER_NAME.test(name)) { done(false, ''); return; }
    var sent;
    if (act === 'follow' || act === 'unfollow') {
      var fields = { action: act === 'follow' ? 'sub' : 'unsub', sr_name: 'u_' + name };
      if (act === 'follow') fields.skip_initial_defaults = 'true';
      sent = redditAction('subscribe', fields);
    } else if (act === 'block') {
      sent = redditAction('block_user', { name: name });
    } else if (act === 'unblock') {
      sent = myFullname().then(function (me) {
        return redditAction('unfriend', { container: me, name: name, type: 'enemy' });
      });
    } else {
      done(false, '');
      return;
    }
    sent.then(function () { done(true, ''); }, function (error) {
      var why = (error && error.forYou) || '';
      if (!why && error && error.message === 'logged out') why = 'Log in first.';
      if (!why && error && error.status === 429) why = 'Reddit asked Ember to slow down. Nothing was changed.';
      if (!why && error && error.status) why = 'Reddit answered with an error (' + error.status + '). Nothing was changed.';
      done(false, why);
    });
  }

  // ---- search

  var SEARCH_NSFW_KEY = 'ember-search-nsfw';
  var SEARCH_TIPS = [
    ['"two words"', 'Words in quotes are looked for exactly as written.', '""'],
    ['title:', 'Looks only in the titles of posts. title:recipe', 'title:'],
    ['author:', 'Posts by one person. author:name', 'author:'],
    ['subreddit:', 'Only in one subreddit. subreddit:pics', 'subreddit:'],
    ['site:', 'Links to one site. site:youtube.com', 'site:'],
    ['flair:', 'Posts with a flair. flair:news', 'flair:'],
    ['self:yes', 'Written posts only. self:no leaves them out.', 'self:yes'],
    ['nsfw:no', 'Leaves NSFW posts out. nsfw:yes finds only those.', 'nsfw:no'],
    ['OR', 'Either word: cats OR dogs. Use NOT to leave a word out: cats NOT dogs.', 'OR']
  ];

  /** An on/off switch with its words. `onFlip` gets the new state. */
  function switchRow(text, on, onFlip) {
    var row = el('div', 'ember-switch-row');
    row.setAttribute('role', 'switch');
    row.setAttribute('tabindex', '0');
    row.appendChild(el('span', 'ember-switch-text', text));
    var knob = el('span', 'ember-switch');
    row.appendChild(knob);
    function show() {
      row.classList.toggle('ember-switch-on', on);
      row.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    show();
    row.addEventListener('click', function (e) {
      e.preventDefault();
      on = !on;
      show();
      onFlip(on);
    });
    return row;
  }

  function bootSearch() {
    var match = SEARCH_PATH.exec(HOME_PATH);
    // (One subreddit, or several joined with + as Reddit writes them.)
    var sub = (match[1] && /^[A-Za-z0-9_]{2,24}(\+[A-Za-z0-9_]{2,24}){0,40}$/.test(match[1]) && !/^(all|popular)$/i.test(match[1])) ? match[1] : '';
    var params;
    try { params = new URLSearchParams(HOME_SEARCH); } catch (e) { params = new URLSearchParams(''); }
    var yes = /^(on|true|1|yes)$/i;
    var state = {
      q: (params.get('q') || '').trim().slice(0, 512).replace(/[\uD800-\uDBFF]$/, ''),
      sort: oneOf(SEARCH_SORTS, params.get('sort') || '', 'relevance'),
      time: oneOf(LIST_TIMES, params.get('t') || '', 'all'),
      only: !!sub && yes.test(params.get('restrict_sr') || ''),
      nsfw: false
    };
    // "Include NSFW" is remembered from the last search; an address that says either way wins.
    var said = params.get('include_over_18');
    if (said) state.nsfw = yes.test(said);
    else { try { state.nsfw = localStorage.getItem(SEARCH_NSFW_KEY) === '1'; } catch (e) { state.nsfw = false; } }

    var box = null;

    function pageAddress() {
      return (sub ? '/r/' + sub : '') + '/search?q=' + encodeURIComponent(state.q) +
        (state.only ? '&restrict_sr=on' : '') +
        (state.sort !== 'relevance' ? '&sort=' + state.sort : '') +
        (state.time !== 'all' ? '&t=' + state.time : '') +
        '&include_over_18=' + (state.nsfw ? 'on' : 'off');
    }

    /** Searches again with what the box and the buttons now say. */
    function go() {
      var typed = box ? box.value.trim().slice(0, 512).replace(/[\uD800-\uDBFF]$/, '') : state.q;
      if (!typed) {
        if (box) { try { box.focus(); } catch (e) { /* ignore */ } }
        return;
      }
      state.q = typed;
      if (box) { try { box.blur(); } catch (e) { /* ignore */ } }
      location.href = pageAddress();
    }

    // What Reddit is asked for is its own search page, the one its site shows,
    // and the results are read out of it. (Reddit refuses to hand search results
    // over as plain data to an app logged in the way Ember is, which is how the
    // first version of this page asked.)
    function dataAddress() {
      return (state.only ? '/r/' + sub : '') + '/search?q=' + encodeURIComponent(state.q) +
        (state.only ? '&restrict_sr=on' : '') + '&sort=' + state.sort + '&t=' + state.time +
        (state.nsfw ? '&include_over_18=on' : '');
    }

    /** Reads one of Reddit's search pages: the posts, the subreddits found, and where the next page is. */
    function readPage(html, address, first) {
      var out = { ok: false, records: [], matches: [], after: null, hash: '', count: 0, next: null };
      var page = new DOMParser().parseFromString(html, 'text/html');
      // A search page has Reddit's search form on it, results or none.
      if (!page.querySelector('.search-result, .search-result-listing, .searchpane, #search, #noresults')) return out;
      out.ok = true;
      if (first) { try { readChrome(page, html); } catch (e) { /* the results still count */ } }
      var found = recordsFrom(page);
      for (var i = 0; i < found.length; i++) if (found[i].i) out.records.push(found[i]);
      out.count = out.records.length;
      out.next = nextLinkIn(page);
      var subs = page.querySelectorAll('.search-result-subreddit');
      for (i = 0; i < subs.length && out.matches.length < 12; i++) {
        try {
          var link = subs[i].querySelector('a.search-subreddit-link, a.search-title');
          var to = link ? parseUrl(link.getAttribute('href')) : null;
          var named = to ? /^\/r\/([A-Za-z0-9_]{2,24})\/?$/.exec(to.pathname) : null;
          if (!named) continue;
          var members = subs[i].querySelector('.search-subscribers');
          var number = members ? parseInt(members.textContent.replace(/[^0-9]/g, ''), 10) : NaN;
          out.matches.push({
            k: 's', name: named[1], icon: '', x: !!subs[i].querySelector('.nsfw-stamp'),
            note: isNaN(number) ? '' : shortCount(number) + (number === 1 ? ' member' : ' members')
          });
        } catch (e) { /* leave out one that cannot be read */ }
      }
      return out;
    }

    function drawHeader() {
      var head = el('div', 'ember-shead');
      var form = el('form', 'ember-search-form');
      form.setAttribute('role', 'search');
      form.setAttribute('action', '#');
      box = el('input', 'ember-search-box');
      box.type = 'search';
      box.name = 'q';
      box.value = state.q;
      box.placeholder = (sub && state.only) ? 'Search r/' + sub : 'Search Reddit';
      box.setAttribute('aria-label', 'Search for');
      box.setAttribute('enterkeyhint', 'search');
      box.setAttribute('autocomplete', 'off');
      box.setAttribute('autocapitalize', 'off');
      box.setAttribute('maxlength', '512');
      var clear = el('button', 'ember-search-clear');
      clear.type = 'button';
      clear.setAttribute('aria-label', 'Clear');
      var send = el('button', 'ember-search-go');
      send.type = 'submit';
      send.setAttribute('aria-label', 'Search');
      function showClear() { form.classList.toggle('ember-search-has', !!box.value); }
      box.addEventListener('input', showClear);
      clear.addEventListener('click', function (e) {
        e.preventDefault();
        box.value = '';
        showClear();
        try { box.focus(); } catch (ignored) { /* ignore */ }
      });
      form.addEventListener('submit', function (e) { e.preventDefault(); go(); });
      form.appendChild(box);
      form.appendChild(clear);
      form.appendChild(send);
      showClear();
      head.appendChild(form);

      if (sub) {
        head.appendChild(switchRow('Only in r/' + sub, state.only, function (on) {
          state.only = on;
          box.placeholder = on ? 'Search r/' + sub : 'Search Reddit';
          if (box.value.trim()) go();
        }));
      }
      head.appendChild(switchRow('Include NSFW', state.nsfw, function (on) {
        state.nsfw = on;
        try { localStorage.setItem(SEARCH_NSFW_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ }
        if (box.value.trim()) go();
      }));

      // "Search tips": what Reddit keeps behind its "advanced search" link, folded away.
      var tips = el('div', 'ember-tips');
      var opener = el('button', 'ember-tips-row', 'Search tips');
      opener.type = 'button';
      opener.setAttribute('aria-expanded', 'false');
      var list = el('div', 'ember-tips-list');
      for (var i = 0; i < SEARCH_TIPS.length; i++) {
        (function (tip) {
          var line = el('div', 'ember-tip');
          var chip = el('button', 'ember-tip-chip', tip[0]);
          chip.type = 'button';
          chip.addEventListener('click', function (e) {
            e.preventDefault();
            // Puts the word in the box, ready to finish.
            var now = box.value.replace(/\s+$/, '');
            box.value = (now ? now + ' ' : '') + tip[2] + (tip[2] === 'OR' ? ' ' : '');
            showClear();
            try {
              box.focus();
              var at = tip[2] === '""' ? box.value.length - 1 : box.value.length;
              box.setSelectionRange(at, at);
            } catch (ignored) { /* ignore */ }
          });
          line.appendChild(chip);
          line.appendChild(el('span', 'ember-tip-text', tip[1]));
          list.appendChild(line);
        })(SEARCH_TIPS[i]);
      }
      opener.addEventListener('click', function (e) {
        e.preventDefault();
        var open = !tips.classList.contains('ember-tips-open');
        tips.classList.toggle('ember-tips-open', open);
        opener.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      tips.appendChild(opener);
      tips.appendChild(list);
      head.appendChild(tips);
      return head;
    }

    function drawTools() {
      var row = el('div', 'ember-ltools');
      row.appendChild(el('span', 'ember-ltools-word', 'Posts'));
      row.appendChild(pickButton('Sort', 'Order of results', SEARCH_SORTS, state.sort, function (value) {
        state.sort = value;
        if (state.q) location.href = pageAddress();
      }));
      row.appendChild(pickButton('From', 'From when', LIST_TIMES, state.time, function (value) {
        state.time = value;
        if (state.q) location.href = pageAddress();
      }));
      return row;
    }

    /** Matching subreddits and people: a short section above the posts. */
    function drawMatches(slot, data) {
      slot.textContent = '';
      var all = (data.matches || []).filter(function (m) { return state.nsfw || !m.x; });
      var subs = all.filter(function (m) { return m.k === 's'; }).slice(0, 5);
      var people = all.filter(function (m) { return m.k === 'u'; }).slice(0, 3);
      var shown = subs.concat(people);
      if (!shown.length) return;
      var section = el('div', 'ember-matches');
      section.appendChild(el('div', 'ember-matches-head', people.length && subs.length ? 'Subreddits and people' : (subs.length ? 'Subreddits' : 'People')));
      for (var i = 0; i < shown.length; i++) {
        var m = shown[i];
        var row = el('a', 'ember-match');
        row.href = m.k === 's' ? '/r/' + m.name + '/' : '/user/' + m.name + '/';
        var disc = el('span', 'ember-match-icon');
        disc.appendChild(el('span'));
        disc.emberName = m.name;
        disc.emberSub = m.k === 's';
        dressDisc(disc);
        if (m.icon) {
          var picture = el('img');
          picture.alt = '';
          picture.loading = 'lazy';
          picture.decoding = 'async';
          picture.addEventListener('error', function () { this.remove(); });
          picture.src = m.icon;
          disc.appendChild(picture);
        }
        row.appendChild(disc);
        row.appendChild(el('span', 'ember-match-name', (m.k === 's' ? 'r/' : 'u/') + m.name));
        if (m.x) row.appendChild(el('span', 'ember-tag ember-nsfw', 'NSFW'));
        if (m.note) row.appendChild(el('span', 'ember-match-note', m.note));
        section.appendChild(row);
      }
      slot.appendChild(section);
    }

    // An address that did not say whether NSFW is included now says so, so that
    // coming Back to it later shows the same results whatever the switch says by then.
    if (!said && state.q) {
      try {
        var full = pageAddress();
        history.replaceState(history.state, '', full);
        HOME_SEARCH = full.slice(full.indexOf('?'));
      } catch (e) { /* ignore */ }
    }

    bootList({
      what: 'search',
      // (The words are kept as typed: OR, AND and NOT mean something only in capitals.)
      key: 'search:' + [state.only ? sub.toLowerCase() : '', state.sort, state.time, state.nsfw ? 'x' : '', 'page', state.q].join('|'),
      address: state.q ? dataAddress() : '',
      parse: readPage,
      hid: 'Every result was left out because "Include NSFW" is off.',
      header: drawHeader,
      tools: drawTools,
      above: drawMatches,
      keep: function (record) { return state.nsfw || !(record.i && record.i.nsfw); },
      none: 'Nothing was found. Try other words, or a longer time span.',
      offerNone: true,
      idle: 'Type what you are looking for in the box above.',
      refused: 'Reddit did not show these results here. The subreddit may be private or may not exist.'
    });
    // Arriving with nothing to look for: the keyboard comes up, ready.
    if (!state.q && box) setTimeout(function () { try { box.focus(); } catch (e) { /* ignore */ } }, 200);
  }

  // ---- the inbox

  var INBOX_PATH = /^\/message\/(inbox|unread|messages|comments|selfreply|mentions|sent)\/?$/;
  var INBOX_TABS = [['inbox', 'All'], ['unread', 'Unread'], ['messages', 'Messages'], ['comments', 'Comment replies'], ['selfreply', 'Post replies'], ['mentions', 'Mentions'], ['sent', 'Sent']];

  /**
   * The inbox, drawn like a profile: replies and mentions as comments under the
   * post they are on, private messages in the same frame, each with a Reply
   * button. Asking Reddit for the inbox is what marks its messages as read, as
   * opening Reddit's own inbox page does.
   */
  function bootInbox() {
    var where = INBOX_PATH.exec(HOME_PATH)[1];
    if (HOME_PATH !== '/message/' + where + '/') {
      HOME_PATH = '/message/' + where + '/';
      try { history.replaceState(history.state, '', HOME_PATH + HOME_SEARCH); } catch (e) { /* ignore */ }
    }

    function drawHeader() {
      var header = el('div');
      header.id = 'header';
      var left = el('div');
      left.id = 'header-bottom-left';
      var tabs = el('ul', 'tabmenu');
      for (var i = 0; i < INBOX_TABS.length; i++) tabs.appendChild(pill(INBOX_TABS[i][1], '/message/' + INBOX_TABS[i][0] + '/', INBOX_TABS[i][0] === where));
      left.appendChild(tabs);
      header.appendChild(left);
      var chosen = tabs.querySelector('li.selected');
      if (chosen) setTimeout(function () { if (tabs.scrollWidth > tabs.clientWidth) tabs.scrollLeft = Math.max(0, chosen.offsetLeft - 12); }, 0);
      return header;
    }

    function drawTools() {
      var row = el('div', 'ember-ltools');
      row.appendChild(el('span', 'ember-ltools-word', optionLabel(INBOX_TABS, where)));
      // "Mark all as read", where Reddit's own inbox offers it: on what is unread.
      if (where === 'inbox' || where === 'unread') {
        var all = el('button', 'ember-sort ember-pick ember-readall', 'Mark all as read');
        all.type = 'button';
        var busy = false;
        all.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          if (busy) return;
          if (!modhash()) { toast('Reddit says you are not logged in.'); return; }
          busy = true;
          all.classList.add('ember-busy');
          asYou('read_all_messages', {}).then(function () {
            busy = false;
            all.classList.remove('ember-busy');
            var marked = doc.querySelectorAll('.ember-unread');
            for (var i = 0; i < marked.length; i++) marked[i].classList.remove('ember-unread');
            var tags = doc.querySelectorAll('#siteTable .ember-new');
            for (i = 0; i < tags.length; i++) tags[i].remove();
            cacheDelete('inbox:inbox');
            cacheDelete('inbox:unread');
            tellApp({ t: 'mail', unread: false });
            toast('Everything is marked as read.');
          }, function (error) {
            busy = false;
            all.classList.remove('ember-busy');
            toast((error && error.forYou) || 'That did not go through. Try again.');
          });
        });
        row.appendChild(all);
      }
      var write = el('a', 'ember-sort ember-pick ember-compose', 'New message');
      write.href = '/message/compose/';
      write.setAttribute('role', 'button');
      row.appendChild(write);
      return row;
    }

    bootList({
      what: 'inbox',
      key: 'inbox:' + where,
      // ("mark" asks for what opening Reddit's own inbox does: what is shown counts as read.)
      address: '/message/' + where + '.json?raw_json=1&limit=25&mark=true',
      header: drawHeader,
      tools: drawTools,
      none: where === 'unread' ? 'Nothing unread.' : 'Nothing here yet.',
      refused: 'Reddit did not show your inbox. You may be logged out: log in from the menu (Profile), then pull down to refresh.',
      // Reddit has now marked these as read: the orange dots go out.
      fresh: function () { if (where === 'inbox' || where === 'unread') tellApp({ t: 'mail', unread: false }); }
    });
  }


  // ---- writing a new message

  var COMPOSE_PATH = /^\/message\/compose\/?$/;
  var COMPOSE_DRAFT = 'ember-draft-message';

  /**
   * A new private message, in the same frame as the inbox: who it is to, a
   * subject, the message, Send. "Send a message" on a person's panel opens this
   * with their name filled in. It is sent the way Reddit's own form sends it, and
   * nothing says "sent" until Reddit has said so. What you have typed is kept
   * while you look elsewhere, until it is sent.
   */
  function bootCompose() {
    var params;
    try { params = new URLSearchParams(HOME_SEARCH); } catch (e) { params = null; }
    var given = {
      to: ((params && params.get('to')) || '').slice(0, 40),
      subject: ((params && params.get('subject')) || '').slice(0, 100),
      message: ((params && params.get('message')) || '').slice(0, 10000)
    };
    var draft = loadJson(sessionStorage, COMPOSE_DRAFT);
    // A draft belongs to the person it was being written to.
    if (draft && typeof draft === 'object' && (!given.to || String(draft.to || '').toLowerCase() === given.to.toLowerCase())) {
      given.to = given.to || String(draft.to || '').slice(0, 40);
      given.subject = String(draft.subject || given.subject).slice(0, 100);
      given.message = String(draft.message || given.message).slice(0, 10000);
    }
    var state = { busy: false, sent: false };

    doc.body.classList.add('listing-page', 'ember-compose-page');
    var header = el('div');
    header.id = 'header';
    var left = el('div');
    left.id = 'header-bottom-left';
    var tabs = el('ul', 'tabmenu');
    for (var i = 0; i < INBOX_TABS.length; i++) tabs.appendChild(pill(INBOX_TABS[i][1], '/message/' + INBOX_TABS[i][0] + '/', false));
    left.appendChild(tabs);
    header.appendChild(left);
    doc.body.appendChild(header);

    var root = el('div', 'ember-submit ember-compose-form');
    root.appendChild(el('h1', 'ember-submit-head', 'New message'));
    var notice = root.appendChild(el('div', 'ember-submit-notice'));

    function fieldBox(labelText, control, hint) {
      var box = el('div', 'ember-field');
      var label = el('label', 'ember-field-label', labelText);
      if (hint) label.appendChild(el('span', 'ember-field-hint', hint));
      box.appendChild(label);
      box.appendChild(control);
      box.problem = box.appendChild(el('div', 'ember-field-error'));
      return box;
    }

    var to = el('input', 'ember-submit-url ember-compose-to');
    to.type = 'text';
    to.maxLength = 40;
    to.placeholder = 'A user name, or r/subreddit for its moderators';
    to.setAttribute('autocapitalize', 'off');
    to.setAttribute('autocomplete', 'off');
    to.setAttribute('autocorrect', 'off');
    to.setAttribute('spellcheck', 'false');
    to.setAttribute('aria-label', 'To');
    to.value = given.to;
    var toField = root.appendChild(fieldBox('To', to, null));

    var subject = el('input', 'ember-submit-url ember-compose-subject');
    subject.type = 'text';
    subject.maxLength = 100;
    subject.setAttribute('aria-label', 'Subject');
    subject.value = given.subject;
    var subjectField = root.appendChild(fieldBox('Subject', subject, null));

    var message = el('textarea', 'ember-submit-text ember-compose-text');
    message.rows = 8;
    message.maxLength = 10000;
    message.setAttribute('aria-label', 'Message');
    message.value = given.message;
    var messageField = root.appendChild(fieldBox('Message', message, null));

    var row = el('div', 'ember-submit-row');
    var send = el('button', 'ember-submit-post', 'Send');
    send.type = 'button';
    row.appendChild(send);
    root.appendChild(row);

    var theirs = el('button', 'ember-submit-own', "Use Reddit's own form");
    theirs.type = 'button';
    theirs.addEventListener('click', function (e) {
      e.preventDefault();
      if (state.busy) return;
      keep();
      if (!tellApp({ t: 'noshell', path: location.pathname })) location.reload();
    });
    root.appendChild(theirs);
    doc.body.appendChild(root);

    function typed() {
      return !!(subject.value.trim() || message.value.trim());
    }
    function keep() {
      if (state.sent) return;
      if (typed() || to.value.trim()) saveJson(sessionStorage, COMPOSE_DRAFT, { to: to.value, subject: subject.value, message: message.value });
      else { try { sessionStorage.removeItem(COMPOSE_DRAFT); } catch (e) { /* ignore */ } }
    }
    // A message on its way must not be walked away from; a pull must not wipe what you typed.
    unsavedOnForm = function () { return !state.sent && (state.busy || typed()); };
    var pullOff = null;
    function pull() {
      var off = !state.sent && (state.busy || typed());
      if (off !== pullOff) {
        pullOff = off;
        tellApp({ t: 'nopull', on: off });
      }
    }
    [to, subject, message].forEach(function (box) {
      box.addEventListener('input', function () {
        toField.problem.textContent = subjectField.problem.textContent = messageField.problem.textContent = '';
        notice.textContent = '';
        keep();
        pull();
      });
    });
    window.addEventListener('pagehide', keep);
    pull();

    /** The name as Reddit wants it: "name" for a person, "/r/name" for a subreddit's moderators. */
    function recipient() {
      var name = to.value.trim().replace(/^\/+/, '');
      var sub = /^r\/([A-Za-z0-9_]{2,24})\/?$/i.exec(name);
      if (sub) return '/r/' + sub[1];
      name = name.replace(/^u(ser)?\//i, '');
      return USER_NAME.test(name) ? name : '';
    }

    function showSent(name) {
      state.sent = true;
      pull();
      try { sessionStorage.removeItem(COMPOSE_DRAFT); } catch (e) { /* ignore */ }
      root.textContent = '';
      root.appendChild(el('h1', 'ember-submit-head', 'Message sent'));
      root.appendChild(el('div', 'ember-more-text', 'Your message to ' + name + ' has been sent.'));
      var again = el('a', 'ember-retry', 'Write another');
      again.href = '/message/compose/';
      var sent = el('a', 'ember-retry', 'See sent messages');
      sent.href = '/message/sent/';
      var links = el('div', 'ember-submit-row ember-compose-after');
      links.appendChild(again);
      links.appendChild(sent);
      root.appendChild(links);
    }

    send.addEventListener('click', function (e) {
      e.preventDefault();
      if (state.busy || state.sent) return;
      var name = recipient();
      var bad = false;
      if (!name) { toField.problem.textContent = 'Write a user name, or r/ and a subreddit\'s name.'; bad = true; }
      if (!subject.value.trim()) { subjectField.problem.textContent = 'A message needs a subject.'; bad = true; }
      if (!message.value.trim()) { messageField.problem.textContent = 'Write the message first.'; bad = true; }
      if (bad) return;
      if (!modhash()) { notice.textContent = 'Reddit says you are not logged in.'; return; }
      state.busy = true;
      pull();
      send.textContent = 'Sending…';
      send.classList.add('ember-busy');
      // Sent once only: Reddit turns down an out-of-date key before doing anything.
      asYou('compose', { to: name, subject: subject.value.trim(), text: message.value, raw_json: '1' }).then(function () {
        state.busy = false;
        tellApp({ t: 'timing', text: 'new message: sent' });
        showSent(name.charAt(0) === '/' ? name.slice(1) : 'u/' + name);
        toast('Message sent.');
      }, function (error) {
        state.busy = false;
        pull();
        send.textContent = 'Send';
        send.classList.remove('ember-busy');
        var where = notice;
        var words = (error && error.forYou) || (isLoginProblem(error) ? 'Reddit says you are not logged in.' : 'The message could not be sent. Check your connection and try again.');
        // Reddit says which box its complaint is about.
        var field = error && error.errors && error.errors[0] && error.errors[0][2];
        if (field === 'to') where = toField.problem;
        else if (field === 'subject') where = subjectField.problem;
        else if (field === 'text' || field === 'message') where = messageField.problem;
        where.textContent = words;
        tellApp({ t: 'timing', text: 'new message: not sent (' + String((error && error.errors && error.errors[0] && error.errors[0][0]) || (error && error.message) || 'no answer').slice(0, 60) + ')' });
      });
    });

    tellApp({ t: 'fed', ok: true, status: 0 });
    tellShown();
    try { (given.to ? (given.subject ? message : subject) : to).focus(); } catch (e) { /* ignore */ }
  }


  // -------------------------------------------------------- writing a post

  // The Submit button in the title bar opens /r/<subreddit>/submit. On a fast page
  // the form is drawn here, in the app's own style, and posts straight to that
  // subreddit:
  //
  //     Post to r/subreddit
  //     [ Text ] [ Link ] [ Image/Video ]
  //     Title
  //     (the text, the link, or a "Choose file" button)
  //     Flair            >      only when the subreddit has post flairs
  //     Rules            >      folded until tapped
  //     [ ] NSFW  [ ] Spoiler  [x] Send replies to my inbox
  //     ( Post )
  //
  // Opening it asks Reddit one or two small things (what the subreddit accepts,
  // and its flairs); the rules are asked for when you open them. Posting uses the
  // same request Reddit's own form makes. A picture or video is first handed to
  // Reddit's file store, the way Reddit's own apps do it, and then posted.
  // "Use Reddit's own form" at the bottom loads Reddit's page instead.

  var OWN_FORM_KEY = 'ember-own-form:';
  var TITLE_MAX = 300;
  var FLAIR_TEXT_MAX = 64;
  var MEGABYTE = 1024 * 1024;
  var IMAGE_MAX = 20 * MEGABYTE;
  var GIF_MAX = 100 * MEGABYTE;
  var VIDEO_MAX = 1024 * MEGABYTE;
  var ABOUT_FRESH_MS = 60 * 60 * 1000;
  var RULES_FRESH_MS = 24 * 60 * 60 * 1000;
  var MEDIA_WAIT_MS = 45 * 1000;
  var MEDIA_TYPES = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime'
  };
  var MEDIA_ALLOWED = {
    'image/jpeg': 1, 'image/png': 1, 'image/gif': 1, 'image/webp': 1, 'video/mp4': 1, 'video/quicktime': 1
  };

  /** What kind of file this is, as Reddit wants it named, or '' for one Reddit does not take. */
  function mediaTypeOf(file) {
    var type = String(file.type || '').toLowerCase();
    if (type === 'image/jpg') type = 'image/jpeg';
    if (MEDIA_ALLOWED[type]) return type;
    var ending = /\.([A-Za-z0-9]{2,5})$/.exec(file.name || '');
    return (ending && MEDIA_TYPES[ending[1].toLowerCase()]) || '';
  }

  function sizeText(bytes) {
    if (bytes >= MEGABYTE) return (Math.round(bytes / MEGABYTE * 10) / 10) + ' MB';
    return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }

  /** A note for Settings > Diagnostics, so a failed upload can be looked into. */
  function submitNote(text) {
    tellApp({ t: 'timing', text: 'new post: ' + text });
  }

  /** Asks Reddit who you are, for a fresh key. Rejects when you are logged out. */
  function freshHash() {
    return timedFetch('/api/me.json?raw_json=1', { credentials: 'same-origin' }, 15000).then(function (response) {
      if (response.status === 429) noteSlow();
      if (!response.ok) throw refuse('Reddit answered with an error (' + response.status + ').', response.status);
      return response.json();
    }).then(function (json) {
      var hash = json && json.data && typeof json.data.modhash === 'string' ? json.data.modhash : '';
      noteHash(hash);
      if (!hash) throw refuse('You are logged out. Log in from the menu (Profile), then try again.', 401);
      return hash;
    });
  }

  function isLoginProblem(error) {
    if (!error) return false;
    if (error.message === 'logged out' || error.status === 403) return true;
    for (var i = 0; error.errors && i < error.errors.length; i++) {
      if (error.errors[i] && error.errors[i][0] === 'USER_REQUIRED') return true;
    }
    return false;
  }

  /**
   * redditAction(), but if Reddit says the key is out of date (a fast page only has
   * the one from the last feed) a fresh key is fetched and the request made once more.
   * Never used for the request that makes the post itself twice over: Reddit turns
   * down a stale key before doing anything, so nothing can be posted twice.
   */
  function asYou(name, fields) {
    return redditAction(name, fields).catch(function (error) {
      if (!isLoginProblem(error)) throw error;
      return freshHash().then(function () { return redditAction(name, fields); });
    });
  }

  /** Asks Reddit for a place to put a file. Resolves with where and how to send it. */
  function uploadLease(name, type) {
    return asYou('media/asset.json', { filepath: name, mimetype: type, raw_json: '1' }).then(function (answer) {
      var args = (answer && answer.args) || answer || {};
      var action = typeof args.action === 'string' ? args.action : '';
      if (/^\/\//.test(action)) action = 'https:' + action;
      var fields = args.fields;
      var key = '';
      for (var i = 0; fields && i < fields.length; i++) {
        if (fields[i] && fields[i].name === 'key') key = String(fields[i].value || '');
      }
      if (!httpsOnly(action) || !fields || !fields.length || !key) throw new Error('no lease');
      return { action: action.replace(/\/+$/, ''), fields: fields, key: key };
    });
  }

  /**
   * Sends a file to the place Reddit named. `onProgress` hears how far it has got,
   * when that can be told. Resolves with true when the store confirmed it, false
   * when the file was sent but the store's answer could not be read.
   */
  function sendToStore(lease, blob, name, onProgress) {
    function form() {
      var data = new FormData();
      for (var i = 0; i < lease.fields.length; i++) {
        if (lease.fields[i] && typeof lease.fields[i].name === 'string') {
          data.append(lease.fields[i].name, String(lease.fields[i].value == null ? '' : lease.fields[i].value));
        }
      }
      data.append('file', blob, name);       // the store wants the file last
      return data;
    }
    return new Promise(function (resolve, reject) {
      var request = new XMLHttpRequest();
      request.open('POST', lease.action);
      request.upload.onprogress = function (e) {
        if (e.lengthComputable && onProgress) onProgress(e.loaded, e.total);
      };
      request.onload = function () {
        if (request.status >= 200 && request.status < 300) resolve(true);
        else reject(refuse('Reddit\'s file store refused the upload (code ' + request.status + ').', request.status));
      };
      request.onerror = function () { reject(new Error('unreadable')); };
      request.onabort = function () { reject(new Error('unreadable')); };
      request.send(form());
    }).catch(function (error) {
      if (error && error.status) throw error;
      // The store would not talk to this page that way (or the connection dropped).
      // Send it the plain way: the file goes up, but there is no running count and
      // the store's answer cannot be read. Reddit checks the file when the post is made.
      if (onProgress) onProgress(-1, -1);
      submitNote('upload: sent without a running count');
      return fetch(lease.action, { method: 'POST', body: form(), mode: 'no-cors', credentials: 'omit' }).then(function () {
        return false;
      }, function () {
        throw refuse('The upload did not get through. Check your connection, then try again.', 0);
      });
    });
  }

  /** Uploads one file and resolves with its address in Reddit's store. */
  function uploadFile(blob, name, type, onProgress) {
    return uploadLease(name, type).then(function (lease) {
      return sendToStore(lease, blob, name, onProgress).then(function (confirmed) {
        submitNote('upload of ' + type + ' (' + sizeText(blob.size) + ') ' + (confirmed ? 'confirmed' : 'sent'));
        return lease.action + '/' + lease.key;
      });
    }, function (error) {
      if (error && error.forYou) throw error;
      var status = (error && error.status) || 0;
      submitNote('upload: Reddit gave no place for the file' + (status ? ' (' + status + ')' : ''));
      var why = refuse(status === 429
        ? 'Reddit asked Ember to slow down. Wait a few minutes, then try again.'
        : 'Reddit would not take a file from here' + (status ? ' (code ' + status + ')' : '') +
          '. "Use Reddit\'s own form" below can upload it instead.', status);
      why.noLease = true;
      throw why;
    });
  }

  /**
   * A still picture from a video, which Reddit wants with every video post. If the
   * phone cannot read the video here, a plain dark picture is sent instead (the
   * post may then show that as its small picture; the video itself is unharmed).
   */
  function videoPoster(file) {
    return new Promise(function (resolve) {
      var done = false;
      var video = doc.createElement('video');
      var address = '';
      var timer = setTimeout(function () { finish(null); }, 10000);

      function finish(source) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        var canvas = doc.createElement('canvas');
        var w = (source && source.videoWidth) || 1280;
        var h = (source && source.videoHeight) || 720;
        var scale = Math.min(1, 1280 / Math.max(w, h));
        canvas.width = Math.max(2, Math.round(w * scale));
        canvas.height = Math.max(2, Math.round(h * scale));
        var plain = !source;
        try {
          var pen = canvas.getContext('2d');
          pen.fillStyle = '#111111';
          pen.fillRect(0, 0, canvas.width, canvas.height);
          if (source) pen.drawImage(source, 0, 0, canvas.width, canvas.height);
        } catch (e) { plain = true; }
        var hand = function (blob) {
          try { video.removeAttribute('src'); video.load(); } catch (e) { /* ignore */ }
          if (address) URL.revokeObjectURL(address);
          if (plain) submitNote('video: no still picture could be made, a plain one was sent');
          resolve(blob);
        };
        try {
          canvas.toBlob(function (blob) { hand(blob); }, 'image/jpeg', 0.85);
        } catch (e) { hand(null); }
      }

      try {
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        var wanted = -1;
        var ready = function () {
          // A frame is there to be drawn once the video has data at the wanted moment.
          if (done || video.readyState < 2 || !video.videoWidth) return;
          if (wanted > 0.05 && (video.seeking || Math.abs(video.currentTime - wanted) > 0.5)) return;
          try { video.pause(); } catch (e) { /* ignore */ }
          finish(video);
        };
        video.addEventListener('loadedmetadata', function () {
          // A moment in, past any black first frame.
          wanted = Math.min(1, (isFinite(video.duration) ? video.duration : 0) / 3);
          if (wanted > 0.05) { try { video.currentTime = wanted; } catch (e) { wanted = 0; } }
          // Some phones read no frame of a video until it plays: play it, silently, for that moment.
          try {
            var playing = video.play();
            if (playing && playing.catch) playing.catch(function () { /* not allowed: the events below may still come */ });
          } catch (e) { /* ignore */ }
        });
        ['loadeddata', 'canplay', 'seeked', 'timeupdate', 'playing'].forEach(function (name) {
          video.addEventListener(name, ready);
        });
        video.addEventListener('error', function () { finish(null); });
        address = URL.createObjectURL(file);
        video.src = address;
      } catch (e) {
        finish(null);
      }
    });
  }

  /**
   * Reddit works on an uploaded picture or video for a moment after the post is
   * accepted, and says on a side channel when the post is ready. Resolves with the
   * new post's address, or '' if Reddit has not said within a while. Rejects if
   * Reddit says the file could not be used.
   */
  function waitForMedia(address) {
    return new Promise(function (resolve, reject) {
      if (typeof address !== 'string' || !/^wss:\/\//.test(address) || !window.WebSocket) { resolve(''); return; }
      var socket = null;
      var settled = false;
      var timer = setTimeout(function () { settle(resolve, ''); }, MEDIA_WAIT_MS);
      function settle(how, value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { if (socket) socket.close(); } catch (e) { /* ignore */ }
        how(value);
      }
      try {
        socket = new WebSocket(address);
        socket.onmessage = function (event) {
          var note = null;
          try { note = JSON.parse(event.data); } catch (e) { return; }
          if (!note) return;
          if (note.type === 'failed') {
            settle(reject, refuse('Reddit could not use that file. The post was not made.', 0));
          } else if (note.payload && typeof note.payload.redirect === 'string') {
            settle(resolve, note.payload.redirect);
          }
        };
        socket.onerror = function () { settle(resolve, ''); };
        socket.onclose = function () { settle(resolve, ''); };
      } catch (e) {
        settle(resolve, '');
      }
    });
  }

  /** Words for one of the reasons Reddit gave for refusing a post. */
  function submitErrorText(code, words) {
    words = String(words || '').slice(0, 300);
    if (code === 'RATELIMIT') return 'You are posting too often for Reddit. It says: ' + words;
    if (code === 'SUBMIT_VALIDATION_FLAIR_REQUIRED') return 'This subreddit wants a flair on every post. Choose one, then post again.';
    if (code === 'NO_TEXT') return 'This cannot be left empty.';
    if (code === 'TOO_LONG') return 'Too long. Reddit says: ' + words;
    if (code === 'BAD_URL' || code === 'NO_URL') return 'Reddit does not accept that link. Check the address.';
    if (code === 'ALREADY_SUB') return 'That link has already been posted in this subreddit.';
    if (code === 'NO_SELFS') return 'This subreddit does not take text posts.';
    if (code === 'NO_LINKS') return 'This subreddit only takes text posts.';
    if (code === 'SUBREDDIT_NOTALLOWED') return 'You are not allowed to post in this subreddit.';
    if (code === 'SUBREDDIT_NOEXIST') return 'Reddit says this subreddit does not exist.';
    if (code === 'USER_REQUIRED') return 'You are logged out. Log in from the menu (Profile), then try again.';
    if (code === 'IN_TIMEOUT') return 'Your account is in a timeout, so Reddit will not let it post. It says: ' + words;
    return words ? 'Reddit says: ' + words : 'Reddit refused the post (' + code + ').';
  }

  function bootSubmit() {
    var sub = SUBMIT_PATH.exec(HOME_PATH)[1];
    var lower = sub.toLowerCase();
    var DRAFT_KEY = 'ember-draft:' + lower;
    var state = {
      tab: 'text', busy: false, posted: false, file: null, fileType: '', fileAddress: '',
      about: null, flairs: [], flair: null, rulesOpen: false, rulesLoaded: false, rulesLoading: false
    };

    doc.body.classList.add('ember-submit-page');
    // What you typed is kept as a draft, but a chosen file is not, and a post on its
    // way must not be walked away from: no swipe back then.
    unsavedOnForm = function () { return !state.posted && (state.busy || !!state.file); };
    tellApp({ t: 'nopull', on: true });      // a pull-to-refresh here would wipe what you wrote

    var root = el('div', 'ember-submit');
    var heading = root.appendChild(el('h1', 'ember-submit-head', 'Post to r/' + sub));
    var notice = root.appendChild(el('div', 'ember-submit-notice'));

    // ---- the three tabs
    var TABS = [['text', 'Text'], ['link', 'Link'], ['media', 'Image/Video']];
    var tabBar = root.appendChild(el('div', 'ember-tabs'));
    tabBar.setAttribute('role', 'tablist');
    var tabButtons = {};
    var panes = {};

    function fieldBox(labelText, control, hint) {
      var box = el('div', 'ember-field');
      var label = el('label', 'ember-field-label', labelText);
      if (hint) label.appendChild(el('span', 'ember-field-hint', hint));
      box.appendChild(label);
      box.appendChild(control);
      box.problem = box.appendChild(el('div', 'ember-field-error'));
      return box;
    }

    // ---- title (every kind of post has one)
    var title = el('textarea', 'ember-submit-title');
    title.rows = 2;
    title.maxLength = TITLE_MAX;
    title.setAttribute('enterkeyhint', 'next');
    title.setAttribute('aria-label', 'Title');
    var titleCount = el('span', 'ember-field-hint', '0/' + TITLE_MAX);
    var titleField = fieldBox('Title', title, null);
    titleField.firstChild.appendChild(titleCount);
    root.appendChild(titleField);

    // ---- text
    var text = el('textarea', 'ember-submit-text');
    text.rows = 7;
    text.placeholder = 'Text (optional)';
    text.setAttribute('aria-label', 'Text');
    panes.text = fieldBox('Text', text, 'optional');
    root.appendChild(panes.text);

    // ---- link
    var link = el('input', 'ember-submit-url');
    link.type = 'url';
    link.placeholder = 'https://';
    link.setAttribute('autocapitalize', 'off');
    link.setAttribute('autocomplete', 'off');
    link.setAttribute('aria-label', 'Link');
    panes.link = fieldBox('Link', link, null);
    root.appendChild(panes.link);

    // ---- picture or video
    var picker = el('input');
    picker.type = 'file';
    picker.accept = 'image/*,video/*';
    picker.className = 'ember-file-input';
    picker.tabIndex = -1;
    var mediaBox = el('div', 'ember-media');
    var choose = el('button', 'ember-choose', 'Choose file');
    choose.type = 'button';
    var chosen = el('div', 'ember-chosen');
    mediaBox.appendChild(picker);
    mediaBox.appendChild(choose);
    mediaBox.appendChild(chosen);
    panes.media = fieldBox('Image or video', mediaBox, 'JPG, PNG, GIF, MP4 or MOV');
    root.appendChild(panes.media);

    // ---- flair
    var flairRow = el('button', 'ember-rowbutton ember-flair-row');
    flairRow.type = 'button';
    var flairValue = el('span', 'ember-rowbutton-value');
    flairRow.appendChild(el('span', 'ember-rowbutton-name', 'Flair'));
    flairRow.appendChild(flairValue);
    var flairText = el('input', 'ember-flair-text');
    flairText.type = 'text';
    flairText.maxLength = FLAIR_TEXT_MAX;
    flairText.setAttribute('aria-label', 'Flair text');
    var flairField = el('div', 'ember-field ember-flair-field');
    flairField.appendChild(flairRow);
    flairField.appendChild(flairText);
    flairField.problem = flairField.appendChild(el('div', 'ember-field-error'));
    flairField.hidden = true;
    root.appendChild(flairField);

    // ---- rules
    var rulesRow = el('button', 'ember-rowbutton ember-rules-row');
    rulesRow.type = 'button';
    rulesRow.setAttribute('aria-expanded', 'false');
    rulesRow.appendChild(el('span', 'ember-rowbutton-name', 'Rules'));
    rulesRow.appendChild(el('span', 'ember-rowbutton-value', ''));
    var rulesBox = el('div', 'ember-rules');
    rulesBox.hidden = true;
    var rulesField = el('div', 'ember-field ember-rules-field');
    rulesField.appendChild(rulesRow);
    rulesField.appendChild(rulesBox);
    root.appendChild(rulesField);

    // ---- tick boxes
    function tick(labelText, on) {
      var label = el('label', 'ember-check');
      var box = el('input');
      box.type = 'checkbox';
      box.checked = !!on;
      label.appendChild(box);
      label.appendChild(el('span', 'ember-check-mark'));
      label.appendChild(el('span', 'ember-check-text', labelText));
      label.box = box;
      return label;
    }
    var checks = root.appendChild(el('div', 'ember-checks'));
    var nsfw = checks.appendChild(tick('NSFW', false));
    var spoiler = checks.appendChild(tick('Spoiler', false));
    var replies = checks.appendChild(tick('Send replies to my inbox', true));

    // ---- the button, and what went wrong
    var problem = root.appendChild(el('div', 'ember-submit-error'));
    problem.setAttribute('role', 'alert');
    var post = root.appendChild(el('button', 'ember-submit-post', 'Post'));
    post.type = 'button';
    var progress = root.appendChild(el('div', 'ember-submit-progress'));
    var bar = progress.appendChild(el('div', 'ember-submit-progress-bar'));
    progress.hidden = true;
    var own = root.appendChild(el('button', 'ember-submit-own', 'Use Reddit\'s own form'));
    own.type = 'button';

    doc.body.appendChild(root);

    // ---- tabs

    function allowed(tab) {
      var a = state.about;
      if (!a) return true;
      if (tab === 'text') return a.type !== 'link';
      if (a.type === 'self') return false;
      if (tab === 'media') return a.images !== false || a.videos !== false;
      return true;
    }

    function showTab(tab) {
      if (!allowed(tab)) {
        for (var i = 0; i < TABS.length; i++) if (allowed(TABS[i][0])) { tab = TABS[i][0]; break; }
      }
      state.tab = tab;
      for (var name in panes) {
        panes[name].hidden = name !== tab;
        tabButtons[name].hidden = !allowed(name);
        tabButtons[name].classList.toggle('ember-tab-on', name === tab);
        tabButtons[name].setAttribute('aria-selected', name === tab ? 'true' : 'false');
      }
      // What a subreddit accepts in the way of files, when it accepts only one sort.
      var a = state.about;
      var hint = panes.media.querySelector('.ember-field-hint');
      if (a && a.videos === false) { hint.textContent = 'JPG, PNG or GIF'; picker.accept = 'image/*'; }
      else if (a && a.images === false) { hint.textContent = 'MP4 or MOV'; picker.accept = 'video/*'; }
      else { hint.textContent = 'JPG, PNG, GIF, MP4 or MOV'; picker.accept = 'image/*,video/*'; }
    }

    TABS.forEach(function (entry) {
      var button = el('button', 'ember-tab', entry[1]);
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.addEventListener('click', function (e) {
        e.preventDefault();
        if (state.busy) return;
        showTab(entry[0]);
        clearProblems();
        saveDraftSoon();
      });
      tabButtons[entry[0]] = tabBar.appendChild(button);
    });

    // ---- problems

    function clearProblems() {
      problem.textContent = '';
      var marked = root.querySelectorAll('.ember-field-bad');
      for (var i = 0; i < marked.length; i++) marked[i].classList.remove('ember-field-bad');
      var texts = root.querySelectorAll('.ember-field-error');
      for (i = 0; i < texts.length; i++) texts[i].textContent = '';
    }

    function fieldProblem(field, words) {
      field.classList.add('ember-field-bad');
      field.problem.appendChild(el('div', '', words));
    }

    function generalProblem(words) {
      problem.appendChild(el('div', '', words));
    }

    function scrollToProblem() {
      var first = root.querySelector('.ember-field-bad') || (problem.firstChild ? problem : null);
      if (first) try { first.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ }
    }

    /** Puts each of Reddit's reasons beside the part of the form it is about. */
    function showRefusal(error) {
      var where = { title: titleField, text: panes.text, url: panes[state.tab === 'media' ? 'media' : 'link'], flair: flairField };
      var errors = (error && error.errors) || [];
      var flairMissing = false;
      for (var i = 0; i < errors.length; i++) {
        var code = String(errors[i][0] || '');
        var words = submitErrorText(code, errors[i][1]);
        var name = String(errors[i][2] || '');
        if (code === 'SUBMIT_VALIDATION_FLAIR_REQUIRED' && !state.flairs.length) { flairMissing = true; continue; }
        var field = code === 'SUBMIT_VALIDATION_FLAIR_REQUIRED' ? flairField : where[name];
        // A reason about a part that is not on screen (a link while writing text) goes underneath.
        if (field && !field.hidden) fieldProblem(field, words); else generalProblem(words);
      }
      if (flairMissing) {
        // Reddit wants a flair and the form has none to offer (the list was not
        // fetched, or the fetch failed). You pressed Post, so fetch it now, once.
        var noList = function () {
          generalProblem('This subreddit wants a flair on every post, and Reddit did not give Ember its list of flairs. "Use Reddit\'s own form" below can post this instead; your words are kept.');
          own.classList.add('ember-submit-own-on');
          scrollToProblem();
        };
        if (state.flairsAskedAgain) noList();
        else {
          state.flairsAskedAgain = true;
          loadFlairs().then(function () {
            if (!state.flairs.length) { noList(); return; }
            fieldProblem(flairField, submitErrorText('SUBMIT_VALIDATION_FLAIR_REQUIRED', ''));
            scrollToProblem();
          });
        }
      }
      if (!errors.length) {
        var status = (error && error.status) || 0;
        generalProblem(
          (error && error.forYou) ||
          (status === 429 ? 'Reddit asked Ember to slow down. Wait a few minutes, then try again.'
            : status ? 'Reddit answered with an error (' + status + '). The post was not made.'
            : 'The post did not get through. Check your connection, then try again.'));
      }
      scrollToProblem();
    }

    // ---- the title

    function tidyTitle() {
      // A title is one line: a pasted line break becomes a space.
      if (/[\r\n]/.test(title.value)) title.value = title.value.replace(/[\r\n]+/g, ' ');
      titleCount.textContent = title.value.length + '/' + TITLE_MAX;
      titleCount.classList.toggle('ember-count-full', title.value.length >= TITLE_MAX);
      title.style.height = 'auto';
      title.style.height = Math.min(200, Math.max(48, title.scrollHeight + 2)) + 'px';
    }
    title.addEventListener('input', function () { tidyTitle(); saveDraftSoon(); });
    title.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        var next = state.tab === 'text' ? text : (state.tab === 'link' ? link : null);
        if (next) next.focus(); else title.blur();
      }
    });
    text.addEventListener('input', saveDraftSoon);
    link.addEventListener('input', saveDraftSoon);
    flairText.addEventListener('input', saveDraftSoon);
    checks.addEventListener('change', saveDraftSoon);

    // ---- the file

    function dropFile() {
      if (state.fileAddress) URL.revokeObjectURL(state.fileAddress);
      state.file = null;
      state.sent = null;
      state.fileType = '';
      state.fileAddress = '';
      picker.value = '';
      chosen.textContent = '';
      choose.textContent = 'Choose file';
      mediaBox.classList.remove('ember-media-has');
    }

    function takeFile(file) {
      clearProblems();
      dropFile();
      if (!file) return;
      var type = mediaTypeOf(file);
      var isVideo = /^video\//.test(type);
      var a = state.about;
      var limit = isVideo ? VIDEO_MAX : (type === 'image/gif' ? GIF_MAX : IMAGE_MAX);
      var why = !type ? 'Reddit does not take this kind of file. Choose a JPG, PNG, GIF, MP4 or MOV.'
        : (isVideo && a && a.videos === false) ? 'This subreddit does not take videos.'
        : (!isVideo && a && a.images === false) ? 'This subreddit does not take pictures.'
        : file.size > limit ? 'That file is ' + sizeText(file.size) + '. Reddit takes ' +
          (isVideo ? 'videos' : (type === 'image/gif' ? 'GIFs' : 'pictures')) + ' up to ' + sizeText(limit) + '.'
        : !file.size ? 'That file is empty.' : '';
      if (why) {
        fieldProblem(panes.media, why);
        return;
      }
      state.file = file;
      state.sent = null;
      state.fileType = type;
      state.fileAddress = URL.createObjectURL(file);
      var preview;
      if (isVideo) {
        preview = el('video', 'ember-chosen-preview');
        // Always silent, also when its sound is turned on in the phone's own controls: a
        // page would take the phone's sound for good, and whatever was playing in another
        // app would stay stopped. (It is only there to show which video was chosen.)
        preview.muted = true;
        preview.addEventListener('volumechange', function () { if (!preview.muted) preview.muted = true; });
        preview.playsInline = true;
        preview.preload = 'metadata';
        preview.controls = true;
      } else {
        preview = el('img', 'ember-chosen-preview');
        preview.alt = '';
      }
      preview.src = state.fileAddress;
      chosen.appendChild(preview);
      var line = el('div', 'ember-chosen-line');
      line.appendChild(el('span', 'ember-chosen-name', (file.name || (isVideo ? 'Video' : 'Picture')) + '  ·  ' + sizeText(file.size)));
      var remove = el('button', 'ember-chosen-remove', 'Remove');
      remove.type = 'button';
      remove.addEventListener('click', function (e) {
        e.preventDefault();
        if (!state.busy) dropFile();
      });
      line.appendChild(remove);
      chosen.appendChild(line);
      choose.textContent = 'Choose another file';
      mediaBox.classList.add('ember-media-has');
    }

    choose.addEventListener('click', function (e) {
      e.preventDefault();
      if (!state.busy) picker.click();
    });
    picker.addEventListener('change', function () {
      if (picker.files && picker.files[0]) takeFile(picker.files[0]);
    });

    // ---- flair

    function drawFlairRow() {
      flairField.hidden = !state.flairs.length;
      flairValue.textContent = '';
      var picked = state.flair;
      if (!picked) {
        flairValue.appendChild(el('span', 'ember-rowbutton-none', 'None'));
        flairText.hidden = true;
        return;
      }
      var tag = drawFlair(picked.parts);
      flairValue.appendChild(tag || el('span', '', picked.text || 'Flair'));
      // Some flairs let you write your own words on them.
      flairText.hidden = !picked.editable;
    }

    function chooseFlair(flair) {
      var same = flair && state.flair && state.flair.id === flair.id;
      state.flair = flair;
      if (flair && flair.editable && !same) flairText.value = flair.text;
      flairField.classList.remove('ember-field-bad');
      flairField.problem.textContent = '';
      drawFlairRow();
      saveDraftSoon();
    }

    flairRow.addEventListener('click', function (e) {
      e.preventDefault();
      if (state.busy || !state.flairs.length) return;
      openSheet('Flair', function (list, close) {
        function row(flair) {
          var item = el('button', 'ember-sheet-row');
          item.type = 'button';
          var tag = flair ? drawFlair(flair.parts) : null;
          item.appendChild(tag || el('span', flair ? '' : 'ember-rowbutton-none', flair ? (flair.text || 'Flair') : 'No flair'));
          var on = flair ? (state.flair && state.flair.id === flair.id) : !state.flair;
          if (on) item.classList.add('ember-sheet-on');
          item.addEventListener('click', function (ev) {
            ev.preventDefault();
            chooseFlair(flair);
            close();
          });
          list.appendChild(item);
        }
        row(null);
        for (var i = 0; i < state.flairs.length; i++) row(state.flairs[i]);
      });
    });

    // ---- rules

    function drawRules(rules) {
      rulesBox.textContent = '';
      var note = state.about && state.about.note;
      if (note) {
        var words = el('div', 'md ember-rules-note');
        words.appendChild(cleanHtml(note));
        rulesBox.appendChild(words);
      }
      if (rules && rules.length) {
        var list = el('ol', 'ember-rules-list');
        for (var i = 0; i < rules.length; i++) {
          var item = el('li');
          item.appendChild(el('div', 'ember-rule-name', rules[i].n));
          if (rules[i].h) {
            var more = el('div', 'md');
            more.appendChild(cleanHtml(rules[i].h));
            item.appendChild(more);
          }
          list.appendChild(item);
        }
        rulesBox.appendChild(list);
      }
      if (!rulesBox.firstChild) rulesBox.appendChild(el('div', 'ember-more-text', 'This subreddit lists no posting rules.'));
    }

    function loadRules() {
      if (state.rulesLoaded || state.rulesLoading) return;
      state.rulesLoading = true;
      rulesBox.textContent = '';
      rulesBox.appendChild(el('div', 'ember-spin'));
      var key = 'rules:' + lower;
      cacheGet(key).then(function (entry) {
        if (entry && entry.v && entry.v.rules && Date.now() - entry.t < RULES_FRESH_MS) return entry.v.rules;
        return timedFetch('/r/' + sub + '/about/rules.json?raw_json=1', { credentials: 'same-origin' }, 15000).then(function (response) {
          if (response.status === 429) noteSlow();
          if (!response.ok) throw refuse('', response.status);
          return response.json();
        }).then(function (json) {
          var rules = [];
          var list = (json && json.rules) || [];
          for (var i = 0; i < list.length && rules.length < 40; i++) {
            // Rules that are only about comments have no place on the post form.
            if (!list[i] || list[i].kind === 'comment') continue;
            var name = String(list[i].short_name || list[i].violation_reason || '').slice(0, 200);
            if (name) rules.push({ n: name, h: typeof list[i].description_html === 'string' ? list[i].description_html.slice(0, 8000) : '' });
          }
          cachePut(key, { rules: rules });
          return rules;
        });
      }).then(function (rules) {
        state.rulesLoading = false;
        state.rulesLoaded = true;
        state.rules = rules;
        drawRules(rules);
      }).catch(function (error) {
        state.rulesLoading = false;
        rulesBox.textContent = '';
        var status = (error && error.status) || 0;
        if (state.about && state.about.note) drawRules([]);
        rulesBox.appendChild(el('div', 'ember-more-text', status === 429
          ? 'Reddit asked Ember to slow down, so the rules could not be loaded.'
          : 'The rules could not be loaded. Close and open this row to try again.'));
      });
    }

    rulesRow.addEventListener('click', function (e) {
      e.preventDefault();
      state.rulesOpen = !state.rulesOpen;
      rulesBox.hidden = !state.rulesOpen;
      rulesField.classList.toggle('ember-open', state.rulesOpen);
      rulesRow.setAttribute('aria-expanded', state.rulesOpen ? 'true' : 'false');
      if (state.rulesOpen) loadRules();
    });

    // ---- what you have written so far, kept in case you leave and come back

    var draftTimer = 0;

    function saveDraft() {
      if (state.posted) return;
      var draft = {
        tab: state.tab, title: title.value, text: text.value, url: link.value,
        nsfw: nsfw.box.checked, spoiler: spoiler.box.checked, replies: replies.box.checked,
        flair: state.flair ? state.flair.id : '', flairText: flairText.value
      };
      try {
        if (draft.title || draft.text || draft.url) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
        else sessionStorage.removeItem(DRAFT_KEY);
      } catch (e) { /* storage is switched off or full */ }
    }

    function saveDraftSoon() {
      clearTimeout(draftTimer);
      draftTimer = setTimeout(saveDraft, 400);
    }

    var draft = null;
    try { draft = loadJson(sessionStorage, DRAFT_KEY); } catch (e) { draft = null; }
    if (draft && typeof draft === 'object') {
      if (typeof draft.title === 'string') title.value = draft.title.slice(0, TITLE_MAX);
      if (typeof draft.text === 'string') text.value = draft.text;
      if (typeof draft.url === 'string') link.value = draft.url;
      nsfw.box.checked = !!draft.nsfw;
      spoiler.box.checked = !!draft.spoiler;
      replies.box.checked = draft.replies !== false;
      if (draft.tab === 'link' || draft.tab === 'media' || draft.tab === 'text') state.tab = draft.tab;
    } else {
      // A link to this form can carry a title, a link or some text to start from.
      try {
        var asked = new URLSearchParams(location.search);
        if (asked.get('title')) title.value = asked.get('title').slice(0, TITLE_MAX);
        if (asked.get('url')) { link.value = asked.get('url').slice(0, 2000); state.tab = 'link'; }
        else if (asked.get('text')) { text.value = asked.get('text').slice(0, 40000); state.tab = 'text'; }
      } catch (e) { /* start empty */ }
    }
    window.addEventListener('pagehide', function () {
      clearTimeout(draftTimer);
      saveDraft();
    });

    // ---- what the subreddit accepts, and its flairs

    function applyAbout(about, fresh) {
      state.about = about;
      if (about.name) heading.textContent = 'Post to r/' + about.name;
      notice.textContent = '';
      if (about.banned) notice.appendChild(el('div', '', 'You are banned from this subreddit, so Reddit will refuse a post here.'));
      // A subreddit that is all NSFW marks every post that way; start with the box ticked.
      if (about.nsfw && fresh && !draft) nsfw.box.checked = true;
      spoiler.hidden = about.spoilers === false;
      if (spoiler.hidden) spoiler.box.checked = false;
      showTab(state.tab);
      if (state.rulesOpen && state.rulesLoaded) drawRules(state.rules || null);
    }

    function slimAbout(d) {
      return {
        name: /^[A-Za-z0-9_]{2,24}$/.test(d.display_name || '') ? d.display_name : sub,
        type: d.submission_type === 'link' || d.submission_type === 'self' ? d.submission_type : 'any',
        images: d.allow_images !== false,
        videos: d.allow_videos !== false,
        flairs: d.link_flair_enabled !== false,
        spoilers: d.spoilers_enabled !== false,
        nsfw: !!d.over18,
        banned: !!d.user_is_banned,
        note: typeof d.submit_text_html === 'string' ? d.submit_text_html.slice(0, 20000) : ''
      };
    }

    function loadFlairs() {
      return timedFetch('/r/' + sub + '/api/link_flair_v2.json?raw_json=1', { credentials: 'same-origin' }, 15000).then(function (response) {
        if (response.status === 429) noteSlow();
        // A subreddit with no flairs, or none you may use, answers with an error: not a problem.
        if (!response.ok) return [];
        return response.json();
      }).then(function (list) {
        var flairs = [];
        for (var i = 0; list && typeof list.length === 'number' && i < list.length && flairs.length < 200; i++) {
          var f = list[i];
          if (!f || typeof f.id !== 'string' || !f.id) continue;
          var words = typeof f.text === 'string' ? f.text : '';
          var parts = flairFromJson(f.richtext, words);
          if (!parts.length && !words) continue;
          flairs.push({ id: f.id, text: words.slice(0, FLAIR_TEXT_MAX), editable: !!f.text_editable, parts: parts });
        }
        state.flairs = flairs;
        if (draft && draft.flair) {
          for (i = 0; i < flairs.length; i++) {
            if (flairs[i].id === draft.flair) {
              state.flair = flairs[i];
              if (flairs[i].editable && typeof draft.flairText === 'string') flairText.value = draft.flairText.slice(0, FLAIR_TEXT_MAX);
            }
          }
        }
        drawFlairRow();
      }).catch(function () { /* no flair row; Reddit says so if one is required */ });
    }

    function loadMeta() {
      var key = 'about:' + lower;
      return cacheGet(key).then(function (entry) {
        if (entry && entry.v && entry.v.type && Date.now() - entry.t < ABOUT_FRESH_MS) {
          applyAbout(entry.v, true);
          return entry.v;
        }
        return timedFetch('/r/' + sub + '/about.json?raw_json=1', { credentials: 'same-origin' }, 15000).then(function (response) {
          if (response.status === 429) noteSlow();
          if (!response.ok) throw refuse('', response.status);
          return response.json();
        }).then(function (json) {
          if (!json || json.kind !== 't5' || !json.data) throw refuse('', 0);
          var about = slimAbout(json.data);
          cachePut(key, about);
          applyAbout(about, true);
          return about;
        });
      }).catch(function () {
        // Not knowing is no reason to stop you: every tab stays, and Reddit has the last word.
        return null;
      }).then(function (about) {
        if (about && about.flairs === false) return null;
        if (slowedDown()) return null;
        return loadFlairs();
      });
    }

    // ---- posting

    function setBusy(on, label) {
      state.busy = on;
      root.classList.toggle('ember-submit-busy', on);
      post.textContent = on ? (label || 'Posting…') : 'Post';
      var controls = root.querySelectorAll('textarea, input, .ember-tab, .ember-rowbutton, .ember-choose, .ember-chosen-remove, .ember-submit-own');
      for (var i = 0; i < controls.length; i++) {
        if (controls[i] !== rulesRow) controls[i].disabled = on;
      }
      if (!on) {
        progress.hidden = true;
        progress.classList.remove('ember-unknown');
      }
    }

    function showProgress(label, loaded, total) {
      progress.hidden = false;
      var known = total > 0 && loaded >= 0;
      progress.classList.toggle('ember-unknown', !known);
      bar.style.width = known ? Math.min(100, Math.round(loaded / total * 100)) + '%' : '';
      post.textContent = label + (known ? ' ' + Math.min(100, Math.round(loaded / total * 100)) + '%' : '…');
    }

    /** The post is made: forget the draft and go to it. */
    function goToPost(address, fallback) {
      state.posted = true;
      try { sessionStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ }
      // The subreddit's first page as it was kept on the phone does not have the new post.
      cacheDelete('feed:/r/' + sub + '/');
      cacheDelete('feed:/r/' + sub + '/new/');
      tellApp({ t: 'nopull', on: false });
      var to = postTarget(address || '');
      var next = to ? to.path : fallback;
      // Back from the new post should go to the subreddit, not to a spent form and not
      // out of the subreddit altogether: this page's place in the history becomes the
      // subreddit's address, and the post opens after it.
      try {
        history.replaceState(null, '', '/r/' + sub + '/');
        location.assign(next);
      } catch (e) {
        location.replace(next);
      }
    }

    function validate() {
      clearProblems();
      var words = title.value.replace(/\s+/g, ' ').trim();
      if (!words) fieldProblem(titleField, 'Give the post a title.');
      if (state.tab === 'link') {
        var address = link.value.trim();
        var parsed = null;
        try { parsed = new URL(/^[a-z][a-z0-9+.-]*:/i.test(address) ? address : 'https://' + address); } catch (e) { parsed = null; }
        if (!address) fieldProblem(panes.link, 'Paste or type the link.');
        else if (!parsed || !/^https?:$/.test(parsed.protocol) || parsed.hostname.indexOf('.') < 0) {
          fieldProblem(panes.link, 'That does not look like a web address.');
        }
      }
      if (state.tab === 'media' && !state.file) fieldProblem(panes.media, 'Choose a picture or video first.');
      if (state.flair && state.flair.editable && !flairText.value.trim()) fieldProblem(flairField, 'This flair needs some words on it.');
      if (root.querySelector('.ember-field-bad')) {
        scrollToProblem();
        return null;
      }
      var fields = {
        sr: sub, title: words, resubmit: 'true', raw_json: '1', validate_on_submit: 'true',
        sendreplies: replies.box.checked ? 'true' : 'false',
        nsfw: nsfw.box.checked ? 'true' : 'false',
        spoiler: (!spoiler.hidden && spoiler.box.checked) ? 'true' : 'false'
      };
      if (state.flair) {
        fields.flair_id = state.flair.id;
        if (state.flair.editable) fields.flair_text = flairText.value.trim().slice(0, FLAIR_TEXT_MAX);
      }
      if (state.tab === 'text') {
        fields.kind = 'self';
        fields.text = text.value;
      } else if (state.tab === 'link') {
        fields.kind = 'link';
        fields.url = parsed ? parsed.href : link.value.trim();
      }
      return fields;
    }

    function made(answer) {
      return (answer && answer.json && answer.json.data) || {};
    }

    /**
     * Sends the post. If Reddit turns it away because the key it wants with every
     * request has gone stale (a fast page only has the one from the last feed), a
     * fresh key is fetched and the post sent once more. Reddit checks the key before
     * anything else, so a post is never made twice this way.
     */
    function sendPost(fields) {
      var used = modhash();
      return (used ? Promise.resolve() : freshHash()).then(function () {
        return redditAction('submit', fields);
      }).catch(function (error) {
        if (!isLoginProblem(error) || (error && error.status === 401)) throw error;
        return freshHash().then(function (hash) {
          if (hash === used) throw error;          // the key was fine: Reddit means something else
          return redditAction('submit', fields);
        });
      });
    }

    function submitWritten(fields) {
      setBusy(true, 'Posting…');
      sendPost(fields).then(function (answer) {
        var data = made(answer);
        submitNote(fields.kind + ' post accepted');
        toast('Posted.');
        goToPost(data.url, '/r/' + sub + '/new/');
      }).catch(function (error) {
        setBusy(false);
        showRefusal(error);
        submitNote(fields.kind + ' post refused' + (error && error.status ? ' (' + error.status + ')' : ''));
      });
    }

    function submitMedia(fields) {
      var file = state.file;
      var type = state.fileType;
      var isVideo = /^video\//.test(type);
      var name = (file.name || '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80) || (isVideo ? 'video.mp4' : 'picture.jpg');
      setBusy(true, 'Uploading…');
      showProgress('Uploading', 0, file.size);
      var accepted = false;

      // A file that already went up (Reddit then refused the post for another reason)
      // is not sent a second time.
      var sent = (state.sent && state.sent.file === file) ? state.sent : null;
      (sent ? Promise.resolve(sent.url) : uploadFile(file, name, type, function (loaded, total) {
        showProgress('Uploading', loaded, total);
      })).then(function (address) {
        if (!sent) { sent = { file: file, url: address, poster: '' }; state.sent = sent; }
        fields.url = address;
        fields.kind = isVideo ? 'video' : 'image';
        if (!isVideo) return null;
        if (sent.poster) { fields.video_poster_url = sent.poster; return null; }
        showProgress('Preparing', -1, -1);
        return videoPoster(file).then(function (still) {
          if (!still) throw refuse('A still picture could not be made for this video, which Reddit needs. "Use Reddit\'s own form" below can post it instead.', 0);
          return uploadFile(still, 'poster.jpg', 'image/jpeg', null);
        }).then(function (poster) {
          sent.poster = poster;
          fields.video_poster_url = poster;
        });
      }).then(function () {
        showProgress('Posting', -1, -1);
        return sendPost(fields);
      }).then(function (answer) {
        accepted = true;
        var data = made(answer);
        submitNote(fields.kind + ' post accepted');
        if (data.url && postTarget(data.url)) return data.url;
        // Reddit works on the file for a moment and then says where the post is.
        showProgress('Finishing', -1, -1);
        return waitForMedia(data.websocket_url);
      }).then(function (address) {
        toast(address ? 'Posted.' : 'Posted. Reddit is still working on the file; it will appear shortly.');
        goToPost(address, '/r/' + sub + '/new/');
      }).catch(function (error) {
        setBusy(false);
        if (accepted) {
          // Reddit took the post and then could not use the file.
          generalProblem((error && error.forYou) || 'Reddit could not use that file. The post was not made.');
          scrollToProblem();
          return;
        }
        showRefusal(error);
        submitNote(fields.kind ? fields.kind + ' post refused' : 'upload failed');
        if (error && error.noLease) own.classList.add('ember-submit-own-on');
      });
    }

    post.addEventListener('click', function (e) {
      e.preventDefault();
      if (state.busy || state.posted) return;
      var fields = validate();
      if (!fields) return;
      if (state.tab === 'media') submitMedia(fields); else submitWritten(fields);
    });

    own.addEventListener('click', function (e) {
      e.preventDefault();
      if (state.busy) return;
      saveDraft();
      // Reddit's form then offers the way back here (see offerOwnForm).
      try { sessionStorage.setItem(OWN_FORM_KEY + HOME_PATH, '1'); } catch (ignored) { /* no way back is offered */ }
      if (!tellApp({ t: 'noshell', path: HOME_PATH })) toast('Reddit\'s own form could not be opened.');
    });

    // ---- start

    tidyTitle();
    showTab(state.tab);
    drawFlairRow();
    if (!modhash()) {
      // Nothing is known about your login on this page yet: find out, quietly.
      freshHash().catch(function (error) {
        if (error && error.status === 401) {
          notice.appendChild(el('div', '', 'You are logged out. Log in from the menu (Profile) before posting.'));
        }
      });
    }
    loadMeta().then(function () {
      tellApp({ t: 'timing', text: 'new post form for r/' + sub + ' ready ' + Math.round(performance.now()) + ' ms after the tap' });
    });
    tellApp({ t: 'fed', ok: true, status: 0 });
    tellShown();
  }

  // A list to choose from that slides up from the bottom (the flairs). Back closes it.
  var sheetNow = null;

  /** `fill` puts the choices in. `onGone`, if given, runs when the sheet has left the page, however it was closed. */
  function openSheet(titleText, fill, onGone) {
    if (sheetNow) return;
    var back = el('div', 'ember-sheet-back');
    var sheet = el('div', 'ember-sheet');
    var head = el('div', 'ember-sheet-head');
    head.appendChild(el('span', 'ember-sheet-title', titleText));
    var shut = el('button', 'ember-sheet-close', 'Close');
    shut.type = 'button';
    head.appendChild(shut);
    var list = el('div', 'ember-sheet-list');
    sheet.appendChild(head);
    sheet.appendChild(list);
    back.appendChild(sheet);

    var pushed = false;
    function remove() {
      if (sheetNow !== entry) return;
      sheetNow = null;
      back.remove();
      doc.documentElement.classList.remove('ember-sheet-open');
      if (onGone) onGone();
    }
    function close() {
      // Closing steps back through the history entry made on opening, which is what
      // removes the sheet (see the "popstate" listener below).
      if (pushed) {
        // Once only: a second tap before the first has taken effect must not go back twice.
        pushed = false;
        try { history.back(); return; } catch (e) { /* fall through */ }
      }
      remove();
    }
    var entry = { remove: remove };
    sheetNow = entry;
    try {
      history.pushState({ ember: 'sheet' }, '');
      pushed = true;
    } catch (e) { pushed = false; }

    shut.addEventListener('click', function (e) { e.preventDefault(); close(); });
    back.addEventListener('click', function (e) { if (e.target === back) close(); });
    fill(list, close);
    doc.body.appendChild(back);
    doc.documentElement.classList.add('ember-sheet-open');
  }

  window.addEventListener('popstate', function () {
    if (sheetNow) sheetNow.remove();
  });

  /**
   * Reddit's own post form, where that is what is showing (Fast loading is off,
   * or you chose "Use Reddit's own form"): a slim bar offers the way back to
   * Ember's form.
   */
  function offerOwnForm() {
    if (isShell || !SUBMIT_PATH.test(HOME_PATH) || !doc.body || doc.getElementById('ember-own-form')) return;
    if (!window.EmberNative) return;
    // Only where you came from Ember's form. (With Fast loading switched off there is none to go back to.)
    try { if (sessionStorage.getItem(OWN_FORM_KEY + HOME_PATH) !== '1') return; } catch (e) { return; }
    var bar = el('button', 'ember-own-form', 'Use Ember\'s form');
    bar.id = 'ember-own-form';
    bar.type = 'button';
    bar.addEventListener('click', function (e) {
      e.preventDefault();
      try { sessionStorage.removeItem(OWN_FORM_KEY + HOME_PATH); } catch (ignored) { /* ignore */ }
      tellApp({ t: 'useshell', path: HOME_PATH });
    });
    var content = doc.querySelector('body > .content') || doc.body;
    content.insertBefore(bar, content.firstChild);
  }

  // ------------------------------------------- the two tabs at the foot

  // Two small tabs in the bottom corners, see-through, with no bar between them: the page
  // runs down to the phone's own buttons. They are always there and nothing in them or
  // beside them moves or changes while you scroll:
  //
  //   thumbnails right     [ switch ]                      [ back to top ]
  //   thumbnails left      [ back to top ]                      [ switch ]
  //
  // "Back to top" takes you to the top of a feed, a post or any other page. (The app's
  // title bar uses the same toTop() when the feed's name is tapped.) For the switch see
  // "the thumbnails' side".
  //
  // So that no tab ever lies over a vote, Save, Share or Reply, every row of buttons
  // stands clear of the edge that has a tab, from the moment it is drawn: see "the rows
  // keep clear of the tabs" in ember.css, which goes by the classes of markTabs().
  //
  // The tabs are only away where the bottom of the screen belongs to something else: a
  // form, the keyboard, a comment you are writing, a list that has slid up.

  var footBar = null;
  var footShown = false;
  var topButton = null;
  var topQueued = false;
  var topEditors = doc.getElementsByClassName('ember-editor');   // live lists: always up to date
  var topSheets = doc.getElementsByClassName('ember-sheet');

  /** Pages where the bottom of the screen belongs to a form (a Save bar, a Post button). */
  function footAllowed() {
    return !/^\/(prefs|submit|login|register)(\/|$)/.test(HOME_PATH) && !SUBMIT_PATH.test(HOME_PATH);
  }

  /** Says on the page which edges have a tab: both where posts are listed, else only the thumbnails' side. */
  function markTabs() {
    var root = doc.documentElement;
    if (!root || !footAllowed()) return;
    root.classList.add('ember-edge');
    root.classList.toggle('ember-edge-two', isFeedPage());
  }

  /** How far down you are, in whatever is scrolling: the post in front, or the page. */
  function scrolledBy() {
    var front = frontPost();
    return front ? front.el.scrollTop : window.scrollY;
  }

  /**
   * Goes to the top of whatever is on screen. Answers 'top' when it was there
   * already (the app then refreshes instead) and 'moved' when it has set off.
   */
  function toTop() {
    var front = frontPost();
    var from = scrolledBy();
    if (from <= 2) return 'top';
    var target = front ? front.el : window;
    var screen = window.innerHeight || 800;
    try {
      // From very far down, most of the way is skipped, so the glide stays short.
      if (from > screen * 4) target.scrollTo(0, screen * 3);
      target.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      target.scrollTo(0, 0);
    }
    return 'moved';
  }

  /**
   * Is the foot of the screen taken: are you typing, is a comment box open (its
   * buttons sit in a corner too), or has a list slid up over the page?
   */
  function footTaken() {
    var active = doc.activeElement;
    return !!(active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) || topEditors.length > 0 || topSheets.length > 0;
  }

  function makeFootBar() {
    footBar = el('div', '');
    footBar.id = 'ember-foot';
    topButton = el('button', '');
    topButton.id = 'ember-totop';
    topButton.type = 'button';
    topButton.setAttribute('aria-label', 'Back to top');
    topButton.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      once(topButton, 'ember-flying', 1500);
      toTop();
    });
    topButton.appendChild(el('span', 'ember-corner')).appendChild(el('span', 'ember-top-sign'));
    // (Between the two tabs there is only the page: the holder itself takes no touches.)
    makeSideTab();
    footBar.appendChild(sideTab);
    footBar.appendChild(topButton);
    doc.body.appendChild(footBar);
  }

  function updateFoot() {
    topQueued = false;
    if (!doc.body || !footAllowed()) return;
    if (!footBar) makeFootBar();
    var show = !footTaken();
    if (show !== footShown) {
      footShown = show;
      footBar.classList.toggle('ember-show', show);
      doc.documentElement.classList.toggle('ember-foot-on', show);
      // (The room for it at the end of a page stays: the page must not get shorter under you.)
      doc.documentElement.classList.add('ember-foot-room');
    }
    updateSide();
  }

  function footSoon() {
    if (topQueued) return;
    topQueued = true;
    requestAnimationFrame(updateFoot);
  }

  // A finger is wide, so the phone gives a touch that comes down next to a button to that
  // button, unless it is on something that can be tapped itself. A card as a whole is no
  // such thing to the phone: without this, a tap on a thumbnail right beside a tab would
  // go to "back to top". So here the place the finger is really on decides. Where that is
  // not on the tab, the tap is handed to what is there.
  var fingerAt = null;             // where the last finger came down: { x, y, when }
  window.addEventListener('touchstart', function (e) {
    fingerAt = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, when: Date.now() } : null;
  }, { passive: true, capture: true });

  /** Is a touch at this place, which the phone gave to `target` in a tab, really beside that tab? */
  function besideTab(target, x, y) {
    var tab = target.closest('#ember-totop, #ember-side');
    if (!tab) return false;
    var box = tab.getBoundingClientRect();
    return x < box.left || x > box.right || y < box.top || y > box.bottom;
  }

  /** What the finger of a touch that has just begun is really on. */
  function fingerOn(event) {
    var at = event.touches[0];
    if (!footBar || !footBar.contains(event.target) || !besideTab(event.target, at.clientX, at.clientY)) return event.target;
    return doc.elementFromPoint(at.clientX, at.clientY) || event.target;
  }

  window.addEventListener('click', function (e) {
    var at = fingerAt;
    if (!at || !footBar || !footBar.contains(e.target) || Date.now() - at.when > 1500 || !besideTab(e.target, at.x, at.y)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    var there = doc.elementFromPoint(at.x, at.y);
    if (there && !footBar.contains(there)) there.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: at.x, clientY: at.y }));
  }, true);

  window.addEventListener('scroll', footSoon, { passive: true });
  window.addEventListener('resize', footSoon, { passive: true });
  doc.addEventListener('focusin', footSoon, true);
  doc.addEventListener('focusout', footSoon, true);

  // ------------------------------------------------------ the thumbnails' side

  // For one-handed use the thumbnails can be on the left of every post as well as on
  // the right, so that they are under the thumb of whichever hand holds the phone. A
  // tab in the corner across from "back to top" switches them over. So what
  // you use most is always near the thumb, and the switch itself is not. It also takes a
  // short hold: the button fills up with the accent colour from the edge of the screen,
  // and when it is full the sides switch, with one small buzz. A quick tap only says so,
  // and a finger that moves, or a second one, was after something else.
  //
  // The button is there wherever posts are listed (feeds, subreddits, search, profiles),
  // from the moment there are posts, and not inside a post. The app keeps the choice and
  // tells every page (options.left); nothing is drawn or loaded again. The stylesheet does
  // the rest: see "thumbnails on the left" in ember.css.
  var SIDE_HOLD_MS = 350;
  var SIDE_HINT_MS = 1800;
  var SIDE_MOVE = 10;              // pixels a holding finger may drift
  var sideTab = null;
  var sideShown = false;
  var sideHasCards = false;
  var sideHold = null;             // the finger on the button: { x, y, timer, done }
  var sideTouchAt = 0;
  var sideTouched = false;         // is the finger that is down really on the button?
  var sideHint = null;
  var sideHintTimer = 0;

  /** Two drawings in one: the picture, and an arrow to where the pictures will go. */
  function sideSign() {
    var sign = el('span', 'ember-side-sign');
    sign.setAttribute('aria-hidden', 'true');
    return sign;
  }

  function nameSideTab() {
    sideTab.setAttribute('aria-label', 'Thumbnails are on the ' + (options.left ? 'left' : 'right') + '. Hold to move them to the ' + (options.left ? 'right' : 'left'));
  }

  function makeSideTab() {
    sideTab = el('button', '');
    sideTab.id = 'ember-side';
    sideTab.type = 'button';
    var face = sideTab.appendChild(el('span', 'ember-corner'));
    face.appendChild(sideSign());
    var fill = face.appendChild(el('span', 'ember-side-fill'));
    fill.appendChild(sideSign());
    nameSideTab();
    sideTab.addEventListener('touchstart', function (e) {
      sideTouched = !besideTab(sideTab, e.touches[0].clientX, e.touches[0].clientY);
      if (!sideTouched) return;    // (the finger is on a post beside the tab: see fingerOn)
      sideTouchAt = Date.now();
      if (sideHold || e.touches.length !== 1) { dropSideHold(); return; }
      hideSideHint();
      sideHold = { x: e.touches[0].clientX, y: e.touches[0].clientY, done: false, timer: setTimeout(sideHeld, SIDE_HOLD_MS) };
      sideTab.classList.add('ember-holding');
    }, { passive: true });
    sideTab.addEventListener('touchmove', function (e) {
      if (!sideHold || sideHold.done) return;
      var at = e.touches[0];
      if (e.touches.length !== 1 || Math.abs(at.clientX - sideHold.x) > SIDE_MOVE || Math.abs(at.clientY - sideHold.y) > SIDE_MOVE) dropSideHold();
    }, { passive: true });
    sideTab.addEventListener('touchend', function (e) {
      if (!sideTouched) return;
      sideTouchAt = Date.now();
      // (Lifting the finger is never a tap on what has just come to lie under it.)
      if (e.cancelable) e.preventDefault();
      var tapped = sideHold && !sideHold.done;
      dropSideHold();
      if (tapped) showSideHint();
    }, { passive: false });
    sideTab.addEventListener('touchcancel', function () { sideTouchAt = Date.now(); dropSideHold(); }, { passive: true });
    sideTab.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    // A click with no finger behind it: a screen reader's, or a keyboard's. It is meant.
    sideTab.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (Date.now() - sideTouchAt > 1000) switchSides();
    });
  }
  // (A second finger comes down somewhere else, so the button itself does not hear of it.)
  doc.addEventListener('touchstart', function (e) { if (sideHold && !sideHold.done && e.touches.length > 1) dropSideHold(); }, { passive: true, capture: true });

  function dropSideHold() {
    if (sideHold) clearTimeout(sideHold.timer);
    sideHold = null;
    if (sideTab) sideTab.classList.remove('ember-holding');
  }

  function sideHeld() {
    if (!sideHold || !sideShown) return;
    sideHold.done = true;
    quietUntil = Infinity;         // (until the finger is up: see "press and hold a post")
    swipe = null;
    sideTab.classList.remove('ember-holding');
    if (switchSides()) tellApp({ t: 'held' });
  }

  function switchSides() {
    var left = !options.left;
    if (!tellApp({ t: 'thumbs', left: left })) {
      toast('Ember could not switch sides.');
      return false;
    }
    options.left = left;
    showSide();
    return true;
  }

  function showSideHint() {
    if (!sideHint) {
      sideHint = el('div', '', 'Hold to switch sides');
      sideHint.id = 'ember-side-hint';
      sideHint.setAttribute('role', 'status');
      doc.body.appendChild(sideHint);
      void sideHint.offsetWidth;
    }
    sideHint.classList.add('ember-show');
    clearTimeout(sideHintTimer);
    sideHintTimer = setTimeout(hideSideHint, SIDE_HINT_MS);
  }
  function hideSideHint() {
    clearTimeout(sideHintTimer);
    if (sideHint) sideHint.classList.remove('ember-show');
  }

  /** Is this a page that lists posts, with the list itself on screen? */
  function sideAllowed() {
    if (!isFeedPage() || frontPost()) return false;
    if (!sideHasCards) sideHasCards = !!doc.querySelector('.ember-feed-card');
    return sideHasCards;
  }

  function updateSide() {
    var show = footShown && sideAllowed();
    nameSideTab();
    if (show === sideShown) return;
    sideShown = show;
    if (!show) { dropSideHold(); hideSideHint(); }
    sideTab.classList.toggle('ember-show', show);
  }

  // ------------------------------------------- sideways swipes for the panels

  /** Is `node` inside something that itself scrolls sideways (sort tabs, code, tables)? */
  function scrollsSideways(node) {
    for (var n = node; n && n !== doc.body && n.nodeType === 1; n = n.parentNode) {
      if (n.scrollWidth > n.clientWidth + 4) {
        var how = getComputedStyle(n).overflowX;
        if (how === 'auto' || how === 'scroll') {
          // A comment's or post's whole text is too wide for the screen. From the
          // next touch on, the browser scrolls it sideways (see ember.css).
          if (n.classList.contains('ember-c-body') || n.classList.contains('ember-body')) n.classList.add('ember-wide');
          return true;
        }
      }
    }
    return false;
  }

  // Is there a page to go back to behind this one? Only the app knows (it keeps the
  // trail of pages), and it says so each time the trail changes. Until it has, the
  // answer is taken to be no.
  var pageCanGoBack = window.__emberCanGoBack === true;
  function setBack(can) {
    pageCanGoBack = can === true;
    return true;
  }

  // The sideways swipes:
  //
  //   to the right, where there is something to go back to     goes back
  //   to the right, starting on the left half, anywhere else   opens the menu
  //   to the left, starting at the right edge                  opens the subreddit panel
  //
  // "Something to go back to" is a post open over the feed, or a page reached from
  // another page (a profile opened from a comment). There a swipe to the right
  // goes back wherever on the screen it starts, the left side included, and never
  // pulls the menu out; the menu button in the title bar still opens it. Once you
  // are back on a page with nothing behind it (a feed chosen in the menu) the next
  // swipe to the right, from the left half of the screen, opens the menu as before.
  // Where going back is held off (a reply with words in it, a form that is not
  // saved) the left half opens the menu, as on a feed.
  //
  // None of them happens when the finger starts on something that itself scrolls
  // sideways (the sort tabs, a wide table or a block of code in a comment), and a
  // swipe has to be clearly sideways, so scrolling up and down never sets one off.
  //
  // Going back is drawn as it happens. A post open over the feed follows the
  // finger off to the right, here, with the feed itself underneath; let go less
  // than a third of the way across and it springs back. A page of its own is slid
  // by the app (see BackSwipe.kt), which this page tells the moment the swipe is
  // recognised.
  var unsavedOnForm;          // set by the new post form: is there something a swipe back would lose?
  var swipe = null;
  var slide = null;       // a post being dragged away: { view, x0, x, t, speed, width }
  var SLIDE_BACK_MS = 260;     // the longest a let-go post takes to finish its way
  var SLIDE_MIN_MS = 110;      // and the shortest, after a quick flick

  // The post is moved once per frame the screen draws, however many times the
  // finger reports in between: moving it more often than it can be drawn is what
  // makes a quick drag look uneven.
  var slideWant = null;
  var slideFrame = 0;
  function slidePlace(view, x) {
    view.el.style.transform = x > 0 ? 'translate3d(' + Math.round(x) + 'px,0,0)' : '';
  }
  function slideTo(view, x) {
    slideWant = { view: view, x: x };
    if (slideFrame) return;
    slideFrame = requestAnimationFrame(function () {
      slideFrame = 0;
      var want = slideWant;
      slideWant = null;
      if (want && slide && slide.view === want.view) slidePlace(want.view, want.x);
    });
  }
  function slideSettle() {
    if (slideFrame) cancelAnimationFrame(slideFrame);
    slideFrame = 0;
    slideWant = null;
  }

  /** Lets go of a post that was being dragged: all the way out (and back a step), or home again. */
  function endSlide(away) {
    var now = slide;
    slide = null;
    if (!now) return;
    var view = now.view;
    var node = view.el;
    var done = false;
    function home() {
      if (slide && slide.view === view) return;             // it is being dragged again
      node.classList.remove('ember-sliding');
      node.style.transition = '';
      node.style.transform = '';
    }
    function finish() {
      if (done) return;
      done = true;
      node.removeEventListener('transitionend', finish);
      if (slide && slide.view === view) return;             // caught again before it got there
      if (away && view === frontPost()) {
        // Still off to the right when Back takes it off the page, so nothing jumps.
        // Should Back not take it after all, it comes home rather than stay out of sight.
        try {
          history.back();
          setTimeout(function () { if (node.isConnected) home(); }, 500);
          return;
        } catch (e) { /* it comes home */ }
      }
      // Sprung back, or something else was opened over it while it was sliding away.
      home();
    }
    var from = Math.max(0, now.x - now.x0);
    var to = away ? now.width : 0;
    // Put where the finger left it (a move may still have been waiting for its frame).
    slideSettle();
    slidePlace(view, from);
    if (Math.abs(to - from) < 2) { finish(); return; }
    // It carries on at the speed the finger gave it and then eases to a stop, so
    // there is no jolt at the moment of letting go: a quick flick finishes quickly,
    // a slow drag takes a little longer.
    var distance = Math.abs(to - from);
    var speed = Math.abs(now.speed || 0);                     // pixels a millisecond
    if ((to > from) !== ((now.speed || 0) > 0)) speed = 0;    // let go while moving the other way
    var time = Math.round(Math.max(SLIDE_MIN_MS, Math.min(SLIDE_BACK_MS, distance / Math.max(speed, 0.4) * 1.8)));
    // The curve's first slope is the speed it sets off at.
    var lift = Math.max(0.05, Math.min(0.9, speed * time / distance * 0.25));
    node.style.transition = 'transform ' + time + 'ms cubic-bezier(0.25, ' + lift.toFixed(3) + ', 0.3, 1)';
    node.addEventListener('transitionend', finish);
    setTimeout(finish, time + 80);
    // (Read once, so the browser starts the movement from where the finger left it.)
    void node.offsetWidth;
    node.style.transform = 'translate3d(' + to + 'px,0,0)';
  }

  /** May a swipe go back from here right now? Answers 'post', 'page' or ''. */
  function backKind() {
    var root = doc.documentElement;
    // Not with a list to choose from open over the page.
    if (root.classList.contains('ember-sheet-open')) return '';
    // Not while it would throw away something you have not saved or sent: a reply
    // you are writing, changed preferences, a file chosen for a new post. (The Back
    // button still goes back; a swipe is too easy to make by accident.)
    if (unsavedHere()) return '';
    if (frontPost()) return 'post';
    return pageCanGoBack ? 'page' : '';
  }

  function unsavedHere() {
    try {
      if (prefsDirty) return true;
      if (unsavedOnForm && unsavedOnForm()) return true;
      var front = frontPost();
      var boxes = (front ? front.el : doc).querySelectorAll('.ember-editor textarea');
      for (var i = 0; i < boxes.length; i++) if (boxes[i].value.trim()) return true;
    } catch (e) { /* then nothing is known to be unsaved */ }
    return false;
  }

  doc.addEventListener('touchstart', function (event) {
    swipe = null;
    lastTouchAt = Date.now();
    if (slide) { endSlide(false); return; }                 // a second finger: the post goes home
    if (event.touches.length !== 1) return;
    var target = event.target;
    if (!target || !target.closest) return;
    if (window.visualViewport && window.visualViewport.scale > 1.05) return;   // zoomed in
    // Not from the box you are typing in (a sideways drag there moves the cursor or
    // selects words), and never from a slider. A box you are not typing in, a tick
    // box or a button is as good a place to start as any.
    var field = target.closest('textarea, input');
    if (field && (field === doc.activeElement || field.type === 'range')) return;
    if (scrollsSideways(target)) return;
    var touch = event.touches[0];
    var width = window.innerWidth;
    var back = backKind();
    // With nothing to go back to, a swipe to the right from anywhere pulls the menu out.
    var menu = !back;
    var panel = touch.clientX >= width - 28;
    if (!menu && !panel && !back) return;
    swipe = { x: touch.clientX, y: touch.clientY, t: event.timeStamp || Date.now(), menu: menu, panel: panel, back: menu ? '' : back };
    followTouch(target);
  }, { passive: true, capture: true });

  // A touch belongs to what the finger came down on. If that is taken off the page
  // in the middle of the touch (a post's comments arriving and being redrawn), the
  // rest of the touch never reaches the document, so the swipe also listens on the
  // thing itself. An event heard both ways is handled once.
  function followTouch(node) {
    function off() {
      node.removeEventListener('touchmove', onSwipeMove);
      node.removeEventListener('touchend', end);
      node.removeEventListener('touchcancel', cancel);
    }
    function end(event) { off(); onSwipeEnd(event); }
    function cancel(event) { off(); onSwipeCancel(event); }
    node.addEventListener('touchmove', onSwipeMove, { passive: true });
    node.addEventListener('touchend', end, { passive: true });
    node.addEventListener('touchcancel', cancel, { passive: true });
  }
  function seenBefore(event) {
    if (event.__emberSwipe) return true;
    try { event.__emberSwipe = true; } catch (e) { /* handled twice at worst */ }
    return false;
  }

  function onSwipeMove(event) {
    if (seenBefore(event)) return;
    if (slide) {
      // The post follows the finger. It cannot be pulled to the left of where it sits.
      if (event.touches.length !== 1) { endSlide(false); return; }
      var at = event.touches[0].clientX;
      var when = event.timeStamp || Date.now();
      if (when > slide.t) slide.speed = 0.6 * slide.speed + 0.4 * ((at - slide.x) / (when - slide.t));
      slide.x = at;
      slide.t = when;
      slideTo(slide.view, at - slide.x0);
      return;
    }
    if (!swipe) return;
    if (event.touches.length !== 1) { swipe = null; return; }
    var dx = event.touches[0].clientX - swipe.x;
    var dy = Math.abs(event.touches[0].clientY - swipe.y);
    if (dy > 14 && dy > Math.abs(dx) / 2) { swipe = null; return; }      // up or down
    // A post slides from the first clear sideways movement, so it is under the
    // finger from the start; the panels and a whole page wait a little longer.
    var front = swipe.back === 'post' ? frontPost() : null;
    if (front && dx >= 12 && dx >= dy * 2) {
      // Measured from where the finger came down, so a quick flick that arrives as
      // one single movement still counts for its whole length and speed.
      var x = event.touches[0].clientX;
      var at0 = event.timeStamp || Date.now();
      slide = { view: front, x0: swipe.x, x: x, t: at0, speed: dx / Math.max(16, at0 - swipe.t), width: window.innerWidth };
      front.el.style.transition = 'none';
      front.el.classList.add('ember-sliding');
      slideTo(front, x - swipe.x);
      swipe = null;
      return;
    }
    if (Math.abs(dx) < 28 || Math.abs(dx) < dy * 2) return;              // not yet clear
    if (dx > 0 && swipe.menu) tellApp({ t: 'menu' });
    else if (dx > 0 && swipe.back === 'page') tellApp({ t: 'back' });
    else if (dx < 0 && swipe.panel) tellApp({ t: 'panel' });
    swipe = null;
  }
  doc.addEventListener('touchmove', onSwipeMove, { passive: true, capture: true });

  function onSwipeEnd(event) {
    if (seenBefore(event)) return;
    swipe = null;
    if (!slide) return;
    // A finger that stopped and rested before lifting is not flicking any more.
    var rested = (event.timeStamp || Date.now()) - slide.t > 90;
    var speed = rested ? 0 : slide.speed;
    // Far enough across, or flicked to the right: back. Otherwise it springs home.
    var moved = slide.x - slide.x0;
    endSlide((moved > slide.width / 3 && speed > -0.3) || (speed > 0.5 && moved > 24));
  }
  function onSwipeCancel(event) {
    if (seenBefore(event)) return;
    swipe = null;
    if (slide) endSlide(false);
  }
  doc.addEventListener('touchend', onSwipeEnd, { passive: true, capture: true });
  doc.addEventListener('touchcancel', onSwipeCancel, { passive: true, capture: true });

  // A post that Back takes away in the middle of being dragged is simply let go of.
  window.addEventListener('popstate', function () { slide = null; });

  // While the page is zoomed in, a sideways drag has to move the zoomed page about,
  // so the rule in the stylesheet that keeps sideways drags for the swipe is lifted.
  function noteZoom() {
    var zoomed = !!(window.visualViewport && window.visualViewport.scale > 1.05);
    if (doc.documentElement) doc.documentElement.classList.toggle('ember-zoomed', zoomed);
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', noteZoom);
    window.visualViewport.addEventListener('scroll', noteZoom);
  }

  // ------------------------------------------------ the subreddit you are in

  // What the panel on the right shows about a subreddit comes from three places.
  // Each is kept on this page once known (sideFacts), by the subreddit's name:
  //
  //   column  what Reddit put in this page's own (hidden) side column: the long
  //           sidebar text, and sometimes the numbers. Read at once, for free
  //           (reportSide), on a subreddit's own feed.
  //   about   Reddit's details for the subreddit (/r/name/about.json): its title,
  //           icon, numbers, when it was made, whether it is NSFW, and both of its
  //           descriptions. One request, made only when you open the panel (sideAsk),
  //           kept on the phone for a day.
  //   rules   its rules (/r/name/about/rules.json). One request, made only when you
  //           open the panel's "Rules" section (rulesAsk), kept on the phone for a day.
  //
  // Whenever one of them arrives the app is sent the note "side", which carries
  // the facts the app shows itself (name, title, icon, numbers, the Subscribe
  // button) and, in `html`, the rest of the panel ready to show: the description,
  // the Rules section and the links (sidePanelHtml). Everything in it that came
  // from Reddit has been through cleanHtml first.

  var SIDE_MAX_AGE = 24 * 60 * 60 * 1000;
  var SIDE_NAME = /^[A-Za-z0-9_]{2,24}$/;
  var SIDE_TEXT_MAX = 150000;
  var SIDE_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var lastSide = null;
  var sideFacts = {};
  var sideAsking = {};
  var rulesAsking = {};

  // How the panel's words are laid out. The panel is a small page of its own in the
  // app; the app gives it the theme's colours as the same variables ember.css uses
  // (--text, --muted, --line...), so this works in every theme, light ones included.
  // The two folding sections open and shut by a mark the app puts on the page's body
  // (ember-more-open, ember-rules-open): the panel's page runs no scripts.
  var SIDE_CSS =
    '.ember-side-words{margin:0 0 4px}' +
    '.ember-side-plain{white-space:pre-line}' +
    '.ember-side-quiet{color:var(--muted)}' +
    '.ember-side-fold{display:flex;align-items:center;gap:10px;min-height:46px;color:var(--text);font-weight:600;' +
      'border-top:1px solid var(--line);-webkit-tap-highlight-color:transparent}' +
    '.ember-side-fold-more{border-top:0;min-height:40px;color:var(--link);font-weight:500}' +
    '.ember-side-fold>span:first-child{flex:1}' +
    '.ember-side-fold-more>span{flex:0 0 auto!important}' +
    // The arrow points sideways at a shut section and down at an open one, like the menu's.
    '.ember-side-chev{display:inline-block;width:7px;height:7px;margin:0 8px 3px 4px;border-right:2px solid var(--muted);' +
      'border-bottom:2px solid var(--muted);transform:rotate(-45deg)}' +
    'body.ember-more-open .ember-side-fold-more .ember-side-chev,' +
      'body.ember-rules-open .ember-side-fold-rules .ember-side-chev{transform:rotate(45deg);margin-bottom:6px}' +
    '.ember-side-more,.ember-side-rules{display:none}' +
    'body.ember-more-open .ember-side-more,body.ember-rules-open .ember-side-rules{display:block}' +
    '.ember-side-open-word{display:none}' +
    'body.ember-more-open .ember-side-open-word{display:inline}' +
    'body.ember-more-open .ember-side-shut-word{display:none}' +
    '.ember-side-rules{padding:0 0 8px}' +
    '.ember-side-rule-list{list-style:none;margin:0;padding:0;counter-reset:ember-rule}' +
    '.ember-side-rule-list>li{counter-increment:ember-rule;position:relative;padding:8px 0 10px 26px;border-top:1px solid var(--line)}' +
    '.ember-side-rule-list>li:first-child{border-top:0}' +
    '.ember-side-rule-list>li::before{content:counter(ember-rule);position:absolute;left:0;top:8px;color:var(--muted);font-weight:600}' +
    '.ember-side-rule-name{font-weight:600}' +
    '.ember-side-rule-kind{margin-left:8px;font-weight:400;font-size:12px;color:var(--muted);white-space:nowrap}' +
    '.ember-side-rule-text{margin-top:4px}' +
    '.ember-side-rule-text p:last-child{margin-bottom:0}' +
    '.ember-side-retry{display:inline-block;margin:0 0 6px;padding:9px 16px;border-radius:18px;background:var(--raised);' +
      'color:var(--text);font-weight:500}' +
    '.ember-side-links{border-top:1px solid var(--line);padding-top:4px}' +
    '.ember-side-links a{display:flex;align-items:center;min-height:44px;color:var(--link)}';

  /** What is known about one subreddit on this page. */
  function factsFor(sub) {
    var lower = sub.toLowerCase();
    var facts = sideFacts[lower];
    if (!facts) facts = sideFacts[lower] = { sub: sub, column: null, about: null, rules: null, failed: '' };
    // A panel that came back with a saved feed carries what the side column said
    // then; it is taken up, so that nothing it showed is lost when more arrives.
    if (!facts.column && lastSide && typeof lastSide.sub === 'string' && lastSide.sub.toLowerCase() === lower && !lastSide.partial) {
      facts.column = columnFromNote(lastSide);
    }
    return facts;
  }

  /** The side column's facts, read back from a note made earlier (perhaps by an older Ember). */
  function columnFromNote(note) {
    var page = new DOMParser().parseFromString('<div>' + (typeof note.html === 'string' ? note.html : '') + '</div>', 'text/html');
    var root = page.body.firstElementChild;
    var words = '';
    if (root && root.querySelector('.ember-side-words')) {
      var long = root.querySelector('.ember-side-long');
      words = long ? long.innerHTML : '';
    } else if (root) {
      words = root.innerHTML;             // a note from before the panel had sections: all of it is the text
    }
    return {
      subscribed: typeof note.subscribed === 'boolean' ? note.subscribed : null,
      members: typeof note.members === 'string' ? note.members : '',
      online: typeof note.online === 'string' ? note.online : '',
      longHtml: words
    };
  }

  /**
   * Passes the app what Reddit put in this page's (hidden) side column: the
   * subreddit's sidebar text, its numbers when they are there, and whether you have
   * joined. Nothing is loaded for this. The rest is asked for when you open the
   * panel (the note says `about: false` until then).
   */
  function reportSide(page) {
    var match = /^\/r\/([A-Za-z0-9_]{2,24})(\/|$)/.exec(HOME_PATH);
    if (!match || /^(all|popular|mod|friends)$/i.test(match[1])) return;
    var box = page.querySelector('.side .titlebox');
    if (!box) return;
    var active = page.querySelector('.side .subscribe-button .option.active');
    var words = box.querySelector('.usertext-body .md');
    var members = box.querySelector('.subscribers .number');
    var online = box.querySelector('.users-online .number');
    var facts = factsFor(match[1]);
    facts.column = {
      subscribed: active ? active.classList.contains('remove') : null,
      members: members ? members.textContent.trim().slice(0, 20) : '',
      online: online ? online.textContent.trim().slice(0, 20) : '',
      longHtml: words ? words.innerHTML.slice(0, SIDE_TEXT_MAX) : ''
    };
    lastSide = sideNote(facts);
    tellApp(lastSide);
  }

  function subOfView(view) {
    var name = view.info && view.info.subreddit;
    if (!name) {
      var match = /^\/r\/([A-Za-z0-9_]{2,24})\//.exec(view.target.path);
      name = match ? match[1] : '';
    }
    return (SIDE_NAME.test(name) && !/^(all|popular|mod|friends)$/i.test(name)) ? name : '';
  }

  /**
   * Tells the app about the subreddit of the post on screen. Nothing is loaded.
   * A post opened from r/all or Home belongs to a subreddit whose side column this
   * page never received: then the note says only its name (`partial`), so the panel
   * exists, and the rest is asked for the first time you open the panel there.
   */
  function tellSideFor(view) {
    var sub = subOfView(view);
    if (!sub) return;
    var lower = sub.toLowerCase();
    if (lastSide && lastSide.sub.toLowerCase() === lower) { tellApp(lastSide); return; }
    tellApp(sideNote(factsFor(sub)));
  }

  /** Sends the app the panel as it now stands, and keeps it as this page's own panel if it is. */
  function sendSide(facts) {
    var note = sideNote(facts);
    if (lastSide && lastSide.sub.toLowerCase() === facts.sub.toLowerCase()) lastSide = note;
    tellApp(note);
    return note;
  }

  /** The note "side" for the app. Anything Reddit did not give is left empty, never guessed. */
  function sideNote(facts) {
    var about = facts.about;
    var column = facts.column;
    var subscribed = null;
    if (about && typeof about.subscribed === 'boolean') subscribed = about.subscribed;
    else if (column && typeof column.subscribed === 'boolean') subscribed = column.subscribed;
    return {
      t: 'side',
      sub: (about && about.name) || facts.sub,
      // Only the name is known: the app shows "Loading…" and asks for the rest.
      partial: !about && !column,
      // Reddit's details are in. Until they are, the app asks for them once you open the panel.
      about: !!about,
      subscribed: subscribed,
      loggedIn: !!modhash(),
      title: about ? about.title : '',
      icon: about ? about.icon : '',
      members: (about && about.members) || (column ? column.members : ''),
      online: (about && about.online) || (column ? column.online : ''),
      created: about ? about.created : '',
      nsfw: !!(about && about.nsfw),
      rules: facts.rules ? facts.rules.state : '',
      html: sidePanelHtml(facts)
    };
  }

  /** Reddit's HTML made safe, as text, or '' when it says nothing at all. */
  function sideClean(html, plain) {
    var holder = doc.createElement('div');
    if (typeof html === 'string' && html) {
      holder.appendChild(cleanHtml(html));
    } else if (typeof plain === 'string' && plain.trim()) {
      holder.appendChild(el('p', 'ember-side-plain', plain.trim()));
    }
    if (!holder.textContent.trim() && !holder.querySelector('img')) return '';
    var out = holder.innerHTML;
    return out.length > SIDE_TEXT_MAX ? out.slice(0, SIDE_TEXT_MAX) : out;
  }

  function sideWords(html) {
    var page = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
    return page.body.textContent.replace(/\s+/g, ' ').trim().toLowerCase();
  }

  /**
   * The panel below the Subscribe button, as HTML: the short description with the
   * full sidebar text folded under "More" (or whichever of the two there is, as it
   * is), then the Rules section, then the links. Every word from Reddit in it has
   * been through cleanHtml; every word of Ember's own is escaped.
   */
  function sidePanelHtml(facts) {
    var about = facts.about;
    var shortText = about ? sideClean(about.shortHtml, about.shortText) : '';
    var longText = about ? sideClean(about.longHtml, '') : (facts.column ? sideClean(facts.column.longHtml, '') : '');
    // Some subreddits say the very same thing in both places: once is enough.
    if (shortText && longText && sideWords(shortText) === sideWords(longText)) shortText = '';
    var out = '<style>' + SIDE_CSS + '</style><div class="ember-side-words">';
    if (shortText && longText) {
      out += '<div class="ember-side-short">' + shortText + '</div>' +
        '<a class="ember-side-fold ember-side-fold-more" href="ember-panel:more">' +
        '<span class="ember-side-shut-word">More</span><span class="ember-side-open-word">Less</span>' +
        '<i class="ember-side-chev"></i></a>' +
        '<div class="ember-side-more ember-side-long">' + longText + '</div>';
    } else if (shortText) {
      out += '<div class="ember-side-short">' + shortText + '</div>';
    } else if (longText) {
      out += '<div class="ember-side-long">' + longText + '</div>';
    } else {
      var why = 'Loading…';
      if (about) why = 'This subreddit has no description.';
      else if (facts.failed === 'slow') why = 'Reddit asked Ember to slow down. Close the panel and try again in a few minutes.';
      else if (facts.failed) why = 'The description could not be loaded. Close the panel and open it again to retry.';
      out += '<p class="ember-side-quiet">' + escapeText(why) + '</p>';
    }
    return out + '</div>' + sideRulesHtml(facts.rules) + sideLinksHtml(facts.sub);
  }

  /** The Rules section: its title (which opens and shuts it) and what is in it. */
  function sideRulesHtml(rules) {
    var state = rules ? rules.state : '';
    var quiet = function (words) { return '<p class="ember-side-quiet">' + escapeText(words) + '</p>'; };
    var retry = '<a class="ember-side-retry" href="ember-panel:rules-retry">Try again</a>';
    var inside;
    if (state === 'list') {
      inside = '<ol class="ember-side-rule-list">';
      for (var i = 0; i < rules.list.length; i++) {
        var rule = rules.list[i];
        var kind = rule.k === 'link' ? 'Posts only' : (rule.k === 'comment' ? 'Comments only' : '');
        var text = sideClean(rule.h, rule.d);
        inside += '<li><div class="ember-side-rule-name">' + escapeText(rule.n) +
          (kind ? '<span class="ember-side-rule-kind">' + kind + '</span>' : '') + '</div>' +
          (text ? '<div class="ember-side-rule-text">' + text + '</div>' : '') + '</li>';
      }
      inside += '</ol>';
    } else if (state === 'none') {
      inside = quiet('This subreddit lists no rules.');
    } else if (state === 'failed') {
      inside = quiet('The rules could not be loaded.') + retry;
    } else if (state === 'slow') {
      inside = quiet('Reddit asked Ember to slow down. Try again in a few minutes.') + retry;
    } else {
      inside = quiet('Loading the rules…');
    }
    return '<a class="ember-side-fold ember-side-fold-rules" href="ember-panel:rules"><span>Rules</span>' +
      '<i class="ember-side-chev"></i></a><div class="ember-side-rules">' + inside + '</div>';
  }

  /** Wiki, moderators, a message to them. (The name has been checked: letters, digits and _ only.) */
  function sideLinksHtml(sub) {
    return '<div class="ember-side-links">' +
      '<a href="/r/' + sub + '/wiki/">Wiki</a>' +
      '<a href="/r/' + sub + '/about/moderators/">Moderators</a>' +
      '<a href="/message/compose/?to=%2Fr%2F' + sub + '">Message the moderators</a>' +
      '</div>';
  }

  /** "Created 12 Mar 2021", from a time in milliseconds. */
  function sideCreated(ms) {
    var day = new Date(ms);
    if (isNaN(day.getTime()) || ms <= 0) return '';
    return 'Created ' + day.getDate() + ' ' + SIDE_MONTHS[day.getMonth()] + ' ' + day.getFullYear();
  }

  /** What the panel needs from Reddit's details (about.json), as Reddit gave it. */
  function slimSideAbout(sub, d) {
    var count = function (n) { return (typeof n === 'number' && isFinite(n) && n >= 0) ? Math.round(n).toLocaleString('en-US') : ''; };
    var picture = httpsOnly(d.community_icon) || httpsOnly(d.icon_img);
    var shortHtml = typeof d.public_description_html === 'string' ? d.public_description_html : '';
    return {
      name: (typeof d.display_name === 'string' && d.display_name.toLowerCase() === sub.toLowerCase()) ? d.display_name : sub,
      title: typeof d.title === 'string' ? d.title.replace(/\s+/g, ' ').trim().slice(0, 300) : '',
      // The address exactly as Reddit gave it: the part after "?" is a signature, and must stay.
      icon: picture.length <= 2000 ? picture : '',
      members: count(d.subscribers),
      online: count(typeof d.accounts_active === 'number' ? d.accounts_active : d.active_user_count),
      created: typeof d.created_utc === 'number' ? sideCreated(d.created_utc * 1000) : '',
      nsfw: d.over18 === true,
      subscribed: typeof d.user_is_subscriber === 'boolean' ? d.user_is_subscriber : null,
      shortHtml: shortHtml.slice(0, 40000),
      shortText: (!shortHtml && typeof d.public_description === 'string') ? d.public_description.slice(0, 5000) : '',
      longHtml: typeof d.description_html === 'string' ? d.description_html.slice(0, SIDE_TEXT_MAX) : ''
    };
  }

  /** Called by the app when the panel is opened and Reddit's details are not in yet. */
  function sideAsk(sub) {
    if (typeof sub !== 'string' || !SIDE_NAME.test(sub)) return;
    var lower = sub.toLowerCase();
    var facts = factsFor(sub);
    if (facts.about) { sendSide(facts); return; }
    if (sideAsking[lower]) return;
    sideAsking[lower] = true;
    var key = 'sideabout:' + lower;

    function done(about, why) {
      delete sideAsking[lower];
      if (about) {
        facts.about = about;
        facts.failed = '';
      } else {
        facts.failed = why || 'failed';
      }
      sendSide(facts);
    }

    cacheGet(key).then(function (entry) {
      if (entry && entry.v && typeof entry.v.name === 'string' && Date.now() - entry.t < SIDE_MAX_AGE) {
        var kept = entry.v;
        kept.subscribed = null;              // may have changed since; the app knows better
        done(kept);
        return null;
      }
      if (slowedDown()) { done(null, 'slow'); return null; }
      return timedFetch('/r/' + sub + '/about.json?raw_json=1', { credentials: 'same-origin' }, 20000).then(function (response) {
        if (response.status === 429) {
          noteSlow();
          done(null, 'slow');
          return null;
        }
        if (!response.ok) throw new Error('http ' + response.status);
        return response.json().then(function (json) {
          if (!json || json.kind !== 't5' || !json.data) throw new Error('not a subreddit');
          var about = slimSideAbout(sub, json.data);
          cachePut(key, about);
          done(about);
        });
      });
    }).catch(function () {
      if (sideAsking[lower]) done(null, 'failed');
    });
  }

  /** A subreddit's rules as Reddit lists them (rules.json), in their order. Null when that is not what came. */
  function sideRulesFrom(json) {
    if (!json || !Array.isArray(json.rules)) return null;
    var list = json.rules.slice(0, 80);
    var order = function (rule) { return rule && typeof rule.priority === 'number' ? rule.priority : 0; };
    list.sort(function (a, b) { return order(a) - order(b); });
    var rules = [];
    for (var i = 0; i < list.length && rules.length < 40; i++) {
      var rule = list[i];
      if (!rule || typeof rule !== 'object') continue;
      var name = String(rule.short_name || rule.violation_reason || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!name) continue;
      var html = typeof rule.description_html === 'string' ? rule.description_html.slice(0, 8000) : '';
      rules.push({
        n: name,
        h: html,
        d: (!html && typeof rule.description === 'string') ? rule.description.slice(0, 4000) : '',
        k: (rule.kind === 'link' || rule.kind === 'comment') ? rule.kind : 'all'
      });
    }
    return rules;
  }

  /** Called by the app when the panel's "Rules" section is opened (or "Try again" tapped) and the rules are not in yet. */
  function rulesAsk(sub) {
    if (typeof sub !== 'string' || !SIDE_NAME.test(sub)) return;
    var lower = sub.toLowerCase();
    var facts = factsFor(sub);
    var state = facts.rules ? facts.rules.state : '';
    if (state === 'list' || state === 'none') { sendSide(facts); return; }
    if (rulesAsking[lower]) return;
    rulesAsking[lower] = true;
    var key = 'siderules:' + lower;

    function done(rules, why) {
      delete rulesAsking[lower];
      facts.rules = rules ? { state: rules.length ? 'list' : 'none', list: rules } : { state: why || 'failed', list: [] };
      sendSide(facts);
    }

    cacheGet(key).then(function (entry) {
      if (entry && entry.v && Array.isArray(entry.v.rules) && Date.now() - entry.t < SIDE_MAX_AGE) {
        done(entry.v.rules);
        return null;
      }
      if (slowedDown()) { done(null, 'slow'); return null; }
      // Asked again after a failure: the section says "Loading…" while it waits.
      if (facts.rules) {
        facts.rules = { state: 'loading', list: [] };
        sendSide(facts);
      }
      return timedFetch('/r/' + sub + '/about/rules.json?raw_json=1', { credentials: 'same-origin' }, 20000).then(function (response) {
        if (response.status === 429) {
          noteSlow();
          done(null, 'slow');
          return null;
        }
        if (!response.ok) throw new Error('http ' + response.status);
        return response.json().then(function (json) {
          var rules = sideRulesFrom(json);
          if (!rules) throw new Error('not a list of rules');
          cachePut(key, { rules: rules });
          done(rules);
        });
      });
    }).catch(function () {
      if (rulesAsking[lower]) done(null, 'failed');
    });
  }

  /** Joins or leaves a subreddit, then tells the app whether Reddit agreed. */
  function subscribe(name, wanted) {
    var fields = { action: wanted ? 'sub' : 'unsub', sr_name: name };
    if (wanted) fields.skip_initial_defaults = 'true';
    redditAction('subscribe', fields).then(function () {
      var lower = String(name).toLowerCase();
      if (lastSide && lastSide.sub.toLowerCase() === lower) lastSide.subscribed = !!wanted;
      var facts = sideFacts[lower];
      if (facts && facts.about) facts.about.subscribed = !!wanted;
      if (facts && facts.column) facts.column.subscribed = !!wanted;
      tellApp({ t: 'subscribed', ok: true, sub: name, subscribed: !!wanted });
    }, function () {
      tellApp({ t: 'subscribed', ok: false, sub: name, subscribed: !!wanted });
    });
  }

  // ------------------------------------------------- a sample of this page

  // Settings > Diagnostics > "Save a sample of this page". Ember is built and tested
  // on machines that cannot reach Reddit, against made-up pages. This lets you hand
  // over what Reddit really sent for the page you are looking at, so that the next
  // made-up pages can be made just like it. The app asks for it (sampleAsk) and saves
  // it in a file on the phone, which you may share yourself. Nothing is ever sent
  // anywhere by Ember.
  //
  // What is in it: on a fast page, Reddit's answers to the last few requests this
  // script made for the page (kept here for exactly this, in memory only and never
  // written anywhere: keepForSample); on one of Reddit's own pages, the page itself.
  //
  // Before anything leaves this page, everything that could log in as you or say who
  // you are is taken out (scrubSample): the key Reddit wants with each request (the
  // "modhash", "uh"), other keys, tokens and session values, email addresses, your
  // account's number, and your name, which becomes SAMPLE_USER. Cookies are never
  // read at all. The inbox, messages, writing a message, preferences and the login
  // pages are never sampled, and what they fetched is never kept.
  //
  // Answers about a post (the post with its comments, and each "Load more replies")
  // are kept apart, under that post's id. A post opened over the inbox can be
  // sampled because of that: such a sample is made from the post's own list alone.
  // Only a request that names its post goes in there, and only if both the address
  // asked and the one that answered are that of a post or of "load more replies"
  // (SAMPLE_POST); the inbox never asks that way, and is refused by address besides.

  var SAMPLE_KEEP = 4;
  var SAMPLE_MAX_CHARS = 2 * 1024 * 1024;     // each answer kept
  var SAMPLE_TOTAL_CHARS = 6 * 1024 * 1024;   // all of a sample together
  var SAMPLE_USER = 'SAMPLE_USER';
  var SAMPLE_REFUSED = /^\/(?:message|prefs|settings|account[\w-]*|login|register|password|logout|api\/(?:v1\/)?me|ember-worker)(?:[\/.?]|$)/i;
  var SAMPLE_POST = /^\/(?:(?:(?:r|user|u)\/[A-Za-z0-9_-]{2,24}\/)?comments\/[a-z0-9]{2,20}\/.*\.json|api\/morechildren(?:\.json)?)$/;
  var SAMPLE_POSTS = 3;                       // how many posts' answers are remembered
  var sampleKept = [];
  var samplePosts = [];                       // [{ id, kept: [...] }], the newest last

  /**
   * Adds an answer to a post's own list: copies of the post first, then the replies
   * loaded into it, each in the order they came. (Those stay when the post is
   * fetched again, since they may still be on screen.) When there is no room for
   * all, the oldest posts go first, then the oldest replies, then older copies of
   * this post; the newest copy always stays.
   */
  function keepForPost(id, one) {
    var isReplies = function (kept) { return kept.address.indexOf('/api/') === 0; };
    var own = null;
    for (var i = 0; i < samplePosts.length; i++) if (samplePosts[i].id === id) own = samplePosts.splice(i, 1)[0];
    if (!own) own = { id: id, kept: [] };
    samplePosts.push(own);
    var copies = own.kept.filter(function (old) { return !isReplies(old) && old.address !== one.address; });
    var replies = own.kept.filter(isReplies);
    (isReplies(one) ? replies : copies).push(one);
    own.kept = copies.concat(replies);
    var size = function () {
      return samplePosts.reduce(function (sum, post) {
        return post.kept.reduce(function (part, k) { return part + k.text.length; }, sum);
      }, 0);
    };
    while (samplePosts.length > SAMPLE_POSTS || (samplePosts.length > 1 && size() > SAMPLE_TOTAL_CHARS)) samplePosts.shift();
    while (own.kept.length > 1 && size() > SAMPLE_TOTAL_CHARS) {
      var first = own.kept.findIndex(isReplies);
      own.kept.splice(first < 0 ? 0 : first, 1);
    }
  }

  /** Keeps a copy of one of Reddit's answers to this fast page, for a sample. Called by timedFetch. */
  function keepForSample(address, options, response) {
    try {
      if (!isShell || HOME_PATH === WORKER_PATH) return;
      var post = (options && options.samplePost) || '';
      if (!post && SAMPLE_REFUSED.test(HOME_PATH)) return;
      if (options && options.method && String(options.method).toUpperCase() !== 'GET') return;
      var asked = parseUrl(address);
      var landed = parseUrl(response.url || address);
      if (!asked || !landed || asked.hostname !== 'old.reddit.com' || landed.hostname !== 'old.reddit.com') return;
      if (SAMPLE_REFUSED.test(asked.pathname) || SAMPLE_REFUSED.test(landed.pathname)) return;
      if (post && (!SAMPLE_POST.test(asked.pathname) || !SAMPLE_POST.test(landed.pathname))) return;
      response.clone().text().then(function (text) {
        var one = {
          address: asked.pathname + asked.search,
          status: response.status,
          type: String(response.headers.get('content-type') || '').slice(0, 80),
          cut: text.length > SAMPLE_MAX_CHARS,
          text: text.length > SAMPLE_MAX_CHARS ? text.slice(0, SAMPLE_MAX_CHARS) : text
        };
        if (post) { keepForPost(post, one); return; }
        sampleKept.push(one);
        while (sampleKept.length > SAMPLE_KEEP) sampleKept.shift();
      }, function () { /* not kept */ });
    } catch (e) { /* the page carries on without it */ }
  }

  // The names of values that are keys, tokens or anything else that could log in as
  // you or follow you around. Their values are taken out wherever they are written:
  // in data ("modhash": "…"), in a script (r.config), in an address (?uh=…), in a
  // field of a form (<input name="uh" value="…">) or in a mark on an element (data-…).
  var SAMPLE_SECRET_NAME = new RegExp('^(?:uh|modhash|vote_?hash|user_?hash|logged|ajax_?id|' +
    '[\\w-]*(?:token|session|csrf|xsrf|secret|password|passwd|jwt|bearer|cookie|tracking|tracker)[\\w-]*|' +
    'loid[\\w-]*|e-?mail(?:_?address)?|[\\w-]*_email|auth|authorization)$', 'i');

  function sampleSecretKind(name) {
    var bare = String(name).replace(/^data-/i, '');
    if (!SAMPLE_SECRET_NAME.test(bare)) return '';
    if (/^(?:uh|modhash)$/i.test(bare)) return 'modhash';
    if (/mail/i.test(bare)) return 'email';
    return 'token';
  }

  /**
   * Takes everything out of `text` that identifies you or could log in as you.
   * `who` is { name: your user name, id: your account's number (t2_…), secrets:
   * values known to be keys, such as this page's modhash }. Returns { text,
   * removed: how many of each kind were taken out }. Pictures' addresses, with
   * their signatures, are left exactly as they were.
   */
  function scrubSample(text, who) {
    text = String(text == null ? '' : text);
    who = who || {};
    var removed = {};
    var count = function (kind) { removed[kind] = (removed[kind] || 0) + 1; };
    var gone = 'REMOVED';

    // Reddit writes the marks of a page inside its data as "\u003C" and the like. They
    // are written out first (it is the same data), so that all below sees them as they are.
    text = text.replace(/\\\\|\\u00(3c|3e|26)/gi, function (all, code) {
      return code ? String.fromCharCode(parseInt(code, 16)) : all;
    });

    // Values known to be keys, wherever they turn up.
    var secrets = Array.isArray(who.secrets) ? who.secrets : [];
    for (var i = 0; i < secrets.length; i++) {
      var secret = secrets[i];
      if (typeof secret !== 'string' || secret.length < 6 || secret === gone) continue;
      var pieces = text.split(secret);
      if (pieces.length > 1) {
        removed.modhash = (removed.modhash || 0) + pieces.length - 1;
        text = pieces.join(gone);
      }
    }

    // Fields of forms that carry a key: <input type="hidden" name="uh" value="…">.
    text = text.replace(/<input\b[^>]{0,4000}>/gi, function (tag) {
      var named = /\bname\s*=\s*\\?["']?([\w-]+)/i.exec(tag);
      var kind = named ? sampleSecretKind(named[1]) : '';
      if (!kind) return tag;
      // (Inside a string of data the quotes are written \".)
      return tag.replace(/(\bvalue\s*=\s*)(\\"(?:[^"\\]|\\[^"])*\\"|"[^"]*"|'[^']*'|[^\s>]+)/i, function (all, start, value) {
        var quote = value.charAt(0) === '\\' ? '\\"' : '"';
        if (value === quote + gone + quote) return all;
        count(kind);
        return start + quote + gone + quote;
      });
    });

    // name: "value" and name="value", in data, scripts and marks on elements.
    var pair = function (all, open, name, close, between, quote, value) {
      var kind = sampleSecretKind(name);
      if (!kind || value === gone || value === '') return all;
      count(kind);
      return open + name + close + between + quote + gone + quote;
    };
    // (A name starts where no letter or digit stands before it, and is not endless:
    // a long run of letters, such as a picture written out in a page, stays quick.)
    text = text.replace(/(["']?)(?<![\w$-])([A-Za-z_$][\w$-]{0,60})(\1)(\s*[:=]\s*)(")((?:[^"\\\n]|\\.){0,4000})"/g, pair);
    text = text.replace(/(["']?)(?<![\w$-])([A-Za-z_$][\w$-]{0,60})(\1)(\s*[:=]\s*)(')((?:[^'\\\n]|\\.){0,4000})'/g, pair);
    // The same, written inside a page's marks (&quot;) or inside a string (\").
    text = text.replace(/(&quot;)([\w$-]{1,60})(&quot;)(\s*:\s*)(&quot;)(.{0,4000}?)&quot;/g, pair);
    text = text.replace(/(\\")([\w$-]{1,60})(\\")(\s*:\s*)(\\")((?:[^"\\]|\\[^"]){0,4000})\\"/g, pair);
    text = text.replace(/()(?<![\w$-])([A-Za-z_$][\w$-]{0,60})()(\s*=\s*)(\\")((?:[^"\\]|\\[^"]){0,4000})\\"/g, pair);

    // Keys in addresses: ?uh=…, &token=…
    text = text.replace(/([?&;])([\w-]{1,60})=([^&#"'\s<>\\;]{1,4000})/g, function (all, mark, name, value) {
      var kind = sampleSecretKind(name);
      if (!kind || value === gone) return all;
      count(kind);
      return mark + name + '=' + gone;
    });

    // Tokens that look like what they are, whatever they are called.
    text = text.replace(/\b(Bearer)\s+[A-Za-z0-9\-._~+\/]{8,}=*/g, function (all, word) {
      if (/^REMOVED/.test(all.slice(word.length).trim())) return all;
      count('jwt');
      return word + ' ' + gone;
    });
    text = text.replace(/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]*/g, function () {
      count('jwt');
      return gone + '_JWT';
    });

    // Email addresses (not the "name@2x.png" of a picture: that follows a "/").
    text = text.replace(/(^|[^\w.%+\/-])([A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,8}\.[A-Za-z]{2,24})(?![\w-])/g,
      function (all, before, address) {
        if (/@example\.invalid$/i.test(address) || /\.(?:png|jpe?g|gif|webp|svg|mp4|webm)$/i.test(address)) return all;
        count('email');
        return before + 'removed@example.invalid';
      });

    // Your account's number, then your name, as whole words, in any letters: no
    // letter, digit, _ or - right before or after. (What stands before may be written
    // in code that ends in a letter or a digit: "%2F" is a "/" in an address, "\n" and
    // "\u003E" are marks in data.)
    var alone = function (word, letters) {
      return new RegExp('(?:(?<=%[0-9A-Fa-f]{2}|\\\\[nrtbf]|\\\\u[0-9A-Fa-f]{4})|(?<![' + letters + ']))' +
        word.replace(/-/g, '\\-') + '(?![' + letters + '])', 'gi');
    };
    if (typeof who.id === 'string' && /^t2_[a-z0-9]{2,20}$/i.test(who.id)) {
      // (A "-" may stand before it: old Reddit's pages have "id-t2_…".)
      text = text.replace(alone(who.id, 'A-Za-z0-9_'), function () { count('userid'); return 't2_SAMPLEID'; });
      text = text.replace(new RegExp('("id"\\s*:\\s*")' + who.id.slice(3) + '(?=")', 'gi'), function (all, before) {
        count('userid');
        return before + 'SAMPLEID';
      });
    }
    var name = typeof who.name === 'string' && /^[A-Za-z0-9_-]{3,24}$/.test(who.name) ? who.name : '';
    if (name && name.toUpperCase() !== SAMPLE_USER) {
      text = text.replace(alone(name, 'A-Za-z0-9_-'), function () {
        count('username');
        return SAMPLE_USER;
      });
    }
    return { text: text, removed: removed };
  }

  /** Why no sample may be taken on this page, or '' when one may. */
  function sampleRefused() {
    if (HOME_PATH === WORKER_PATH) return 'refused';
    if (SAMPLE_REFUSED.test(location.pathname)) return 'refused';
    // A post open over the inbox: only the post is in the sample (see samplePostAnswers).
    if (postOverPrivate()) return '';
    if (SAMPLE_REFUSED.test(HOME_PATH)) return 'refused';
    if (INBOX_PATH.test(HOME_PATH) || COMPOSE_PATH.test(HOME_PATH)) return 'refused';
    return '';
  }

  /** Is this a post open over a page that is never sampled itself, such as the inbox? */
  function postOverPrivate() {
    var hidden = SAMPLE_REFUSED.test(HOME_PATH) || INBOX_PATH.test(HOME_PATH) || COMPOSE_PATH.test(HOME_PATH);
    return isShell && hidden && !!frontPost() && POST_PATH.test(location.pathname);
  }

  /** Reddit's answers about the post in front, the post itself first. */
  function samplePostAnswers() {
    var view = frontPost() || basePost;
    for (var i = 0; view && i < samplePosts.length; i++) if (samplePosts[i].id === view.target.id) return samplePosts[i].kept.slice();
    return [];
  }

  /** Who a sample must not name, and the keys that must not be in it. */
  function sampleWho(me) {
    var who = {
      name: (typeof me === 'string' && USER_NAME.test(me)) ? me : myName(),
      id: '',
      secrets: [modhash(), knownVoteHash]
    };
    try { who.id = localStorage.getItem(ME_ID_KEY) || ''; } catch (e) { who.id = ''; }
    if (!who.id && isMe(who.name)) who.id = myIdSeen;
    return who;
  }

  /**
   * Your account's number (t2_…), read from what is about to go into a sample: it
   * stands beside your name wherever you wrote something. '' if it is not in there.
   */
  function idBeside(name, text) {
    if (!name) return '';
    var is = function (value) { return typeof value === 'string' && value.toLowerCase() === name.toLowerCase(); };
    var found = '';
    var take = function (id) { if (!found && /^t2_[a-z0-9]{2,20}$/i.test(id)) found = id; };
    var inMarkup = function (html) {
      if (html.toLowerCase().indexOf(name.toLowerCase()) < 0) return;
      var tags = html.match(/<[a-z][^>]{0,4000}t2_[a-z0-9]{2,20}[^>]{0,4000}>/gi) || [];
      for (var i = 0; i < tags.length && !found; i++) {
        var by = /\bdata-author="([^"]*)"/i.exec(tags[i]) || /\bhref="[^"]*\/user\/([A-Za-z0-9_-]+)\/?"/i.exec(tags[i]);
        var id = /\bdata-author-fullname="(t2_[a-z0-9]+)"/i.exec(tags[i]) || /\bid-(t2_[a-z0-9]+)/i.exec(tags[i]);
        if (by && id && is(by[1])) take(id[1]);
      }
    };
    var inData = function (value) {
      if (found || !value) return;
      if (typeof value === 'string') { if (value.indexOf('t2_') >= 0) inMarkup(value); return; }
      if (typeof value !== 'object') return;
      if (is(value.author)) take(value.author_fullname);
      if (is(value.name) && typeof value.id === 'string') take('t2_' + value.id);
      for (var key in value) inData(value[key]);
    };
    var data = null;
    try { data = JSON.parse(text); } catch (e) { data = null; }
    try { if (data) inData(data); else inMarkup(text); } catch (e) { /* not found */ }
    return found;
  }

  /** What kind of page this is, in a word or two, for the file's name. */
  function sampleKind() {
    var kind;
    var path = HOME_PATH;
    if (postOverPrivate()) return 'post';
    if (isShell) {
      if (POST_PATH.test(path)) kind = 'post';
      else if (SUBMIT_PATH.test(path)) kind = 'submit';
      else if (FEED_ADDRESS.test(path)) kind = 'feed';
      else if (USER_PATH.test(path)) kind = 'profile';
      else if (SEARCH_PATH.test(path)) kind = 'search';
      else kind = 'page';
      // A post open over a feed or a list: its answer is in the sample too.
      if (kind !== 'post' && location.pathname !== path && POST_PATH.test(location.pathname)) kind += '-post';
      return kind;
    }
    if (isCommentsPage()) kind = 'post';
    else if (USER_PATH.test(path)) kind = 'profile';
    else if (SEARCH_PATH.test(path)) kind = 'search';
    else if (FEED_ADDRESS.test(path)) kind = 'feed';
    else kind = 'page';
    return 'reddit-' + kind;
  }

  /**
   * Called by the app. Answers at once (no request is made) with
   *   { ok: true, kind, address, parts: [{ what, address, status, type, cut, text }], removed }
   * everything already scrubbed, or { ok: false, why: 'refused' | 'empty' | 'error' }.
   */
  function sampleAsk(me) {
    try {
      if (sampleRefused()) return { ok: false, why: 'refused' };
      var who = sampleWho(me);
      var removed = {};
      var parts = [];
      var know = function (text) { if (!who.id) who.id = idBeside(who.name, text); };
      var clean = function (text) {
        var done = scrubSample(text, who);
        for (var kind in done.removed) removed[kind] = (removed[kind] || 0) + done.removed[kind];
        return done.text;
      };
      if (isShell) {
        // The post in front comes first when there is not room for all (SAMPLE_TOTAL_CHARS), then the newest of the rest.
        var room = SAMPLE_TOTAL_CHARS;
        var chosen = [];
        var own = samplePostAnswers();
        for (var o = 0; o < own.length && own[o].text.length <= room; o++) {
          room -= own[o].text.length;
          chosen.push(own[o]);
        }
        // The page the post was opened from, unless that is one that is never sampled.
        var others = postOverPrivate() ? [] : sampleKept;
        for (var k = others.length - 1; k >= 0 && others[k].text.length <= room; k--) {
          room -= others[k].text.length;
          chosen.unshift(others[k]);
        }
        chosen.forEach(function (one) { know(one.text); });
        for (var i = 0; i < chosen.length; i++) {
          var kept = chosen[i];
          parts.push({
            what: 'response', address: clean(kept.address), status: kept.status,
            type: kept.type, cut: kept.cut, text: clean(kept.text)
          });
        }
        if (!parts.length) return { ok: false, why: 'empty' };
      } else {
        // The page as it stands, without Ember's own stylesheet (which is not Reddit's),
        // and without the sign on the posts you have opened: that is nobody's business.
        var html = '<!DOCTYPE html>\n' + doc.documentElement.outerHTML
          .replace(/<style id="ember-(?:css|theme)">[\s\S]*?<\/style>/g, '')
          .replace(/ ?\bember-read(?![\w-])/g, '');
        know(html);
        parts.push({
          what: 'page', address: clean(location.pathname + location.search), status: 0,
          type: 'text/html', cut: html.length > SAMPLE_MAX_CHARS, text: clean(html.slice(0, SAMPLE_MAX_CHARS))
        });
      }
      return { ok: true, kind: sampleKind(), address: clean(location.href), parts: parts, removed: removed };
    } catch (e) {
      return { ok: false, why: 'error' };
    }
  }

  // ------------------------------------------------------ your multireddits

  var MULTI_PATH = /^\/(?:user|u)\/([A-Za-z0-9_-]{3,20})\/m\/([A-Za-z0-9_]{1,50})\/?$/;

  function multiFrom(path, label) {
    var url = parseUrl(path || '');
    var match = url && url.hostname === 'old.reddit.com' ? MULTI_PATH.exec(url.pathname) : null;
    if (!match) return null;
    var name = String(label || '').trim();
    if (!name || name.length > 50) name = match[2];
    return { name: name, path: '/user/' + match[1] + '/m/' + match[2] + '/' };
  }


  // ------------------------------------- work the app asks for, one step at a time

  // The app keeps one page of its own that is never on screen: the same bare page
  // a fast page starts from, at an address of old Reddit's that is never sent to
  // Reddit. This script runs on it like on any other page, with the same login,
  // but draws nothing there. It only does what the app asks through job(), one
  // request to Reddit at a time, and reports back. Because that page is not the
  // one you are looking at, nothing you do (opening a post, another feed, closing
  // the menu) can interrupt the work, and the app, which keeps count of the steps,
  // carries on from the step it had reached if the phone paused everything while
  // Ember was in the background.
  //
  // The jobs:
  //   who     is anyone logged in, and as whom (see whoAmI)
  //   subs    one step of reading your subreddits, their icons, or your multireddits
  //   wipe    forgets everything kept for one account: saved feeds and posts,
  //           votes remembered for Back, the key for voting
  //   logout  asks Reddit to end the login

  function subNamesFrom(children, names, icons) {
    var got = 0;
    for (var i = 0; i < children.length; i++) {
      var d = children[i] && children[i].kind === 't5' && children[i].data;
      if (!d || typeof d.display_name !== 'string') continue;
      got++;
      // People you follow are in this list too; they are not subreddits.
      if (d.subreddit_type === 'user' || /^u_/.test(d.display_name)) continue;
      if (!/^[A-Za-z0-9_]{2,24}$/.test(d.display_name)) continue;
      names.push(d.display_name);
      var icon = httpsOnly(d.community_icon) || httpsOnly(d.icon_img);
      if (icon) icons[d.display_name] = icon.slice(0, 600);
    }
    return got;
  }

  /**
   * One step of reading your subreddits. Resolves with what the app is told:
   * { ok, status, ... } and, when it failed, `problem`: 'slow' (too many
   * requests), 'out' (Reddit asks for a login), 'refused' (Reddit said no),
   * 'shape' (the answer could not be read) or 'network'.
   *
   *   { what: 'list', after }      a hundred subreddits with their icons, as data
   *   { what: 'page', address }    the names only, from Reddit's "my subreddits" page
   *   { what: 'multis' }           your multireddits
   */
  function subsStep(step) {
    var what = step && step.what;
    var address;
    if (what === 'list') {
      var after = (typeof step.after === 'string' && /^t5_[a-z0-9]{1,20}$/.test(step.after)) ? step.after : '';
      address = '/subreddits/mine/subscriber.json?limit=100&raw_json=1' + (after ? '&after=' + after : '');
    } else if (what === 'page') {
      var asked = parseUrl(typeof step.address === 'string' ? step.address : '');
      if (asked && asked.hostname === 'old.reddit.com' && asked.pathname.indexOf('/subreddits/mine') === 0) {
        address = asked.pathname + asked.search;
      } else {
        address = '/subreddits/mine/?limit=100';
      }
    } else if (what === 'multis') {
      address = '/api/multi/mine.json?raw_json=1';
    } else {
      return Promise.resolve({ ok: false, status: 0, problem: 'shape' });
    }

    return timedFetch(address, { credentials: 'same-origin', cache: 'no-store' }, 25000).then(function (response) {
      var status = response.status;
      if (status === 429) {
        noteSlow();
        return { ok: false, status: 429, problem: 'slow' };
      }
      var landed = parseUrl(response.url);
      var elsewhere = !landed || landed.hostname !== 'old.reddit.com' || /^\/login/.test(landed.pathname);
      return response.text().then(function (text) {
        var json = null;
        if (what !== 'page') {
          try { json = JSON.parse(text); } catch (e) { json = null; }
        }
        if (!response.ok || elsewhere || (what !== 'page' && !json)) {
          var says = json ? '' : loginWallIn(pageFrom(text));
          if (says === 'out') {
            return { ok: false, status: status, problem: 'out' };
          }
          if (!response.ok) return { ok: false, status: status, problem: status >= 500 ? 'network' : 'refused' };
          return { ok: false, status: status, problem: 'shape' };
        }

        if (what === 'list') {
          var data = json.kind === 'Listing' && json.data;
          if (!data || !Array.isArray(data.children)) return { ok: false, status: status, problem: 'shape' };
          var names = [];
          var icons = {};
          var got = subNamesFrom(data.children, names, icons);
          return {
            ok: true, status: status, names: names, icons: icons, got: got,
            after: (typeof data.after === 'string' && /^t5_[a-z0-9]{1,20}$/.test(data.after)) ? data.after : ''
          };
        }

        if (what === 'multis') {
          if (!Array.isArray(json)) return { ok: false, status: status, problem: 'shape' };
          var found = [];
          for (var i = 0; i < json.length && found.length < 100; i++) {
            var m = json[i] && json[i].data;
            var multi = m && multiFrom(m.path, m.display_name || m.name);
            if (multi) found.push(multi);
          }
          return { ok: true, status: status, multis: found };
        }

        // Reddit's own page: names only.
        var page = pageFrom(text);
        if (!page) return { ok: false, status: status, problem: 'shape' };
        var wall = loginWallIn(page);
        if (wall === 'out') return { ok: false, status: status, problem: 'out' };
        var seen = {};
        var list = [];
        var collect = function (links) {
          var n = 0;
          for (var k = 0; k < links.length; k++) {
            var match = /\/r\/([A-Za-z0-9_]{2,24})\/?$/.exec(links[k].getAttribute('href') || '');
            if (!match) continue;
            n++;
            if (!seen[match[1].toLowerCase()]) {
              seen[match[1].toLowerCase()] = true;
              list.push(match[1]);
            }
          }
          return n;
        };
        // The box at the side lists every subscription at once when it is there.
        var all = collect(page.querySelectorAll('.subscription-box li a.title'));
        collect(page.querySelectorAll('#siteTable .thing.subreddit a.title'));
        // A page with neither the box nor the list is not the page that was asked for.
        if (!page.querySelector('.subscription-box') && !page.getElementById('siteTable')) {
          return { ok: false, status: status, problem: 'shape' };
        }
        var next = page.querySelector('.nav-buttons .next-button a');
        var nextUrl = next && parseUrl(next.getAttribute('href'));
        return {
          ok: true, status: status, names: list, all: all > 0,
          next: (!all && nextUrl && nextUrl.hostname === 'old.reddit.com') ? nextUrl.pathname + nextUrl.search : ''
        };
      });
    }).catch(function () {
      return { ok: false, status: 0, problem: 'network' };
    });
  }

  /** Forgets what is kept for one account. Resolves when it is done (or after three seconds). */
  function wipeAll() {
    try { localStorage.setItem(GEN_KEY, String(generation() + 1)); } catch (e) { /* ignore */ }
    try {
      var keys = [MINE_KEY, HASH_KEY, ME_KEY, ME_ID_KEY];
      for (var i = 0; i < keys.length; i++) localStorage.removeItem(keys[i]);
    } catch (e) { /* storage is switched off */ }
    try {
      var gone = [];
      for (var k = 0; k < sessionStorage.length; k++) {
        var kept = sessionStorage.key(k);
        if (kept && (kept.indexOf(FEED_PREFIX) === 0 || kept === PLACES_KEY)) gone.push(kept);
      }
      for (k = 0; k < gone.length; k++) sessionStorage.removeItem(gone[k]);
    } catch (e) { /* ignore */ }
    knownHash = null;
    knownVoteHash = '';
    recalled = null;
    whoAnswer = null;
    var slow = new Promise(function (resolve) { setTimeout(function () { resolve(0); }, 3000); });
    return Promise.race([cacheClear(), slow]);
  }

  /** Asks Reddit to end the login, the way its own "logout" button does. Resolves with { ok, status }. */
  function sendLogOut() {
    function send(hash) {
      if (!hash) return Promise.resolve({ ok: false, status: 0, problem: 'no key' });
      return timedFetch('/logout', {
        method: 'POST',
        credentials: 'same-origin',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: new URLSearchParams({ uh: hash, top: 'off' }).toString()
      }, 15000).then(function (response) {
        // Reddit answers a logout by sending the page elsewhere; that counts as done.
        var ok = response.ok || response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400);
        return { ok: ok, status: response.status };
      }, function () {
        return { ok: false, status: 0, problem: 'network' };
      });
    }
    var hash = modhash();
    if (hash) return send(hash);
    // The key Reddit wants is not known on this page: Reddit is asked for it first.
    return whoAmI(true).then(function () { return send(modhash()); });
  }

  /** Called by the app. The answer comes later, as the note "job" with the same number. */
  function job(id, kind, arg) {
    function answer(extra) {
      var note = extra && typeof extra === 'object' ? extra : {};
      note.t = 'job';
      note.id = id;
      note.kind = kind;
      tellApp(note);
    }
    function failed() { answer({ ok: false, status: 0, problem: 'error' }); }
    try {
      if (kind === 'who') {
        whoAmI(true).then(function (who) {
          answer({ ok: who.state !== 'unknown', state: who.state, name: who.name, why: who.why, codes: who.codes.join(', ') });
        }, failed);
      } else if (kind === 'name') {
        // Only the account's name: one small request, and nothing is concluded from
        // an answer without one (that is what "who" is for).
        timedFetch('/api/me.json?raw_json=1', { credentials: 'same-origin', cache: 'no-store' }, 15000).then(function (response) {
          if (response.status === 429) noteSlow();
          return response.json().then(function (json) {
            var data = json && json.data;
            var name = (data && typeof data.name === 'string' && USER_NAME.test(data.name)) ? data.name : '';
            if (name) rememberMe(name);
            answer({ ok: !!name, status: response.status, name: name });
          });
        }).catch(function () { answer({ ok: false, status: 0, problem: 'network' }); });
      } else if (kind === 'subs') {
        subsStep(arg || {}).then(answer, failed);
      } else if (kind === 'wipe') {
        wipeAll().then(function () { answer({ ok: true }); }, failed);
      } else if (kind === 'logout') {
        sendLogOut().then(answer, failed);
      } else {
        answer({ ok: false, status: 0, problem: 'unknown job' });
      }
    } catch (e) {
      failed();
    }
    return 'ok';
  }

  // What the app itself may ask of this page.
  window.__ember = {
    job: job, subscribe: subscribe, viewerAsk: viewerAsk,
    refreshPost: refreshPost, clearCache: clearCache, sideAsk: sideAsk,
    setTheme: setTheme, setOptions: setOptions, toTop: toTop, setBack: setBack,
    userAsk: userAsk, userAct: userAct, fellBack: fellBack,
    rulesAsk: rulesAsk, sampleAsk: sampleAsk, sampleScrub: scrubSample,
    inlineFound: inlineFound, setReadKey: setReadKey, addRead: addRead, askReadAgain: askReadAgain,
    feedAgain: feedAgain
  };

  // ------------------------------------------ Reddit's own preferences pages

  // Settings > "Reddit preferences" opens Reddit's own page for your account's
  // options, and the tabs along its top lead to more of them (apps, RSS feeds,
  // friends, blocked, password/email, delete). Reddit draws them for a desktop.
  // ember.css lays them out again for a phone (see "Reddit's own preferences pages"
  // there); that part of the stylesheet only applies to a page marked here, which is
  // done straight away, before the page has arrived, so the desktop layout never
  // flashes by. The rest of this section is what a stylesheet cannot do: the Save
  // button that stays at the bottom of the screen and says what happened, lists that
  // open in the app's own colours, and keeping a pull-to-refresh from wiping changes
  // that have not been saved.
  var PREFS_PATH = /^\/prefs(?:\/|$)/;
  var onPrefs = PREFS_PATH.test(HOME_PATH);
  // Which tab this is: "options" for /prefs/ itself, otherwise the word in the address.
  var prefsTab = '';
  if (onPrefs) {
    prefsTab = (HOME_PATH.split('/')[2] || 'options').toLowerCase().replace(/[^a-z0-9]/g, '') || 'options';
    if (prefsTab === 'delete') prefsTab = 'deactivate';
  }

  function markPrefsPage() {
    var root = doc.documentElement;
    if (!root) return false;
    root.classList.add('ember-prefs');
    root.classList.add('ember-prefs-' + prefsTab);
    return true;
  }

  if (onPrefs && !markPrefsPage()) {
    // The page is so new that it has no root element yet (see addStyle above).
    var waitForPrefsRoot = new MutationObserver(function () {
      if (markPrefsPage()) waitForPrefsRoot.disconnect();
    });
    waitForPrefsRoot.observe(doc, { childList: true });
  }

  /** Reddit writes these pages in small letters; a heading of Ember's own starts with a capital. */
  function capital(text) {
    text = (text || '').replace(/\s+/g, ' ').trim();
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
  }

  /** The tabs are a row you swipe sideways: the one you are on is brought into view. */
  function showPrefsTab() {
    var menu = doc.querySelector('#header ul.tabmenu') || doc.querySelector('ul.tabmenu');
    if (!menu) return;
    var on = menu.querySelector('li.selected');
    if (!on) {
      // Reddit did not say which tab this is: it is the one that leads to this address.
      var here = HOME_PATH.replace(/\/+$/, '');
      var links = menu.querySelectorAll('li > a[href]');
      for (var i = 0; i < links.length && !on; i++) {
        var to = parseUrl(links[i].getAttribute('href'));
        if (to && to.pathname.replace(/\/+$/, '') === here) on = links[i].parentNode;
      }
      if (on) on.classList.add('selected');
    }
    if (!on) return;
    var box = menu.getBoundingClientRect();
    var tab = on.getBoundingClientRect();
    menu.scrollLeft += (tab.left + tab.width / 2) - (box.left + box.width / 2);
  }

  // ---- lists to choose from

  function optionText(option) {
    return (option.label || option.textContent || '').replace(/\s+/g, ' ').trim();
  }

  /**
   * What a list is for, as the heading over its choices: the words around it
   * ("Display ... links at once"), or else the name of the group it is in.
   */
  function prefsListTitle(select) {
    var label = select.labels && select.labels[0];
    if (label && capital(label.textContent)) return capital(label.textContent);
    var words = '';
    var nodes = select.parentNode ? select.parentNode.childNodes : [];
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i] === select) words += ' … ';
      else if (nodes[i].nodeType === 3) words += nodes[i].nodeValue;
    }
    words = capital(words).replace(/\s*…$/, '');
    if (/[A-Za-z]/.test(words) && words.length <= 48) return words;
    var row = select.closest('tr');
    var head = row && row.querySelector('th');
    return (head && capital(head.textContent)) || 'Choose one';
  }

  // Each of Reddit's lists (the language, how many links, the order of comments) is
  // swapped for a button that opens a list of Ember's own. The list Android opens
  // for one of Reddit's does not follow the theme. Reddit's list stays in the page,
  // out of sight, and is what gets sent: choosing from Ember's list sets it.
  function setUpPrefsList(select) {
    if (select.multiple || select.size > 1 || select.classList.contains('ember-prefs-picked')) return;
    var chosen = select.options[select.selectedIndex];
    var pick = el('button', 'ember-prefs-pick', chosen ? optionText(chosen) : '');
    pick.type = 'button';
    pick.disabled = select.disabled;
    pick.setAttribute('aria-haspopup', 'listbox');
    pick.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      if (select.disabled) return;
      openSheet(prefsListTitle(select), function (list, close) {
        var current = null;
        function row(option) {
          var item = el('button', 'ember-sheet-row', optionText(option));
          item.type = 'button';
          item.disabled = option.disabled;
          if (option.selected) {
            item.classList.add('ember-sheet-on');
            current = item;
          }
          item.addEventListener('click', function (ev) {
            ev.preventDefault();
            close();
            if (option.selected) return;
            option.selected = true;
            // Told the way a real choice is, so Reddit's own scripts and Ember both hear of it.
            select.dispatchEvent(new Event('input', { bubbles: true }));
            select.dispatchEvent(new Event('change', { bubbles: true }));
          });
          list.appendChild(item);
        }
        for (var c = select.firstElementChild; c; c = c.nextElementSibling) {
          if (c.tagName === 'OPTGROUP') {
            list.appendChild(el('div', 'ember-prefs-sheet-group', c.label || ''));
            for (var o = c.firstElementChild; o; o = o.nextElementSibling) if (o.tagName === 'OPTION') row(o);
          } else if (c.tagName === 'OPTION') {
            row(c);
          }
        }
        // A long list (the languages) opens at the one that is chosen.
        if (current) {
          setTimeout(function () {
            var box = list.getBoundingClientRect();
            var at = current.getBoundingClientRect();
            list.scrollTop += (at.top + at.height / 2) - (box.top + box.height / 2);
          }, 0);
        }
      });
    });
    select.parentNode.insertBefore(pick, select.nextSibling);
    select.classList.add('ember-prefs-picked');
    select.__emberPick = pick;
  }

  /** Keeps a button's words in step with the list behind it. */
  function refreshPrefsList(select) {
    var pick = select.__emberPick;
    if (!pick) return;
    var chosen = select.options[select.selectedIndex];
    var words = chosen ? optionText(chosen) : '';
    if (pick.textContent !== words) pick.textContent = words;
    if (pick.disabled !== select.disabled) pick.disabled = select.disabled;
  }

  // ---- small repairs to what Reddit drew

  var prefsLabels = 0;

  /**
   * A tick box with bare words after it and no label of its own: the words are
   * made its label, so they line up beside the box and a tap on them counts.
   */
  function labelPrefsTick(input) {
    if (input.labels && input.labels.length) return;
    var words = [];
    var said = '';
    for (var n = input.nextSibling; n; n = n.nextSibling) {
      if (n.nodeType === 3) {
        said += n.nodeValue;
      } else if (n.nodeType === 1 && /^(A|B|I|EM|STRONG|SPAN|SMALL|CODE)$/.test(n.tagName) &&
          !n.matches('.details, .error, .status, .gray, .little') && !n.querySelector('input, select, textarea, button')) {
        said += n.textContent;
      } else {
        break;
      }
      words.push(n);
    }
    if (!said.trim()) return;
    var label = el('label');
    input.parentNode.insertBefore(label, words[0]);
    for (var i = 0; i < words.length; i++) label.appendChild(words[i]);
    if (!input.id) input.id = 'ember-prefs-tick-' + (++prefsLabels);
    label.htmlFor = input.id;
  }

  // Words in the line Reddit writes beside a button once it has sent a form.
  var PREFS_SAID_NO = /\b(error|invalid|wrong|incorrect|fail|unable|denied|cannot|can.t|could ?n.t|does ?n.t|do(es)? not|did ?n.t|not |too |try again|required|need)/i;
  var PREFS_SAID_YES = /\b(updated|saved|sent|added|created|removed|deleted|verified|changed|success|done)\b/i;

  /** Everything on the page that is tidied by hand. Safe to run again whenever Reddit changes the page. */
  function tidyPrefs(content) {
    var i;
    var lists = content.querySelectorAll('select');
    for (i = 0; i < lists.length; i++) {
      try {
        setUpPrefsList(lists[i]);
        refreshPrefsList(lists[i]);
      } catch (e) { /* Reddit's own list stays, in the app's colours */ }
    }
    var ticks = content.querySelectorAll('input[type="checkbox"], input[type="radio"]');
    for (i = 0; i < ticks.length; i++) {
      try { labelPrefsTick(ticks[i]); } catch (e) { /* left as it is */ }
    }
    // The box for a note about a friend has nothing to say what it is for.
    var notes = content.querySelectorAll('form.rel-note input[name="note"]:not([placeholder])');
    for (i = 0; i < notes.length; i++) notes[i].placeholder = 'Add a note';
    // "are you sure? yes / no": the stroke between the two buttons goes.
    var asks = content.querySelectorAll('form.toggle .option');
    for (i = 0; i < asks.length; i++) {
      for (var n = asks[i].firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3 && n.nodeValue.trim() === '/') n.nodeValue = ' ';
      }
    }
    // What Reddit wrote beside a button: good news in one colour, bad news in another.
    var lines = content.querySelectorAll('.status');
    for (i = 0; i < lines.length; i++) {
      var said = lines[i].textContent.trim();
      var bad = !!said && PREFS_SAID_NO.test(said);
      var good = !!said && !bad && PREFS_SAID_YES.test(said);
      // Reddit has just said yes to a form it sent by itself: what the form holds
      // now is what Reddit has, so it no longer counts as "not saved yet".
      if (good && !lines[i].classList.contains('ember-prefs-ok')) rebasePrefs(lines[i].closest('form'));
      if (lines[i].classList.contains('ember-prefs-ok') !== good) lines[i].classList.toggle('ember-prefs-ok', good);
      if (lines[i].classList.contains('ember-prefs-bad') !== bad) lines[i].classList.toggle('ember-prefs-bad', bad);
    }
  }

  // ---- changes that are not saved yet

  /** Takes what a form holds now as what Reddit has. */
  function rebasePrefs(form) {
    if (!form) return;
    var fields = form.querySelectorAll('input, select, textarea');
    for (var i = 0; i < fields.length; i++) {
      var field = fields[i];
      var type = (field.getAttribute('type') || '').toLowerCase();
      if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset' || type === 'image' || type === 'file') continue;
      if (type === 'checkbox' || type === 'radio') {
        field.defaultChecked = field.checked;
      } else if (field.tagName === 'SELECT') {
        for (var j = 0; j < field.options.length; j++) field.options[j].defaultSelected = field.options[j].selected;
      } else {
        field.defaultValue = field.value;
      }
    }
  }

  /** Is anything on the page different from what Reddit sent? */
  function prefsChanged(content) {
    var fields = content.querySelectorAll('input, select, textarea');
    for (var i = 0; i < fields.length; i++) {
      var field = fields[i];
      var type = (field.getAttribute('type') || '').toLowerCase();
      if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset' || type === 'image') continue;
      if (type === 'checkbox' || type === 'radio') {
        if (field.checked !== field.defaultChecked) return true;
      } else if (field.tagName === 'SELECT') {
        var options = field.options;
        var marked = false;
        var j;
        for (j = 0; j < options.length; j++) if (options[j].defaultSelected) marked = true;
        // With none marked, the first is the one Reddit sent chosen.
        for (j = 0; j < options.length; j++) {
          if (options[j].selected !== (marked ? options[j].defaultSelected : j === 0)) return true;
        }
      } else if (type === 'file') {
        if (field.value) return true;
      } else if (field.value !== field.defaultValue) {
        return true;
      }
    }
    return false;
  }

  var prefsDirty = false;
  var prefsBarRest = null;    // puts the Save bar of the options tab back to rest, once it is drawn

  function notePrefsChanges(content) {
    var now = prefsChanged(content);
    if (now === prefsDirty) return;
    prefsDirty = now;
    // A pull must not reload the page and wipe what you changed. (The app forgets
    // this by itself when another page loads.)
    tellApp({ t: 'nopull', on: now });
    if (prefsBarRest) prefsBarRest();
    // "Saved" from last time no longer holds once something has been changed again.
    var saved = now && content.querySelector('.ember-prefs-saved');
    if (saved) saved.remove();
  }

  // ---- the Save button of the options tab

  var PREFS_SAVED_KEY = 'ember-prefs-saved';
  var PREFS_DONE = /\b(preferences|options|settings)\b.{0,30}\b(updated|saved)\b/i;
  var PREFS_NOT_DONE = /\b(not|n't|unable|fail|failed|error|problem)\b/i;

  /** Is "done" in an address, the mark Reddit leaves there after saving? */
  function prefsDoneIn(search) {
    try {
      var asked = new URLSearchParams(search);
      return asked.has('done') && !/^(false|0|no)$/i.test(asked.get('done'));
    } catch (e) {
      return false;
    }
  }

  /** Reddit's own line saying the preferences were saved, wherever in a page it is. */
  function prefsDoneLine(page) {
    var lines = page.querySelectorAll('.green, .infobar, .saved, .success');
    for (var i = 0; i < lines.length; i++) {
      var said = lines[i].textContent.replace(/\s+/g, ' ').trim();
      if (said.length < 120 && PREFS_DONE.test(said) && !PREFS_NOT_DONE.test(said) && !lines[i].querySelector('input, select, textarea')) return lines[i];
    }
    return null;
  }

  /** The form on the options tab: the one Reddit says saves the options, or else the largest. */
  function findPrefsForm(content) {
    var forms = content.querySelectorAll('form');
    var best = null;
    var most = 0;
    for (var i = 0; i < forms.length; i++) {
      var form = forms[i];
      if ((form.getAttribute('method') || '').toLowerCase() !== 'post') continue;
      if (!form.querySelector('input[type="submit"], button[type="submit"], button:not([type])')) continue;
      if (/\/post\/options\b/.test(form.getAttribute('action') || '')) return form;
      var size = form.querySelectorAll('input:not([type="hidden"]), select, textarea').length;
      if (size > most) {
        most = size;
        best = form;
      }
    }
    return best;
  }

  /**
   * Reddit's own Save button is a small one at the very end of a long page, and
   * pressing it loads another page. Ember draws its own: a wide button that stays
   * at the bottom of the screen. It sends the form itself, so that when Reddit
   * cannot be reached you stay on the page with your changes and are told, and
   * once Reddit has saved them the page is loaded afresh and says so.
   */
  function setUpPrefsSave(content) {
    var form = findPrefsForm(content);
    if (!form || form.querySelector('.ember-prefs-bar')) return;
    var label = '';
    var own = form.querySelectorAll('input[type="submit"], button[type="submit"], button:not([type])');
    for (var i = 0; i < own.length; i++) {
      if (!label) label = capital(own[i].value || own[i].textContent);
      // Reddit's button goes, with the table row it has to itself.
      var row = own[i].closest('tr');
      var alone = row && form.contains(row) &&
        !row.querySelector('select, textarea, input:not([type="submit"]):not([type="hidden"])');
      (alone ? row : own[i]).classList.add('ember-prefs-gone');
    }
    label = label || 'Save options';

    var bar = el('div', 'ember-prefs-bar');
    var note = el('div', 'ember-prefs-bar-note');
    note.setAttribute('role', 'status');
    var button = el('button', 'ember-prefs-save', label);
    button.type = 'submit';
    bar.appendChild(note);
    bar.appendChild(button);
    form.appendChild(bar);
    doc.documentElement.classList.add('ember-prefs-has-bar');
    // The page keeps as much room free at its end as the bar is tall, so the bar
    // never covers the last option. The bar grows when it has something to say.
    if (window.ResizeObserver) {
      new ResizeObserver(function () {
        var tall = Math.ceil(bar.getBoundingClientRect().height);
        if (tall > 0) doc.documentElement.style.setProperty('--ember-prefs-bar', tall + 'px');
      }).observe(bar);
    }

    var busy = false;
    var plain = false;       // sending the form Reddit's own way, by loading a page
    var problem = '';
    var timer = 0;

    function rest(words) {
      if (typeof words === 'string') problem = words;
      if (busy) return;
      button.textContent = label;
      bar.classList.remove('ember-prefs-busy');
      bar.classList.toggle('ember-prefs-failed', !!problem);
      note.textContent = problem || (prefsDirty ? 'You have changes that are not saved yet.' : '');
    }
    prefsBarRest = rest;

    function failed(words) {
      clearTimeout(timer);
      busy = false;
      plain = false;
      rest(words);
    }

    /** Reddit's own way: the form is sent and the page it answers with is shown. */
    function sendPlain() {
      plain = true;
      try {
        HTMLFormElement.prototype.submit.call(form);
      } catch (e) {
        failed('That could not be sent. Your changes are still here; try again.');
        return;
      }
      // Should no page ever arrive, the button must not stay on "Saving…".
      clearTimeout(timer);
      timer = setTimeout(function () { failed('Reddit has not answered. Your changes are still here; try again.'); }, 30000);
    }

    function send() {
      var address = parseUrl(form.getAttribute('action') || location.href);
      var fields;
      try {
        fields = new URLSearchParams(new FormData(form)).toString();
      } catch (e) {
        fields = null;
      }
      if (!address || address.origin !== location.origin || fields === null) {
        sendPlain();
        return;
      }
      timedFetch(address.href, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: fields
      }, 25000).then(function (response) {
        if (response.status === 429) {
          noteSlow();
          failed('Reddit asked us to slow down, so nothing was saved. Wait a few minutes, then try again.');
          return;
        }
        if (!response.ok) {
          failed('Reddit did not save that (error ' + response.status + '). Your changes are still here; try again.');
          return;
        }
        // Reddit answers a save by sending the browser back to the preferences, with
        // "done" in the address and a line on the page saying they were updated.
        var landed = parseUrl(response.url);
        var back = !!landed && landed.origin === location.origin && PREFS_PATH.test(landed.pathname);
        return response.text().then(function (html) {
          var done = back && prefsDoneIn(landed.search);
          if (back && !done) {
            try { done = !!prefsDoneLine(new DOMParser().parseFromString(html, 'text/html')); } catch (e) { done = false; }
          }
          if (done) {
            // Saved. That page is loaded in place of this one, so it shows what
            // Reddit now holds, and it is the one that says "saved" (see showPrefsSaved).
            try { sessionStorage.setItem(PREFS_SAVED_KEY, String(Date.now())); } catch (e) { /* storage is switched off */ }
            tellApp({ t: 'nopull', on: false });
            location.replace(landed.href);
            return;
          }
          // Reddit answered some other way (a page asking you to log in, say). Ember
          // does not guess: the form is sent again Reddit's own way, and the page
          // Reddit answers with is shown.
          sendPlain();
        });
      }).catch(function () {
        if (navigator.onLine === false) {
          failed('You are offline, so nothing was saved. Your changes are still here; try again when you are connected.');
          return;
        }
        // No answer came back. Either Reddit cannot be reached, or it answered in a
        // way a page's script is not shown (by sending the browser to another site,
        // such as its login page). One small question tells the two apart: when
        // Reddit can be reached, the form is sent its own way and its page is shown.
        var unreachable = function () {
          failed('Could not reach Reddit, so nothing was saved. Your changes are still here; try again.');
        };
        timedFetch('/api/me.json?raw_json=1', { credentials: 'same-origin', cache: 'no-store' }, 8000).then(function (response) {
          if (response.ok) sendPlain();
          else unreachable();
        }, unreachable);
      });
    }

    form.addEventListener('submit', function (event) {
      // Already being sent Reddit's own way: a further tap must not send it again.
      if (plain) {
        event.preventDefault();
        return;
      }
      if (busy) {
        event.preventDefault();
        return;
      }
      busy = true;
      problem = '';
      button.textContent = 'Saving…';
      bar.classList.add('ember-prefs-busy');
      bar.classList.remove('ember-prefs-failed');
      note.textContent = '';
      if (form.getAttribute('onsubmit')) {
        // Reddit's own script sends this form and stays on the page; it writes what
        // happened beside its own button. The bar goes back to rest by itself.
        clearTimeout(timer);
        timer = setTimeout(function () { failed(''); }, 4000);
        return;
      }
      event.preventDefault();
      send();
    });

    // Back to this page from another one: it is shown as it was left, which must
    // not be in the middle of saving.
    window.addEventListener('pageshow', function (event) {
      if (event.persisted) failed('');
    });
  }

  /**
   * After a save Reddit sends the browser back to the page with "done" in the
   * address, and writes a line saying the preferences were updated. Ember says it
   * more plainly, once: a line at the top and the short message at the bottom. The
   * mark is then taken out of the address, so pulling down to refresh does not
   * say "saved" a second time.
   */
  function showPrefsSaved(content) {
    var flagged = prefsDoneIn(location.search);
    var noted = false;
    try {
      var at = parseInt(sessionStorage.getItem(PREFS_SAVED_KEY) || '', 10);
      sessionStorage.removeItem(PREFS_SAVED_KEY);
      noted = at > 0 && Date.now() - at < 60000;
    } catch (e) { /* storage is switched off */ }
    var own = prefsDoneLine(content);
    if (!flagged && !noted && !own) return;
    if (own) own.classList.add('ember-prefs-gone');
    var banner = el('div', 'ember-prefs-saved', 'Your preferences have been saved.');
    banner.setAttribute('role', 'status');
    content.insertBefore(banner, content.firstChild);
    toast('Preferences saved');
    if (flagged) {
      try {
        var search = new URLSearchParams(location.search);
        search.delete('done');
        var rest = search.toString();
        history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
        // The page's own address is now the tidy one (see the "popstate" handler).
        HOME_SEARCH = location.search;
      } catch (e) { /* the address stays as it is */ }
    }
  }

  function setUpPrefs() {
    if (!onPrefs || isShell || !doc.body) return;
    var content = doc.querySelector('body > .content') || doc.querySelector('div.content');
    try { showPrefsTab(); } catch (e) { /* the tabs stay where they are */ }
    window.addEventListener('load', function () {
      try { showPrefsTab(); } catch (e) { /* ignore */ }
    });
    if (!content) return;
    try { tidyPrefs(content); } catch (e) { /* the page stays as the stylesheet drew it */ }
    if (prefsTab === 'options') {
      try { setUpPrefsSave(content); } catch (e) { /* Reddit's own Save button stays */ }
      try { showPrefsSaved(content); } catch (e) { /* ignore */ }
    }
    function changed() {
      try {
        var lists = content.querySelectorAll('select');
        for (var i = 0; i < lists.length; i++) refreshPrefsList(lists[i]);
        notePrefsChanges(content);
      } catch (e) { /* ignore */ }
    }
    content.addEventListener('input', changed, true);
    content.addEventListener('change', changed, true);
    // Coming Back to this page, the browser puts back what the boxes held, after the
    // page has loaded and without saying so. Looked at again then, so that what is
    // shown, the "not saved yet" line and what Save would send all agree.
    window.addEventListener('pageshow', function () { changed(); setTimeout(changed, 0); });
    window.addEventListener('load', function () { setTimeout(changed, 0); });
    // "revoke access" turns into "are you sure? yes / no" on the spot, so a second
    // quick tap in the same place could land on "yes". For a moment after the
    // question appears, "yes" does not answer.
    var askedAt = 0;
    content.addEventListener('click', function (event) {
      var target = event.target;
      if (!target || !target.closest) return;
      if (target.closest('.togglebutton')) { askedAt = Date.now(); return; }
      if (target.closest('form.toggle a.yes, .option a.yes') && Date.now() - askedAt < 700) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
      }
    }, true);
    // Reddit's scripts change these pages after they have loaded (a new friend's
    // row, the answer beside a button, a box they empty once it is sent).
    var soon = 0;
    new MutationObserver(function () {
      clearTimeout(soon);
      soon = setTimeout(function () {
        try { tidyPrefs(content); } catch (e) { /* ignore */ }
        changed();
      }, 60);
    }).observe(content, { childList: true, subtree: true, characterData: true });
  }

  // ------------------------------- Reddit's pages that are not old Reddit

  // Logging in happens on Reddit's own login page, which is not part of old
  // Reddit and is built quite differently (its pieces are closed boxes that an
  // ordinary stylesheet cannot reach into). This part runs there, and on any
  // other page of Reddit's that is not old Reddit, and does three things:
  //
  //   1. Colours the page from the theme in use: the page, its buttons, the boxes
  //      you type in and its links. Reddit's own colour settings are filled in
  //      with the theme's colours, the same rules are added inside every one of
  //      the closed boxes, and whatever is still in a colour of Reddit's own
  //      afterwards is found by looking at each thing on the page and repainted.
  //   2. On the login pages, hides the ways of signing in that cannot work inside
  //      an app (Google and Apple refuse to run in an embedded page, and a link
  //      sent by email would open in the phone's browser, not here).
  //   3. Keeps the page from being wider than the screen.
  //   4. Shows nothing of the page until the first three are done (only the
  //      theme's background), so Reddit's own look never flashes by.
  //   5. In the app's login screen: takes away the "close" button (there is
  //      nothing to close to), closes the gaps left by what was hidden, and lays
  //      the page out from the top in one piece, pulled together until it fits the
  //      screen without scrolling where it can.
  //
  // It never reads what you type. It looks only at colours, and at the words on
  // buttons to tell which button is which.
  function otherRedditPage() {
    var d = document;
    if (!/(^|\.)reddit\.com$/.test(location.hostname)) return;
    if (window.__emberOther) {
      try { window.__emberOther(window.__emberTheme); } catch (e) { /* the page stays as it was */ }
      return;
    }
    var AUTH = /^\/(login|register|account|password|resetpassword|forgot|verification|verify|svc)(\/|$)/i;
    var PRIMARY = /^(log ?in|sign ?in|sign ?up|continue|next|submit|verify|send|reset password|save|done|confirm)$/i;
    var BY_GOOGLE = /\bgoogle\b/i;
    var BY_APPLE = /\bapple\b/i;
    var BY_LINK = /(one[- ]time|magic|sign[- ]?in|log[- ]?in|email)[^.]{0,24}\blink\b/i;
    var NAMES = ['bg', 'card', 'raised', 'line', 'text', 'muted', 'link', 'accent', 'on-accent', 'danger', 'good'];
    var theme = null;
    var colours = null;       // the theme's colours as written: { bg: '#000000', ... }
    var known = null;         // the same as numbers, for comparing: [{ r, g, b }]
    var shared = null;        // one stylesheet used by the page and by every closed box in it
    var styles = [];          // where that is not possible: a <style> in each
    var roots = [];           // the closed boxes found so far
    var told = {};
    var toldCount = 0;
    var runs = 0;
    var timer = 0;
    var CLOSE = /^(close|dismiss)\b/i;
    var CROSS = /^[\u00d7\u2715\u2716\u2573x]$/i;
    var OR = /^(or|or continue with|or log in with|or sign up with)$/i;
    var waiting = false;      // nothing of the page shows yet
    var hidAny = false;       // a way of signing in has been hidden on this page
    var gaps = [];            // boxes hidden because they were left showing nothing
    var flat = null;          // the boxes already laid out from the top (see fit)
    var looked = null;        // the boxes looked at for that in this pass
    var toldTall = false;
    var squeezed = null;      // how far each thing's spacing has been pulled in
    var level = 0;
    var tallest = 0;          // the screen's height without the keyboard

    /** A line for Settings > Diagnostics. The app only ever shows it there. */
    function tell(text) {
      if (told[text] || toldCount >= 24) return;
      told[text] = true;
      toldCount++;
      try {
        if (window.EmberLogin) window.EmberLogin.postMessage(JSON.stringify({ t: 'loginnote', text: String(text).slice(0, 160) }));
      } catch (e) { /* nobody is listening */ }
    }

    function read(next) {
      var vars = next && next.vars;
      if (!vars || typeof vars !== 'object') return false;
      var plain = /^(#[0-9a-fA-F]{3,8}|rgba?\([0-9., ]{5,40}\))$/;
      var found = {};
      for (var i = 0; i < NAMES.length; i++) {
        var value = vars['--' + NAMES[i]];
        if (typeof value !== 'string' || !plain.test(value)) return false;
        found[NAMES[i]] = value;
      }
      theme = next;
      colours = found;
      known = null;
      return true;
    }

    function isAuth() { return !!window.__emberLoginView || AUTH.test(location.pathname); }

    // In the app's login screen: a page of old Reddit that says you are logged in
    // means the login has gone through. The app is told (it then checks for itself).
    var toldIn = false;
    function lookForLogin() {
      if (toldIn || !window.__emberLoginView || location.hostname !== 'old.reddit.com') return;
      if (!d.body || !d.body.classList.contains('loggedin')) return;
      toldIn = true;
      try {
        var who = d.querySelector('#header-bottom-right .user a');
        var name = who ? who.textContent.trim() : '';
        if (window.EmberLogin) {
          window.EmberLogin.postMessage(JSON.stringify({ t: 'loggedin', name: /^[A-Za-z0-9_-]{2,24}$/.test(name) ? name : '' }));
        }
      } catch (e) { /* the app also watches the address and the cookie's name */ }
    }

    function build() {
      var c = colours;
      var on = c['on-accent'];
      // Reddit's own colour settings, by the names its newer pages use.
      var tokens = {
        'neutral-background': c.bg, 'neutral-background-weak': c.card, 'neutral-background-medium': c.raised,
        'neutral-background-strong': c.raised, 'neutral-background-hover': c.raised, 'neutral-background-selected': c.raised,
        'neutral-background-container': c.card,
        'neutral-border': c.line, 'neutral-border-weak': c.line, 'neutral-border-medium': c.line, 'neutral-border-strong': c.muted,
        'neutral-content': c.text, 'neutral-content-weak': c.muted, 'neutral-content-strong': c.text, 'neutral-content-disabled': c.muted,
        'secondary': c.text, 'secondary-hover': c.text, 'secondary-background': c.raised, 'secondary-background-hover': c.raised,
        'secondary-background-selected': c.raised, 'secondary-onBackground': c.text, 'secondary-plain': c.text,
        'secondary-plain-hover': c.text, 'secondary-weak': c.muted,
        'primary': c.accent, 'primary-hover': c.accent, 'primary-visited': c.accent, 'primary-background': c.accent,
        'primary-background-hover': c.accent, 'primary-onBackground': on, 'primary-plain': c.accent, 'primary-plain-hover': c.accent,
        'brand-background': c.accent, 'brand-background-hover': c.accent, 'brand-onBackground': on, 'brand-foreground': c.accent,
        'global-brand-orangered': c.accent, 'identity-coreprimary': c.accent,
        'a-default': c.accent, 'a-hover': c.accent, 'a-visited': c.accent,
        'tone-1': c.text, 'tone-2': c.muted, 'tone-3': c.muted, 'tone-4': c.line, 'tone-5': c.raised, 'tone-6': c.card, 'tone-7': c.bg,
        'ui-canvas': c.bg, 'ui-modalbackground': c.card,
        'interactive-background-disabled': c.raised, 'interactive-content-disabled': c.muted, 'interactive-focused': c.accent,
        'input-secondary': c.raised, 'input-secondary-hover': c.raised,
        'danger-content': c.danger, 'danger-background': c.danger, 'success-content': c.good
      };
      var lines = ['color-scheme:' + (theme.light ? 'light' : 'dark')];
      for (var name in tokens) lines.push('--color-' + name + ':' + tokens[name] + ' !important');
      var css = ':root,:host{' + lines.join(';') + '}' +
        'html,body{background:' + c.bg + ' !important;color:' + c.text + ' !important;max-width:100vw !important;overflow-x:hidden !important}' +
        'img,svg,video,iframe,input,textarea,select,button{max-width:100% !important}' +
        '.ember-hidden{display:none !important}' +
        // Nothing shows until the page has been coloured and tidied (see uncover).
        // Not "!important": the rule runs out by itself after six seconds, should
        // this script ever stop half-way, and that could not outrank it.
        'html.ember-wait body{visibility:hidden;opacity:0;animation:ember-uncover 1ms linear 6s forwards}' +
        '@keyframes ember-uncover{to{visibility:visible;opacity:1}}';
      if (!window.__emberLoginView) {
        // (The app's login screen has a turning circle of its own.)
        css += 'html.ember-wait::after{content:"";position:fixed;left:50%;top:38%;width:28px;height:28px;margin:-14px 0 0 -14px;' +
          'box-sizing:border-box;border:3px solid ' + c.line + ';border-top-color:' + c.accent + ';border-radius:50%;opacity:0;' +
          'animation:ember-turn .8s linear infinite,ember-appear .2s ease .45s forwards}' +
          '@keyframes ember-turn{to{transform:rotate(360deg)}}@keyframes ember-appear{to{opacity:1}}';
      }
      if (isAuth()) {
        css +=
          // Signing in through Google or Apple cannot work inside an app: their
          // buttons, and the box Google floats over the page, never show.
          'iframe[src*="accounts.google.com"],iframe[src*="appleid.apple.com"],#credential_picker_container,#credential_picker_iframe,' +
            '#g_id_onload,.g_id_signin,[id^="gsi_"]{display:none !important}' +
          // In the app's login screen there is nothing to close the login page to.
          (window.__emberLoginView ? 'button[aria-label="Close" i],a[aria-label="Close" i],[role="button"][aria-label="Close" i]{display:none !important}' : '') +
          'a,a:visited,a:hover{color:' + c.accent + ' !important}' +
          'input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=submit]):not([type=button]),textarea,select{' +
            'background-color:' + c.raised + ' !important;color:' + c.text + ' !important;border-color:' + c.line + ' !important;caret-color:' + c.accent + ' !important}' +
          'input::placeholder,textarea::placeholder{color:' + c.muted + ' !important;opacity:1 !important}' +
          'input:-webkit-autofill,input:-webkit-autofill:focus{-webkit-text-fill-color:' + c.text + ' !important;' +
            '-webkit-box-shadow:0 0 0 1000px ' + c.raised + ' inset !important;caret-color:' + c.accent + ' !important}' +
          'button,[role="button"],input[type=submit],input[type=button]{background-color:' + c.raised + ' !important;color:' + c.text + ' !important;border-color:' + c.line + ' !important}' +
          'button.ember-primary,[role="button"].ember-primary,input.ember-primary,button[type=submit],input[type=submit]{' +
            'background-color:' + c.accent + ' !important;color:' + on + ' !important;border-color:' + c.accent + ' !important}' +
          'button.ember-primary *,button[type=submit] *,[role="button"].ember-primary *{color:' + on + ' !important}' +
          'button[disabled],button[aria-disabled="true"]{opacity:.55 !important}' +
          '*{-webkit-tap-highlight-color:transparent}';
      }
      if (window.__emberLoginView) {
        // The page itself is what scrolls, when anything has to (see fit).
        css += 'html,body{height:auto !important;min-height:0 !important;max-height:none !important;overflow-y:auto !important;' +
          'position:static !important;margin:0 !important}';
      }
      return css;
    }

    function adopt(root) {
      var css = build();
      try {
        if (!shared && typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in d && 'replaceSync' in CSSStyleSheet.prototype) {
          shared = new CSSStyleSheet();
          shared.replaceSync(css);
        }
        if (shared) {
          var have = root.adoptedStyleSheets || [];
          for (var i = 0; i < have.length; i++) if (have[i] === shared) return;
          root.adoptedStyleSheets = Array.prototype.slice.call(have).concat([shared]);
          return;
        }
      } catch (e) { shared = null; }
      // The older way: a <style> of our own in the page and in each closed box.
      var parent = root === d ? (d.head || d.documentElement) : root;
      if (!parent) return;
      var style = d.createElement('style');
      style.setAttribute('data-ember', 'other');
      style.textContent = css;
      parent.appendChild(style);
      styles.push(style);
    }

    function restyle() {
      var css = build();
      if (shared) { try { shared.replaceSync(css); } catch (e) { /* keep the old colours */ } }
      for (var i = 0; i < styles.length; i++) styles[i].textContent = css;
      var root = d.documentElement;
      if (root) {
        // Reddit's own switch between its light and dark looks.
        root.classList.toggle('theme-dark', !theme.light);
        root.classList.toggle('theme-light', !!theme.light);
      }
    }

    // ---- colours as numbers

    function parse(text) {
      var m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,\/]\s*([\d.]+%?))?\s*\)$/.exec(text || '');
      if (!m) return null;
      var alpha = m[4] === undefined ? 1 : (/%$/.test(m[4]) ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
      return { r: +m[1], g: +m[2], b: +m[3], a: alpha };
    }

    function learn() {
      if (known || !d.body) return !!known;
      var probe = d.createElement('span');
      probe.style.display = 'none';
      d.body.appendChild(probe);
      known = {};
      for (var i = 0; i < NAMES.length; i++) {
        probe.style.color = colours[NAMES[i]];
        known[NAMES[i]] = parse(getComputedStyle(probe).color);
      }
      probe.remove();
      return true;
    }

    function near(a, b) {
      return !!a && !!b && Math.abs(a.r - b.r) < 7 && Math.abs(a.g - b.g) < 7 && Math.abs(a.b - b.b) < 7;
    }

    function fromTheme(c) {
      for (var name in known) if (near(c, known[name])) return true;
      return false;
    }

    function strength(c) {
      var max = Math.max(c.r, c.g, c.b);
      var min = Math.min(c.r, c.g, c.b);
      return max === 0 ? 0 : (max - min) / max;
    }

    function hue(c) {
      var max = Math.max(c.r, c.g, c.b);
      var min = Math.min(c.r, c.g, c.b);
      if (max === min) return 0;
      var h = max === c.r ? (c.g - c.b) / (max - min) : (max === c.g ? 2 + (c.b - c.r) / (max - min) : 4 + (c.r - c.g) / (max - min));
      return (h * 60 + 360) % 360;
    }

    function light(c) { return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255; }

    function above(node) {
      var parent = node.parentNode;
      if (parent && parent.nodeType === 11 && parent.host) return parent.host;      // out of a closed box, to the thing that holds it
      return (parent && parent.nodeType === 1) ? parent : null;
    }

    /** The colour actually behind a thing: its own background, or the nearest one behind it. */
    function behind(node) {
      for (var n = node, i = 0; n && i < 40; n = above(n), i++) {
        var c = parse(getComputedStyle(n).backgroundColor);
        if (c && c.a > 0.5) return c;
      }
      return known.bg;
    }

    function ownWords(node) {
      for (var c = node.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3 && c.nodeValue.trim()) return true;
      }
      return false;
    }

    var SKIP = /^(SCRIPT|STYLE|LINK|META|HEAD|TITLE|IMG|PICTURE|VIDEO|CANVAS|IFRAME|NOSCRIPT|TEMPLATE|BR|HR)$/;

    /** Repaints whatever in `root` is still in a colour that is not the theme's. */
    function repaint(root) {
      var all = root.querySelectorAll('*');
      var changed = 0;
      for (var i = 0; i < all.length && i < 2500; i++) {
        var node = all[i];
        if (SKIP.test(node.tagName) || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
        var style = getComputedStyle(node);
        if (style.display === 'none') continue;
        var control = node.matches('button, [role="button"], input, textarea, select');
        var back = parse(style.backgroundColor);
        if (back && back.a > 0.5 && !fromTheme(back)) {
          var box = node.getBoundingClientRect();
          var big = box.width >= window.innerWidth * 0.9 && box.height >= window.innerHeight * 0.6;
          var to = (strength(back) > 0.5 && light(back) > 0.25) ? colours.accent
            : (control ? colours.raised : (big || node === d.body ? colours.bg : colours.card));
          node.style.setProperty('background-color', to, 'important');
          changed++;
        }
        if (control || ownWords(node)) {
          var ink = parse(style.color);
          var under = behind(node);
          var wanted = '';
          if (near(under, known.accent)) {
            if (!near(ink, known['on-accent'])) wanted = colours['on-accent'];
          } else if (ink && !fromTheme(ink)) {
            var h = hue(ink);
            if ((node.closest && node.closest('a[href]')) || (strength(ink) > 0.45 && h > 185 && h < 275)) wanted = colours.accent;
            else if (strength(ink) > 0.5 && (h < 20 || h > 340)) wanted = colours.danger;
            else if (ink.a < 0.8 || Math.abs(light(ink) - light(under)) < 0.5) wanted = colours.muted;
            else wanted = colours.text;
          } else if (ink && near(ink, known['on-accent']) && !near(ink, known.text) && !near(under, known.accent)) {
            wanted = colours.text;
          }
          if (wanted) {
            node.style.setProperty('color', wanted, 'important');
            changed++;
          }
        }
        if (parseFloat(style.borderTopWidth) > 0 || parseFloat(style.borderBottomWidth) > 0) {
          var edge = parse(parseFloat(style.borderTopWidth) > 0 ? style.borderTopColor : style.borderBottomColor);
          if (edge && edge.a > 0.3 && !fromTheme(edge)) {
            node.style.setProperty('border-color', colours.line, 'important');
            changed++;
          }
        }
      }
      return changed;
    }

    // ---- the page as it is laid out (through Reddit's closed boxes)

    /** The thing a thing sits in on screen: through a closed box's opening where it has been put in one. */
    function holder(node) {
      if (node.assignedSlot) return node.assignedSlot;
      var parent = node.parentNode;
      if (parent && parent.nodeType === 11 && parent.host) return parent.host;
      return (parent && parent.nodeType === 1) ? parent : null;
    }

    /** What sits in a thing on screen. Null where that cannot be seen from outside. */
    function held(node) {
      if (node.tagName === 'SLOT' && node.assignedElements) {
        var put = node.assignedElements();
        return put.length ? put : node.children;
      }
      if (node.shadowRoot) return node.shadowRoot.children;
      // One of Reddit's own building blocks that keeps its inside to itself.
      if (node.tagName.indexOf('-') > 0 && !node.children.length) return null;
      return node.children;
    }

    var DRAWN = /^(INPUT|TEXTAREA|SELECT|BUTTON|IMG|PICTURE|VIDEO|CANVAS|IFRAME|OBJECT|SVG|HR)$/i;
    var UNSEEN = /^(SCRIPT|STYLE|LINK|META|TEMPLATE|NOSCRIPT|HEAD|TITLE)$/;

    /** Is there anything to see in this thing: words, a field, a button, a picture? */
    function shows(node, depth) {
      if (node.nodeType !== 1 || UNSEEN.test(node.tagName)) return false;
      if (node.classList.contains('ember-hidden') || node.hidden) return false;
      if (getComputedStyle(node).display === 'none') return false;
      if (DRAWN.test(node.tagName)) return node.type !== 'hidden';
      if (ownWords(node)) return true;
      var inside = held(node);
      if (!inside || depth > 14) return true;        // cannot tell: it is left alone
      for (var i = 0; i < inside.length; i++) if (shows(inside[i], depth + 1)) return true;
      return false;
    }

    /** Something was hidden: whatever held only that, and now shows nothing, is hidden with it. */
    function closeGap(node) {
      var closed = 0;
      for (var up = holder(node), n = 0; up && n < 10; up = holder(up), n++) {
        if (up === d.body || up === d.documentElement || up.tagName === 'FORM' || up.tagName === 'MAIN') break;
        if (up.classList.contains('ember-hidden')) continue;       // closed already
        if (shows(up, 0)) break;
        up.classList.add('ember-hidden');
        if (gaps.indexOf(up) < 0) gaps.push(up);
        closed++;
      }
      if (closed) tell('login page: closed the gap that was left');
    }

    /**
     * The page fills itself in bit by bit. A box that was closed because it showed
     * nothing may since have been given something to show (the form itself, on a
     * page that drew its sign-in buttons first): then it is opened again.
     */
    function reopenGaps() {
      // (Innermost first, the order they were closed in: a box can only show
      // something once the box inside it that holds the new thing is open again.)
      var still = [];
      for (var i = 0; i < gaps.length; i++) {
        var node = gaps[i];
        if (!node.isConnected) continue;
        node.classList.remove('ember-hidden');
        if (!shows(node, 0)) {
          node.classList.add('ember-hidden');
          still.push(node);
        }
      }
      gaps = still;
    }

    function hasControl(node, depth) {
      if (node.nodeType !== 1 || node.classList.contains('ember-hidden')) return false;
      if (node.matches('button, [role="button"], iframe')) return true;
      var inside = held(node);
      if (!inside || depth > 14) return false;
      for (var i = 0; i < inside.length; i++) if (hasControl(inside[i], depth + 1)) return true;
      return false;
    }

    /**
     * The line that says "OR" between the sign-in buttons and the boxes you type in
     * has nothing left to divide once those buttons are hidden: it goes too. It
     * stays where a way of signing in that still works (a phone number) is above it.
     */
    function dividers(root) {
      if (!hidAny) return;
      var all = root.querySelectorAll('*');
      for (var i = 0; i < all.length && i < 3000; i++) {
        var node = all[i];
        if (node.children.length || node.classList.contains('ember-hidden') || !OR.test((node.textContent || '').trim())) continue;
        if (node.closest('button, a, label, [role="button"]')) continue;
        // The whole divider: the word with whatever lines were drawn beside it.
        var whole = node;
        for (var up = holder(node), n = 0; up && n < 6 && up !== d.body && up.tagName !== 'FORM'; up = holder(up), n++) {
          var only = true;
          var inside = held(up) || [];
          for (var k = 0; k < inside.length; k++) {
            if (inside[k] !== whole && shows(inside[k], 0) && !/^(HR)$/.test(inside[k].tagName)) { only = false; break; }
          }
          if (!only) break;
          whole = up;
        }
        if (whole.classList.contains('ember-hidden')) continue;     // taken away on an earlier look
        // What stands above it: the nearest thing that shows, looked for further out if need be.
        var before = null;
        for (var from = whole, out = 0; from && !before && out < 5; from = holder(from), out++) {
          var around = holder(from);
          if (!around || around === d.documentElement) break;
          var beside = held(around) || [];
          for (var b = 0; b < beside.length && beside[b] !== from; b++) if (shows(beside[b], 0)) before = beside[b];
        }
        if (before && hasControl(before, 0)) continue;
        whole.classList.add('ember-hidden');
        closeGap(whole);
        tell('login page: took away the "or" line');
      }
    }

    // ---- fitting on one screen (the app's login screen only)

    function pin(node, name, value) { node.style.setProperty(name, value, 'important'); }

    /** A big box around the form is laid out from its top, at its own height, and scrolls with the page. */
    function flatten(node) {
      if (flat.has(node) || looked.has(node) || node.tagName === 'SLOT') return;
      looked.add(node);
      var style = getComputedStyle(node);
      var box = node.getBoundingClientRect();
      var big = box.height >= tallest * 0.5;
      // (A small box that only clips its corners, or places a label inside a field, is not one of these.)
      var scrolls = /(auto|scroll)/.test(style.overflowY) || (big && style.overflowY === 'hidden');
      var stuck = style.position === 'fixed' || style.position === 'sticky' || (big && style.position === 'absolute');
      if (!(big || scrolls || stuck)) return;
      flat.add(node);
      pin(node, 'height', 'auto');
      pin(node, 'min-height', '0');
      pin(node, 'max-height', 'none');
      if (scrolls) pin(node, 'overflow-y', 'visible');
      if (stuck) {
        pin(node, 'position', style.position === 'sticky' ? 'static' : 'relative');
        pin(node, 'top', 'auto');
        pin(node, 'bottom', 'auto');
        pin(node, 'left', 'auto');
        pin(node, 'right', 'auto');
        pin(node, 'transform', 'none');
        if (style.display === 'inline' || style.display === 'inline-block') pin(node, 'display', 'block');
      }
      if (/flex|grid/.test(style.display)) {
        var column = /column/.test(style.flexDirection) || /grid/.test(style.display);
        pin(node, column ? 'justify-content' : 'align-items', 'flex-start');
        pin(node, 'align-content', 'flex-start');
      }
      if (parseFloat(style.marginTop) > 12) pin(node, 'margin-top', '0');
      if (parseFloat(style.marginBottom) > 12) pin(node, 'margin-bottom', '0');
      if (parseFloat(style.paddingTop) > 12) pin(node, 'padding-top', '12px');
      if (parseFloat(style.paddingBottom) > 12) pin(node, 'padding-bottom', '12px');
    }

    function pageHeight() {
      var page = d.scrollingElement || d.documentElement;
      return page ? page.scrollHeight : 0;
    }

    /** Pulls in the empty space between things: nothing above `most` pixels is left above, below or inside them. */
    function squeeze(places, most) {
      for (var p = 0; p < places.length; p++) {
        var all = places[p].querySelectorAll('*');
        for (var i = 0; i < all.length && i < 2500; i++) {
          var node = all[i];
          if (SKIP.test(node.tagName) || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
          if ((squeezed.get(node) || 99) <= most) continue;
          // The fields and buttons themselves keep their size: only the space around things goes.
          if (node.matches('input, textarea, select, button, [role="button"], a, label') || node.closest('button, [role="button"], a, label')) {
            if (parseFloat(getComputedStyle(node).marginTop) > most) pin(node, 'margin-top', most + 'px');
            if (parseFloat(getComputedStyle(node).marginBottom) > most) pin(node, 'margin-bottom', most + 'px');
            squeezed.set(node, most);
            continue;
          }
          var style = getComputedStyle(node);
          if (style.display === 'none') continue;
          if (parseFloat(style.marginTop) > most) pin(node, 'margin-top', most + 'px');
          if (parseFloat(style.marginBottom) > most) pin(node, 'margin-bottom', most + 'px');
          if (parseFloat(style.paddingTop) > most) pin(node, 'padding-top', most + 'px');
          if (parseFloat(style.paddingBottom) > most) pin(node, 'padding-bottom', most + 'px');
          if (parseFloat(style.rowGap) > most) pin(node, 'row-gap', most + 'px');
          squeezed.set(node, most);
        }
      }
    }

    /**
     * The login page in the app's login screen: one piece, from the top, and on
     * one screen where it can be.
     *
     * Reddit lays its login page out as a box the height of the screen, with its
     * middle part scrolling inside it and its contents centred. In the room left
     * under Ember's heading that cut the top of the page off. Here every big box
     * around the form is laid out at its own height from the top instead, so the
     * page is one piece and only the page itself scrolls. If it is then still
     * taller than the screen, the empty space between its parts is pulled in, in
     * three steps, stopping as soon as it fits. With the keyboard up there is less
     * room and the page scrolls; nothing is out of reach.
     */
    function fit(places) {
      if (!window.__emberLoginView || !AUTH.test(location.pathname)) return;
      if (!flat) { flat = new WeakSet(); squeezed = new WeakMap(); }
      // (The keyboard makes the screen shorter. The page is fitted to the screen without it.)
      tallest = Math.max(tallest, window.innerHeight || 0);
      if (!tallest) return;
      var anchors = [];
      for (var p = 0; p < places.length; p++) {
        var found = places[p].querySelectorAll('input:not([type=hidden]), .ember-primary, button[type=submit]');
        for (var i = 0; i < found.length && anchors.length < 40; i++) anchors.push(found[i]);
      }
      if (!anchors.length) return;
      looked = new Set();
      for (var a = 0; a < anchors.length; a++) {
        // (The field's own wrappers, its label and the few boxes right around it, are left exactly as Reddit made them.)
        for (var up = holder(anchors[a]), n = 0; up && n < 60 && up !== d.body && up !== d.documentElement; up = holder(up), n++) {
          if ((anchors[a].tagName === 'INPUT' && n < 3) || up.tagName === 'LABEL' || (up.closest && up.closest('label'))) continue;
          flatten(up);
        }
      }
      var steps = [12, 8, 4];
      while (level < steps.length && pageHeight() > tallest + 1) {
        squeeze(places, steps[level]);
        level++;
      }
      var tall = pageHeight();
      if (tall <= tallest + 1) {
        tell('login page: fits on one screen' + (level ? ' (spacing pulled in, step ' + level + ')' : ''));
      } else if (!toldTall) {
        toldTall = true;
        tell('login page: taller than the screen by ' + Math.round(tall - tallest) + ' px, it scrolls');
      }
    }

    /** The page has been coloured and tidied: it may show. The app's login screen is told. */
    function uncover() {
      if (!waiting) return;
      waiting = false;
      if (d.documentElement) d.documentElement.classList.remove('ember-wait');
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          try {
            if (window.EmberLogin) window.EmberLogin.postMessage(JSON.stringify({ t: 'ready' }));
          } catch (e) { /* the app lifts its own cover after a while */ }
        });
      });
    }

    /**
     * Is this a page the app is about to take off the screen? In the app's login
     * screen, a page that is not one of Reddit's login pages is where Reddit goes
     * once you are logged in: the app then takes the login screen away. Outside
     * the login screen, Reddit's login page is only ever passed through: Reddit
     * sent a page there because the login has ended, and the app puts its own
     * login screen up. Such a page is not shown, unless four seconds pass and the
     * app has done nothing (see start).
     */
    function passingThrough() {
      return window.__emberLoginView ? !AUTH.test(location.pathname) : /^\/login(\/|$)/i.test(location.pathname);
    }

    /** Is the form itself on the page yet (a box to type in)? */
    function formIsThere(places) {
      for (var i = 0; i < places.length; i++) {
        if (places[i].querySelector('input:not([type=hidden]):not([type=checkbox])')) return true;
      }
      return false;
    }

    /** On a login page: marks the main button, and hides the ways in that cannot work here. */
    function tidy(root) {
      var things = root.querySelectorAll('button, a, [role="button"], input[type=submit], iframe');
      for (var i = 0; i < things.length && i < 400; i++) {
        var node = things[i];
        if (node.tagName === 'IFRAME') {
          var from = node.getAttribute('src') || '';
          if (/^https:\/\/(accounts\.google\.com|appleid\.apple\.com)\//i.test(from) && !node.classList.contains('ember-hidden')) {
            node.classList.add('ember-hidden');
            hidAny = true;
            // The boxes made only to hold it go too, so no empty gap is left.
            closeGap(node);
            tell('login page: hid a sign-in button from ' + (/google/i.test(from) ? 'Google' : 'Apple'));
          }
          continue;
        }
        // (The words ON a button. Never what is in a box you type in, whatever the page calls that box.)
        var words = (node.tagName === 'INPUT' ? (/^(submit|button)$/i.test(node.type) ? node.value : '') : (node.textContent || ''))
          .replace(/\s+/g, ' ').trim();
        var label = (node.getAttribute('aria-label') || node.getAttribute('title') || '').trim();
        // The "close" button (a cross with no words): there is nothing to close the login page to.
        if (window.__emberLoginView && node.tagName !== 'INPUT' && (CLOSE.test(label) || (CROSS.test(words) && !label) || (!label && CLOSE.test(words) && words.length < 12))) {
          if (!node.classList.contains('ember-hidden')) {
            node.classList.add('ember-hidden');
            closeGap(node);
            tell('login page: took away the close button');
          }
          continue;
        }
        if (!words || words.length > 60) continue;
        if (BY_GOOGLE.test(words) || BY_APPLE.test(words) || BY_LINK.test(words)) {
          if (!node.classList.contains('ember-hidden')) {
            node.classList.add('ember-hidden');
            hidAny = true;
            closeGap(node);
            tell('login page: hid "' + words.slice(0, 40) + '"');
          }
        } else if (PRIMARY.test(words) && node.tagName !== 'A') {
          node.classList.add('ember-primary');
        }
      }
    }

    function find(root) {
      var all = root.querySelectorAll('*');
      for (var i = 0; i < all.length && i < 6000; i++) {
        var inner = all[i].shadowRoot;
        if (inner && roots.indexOf(inner) < 0 && roots.length < 300) {
          roots.push(inner);
          adopt(inner);
          watch(inner);
          find(inner);
        }
      }
    }

    function pass() {
      timer = 0;
      if (!d.documentElement || !colours) return;
      runs++;
      try {
        find(d);
        lookForLogin();
        if (!isAuth()) {
          // Any other page of Reddit's: coloured by the rules above, and shown once it has a body.
          if (d.body) uncover();
          return;
        }
        if (!learn()) return;
        var places = [d].concat(roots);
        var changed = 0;
        var i;
        reopenGaps();
        for (i = 0; i < places.length; i++) tidy(places[i]);
        for (i = 0; i < places.length; i++) dividers(places[i]);
        try { fit(places); } catch (e) { tell('login page: fitting failed (' + String(e && e.message).slice(0, 80) + ')'); }
        for (i = 0; i < places.length; i++) changed += repaint(places[i]);
        if (runs === 1 || changed) {
          tell('login page: ' + d.querySelectorAll('input').length + ' boxes on the page, ' + roots.length +
            ' closed parts, ' + changed + ' things repainted');
        }
        // The form is there, coloured and tidied: now the page shows.
        if (waiting && !passingThrough() && (formIsThere(places) || d.readyState === 'complete')) uncover();
      } catch (e) {
        tell('login page: colouring failed (' + String(e && e.message).slice(0, 80) + ')');
        uncover();
      }
    }

    function soon() {
      if (timer || runs > 240) return;
      // (While nothing shows yet, the page is seen to as fast as it arrives.)
      timer = setTimeout(pass, waiting ? 30 : 140);
    }

    function watch(root) {
      try { new MutationObserver(soon).observe(root, { childList: true, subtree: true }); } catch (e) { /* ignore */ }
    }

    function start() {
      if (!read(window.__emberTheme)) return;
      // A page that is only now arriving shows nothing until it has been seen to
      // (never for longer than four seconds, whatever happens).
      if (d.readyState === 'loading' && d.documentElement) {
        waiting = true;
        d.documentElement.classList.add('ember-wait');
        setTimeout(uncover, 4000);
        window.addEventListener('load', function () { setTimeout(function () { if (!passingThrough()) uncover(); }, 700); });
        window.addEventListener('pageshow', function (event) { if (event.persisted) uncover(); });
      }
      adopt(d);
      restyle();
      watch(d);
      soon();
      // The page fills itself in over its first seconds; look again as it settles.
      [400, 1200, 2500, 5000].forEach(function (ms) { setTimeout(soon, ms); });
      window.addEventListener('load', soon);
      window.addEventListener('pageshow', soon);
    }

    // The app calls this when you pick another theme while the page is open.
    window.__emberOther = function (next) {
      if (!read(next)) return false;
      if (!shared && !styles.length) adopt(d);
      restyle();
      // What was repainted by hand is let go, and painted again in the new colours.
      var places = [d].concat(roots);
      for (var i = 0; i < places.length; i++) {
        var all = places[i].querySelectorAll('[style]');
        for (var k = 0; k < all.length; k++) {
          all[k].style.removeProperty('background-color');
          all[k].style.removeProperty('color');
          all[k].style.removeProperty('border-color');
        }
      }
      runs = 0;
      soon();
      return true;
    };

    if (d.documentElement) {
      start();
    } else {
      var wait = new MutationObserver(function () {
        if (!d.documentElement) return;
        wait.disconnect();
        start();
      });
      wait.observe(d, { childList: true, subtree: true });
    }
  }

  // ------------------------------------------------------------------ main

  /**
   * While the page is still downloading, a post is only safe to rearrange once the
   * browser has read all of it. That is the case as soon as something follows it.
   */
  function isComplete(thing) {
    return doc.readyState !== 'loading' || thing.nextElementSibling !== null;
  }

  function removeThemes() {
    // Subreddit themes are written for desktop and fight the dark layout.
    var themes = doc.querySelectorAll('link[title="applied_subreddit_stylesheet"]');
    for (var i = 0; i < themes.length; i++) themes[i].remove();
  }

  function setUpAll(selector, setUp) {
    var list = doc.querySelectorAll(selector);
    for (var i = 0; i < list.length; i++) {
      if (!isComplete(list[i])) continue;
      try {
        setUp(list[i]);
      } catch (e) {
        list[i].classList.add('ember-done');   // leave this one as Reddit drew it
      }
    }
  }

  // Reddit's stylesheets are named in the page's head, after the place this
  // script's own was put when the page had only just begun. Where two rules are
  // otherwise equal the later one wins, so as soon as the head is complete (the
  // body has begun) Ember's stylesheet is moved behind Reddit's.
  var stylesLast = false;
  function keepStylesLast() {
    if (stylesLast || !doc.head || !doc.body) return;
    stylesLast = true;
    doc.head.appendChild(style);
    doc.head.appendChild(themeStyle);
  }

  function processPage() {
    keepStylesLast();
    removeThemes();
    setUpAll('.thing.link:not(.ember-done)', setUpPost);
    setUpAll('.search-result-link:not(.ember-done)', setUpSearchResult);
    showWaitingRead();
    footSoon();
    setUpAll('.thing.comment:not(.ember-done)', setUpComment);
    setUpAll('.thing.message:not(.ember-pictured)', setUpMessage);
    // The first cards are drawn: the page may show, so that a long page of
    // Reddit's own still builds up as it downloads, as it always has. What stands
    // above the cards has been through the stylesheet already; the one thing above
    // them that this script changes (the box for a new comment) is seen to first.
    if (waiting && !holdWait && doc.querySelector('.thing.ember-done, .search-result-link.ember-done')) {
      try { if (isCommentsPage()) slimCommentBox(); } catch (e) { /* it is tidied again when the page is complete */ }
      uncover();
    }
  }

  var scheduled = false;
  function scheduleProcess() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(function () {
      scheduled = false;
      processPage();
    });
  }

  function reveal() {
    if (doc.documentElement) doc.documentElement.classList.add('ember-ready');
  }

  // After a swipe back, the app keeps a picture of this page over it until the
  // page has something to show. This tells it so, once, a moment after the first
  // real drawing (two frames later, so that what was drawn is on the screen).
  var shownTold = false;
  function tellShown() {
    if (shownTold) return;
    shownTold = true;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { tellApp({ t: 'shown' }); });
    });
  }
  // A page the browser kept whole and brings back as it was is on screen at once.
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return;
    askReadAgain();                  // (it was told nothing while it was away)
    if (takeMenuBack()) feedAgain();
    uncover();
    shownTold = false;
    tellShown();
  });

  /** Lets the app show its orange dot when the envelope in Reddit's header is lit. */
  function reportMail(page) {
    var mail = page.getElementById('mail');
    if (mail) tellApp({ t: 'mail', unread: mail.classList.contains('havemail') });
  }

  /**
   * On Reddit's own pages (Fast loading switched off, the inbox, "Open Reddit's
   * page"): a link to a post is given Top as its order as you tap it, so the
   * page it opens is drawn in Top from the start. Nothing is loaded twice.
   */
  function topLinks() {
    doc.addEventListener('click', function (e) {
      var link = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      // (A link to a place on this very page, or to nowhere, is left exactly as written.)
      if (!link || (link.getAttribute('href') || '').charAt(0) === '#') return;
      try {
        var to = withTop(link.href);
        if (to && to !== link.href) link.href = to;
      } catch (ignored) { /* leave the link as it is */ }
    }, true);
  }

  function ready() {
    try {
      // Move our stylesheet to the end so it wins over Reddit's own.
      if (doc.head) {
        doc.head.appendChild(style);
        doc.head.appendChild(themeStyle);
      }
      isShell = !!doc.documentElement && doc.documentElement.classList.contains('ember-shell');
      if (isShell && HOME_PATH === WORKER_PATH) {
        // The app's own unseen page (see job): nothing is drawn, the app is told it is ready.
        tellApp({ t: 'worker' });
        return;
      }
      if (isShell) {
        // The app's own bare page: everything on it is drawn here.
        try {
          bootShell();
        } catch (e) {
          if (!giveUpShell()) showShellProblem();
        }
        return;
      }
      // The page Reddit shows when nobody is logged in: the app shows its login screen.
      var wall = loginWallIn(doc);
      if (wall === 'out') {
        // The app puts its login screen over this page. Reddit's notice is not shown
        // meanwhile (unless the app cannot hear, or does nothing: see cover).
        holdWait = tellApp({ t: 'who', state: 'out', why: 'Reddit asks for a login' });
      } else if (wall === 'maybe') {
        whoAmI(false).then(function (who) {
          if (who.state === 'out') tellApp({ t: 'who', state: 'out', why: who.why });
        });
      }
      topLinks();
      processPage();
      reportMail(doc);
      noteMe(doc);
      noteIfRefused();
      setUpFeed();
      reportSide(doc);
      var whose = USER_PATH.exec(HOME_PATH);
      if (whose) tellUser(whose[1]);
      if (isCommentsPage()) slimCommentBox();
      offerOwnForm();
      setUpPrefs();
    } finally {
      reveal();
      if (!holdWait) uncover();
      try { announce(); } catch (e) { /* the note is not worth a broken page */ }
      // One of Reddit's own pages is all there once it has been restyled. A fast
      // page says so itself when its saved copy, or Reddit's answer, has been drawn.
      if (!isShell) tellShown();
      else setTimeout(tellShown, 1200);
    }
  }

  // Posts and comments are rearranged as they arrive, so the first cards show while
  // the rest of the page is still downloading. The same watcher keeps working later
  // for things Reddit adds itself ("load more comments").
  // Until a card has been rearranged the stylesheet keeps it hidden, so you never
  // see the desktop layout flash by. The timer is a safety net in case that stalls.
  new MutationObserver(scheduleProcess).observe(doc, { childList: true, subtree: true });
  setTimeout(reveal, 2500);

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', ready);
  } else {
    ready();
  }
})();

/* What changed in every version, for the list in Settings: a copy of CHANGELOG.md
   that tools/changelog.py puts here, so that it travels with this file. Change it
   there, not here. (The app takes it out before it gives this file to a page.)
[what changed: start]
## Ember 1.33 (2 January 2027)
- The bar along the bottom is gone. "Back to top" and the button that moves the thumbnails are now two small, see-through tabs in the bottom corners. They keep still and never cover a vote, Save, Share or Reply.
- Themes start to get something of their own besides colours: arrows, a favourite sign, sometimes the eye at the top, and a quiet background. "Theme decorations" in Settings turns it off.
- Utopia blacks out deleted comments. Twin Peaks has a red curtain before spoilers. Alien has a tracker that turns while you wait. Breaking Bad has tiles from the periodic table for subreddits without an icon.
- Blade Runner has votes that flicker on like neon. The Simpsons has a blackboard to write comments on. My Neighbor Totoro has an acorn that grows while you wait. Zelda shows how many liked a post in hearts.
- Pac-Man has dots beside replies, eaten when you fold a thread. In The Matrix titles arrive as code. In Severance the scores cannot sit still at first. Game Boy shows thumbnails in four greens.
- In Up, back to top is a house on balloons. Interstellar has a black hole that turns while you wait. In Tron a light runs round what you vote on. Sin City leaves nothing but the red in thumbnails.
- Avatar lights up where you touch a button. In Game of Thrones everybody has a shield, and comments below zero freeze. In Rick and Morty posts open through a portal. Squid Game gives everybody a number.
- In Dragon Ball Z scores over 9,000 are on fire, and your favourites are balls with one to seven stars. In Your Name the sky follows the clock.
- In Metal Gear a comment you fold hides under a cardboard box. In Splatoon a vote is a splash of ink.
- New versions are now tried in a second app, Ember Beta, before they reach everyone. It can stand next to Ember on the same phone, with its own login and settings. It may be broken at times.
## Ember 1.32 (1 January 2027, build 78)
- "Back to top" and the button that moves the thumbnails to the other side now sit on one slim bar along the bottom of the screen. It is always there and keeps still, in the colours of every theme.
- The buttons under a post or a comment no longer move aside as you scroll: the page goes behind the bar.
- At the top of a page, where there is nothing to go back to, the arrow on the bar is faint.
## Ember 1.31 (1 January 2027, build 74)
- Forty new themes: ten from TV series, fifteen from anime and fifteen from video games. With the ones there were, that makes sixty-one.
- "Theme" in Settings opens a page of its own, with a tab for each kind. The theme in use is at the top, and a small sun marks a light theme. Choosing one keeps your place, so you can try one after another.
- Hold the new tab in the bottom corner for a moment to move the thumbnails to the left of every post, or back to the right, for whichever hand you use. "Back to top" moves with them.
- The eye at the top of every feed hides the posts you have read, reposts of them included, and shows them again.
- A post you open while read posts are hidden stays where it is until you refresh or come back to the feed later.
- What you have read is kept for good, no longer for 24 hours. "Clear cache" can still forget it.
- The two tabs at the bottom no longer cover the buttons of a post or a comment: the buttons move aside as they pass.
- The search button shows its magnifier again, and links inside a quote are underlined.
## Ember 1.30 (1 January 2027, build 72)
- Settings has a choice for YouTube links: "In the YouTube app", as before, or "Inside Ember", where they play in YouTube's own player over the page you are on.
- "Send feedback" in Settings sends a comment to Ember's maker, without your name.
- A GIF put in with Reddit's GIF button shows once in a comment, not twice.
- A video no longer stretches over the screen for a moment when it starts.
- "Forget what I have read" is now a choice in "Clear cache".
- If the phone stops a page to save memory, Ember says so and offers "Try again", instead of closing.
## Ember 1.29 (28 December 2026, build 70)
- When you open a picture, video, gallery or link, every other post of the same thing looks read too.
- What you have opened looks read for 24 hours, also after closing the app or restarting the phone. The list stays on the phone, and Settings has a button to forget it.
- Ember takes the phone's sound only while a video plays aloud, and hands it back afterwards, so music or a video in another app can carry on.
- "What changed" in Settings lists what was new in every version of Ember.
## Ember 1.28 (27 December 2026, build 64)
- "Load more replies" shows the real comments again, each under the comment it answers.
- If replies can't be loaded, Ember says so and offers "Try again", instead of drawing blank comments.
- The Utopia theme has a new palette in slate, emerald and yellow.
- A page sample can be saved of a post opened from the inbox.
## Ember 1.27 (27 December 2026, build 62)
- Keep subreddits out of r/all and Popular: press and hold a post there, or use "Hide from All" in the subreddit's panel.
- The list is in Settings under "Hidden from All", where you can add and remove names.
- The list is kept for each account and is part of the setup file.
## Ember 1.26 (27 December 2026, build 60)
- Inbox replies and comments on profiles have "Context" and "Thread" buttons.
- Settings has a compact feed layout that fits about twice as many posts.
- Opening a picture, video or link marks its post as read.
- Links to newer comments work again, and deleted comments and posts say so.
## Ember 1.25 (16 December 2026, build 58)
- Posts marked as spoilers show a blurred preview in place of a blank square.
## Ember 1.24 (16 December 2026, build 56)
- A swipe to the right from anywhere on a feed opens the menu.
- Reddit share links open their post.
- GIFs in comments load sooner, and a post slides away more smoothly.
- The Utopia theme has new colours.
## Ember 1.23 (15 December 2026, build 54)
- Pictures and GIFs show inside comments.
- Giphy links play.
- Five themes from TV series: Utopia, Squid Game, Twin Peaks, Severance and Loki.
- The subreddit panel shows more: numbers, rules and links.
- In the full-screen viewer, the phone's bars hide with the buttons and zoomed pictures are sharper.
- The menu keeps its place.
## Ember 1.22 (15 December 2026, build 51)
- Only the arrow folds a comment, so a tap on the words no longer does.
- AutoModerator, pinned moderator comments and moderator bots start folded.
- Back to top is a small tab in the corner.
- A swipe to the right goes back from a post.
- Old hover links show their hidden text when tapped.
- A small note says what is new after an update.
## Ember 1.21 (10 December 2026, build 49)
- Reddit's own look no longer flashes up while a page loads.
- Reddit's login page fits on one screen.
- Comments you have just written can be edited and deleted.
- An arrow shows that a comment can be folded, and a folded one says how many replies are hidden.
## Ember 1.20 (10 December 2026, build 47)
- A login screen when nobody is logged in, and a proper log out.
- Your subreddit list loads more reliably.
- Edit and delete your own comments and text posts.
- The inbox marks unread messages, has "Mark all as read", and has a form for new messages.
- A switch to blur NSFW thumbnails.
- Export and import your setup.
- Downloads show their progress and can be cancelled, and videos are saved with their sound.
- If Ember can't draw a screen, it shows Reddit's own page instead.
## Ember 1.19 (10 December 2026, build 44)
- Search works again, by reading Reddit's own search page.
- Labels on profile comments are fixed.
- Your own profile has a Blocked tab.
## Ember 1.18 (10 December 2026, build 42)
- The inbox is drawn in Ember's own style.
- Search recovers when Reddit sends no posts.
- A link to the people you have blocked.
## Ember 1.17 (10 December 2026, build 40)
- A new app icon.
- Profiles and search are drawn in Ember's own style.
- A panel on profiles with karma, account age, Follow and Block.
- Comments always open in Top order.
- Six more themes.
## Ember 1.16 (9 December 2026, build 38)
- Videos and albums from other sites show a play or gallery sign on their thumbnails.
## Ember 1.15 (9 December 2026, build 36)
- The full-screen viewer has a frosted glass background, and a tap hides its buttons.
- Swipe to go back.
- Pictures and videos from sites such as Imgur, Redgifs and Streamable open in the viewer.
- The theme list in Settings folds away.
## Ember 1.14 (9 December 2026, build 31)
- The menu opens on every screen, and returns to a feed at the place you left it.
- A back-to-top button.
- Reddit's preferences pages follow the theme.
## Ember 1.13 (9 December 2026, build 28)
- Ten colour themes and a new Settings screen.
- A new form for writing posts, with picture and video upload.
- Menu sections can be folded.
- Tap a comment to fold it, or a name to open the profile.
## Ember 1.12 (9 December 2026, build 24)
- The swipe that closes the full-screen viewer is more forgiving.
## Ember 1.11 (9 December 2026, build 22)
- A swipe up closes the full-screen viewer too.
## Ember 1.10 (9 December 2026, build 20)
- A single tap closes the full-screen viewer.
## Ember 1.9 (9 December 2026, build 18)
- A full-screen viewer for pictures, galleries and videos, with sound and downloads.
- Posts open over the feed, so going back is instant.
- Recent feeds and posts are kept on the phone and show at once.
- Subreddit icons in the menu.
## Ember 1.8 (9 December 2026, build 13)
- Feeds load more posts by themselves.
- A vote changes colour only once Reddit has accepted it.
- A panel about the subreddit on the right.
- Multireddits in the menu, and press and hold a star to choose a favourite.
## Ember 1.7 (8 December 2026, build 10)
- A slide-out menu on the left replaces the bottom bar.
- Every feed uses the same small post cards.
- Pictures, galleries and Reddit videos open inside the feed.
## Ember 1.6 (8 December 2026, build 7)
- Proper version numbers, starting with this one.
## Ember build 5 (8 December 2026)
- Fixes a reload loop that could make Reddit block the app for a while.
## Ember build 4 (8 December 2026)
- Tabs switch at once.
- The app updates itself.
## Ember build 2 (8 December 2026)
- Fixes a jump to the login page on r/all.
- Pages load faster.
- A diagnostics screen.
## Ember build 1 (8 December 2026)
- The first version of Ember.
[what changed: end] */

/*
 * Ember restyle script.
 *
 * Runs inside old.reddit.com pages only. It adds the stylesheet from ember.css
 * and redraws every post as the same small card: subreddit and time on top, the
 * title beside a square thumbnail, a type label, and one row of buttons. It also
 * handles what a tap does (open the comments, grow a picture inside its card,
 * play a Reddit video in place, or hand a link to another app), sends your votes
 * to Reddit, and adds the next page of a feed when you scroll near its end.
 * It never touches your login details.
 *
 * The app swaps the placeholder on the "style.textContent" line below for the
 * contents of ember.css before this script is injected.
 */
(function () {
  'use strict';

  if (window.top !== window.self) return;                 // not inside embedded frames
  if (location.hostname !== 'old.reddit.com') return;     // not on the login page etc.
  if (window.__emberLoaded) return;                       // only once per page
  window.__emberLoaded = true;

  var doc = document;

  // ---------------------------------------------------------------- styles

  var style = doc.createElement('style');
  style.id = 'ember-css';
  style.textContent = "__EMBER_CSS__";

  function addStyle() {
    var parent = doc.head || doc.documentElement;
    if (!parent) return false;
    parent.appendChild(style);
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

  function isCommentsPage() {
    return /\/comments\//.test(location.pathname);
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
    return Math.round(n / 1000) + 'k';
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

  // ------------------------------------ what you did a moment ago, remembered

  // Going back to a feed shows the copy of the page the phone kept, which was made
  // before you voted or saved. This short list (kept on the phone, half an hour at
  // most) lets those posts still show what you did.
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
  var VIDEO_HOST = /(^|\.)(streamable\.com|twitch\.tv|vimeo\.com|dailymotion\.com|gfycat\.com|redgifs\.com|tiktok\.com|kick\.com|rumble\.com|medal\.tv)$/;
  var REDDIT_HOST = /(^|\.)(reddit\.com|redd\.it)$/;

  var LABELS = {
    text: 'Text', image: 'Image', gallery: 'Gallery', link: 'Link',
    rvideo: 'Video', youtube: 'Video', video: 'Video', clip: 'Video'
  };

  /**
   * text    a written post                      opens the comments
   * image   a picture or GIF                    grows inside the card
   * gallery several pictures                    grows inside the card, swipe sideways
   * rvideo  a video kept on Reddit (v.redd.it)  plays inside the card
   * clip    a silent looping clip (imgur gifv)  plays inside the card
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
    if (VIDEO_HOST.test(host) || CLIP_PATH.test(path)) return 'video';
    return 'link';
  }

  function expandsInPlace(kind) {
    return kind === 'image' || kind === 'gallery' || kind === 'rvideo' || kind === 'clip';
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

  // --------------------------------------------------------- drawing a card

  var cardInfo = new WeakMap();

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

  /**
   * Draws the card inside `host`: the post as Reddit sent it, or an empty box for a
   * post that came from a later page. `body` is a written post's own text.
   */
  function drawCard(host, info, body) {
    info.kind = kindOf(info);
    cardInfo.set(host, info);
    host.setAttribute('data-kind', info.kind);

    // Top line: where it was posted, by whom, how long ago.
    var top = part('div', 'ember-top');
    if (info.subreddit) {
      var sub = el('a', 'ember-sub', 'r/' + info.subreddit);
      sub.href = '/r/' + info.subreddit + '/';
      top.appendChild(sub);
    }
    if (info.author) top.appendChild(el('span', 'ember-by', info.author));
    if (info.stickied) top.appendChild(el('span', 'ember-pin', 'pinned'));
    top.appendChild(el('span', 'ember-time', shortAge(info.time)));

    // Title and labels on the left, thumbnail on the right.
    var main = part('div', 'ember-main');
    var text = el('div', 'ember-text');
    var title = el('a', 'ember-title', info.title);
    title.href = info.permalink || info.url;
    text.appendChild(title);

    var labels = el('div', 'ember-labels');
    labels.appendChild(el('span', 'ember-label', LABELS[info.kind]));
    if (info.nsfw) labels.appendChild(el('span', 'ember-tag ember-nsfw', 'NSFW'));
    if (info.spoiler) labels.appendChild(el('span', 'ember-tag ember-spoiler', 'Spoiler'));
    var flair = (info.flair && info.flair.length) ? drawFlair(info.flair) : null;
    if (flair) labels.appendChild(flair);
    if ((info.kind === 'link' || info.kind === 'video') && info.domain) {
      labels.appendChild(el('span', 'ember-domain', info.domain.replace(/^www\./, '')));
    }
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
        if (info.nsfw || info.spoiler) thumb.classList.add('ember-blur');
      } else {
        thumb.classList.add('ember-blank');
      }
      main.appendChild(thumb);
    }

    // Where a picture or video grows when its thumbnail is tapped.
    var expanded = part('div', 'ember-expanded');

    // One row: upvote, score, downvote, comments ... save, share.
    var actions = part('div', 'ember-actions');
    actions.appendChild(voteBox(info, true, null));
    var comments = el('a', 'ember-comments', shortCount(info.comments));
    comments.href = info.permalink || info.url;
    actions.appendChild(comments);
    actions.appendChild(el('span', 'ember-gap'));
    if (info.fullname) actions.appendChild(saveButton(info));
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
    host.insertBefore(expanded, (body || main).nextSibling);
    host.insertBefore(actions, expanded.nextSibling);
    // Only now hide what Reddit drew, so a post that failed half-way stays readable.
    host.classList.add('ember-card');
  }

  function setUpPost(post) {
    post.classList.add('ember-done');
    var entry = childWithClass(post, 'entry');
    if (!entry) return;
    var info = readThing(post, entry);

    // On its own comments page a written post shows its text under the title.
    var body = null;
    if (isCommentsPage() && !post.closest('.commentarea')) {
      var expando = entry.querySelector('.expando');
      if (expando && expando.querySelector('.usertext-body')) {
        body = expando;
      } else if (expando) {
        // Reddit's own picture or player would keep loading (and could play) unseen.
        expando.remove();
      }
    }

    drawCard(post, info, body);

    // On the comments page a plain picture is shown at full size straight away.
    if (isCommentsPage() && info.kind === 'image' && !info.nsfw && !info.spoiler && quickMedia(info)) {
      expand(post);
    }
  }

  function setUpSearchResult(result) {
    result.classList.add('ember-done');
    drawCard(result, readSearchResult(result), null);
  }

  // ------------------------------------------------------- votes and save

  function modhash() {
    try {
      if (window.r && window.r.config && window.r.config.modhash) return window.r.config.modhash;
    } catch (e) { /* fall through */ }
    var field = doc.querySelector('form.logout input[name="uh"]');
    return field ? field.value : '';
  }

  /**
   * Asks Reddit to do something as you, the way its own buttons do. The promise only
   * succeeds when Reddit has said yes.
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
      if (!response.ok) throw new Error('http ' + response.status);
      return response.text();
    }).then(function (text) {
      text = text.trim();
      if (!text) return;
      var answer;
      try { answer = JSON.parse(text); } catch (e) { throw new Error('not an answer'); }
      var errors = answer && answer.json && answer.json.errors;
      if (errors && errors.length) throw new Error('refused');
      if (answer && answer.error) throw new Error('refused');
    });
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
    up.setAttribute('aria-label', 'upvote');
    down.setAttribute('aria-label', 'downvote');
    var busy = false;

    function show() {
      box.classList.toggle('likes', info.vote === 1);
      box.classList.toggle('dislikes', info.vote === -1);
      if (score) {
        // A dash stands in for a score Reddit is hiding.
        score.textContent = (typeof info.base === 'number') ? shortCount(info.base + info.vote) : '–';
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
      } catch (e) { /* not there: Reddit does not insist on it */ }
      busy = true;
      arrow.classList.add('ember-busy');
      redditAction('vote', fields).then(function () {
        info.vote = wanted;
        remember(info.fullname, 'v', wanted);
        show();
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
    show();
    return box;
  }

  function saveButton(info) {
    var button = el('button', 'ember-save');
    button.type = 'button';
    button.setAttribute('aria-label', 'Save');
    var busy = false;
    button.classList.toggle('ember-saved', !!info.saved);
    button.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (busy) return;
      if (!modhash()) {
        toast('Log in to save posts.');
        return;
      }
      var wanted = !info.saved;
      busy = true;
      redditAction(wanted ? 'save' : 'unsave', { id: info.fullname }).then(function () {
        info.saved = wanted;
        remember(info.fullname, 's', wanted);
        button.classList.toggle('ember-saved', wanted);
      }, function () {
        toast(wanted ? 'That post could not be saved.' : 'That post could not be unsaved.');
      }).then(function () { busy = false; });
    });
    return button;
  }

  // ------------------------------------- finding the full picture or video

  var canPlayHls = (function () {
    try { return !!doc.createElement('video').canPlayType('application/vnd.apple.mpegurl'); }
    catch (e) { return false; }
  })();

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
    return info;
  }

  /** The picture or video for a post when it can be worked out without asking Reddit. */
  function quickMedia(info) {
    var u = parseUrl(info.url);
    var host = u ? u.hostname.toLowerCase() : '';
    var path = u ? u.pathname : '';

    if (info.kind === 'image') {
      var isGif = /\.gif$/i.test(path);
      // Old Reddit keeps the markup for its own preview in an attribute. It holds a
      // sensibly sized picture, which is lighter than the original file.
      if (!isGif) {
        var preview = info.preview || previewFrom(info.cachedHtml);
        if (preview && httpsOnly(preview.src)) return { type: 'images', items: [preview] };
      }
      if (u && u.protocol === 'https:' && (host === 'i.redd.it' || IMAGE_PATH.test(path))) {
        return { type: 'images', items: [{ src: u.href, w: 0, h: 0 }] };
      }
      return null;
    }

    if (info.kind === 'clip' && u && u.protocol === 'https:') {
      return { type: 'video', sources: [u.href.replace(/\.gifv$/i, '.mp4')], silent: true, w: 0, h: 0 };
    }

    if (info.kind === 'rvideo' && host === 'v.redd.it' && canPlayHls) {
      var id = path.split('/')[1];
      if (id) {
        return {
          type: 'video', sources: ['https://v.redd.it/' + id + '/HLSPlaylist.m3u8'],
          silent: false, w: 0, h: 0, guessed: true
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
    return { src: best[urlKey], w: best[wKey] || 0, h: best[hKey] || 0 };
  }

  function mediaFromPost(post) {
    // A crosspost keeps its pictures and video on the post it was copied from.
    var source = (post.crosspost_parent_list && post.crosspost_parent_list[0]) || post;
    var i;

    if (source.gallery_data && source.media_metadata) {
      var items = [];
      var list = source.gallery_data.items || [];
      for (i = 0; i < list.length; i++) {
        var meta = source.media_metadata[list[i].media_id];
        if (!meta || meta.status !== 'valid' || !meta.s) continue;
        var item = meta.s.gif && httpsOnly(meta.s.gif)
          ? { src: meta.s.gif, w: meta.s.x || 0, h: meta.s.y || 0 }
          : pickSize(meta.p, meta.s, 'u', 'x', 'y');
        if (item) items.push(item);
      }
      if (items.length) return { type: 'images', items: items };
    }

    var video = (source.secure_media && source.secure_media.reddit_video) ||
      (source.media && source.media.reddit_video) ||
      (source.preview && source.preview.reddit_video_preview);
    if (video) {
      var sources = [];
      if (canPlayHls && httpsOnly(video.hls_url)) sources.push(video.hls_url);
      if (httpsOnly(video.fallback_url)) sources.push(video.fallback_url);
      if (sources.length) {
        return {
          type: 'video', sources: sources, w: video.width || 0, h: video.height || 0,
          silent: !!video.is_gif || !(canPlayHls && httpsOnly(video.hls_url))
        };
      }
    }

    var preview = source.preview && source.preview.images && source.preview.images[0];
    if (preview) {
      var gif = preview.variants && preview.variants.gif;
      var picture = gif
        ? pickSize(gif.resolutions, gif.source, 'url', 'width', 'height')
        : pickSize(preview.resolutions, preview.source, 'url', 'width', 'height');
      if (picture) return { type: 'images', items: [picture] };
    }

    var direct = parseUrl(source.url || '');
    if (direct && direct.protocol === 'https:' && IMAGE_PATH.test(direct.pathname)) {
      return { type: 'images', items: [{ src: direct.href, w: 0, h: 0 }] };
    }
    return null;
  }

  /** Asks Reddit for the post's details. One small request, only after a tap. */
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

  // ------------------------------------------ growing a picture in its card

  function addPicture(parent, item, info) {
    var img = el('img');
    img.decoding = 'async';
    img.alt = '';
    // A picture that has been removed, or was never really a picture: offer the link.
    img.addEventListener('error', function () {
      var note = el('div', 'ember-note', 'This picture cannot be shown here. Tap to open it.');
      note.addEventListener('click', function (e) {
        e.stopPropagation();
        location.href = info.url || info.permalink;
      });
      if (img.parentNode) img.parentNode.replaceChild(note, img);
    });
    if (item.w && item.h) {
      img.setAttribute('width', item.w);
      img.setAttribute('height', item.h);
    }
    img.src = item.src;
    parent.appendChild(img);
  }

  function showImages(box, media, info) {
    if (media.items.length === 1) {
      addPicture(box, media.items[0], info);
      return;
    }
    var total = media.items.length;
    var strip = el('div', 'ember-gallery');
    for (var i = 0; i < total; i++) {
      addPicture(strip.appendChild(el('div', 'ember-slide')), media.items[i], info);
    }
    // Which picture you are on: a counter in the corner, and a row of dots when
    // there are few enough pictures for dots to fit.
    var count = el('div', 'ember-count');
    var dots = null;
    if (total <= 12) {
      dots = el('div', 'ember-dots');
      for (i = 0; i < total; i++) dots.appendChild(el('i'));
    }
    var shown = -1;
    function mark() {
      var at = Math.round(strip.scrollLeft / Math.max(1, strip.clientWidth));
      at = Math.min(total - 1, Math.max(0, at));
      if (at === shown) return;
      shown = at;
      count.textContent = (at + 1) + ' / ' + total;
      for (var d = dots ? dots.firstChild : null, n = 0; d; d = d.nextSibling, n++) {
        d.classList.toggle('ember-on', n === at);
      }
    }
    strip.addEventListener('scroll', mark, { passive: true });
    box.appendChild(strip);
    box.appendChild(count);
    if (dots) box.appendChild(dots);
    mark();
  }

  function clock(seconds) {
    if (!isFinite(seconds)) return '0:00';
    var s = Math.floor(seconds % 60);
    return Math.floor(seconds / 60) + ':' + (s < 10 ? '0' : '') + s;
  }

  function showVideo(box, media, info) {
    var wrap = el('div', 'ember-video');
    var video = el('video');
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.loop = !!media.silent;
    video.preload = 'auto';
    if (media.w && media.h) video.style.aspectRatio = media.w + ' / ' + media.h;
    wrap.appendChild(video);

    var sources = media.sources.slice();
    var askedReddit = !media.guessed;

    function giveUp() {
      wrap.textContent = '';
      var note = el('div', 'ember-note', 'This video cannot be played here. Tap to open it.');
      note.addEventListener('click', function (e) {
        e.stopPropagation();
        location.href = info.url;
      });
      wrap.appendChild(note);
    }

    function tryNext() {
      if (!wrap.isConnected) return;                        // the card was closed
      if (sources.length) {
        video.src = sources.shift();
        // Only Reddit's streaming address carries sound; the plain file is silent.
        if (!/\.m3u8(\?|$)/i.test(video.src)) {
          wrap.classList.add('ember-silent');
          video.loop = true;
        }
        var playing = video.play();
        if (playing && playing.catch) playing.catch(function () { /* shown as paused */ });
        return;
      }
      if (askedReddit) { giveUp(); return; }
      // The guessed address did not work. Ask Reddit where the video really is.
      askedReddit = true;
      fetchMedia(info).then(function (found) {
        if (!wrap.isConnected) return;
        if (!found || found.type !== 'video') { giveUp(); return; }
        sources = found.sources.filter(function (s) { return s !== media.sources[0]; });
        if (found.silent) wrap.classList.add('ember-silent');
        if (sources.length) tryNext(); else giveUp();
      });
    }

    video.addEventListener('error', tryNext);

    if (media.silent) {
      wrap.classList.add('ember-silent');
    }
    // The small control bar: play or pause, where you are, sound.
    var bar = el('div', 'ember-video-bar');
    var play = el('button', 'ember-play');
    var seek = el('input', 'ember-seek');
    var time = el('span', 'ember-clock', '0:00');
    var sound = el('button', 'ember-sound', 'Tap for sound');
    play.type = sound.type = 'button';
    play.setAttribute('aria-label', 'Play or pause');
    seek.type = 'range';
    seek.min = '0';
    seek.max = '1000';
    seek.value = '0';

    play.addEventListener('click', function () {
      if (video.paused) video.play(); else video.pause();
    });
    video.addEventListener('play', function () { wrap.classList.remove('ember-paused'); });
    video.addEventListener('pause', function () { wrap.classList.add('ember-paused'); });
    video.addEventListener('timeupdate', function () {
      if (video.duration > 0 && doc.activeElement !== seek) {
        seek.value = String(Math.round(video.currentTime / video.duration * 1000));
      }
      time.textContent = clock(video.currentTime);
    });
    seek.addEventListener('input', function () {
      if (video.duration > 0) video.currentTime = seek.value / 1000 * video.duration;
    });
    seek.addEventListener('change', function () { seek.blur(); });
    sound.addEventListener('click', function () {
      video.muted = !video.muted;
      sound.textContent = video.muted ? 'Tap for sound' : 'Sound on';
      wrap.classList.toggle('ember-loud', !video.muted);
    });

    bar.appendChild(play);
    bar.appendChild(seek);
    bar.appendChild(time);
    bar.appendChild(sound);
    wrap.appendChild(bar);
    box.appendChild(wrap);
    tryNext();
  }

  var galleryWasOpen = false;

  /**
   * Tells the app whether a gallery is open on this page. While one is, the app
   * leaves sideways swipes to this script, which knows where the gallery is.
   */
  function reportGallery() {
    var open = !!doc.querySelector('.ember-open > .ember-expanded .ember-gallery');
    if (open === galleryWasOpen) return;
    galleryWasOpen = open;
    tellApp({ t: 'gal', open: open });
  }

  // Closes a picture, gallery or video by itself once it has gone completely off
  // the screen. It has to have been on screen first: one opened at the very bottom
  // edge starts out below the screen.
  var beenSeen = new WeakSet();
  var offScreen = ('IntersectionObserver' in window) ? new IntersectionObserver(function (entries) {
    for (var i = 0; i < entries.length; i++) {
      var box = entries[i].target;
      var card = box.parentNode;
      if (entries[i].isIntersecting) {
        beenSeen.add(box);
        continue;
      }
      if (!card || !card.classList.contains('ember-open') || !beenSeen.has(box)) continue;
      if (isCommentsPage() && !card.closest('.commentarea')) {
        // The post at the top of its own page stays open; only its video stops.
        var videos = box.querySelectorAll('video');
        for (var v = 0; v < videos.length; v++) videos[v].pause();
        continue;
      }
      collapse(card, true);
    }
  }) : null;

  /** `byItself`: closed because it scrolled away, so the page must not jump. */
  function collapse(card, byItself) {
    var box = childWithClass(card, 'ember-expanded');
    card.classList.remove('ember-open');
    var info = cardInfo.get(card);
    if (info) info.turn = (info.turn || 0) + 1;
    if (!box) return;
    var videos = box.querySelectorAll('video');
    for (var i = 0; i < videos.length; i++) {
      videos[i].pause();
      videos[i].removeAttribute('src');
      videos[i].load();
    }
    if (offScreen) offScreen.unobserve(box);
    beenSeen.delete(box);
    box.textContent = '';
    reportGallery();
    // If closing a tall picture left the card above the screen, bring it back.
    if (!byItself && card.getBoundingClientRect().top < 0) card.scrollIntoView({ block: 'start' });
  }

  function expand(card) {
    var info = cardInfo.get(card);
    var box = childWithClass(card, 'ember-expanded');
    if (!info || !box) return;
    card.classList.add('ember-open');
    var turn = info.turn = (info.turn || 0) + 1;
    box.textContent = '';
    box.appendChild(el('div', 'ember-note', 'Loading…'));
    findMedia(info).then(function (media) {
      if (info.turn !== turn) return;                       // closed or reopened meanwhile
      box.textContent = '';
      if (!media) {
        // Nothing to show in place: treat it as an ordinary link.
        collapse(card);
        location.href = info.url || info.permalink;
        return;
      }
      if (media.type === 'video') showVideo(box, media, info); else showImages(box, media, info);
      reportGallery();
    });
    if (offScreen) offScreen.observe(box);
  }

  // ------------------------------------------------------------------ taps

  function share(info) {
    var link = parseUrl(info.permalink);
    var address = link ? 'https://www.reddit.com' + link.pathname : info.url;
    if (tellApp({ t: 'share', title: info.title, url: address })) return;
    if (navigator.share) navigator.share({ title: info.title, url: address }).catch(function () {});
  }

  function onTap(event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var card = target.closest('.ember-card');
    if (!card) return;
    var info = cardInfo.get(card);
    if (!info) return;

    if (target.closest('.ember-votes, .ember-save')) return;   // these look after themselves

    if (target.closest('.ember-share')) {
      event.preventDefault();
      share(info);
      return;
    }

    var thumb = target.closest('.ember-thumb');
    if (thumb) {
      event.preventDefault();
      if (thumb.classList.contains('ember-blur')) {
        thumb.classList.remove('ember-blur');        // first tap only uncovers it
      } else if (expandsInPlace(info.kind)) {
        if (card.classList.contains('ember-open')) collapse(card); else expand(card);
      } else if (info.kind === 'text') {
        if (!isCommentsPage()) location.href = info.permalink;
      } else {
        // YouTube, other video sites and ordinary links: the app hands these to
        // the right app on the phone, or to the browser.
        location.href = info.url;
      }
      return;
    }

    if (target.closest('.ember-expanded')) {
      if (target.closest('.ember-video-bar, .ember-note')) return;
      event.preventDefault();
      collapse(card);
      return;
    }

    if (target.closest('.ember-sub')) return;                 // go to that subreddit
    if (target.closest('.ember-body')) return;                // links inside the post's text

    // Anywhere else on the card opens the comments.
    event.preventDefault();
    if (!isCommentsPage() && info.permalink) location.href = info.permalink;
  }

  doc.addEventListener('click', onTap);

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

  function setUpComment(comment) {
    comment.classList.add('ember-done');
    var entry = childWithClass(comment, 'entry');
    if (!entry) return;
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

  // ------------------------------------------- feeds that load by themselves

  var FEED_PREFIX = 'ember-feed:';
  var FEED_GAP_MS = 3000;            // at least this long between two pages
  var FEED_MAX_PER_MINUTE = 8;       // pages loaded by themselves in any one minute
  var FEED_MAX_UNSCROLLED = 3;       // pages in a row without you scrolling
  var FEED_PAUSED = 'Paused so Reddit is not asked too often.';
  var FEED_MAX_AGE = 60 * 60 * 1000;
  var FEED_MAX_CHARS = 3000000;

  var feed = {
    box: null,        // the strip under the last post: loading circle, messages
    next: null,       // address of the next page, or null at the end
    loading: false,
    stopped: '',      // why loading by itself has stopped ('' while it has not)
    lastAt: 0,
    times: [],        // when recent pages were asked for
    unscrolled: 0,    // pages loaded in a row without you scrolling in between
    trusted: false,   // you pressed "Try again" and Reddit answered
    empty: 0,         // pages in a row that added nothing
    seen: {},
    items: []         // every post added after the first page, to rebuild on Back
  };

  function isFeedPage() {
    return !isCommentsPage() && !/^\/(message|subreddits|prefs|submit|wiki|login)(\/|$)/.test(location.pathname);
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

  /** Adds posts to the end of the feed. Returns how many were new. */
  function appendRecords(records) {
    var fragment = doc.createDocumentFragment();
    var added = 0;
    for (var i = 0; i < records.length; i++) {
      var record = records[i];
      var name = record.i ? record.i.fullname : record.n;
      if (name) {
        if (feed.seen[name]) continue;
        feed.seen[name] = true;
      }
      try {
        if (record.i) {
          var host = el('div', 'ember-done');
          if (name) host.setAttribute('data-fullname', name);
          record.i.turn = 0;
          applyRecalled(record.i);
          drawCard(host, record.i, null);
          fragment.appendChild(host);
        } else {
          var holder = doc.createElement('div');
          holder.innerHTML = record.h;
          if (!holder.firstElementChild) continue;
          fragment.appendChild(holder.firstElementChild);
        }
      } catch (e) {
        continue;
      }
      feed.items.push(record);
      added++;
    }
    feed.box.parentNode.insertBefore(fragment, feed.box);
    return added;
  }

  function showFeedState() {
    var box = feed.box;
    if (!box) return;
    box.textContent = '';
    box.className = 'ember-more';
    if (feed.loading) {
      box.classList.add('ember-more-busy');
      box.appendChild(el('div', 'ember-spin'));
    } else if (feed.stopped) {
      box.classList.add('ember-more-note');
      box.appendChild(el('div', 'ember-more-text', feed.stopped));
      var again = el('button', 'ember-retry', 'Try again');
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
      box.appendChild(el('div', 'ember-more-text', 'That is everything.'));
    }
  }

  function stopFeed(why) {
    feed.loading = false;
    feed.stopped = why;
    showFeedState();
  }

  function nearEnd() {
    // "Near" is one screen's height before the end comes into view.
    return feed.box.getBoundingClientRect().top < window.innerHeight * 2;
  }

  /** Loads the next page if you are near the end. One page at a time, never ahead. */
  function checkFeed() {
    if (!feed.box || feed.loading || feed.stopped || !feed.next) return;
    if (doc.visibilityState === 'hidden') return;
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
      if (!response.ok) throw refuse('Reddit answered with an error (' + response.status + ').');
      var landed = parseUrl(response.url);
      if (!landed || landed.hostname !== 'old.reddit.com' || /^\/login/.test(landed.pathname)) {
        throw refuse('Reddit did not send the next page.');
      }
      return response.text();
    }).then(function (html) {
      var page = new DOMParser().parseFromString(html, 'text/html');
      // A page with no posts at all is not the end of the feed: it is something
      // else (a warning page, say), so keep "Try again" on offer.
      if (!feedItemsIn(page).length) throw refuse('Reddit did not send the next page.');
      var added = appendRecords(recordsFrom(page));
      var next = nextLinkIn(page);
      feed.next = (next === address) ? null : next;
      feed.empty = added ? 0 : feed.empty + 1;
      if (feed.empty >= 2) feed.next = null;        // going round in circles: stop
      feed.loading = false;
      showFeedState();
      // You asked and Reddit answered, so this feed may carry on by itself again.
      if (youAsked) feed.trusted = true;
      requestAnimationFrame(checkFeed);
    }).catch(function (error) {
      stopFeed((error && error.forYou) || 'The next page did not load. Check your connection.');
    });
  }

  function feedKey() {
    return FEED_PREFIX + location.pathname + location.search;
  }

  function cameBack() {
    try {
      var entries = performance.getEntriesByType('navigation');
      return !!entries.length && entries[0].type === 'back_forward';
    } catch (e) {
      return false;
    }
  }

  /**
   * Keeps what was added to this feed, and where you were in it, for when you come
   * Back from a post. It stays on the phone, in the page's own short-lived storage.
   */
  function saveFeed() {
    if (!feed.box) return;
    var key = feedKey();
    try {
      if (!feed.items.length) {
        sessionStorage.removeItem(key);
        return;
      }
      var data = { at: Date.now(), next: feed.next, items: feed.items, y: window.scrollY, id: '', top: 0 };
      var under = doc.elementFromPoint(window.innerWidth / 2, Math.min(120, window.innerHeight / 2));
      var anchor = under && under.closest ? under.closest('[data-fullname]') : null;
      if (anchor) {
        data.id = anchor.getAttribute('data-fullname');
        data.top = Math.round(anchor.getBoundingClientRect().top);
      }
      var text = JSON.stringify(data);
      if (text.length > FEED_MAX_CHARS) {
        sessionStorage.removeItem(key);
        return;
      }
      // Keep at most three feeds.
      var others = [];
      for (var i = 0; i < sessionStorage.length; i++) {
        var name = sessionStorage.key(i);
        if (name && name.indexOf(FEED_PREFIX) === 0 && name !== key) {
          others.push({ name: name, at: (loadJson(sessionStorage, name) || {}).at || 0 });
        }
      }
      others.sort(function (a, b) { return a.at - b.at; });
      while (others.length > 2) sessionStorage.removeItem(others.shift().name);
      try {
        sessionStorage.setItem(key, text);
      } catch (full) {
        while (others.length) sessionStorage.removeItem(others.shift().name);
        try { sessionStorage.setItem(key, text); } catch (stillFull) { sessionStorage.removeItem(key); }
      }
    } catch (e) { /* storage is switched off: Back simply starts at the first page */ }
  }

  /** After Back: puts the later pages back without asking Reddit for them again. */
  function restoreFeed() {
    var key = feedKey();
    var data = null;
    try {
      if (cameBack()) data = loadJson(sessionStorage, key);
      else sessionStorage.removeItem(key);
    } catch (e) { /* ignore */ }
    if (!data || !data.items || !(Date.now() - data.at < FEED_MAX_AGE)) {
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
      if (anchor) {
        window.scrollTo(0, Math.max(0, anchor.getBoundingClientRect().top + window.scrollY - data.top));
      } else if (data.y > 0) {
        window.scrollTo(0, data.y);
      }
    }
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
    feed.unscrolled = 0;
    onFeedScroll();
  }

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
    // From here on the stylesheet hides Reddit's own "next" button.
    doc.documentElement.classList.add('ember-auto');
    restoreFeed();
    showFeedState();
    window.addEventListener('scroll', onRealScroll, { passive: true });
    window.addEventListener('pagehide', saveFeed);
    doc.addEventListener('visibilitychange', function () {
      if (doc.visibilityState === 'hidden') saveFeed(); else onFeedScroll();
    });
    onFeedScroll();
  }

  // ------------------------------------------- sideways swipes for the panels

  /** Is `node` inside something that itself scrolls sideways (sort tabs, code, tables)? */
  function scrollsSideways(node) {
    for (var n = node; n && n !== doc.body && n.nodeType === 1; n = n.parentNode) {
      if (n.scrollWidth > n.clientWidth + 4) {
        var how = getComputedStyle(n).overflowX;
        if (how === 'auto' || how === 'scroll') return true;
      }
    }
    return false;
  }

  var swipe = null;

  // A swipe to the right that starts on the left half of the screen opens the menu.
  // A swipe to the left that starts at the right edge opens the subreddit panel.
  // Neither happens when the finger starts on a gallery (that swipe changes the
  // picture) or on anything else that scrolls sideways, and a swipe has to be
  // clearly sideways, so scrolling up and down never opens anything.
  doc.addEventListener('touchstart', function (event) {
    swipe = null;
    if (event.touches.length !== 1) return;
    var target = event.target;
    if (!target || !target.closest) return;
    if (window.visualViewport && window.visualViewport.scale > 1.05) return;   // zoomed in
    if (target.closest('.ember-gallery, .ember-video-bar, input, textarea, select')) return;
    if (scrollsSideways(target)) return;
    var touch = event.touches[0];
    var width = window.innerWidth;
    var menu = touch.clientX < width / 2;
    var panel = touch.clientX >= width - 28;
    if (menu || panel) swipe = { x: touch.clientX, y: touch.clientY, menu: menu, panel: panel };
  }, { passive: true, capture: true });

  doc.addEventListener('touchmove', function (event) {
    if (!swipe) return;
    if (event.touches.length !== 1) { swipe = null; return; }
    var dx = event.touches[0].clientX - swipe.x;
    var dy = Math.abs(event.touches[0].clientY - swipe.y);
    if (dy > 14 && dy > Math.abs(dx) / 2) { swipe = null; return; }      // up or down
    if (Math.abs(dx) < 28 || Math.abs(dx) < dy * 2) return;              // not yet clear
    if (dx > 0 && swipe.menu) tellApp({ t: 'menu' });
    else if (dx < 0 && swipe.panel) tellApp({ t: 'panel' });
    swipe = null;
  }, { passive: true, capture: true });

  doc.addEventListener('touchend', function () { swipe = null; }, { passive: true, capture: true });
  doc.addEventListener('touchcancel', function () { swipe = null; }, { passive: true, capture: true });

  // ------------------------------------------------ the subreddit you are in

  /**
   * Passes the app what Reddit put in this page's (hidden) side column: the
   * subreddit's description, how many members it has and whether you have joined.
   * Nothing is loaded for this.
   */
  function reportSide() {
    var match = /^\/r\/([A-Za-z0-9_]{2,24})(\/|$)/.exec(location.pathname);
    if (!match || /^(all|popular|mod|friends)$/i.test(match[1])) return;
    var box = doc.querySelector('.side .titlebox');
    if (!box) return;
    var active = doc.querySelector('.side .subscribe-button .option.active');
    var words = box.querySelector('.usertext-body .md');
    var members = box.querySelector('.subscribers .number');
    var online = box.querySelector('.users-online .number');
    tellApp({
      t: 'side',
      sub: match[1],
      subscribed: active ? active.classList.contains('remove') : null,
      members: members ? members.textContent.trim().slice(0, 20) : '',
      online: online ? online.textContent.trim().slice(0, 20) : '',
      loggedIn: !!modhash(),
      html: words ? words.innerHTML.slice(0, 150000) : ''
    });
  }

  /** Joins or leaves a subreddit, then tells the app whether Reddit agreed. */
  function subscribe(name, wanted) {
    var fields = { action: wanted ? 'sub' : 'unsub', sr_name: name };
    if (wanted) fields.skip_initial_defaults = 'true';
    redditAction('subscribe', fields).then(function () {
      tellApp({ t: 'subscribed', ok: true, sub: name, subscribed: !!wanted });
    }, function () {
      tellApp({ t: 'subscribed', ok: false, sub: name, subscribed: !!wanted });
    });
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


  // --------------------------------------------- your list of subreddits

  var fetchingSubs = false;

  /**
   * Reads your subscriptions from Reddit's "my subreddits" page using the login this
   * page already has, and passes the names to the app. The app asks for this at most
   * once a day, or when you pull down inside the menu.
   */
  function fetchSubs() {
    if (fetchingSubs) return;
    fetchingSubs = true;
    var names = {};
    var pagesRead = 0;

    // Your multireddits: null unless Reddit has said what they are.
    var multis = null;

    function finish(ok, status) {
      fetchingSubs = false;
      tellApp({
        t: 'subs', ok: ok, status: status || 0,
        names: Object.keys(names).map(function (key) { return names[key]; }),
        multis: multis
      });
    }

    /**
     * One small request asks Reddit for your multireddits. It is the only extra
     * request, and it is only ever made as part of this refresh.
     */
    function finishWithMultis() {
      setTimeout(function () {
        fetch('/api/multi/mine.json?raw_json=1', { credentials: 'same-origin' }).then(function (response) {
          if (response.status === 429) noteSlow();
          if (!response.ok) return null;
          return response.json();
        }).then(function (list) {
          if (list && typeof list.length === 'number') {
            var found = [];
            for (var i = 0; i < list.length && found.length < 100; i++) {
              var data = list[i] && list[i].data;
              var multi = data && multiFrom(data.path, data.display_name || data.name);
              if (multi) found.push(multi);
            }
            multis = found;
          }
        }).catch(function () { /* keep the list the app already has */ }).then(function () {
          finish(true, 200);
        });
      }, 1000);
    }

    function collect(links) {
      var found = 0;
      for (var i = 0; i < links.length; i++) {
        var match = /\/r\/([A-Za-z0-9_]{2,24})\/?$/.exec(links[i].getAttribute('href') || '');
        if (!match) continue;
        names[match[1].toLowerCase()] = match[1];
        found++;
      }
      return found;
    }

    function read(address) {
      pagesRead++;
      fetch(address, { credentials: 'same-origin' }).then(function (response) {
        if (response.status === 429) noteSlow();
        if (!response.ok) { finish(false, response.status); return; }
        var landed = parseUrl(response.url);
        if (!landed || landed.pathname.indexOf('/subreddits') !== 0) { finish(false, 401); return; }
        return response.text().then(function (html) {
          var page = new DOMParser().parseFromString(html, 'text/html');
          // The box at the side lists every subscription at once when it is there.
          var all = collect(page.querySelectorAll('.subscription-box li a.title'));
          collect(page.querySelectorAll('#siteTable .thing.subreddit a.title'));
          var next = page.querySelector('.nav-buttons .next-button a');
          var nextUrl = next && parseUrl(next.getAttribute('href'));
          if (!all && nextUrl && nextUrl.hostname === 'old.reddit.com' && pagesRead < 8) {
            setTimeout(function () { read(nextUrl.pathname + nextUrl.search); }, 1500);
          } else {
            finishWithMultis();
          }
        });
      }).catch(function () { finish(false, 0); });
    }

    read('/subreddits/mine/?limit=100');
  }

  window.__ember = { fetchSubs: fetchSubs, subscribe: subscribe };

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

  function processPage() {
    removeThemes();
    setUpAll('.thing.link:not(.ember-done)', setUpPost);
    setUpAll('.search-result-link:not(.ember-done)', setUpSearchResult);
    setUpAll('.thing.comment:not(.ember-done)', setUpComment);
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

  /** Lets the app show its orange dot when the envelope in Reddit's header is lit. */
  function reportMail() {
    var mail = doc.getElementById('mail');
    if (mail) tellApp({ t: 'mail', unread: mail.classList.contains('havemail') });
  }

  function ready() {
    try {
      // Move our stylesheet to the end so it wins over Reddit's own.
      if (doc.head) doc.head.appendChild(style);
      processPage();
      reportMail();
      noteIfRefused();
      setUpFeed();
      reportSide();
    } finally {
      reveal();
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

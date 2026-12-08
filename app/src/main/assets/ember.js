/*
 * Ember restyle script.
 *
 * Runs inside old.reddit.com pages only. It adds the stylesheet from ember.css
 * and redraws every post as the same small card: subreddit and time on top, the
 * title beside a square thumbnail, a type label, and one row of buttons. It also
 * handles what a tap does (open the comments, grow a picture inside its card,
 * play a Reddit video in place, or hand a link to another app).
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
    if (!(n >= 0)) return '';
    if (n < 1000) return String(n);
    if (n < 100000) return (Math.round(n / 100) / 10) + 'k';
    return Math.round(n / 1000) + 'k';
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
    return {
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
      flair: flair ? (flair.getAttribute('title') || flair.textContent).trim() : '',
      thumb: thumbImg ? thumbImg.src : '',
      // Reddit keeps its own preview either in an attribute or, on a comments page,
      // already drawn inside the (hidden) box.
      cachedHtml: expando
        ? (expando.getAttribute('data-cachedhtml') ||
           (expando.querySelector('img.preview') ? expando.innerHTML : null))
        : null
    };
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
    return {
      fullname: result.getAttribute('data-fullname') || '',
      title: titleLink ? titleLink.textContent : '',
      url: url,
      permalink: permalink,
      subreddit: subLink ? subLink.textContent.trim().replace(/^\/?r\//, '') : '',
      author: authorLink ? authorLink.textContent.trim() : '',
      time: time ? Date.parse(time.getAttribute('datetime')) || 0 : 0,
      comments: commentsLink ? parseInt(commentsLink.textContent.replace(/[^0-9]/g, ''), 10) : NaN,
      score: score ? parseInt(score.textContent.replace(/[^0-9-]/g, ''), 10) : NaN,
      domain: parsed ? parsed.hostname.toLowerCase() : '',
      self: !outLink,
      gallery: false,
      nsfw: !!result.querySelector('.nsfw-stamp'),
      spoiler: !!result.querySelector('.spoiler-stamp'),
      stickied: false,
      flair: flair ? (flair.getAttribute('title') || flair.textContent).trim() : '',
      thumb: thumbImg ? thumbImg.src : '',
      cachedHtml: null
    };
  }

  // --------------------------------------------------------- drawing a card

  var cardInfo = new WeakMap();

  /**
   * Draws the card inside `host` (the post as Reddit sent it). `votes` and `buttons`
   * are Reddit's own working vote arrows and button list when the page has them.
   */
  function drawCard(host, info, votes, buttons, body) {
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
    if (info.flair) labels.appendChild(el('span', 'ember-tag', info.flair));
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
    if (votes) {
      actions.appendChild(votes);
    } else {
      actions.appendChild(ownVotes(info));
    }
    var comments = el('a', 'ember-comments', isNaN(info.comments) ? '' : shortCount(info.comments));
    comments.href = info.permalink || info.url;
    actions.appendChild(comments);
    actions.appendChild(el('span', 'ember-gap'));
    if (buttons) {
      for (var li = buttons.firstElementChild; li; li = li.nextElementSibling) {
        if (li.classList.contains('save-button')) li.classList.add('ember-keep');
      }
      actions.appendChild(buttons);
    } else if (info.fullname) {
      actions.appendChild(ownSave(info));
    }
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
    var votes = childWithClass(post, 'midcol');
    var buttons = entry.querySelector('ul.flat-list.buttons');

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

    drawCard(post, info, votes, buttons, body);

    // On the comments page a plain picture is shown at full size straight away.
    if (isCommentsPage() && info.kind === 'image' && !info.nsfw && !info.spoiler && quickMedia(info)) {
      expand(post);
    }
  }

  function setUpSearchResult(result) {
    result.classList.add('ember-done');
    drawCard(result, readSearchResult(result), null, null, null);
  }

  // -------------------- votes and save where Reddit gives no buttons (search)

  function modhash() {
    try {
      if (window.r && window.r.config && window.r.config.modhash) return window.r.config.modhash;
    } catch (e) { /* fall through */ }
    var field = doc.querySelector('form.logout input[name="uh"]');
    return field ? field.value : '';
  }

  /** Asks Reddit to do something as you, the way its own buttons do. */
  function redditAction(name, fields) {
    var hash = modhash();
    if (!hash) return Promise.reject(new Error('logged out'));
    fields.uh = hash;
    return fetch('/api/' + name, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: new URLSearchParams(fields).toString()
    }).then(function (response) {
      if (response.status === 429) tellApp({ t: 'slow' });
      if (!response.ok) throw new Error('http ' + response.status);
    });
  }

  function ownVotes(info) {
    var box = el('div', 'ember-votes');
    var up = el('button', 'ember-arrow up');
    var score = el('span', 'ember-score', isNaN(info.score) ? '•' : shortCount(info.score));
    var down = el('button', 'ember-arrow down');
    up.type = down.type = 'button';
    up.setAttribute('aria-label', 'upvote');
    down.setAttribute('aria-label', 'downvote');
    var mine = 0;

    function show() {
      box.classList.toggle('likes', mine === 1);
      box.classList.toggle('dislikes', mine === -1);
      if (!isNaN(info.score)) score.textContent = shortCount(info.score + mine);
    }

    function vote(direction) {
      if (!info.fullname) return;
      var before = mine;
      mine = (mine === direction) ? 0 : direction;
      show();
      redditAction('vote', { id: info.fullname, dir: String(mine) }).catch(function () {
        mine = before;
        show();
      });
    }

    up.addEventListener('click', function (e) { e.stopPropagation(); vote(1); });
    down.addEventListener('click', function (e) { e.stopPropagation(); vote(-1); });
    box.appendChild(up);
    box.appendChild(score);
    box.appendChild(down);
    return box;
  }

  function ownSave(info) {
    var button = el('button', 'ember-save');
    button.type = 'button';
    button.setAttribute('aria-label', 'Save');
    var saved = false;
    button.addEventListener('click', function (e) {
      e.stopPropagation();
      saved = !saved;
      button.classList.toggle('ember-saved', saved);
      redditAction(saved ? 'save' : 'unsave', { id: info.fullname }).catch(function () {
        saved = !saved;
        button.classList.toggle('ember-saved', saved);
      });
    });
    return button;
  }

  // ------------------------------------- finding the full picture or video

  var canPlayHls = (function () {
    try { return !!doc.createElement('video').canPlayType('application/vnd.apple.mpegurl'); }
    catch (e) { return false; }
  })();

  function httpsOnly(url) {
    return (typeof url === 'string' && /^https:\/\//i.test(url)) ? url : '';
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
      if (!isGif && info.cachedHtml) {
        var parsed = new DOMParser().parseFromString(info.cachedHtml, 'text/html');
        var images = parsed.querySelectorAll('img.preview');
        if (images.length === 1 && !parsed.querySelector('video, iframe')) {
          var src = httpsOnly(images[0].getAttribute('src'));
          if (src) {
            return { type: 'images', items: [{
              src: src,
              w: parseInt(images[0].getAttribute('width'), 10) || 0,
              h: parseInt(images[0].getAttribute('height'), 10) || 0
            }] };
          }
        }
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
      if (response.status === 429) tellApp({ t: 'slow' });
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
    var strip = el('div', 'ember-gallery');
    for (var i = 0; i < media.items.length; i++) {
      addPicture(strip.appendChild(el('div', 'ember-slide')), media.items[i], info);
    }
    var count = el('div', 'ember-count', '1 / ' + media.items.length);
    strip.addEventListener('scroll', function () {
      var at = Math.round(strip.scrollLeft / Math.max(1, strip.clientWidth)) + 1;
      count.textContent = Math.min(media.items.length, Math.max(1, at)) + ' / ' + media.items.length;
    }, { passive: true });
    box.appendChild(strip);
    box.appendChild(count);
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

  function collapse(card) {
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
    box.textContent = '';
    // If closing a tall picture left the card above the screen, bring it back.
    if (card.getBoundingClientRect().top < 0) card.scrollIntoView({ block: 'start' });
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
    });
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

    // Reddit's own vote arrows and save button, and our search-page copies of them.
    if (target.closest('.ember-actions .midcol, .ember-actions ul.buttons, .ember-votes, .ember-save')) return;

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
    var votes = childWithClass(comment, 'midcol');
    if (votes) bar.appendChild(votes);
    markButtons(buttons, keepOnComment);
    bar.appendChild(buttons);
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

    function finish(ok, status) {
      fetchingSubs = false;
      tellApp({
        t: 'subs', ok: ok, status: status || 0,
        names: Object.keys(names).map(function (key) { return names[key]; })
      });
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
        if (response.status === 429) tellApp({ t: 'slow' });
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
            finish(true, 200);
          }
        });
      }).catch(function () { finish(false, 0); });
    }

    read('/subreddits/mine/?limit=100');
  }

  window.__ember = { fetchSubs: fetchSubs };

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

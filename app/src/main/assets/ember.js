/*
 * Ember restyle script.
 *
 * Runs inside old.reddit.com pages only. It adds the stylesheet from ember.css
 * and rearranges each post and comment a little so the vote and comment buttons
 * can sit in one big, easy-to-tap row. It never touches your login details.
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

  function el(tag, className) {
    var node = doc.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  /** First direct child of `parent` that has the given class. */
  function childWithClass(parent, className) {
    for (var c = parent.firstElementChild; c; c = c.nextElementSibling) {
      if (c.classList.contains(className)) return c;
    }
    return null;
  }

  /** Marks the buttons we want to keep visible; the stylesheet hides the rest. */
  function markButtons(list, shouldKeep) {
    for (var li = list.firstElementChild; li; li = li.nextElementSibling) {
      if (shouldKeep(li)) li.classList.add('ember-keep');
    }
  }

  function keepOnPost(li) {
    return !!li.querySelector('a.comments') ||
      li.classList.contains('link-save-button') ||
      !!li.querySelector('.hide-button');
  }

  function keepOnComment(li) {
    if (li.classList.contains('reply-button')) return true;
    if (li.classList.contains('comment-save-button')) return true;
    var link = li.querySelector('a.bylink');
    // "context" and "full comments" are useful on the inbox and profile pages;
    // plain "permalink" is just noise inside a thread.
    return !!link && link.textContent.trim() !== 'permalink';
  }

  // ----------------------------------------------------------------- posts

  var DIRECT_IMAGE = /^https?:\/\/i\.redd\.it\/[^?#]+\.(jpe?g|png|webp)$/i;

  /** Builds a full-width preview image for a simple image post, or returns null. */
  function buildPreview(post) {
    if (post.classList.contains('over18') || post.classList.contains('spoiler') ||
        post.classList.contains('self')) {
      return null;
    }

    var href = post.getAttribute('data-url') || '';
    var src = null, width = null, height = null;

    // Old Reddit keeps the markup for its own preview in an attribute. It holds
    // a sensibly sized image address, which is lighter than the original file.
    var expando = post.querySelector('.entry .expando');
    var cached = expando && expando.getAttribute('data-cachedhtml');
    if (cached) {
      var parsed = new DOMParser().parseFromString(cached, 'text/html');
      if (!parsed.querySelector('video, iframe, [class*="gallery"]')) {
        var images = parsed.querySelectorAll('img.preview');
        if (images.length === 1) {
          src = images[0].getAttribute('src');
          width = images[0].getAttribute('width');
          height = images[0].getAttribute('height');
        }
      }
    }
    if (!src && DIRECT_IMAGE.test(href)) src = href;
    if (!src || !/^https:\/\//i.test(src)) return null;

    var link = el('a', 'ember-preview');
    link.href = href || src;
    var img = el('img');
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = '';
    if (width && height) {
      img.setAttribute('width', width);
      img.setAttribute('height', height);
    }
    img.src = src;
    link.appendChild(img);
    return link;
  }

  function setUpPost(post) {
    post.classList.add('ember-done');
    var entry = childWithClass(post, 'entry');
    if (!entry) return;

    var bar = el('div', 'ember-actions');
    var votes = childWithClass(post, 'midcol');
    if (votes) bar.appendChild(votes);
    var buttons = entry.querySelector('ul.flat-list.buttons');
    if (buttons) {
      markButtons(buttons, keepOnPost);
      bar.appendChild(buttons);
    }

    // Everything new goes after the title area but before any nested content.
    var before = childWithClass(post, 'child') || childWithClass(post, 'clearleft');
    var preview = buildPreview(post);
    if (preview) {
      post.insertBefore(preview, before);
      post.classList.add('ember-has-preview');
    }
    post.insertBefore(bar, before);
  }

  // -------------------------------------------------------------- comments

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

  // ------------------------------------------------------------------ main

  function processPage() {
    var i, list;
    list = doc.querySelectorAll('.thing.link:not(.ember-done)');
    for (i = 0; i < list.length; i++) {
      try { setUpPost(list[i]); } catch (e) { /* leave this one as Reddit drew it */ }
    }
    list = doc.querySelectorAll('.thing.comment:not(.ember-done)');
    for (i = 0; i < list.length; i++) {
      try { setUpComment(list[i]); } catch (e) { /* leave this one as Reddit drew it */ }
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

  function ready() {
    try {
      // Subreddit themes are written for desktop and fight the dark layout.
      var themes = doc.querySelectorAll('link[title="applied_subreddit_stylesheet"]');
      for (var i = 0; i < themes.length; i++) themes[i].remove();

      // Move our stylesheet to the end so it wins over Reddit's own.
      if (doc.head) doc.head.appendChild(style);

      processPage();

      // Reddit adds things later ("load more comments", opened previews).
      new MutationObserver(scheduleProcess).observe(doc.body, { childList: true, subtree: true });
    } finally {
      reveal();
    }
  }

  // The page stays blank (black) until it has been rearranged, so you never see
  // the desktop layout flash by. The timer is a safety net in case that stalls.
  setTimeout(reveal, 2500);

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', ready);
  } else {
    ready();
  }
})();

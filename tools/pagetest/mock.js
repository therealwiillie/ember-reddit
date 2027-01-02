// A stand-in for old.reddit.com, for testing ember.js and ember.css in a headless browser.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..', 'app', 'src', 'main', 'assets') + path.sep;
const SHELL = '<!DOCTYPE html><html class="ember-shell"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>reddit</title></head><body></body></html>';

function script(theme) {
  const css = fs.readFileSync(ROOT + 'ember.css', 'utf8');
  const js = fs.readFileSync(ROOT + 'ember.js', 'utf8').replace('"__EMBER_CSS__"', JSON.stringify(css));
  return 'window.__notes = window.__notes || []; window.EmberNative = { postMessage: function (m) { window.__notes.push(JSON.parse(m)); } };\n' +
    (theme ? 'window.__emberTheme = ' + JSON.stringify(theme) + ';\n' : '') + js;
}

function thing(i, sub, author, self, link) {
  const id = 'p' + i;
  const there = link || 'https://example.com/' + i;
  const domain = link ? new URL(link).hostname : 'example.com';
  return `<div class="thing id-t3_${id} link ${self ? 'self' : ''}" data-fullname="t3_${id}" data-author="${author}" data-subreddit="${sub}" data-permalink="/r/${sub}/comments/${id}/title_${i}/" data-url="${self ? '/r/' + sub + '/comments/' + id + '/title_' + i + '/' : there}" data-domain="${self ? 'self.' + sub : domain}" data-timestamp="${Date.now() - i * 3600000}" data-comments-count="${i * 3}" data-score="${i * 10}">
  <div class="midcol unvoted"><div class="arrow up"></div><div class="score unvoted" title="${i * 10}">${i * 10}</div><div class="arrow down"></div></div>
  <div class="entry unvoted"><div class="top-matter"><p class="title"><a class="title" href="/r/${sub}/comments/${id}/title_${i}/">Post number ${i} with a reasonably long title to wrap</a> <span class="linkflairlabel" title="News">News</span></p>
  <p class="tagline">submitted by <a class="author" href="https://old.reddit.com/user/${author}">${author}</a></p>
  <ul class="flat-list buttons"><li class="first"><a class="comments" href="/r/${sub}/comments/${id}/title_${i}/">${i * 3} comments</a></li></ul></div></div><div class="child"></div><div class="clearleft"></div></div>`;
}

function profileComment(i, author) {
  const id = 'c' + i;
  return `<div class="thing id-t1_${id} noncollapsed comment" data-fullname="t1_${id}" data-type="comment" data-author="${author}" data-subreddit="test" data-permalink="/r/test/comments/p1/title_1/${id}/">
  <p class="parent"><a name="${id}"></a><a href="/r/test/comments/p1/title_1/" class="title" rel="nofollow">Post number 1 with a title</a> by <a class="author" href="https://old.reddit.com/user/bob">bob</a> in <a class="subreddit hover" href="https://old.reddit.com/r/test/">test</a></p>
  <div class="midcol unvoted"><div class="arrow up"></div><div class="arrow down"></div></div>
  <div class="entry unvoted"><p class="tagline"><a href="javascript:void(0)" class="expand">[–]</a><a class="author" href="https://old.reddit.com/user/${author}">${author}</a> <span class="score dislikes" title="${i + 3}">${i + 3} points</span><span class="score unvoted" title="${i + 4}">${i + 4} points</span><span class="score likes" title="${i + 5}">${i + 5} points</span> <time datetime="${new Date(Date.now() - 7200000).toISOString()}">2 hours ago</time></p>
  <form class="usertext"><div class="usertext-body"><div class="md"><p>Profile comment ${i} with a <a href="https://example.com/x">link</a>.</p></div></div></form>
  <ul class="flat-list buttons"><li class="first"><a class="bylink" href="/r/test/comments/p1/title_1/${id}/">permalink</a></li><li><a class="bylink" href="/r/test/comments/p1/title_1/${id}/?context=3">context</a></li></ul></div><div class="child"></div><div class="clearleft"></div></div>`;
}

const SIDE_COLUMN = '<div class="side"><div class="titlebox"><div class="usertext-body"><div class="md"><p>About test</p></div></div></div></div>';

function redditPage(bodyClass, inner, extra) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>page</title>
  <script>window.r = { config: { modhash: "hash123", vote_hash: "vh" } };</script></head>
  <body class="${bodyClass} loggedin"><div id="header"><div id="header-bottom-left"><ul class="tabmenu"><li class="selected"><a class="choice" href="https://old.reddit.com/r/test/">hot</a></li><li><a class="choice" href="https://old.reddit.com/r/test/new/">new</a></li></ul></div>
  <div id="header-bottom-right"><span class="user"><a href="/user/me">me</a></span><a id="mail" class="nohavemail" href="/message/inbox/">m</a><form class="logout" method="post" action="/logout"><input type="hidden" name="uh" value="hash123"></form></div></div>
  ${SIDE_COLUMN}
  <div class="content" role="main">${inner}</div>${extra || ''}</body></html>`;
}

function feedPage(sub, size, links) {
  let items = '';
  // `links` gives chosen posts an address of their own: { 1: 'https://…' }.
  for (let i = 1; i <= (size || 6); i++) items += thing(i, sub, i % 2 ? 'alice' : '[deleted]', i % 2 === 0 && !(links && links[i]), links && links[i]);
  return redditPage('listing-page', `<div id="siteTable" class="sitetable linklisting">${items}<!--next--></div>`);
}

function profilePage(name) {
  return redditPage('listing-page profile-page', `<div id="siteTable" class="sitetable linklisting">${thing(1, 'test', name, true)}${profileComment(1, name)}${profileComment(2, name)}</div>`);
}

function comment(id, author, body, replies, extra) {
  return { kind: 't1', data: Object.assign({ name: 't1_' + id, id: id, author: author, body_html: '<div class="md">' + body + '</div>', score: 5, likes: null, saved: false, created_utc: Date.now() / 1000 - 600, replies: replies ? { kind: 'Listing', data: { children: replies } } : '' }, extra || {}) };
}

function postJson(wide, world) {
  world = world || {};
  const long = '<p>' + 'Long comment text that goes on. '.repeat(120) + '</p>';
  // A block of code and a table too wide for a phone: both scroll sideways inside the comment.
  const code = '<pre><code>' + 'a_very_long_line_of_code_that_does_not_wrap '.repeat(12) + '</code></pre>';
  const table = '<table><thead><tr>' + '<th>Column heading</th>'.repeat(14) + '</tr></thead><tbody><tr>' + '<td>cell contents</td>'.repeat(14) + '</tr></tbody></table>';
  return [
    { kind: 'Listing', data: { modhash: 'hash123', children: [{ kind: 't3', data: { name: 't3_p1', id: 'p1', title: 'Post number 1 with a reasonably long title to wrap', subreddit: 'test', author: 'alice', permalink: '/r/test/comments/p1/title_1/', url: 'https://old.reddit.com/r/test/comments/p1/title_1/', is_self: true, selftext_html: world.postBody || '<div class="md"><p>The body of the post with a <a href="https://example.com/">link</a>.</p></div>', score: 10, num_comments: 4, created_utc: Date.now() / 1000 - 3600, domain: 'self.test' } }] } },
    { kind: 'Listing', data: { children: (wide ? [comment('w1', 'wendy', '<p>Wide things:</p>' + code + table)] : []).concat([
      comment('c1', 'carol', '<p>First comment with <a href="https://example.com/in-comment">a link</a> and <span class="md-spoiler-text">hidden words</span>.</p>', [comment('c2', 'dave', '<p>A reply.</p>', [comment('c3', 'alice', '<p>Nested reply by the poster.</p>', null, { is_submitter: true })])]),
      comment('c4', '[deleted]', '<p>[removed]</p>'),
      comment('c5', 'erin', long, [comment('c6', 'frank', '<p>Reply under the long one.</p>')]),
      comment('c7', 'AutoModerator', '<p>Automatic notice.</p>', null, { distinguished: 'moderator' })
    ]).concat(world.moreComments || []) } }
  ];
}

/**
 * Reddit's answer for one comment's own address: the post, and of the comments only
 * the one asked for with everything under it, inside the last `context` of the ones
 * it was answering. A comment the post does not have is given a place under c2, with
 * a reply of its own. `world.gone` names comments that are not there any more.
 */
function onlyConversation(answer, id, context, world) {
  const name = 't1_' + id;
  const gone = (world.gone || []).includes(id);
  const find = (list, trail) => {
    for (const c of list) {
      if (c.kind !== 't1') continue;
      if (c.data.name === name) return trail.concat([c]);
      const under = c.data.replies && find(c.data.replies.data.children, trail.concat([c]));
      if (under) return under;
    }
    return null;
  };
  let trail = gone ? null : find(answer[1].data.children, []);
  if (!trail && !gone) {
    const c1 = answer[1].data.children.find((c) => c.data.name === 't1_c1');
    const c2 = c1.data.replies.data.children[0];
    trail = [c1, c2, comment(id, world.focusAuthor || 'carol', world.focusBody || '<p>The comment that was asked for.</p>', world.focusReplies || [comment(id + 'x', 'heidi', '<p>An answer to it.</p>')], world.focusExtra)];
  }
  if (!trail) { answer[1].data.children = []; return answer; }
  const kept = trail.slice(-1 - Math.min(8, context || 0));
  for (let i = 0; i < kept.length - 1; i++) kept[i].data.replies = { kind: 'Listing', data: { children: [kept[i + 1]] } };
  answer[1].data.children = [kept[0]];
  return answer;
}

// ---- Reddit's data for a person's lists and for search

function postData(i, extra) {
  return { kind: 't3', data: Object.assign({ name: 't3_q' + i, id: 'q' + i, title: 'Listed post number ' + i + ' with a reasonably long title to wrap', subreddit: 'test', author: 'alice', permalink: '/r/test/comments/q' + i + '/listed_' + i + '/', url: 'https://example.com/' + i, domain: 'example.com', is_self: false, score: i * 7, likes: null, saved: false, num_comments: i, created_utc: Date.now() / 1000 - i * 3600, thumbnail: 'default', over_18: false }, extra || {}) };
}

function listedComment(i, author, extra) {
  return { kind: 't1', data: Object.assign({ name: 't1_c' + i, id: 'c' + i, author: author, body_html: '<div class="md"><p>Listed comment ' + i + ' with a <a href="https://example.com/in-listed">link</a>.</p></div>', score: i + 4, likes: null, saved: false, created_utc: Date.now() / 1000 - 7200, subreddit: 'test', link_title: 'Post number 1 with a title', link_permalink: 'https://www.reddit.com/r/test/comments/p1/title_1/', link_id: 't3_p1', permalink: (i % 2 ? '' : 'https://www.reddit.com') + '/r/test/comments/p1/title_1/c' + i + '/', over_18: false }, extra || {}) };
}

function userListing(name, where, params, world) {
  const after = params.get('after');
  const size = world.listSize || 3;
  const children = [];
  const start = after ? parseInt(after.replace(/^t\d_/, '').replace(/\D/g, ''), 10) : 0;
  for (let i = start + 1; i <= start + size; i++) {
    if (where !== 'comments') children.push(postData(i + (where === 'submitted' ? 100 : 0), Object.assign({ author: name }, world.postExtra ? world.postExtra(i) : {})));
    if (where !== 'submitted') children.push(listedComment(i, name, world.listed ? world.listed(i) : (world.listBody ? { body_html: world.listBody } : undefined)));
  }
  const more = start + size < (world.listPages || 1) * size;
  return { kind: 'Listing', data: { modhash: world.loggedOut ? '' : 'hash123', after: more ? 't1_c' + (start + size) : null, children } };
}

function searchListing(params, world) {
  const type = params.get('type') || 'link';
  if (world.searchPlainOnly && /sr|user/.test(type)) return { message: 'Bad Request', error: 400 };
  const after = params.get('after');
  const start = after ? parseInt(after.replace(/^t\d_/, '').replace(/\D/g, ''), 10) : 0;
  const posts = [];
  if (params.get('q') !== 'nothingatall' && !(world.searchWideEmpty && /sr|user/.test(type))) {
    for (let i = start + 1; i <= start + 4; i++) {
      posts.push(postData(i, world.allNsfw ? { over_18: true } : i === start + 2 ? { over_18: true, title: 'An NSFW result ' + i } : (i === start + 3 ? { url: 'https://www.youtube.com/watch?v=abc', domain: 'youtube.com' } : {})));
    }
  }
  const more = start + 4 < (world.searchPages || 1) * 4;
  const links = { kind: 'Listing', data: { modhash: 'hash123', after: more ? 't3_q' + (start + 4) : null, children: posts } };
  if (!/sr|user/.test(type) || after) return links;
  const subs = { kind: 'Listing', data: { after: 't5_zzz', children: [
    { kind: 't5', data: { display_name: 'cats', subscribers: 4200000, over18: false, icon_img: '' } },
    { kind: 't5', data: { display_name: 'spicycats', subscribers: 1200, over18: true, icon_img: '' } }
  ] } };
  const people = { kind: 'Listing', data: { after: null, children: [{ kind: 't2', data: { name: 'catperson', link_karma: 900, comment_karma: 600 } }] } };
  return world.searchFlat ? { kind: 'Listing', data: { modhash: 'hash123', after: links.data.after, children: subs.data.children.concat(people.data.children, posts) } } : [subs, people, links];
}

function searchPage(q) {
  let results = '';
  for (let i = 1; i <= 3; i++) {
    results += `<div class="search-result search-result-link has-thumbnail" data-fullname="t3_s${i}"><div class="search-result-header"><a class="search-title may-blank" href="https://old.reddit.com/r/test/comments/s${i}/found_${i}/">Found post number ${i} with a very long title that would run off the right edge of a narrow screen if nothing held it back</a></div>
    <div class="search-result-meta"><span class="search-score">${i * 11} points</span> <a class="search-comments may-blank" href="https://old.reddit.com/r/test/comments/s${i}/found_${i}/">${i} comments</a> <span class="search-time">submitted <time datetime="${new Date(Date.now() - 86400000).toISOString()}">1 day ago</time></span> <span class="search-author">by <a class="author" href="https://old.reddit.com/user/alice">alice</a></span> to <a class="search-subreddit-link" href="https://old.reddit.com/r/test/">r/test</a></div></div>`;
  }
  return redditPage('search-page combined-search-page', `<div class="searchpane raisedbox" style="width:1100px"><form id="search" action="/search"><input type="text" name="q" value="${q}" style="width:900px"><input type="submit" value="search"><div id="searchexpando"><label><input type="checkbox" name="restrict_sr">limit my search to r/test</label><a href="/wiki/search">advanced search: by author, subreddit...</a></div></form></div>
  <div class="search-result-listing"><header class="search-result-group-header">subreddits</header><div class="search-result search-result-subreddit"><div class="search-result-header"><a class="search-title" href="https://old.reddit.com/r/cats/">r/cats</a></div><div class="search-result-meta">4,200,000 subscribers</div></div></div>
  <div class="search-result-listing"><header class="search-result-group-header">posts</header><div class="menuarea" style="float:right;margin-left:900px"><div class="spacer"><span class="dropdown-title lightdrop">sorted by: </span><div class="dropdown lightdrop"><span class="selected">relevance</span></div></div></div><div class="search-result-group">${results}</div></div>`);
}

/** Reddit's own search page for a question, as a fetch gets it: what the fast search page reads. */
function searchHtml(url, world) {
  const params = url.searchParams;
  const listing = searchListing(new URLSearchParams([...params, ['type', 'link']]), world);
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  let results = '';
  for (const child of listing.data.children) {
    const d = child.data;
    const there = 'https://old.reddit.com' + d.permalink;
    results += `<div class="search-result search-result-link" data-fullname="${d.name}"><div class="search-result-header"><a class="search-title may-blank" href="${there}">${esc(d.title)}</a>${d.over_18 ? ' <span class="nsfw-stamp stamp">NSFW</span>' : ''}</div>
    <div class="search-result-meta"><span class="search-score">${d.score} points</span> <a class="search-comments may-blank" href="${there}">${d.num_comments} comments</a> <span class="search-time">submitted <time datetime="${new Date(d.created_utc * 1000).toISOString()}">a while ago</time></span> <span class="search-author">by <a class="author" href="https://old.reddit.com/user/${d.author}">${d.author}</a></span> to <a class="search-subreddit-link" href="https://old.reddit.com/r/${d.subreddit}/">r/${d.subreddit}</a></div>
    ${d.is_self ? '' : `<div class="search-result-footer"><a class="search-link may-blank" href="${esc(d.url)}">${esc(d.url)}</a></div>`}</div>`;
  }
  let subs = '';
  if (!params.get('restrict_sr') && !params.get('after')) {
    subs = `<div class="search-result-listing"><header class="search-result-group-header">subreddits</header>
    <div class="search-result search-result-subreddit"><div class="search-result-header"><a class="search-title" href="https://old.reddit.com/r/cats/">r/cats</a></div><div class="search-result-meta"><span class="search-subscribers">4,200,000 subscribers</span></div></div>
    <div class="search-result search-result-subreddit"><div class="search-result-header"><a class="search-title" href="https://old.reddit.com/r/spicycats/">r/spicycats</a> <span class="nsfw-stamp stamp">NSFW</span></div><div class="search-result-meta"><span class="search-subscribers">1,200 subscribers</span></div></div></div>`;
    if (world && world.searchNames) subs = '<div class="search-result-listing">' + world.searchNames.map((name) => `<div class="search-result search-result-subreddit"><div class="search-result-header"><a class="search-title" href="https://old.reddit.com/r/${name}/">r/${name}</a></div></div>`).join('') + '</div>';
  }
  let nav = '';
  if (listing.data.after) {
    const next = new URLSearchParams(params);
    next.set('count', String((parseInt(params.get('count'), 10) || 0) + listing.data.children.length));
    next.set('after', listing.data.after);
    nav = `<div class="nav-buttons"><span class="nextprev">view more: <a href="https://old.reddit.com${url.pathname}?${esc(next.toString())}" rel="nofollow next">next &rsaquo;</a></span></div>`;
  }
  return redditPage('search-page combined-search-page', `<div class="searchpane raisedbox"><form id="search" action="/search"><input type="text" name="q" value="${esc(params.get('q') || '')}"></form></div>${subs}
  <div class="search-result-listing"><header class="search-result-group-header">posts</header><div class="search-result-group">${results}</div>${nav}</div>`);
}

/**
 * A page of Reddit's own as it really arrives: in pieces. With `world.slow` (in
 * milliseconds) the page waits that long for a script part-way down its list
 * (after its second post or comment) and again at its end, the way Reddit's pages
 * wait for their own scripts. Until the last one is in, the page is not complete.
 */
function slowed(html, world) {
  if (!world.slow || typeof html !== 'string') return html;
  const tag = (n) => '<script src="/ember-test-slow.js?' + n + '"></script>';
  let seen = 0;
  let out = html.replace(/<div class="thing /g, (m) => (++seen === 3 ? tag(1) + m : m));
  out = out.includes('</body>') ? out.replace('</body>', tag(2) + '</body>') : out + tag(2);
  return out;
}

const about = { kind: 't5', data: { display_name: 'Test', submission_type: 'any', allow_images: true, allow_videos: true, link_flair_enabled: true, spoilers_enabled: true, over18: false, user_is_banned: false, subscribers: 1234, accounts_active: 12, description_html: '<div class="md"><p>About</p></div>', submit_text_html: '<div class="md"><p>Please read the rules before posting. See <a href="https://example.com/wiki">the wiki</a>.</p></div>',
  // What the subreddit panel shows (see "the subreddit you are in" in ember.js).
  title: 'A subreddit for testing Ember', public_description: 'The short description.', public_description_html: '<div class="md"><p>The short description.</p></div>',
  created_utc: Date.UTC(2021, 2, 12, 12) / 1000, user_is_subscriber: true,
  community_icon: 'https://styles.redditmedia.com/t5_2qh1i/styles/communityIcon_abc.png?width=256&format=png&s=0123456789abcdef', icon_img: '' } };
const flairs = [
  { id: 'f1', text: 'Discussion', text_editable: false, richtext: [{ e: 'text', t: 'Discussion' }] },
  { id: 'f2', text: 'Custom', text_editable: true, richtext: [{ e: 'text', t: 'Custom' }] },
  { id: 'f3', text: 'News', text_editable: false, richtext: [] }
];
const rules = { rules: [
  { kind: 'link', short_name: 'Be kind', description_html: '<div class="md"><p>No personal attacks.</p></div>' },
  { kind: 'comment', short_name: 'Comment-only rule', description_html: '' },
  { kind: 'all', short_name: 'No reposts', description_html: '<div class="md"><p>Search first.</p></div>' }
] };

/**
 * Serves the mock. `world` holds what the test wants Reddit to do and records
 * what the page asked: world.log (every request), world.submit (answer to /api/submit),
 * world.cors (does the file store answer with CORS headers), world.asset (status for the lease).
 */
async function serve(context, world) {
  world.log = [];
  world.posts = [];
  world.uploads = [];
  await context.route('https://old.reddit.com/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    world.log.push(request.method() + ' ' + path + url.search);
    const json = (body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/ember-test-slow.js') {
      await new Promise((r) => setTimeout(r, world.slow || 0));
      return route.fulfill({ contentType: 'text/javascript', body: 'window.__slowIn = (window.__slowIn || 0) + 1;' }).catch(() => {});
    }
    if (/^\/(prefs|post\/options)(\/|$)/.test(path)) return require('./prefs-mock.js').answer(route, world);   // Reddit's own preferences pages
    // Nobody is logged in: Reddit answers everything with the page that asks for a login.
    const WALL = '<!DOCTYPE html><html><head><title>reddit</title></head><body><div class="content"><h1>Log in to use old Reddit</h1><p>To keep Reddit safe, accounts are required to access old Reddit.</p><a href="https://www.reddit.com/login">Log in</a></div></body></html>';
    if (world.wall && path !== '/api/me.json' && !(request.resourceType() === 'document' && !(world.noShell && world.noShell.test(path)))) {
      return route.fulfill({ status: world.wallStatus || 200, contentType: 'text/html', body: request.resourceType() === 'document' ? slowed(WALL, world) : WALL });
    }
    if (request.resourceType() === 'document') {
      // The app hands profiles and search results a fast page too. `world.noShell`
      // names addresses that get Reddit's own page instead (Fast loading switched off).
      if (world.noShell && world.noShell.test(path)) {
        if (/^\/user\/[^/]+(\/(comments|submitted|overview))?\/?$/.test(path)) return route.fulfill({ contentType: 'text/html', body: slowed(profilePage(path.split('/')[2]), world) });
        if (/\/search\/?$/.test(path)) return route.fulfill({ contentType: 'text/html', body: slowed(searchPage(url.searchParams.get('q') || ''), world) });
        return route.fulfill({ contentType: 'text/html', body: slowed(world.noShellHtml || feedPage('test'), world) });
      }
      return route.fulfill({ contentType: 'text/html', headers: { 'Cache-Control': 'no-store' }, body: SHELL });
    }
    if (/\/comments\/[a-z0-9]+\/.*\.json$/.test(path)) {
      if (url.searchParams.get('limit') === '1') {
        // The words as you typed them, for changing them: the post's or the comment's own address.
        const about = /\/comments\/([a-z0-9]+)\/[^/]*\/(?:([a-z0-9]+)\/)?\.json$/.exec(path);
        world.infoAsked = (world.infoAsked || []).concat([about[2] ? 't1_' + about[2] : 't3_' + about[1]]);
        const listing = (children) => ({ kind: 'Listing', data: { modhash: 'hash123', children } });
        return json([
          listing([{ kind: 't3', data: { name: 't3_' + about[1], selftext: 'The post as *typed*.' } }]),
          listing(about[2] ? [comment(about[2], 'alice', '<p>x</p>', null, { body: 'The words as **typed**.' })] : [])
        ]);
      }
      if (world.postJunk) return json({ something: 'else' });
      if (world.postStatus) return json({}, world.postStatus);
      const answer = postJson(world.wide, world);
      // Comments posted during the test (see /api/comment below) are on the post from then on.
      for (const made of world.made || []) {
        const node = comment(made.id, made.author, '<p>' + made.text + '</p>', null, { body: made.text, parent_id: made.parent, created_utc: Date.now() / 1000 });
        const under = (list) => { for (const c of list) { if (c.data.name === made.parent) { c.data.replies = c.data.replies || { kind: 'Listing', data: { children: [] } }; c.data.replies.data.children.unshift(node); return true; } if (c.data.replies && under(c.data.replies.data.children)) return true; } return false; };
        if (!under(answer[1].data.children)) answer[1].data.children.unshift(node);
      }
      if (world.postIs) Object.assign(answer[0].data.children[0].data, world.postIs);
      const one = /\/comments\/[a-z0-9]+\/[^/]*\/([a-z0-9]+)\/?\.json$/.exec(path);
      return json(one ? onlyConversation(answer, one[1], parseInt(url.searchParams.get('context'), 10), world) : answer);
    }
    // A person: what the panel shows, and the lists of what they wrote.
    const person = /^\/user\/([^/]+)\/about\.json$/.exec(path);
    if (person) {
      world.asked = (world.asked || 0) + 1;
      if (world.person === null) return json({}, 500);
      if (person[1] === 'nobody') return json({ message: 'Not Found', error: 404 }, 404);
      return json({ kind: 't2', data: Object.assign({ name: person[1], link_karma: 1234, comment_karma: 56789, created_utc: Date.now() / 1000 - 86400 * 800, is_blocked: false, subreddit: { display_name: 'u_' + person[1], user_is_subscriber: false } }, world.person || {}) });
    }
    const list = /^\/user\/([^/]+)\/(overview|submitted|comments|saved|upvoted|downvoted|hidden|gilded)\.json$/.exec(path);
    if (list) {
      if (world.listStatus) return json({}, world.listStatus);
      if (list[1] === 'nobody') return json({ message: 'Not Found', error: 404 }, 404);
      if (list[1] !== 'me' && /^(saved|upvoted|downvoted|hidden)$/.test(list[2])) return json({ message: 'Forbidden', error: 403 }, 403);
      const body = JSON.stringify(userListing(list[1] === 'me' ? 'me' : list[1], list[2], url.searchParams, world));
      // Reddit sends /user/me on to your own name.
      return route.fulfill({ status: 200, contentType: 'application/json', body });
    }
    const inbox = /^\/message\/(inbox|unread|messages|comments|selfreply|mentions|sent)\.json$/.exec(path);
    if (inbox) {
      world.inboxAsked = (world.inboxAsked || []).concat([inbox[1]]);
      if (world.inboxStatus) return json({}, world.inboxStatus);
      const now = Date.now() / 1000;
      const reply = { kind: 't1', data: { name: 't1_r1', id: 'r1', author: 'carol', body_html: '<div class="md"><p>A reply to <a href="https://example.com/in-reply">you</a>.</p></div>', subject: 'comment reply', type: 'comment_reply', was_comment: true, new: true, context: '/r/test/comments/p1/title_1/r1/?context=3', link_title: 'Post number 1 with a title', subreddit: 'test', created_utc: now - 600, likes: null, score: 3, dest: 'me' } };
      const mention = { kind: 't1', data: { name: 't1_r2', id: 'r2', author: 'dave', body_html: '<div class="md"><p>Hello u/me.</p></div>', subject: 'username mention', type: 'username_mention', was_comment: true, new: false, context: '/r/test/comments/p1/title_1/r2/?context=3', link_title: 'Post number 1 with a title', subreddit: 'test', created_utc: now - 900, likes: null, score: 1, dest: 'me' } };
      const letter = (id, author, dest, body, extra) => ({ kind: 't4', data: Object.assign({ name: 't4_' + id, id, author, dest, subject: 'About the meetup', body_html: '<div class="md"><p>' + body + '</p></div>', new: false, was_comment: false, created_utc: now - 3600, replies: '' }, extra || {}) });
      const message = letter('m1', 'erin', 'me', 'Are you coming on Friday?', { new: true });
      const thread = letter('m2', 'erin', 'me', 'First message.', { replies: { kind: 'Listing', data: { children: [letter('m3', 'me', 'erin', 'My answer.'), letter('m4', 'erin', 'me', 'Her answer back.')] } } });
      const fromSub = letter('m5', null, 'me', 'You have been approved.', { subreddit: 'test', subject: 'Welcome' });
      if (world.mailBody) reply.data.body_html = world.mailBody;
      const lists = { inbox: [reply, message, mention, fromSub], unread: world.inboxEmpty ? [] : [reply, message], messages: [thread], comments: [reply], selfreply: [], mentions: [mention], sent: [letter('m6', 'me', 'erin', 'Something I sent.')] };
      return json({ kind: 'Listing', data: { modhash: world.loggedOut ? '' : 'hash123', after: null, children: world.mail || lists[inbox[1]] } });
    }
    if (/^(\/r\/[^/]+)?\/search\/?$/.test(path)) {
      // (a fetch: the fast search page reading Reddit's own search page)
      world.searches = (world.searches || []).concat([url.search]);
      world.searchPaths = (world.searchPaths || []).concat([path]);
      if (world.searchStatus) return route.fulfill({ status: world.searchStatus, contentType: 'text/html', body: '<html><body>no</body></html>' });
      return route.fulfill({ contentType: 'text/html', body: world.searchJunk ? '<html><body>something else</body></html>' : searchHtml(url, world) });
    }
    if (/^(\/r\/[^/]+)?\/search\.json$/.test(path)) {
      // Reddit refuses search results as plain data to a logged-in web session.
      return json({ message: 'Forbidden', error: 403 }, 403);
      // eslint-disable-next-line no-unreachable
      world.searches = (world.searches || []).concat([url.search]);
      if (world.searchStatus) return json({}, world.searchStatus);
      return json(searchListing(url.searchParams, world));
    }
    if (/^\/api\/(subscribe|block_user|unfriend)$/.test(path)) {
      const fields = Object.fromEntries(new URLSearchParams(request.postData()));
      world.acts = (world.acts || []).concat([Object.assign({ api: path.split('/')[2] }, fields)]);
      if (world.actStatus) return json({}, world.actStatus);
      if (world.actError) return json({ json: { errors: [['USER_REQUIRED', world.actError, null]] } });
      return json(path === '/api/block_user' ? {} : { json: { errors: [] } });
    }
    if (/^\/r\/[^/]+\/about\.json$/.test(path)) {
      if (world.aboutStatus) return json({ message: 'no', error: world.aboutStatus }, world.aboutStatus);
      return world.about === null ? json({}, 500) : json(world.about || about);
    }
    if (/\/api\/link_flair_v2\.json$/.test(path)) return world.flairs === null ? json({}, 403) : json(world.flairs || flairs);
    if (/\/about\/rules\.json$/.test(path)) {
      if (world.rulesStatus) return json({ message: 'no', error: world.rulesStatus }, world.rulesStatus);
      return json(world.rules || rules);
    }
    if (path === '/api/me.json') {
      if (world.meStatus) return json({}, world.meStatus);
      return json(world.loggedOut || world.wall ? {} : { kind: 't2', data: { name: 'me', id: 'abc12', modhash: 'fresh456' } });
    }
    // Your subreddits, a hundred at a time, and your multireddits.
    if (path === '/subreddits/mine/subscriber.json') {
      world.subsAsked = (world.subsAsked || []).concat([url.search]);
      if (world.subsStatus) return json({ message: 'no', error: world.subsStatus }, world.subsStatus);
      if (world.subsJunk) return route.fulfill({ contentType: 'text/html', body: '<html><body>something else</body></html>' });
      const after = url.searchParams.get('after');
      const sub = (name, extra) => ({ kind: 't5', data: Object.assign({ display_name: name, subreddit_type: 'public', icon_img: 'https://example.com/icons/' + name + '.png', community_icon: '' }, extra || {}) });
      const first = [sub('cats'), sub('Dogs', { community_icon: 'https://example.com/icons/dogs-new.png' }), sub('u_someone', { subreddit_type: 'user' }), sub('news', { icon_img: '' })];
      const second = [sub('zebras'), sub('cats')];
      if (world.subsNone) return json({ kind: 'Listing', data: { after: null, children: [] } });
      return json({ kind: 'Listing', data: { after: !after && world.subsPages === 2 ? 't5_abc' : null, children: after ? second : first } });
    }
    if (path === '/subreddits/mine/') {
      world.subsPageAsked = (world.subsPageAsked || 0) + 1;
      return route.fulfill({ contentType: 'text/html', body: redditPage('listing-page', '<div id="siteTable"><div class="thing subreddit"><a class="title" href="https://old.reddit.com/r/cats/">cats</a></div></div>', '<div class="subscription-box"><ul><li><a class="title" href="https://old.reddit.com/r/cats/">cats</a></li><li><a class="title" href="https://old.reddit.com/r/birds/">birds</a></li></ul></div>') });
    }
    if (path === '/api/multi/mine.json') {
      if (world.multiStatus) return json({}, world.multiStatus);
      return json([{ kind: 'LabeledMulti', data: { path: '/user/alice/m/news/', display_name: 'News', name: 'news' } }, { kind: 'LabeledMulti', data: { path: 'javascript:alert(1)', name: 'bad' } }]);
    }
    if (path === '/logout') {
      world.loggedOutWith = Object.fromEntries(new URLSearchParams(request.postData()));
      return route.fulfill({ status: 302, headers: { Location: 'https://old.reddit.com/' }, body: '' });
    }
    // Addresses that Reddit's network security blocks for a login kept in cookies: the
    // first seen on 2026-12-27, the second not known to work. Ember must not need them.
    if (path === '/api/morechildren.json' || path === '/api/info.json') {
      return route.fulfill({ status: 403, contentType: 'text/html', body: '<html><body>You\'ve been blocked by network security.</body></html>' });
    }
    // Changing and deleting what you wrote.
    if (path === '/api/editusertext') {
      const fields = Object.fromEntries(new URLSearchParams(request.postData()));
      world.edits = (world.edits || []).concat([fields]);
      if (world.editStatus) return json({}, world.editStatus);
      const comment = /^t1_/.test(fields.thing_id);
      const html = '<div class="md"><p>' + fields.text.replace(/</g, '&lt;') + ' (as Reddit shows it)</p></div>';
      return json({ json: { errors: [], data: { things: [{ kind: comment ? 't1' : 't3', data: comment ? { name: fields.thing_id, body: fields.text, body_html: html } : { name: fields.thing_id, selftext: fields.text, selftext_html: html } }] } } });
    }
    if (path === '/api/del') {
      world.dels = (world.dels || []).concat([Object.fromEntries(new URLSearchParams(request.postData()))]);
      if (world.delStatus) return json({}, world.delStatus);
      return json({});
    }
    if (path === '/api/compose') {
      const fields = Object.fromEntries(new URLSearchParams(request.postData()));
      world.composed = (world.composed || []).concat([fields]);
      if (world.composeError) return json({ json: { errors: [['USER_DOESNT_EXIST', world.composeError, 'to']] } });
      return json({ json: { errors: [] } });
    }
    if (path === '/api/read_all_messages') {
      world.readAll = (world.readAll || 0) + 1;
      if (world.readAllStatus) return json({}, world.readAllStatus);
      return route.fulfill({ status: 202, body: '' });
    }
    if (path === '/api/media/asset.json') {
      if (world.asset && world.asset !== 200) return json({}, world.asset);
      const fields = new URLSearchParams(request.postData());
      const key = 'rte_images/' + Math.random().toString(36).slice(2) ;
      world.leases = (world.leases || 0) + 1;
      return json({ args: { action: '//reddit-uploaded-media.s3-accelerate.amazonaws.com', fields: [{ name: 'acl', value: 'private' }, { name: 'key', value: key }, { name: 'Content-Type', value: fields.get('mimetype') }, { name: 'policy', value: 'abc' }] }, asset: { asset_id: 'a1', websocket_url: 'wss://ws.example/a1' } });
    }
    if (path === '/api/submit') {
      const fields = Object.fromEntries(new URLSearchParams(request.postData()));
      world.posts.push(fields);
      const answer = typeof world.submit === 'function' ? world.submit(fields, world.posts.length) : world.submit;
      if (answer && answer.status) return json({}, answer.status);
      if (answer) return json(answer);
      if (fields.kind === 'image' || fields.kind === 'video') return json({ json: { errors: [], data: { websocket_url: 'wss://ws.example/post1', user_submitted_page: 'https://old.reddit.com/user/me/submitted/' } } });
      return json({ json: { errors: [], data: { url: 'https://old.reddit.com/r/test/comments/new1/my_new_post/', id: 'new1', name: 't3_new1' } } });
    }
    if (path === '/api/comment') {
      const fields = Object.fromEntries(new URLSearchParams(request.postData()));
      world.said = (world.said || []).concat([fields]);
      if (world.commentStatus) return json({}, world.commentStatus);
      // What Reddit sends back. `world.commentAnswer`:
      //   'cookie'  the short note a login kept in cookies gets (the comment's name is under "id")
      //   'full'    the comment itself
      //   (unset)   nothing about the comment at all
      if (world.comment) {                                        // an answer of the test's own
        const own = world.comment(fields);
        return 'body' in own ? route.fulfill({ contentType: 'application/json', body: own.body }) : json(own);
      }
      const id = 'n' + world.said.length;
      const html = '<div class="md"><p>' + fields.text.replace(/</g, '&lt;') + '</p></div>';
      world.made = (world.made || []).concat([{ id, author: world.commentAuthor || 'me', text: fields.text, parent: fields.thing_id }]);
      if (world.commentAnswer === 'cookie') {
        return json({ json: { errors: [], data: { things: [{ kind: 't1', data: { parent: fields.thing_id, content: '<div class="thing comment">' + html + '</div>', contentText: fields.text, contentHTML: html, link: 't3_p1', replies: '', id: 't1_' + id } }] } } });
      }
      if (world.commentAnswer === 'full') {
        return json({ json: { errors: [], data: { things: [{ kind: 't1', data: { name: 't1_' + id, id, author: world.commentAuthor || 'me', body: fields.text, body_html: html, score: 1, likes: true, created_utc: Date.now() / 1000, parent_id: fields.thing_id, replies: '' } }] } } });
      }
    }
    if (path === '/api/morechildren') {
      const ids = (url.searchParams.get('children') || '').split(',').filter(Boolean);
      // world.more(ids, nth): a whole answer of the test's own: { status, body } or data.
      if (world.more) {
        world.mores = (world.mores || 0) + 1;
        const answer = world.more(ids, world.mores);
        if (answer && answer.abort) return route.abort();
        if (answer && 'body' in answer) return route.fulfill({ status: answer.status || 200, contentType: answer.type || 'application/json', body: answer.body });
        return json(answer);
      }
      return json({ json: { errors: [], data: { things: ids.map((id) => comment(id, 'ivan', '<p>Loaded later: ' + id + '</p>', null, { parent_id: 't1_c1' })) } } });
    }
    if (/^\/api\/(vote|save|unsave|comment)$/.test(path)) return json({ json: { errors: [], data: { things: [] } } });
    if (/^\/r\/[^/]+\/(new\/)?$/.test(path) || path === '/' || (world.feedHtml && /^\/user\/[^/]+\/m\/[^/]+\/$/.test(path))) {
      if (world.feedJunk) return route.fulfill({ contentType: 'text/html', body: '<html><body><p>Something Ember has never seen.</p></body></html>' });
      // world.feedHtml(url): the whole page for this address, for a feed with posts of the test's own.
      if (world.feedHtml) return route.fulfill({ contentType: 'text/html', body: world.feedHtml(url) });
      if (world.feedStatus) return route.fulfill({ status: world.feedStatus, contentType: 'text/html', body: '<html><body>no</body></html>' });
      // world.feedFirst: markup for extra posts, put at the top of the feed as Reddit would write them.
      // world.feedNext: the address of the next page. (Later pages hold the stand-in's usual posts, and are the last.)
      const after = url.searchParams.get('after');
      const feed = feedPage('test', after ? 6 : world.feedSize, world.links).replace('<div id="siteTable" class="sitetable linklisting">', '<div id="siteTable" class="sitetable linklisting">' + (after ? '' : world.feedFirst || ''))
        .replace('<!--next-->', world.feedNext && !after ? '<div class="nav-buttons"><span class="nextprev">view more: <a href="https://old.reddit.com' + world.feedNext + '" rel="nofollow next">next</a></span></div>' : '');
      // `world.side` stands in for the side column Reddit sends with a subreddit's feed.
      return route.fulfill({ contentType: 'text/html', body: world.side !== undefined ? feed.replace(SIDE_COLUMN, world.side) : feed });
    }
    return route.fulfill({ status: 404, body: 'not found' });
  });
  await context.route('https://reddit-uploaded-media.s3-accelerate.amazonaws.com/**', async (route) => {
    const request = route.request();
    const headers = world.cors ? { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': '*' } : {};
    if (request.method() === 'OPTIONS') return route.fulfill({ status: world.cors ? 200 : 403, headers });
    const body = request.postDataBuffer();
    world.uploads.push({ bytes: body ? body.length : 0, type: request.headers()['content-type'] || '' , text: body ? body.toString('latin1').slice(0, 600) : ''});
    if (world.storeStatus) return route.fulfill({ status: world.storeStatus, headers, body: '<Error/>' });
    return route.fulfill({ status: 201, headers, contentType: 'application/xml', body: '<PostResponse><Location>x</Location></PostResponse>' });
  });
  await context.route('https://example.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<html><body>elsewhere</body></html>' }));
  await context.route(/redditstatic|redditmedia|redd\.it/, (route) => route.fulfill({ status: 404, body: '' }));
}

module.exports = { script, serve, slowed, thing, redditPage, SHELL, comment, about, rules, SIDE_COLUMN };

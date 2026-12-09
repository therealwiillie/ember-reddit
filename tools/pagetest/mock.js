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

function redditPage(bodyClass, inner, extra) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>page</title>
  <script>window.r = { config: { modhash: "hash123", vote_hash: "vh" } };</script></head>
  <body class="${bodyClass} loggedin"><div id="header"><div id="header-bottom-left"><ul class="tabmenu"><li class="selected"><a class="choice" href="https://old.reddit.com/r/test/">hot</a></li><li><a class="choice" href="https://old.reddit.com/r/test/new/">new</a></li></ul></div>
  <div id="header-bottom-right"><span class="user"><a href="/user/me">me</a></span><a id="mail" class="nohavemail" href="/message/inbox/">m</a><form class="logout" method="post" action="/logout"><input type="hidden" name="uh" value="hash123"></form></div></div>
  <div class="side"><div class="titlebox"><div class="usertext-body"><div class="md"><p>About test</p></div></div></div></div>
  <div class="content" role="main">${inner}</div>${extra || ''}</body></html>`;
}

function feedPage(sub, size, links) {
  let items = '';
  // `links` gives chosen posts an address of their own: { 1: 'https://…' }.
  for (let i = 1; i <= (size || 6); i++) items += thing(i, sub, i % 2 ? 'alice' : '[deleted]', i % 2 === 0 && !(links && links[i]), links && links[i]);
  return redditPage('listing-page', `<div id="siteTable" class="sitetable linklisting">${items}</div>`);
}

function profilePage(name) {
  return redditPage('listing-page profile-page', `<div id="siteTable" class="sitetable linklisting">${thing(1, 'test', name, true)}${profileComment(1, name)}${profileComment(2, name)}</div>`);
}

function comment(id, author, body, replies, extra) {
  return { kind: 't1', data: Object.assign({ name: 't1_' + id, id: id, author: author, body_html: '<div class="md">' + body + '</div>', score: 5, likes: null, saved: false, created_utc: Date.now() / 1000 - 600, replies: replies ? { kind: 'Listing', data: { children: replies } } : '' }, extra || {}) };
}

function postJson(wide) {
  const long = '<p>' + 'Long comment text that goes on. '.repeat(120) + '</p>';
  // A block of code and a table too wide for a phone: both scroll sideways inside the comment.
  const code = '<pre><code>' + 'a_very_long_line_of_code_that_does_not_wrap '.repeat(12) + '</code></pre>';
  const table = '<table><thead><tr>' + '<th>Column heading</th>'.repeat(14) + '</tr></thead><tbody><tr>' + '<td>cell contents</td>'.repeat(14) + '</tr></tbody></table>';
  return [
    { kind: 'Listing', data: { modhash: 'hash123', children: [{ kind: 't3', data: { name: 't3_p1', id: 'p1', title: 'Post number 1 with a reasonably long title to wrap', subreddit: 'test', author: 'alice', permalink: '/r/test/comments/p1/title_1/', url: 'https://old.reddit.com/r/test/comments/p1/title_1/', is_self: true, selftext_html: '<div class="md"><p>The body of the post with a <a href="https://example.com/">link</a>.</p></div>', score: 10, num_comments: 4, created_utc: Date.now() / 1000 - 3600, domain: 'self.test' } }] } },
    { kind: 'Listing', data: { children: (wide ? [comment('w1', 'wendy', '<p>Wide things:</p>' + code + table)] : []).concat([
      comment('c1', 'carol', '<p>First comment with <a href="https://example.com/in-comment">a link</a> and <span class="md-spoiler-text">hidden words</span>.</p>', [comment('c2', 'dave', '<p>A reply.</p>', [comment('c3', 'alice', '<p>Nested reply by the poster.</p>', null, { is_submitter: true })])]),
      comment('c4', '[deleted]', '<p>[removed]</p>'),
      comment('c5', 'erin', long, [comment('c6', 'frank', '<p>Reply under the long one.</p>')]),
      comment('c7', 'AutoModerator', '<p>Automatic notice.</p>', null, { distinguished: 'moderator' })
    ]) } }
  ];
}

const about = { kind: 't5', data: { display_name: 'Test', submission_type: 'any', allow_images: true, allow_videos: true, link_flair_enabled: true, spoilers_enabled: true, over18: false, user_is_banned: false, subscribers: 1234, accounts_active: 12, description_html: '<div class="md"><p>About</p></div>', submit_text_html: '<div class="md"><p>Please read the rules before posting. See <a href="https://example.com/wiki">the wiki</a>.</p></div>' } };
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
    if (/^\/(prefs|post\/options)(\/|$)/.test(path)) return require('./prefs-mock.js').answer(route, world);   // Reddit's own preferences pages
    if (request.resourceType() === 'document') {
      if (/^\/user\/[^/]+\/?$/.test(path)) return route.fulfill({ contentType: 'text/html', body: profilePage(path.split('/')[2]) });
      if (world.noShell && world.noShell.test(path)) return route.fulfill({ contentType: 'text/html', body: world.noShellHtml || feedPage('test') });
      return route.fulfill({ contentType: 'text/html', headers: { 'Cache-Control': 'no-store' }, body: SHELL });
    }
    if (/\/comments\/[a-z0-9]+\/.*\.json$/.test(path)) return json(postJson(world.wide));
    if (/^\/r\/[^/]+\/about\.json$/.test(path)) return world.about === null ? json({}, 500) : json(world.about || about);
    if (/\/api\/link_flair_v2\.json$/.test(path)) return world.flairs === null ? json({}, 403) : json(world.flairs || flairs);
    if (/\/about\/rules\.json$/.test(path)) return json(rules);
    if (path === '/api/me.json') return json(world.loggedOut ? {} : { kind: 't2', data: { name: 'me', modhash: 'fresh456' } });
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
    if (/^\/api\/(vote|save|unsave|comment)$/.test(path)) return json({ json: { errors: [], data: { things: [] } } });
    if (/^\/r\/[^/]+\/(new\/)?$/.test(path) || path === '/') {
      if (world.feedStatus) return route.fulfill({ status: world.feedStatus, contentType: 'text/html', body: '<html><body>no</body></html>' });
      return route.fulfill({ contentType: 'text/html', body: feedPage('test', world.feedSize, world.links) });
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

module.exports = { script, serve, SHELL };

// A feed and a discussion that read like real ones, for pictures of designs and themes.
// Every word, name and drawing here is made up for this file. Nothing comes from Reddit.
//
//   const life = require('./lifelike.js');
//   await serve(context, life.world());  await life.pictures(context);
const { redditPage, comment } = require('./mock.js');

const draw = (inner, ground) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${ground}"/>${inner}</svg>`;
const PICTURES = {
  cat: draw('<rect y="72" width="100" height="28" fill="#8a6f52"/><path d="M28 84V44l4-16 10 10h16l10-10 4 16v40z" fill="#e08a3c"/><circle cx="42" cy="50" r="3.4" fill="#1e1c1a"/><circle cx="60" cy="50" r="3.4" fill="#1e1c1a"/><path d="M49 57h4l-2 3z" fill="#7a3a22"/>', '#cbb794'),
  town: draw('<circle cx="76" cy="22" r="9" fill="#f4e3a1"/><path d="M8 100V58h18v-16h16v22h10V30h18v34h12V52h14v48z" fill="#0c1024"/><path d="M14 66h4v5h-4zm16-16h4v5h-4zm28-12h4v5h-4zm0 14h4v5h-4zm26 8h4v5h-4z" fill="#f4c35a"/>', '#26305e'),
  comic: draw('<g stroke="#1d1d1d" stroke-width="2"><rect x="8" y="8" width="38" height="38" fill="#7fd0c4"/><rect x="54" y="8" width="38" height="38" fill="#f2b84a"/><rect x="8" y="54" width="84" height="38" fill="#ee7d68"/><circle cx="27" cy="27" r="10" fill="#fff"/><circle cx="73" cy="27" r="10" fill="#fff"/><path d="M26 88a24 20 0 0 1 48 0z" fill="#fff"/></g>', '#faf3da'),
  wheel: draw('<circle cx="50" cy="50" r="34" fill="none" stroke="#0c0d0f" stroke-width="11"/><path d="M20 46h60v9H56v25H44V55H20z" fill="#aab4bd"/><circle cx="50" cy="50" r="9" fill="#dfe5ea"/><rect x="44" y="12" width="12" height="6" fill="#e0403a"/>', '#33363d'),
  sea: draw('<rect y="54" width="100" height="46" fill="#235f7d"/><circle cx="50" cy="50" r="17" fill="#ffe8a8"/><rect y="54" width="100" height="46" fill="#235f7d"/><path d="M36 62h28v3H36zm5 9h18v3H41zm-9 9h36v3H32z" fill="#ffe8a8"/>', '#f6a255'),
  chart: draw('<path d="M14 10v76h76" fill="none" stroke="#444" stroke-width="3"/><path d="M18 74l17-14 14 7 20-34 18-12" fill="none" stroke="#d84a34" stroke-width="5"/>', '#ffffff'),
  bread: draw('<ellipse cx="50" cy="56" rx="38" ry="23" fill="#d79a48"/><path d="M28 44l8 22m8-27l8 28m10-27l6 22" stroke="#f6dfae" stroke-width="5" stroke-linecap="round"/>', '#6c4a35'),
  trees: draw('<rect width="100" height="52" fill="#9fc3d8"/><path d="M0 62l20-34 16 24 18-36 20 34 12-18 14 30v38H0z" fill="#3c6b4c"/><rect y="78" width="100" height="22" fill="#5f8f63"/>', '#9fc3d8'),
  plant: draw('<path d="M36 64h28l-5 28H41z" fill="#c76a45"/><path d="M50 64V30M50 48C34 48 28 38 28 28c14 0 22 8 22 20zm0-8c0-14 8-22 22-24 0 14-8 24-22 24z" fill="#4f9d5d" stroke="#2f6e3f" stroke-width="2"/>', '#e9e2d0'),
  guitar: draw('<path d="M62 12l10 10-26 26c6 10 2 20-6 28-9 9-20 9-26 3s-6-17 3-26c8-8 18-12 28-6z" fill="#b5542c"/><circle cx="35" cy="62" r="7" fill="#2a1710"/>', '#2b4a57')
};
const address = (name) => `https://b.thumbs.redditmedia.com/ember/${name}.svg`;

// sub, author, hours, title, what it is, flair, score, comments, picture
const POSTS = [
  ['cats', 'marmalade_jones', 2, 'He has decided the printer is his now', { url: 'https://v.redd.it/a1b2c3d4e5f6a' }, 'Video - OC', 4431, 140, 'cat'],
  ['UpliftingNews', 'northern_lamp', 4, 'Town of 900 people buys its closing cinema, and every seat for the first night has sold out', { url: 'https://eveningherald.example/cinema' }, '', 5612, 171, 'town'],
  ['AskReddit', 'plainoldtuesday', 6, 'What small thing did a stranger do for you that you still think about years later?', { self: true }, '', 12904, 7411, ''],
  ['comics', 'inkpot_annie', 5, 'Learning German [OC]', { url: 'https://www.reddit.com/gallery/lg4', gallery: true }, 'OC', 8533, 861, 'comic'],
  ['simracing', 'apex_late', 3, 'Finally finished the rig. Two years, one marriage counsellor', { url: 'https://i.redd.it/abcd1234efgh5.jpg' }, 'Rigs', 1214, 96, 'wheel'],
  ['ireland', 'rainy_ferry', 5, 'New ferry timetable from March, now with a late sailing on Fridays', { url: 'https://coastpaper.example/ferry' }, 'Travel', 342, 58, ''],
  ['videos', 'tapehead', 7, 'How a lighthouse lens is made', { url: 'https://www.youtube.com/watch?v=abcdefghijk' }, '', 932, 58, 'sea'],
  ['movies', 'reel_to_reel', 8, 'The ending everyone missed in the new trailer', { url: 'https://i.redd.it/zzzz1234efgh5.jpg', spoiler: true }, 'Discussion', 2205, 344, 'trees'],
  ['dataisbeautiful', 'axis_of_ease', 9, 'My heating bill before and after closing one door', { url: 'https://i.redd.it/chrt1234efgh5.png' }, 'OC', 3391, 203, 'chart'],
  ['Breadit', 'crumb_theory', 9, 'First loaf that did not double as a doorstop', { url: 'https://i.redd.it/brdd1234efgh5.jpg' }, '', 781, 47, 'bread'],
  ['houseplants', 'fernweh_', 10, 'Three years of "it is probably dead" and then this', { url: 'https://i.redd.it/plnt1234efgh5.jpg' }, 'Success', 1672, 88, 'plant'],
  ['Guitar', 'open_d_tuning', 11, 'Built my first one from a wardrobe door', { url: 'https://www.reddit.com/gallery/gt9', gallery: true }, 'NEWBIE', 2460, 190, 'guitar'],
  ['technology', 'quietserver', 12, 'Library lends out old laptops with a fresh system on them, and nobody brings them back late', { url: 'https://weeklybyte.example/library' }, '', 6120, 402, 'town'],
  ['CasualConversation', 'half_a_biscuit', 13, 'I said "you too" to the cinema usher and I have to move away now', { self: true }, 'Just Chatting', 990, 312, ''],
  ['hiking', 'boots_by_the_door', 14, 'Worth every wet sock', { url: 'https://i.redd.it/hike1234efgh5.jpg' }, '', 5033, 77, 'trees'],
  ['woodworking', 'sawdust_sam', 15, 'My daughter asked for a boat. This is take four', { url: 'https://v.redd.it/b1b2c3d4e5f6a' }, 'Project', 3871, 121, 'sea']
];

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const idOf = (i) => 'life' + (i + 1);
const pathOf = (i) => `/r/${POSTS[i % POSTS.length][0]}/comments/${idOf(i)}/a_title/`;

/** One post as Reddit writes it in a feed. */
function post(i, subreddit) {
  const [sub, author, hours, title, what, flair, score, comments, picture] = POSTS[i % POSTS.length];
  const where = subreddit || sub;
  const link = what.self ? pathOf(i) : what.url;
  const domain = what.self ? 'self.' + where : new URL(what.url).hostname.replace(/^www\.(?=youtube)/, '');
  return `<div class="thing id-t3_${idOf(i)} link ${what.self ? 'self' : ''} ${what.spoiler ? 'spoiler' : ''}" data-fullname="t3_${idOf(i)}" data-author="${author}" data-subreddit="${where}" data-permalink="${pathOf(i)}" data-url="${link}" data-domain="${domain}" data-timestamp="${Date.now() - hours * 3600000 - 60000}" data-comments-count="${comments}" data-score="${score}" ${what.gallery ? 'data-is-gallery="true"' : ''} ${what.spoiler ? 'data-spoiler="true"' : ''}>
  <div class="midcol unvoted"><div class="score unvoted" title="${score}">${score}</div></div>
  ${picture ? `<a class="thumbnail" href="${link}"><img src="${address(picture)}" alt=""></a>` : ''}
  <div class="entry unvoted"><div class="top-matter"><p class="title"><a class="title" href="${link}">${esc(title)}</a> ${flair ? `<span class="linkflairlabel" title="${esc(flair)}">${esc(flair)}</span>` : ''}</p>
  <ul class="flat-list buttons"><li class="first"><a class="comments" href="${pathOf(i)}">${comments} comments</a></li></ul></div></div><div class="child"></div><div class="clearleft"></div></div>`;
}

/** The whole page for a feed: `order` names the posts by their place in the list above. */
function feed(order, subreddit) {
  const list = order || POSTS.map((_, i) => i);
  return redditPage('listing-page', `<div id="siteTable" class="sitetable linklisting">${list.map((i) => post(i, subreddit)).join('')}</div>`)
    .replace(/<ul class="tabmenu">[\s\S]*?<\/ul>/, '<ul class="tabmenu">' + ['hot', 'new', 'rising', 'top', 'controversial'].map((name, i) => `<li class="${i ? '' : 'selected'}"><a class="choice" href="https://old.reddit.com/r/all/${i ? name + '/' : ''}">${name}</a></li>`).join('') + '</ul>');
}

const TALK = [
  comment('k1', 'sofa_captain', '<p>Mine took over the laundry basket in 2019 and we have simply bought another basket.</p>', [
    comment('k2', 'marmalade_jones', '<p>That is how it starts. You own the basket, then you <em>used to</em> own the basket.</p>', [
      comment('k3', 'two_left_socks', '<p>Ours has a whole room now. We knock.</p>', null, { score: 212 })
    ], { score: 871, is_submitter: true, author_flair_text: 'Two cats' })
  ], { score: 1904 }),
  comment('k4', 'paperjam_pete', '<p>Printer technician here. There is a page in the manual about this. It says <a href="https://example.com/manual">keep the lid closed</a>, and nobody has ever managed it.</p>', [
    comment('k5', 'helpful_mod', '<p>Pinning this as the official answer.</p>', null, { score: 95, distinguished: 'moderator' })
  ], { score: 640 }),
  comment('k6', 'grandmas_recipe', '<p>He looks like he has read the terms and conditions.</p>', null, { score: 388 })
];

/** What the stand-in for Reddit should answer, for `serve` in mock.js. */
function world(extra) {
  return Object.assign({
    feedHtml: (url) => feed(null, /^\/r\/(?!all|popular)([^/]+)/.test(url.pathname) ? RegExp.$1 : ''),
    moreComments: TALK,
    postBody: '',
    postIs: { name: 't3_' + idOf(0), id: idOf(0), title: POSTS[0][3], subreddit: 'cats', author: 'marmalade_jones', permalink: pathOf(0), url: POSTS[0][4].url, is_self: false, domain: 'v.redd.it', selftext_html: null, score: 4431, num_comments: 140, thumbnail: address('cat'), link_flair_text: 'Video - OC', created_utc: Date.now() / 1000 - 7300 }
  }, extra || {});
}

/** Lets the pictures in the feed load. Called after `serve`. */
async function pictures(context) {
  await context.route('https://b.thumbs.redditmedia.com/ember/**', (route) => {
    const name = /\/ember\/(\w+)\.svg/.exec(route.request().url());
    return name && PICTURES[name[1]] ? route.fulfill({ contentType: 'image/svg+xml', body: PICTURES[name[1]] }) : route.fulfill({ status: 404, body: '' });
  });
}

module.exports = { POSTS, PICTURES, post, feed, idOf, pathOf, world, pictures, TALK };

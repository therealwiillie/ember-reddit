// Checks for Ember 1.29, in the same headless browser and against the same stand-in
// for Reddit as run.js (which loads this file):
//
//   samething   which addresses lead to the same thing: a table of ones that must match
//               and ones that must not, tried on the very lines of ember.js that decide
//   readlist    what you open looks read, and every other post of the same thing with
//               it: at once, after a reload, on saved copies, and never with a flash
//   readown     the same on Reddit's own pages (Fast loading off), what does not count
//               as opening, another account, and that the list goes nowhere
//   changesnote the way from the note after an update to the list of every version
//
//   node tools/pagetest/run.js samething | readlist | readown | changesnote
//
// The app keeps the list (ReadMarks.kt, with its own checks in tools/hosttest). Here a
// stand-in for the app does: it puts down what a page says was opened, and hands the
// list to every page before anything else runs, as the app does.
const fs = require('fs');
const path = require('path');
const { comment, thing, redditPage } = require('./mock.js');

module.exports = ({ check, open, css, notes, themes, hexToRgb, SHOTS }) => {
  const theme = themes[0];
  const READ = hexToRgb(theme.vars['--read']);
  const TEXT = hexToRgb(theme.vars['--text']);
  const wait = (page, ms) => page.waitForTimeout(ms);
  const tests = {};
  const SOURCE = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'src', 'main', 'assets', 'ember.js'), 'utf8');

  // ------------------------------------------------------------- samething

  /** The part of ember.js that says what an address leads to, by itself. */
  function rules() {
    const part = /\/\/ \[the same thing: start\]([\s\S]*?)\/\/ \[the same thing: end\]/.exec(SOURCE);
    if (!part) throw new Error('ember.js no longer marks where "the same thing" begins and ends');
    return new Function('"use strict";' + part[1] + '\nreturn sameThing;')();
  }

  // Each list: addresses of one and the same thing.
  const SAME = {
    'a post, however its address is written': [
      'https://old.reddit.com/r/Aww/comments/1ab2cd3/a_title/', '/r/aww/comments/1ab2cd3/a_title/', 'http://www.reddit.com/r/aww/comments/1ab2cd3',
      'https://redd.it/1ab2cd3', 'https://www.reddit.com/comments/1ab2cd3/', 'https://np.reddit.com/r/aww/comments/1ab2cd3/another_title/?utm_source=share&context=3',
      'https://de.reddit.com/r/aww/comments/1ab2cd3/a_title/', 'https://www.reddit.com/gallery/1ab2cd3', 'https://old.reddit.com/tb/1ab2cd3',
      'https://www.reddit.com/r/aww/comments/1ab2cd3/a_title/?share_id=xyz&rdt=123#top'
    ],
    'one comment': [
      'https://old.reddit.com/r/aww/comments/1ab2cd3/a_title/mno4pq5/', 'https://www.reddit.com/r/aww/comments/1ab2cd3/comment/mno4pq5/?context=3', '/r/aww/comments/1ab2cd3//mno4pq5'
    ],
    "a picture of Reddit's: the file, its smaller copies, the page around it": [
      'https://i.redd.it/abc123def4567.jpg', 'http://i.redd.it/abc123def4567.jpg', 'https://preview.redd.it/abc123def4567.jpg?width=640&crop=smart&auto=webp&s=0123',
      'https://preview.redd.it/some-words-of-the-title-v0-abc123def4567.jpeg?width=1080&s=9', 'https://www.reddit.com/media?url=https%3A%2F%2Fi.redd.it%2Fabc123def4567.jpg',
      'https://out.reddit.com/t3_1ab2cd3?url=https%3A%2F%2Fi.redd.it%2Fabc123def4567.jpg&token=AQ&app_name=reddit.com'
    ],
    "a video of Reddit's": [
      'https://v.redd.it/zyx987wvu6543', 'https://v.redd.it/zyx987wvu6543/DASH_720.mp4?source=fallback', 'https://v.redd.it/zyx987wvu6543/HLSPlaylist.m3u8?a=1',
      'https://www.reddit.com/video/zyx987wvu6543', 'https://www.reddit.com/link/1ab2cd3/video/zyx987wvu6543/player'
    ],
    "Reddit's copy of a picture kept elsewhere": [
      'https://external-preview.redd.it/AbC-dEf_0123456789abcdefghij.jpg?auto=webp&s=1', 'https://external-preview.redd.it/some-words-v0-AbC-dEf_0123456789abcdefghij.png?width=320&s=2'
    ],
    'a YouTube video: short link, watch page, Shorts, live, with a start time or in a list': [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', 'http://youtu.be/dQw4w9WgXcQ?t=42', 'https://youtu.be/dQw4w9WgXcQ?si=AbCdEf123',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=youtu.be', 'https://youtube.com/shorts/dQw4w9WgXcQ?feature=share', 'https://www.youtube.com/watch?t=90s&v=dQw4w9WgXcQ&list=PL123&index=4',
      'https://www.youtube.com/live/dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=10', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/v/dQw4w9WgXcQ&hl=en', 'https://www.youtube.com/attribution_link?a=x&u=%2Fwatch%3Fv%3DdQw4w9WgXcQ%26feature%3Dshare', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ#t=1m'
    ],
    'a Redgifs clip': [
      'https://www.redgifs.com/watch/somehappyclip', 'https://redgifs.com/watch/SomeHappyClip', 'https://v3.redgifs.com/watch/somehappyclip#rel=user', 'https://www.redgifs.com/ifr/somehappyclip',
      'https://i.redgifs.com/i/somehappyclip.jpg', 'https://media.redgifs.com/SomeHappyClip-mobile.mp4?expires=1', 'https://thumbs2.redgifs.com/SomeHappyClip.mp4'
    ],
    'an Imgur picture': [
      'https://imgur.com/AbC1234', 'https://i.imgur.com/AbC1234.jpg', 'https://i.imgur.com/AbC1234.png?1', 'https://i.imgur.com/AbC1234h.jpg', 'https://i.imgur.com/AbC1234_d.webp?maxwidth=760&fidelity=grand',
      'https://i.imgur.com/AbC1234.gifv', 'https://m.imgur.com/AbC1234', 'https://imgur.com/r/aww/AbC1234', 'http://www.imgur.com/gallery/AbC1234', 'https://imgur.com/gallery/some-words-AbC1234'
    ],
    'an Imgur album': ['https://imgur.com/a/QwErT', 'https://imgur.com/gallery/QwErT', 'https://imgur.com/a/my-holiday-QwErT#3', 'https://imgur.com/t/funny/QwErT'],
    'a Giphy GIF': [
      'https://giphy.com/gifs/cat-funny-3o7TKSjRrfIPjeiVyM', 'https://giphy.com/gifs/3o7TKSjRrfIPjeiVyM', 'https://giphy.com/embed/3o7TKSjRrfIPjeiVyM', 'https://media.giphy.com/media/3o7TKSjRrfIPjeiVyM/giphy.gif',
      'https://media2.giphy.com/media/v1.Y2lkPTc5MGI3NjEx/3o7TKSjRrfIPjeiVyM/200.webp?cid=1', 'https://i.giphy.com/3o7TKSjRrfIPjeiVyM.mp4', 'https://i.giphy.com/media/3o7TKSjRrfIPjeiVyM/giphy.webp', 'https://giphy.com/gifs/cat-funny-3o7TKSjRrfIPjeiVyM/fullscreen'
    ],
    'a Streamable video': ['https://streamable.com/abc12', 'https://streamable.com/e/abc12?autoplay=1', 'http://www.streamable.com/o/ABC12/'],
    'a Tenor GIF': ['https://tenor.com/view/cat-dance-gif-12345678', 'https://tenor.com/view/other-words-gif-12345678', 'https://tenor.com/en-GB/view/cat-dance-gif-12345678', 'http://www.tenor.com/view/12345678/'],
    "a Tenor file, in any of its sizes": ['https://media.tenor.com/aBcDeFgHiJkAAAAC/cat.gif', 'https://media1.tenor.com/m/aBcDeFgHiJkAAAAd/cat.gif', 'https://c.tenor.com/aBcDeFgHiJkAAAPo/cat.mp4'],
    'a tweet, also on the sites that only show it': [
      'https://twitter.com/someone/status/1234567890123456789', 'https://x.com/someone/status/1234567890123456789?s=46&t=abc', 'https://mobile.twitter.com/someone/status/1234567890123456789/photo/1',
      'https://x.com/i/web/status/1234567890123456789', 'https://xcancel.com/someone/status/1234567890123456789', 'https://fxtwitter.com/someone/status/1234567890123456789'
    ],
    'an Instagram post': ['https://www.instagram.com/p/CxYz_12-AbC/', 'https://instagram.com/reel/CxYz_12-AbC/?igsh=MTIz', 'https://www.instagram.com/someone/p/CxYz_12-AbC/?img_index=2'],
    'a TikTok video': ['https://www.tiktok.com/@some.one/video/7123456789012345678?is_from_webapp=1&sender_device=pc', 'https://m.tiktok.com/v/7123456789012345678.html', 'https://tiktok.com/@some.one/video/7123456789012345678'],
    'a Threads post': ['https://www.threads.net/@someone/post/CxYz12AbCdE', 'https://www.threads.com/@someone/post/CxYz12AbCdE?xmt=AQ', 'https://threads.net/t/CxYz12AbCdE'],
    'a Spotify song': ['https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc', 'https://open.spotify.com/intl-de/track/4cOdK2wGLETKBW3PvgPWqT', 'https://open.spotify.com/embed/track/4cOdK2wGLETKBW3PvgPWqT'],
    'an article: http or https, www, m and mobile, capitals in the site, the slash at the end, what follows #, and what only follows visitors': [
      'https://www.example.com/2026/12/A-Story', 'http://example.com/2026/12/A-Story/', 'https://m.example.com/2026/12/A-Story', 'https://mobile.example.com/2026/12/A-Story#comments', 'https://WWW.Example.COM/2026/12/A-Story',
      'https://www.example.com:443/2026/12/A-Story?utm_source=reddit&utm_medium=social', 'https://example.com/2026/12/A-Story?fbclid=IwAR0&gclid=1&igshid=2&mc_cid=3', 'https://www.m.example.com/2026/12/A-Story?',
      'https://example.com/2026/12/A%2DStory#:~:text=words', 'https://example.com./2026/12/A-Story'
    ],
    'the same choices in another order': ['https://example.com/view?id=7&page=2', 'https://example.com/view?page=2&utm_campaign=x&id=7', 'https://www.example.com/view/?id=7&page=2'],
    'brackets written either way': ['https://en.wikipedia.org/wiki/Mercury_(planet)', 'https://en.m.wikipedia.org/wiki/Mercury_%28planet%29', 'http://en.wikipedia.org/wiki/Mercury_(planet)#Orbit'],
    'a letter with an accent written either way': ['https://example.com/caf%c3%a9', 'https://example.com/caf%C3%A9', 'https://example.com/café'],
    "the BBC's two names for its news": ['https://www.bbc.co.uk/news/articles/c123abc', 'https://www.bbc.com/news/articles/c123abc?at_medium=RSS&at_campaign=rss', 'https://bbc.com/news/articles/c123abc'],
    'an article sent on by a friend': ['https://www.nytimes.com/2026/12/27/world/story.html', 'https://www.nytimes.com/2026/12/27/world/story.html?unlocked_article_code=1.ab.cd&smid=url-share'],
    'an article, whatever place on it the link leads to': [
      'https://example.com/2026/a-story', 'https://example.com/2026/a-story#comments', 'https://example.com/2026/a-story#:~:text=some%20words',
      'https://example.com/2026/a-story#section-2:~:text=either/or', 'https://example.com/2026/a-story#Echobox=1766880000', 'https://example.com/2026/a-story#utm_source=x&utm_medium=y'
    ],
    'the same question, its signs written another way': [
      'https://example.com/find?name=J.%20O%27Neil%20(ed.)&list[]=a/b%3Dc', "https://example.com/find?list%5B%5D=a%2Fb=c&name=J.+O'Neil+%28ed.%29", 'https://example.com/find/?&name=J.%20O%27Neil%20%28ed%2E%29&list%5b%5d=a/b=c'
    ],
    'an older site\'s own alphabet, in small letters and capitals': ['https://example.ru/search?q=%EA%EE%F2', 'https://www.example.ru/search?q=%ea%ee%f2&utm_source=x'],
    'a page chosen by what follows #': ['https://app.example.com/#/room/7', 'http://app.example.com#/room/7'],
    'a subreddit': ['https://old.reddit.com/r/Aww/', 'https://www.reddit.com/r/aww', '/r/AWW']
  };

  // Each pair: two addresses that must never be taken for one another.
  const DIFFERENT = [
    ['two posts', '/r/aww/comments/1ab2cd3/a_title/', '/r/aww/comments/1ab2cd4/a_title/'],
    ['a post and one of its comments', '/r/aww/comments/1ab2cd3/a_title/', '/r/aww/comments/1ab2cd3/a_title/mno4pq5/'],
    ['two comments on a post', '/r/aww/comments/1ab2cd3/a_title/mno4pq5/', '/r/aww/comments/1ab2cd3/a_title/mno4pq6/'],
    ["a post and the list of its other discussions", '/r/aww/comments/1ab2cd3/a_title/', '/r/aww/duplicates/1ab2cd3/a_title/'],
    ['two pictures', 'https://i.redd.it/abc123def4567.jpg', 'https://i.redd.it/abc123def4568.jpg'],
    ['pictures whose names differ in a capital', 'https://i.redd.it/abc123def4567.jpg', 'https://i.redd.it/Abc123def4567.jpg'],
    ['a picture and a video of the same name', 'https://i.redd.it/zyx987wvu6543.jpg', 'https://v.redd.it/zyx987wvu6543'],
    ['a post and a picture of the same name', 'https://redd.it/abc123def', 'https://i.redd.it/abc123def.png'],
    ['two outside pictures copied by Reddit', 'https://external-preview.redd.it/AbC-dEf_0123456789abcdefghij.jpg', 'https://external-preview.redd.it/AbC-dEf_0123456789abcdefghiJ.jpg'],
    ['two YouTube videos', 'https://youtu.be/dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcR'],
    ['YouTube videos that differ in a capital', 'https://youtu.be/dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcq'],
    ['two YouTube playlists', 'https://www.youtube.com/playlist?list=PL1', 'https://www.youtube.com/playlist?list=PL2'],
    ['two playlists put in a page', 'https://www.youtube.com/embed/videoseries?list=PL1', 'https://www.youtube.com/embed/videoseries?list=PL2'],
    ['what two channels are showing now', 'https://www.youtube.com/embed/live_stream?channel=UC1', 'https://www.youtube.com/embed/live_stream?channel=UC2'],
    ['two YouTube channels', 'https://www.youtube.com/@one', 'https://www.youtube.com/@two'],
    ['two YouTube clips', 'https://www.youtube.com/clip/UgkxAAAA', 'https://www.youtube.com/clip/UgkxBBBB'],
    ['two Redgifs clips', 'https://www.redgifs.com/watch/somehappyclip', 'https://www.redgifs.com/watch/somehappyclap'],
    ['a Redgifs clip and a person there', 'https://www.redgifs.com/watch/somehappyclip', 'https://www.redgifs.com/users/somehappyclip'],
    ['two Imgur pictures', 'https://imgur.com/AbC1234', 'https://imgur.com/AbC1235'],
    ['Imgur pictures that differ in a capital', 'https://imgur.com/AbC1234', 'https://imgur.com/abC1234'],
    ["Imgur's own pages and a picture", 'https://imgur.com/gallery', 'https://imgur.com/upload'],
    ["Stack Overflow's pictures and Imgur's", 'https://i.stack.imgur.com/AbC12.png', 'https://i.imgur.com/AbC12.png'],
    ['two Giphy GIFs', 'https://giphy.com/gifs/cat-3o7TKSjRrfIPjeiVyM', 'https://giphy.com/gifs/cat-3o7TKSjRrfIPjeiVyN'],
    ['two short Giphy links, which do not say what they lead to', 'https://gph.is/2abCdEf', 'https://gph.is/2abCdEg'],
    ['two Streamable videos', 'https://streamable.com/abc12', 'https://streamable.com/abc13'],
    ['two Tenor GIFs with the same words', 'https://tenor.com/view/cat-dance-gif-12345678', 'https://tenor.com/view/cat-dance-gif-12345679'],
    ['two Tenor files', 'https://media.tenor.com/aBcDeFgHiJkAAAAC/cat.gif', 'https://media.tenor.com/aBcDeFgHiJlAAAAC/cat.gif'],
    ['two tweets by one person', 'https://x.com/someone/status/1234567890123456789', 'https://x.com/someone/status/1234567890123456788'],
    ["a tweet and its writer's page", 'https://x.com/someone/status/1234567890123456789', 'https://x.com/someone'],
    ['two Instagram posts', 'https://www.instagram.com/p/CxYz_12-AbC/', 'https://www.instagram.com/p/CxYz_12-AbD/'],
    ['two songs people use on Instagram', 'https://www.instagram.com/reels/audio/123456789/', 'https://www.instagram.com/reels/audio/123456780/'],
    ['two TikTok short links', 'https://vm.tiktok.com/ZMabc/', 'https://vm.tiktok.com/ZMabd/'],
    ['a song and an album of the same name', 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT', 'https://open.spotify.com/album/4cOdK2wGLETKBW3PvgPWqT'],
    ['two articles', 'https://example.com/news/one', 'https://example.com/news/two'],
    ['addresses that differ in a capital after the site', 'https://example.com/A', 'https://example.com/a'],
    ['two sites', 'https://example.com/a', 'https://example.org/a'],
    ['a site and another with a longer name', 'https://example.com/a', 'https://news.example.com/a'],
    ['pages chosen by a number', 'https://example.com/story?id=1', 'https://example.com/story?id=2'],
    ['a page chosen by "ref" on a site that is not known to only follow visitors with it', 'https://example.com/doc?ref=main', 'https://example.com/doc?ref=dev'],
    ['"t" and "s" on a site that is not X', 'https://example.com/forum?t=12', 'https://example.com/forum?t=13'],
    ['"si" on a site that is not YouTube', 'https://example.com/?si=1', 'https://example.com/?si=2'],
    ['two pages of an article', 'https://example.com/story?page=1', 'https://example.com/story?page=2'],
    ['a slash that is part of a name', 'https://example.com/a%2Fb', 'https://example.com/a/b'],
    ['two rooms chosen by what follows #', 'https://app.example.com/#/room/7', 'https://app.example.com/#/room/8'],
    ['two shared albums, told apart only by what follows #', 'https://www.icloud.com/sharedalbum/#B0aGWZuqDGsJ1A', 'https://www.icloud.com/sharedalbum/#B0bXYZuqDGsJ1A'],
    ['two views of one map', 'https://earth.example.net/#current/wind/surface', 'https://earth.example.net/#2026/09/10/0000Z/ocean'],
    ['two files on Mega, the old way', 'https://mega.nz/#F!abcdefg!key', 'https://mega.nz/#F!hijklmn!key'],
    ['two programs in a playground', 'https://www.typescriptlang.org/play?#code/AAA', 'https://www.typescriptlang.org/play?#code/BBB'],
    ['two recipes in one tool', 'https://gchq.github.io/CyberChef/#recipe=A', 'https://gchq.github.io/CyberChef/#recipe=B'],
    ['two drawings on a page that is nothing else', 'https://draw.example.com/#abc', 'https://draw.example.com/#abd'],
    ['two words an older site writes in its own alphabet', 'https://example.ru/search?q=%EA%EE%F2', 'https://example.ru/search?q=%F1%EE%ED'],
    ['an "&" that is part of a word and one that is not', 'https://example.com/s?q=a%26b=1', 'https://example.com/s?q=a&b=1'],
    ['a "+" and a space', 'https://example.com/s?q=c%2B', 'https://example.com/s?q=c+'],
    ['the same address at another door', 'https://example.com:8443/a', 'https://example.com/a'],
    ['Wikipedia in two languages', 'https://en.m.wikipedia.org/wiki/Paris', 'https://fr.m.wikipedia.org/wiki/Paris'],
    ["the BBC's two sites away from the news", 'https://www.bbc.co.uk/food', 'https://www.bbc.com/food'],
    ['two subreddits', '/r/aww/', '/r/cats/'],
    ["Reddit's help and Reddit", 'https://support.reddit.com/hc/en-us', 'https://www.reddit.com/hc/en-us'],
    ['an address inside an address that is not Reddit\'s own', 'https://example.com/media?url=https%3A%2F%2Fi.redd.it%2Fabc123def4567.jpg', 'https://i.redd.it/abc123def4567.jpg']
  ];

  tests.samething = async () => {
    const same = rules();
    const names = {};
    for (const [what, list] of Object.entries(SAME)) {
      const found = list.map((a) => same.at(a));
      check('the same: ' + what, found.every((n) => n && n === found[0]), found.map((n, i) => n + ' <- ' + list[i]).filter((_, i) => found[i] !== found[0] || i === 0));
      // (And none of these is taken for any of the others.)
      check('...and nothing else in the table', !names[found[0]], [found[0], names[found[0]]]);
      names[found[0]] = what;
    }
    for (const [what, a, b] of DIFFERENT) check('not the same: ' + what, same.at(a) && same.at(b) && same.at(a) !== same.at(b), [same.at(a), same.at(b)]);
    // Everything that is left out of an address, one at a time.
    const plain = same.at('https://example.com/a?id=1');
    for (const extra of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'dclid', 'gbraid', 'wbraid', 'gad_source', '_ga', '_gl', 'msclkid', 'yclid', 'twclid', 'ttclid', 'igshid', 'igsh', 'mibextid', 'mc_cid', 'mc_eid', 'mkt_tok', '_hsenc', '_hsmi', 'srsltid', 'epik', 'xtor', 'wprov', 'guccounter', 'guce_referrer', 'ref_src', 'ref_url', 'ncid', 'cmpid', '_branch_match_id']) {
      check('left out: ' + extra, same.at('https://example.com/a?' + extra + '=Zz9&id=1') === plain, same.at('https://example.com/a?' + extra + '=Zz9&id=1'));
    }
    for (const junk of ['', null, undefined, 7, 'javascript:alert(1)', 'mailto:a@b.c', 'data:text/plain,x', 'about:blank', 'https://', 'http://[bad']) {
      check('no name for ' + String(junk), same.at(junk) === '', same.at(junk));
    }
    // A wrapped address inside a wrapped address does not go round and round.
    const round = 'https://www.reddit.com/media?url=' + encodeURIComponent('https://www.reddit.com/media?url=' + encodeURIComponent('https://i.redd.it/abc123def4567.jpg'));
    check('one wrapping is opened, not two', !/^pic:/.test(same.at(round)), same.at(round));
  };

  // -------------------------------------------------- the app's part, played here

  // The app's list lives in this browser's own store, so that it outlasts a page the way
  // the app's does. `__account` says whose it is.
  const APP = `(function () {
    if (window.top !== window.self || location.hostname !== 'old.reddit.com') return;
    var KEY = function () { return 'test-reads:' + (localStorage.getItem('test-account') || 'me'); };
    var list = JSON.parse(localStorage.getItem(KEY()) || '[]');
    Object.defineProperty(window, '__emberRead', { value: list.join(' '), configurable: true });
    window.__notes = [];
    window.__notes.push = function (note) {
      if (note.t === 'opened') {
        var now = JSON.parse(localStorage.getItem(KEY()) || '[]');
        note.marks.forEach(function (m) { if (now.indexOf(m) < 0) now.push(m); });
        localStorage.setItem(KEY(), JSON.stringify(now));
      }
      return Array.prototype.push.call(this, note);
    };
    window.__appList = function () { return JSON.parse(localStorage.getItem(KEY()) || '[]'); };
  })();`;
  // Notes every title that is ever put on the screen in the colour of an unread one.
  const WATCH = `(function () {
    window.__unread = {};
    var look = function () {
      document.querySelectorAll('.ember-card').forEach(function (card) {
        var title = card.querySelector('.ember-title');
        if (title && title.offsetHeight > 0 && getComputedStyle(title).color === ${JSON.stringify(TEXT)}) window.__unread[card.getAttribute('data-fullname')] = true;
      });
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  })();`;
  const start = (browser, world, address) => open(browser, theme, Object.assign(world, { before: APP + WATCH + (world.first || '') }), address);

  /** The posts on screen whose titles are drawn as read, by their numbers. */
  const readNow = (page) => page.evaluate((read) => [...document.querySelectorAll('.ember-card')].filter((c) => !c.classList.contains('ember-top-card') && getComputedStyle(c.querySelector('.ember-title')).color === read).map((c) => c.getAttribute('data-fullname')), READ);
  const flashed = (page) => page.evaluate(() => Object.keys(window.__unread));
  const card = (page, id) => page.locator(`#siteTable > [data-fullname="t3_${id}"], .ember-card[data-fullname="t3_${id}"]:not(.ember-top-card)`).first();
  const back = async (page) => { await page.goBack(); await page.waitForFunction(() => !document.querySelector('.ember-post')); await wait(page, 450); };
  /** What a page asked Reddit for since `from`, leaving out the bare pages the app hands over itself. */
  const asked = (world, from) => world.log.slice(from);

  /** A post as Reddit's feed page writes it. */
  function post(id, extra) {
    const o = Object.assign({ sub: 'test', url: 'https://example.com/' + id, title: 'Post ' + id + ' with a title that is long enough to wrap around once' }, extra);
    const own = `/r/${o.sub}/comments/${id}/a_title/`;
    const url = o.self ? own : o.url;
    const domain = o.domain || (o.self ? 'self.' + o.sub : new URL(url, 'https://www.reddit.com').hostname.replace(/^www\./, ''));
    const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    return `<div class="thing id-t3_${id} link ${o.self ? 'self' : ''}" data-fullname="t3_${id}" data-author="alice" data-subreddit="${o.sub}" data-permalink="${own}" data-url="${esc(url)}" data-domain="${domain}" data-timestamp="${Date.now() - 3600000}" data-comments-count="3" data-score="10" ${o.gallery ? 'data-is-gallery="true"' : ''}>
      <div class="midcol unvoted"><div class="arrow up"></div><div class="score unvoted" title="10">10</div><div class="arrow down"></div></div>
      <div class="entry unvoted"><div class="top-matter"><p class="title"><a class="title" href="${esc(url)}">${o.title}</a></p><p class="tagline">submitted by <a class="author" href="/user/alice">alice</a></p>
      <ul class="flat-list buttons"><li class="first"><a class="comments" href="${own}">3 comments</a></li></ul></div>${o.cached ? `<div class="expando" data-cachedhtml="${esc(o.cached)}"></div>` : ''}</div><div class="child"></div><div class="clearleft"></div></div>`;
  }
  const feed = (posts, next) => redditPage('listing-page', `<div id="siteTable" class="sitetable linklisting">${posts.join('')}${next ? `<div class="nav-buttons"><span class="nextprev">view more: <a href="https://old.reddit.com${next}" rel="nofollow next">next</a></span></div>` : ''}</div>`);

  // A feed with several posts of each thing, and beside each thing something almost like it.
  const PIC = 'abc123def4567', VID = 'zyx987wvu6543', TUBE = 'dQw4w9WgXcQ';
  const MIX = () => [
    post('a1', { url: `https://i.redd.it/${PIC}.jpg` }),
    post('a2', { url: `https://preview.redd.it/some-words-v0-${PIC}.jpeg?width=640&s=1`, sub: 'pics' }),
    post('a3', { url: 'https://i.redd.it/abc123def4568.jpg' }),
    post('b1', { url: `https://v.redd.it/${VID}` }),
    post('b2', { url: `https://v.redd.it/${VID}`, sub: 'videos' }),
    post('b3', { url: 'https://v.redd.it/zyx987wvu6544' }),
    post('c1', { url: 'https://www.example.com/news/story?utm_source=reddit' }),
    post('c2', { url: 'http://example.com/news/story/', sub: 'news' }),
    post('c3', { url: 'https://example.com/news/story?page=2' }),
    post('d1', { url: `https://www.youtube.com/watch?v=${TUBE}` }),
    post('d2', { url: `https://youtu.be/${TUBE}?t=30`, sub: 'music' }),
    post('d3', { url: 'https://youtu.be/dQw4w9WgXcR' }),
    post('e1', { self: true, title: 'The very same words' }),
    post('e2', { self: true, title: 'The very same words' }),
    post('f1', { url: 'https://www.redgifs.com/watch/somehappyclip' }),
    post('f2', { url: 'https://i.redgifs.com/i/SomeHappyClip.jpg' }),
    // A crosspost of the written post e1: Reddit gives it that post's address.
    post('e3', { url: '/r/test/comments/e1/a_title/', domain: 'self.test', sub: 'best' }),
    // A gallery, and a crosspost of it.
    post('g1', { url: 'https://www.reddit.com/gallery/g1', gallery: true }),
    post('g2', { url: 'https://www.reddit.com/gallery/g1', gallery: true, sub: 'best' }),
    post('g3', { url: 'https://www.reddit.com/gallery/g3', gallery: true })
  ];
  const NOPLACE = { status: 204, body: '' };         // what leads out of Ember goes nowhere here
  const outside = (context) => context.route(/^https?:\/\/((www\.|m\.)?example\.com|www\.reddit\.com\/gallery|www\.youtube\.com|youtu\.be|other\.example)\//, (route) => route.fulfill(NOPLACE));

  // --------------------------------------------------------------- readlist

  tests.readlist = async (browser) => {
    for (const [name, set] of [['cards', {}], ['compact', { layout: 'compact' }]]) {
      const world = { set, feedHtml: () => feed(MIX()) };
      const { context, page } = await start(browser, world, '/r/test/');
      await outside(context);
      await page.waitForSelector('.ember-card');
      await wait(page, 200);
      check(name + ': nothing is dimmed at first', (await readNow(page)).length === 0, await readNow(page));
      check(name + ': the list is taken off the page before anyone can read it', await page.evaluate(() => !('__emberRead' in window)));

      // Each thing opened from its thumbnail, half-way down the feed: the posts of it look read at once.
      const read = [];
      const steps = [
        ['a picture', 'a2', ['a1', 'a2']], ['a video', 'b1', ['b1', 'b2']], ['an article', 'c1', ['c1', 'c2']],
        ['a YouTube video', 'd2', ['d1', 'd2']], ['a Redgifs clip', 'f1', ['f1', 'f2']]
      ];
      for (const [what, id, marks] of steps) {
        await card(page, id).locator('.ember-thumb').scrollIntoViewIfNeeded();
        await wait(page, 60);
        const before = await page.evaluate((id) => [scrollY, document.documentElement.scrollHeight, Math.round(document.querySelector(`[data-fullname="t3_${id}"]`).getBoundingClientRect().top), location.href, history.length], id);
        const from = world.log.length;
        await card(page, id).locator('.ember-thumb').tap();
        const atOnce = await readNow(page);
        read.push(...marks.map((m) => 't3_' + m));
        check(`${name}: opening ${what} dims every post of it, at once, and no other`, atOnce.slice().sort().join() === read.slice().sort().join(), atOnce);
        await wait(page, 120);
        const after = await page.evaluate((id) => [scrollY, document.documentElement.scrollHeight, Math.round(document.querySelector(`[data-fullname="t3_${id}"]`).getBoundingClientRect().top), location.href, history.length], id);
        check(`...the feed has not moved, nor has the address`, JSON.stringify(after) === JSON.stringify(before), [before, after]);
        check('...and nothing was asked of Reddit', asked(world, from).length === 0, asked(world, from));
      }
      // The comments of a written post: itself and its crosspost, not one with the same words.
      let from = world.log.length;
      await card(page, 'e1').locator('.ember-title').scrollIntoViewIfNeeded();
      await card(page, 'e1').locator('.ember-title').tap();
      await page.waitForSelector('.ember-post .ember-c');
      check(name + ": at the top of its own screen a post's title is not dimmed", await css(page, '.ember-post .ember-top-card .ember-title', 'color') === TEXT, await css(page, '.ember-post .ember-top-card .ember-title', 'color'));
      check('...and one request was made, for the post', asked(world, from).length === 1, asked(world, from));
      await back(page);
      read.push('t3_e1', 't3_e3');
      check(name + ': opening the comments dims the post and its crosspost, not another with the same title', (await readNow(page)).sort().join() === read.slice().sort().join(), await readNow(page));
      // A gallery, through its comments. (Reddit's answer about it holds the pictures.)
      world.postIs = { name: 't3_g2', id: 'g2', title: 'Post g2', permalink: '/r/best/comments/g2/a_title/', url: 'https://www.reddit.com/gallery/g1', is_self: false, is_gallery: true, selftext_html: null, crosspost_parent: 't3_g1', crosspost_parent_list: [{ name: 't3_g1', gallery_data: { items: [{ media_id: 'pic0000000001' }, { media_id: 'pic0000000002' }] }, media_metadata: {} }] };
      await card(page, 'g2').locator('.ember-title').tap();
      await page.waitForSelector('.ember-post .ember-c');
      await back(page);
      delete world.postIs;
      read.push('t3_g1', 't3_g2');
      check(name + ': a gallery and its crosspost', (await readNow(page)).sort().join() === read.slice().sort().join(), await readNow(page));

      // A full reload: the list comes from the app, and no title is unread first.
      await page.reload();
      await page.waitForSelector('.ember-card');
      await wait(page, 500);
      check(name + ': all of them after a full reload', (await readNow(page)).sort().join() === read.slice().sort().join(), await readNow(page));
      check('...with none of them drawn as unread, not even for a moment', (await flashed(page)).every((id) => !read.includes(id)) && (await flashed(page)).length === 20 - read.length, await flashed(page));

      // A saved copy of the feed, when Reddit does not answer.
      await page.goto('https://old.reddit.com/user/alice/');
      const kept = world.feedHtml;
      delete world.feedHtml;
      world.feedStatus = 500;
      await page.goto('https://old.reddit.com/r/test/');
      await page.waitForSelector('.ember-card');
      await wait(page, 400);
      check(name + ': and on a saved copy of the feed', (await readNow(page)).sort().join() === read.slice().sort().join(), await readNow(page));
      check('...again with no flash', (await flashed(page)).every((id) => !read.includes(id)), await flashed(page));
      // The list, not the copy, decides: emptied by the app, the very same copy shows nothing as read.
      const marks = await page.evaluate(() => window.__appList());
      await page.evaluate(() => localStorage.removeItem('test-reads:me'));
      await page.reload();
      await page.waitForSelector('.ember-card');
      await wait(page, 400);
      check(name + ': a saved copy holds no read marks of its own', (await readNow(page)).length === 0, await readNow(page));
      const stored = await page.evaluate(async () => {
        const all = [JSON.stringify(Object.assign({}, sessionStorage)), JSON.stringify(Object.keys(localStorage).filter((k) => !/^test-/.test(k)).map((k) => localStorage.getItem(k)))];
        for (const { name } of await indexedDB.databases()) {
          const db = await new Promise((r) => { const q = indexedDB.open(name); q.onsuccess = () => r(q.result); });
          for (const store of db.objectStoreNames) all.push(JSON.stringify(await new Promise((r) => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => r(q.result); })));
          db.close();
        }
        return all.join('\n');
      });
      check('...nor does anything else a page keeps', stored.length > 2000 && marks.length >= read.length && !/ember-read\b/.test(stored) && !marks.some((m) => stored.includes(m)), [stored.length, marks.length]);
      world.feedHtml = kept;
      await context.close();
    }

    // ---- told by the app: opened on another of its pages, forgotten, run out
    {
      const world = { feedHtml: () => feed(MIX()) };
      const { context, page } = await start(browser, world, '/r/all/');
      await outside(context);
      await page.waitForSelector('.ember-card');
      await card(page, 'b1').locator('.ember-thumb').tap();
      const marks = await page.evaluate(() => window.__appList());
      const from = world.log.length;
      await page.evaluate(() => window.__ember.setRead(''));
      check('the list emptied in Settings: nothing looks read any more', (await readNow(page)).length === 0, await readNow(page));
      await page.evaluate((m) => window.__ember.addRead(m), marks.join(' '));
      check('opened on another of the app\'s pages: it looks read here too', (await readNow(page)).sort().join() === 't3_b1,t3_b2', await readNow(page));
      await page.evaluate(() => window.__ember.setRead('nonsense <b> 1-2-3 ' + 'z'.repeat(5000) + ' constructor-x __proto__'));
      check('what is no mark is passed over', (await readNow(page)).length === 0, await readNow(page));
      check('...all with nothing loaded', asked(world, from).length === 0, asked(world, from));
      const sent = await notes(page, 'opened');
      check('what a page tells the app is marks only, never an address or a name', sent.length === 1 && Object.keys(sent[0]).sort().join() === 'marks,t' && sent[0].marks.length === 2 && sent[0].marks.every((m) => /^[0-9a-z]{1,7}-[0-9a-z]{1,7}$/.test(m)), sent);
      await context.close();
    }

    // ---- posts loaded further down, and Back to a feed
    {
      const world = { feedHtml: (url) => (url.searchParams.get('after') ? feed([post('n1', { url: `https://i.redd.it/${PIC}.jpg` }), post('n2')]) : feed(MIX(), '/r/test/?count=20&after=t3_g3')) };
      const { context, page } = await start(browser, world, '/r/test/');
      await outside(context);
      await page.waitForSelector('.ember-card');
      await card(page, 'a1').locator('.ember-thumb').tap();
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForSelector('[data-fullname="t3_n1"]', { timeout: 8000 });
      await wait(page, 200);
      check('a repost on a page loaded later is drawn read', (await readNow(page)).join() === 't3_a1,t3_a2,t3_n1', await readNow(page));
      check('...from the first moment', !(await flashed(page)).includes('t3_n1'), await flashed(page));
      await page.goto('https://old.reddit.com/user/alice/');
      await page.waitForSelector('.ember-pc');
      await page.goBack();
      await page.waitForSelector('[data-fullname="t3_n1"]');
      await wait(page, 300);
      check('Back to the feed: still read, with no flash', (await readNow(page)).join() === 't3_a1,t3_a2,t3_n1' && !(await flashed(page)).some((id) => /a1|a2|n1/.test(id)), [await readNow(page), await flashed(page)]);
      await context.close();
    }

    // ---- everywhere posts are listed, whichever way Reddit sends them there
    {
      const world = { feedHtml: () => feed(MIX()), postExtra: (i) => (i % 2 ? { url: `https://i.redd.it/${PIC}.jpg`, domain: 'i.redd.it' } : {}), links: {} };
      const { context, page } = await start(browser, world, '/r/test/');
      await outside(context);
      await page.waitForSelector('.ember-card');
      await card(page, 'a1').locator('.ember-thumb').tap();
      await card(page, 'd1').locator('.ember-thumb').tap();
      for (const [where, want] of [['/', 't3_a1,t3_a2,t3_d1,t3_d2'], ['/r/all/', 't3_a1,t3_a2,t3_d1,t3_d2'], ['/r/popular/', 't3_a1,t3_a2,t3_d1,t3_d2'], ['/user/me/m/mine/', 't3_a1,t3_a2,t3_d1,t3_d2'], ['/user/alice/submitted/', 't3_q101,t3_q103']]) {
        await page.goto('https://old.reddit.com' + where);
        await page.waitForSelector('.ember-card');
        await wait(page, 200);
        check('in ' + where + ' the posts of what was opened look read', (await readNow(page)).join() === want, await readNow(page));
        check('...with no flash', (await readNow(page)).every((id) => id) && (await flashed(page)).every((id) => !want.split(',').includes(id)), await flashed(page));
      }
      // Search: one of the stand-in's results is a link that was opened.
      await page.evaluate(() => { });
      await page.goto('https://old.reddit.com/search?q=cats&include_over_18=on');
      await page.waitForSelector('.ember-card');
      await outside(context);
      await card(page, 'q1').locator('.ember-thumb').tap();
      await wait(page, 100);
      check('in search results too', (await readNow(page)).join() === 't3_q1', await readNow(page));
      await page.goto('https://old.reddit.com/search?q=cats&include_over_18=on&sort=new');
      await page.waitForSelector('.ember-card');
      await wait(page, 200);
      check('...and in the next search', (await readNow(page)).join() === 't3_q1' && !(await flashed(page)).includes('t3_q1'), [await readNow(page), await flashed(page)]);
      await context.close();
    }

    // ---- galleries told apart by their pictures (what Reddit's data says, on a profile)
    {
      const gallery = (ids, extra) => Object.assign({ is_gallery: true, domain: 'reddit.com', gallery_data: { items: ids.map((id) => ({ media_id: id })) }, media_metadata: Object.fromEntries(ids.map((id) => [id, { status: 'valid', m: 'image/jpg', s: { x: 9, y: 9, u: 'https://preview.redd.it/' + id + '.jpg?s=1' }, p: [] }])) }, extra);
      const P = (n) => 'pic000000000' + n;
      const made = [null,
        gallery([P(1), P(2)], { url: 'https://www.reddit.com/gallery/q101' }),
        gallery([P(2), P(1)], { url: 'https://www.reddit.com/gallery/q102' }),          // 2: the same pictures in another order
        gallery([P(1), P(2), P(3)], { url: 'https://www.reddit.com/gallery/q103' }),    // 3: one more
        { url: `https://i.redd.it/${P(1)}.jpg`, domain: 'i.redd.it' },                  // 4: one of them by itself
        gallery([P(4)], { url: 'https://www.reddit.com/gallery/q105' }),                // 5: a gallery of one...
        { url: `https://i.redd.it/${P(4)}.jpg`, domain: 'i.redd.it' },                  // 6: ...is that picture
        { url: 'https://www.reddit.com/r/test/comments/zz1/x/', domain: 'self.test', crosspost_parent: 't3_zz1', crosspost_parent_list: [{ name: 't3_zz1' }] },
        { url: 'https://example.com/8', domain: 'example.com', crosspost_parent: 't3_zz1', crosspost_parent_list: [{ name: 't3_zz1' }] }
      ];
      const world = { listSize: 8, postExtra: (i) => made[i] };
      const { context, page } = await start(browser, world, '/user/alice/submitted/');
      await page.waitForSelector('.ember-card');
      await card(page, 'q101').locator('.ember-thumb').tap();
      check('a gallery and another of exactly the same pictures, not one with more of them, nor one of them alone', (await readNow(page)).join() === 't3_q101,t3_q102', await readNow(page));
      await card(page, 'q106').locator('.ember-thumb').tap();
      check('a gallery of one is that picture', (await readNow(page)).join() === 't3_q101,t3_q102,t3_q105,t3_q106', await readNow(page));
      await card(page, 'q107').locator('.ember-title').tap();
      await page.waitForSelector('.ember-post');
      await back(page);
      check('two crossposts of one post', (await readNow(page)).filter((id) => /10[78]/.test(id)).join() === 't3_q107,t3_q108', await readNow(page));
      await context.close();
    }

    // ---- the same from the piece of page Reddit keeps with a post in a feed
    {
      const pics = (ids) => '<div class="media-gallery">' + ids.map((id) => `<a href="https://preview.redd.it/${id}.jpg?width=1&amp;s=2"><img class="preview" src="https://preview.redd.it/${id}.jpg?width=108&amp;s=1"></a>`).join('') + '</div>';
      const cross = (id, more) => `<div class="crosspost-preview"><div class="crosspost-preview-header"><a class="title" href="/r/other/comments/${id}/words/">Words</a><a class="subreddit" href="/r/other/">r/other</a></div>${more || ''}</div>`;
      const world = { feedHtml: () => feed([
        post('h1', { gallery: true, url: 'https://www.reddit.com/gallery/h1', cached: pics(['pic0000000001', 'pic0000000002']) }),
        post('h2', { gallery: true, url: 'https://www.reddit.com/gallery/h2', cached: pics(['pic0000000002', 'pic0000000001']) }),
        post('h3', { gallery: true, url: 'https://www.reddit.com/gallery/h3', cached: pics(['pic0000000001']) }),      // only its first picture is there: not known
        post('h4', { url: 'https://i.redd.it/pic0000000001.jpg' }),
        post('k1', { url: 'https://example.com/k1', cached: cross('zz9') }),
        post('k2', { url: 'https://example.com/k2', cached: cross('zz9', '<div class="md"><a href="/r/other/comments/zz8/x/">see this</a></div>') }),
        post('k3', { url: 'https://example.com/k3', cached: '<div class="md">I found this crosspost: <a href="/r/other/comments/zz9/words/">here</a></div>' })
      ]) };
      const { context, page } = await start(browser, world, '/r/test/');
      await page.waitForSelector('.ember-card');
      await card(page, 'h1').locator('.ember-title').tap();
      await page.waitForSelector('.ember-post');
      await back(page);
      check("a gallery's pictures read off the feed: the same ones only, and only where they are all there", (await readNow(page)).join() === 't3_h1,t3_h2', await readNow(page));
      await card(page, 'k1').locator('.ember-title').tap();
      await page.waitForSelector('.ember-post');
      await back(page);
      check('a crosspost read off the feed, and never from what people wrote', (await readNow(page)).join() === 't3_h1,t3_h2,t3_k1,t3_k2', await readNow(page));
      await context.close();
    }
  };

  // ---------------------------------------------------------------- readown

  tests.readown = async (browser) => {
    // ---- Reddit's own pages (Fast loading off), as they really arrive: in pieces
    {
      const world = { set: { off: ['feed', 'post', 'search', 'profile'] }, noShell: /./, slow: 300, noShellHtml: feed(MIX()) };
      const { context, page } = await start(browser, world, '/r/test/');
      await outside(context);
      await page.waitForSelector('[data-fullname="t3_g3"].ember-card');
      await wait(page, 200);
      await card(page, 'b2').locator('.ember-thumb').tap();
      check("on Reddit's own page, opening a video dims every post of it at once", (await readNow(page)).join() === 't3_b1,t3_b2', await readNow(page));
      await page.reload();
      await page.waitForSelector('[data-fullname="t3_g3"].ember-card');
      await wait(page, 300);
      check('...and after a reload, with no flash while the page arrives', (await readNow(page)).join() === 't3_b1,t3_b2' && !(await flashed(page)).some((id) => /t3_b[12]/.test(id)), [await readNow(page), await flashed(page)]);
      // Its comments, as a page of Reddit's own.
      const own = redditPage('comments-page single-page', `<div id="siteTable" class="sitetable linklisting">${post('c1', { url: 'https://www.example.com/news/story?utm_source=reddit', cached: '' }).replace('</div><div class="child">', '<div class="expando"><video src="https://v.redd.it/x/a.mp4" autoplay></video><iframe src="about:blank"></iframe></div></div><div class="child">')}</div><div class="commentarea"><div class="sitetable nestedlisting"></div></div>`);
      world.noShellHtml = own;
      await page.goto('https://old.reddit.com/r/test/comments/c1/a_title/');
      await page.waitForSelector('.ember-top-card');
      await wait(page, 300);
      check("a post's own page of Reddit's: its title is not dimmed there", await css(page, '.ember-top-card .ember-title', 'color') === TEXT);
      check('...and no player of Reddit\'s is left on it, to take the sound or load unseen', await page.locator('video, audio, iframe').count() === 0, await page.locator('video, audio, iframe').count());
      world.noShellHtml = feed(MIX());
      await page.goto('https://old.reddit.com/r/test/');
      await page.waitForSelector('[data-fullname="t3_g3"].ember-card');
      await wait(page, 200);
      check('...but in the feed it is, and so is the other post of that article', (await readNow(page)).join() === 't3_b1,t3_b2,t3_c1,t3_c2', await readNow(page));
      // Reddit's own search page, and the page of one of the posts it found.
      await page.goto('https://old.reddit.com/search?q=cats');
      await page.waitForSelector('.ember-card');
      check("Reddit's own search page: nothing it found has been opened", (await readNow(page)).length === 0, await readNow(page));
      world.noShellHtml = own.replace(/\bc1\b/g, 's2').replace(/www\.example\.com[^"&]*/g, 'example.com/s2');
      await page.goto('https://old.reddit.com/r/test/comments/s2/a_title/');
      await page.waitForSelector('.ember-top-card');
      await page.goto('https://old.reddit.com/search?q=cats');
      await page.waitForSelector('.ember-card');
      await wait(page, 200);
      check('...and once one has, it looks read there', (await readNow(page)).join() === 't3_s2', await readNow(page));
      await context.close();
    }

    // ---- the app's list can also arrive after ember.js has started (its script is put back last after a change)
    for (const [where, extra] of [['on a fast page', {}], ["on Reddit's own page", { noShell: /^\/r\/test/, noShellHtml: feed(MIX()), set: { off: ['feed'] } }]]) {
      const world = Object.assign({ feedHtml: () => feed(MIX()), first: 'delete window.__emberRead;' }, extra);
      const { context, page } = await start(browser, world, '/r/test/');
      await outside(context);
      await page.waitForSelector('.ember-card');
      await card(page, 'a1').locator('.ember-thumb').tap();
      await context.addInitScript('if (window.top === window.self && window.__appList && window.__ember) window.__ember.setRead(window.__appList().join(" "));');
      await page.reload();
      await page.waitForSelector('.ember-card');
      await wait(page, 300);
      const [read, unread] = [await readNow(page), await flashed(page)];
      check('a list that arrives just after ember.js, ' + where + ': read from the first moment', read.join() === 't3_a1,t3_a2' && !unread.some((id) => /t3_a[12]$/.test(id)) && unread.length > 5, [read, unread]);
      await context.close();
    }

    // ---- what does not count, and what does
    {
      const world = { feedHtml: () => feed(MIX()), set: {} };
      const { context, page } = await start(browser, world, '/r/test/');
      await outside(context);
      await page.waitForSelector('.ember-card');
      await page.evaluate(() => { navigator.share = undefined; });
      await card(page, 'a1').locator('.ember-arrow.up').tap();
      await card(page, 'a1').locator('.ember-save').tap();
      await card(page, 'a3').locator('.ember-share').tap();
      await page.evaluate(() => window.scrollTo(0, 2000));
      await wait(page, 300);
      check('voting, saving, sharing and scrolling past do not count', (await readNow(page)).length === 0 && (await notes(page, 'opened')).length === 0, await notes(page, 'opened'));
      await context.close();
    }
    {
      // Links inside what people wrote.
      const body = '<div class="md"><p>See <a href="https://www.example.com/news/story/?utm_source=x">this</a>, <a href="/r/pics/">r/pics</a> and <a href="/r/test/comments/e2/a_title/">that post</a> and <a href="https://www.reddit.com/gallery/e1">that gallery</a>.</p></div>';
      const world = { feedHtml: () => feed(MIX()), postBody: body, set: {} };
      const { context, page } = await start(browser, world, '/r/test/');
      await outside(context);
      await page.waitForSelector('.ember-card');
      await card(page, 'a3').locator('.ember-title').tap();
      await page.waitForSelector('.ember-post .ember-body a');
      await page.locator('.ember-post .ember-body a').nth(0).tap();
      await wait(page, 200);
      await page.locator('.ember-post .ember-body a').nth(3).tap();        // (new Reddit's, where nothing notes it)
      await wait(page, 200);
      await page.locator('.ember-post .ember-body a').nth(2).tap();
      await page.waitForFunction(() => document.querySelectorAll('.ember-post').length === 2);
      await page.goBack();
      await page.waitForFunction(() => document.querySelectorAll('.ember-post').length === 1);
      await back(page);
      check('an article, a gallery or a post opened from a link in a text counts as opened', (await readNow(page)).join() === 't3_a3,t3_c1,t3_c2,t3_e1,t3_e2,t3_e3', await readNow(page));
      await context.close();
    }
    {
      // One conversation: a post that links to that very comment is of the same thing; one that links to the post is too.
      const THREAD = '/r/other/comments/p1/title_1/';
      const world = { feedHtml: () => feed([post('m1', { url: 'https://www.reddit.com' + THREAD + 'c2/?context=3', domain: 'reddit.com' }), post('m2', { url: 'https://www.reddit.com' + THREAD + 'c3/', domain: 'reddit.com' }), post('m3', { url: 'https://www.reddit.com' + THREAD, domain: 'reddit.com' })]) };
      const { context, page } = await start(browser, world, '/r/test/');
      await page.waitForSelector('.ember-card');
      await page.goto('https://old.reddit.com' + THREAD + 'c2/?context=3');
      await page.waitForSelector('.ember-post .ember-c');
      await page.goto('https://old.reddit.com/r/test/');
      await page.waitForSelector('.ember-card');
      await wait(page, 200);
      check('opening one conversation marks links to that comment and to its post, not to another comment', (await readNow(page)).join() === 't3_m1,t3_m3', await readNow(page));
      await context.close();
    }

    // ---- another account
    {
      const world = { feedHtml: () => feed(MIX()) };
      const { context, page } = await start(browser, world, '/r/test/');
      await outside(context);
      await page.waitForSelector('.ember-card');
      await card(page, 'a1').locator('.ember-thumb').tap();
      await page.evaluate(() => localStorage.setItem('test-account', 'other'));
      await page.reload();
      await page.waitForSelector('.ember-card');
      await wait(page, 300);
      check("another account does not see the first one's read marks", (await readNow(page)).length === 0, await readNow(page));
      await card(page, 'b1').locator('.ember-thumb').tap();
      await page.evaluate(() => localStorage.setItem('test-account', 'me'));
      await page.reload();
      await page.waitForSelector('.ember-card');
      await wait(page, 300);
      check('...and the first has its own again, without the other\'s', (await readNow(page)).join() === 't3_a1,t3_a2', await readNow(page));
      await context.close();
    }

    // ---- a page sample says nothing about what you have opened
    {
      const world = { set: { off: ['feed'], me: 'me' }, noShell: /^\/r\/test/, noShellHtml: feed(MIX()) };
      const { context, page } = await start(browser, world, '/r/test/');
      await outside(context);
      await page.waitForSelector('.ember-card');
      await card(page, 'a1').locator('.ember-thumb').tap();
      const plain = await page.evaluate(() => document.querySelectorAll('.ember-read').length);
      const marks = await page.evaluate(() => window.__appList());
      const sample = JSON.stringify(await page.evaluate(() => window.__ember.sampleAsk()));
      check("a sample of Reddit's own page: the page is there, the read marks are not", plain === 2 && sample.length > 5000 && /ember-card/.test(sample) && !/ember-read\b/.test(sample) && marks.length > 0 && !marks.some((m) => sample.includes(m)), [plain, sample.length, (/.{30}ember-read\b.{10}/.exec(sample) || [])[0]]);
      check('...and the page itself still shows them', (await readNow(page)).join() === 't3_a1,t3_a2', await readNow(page));
      await context.close();
      const fast = await start(browser, { feedHtml: () => feed(MIX()) }, '/r/test/');
      await outside(fast.context);
      await fast.page.waitForSelector('.ember-card');
      await card(fast.page, 'a1').locator('.ember-thumb').tap();
      const second = JSON.stringify(await fast.page.evaluate(() => window.__ember.sampleAsk()));
      const theirs = await fast.page.evaluate(() => window.__appList());
      check('...nor in a sample of a fast page', second.length > 5000 && !/ember-read\b/.test(second) && !theirs.some((m) => second.includes(m)));
      await fast.context.close();
    }

    // ---- a long list, and a long feed
    {
      const many = Array.from({ length: 5000 }, (_, i) => (i * 7919 + 1).toString(36) + '-' + (i * 104729 + 5).toString(36)).join(' ');
      const world = { feedHtml: () => feed(Array.from({ length: 300 }, (_, i) => post('l' + i, { url: 'https://example.com/long/' + i }))), first: `Object.defineProperty(window, '__emberRead', { value: ${JSON.stringify(many)}, configurable: true });` };
      const { context, page } = await start(browser, world, '/r/test/');
      await outside(context);
      await page.waitForSelector('[data-fullname="t3_l299"].ember-card');
      const took = await page.evaluate((many) => { const at = performance.now(); for (let i = 0; i < 10; i++) window.__ember.setRead(many); return (performance.now() - at) / 10; }, many);
      const one = await page.evaluate(() => { const at = performance.now(); for (let i = 0; i < 20; i++) window.__ember.addRead('1-' + (i + 1)); return (performance.now() - at) / 20; });
      console.log(`      a list of 5,000 marks handed to a feed of 300 posts: ${took.toFixed(1)} ms; one thing opened: ${one.toFixed(2)} ms`);
      check('a list of 5,000 marks on a feed of 300 posts takes next to no time', took < 60 && one < 8, [took, one]);
      await context.close();
    }
  };

  // ----------------------------------------------------------- changesnote
  tests.changesnote = async (browser) => {
    const used = 'try { if (!localStorage.getItem("ember-me")) localStorage.setItem("ember-me", "someone"); } catch (e) {}\n';
    const look = (page) => page.evaluate(() => {
      const box = (n) => { const r = n.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, height: r.height }; };
      const note = document.getElementById('ember-news'), button = note && note.querySelector('button');
      return note && {
        note: box(note), button: button && box(button), words: box(note.querySelector('.ember-news-words')),
        name: button && button.textContent, ink: button && getComputedStyle(button).color, paper: getComputedStyle(note).backgroundColor,
        cut: note.scrollWidth > note.clientWidth + 1, wide: innerWidth, tall: innerHeight
      };
    });

    // ---- a tap on it
    {
      const world = { before: used };
      const { context, page } = await open(browser, theme, world, '/r/test/');
      let asked = 0;
      await page.waitForSelector('#ember-news.ember-show');
      await wait(page, 500);
      const now = await look(page);
      check('the note after an update has a button to the whole list', now.name === 'See every version', now);
      check('...a finger high, under the words, inside the note', now.button.height >= 44 && now.button.top >= now.words.bottom - 1 && now.button.left >= now.note.left && now.button.right <= now.note.right + 1 && now.button.bottom <= now.note.bottom + 1, now);
      page.on('request', () => { asked++; });
      const at = page.url();
      await page.locator('#ember-news .ember-news-all').tap();
      check('a tap asks the app for the list, once', (await notes(page, 'news')).length === 1, await notes(page, 'news'));
      await wait(page, 500);
      check('...puts the note away', await page.locator('#ember-news').count() === 0);
      check('...and loads and opens nothing', asked === 0 && page.url() === at && await page.locator('.ember-post-over').count() === 0, [asked, page.url()]);
      await context.close();
    }

    // ---- a tap on the words only puts the note away, as before
    {
      const { context, page } = await open(browser, theme, { before: used }, '/r/test/');
      await page.waitForSelector('#ember-news.ember-show');
      await page.locator('#ember-news .ember-news-words').tap();
      await wait(page, 500);
      check('a tap on the words puts the note away and asks for nothing', await page.locator('#ember-news').count() === 0 && (await notes(page, 'news')).length === 0);
      await context.close();
    }

    // ---- nobody to ask: no button that would do nothing
    {
      const deaf = used + 'Object.defineProperty(window, "EmberNative", { get: function () { return undefined; }, set: function () {} });';
      const { context, page } = await open(browser, theme, { before: deaf }, '/r/test/');
      await page.waitForSelector('#ember-news.ember-show');
      const now = await look(page);
      check('where the app cannot hear the page, the note has no button', now.button === null && now.words.height > 0, now);
      await context.close();
    }

    // ---- in every theme, both layouts, and with the phone's text at twice its size
    const light = (rgb) => { const [r, g, b] = rgb.match(/\d+/g).map((n) => { const c = n / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const poor = [], misfits = [];
    for (const [i, each] of themes.entries()) {
      const big = i % 2 === 1;
      const { context, page } = await open(browser, each, { before: used, set: { layout: i % 4 < 2 ? 'cards' : 'compact' } }, '/r/test/');
      await page.waitForSelector('#ember-news.ember-show');
      // (Ember's pages keep to their own text size, whatever the phone's is. Should that ever change, the note is ready.)
      if (big) {
        await page.evaluate(() => {
          const all = [...document.querySelectorAll('#ember-news, #ember-news *')];
          const sizes = all.map((n) => parseFloat(getComputedStyle(n).fontSize));
          all.forEach((n, i) => n.style.setProperty('font-size', sizes[i] * 2 + 'px', 'important'));
        });
      }
      await wait(page, 350);
      const now = await look(page);
      if (contrast(now.ink, now.paper) < 4.5) poor.push([each.name, contrast(now.ink, now.paper).toFixed(2)]);
      if (now.cut || now.note.left < 0 || now.note.right > now.wide || now.note.top < 0 || now.note.bottom > now.tall || now.button.height < 44 || now.button.top < now.words.bottom - 1) misfits.push([each.name, big, now]);
      if (SHOTS && i < 4) await page.screenshot({ path: SHOTS + '/changesnote-' + i + '.png' });
      await context.close();
    }
    check('the button is easy to read in every theme', themes.length > 15 && poor.length === 0, poor);
    check('the note fits the screen in Cards and Compact, also with text at twice its size', misfits.length === 0, misfits[0]);
  };

  return tests;
};

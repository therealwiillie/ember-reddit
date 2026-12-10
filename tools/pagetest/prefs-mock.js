// A stand-in for Reddit's own preferences pages (old.reddit.com/prefs/ and the tabs
// beside it), for testing what ember.js and ember.css make of them.
//
// The markup follows the templates of Reddit's open-source code (prefoptions.html,
// prefapps.html, preffeeds.html, userlisting.html, prefupdate.html,
// prefdeactivate.html): the same elements, classes, names and order. The stylesheet
// further down is a rough copy, written from memory, of what Reddit's desktop
// stylesheet does to these pages: a wide two-column table, boxes of a fixed width,
// floats, and colours of its own. It is there so that a page left alone really is a
// desktop page; a test that passes against tidy markup proves nothing.
//
// What a test may set on `world`:
//   world.prefs        the saved preferences (filled with defaults when missing)
//   world.saveAnswer   what POST /post/options does: 'fail' (no connection), a status
//                      number such as 500, or nothing (save, then redirect to /prefs/?done=true);
//                      or a function that is given the request and returns one of those
//   world.saveDelay    how long Reddit takes over a save, in milliseconds
//   world.extraRows    more rows for the table of the options page, as HTML (for trying
//                      markup that Reddit does not have today)
//   world.saves        every body posted to /post/options, as an object
//   world.doneStyle    how Reddit says "saved" after the redirect: nothing set = "done" in
//                      the address and a line on the page (what Reddit's code does);
//                      'line' = only the line, shown once; 'silent' = neither
//
// There are two ways in. mock.js hands every request for these addresses to
// answer(); a test that needs Reddit's redirect after a save to be a real one calls
// attach(page, world) as well (see both, at the end of this file).

const TABS = [
  ['', 'options'], ['apps', 'apps'], ['feeds', 'RSS feeds'], ['friends', 'friends'],
  ['blocked', 'blocked'], ['update', 'password/email'], ['deactivate', 'delete']
];

const DEFAULTS = {
  lang: 'en', newwindow: false, media: 'subreddit', media_preview: 'subreddit', no_profanity: false,
  organic: true, show_trending: true, clickgadget: true, compress: false, domain_details: false,
  hide_ups: false, hide_downs: false, numsites: '25', min_link_score: '-4',
  default_comment_sort: 'confidence', ignore_suggested_sort: false, highlight_controversial: false,
  min_comment_score: '-4', num_comments: '200',
  threaded_messages: true, collapse_read_messages: false, mark_messages_read: true, monitor_mentions: true,
  email_messages: false, threaded_modmail: false,
  show_stylesheets: true, show_flair: true, show_link_flair: true, legacy_search: false,
  over_18: false, label_nsfw: true, private_feeds: true,
  public_votes: false, research: false, hide_from_robots: false, beta: false,
  hide_ads: false, store_visits: false, highlight_new_comments: true, show_gold_expiration: false, creddit_autorenew: false
};

// name -> is it a tick box (true) or a value (false)
const TICKS = Object.keys(DEFAULTS).filter((name) => typeof DEFAULTS[name] === 'boolean');

const LANGS = [
  ['en', 'English [en]'], ['af', 'Afrikaans [af]'], ['ar', 'العربية [ar] (*)'], ['be', 'Беларуская мова [be] (*)'],
  ['bg', 'български език [bg]'], ['bn-IN', 'বাংলা [bn-IN] (*)'], ['ca', 'català [ca]'], ['cs', 'česky [cs]'],
  ['cy', 'Cymraeg [cy] (*)'], ['da', 'dansk [da]'], ['de', 'Deutsch [de]'], ['el', 'Ελληνικά [el]'],
  ['en-au', 'English (Australia) [en-au]'], ['en-ca', 'English (Canadian) [en-ca]'], ['en-gb', 'English (Great Britain) [en-gb]'],
  ['en-us', 'English [en-us]'], ['eo', 'Esperanto [eo] (*)'], ['es', 'español [es]'], ['es-ar', 'español (Argentina) [es-ar]'],
  ['et', 'eesti keel [et] (*)'], ['eu', 'Euskara [eu]'], ['fa', 'فارسی [fa] (*)'], ['fi', 'suomi [fi]'], ['fr', 'français [fr]'],
  ['gd', 'Gàidhlig [gd]'], ['he', 'עברית [he] (*)'], ['hi', 'मानक हिन्दी [hi] (*)'], ['hr', 'hrvatski [hr]'], ['hu', 'Magyar [hu]'],
  ['hy', 'Հայերեն լեզու [hy]'], ['id', 'Bahasa Indonesia [id] (*)'], ['is', 'íslenska [is]'], ['it', 'italiano (Italy) [it]'],
  ['ja', '日本語 [ja]'], ['kn-IN', 'ಕನ್ನಡ [kn-IN] (*)'], ['ko', '한국어 [ko]'], ['la', 'Latin [la] (*)'], ['leet', '1337 [leet]'],
  ['lol', 'LOL [lol]'], ['lt', 'lietuvių kalba [lt] (*)'], ['lv', 'latviešu valoda [lv]'], ['nl', 'Nederlands [nl]'],
  ['nn', 'Nynorsk [nn]'], ['no', 'Norsk [no]'], ['pir', 'Arrrrrrrr! [pir]'], ['pl', 'polski [pl]'], ['pt', 'português [pt] (*)'],
  ['pt-pt', 'português (Portugal) [pt-pt]'], ['pt_BR', 'português brasileiro [pt_BR]'], ['ro', 'română [ro]'], ['ru', 'русский [ru]'],
  ['sk', 'slovenčina [sk]'], ['sl', 'slovenščina [sl] (*)'], ['sr', 'српски језик [sr]'], ['sr-la', 'Srpski [sr-la]'],
  ['sv', 'Svenska [sv]'], ['ta', 'தமிழ் [ta] (*)'], ['th', 'ภาษาไทย [th]'], ['tr', 'Türkçe [tr]'], ['uk', 'українська мова [uk]'],
  ['vi', 'Tiếng Việt [vi]'], ['zh', '中文 [zh]']
];

const SORTS = [
  ['confidence', 'best (recommended)'], ['top', 'top'], ['new', 'new'], ['controversial', 'controversial'],
  ['old', 'old'], ['random', 'random'], ['qa', 'q&a'], ['live', 'live (beta)']
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ------------------------------------------------------------ Reddit's look

const DESKTOP_CSS = `
body { margin: 0; background: #fff; color: #222; font: normal x-small verdana, arial, helvetica, sans-serif; min-width: 800px; }
a { color: #369; text-decoration: none; }
h1, h2, h3, h4, h5, h6 { margin: 0; }
#header { position: relative; background: #cee3f8; border-bottom: 1px solid #5f99cf; height: 45px; }
#header-bottom-left { position: absolute; bottom: 0; left: 5px; }
#header-bottom-right { position: absolute; right: 0; bottom: 0; background: #eff7ff; padding: 4px; }
.pagename { font-weight: bold; font-variant: small-caps; font-size: 1.2em; margin-right: 1ex; }
.tabmenu { list-style: none; display: inline; margin: 0; padding: 0; }
.tabmenu li { display: inline; font-weight: bold; margin: 0 3px; }
.tabmenu li a { padding: 2px 6px 0 6px; background: #eff7ff; }
.tabmenu li.selected a { color: orangered; background: #fff; border: 1px solid #5f99cf; border-bottom: 1px solid #fff; }
.side { float: right; width: 300px; margin: 7px 5px 0 5px; background: #fff; }
.content { margin: 7px 5px 0 5px; }
.infobar { background: #f6e69f; border: 1px solid orange; margin: 5px 305px 5px 0; padding: 5px 10px; }
.content h1 { margin: 10px 0; font-size: 18px; font-weight: normal; color: #222; }
.spacer { margin-bottom: 7px; }
.green { color: green; }
.gray { color: gray; }
.little { font-size: smaller; }
.error { color: red; font-size: small; margin: 5px; }
.status { margin-left: 5px; color: red; font-size: small; }
label.disabled { color: gray; }
input.nomargin { margin: 0; }
.nowrap { white-space: nowrap; }
.nopadding { padding: 0; }
.leftpad { padding-left: 10px; }

.pretty-form { font-size: larger; vertical-align: top; }
.pretty-form.short-text input[type="text"], .pretty-form.short-text textarea, .pretty-form.short-text input[type="password"] { width: 15em; }
.pretty-form.medium-text input[type="text"], .pretty-form.medium-text textarea { width: 25em; }
.pretty-form input[type="text"], .pretty-form textarea, .pretty-form input[type="password"], .pretty-form input[type="number"] { padding: 3px; margin: 2px 10px 5px 0; border: 1px solid #a5a5a5; background: #fff; color: #000; }
.pretty-form button { padding: 0 1px; }
.btn { border: 1px solid #c4dbf1; background: linear-gradient(#f7fbff, #e1eefb); color: #369; font-weight: bold; text-transform: uppercase; padding: 2px 8px; border-radius: 3px; }

table.preftable { border-collapse: collapse; width: 900px; }
.preftable th { padding: 10px; font-weight: bold; vertical-align: top; text-align: right; white-space: nowrap; width: 180px; color: #222; }
.preftable td.prefright { padding: 10px; white-space: nowrap; }
.preftable p { margin: 0 0 3px 0; }
.preftable h6 { font-size: 1.1em; margin-bottom: 3px; }
.preftable input.number { width: 3em; }
.details { font-size: x-small; color: gray; white-space: normal; }
.gold-accent { background: #fffdd7; color: #9a7d2e; }
.gold-accent th { color: #9a7d2e; }

.roundfield { background: #cee3f8; padding: 5px 10px 10px 10px; border-radius: 4px; width: 518px; margin-top: 10px; }
.roundfield .title { font-weight: bold; color: #222; font-size: large; }
.roundfield input[type="text"], .roundfield input[type="password"], .roundfield input[type="number"], .roundfield textarea { font-size: 100%; width: 492px; padding: 3px; border: 1px solid gray; background: #fff; color: #000; }
.roundfield textarea { height: 100px; }
.roundfield.credentials label { display: block; font-weight: bold; margin-top: 5px; }
.rounded { border-radius: 4px; }
.white-field { background: #fff; border: 1px solid #a5a5a5; padding: 8px; }
.help { cursor: help; color: #369; }
.hover-bubble { display: none; position: absolute; width: 320px; background: #fff; border: 1px solid #c7c7c7; padding: 10px; z-index: 10; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3); }
label:hover + .hover-bubble, .help-hoverable:hover .hover-bubble { display: block; }

.instructions { font-size: larger; width: 700px; }
.instructions h1 { font-weight: bold; }
.instructions .md p { margin: 5px 0; }
.instructions .preftable { margin-top: 15px; width: 700px; }
.feedlink { display: inline-block; padding: 1px 6px 1px 20px; margin: 2px 5px 2px 0; font-weight: bold; font-size: x-small; color: #fff; border: 1px solid #ff4500; border-radius: 3px; background: #ff4500; }
.feedlink.json-link { background: #4b83c0; border-color: #4b83c0; }

.usertable { margin: 10px 310px 10px 10px; }
.usertable h1 { font-size: larger; font-weight: bold; }
.usertable table { margin: 5px 10px 0 5px; width: 100%; }
.usertable td { white-space: nowrap; padding: 2px 10px 2px 0; }
.usertable .user { display: inline-block; width: 250px; white-space: nowrap; overflow: hidden; }
.friend-add input[type="text"] { margin-right: 5px; }
.rel-note input[type="text"] { width: 250px; margin-right: 0; }
.rel-note button { display: none; }
.rel-note.edited button { display: inline-block; }
form.toggle { display: inline; }
.toggle .option { display: none; }
.toggle .option.active { display: inline; }
.toggle .option.error { color: red; }

.authorized-app, .developed-app { position: relative; width: 640px; min-height: 72px; margin: 10px 0; padding: 10px; border: 1px solid #c7c7c7; background: #f7f7f7; list-style: none; }
#developed-apps ul { margin: 0; padding: 0; }
.app-icon { float: left; width: 80px; margin-right: 10px; text-align: center; }
.app-icon img { width: 72px; height: 72px; background: #ddd; }
.app-details { float: left; width: 400px; }
.app-details h2 { font-size: 16px; font-weight: bold; color: #222; }
.app-details h3 { font-size: 12px; font-weight: normal; color: gray; }
.app-description { clear: left; padding-top: 10px; color: #444; }
.app-developers { color: gray; margin: 5px 0; }
.app-permissions ul { margin: 5px 0; padding: 0 0 0 15px; color: #444; }
.app-scope { color: gray; margin-left: 5px; }
.revoke-app-button { position: absolute; top: 10px; right: 10px; }
.edit-app-button { position: absolute; top: 10px; right: 10px; }
.edit-app-button.collapsed { display: none; }
.edit-app { clear: left; padding-top: 10px; }
.edit-app.collapsed { display: none; }
.edit-app-form { margin: 10px 0; }
.edit-app-form .preftable { width: 620px; }
.edit-app-form .preftable th { width: 100px; }
.ajax-upload-form iframe { display: none; }
#create-app { display: none; }
#create-app-button { padding: 3px 10px; }
`;

// What Reddit's own scripts do on these pages, as far as the tests need it: the
// "are you sure? yes / no" buttons, the forms that are sent without leaving the page
// and write their answer into a line beside the button, and the two things on the
// apps page that open when tapped.
const PAGE_SCRIPT = `
function toggle(link) {
  var form = link; while (form && form.tagName !== 'FORM') form = form.parentNode;
  var options = form.querySelectorAll('.option');
  for (var i = 0; i < options.length; i++) options[i].classList.toggle('active');
  return false;
}
function change_state(link, op) {
  var form = link; while (form && form.tagName !== 'FORM') form = form.parentNode;
  var executed = form.querySelector('input[name="executed"]').value;
  window.__changed = (window.__changed || []).concat([op]);
  form.textContent = executed;
  var row = form; while (row && row.tagName !== 'TR') row = row.parentNode;
  if (row && /friend|enemy/.test(op)) setTimeout(function () { row.parentNode.removeChild(row); }, 150);
  return false;
}
function post_form(form, where, status) {
  var line = form.querySelector('.status');
  var errors = form.querySelectorAll('.error:not(.status)');
  for (var i = 0; i < errors.length; i++) { errors[i].style.display = 'none'; errors[i].textContent = ''; }
  if (line) line.textContent = status ? status() : 'submitting…';
  function fail(code, field, words) {
    var span = form.querySelector('.error.' + code + '.field-' + field) || form.querySelector('.error.' + code);
    if (span) { span.textContent = words; span.style.display = ''; }
    if (line) line.textContent = '';
  }
  function value(name) { var input = form.querySelector('[name="' + name + '"]'); return input ? input.value : ''; }
  setTimeout(function () {
    if (where === 'update_email' || where === 'update_password') {
      if (!value('curpass')) return fail('WRONG_PASSWORD', 'curpass', 'invalid password');
      if (where === 'update_password' && value('newpass') !== value('verpass')) return fail('BAD_PASSWORD_MATCH', 'verpass', 'passwords do not match');
      if (line) line.textContent = where === 'update_email' ? 'your email has been updated' : 'your password has been updated';
      var boxes = form.querySelectorAll('input[type="password"]');
      for (var i = 0; i < boxes.length; i++) boxes[i].value = '';
    } else if (where === 'friend') {
      if (!value('name')) return fail('NO_USER', 'name', 'please enter a username');
      if (value('name') === 'nobody') return fail('USER_DOESNT_EXIST', 'name', "that user doesn't exist");
      var table = document.querySelector('.usertable table');
      var row = table.insertRow(-1);
      row.innerHTML = '<td><span class="user"><a href="/user/' + value('name') + '/">' + value('name') + '</a>&nbsp;(<b>1</b>)</span>&nbsp;</td><td></td>';
      form.querySelector('[name="name"]').value = '';
      if (line) line.textContent = '';
    } else if (where === 'deactivate_user') {
      if (!value('user')) return fail('NOT_USER', 'user', 'invalid user');
      if (!form.querySelector('[name="confirm"]').checked) return fail('CONFIRM', 'confirm', 'please confirm the form');
      window.__deactivated = true;
    } else if (where === 'updateapp') {
      if (!value('name')) return fail('NO_TEXT', 'name', 'we need something here');
      if (line) line.textContent = form.id === 'create-app' ? 'application created' : 'application updated';
    } else if (line) {
      line.textContent = '';
    }
  }, 60);
  return false;
}
document.addEventListener('click', function (event) {
  var target = event.target;
  if (target.id === 'create-app-button') {
    target.style.display = 'none';
    document.getElementById('create-app').style.display = 'block';
  } else if (target.classList && target.classList.contains('edit-app-button')) {
    var app = target; while (app && !app.classList.contains('developed-app')) app = app.parentNode;
    app.classList.remove('collapsed');
    target.classList.add('collapsed');
    app.querySelector('.edit-app').classList.remove('collapsed');
  }
});
`;

// ---------------------------------------------------------------- the page

function page(tab, inner) {
  const tabs = TABS.map(([path, name]) =>
    `<li ${path === tab ? 'class="selected"' : ''}><a href="https://old.reddit.com/prefs/${path ? path + '/' : ''}" class="choice">${name}</a></li>`).join('');
  return `<!doctype html><html xmlns="http://www.w3.org/1999/xhtml" lang="en" xml:lang="en"><head><title>preferences</title>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>${DESKTOP_CSS}</style>
<script>window.r = { config: { modhash: "hash123", logged: "me" } };</script></head>
<body class="loggedin prefs-page">
<div id="header" role="banner"><a tabindex="1" href="#content" id="jumpToContent">jump to content</a>
<div id="sr-header-area"><div class="width-clip"><div class="sr-list"><ul class="flat-list sr-bar hover"><li><a href="https://old.reddit.com/r/all" class="choice">all</a></li></ul></div></div></div>
<div id="header-bottom-left"><a href="/" id="header-img" class="default-header" title="">reddit.com</a>&nbsp;<span class="pagename selected">preferences</span><ul class="tabmenu ">${tabs}</ul></div>
<div id="header-bottom-right"><span class="user"><a href="https://old.reddit.com/user/me/">me</a>&nbsp;(<span class="userkarma" title="post karma">1</span>)</span><span class="separator">|</span><a title="no new mail" href="https://old.reddit.com/message/inbox/" class="nohavemail" id="mail">messages</a><span class="separator">|</span><ul class="flat-list hover"><li><a href="https://old.reddit.com/prefs/" class="pref-lang choice">preferences</a></li></ul><span class="separator">|</span><form method="post" action="https://old.reddit.com/logout" class="logout hover"><input type="hidden" name="uh" value="hash123"/><input type="hidden" name="top" value="off"/><a href="javascript:void(0)" onclick="return false">logout</a></form></div></div>
<div class="side"><div class="spacer"><form action="https://old.reddit.com/search" id="search" role="search"><input type="text" name="q" placeholder="search" tabindex="20"/><input type="submit" value="" tabindex="22"/></form></div><div class="spacer"><div class="sidebox submit submit-link"><div class="morelink"><a href="https://old.reddit.com/submit" class="login-required" target="_top">Submit a new link</a><div class="nub"></div></div></div></div></div>
<a name="content"></a>
<div class="content" role="main">
${inner}
</div>
<div class="footer-parent"><div by-zero="true" class="footer rounded"><div class="col"><ul class="flat-list hover"><li class="flat-vert title">about</li><li><a href="https://www.reddit.com/blog/" class="choice">blog</a></li></ul></div></div><p class="bottommenu">Use of this site constitutes acceptance of our User Agreement and Privacy Policy.</p></div>
<script>${PAGE_SCRIPT}</script>
</body></html>`;
}

// -------------------------------------------------------------- /prefs/

function optionsPage(world, done) {
  const p = world.prefs;
  const checkbox = (text, name, disabled, disabledText) =>
    `<input name="${name}" id="${name}" type="checkbox" ${p[name] ? 'checked="checked"' : ''} ${disabled ? 'disabled="disabled"' : ''} />
    <label class="${disabled ? 'disabled' : ''}" for="${name}">
      ${text}
    </label>${disabled && disabledText ? `\n &#32;<span class="details">${disabledText}</span>` : ''}`;
  const radio = (group, val, label) =>
    `<input id="${group}_${val}" class="nomargin" type="radio"  value="${val}" name="${group}" ${p[group] === val ? "checked='checked'" : ''} />
  <label for="${group}_${val}">${label}</label>
  <br/>`;
  const number = (name) => `<input type="text" class="number" size="4" maxlength="4" name="${name}" value="${esc(p[name])}">`;
  const select = (name, options, id) =>
    `<select ${id ? `id="${id}" ` : ''}name="${name}">${options.map(([value, text]) =>
      `<option ${String(p[name]) === String(value) ? "selected='selected'" : ''}${text === null ? '' : ` value="${esc(value)}"`}>${esc(text === null ? value : text)}</option>`).join('')}</select>`;

  return page('', `${done ? '<p class="green">your preferences have been updated</p>' : ''}
<form action="/post/options" method="post" class="pretty-form short-text">
  <input type="hidden" name="uh" value="hash123" />
<table class="content preftable">
  <tr>
    <th>interface language</th>
    <td class="prefright">
      ${select('lang', LANGS, 'lang')}
      &#32;<span class="details hover">(*) incomplete
      &#32;<a href="https://www.reddit.com/r/i18n/wiki/getting_started">volunteer to translate</a></span>
    </td>
  </tr>
  <tr>
    <th>clicking options</th>
    <td class="prefright">
      ${checkbox('open links in a new window', 'newwindow')}
    </td>
  </tr>
  <tr class="preferences-media">
    <th>media</th>
    <td class="prefright">
      <h6>thumbnails</h6>
      ${radio('media', 'on', 'show thumbnails next to links')}
      ${radio('media', 'off', "don't show thumbnails next to links")}
      ${radio('media', 'subreddit', "show thumbnails based on that subreddit's media preferences")}
      <br>

      <h6>media previews</h6>
      ${radio('media_preview', 'on', 'auto-expand media previews')}
      ${radio('media_preview', 'off', "don't auto-expand media previews on comments pages")}
      ${radio('media_preview', 'subreddit', "expand media previews based on that subreddit's media preferences")}
      <br>

      <h6>NSFW content</h6>
      ${checkbox('hide images for NSFW/18+ content ', 'no_profanity', !p.over_18, '(requires over 18)')}
      &#32;
      <span class="details">
        (Don't show thumbnails or media previews for anything labeled NSFW)
      </span>
    </td>
  </tr>
  <tr>
    <th>link options</th>
    <td class="prefright">
      <p>
        ${checkbox('show the spotlight box on the front page', 'organic')}
        &#32;
        <span class="details">
          (it shows new and promoted links, and gives you a say in what's spam and what isn't.)
        </span>
      </p>
      <p>
        ${checkbox('show trending subreddits on the front page', 'show_trending')}
        &#32;
        <span class="details">
          (a list of popular and notable subreddits to check out)
        </span>
      </p>

      <p>${checkbox("show me links I've recently viewed", 'clickgadget')}</p>
      <p>${checkbox('compress the link display', 'compress')}</p>
      <p>${checkbox('show additional details in the domain text when available', 'domain_details')}
        &#32;
        <span class="details">
          (such as the source subreddit or the content author's url/name)
        </span>
      </p>
      <p>${checkbox("don't show me submissions after I've upvoted them", 'hide_ups')}
         &#32;
         <span class="details">(except my own)</span>
      </p>
      <p>${checkbox("don't show me submissions after I've downvoted them", 'hide_downs')}
         &#32;
         <span class="details">(except my own)</span>
      </p>
      <p>
        display ${select('numsites', [[10, null], [25, null], [50, null], [100, null]])} links at once
      </p>
      <p>
      don't show me submissions with a score less than ${number('min_link_score')}
      &#32;<span class="details">(leave blank to show all submissions)</span>
      </p>
    </td>
  </tr>
  <tr>
    <th>comment options</th>
    <td class="prefright">
    <p>
      sort comments by ${select('default_comment_sort', SORTS)}
    </p>
    <p>
    ${checkbox('ignore suggested sorts', 'ignore_suggested_sort')}
    &#32;<span class="details">(suggested sorts may be set by community moderators for specific threads or subreddits, like Q&amp;As)</span>
    </p>
    <p>
    ${checkbox('show a dagger (†) on comments voted controversial', 'highlight_controversial')}
    &#32;<span class="details">(a controversial comment is one that's been both upvoted and downvoted significantly)</span>
    </p>
    <p>
      don't show me comments with a score less than ${number('min_comment_score')}
      &#32;<span class="details">(leave blank to show all comments)</span>
    </p>
    <p>
    display ${number('num_comments')} comments by default
    &#32;
    <span class="details">
      (1 - 500);
      &#32;
      the smaller the number, the faster your comments pages will load
    </span>
    </td>
  </tr>
  <tr>
    <th>messaging options</th>
    <td class="prefright">
      ${checkbox('show message conversations in the inbox', 'threaded_messages')}
      &#32;<span class="details">
        (only applies when you go to the 'messages' panel)
      </span>
      <br/>
      ${p.threaded_messages ? `${checkbox("collapse messages after I've read them", 'collapse_read_messages')}
        &#32;<span class="details">
          (otherwise, you'll have to collapse them yourself)
        </span>
        <br/>` : ''}
      ${checkbox('mark messages as read when I open my inbox', 'mark_messages_read')}
      &#32;<span class="details">
        (otherwise, they will be marked as read when you click them)
      </span>
      <br>
      ${checkbox('notify me when people say my username', 'monitor_mentions')}
      <br>
      ${checkbox('send messages as emails', 'email_messages', true, 'requires a verified email')}
      <br>
      ${checkbox('enable threaded modmail display', 'threaded_modmail')}
    </td>
  </tr>
  <tr>
    <th>display options</th>
    <td class="prefright">
      ${checkbox('allow subreddits to show me custom themes', 'show_stylesheets')}
      <br/>
      ${checkbox('show user flair', 'show_flair')}
      <br/>
      ${checkbox('show link flair', 'show_link_flair')}
      <br>
      ${checkbox('show legacy search page', 'legacy_search')}
    </td>
  </tr>
  <tr>
    <th>content options</th>
    <td class="prefright">
      ${checkbox('I am over eighteen years old and willing to view adult content', 'over_18')}
      &#32;<span class="details">(required to view some subreddits)</span>
      <br/>
        ${checkbox('label posts that are not safe for work (NSFW)', 'label_nsfw', p.no_profanity, "(requires not 'safer for work' mode)")}
      <br/>
        ${checkbox('enable private RSS feeds', 'private_feeds')}
       &#32;<span class="details">
        (available from the 'RSS feed' tab in prefs)</span>
    </td>
  <tr>
    <th>privacy options</th>
    <td class="prefright">
      ${checkbox('make my votes public', 'public_votes')}
      &#32;
      <span class="details">
        (let everyone see &#32;<a href="/user/me/upvoted">/user/me/upvoted</a>&#32; and &#32;<a href="/user/me/downvoted">/user/me/downvoted</a>)
      </span>
      <br/>
      ${checkbox('allow my data to be used for research purposes', 'research')}
      &#32;
      <span class="details">
       (
         <a href="https://www.reddit.com/r/redditdev/comments/dtg4j/want_to_help_reddit_build_a_recommender_a_public/">
           details
         </a>
       )
      </span>
      <br />
      ${checkbox("don't allow search engines to index my user profile", 'hide_from_robots')}
      &#32;
      <span class="details">
        (
        <a href="https://www.reddit.com/wiki/noindex">details</a>
        )
      </span>
    </td>
  </tr>
  <tr>
    <th>beta options</th>
    <td class="prefright">
      ${checkbox('I would like to beta test features for reddit', 'beta')}
      &#32;
      <span class="details">
        (by enabling you'll be subscribed to &#32;<a href="/r/beta">/r/beta</a>&#32; automatically.
          &#32;
          <a href="/r/beta/wiki">details on the /r/beta wiki</a>)
      </span>
    </td>
  </tr>
  <tr class="gold-accent">
    <th>gold options</th>
    <td class="prefright">
        ${checkbox('hide ads', 'hide_ads', true, '(requires reddit gold)')}
        <br>
        ${checkbox("remember what links I've visited", 'store_visits', true)}
        &#32;<span class="details">(we'll remember and mark what links you've already read, even between computers)</span>
        <br>
        ${checkbox('highlight new comments', 'highlight_new_comments')}
        &#32;<span class="details">
          (we'll remember your visits for 48 hours and show you which comments you haven't seen yet)
        </span>
        <br>
        ${checkbox('show gold expiration', 'show_gold_expiration', true)}
        &#32;<span class="details">
          (show how much gold you have remaining on your userpage)
        </span>
        <br>
        ${checkbox('use a &#32;<a href="/creddits">creddit</a>&#32; to automatically renew my gold if it expires', 'creddit_autorenew', true)}
    </td>
  </tr>

  ${world.extraRows || ''}
  <tr>
    <td>
      <input type="submit" class="btn" value="save options"/>
    </td>
  </tr>
</table>

</form>`);
}

/** Saves what the form sent, the way Reddit does: a tick box that was not sent is off. */
function saveOptions(world, fields) {
  const p = world.prefs;
  for (const name of TICKS) {
    // A box that is greyed out is not sent and keeps its value.
    const greyed = ['email_messages', 'hide_ads', 'store_visits', 'show_gold_expiration', 'creddit_autorenew'].includes(name) ||
      (name === 'no_profanity' && !p.over_18) || (name === 'label_nsfw' && p.no_profanity) ||
      (name === 'collapse_read_messages' && !p.threaded_messages);
    if (!greyed) p[name] = fields[name] === 'on';
  }
  for (const name of Object.keys(DEFAULTS)) if (!TICKS.includes(name) && name in fields) p[name] = fields[name];
}

// --------------------------------------------------------- /prefs/apps/

function ynbutton(title, executed, op, hidden, extraClass) {
  return `<form class="toggle ${op}-button ${extraClass || ''}" action="#" method="get"><input type="hidden" name="executed" value="${executed}"/>${
    Object.keys(hidden).map((k) => `<input type="hidden" name="${k}" value="${esc(hidden[k])}"/>`).join('')
  }<span class="option main active"><a href="#" class="togglebutton " onclick="return toggle(this)">${title}</a></span><span class="option error">are you sure?&#32;<a href="javascript:void(0)" class="yes" onclick='change_state(this, "${op}", null, undefined, null)'>yes</a>&#32;/&#32;<a href="javascript:void(0)" class="no" onclick="return toggle(this)">no</a></span></form>`;
}

const errorField = (code, field) => `<span class="error ${code} field-${field}" style="display:none"></span>`;
const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='72' height='72'%3E%3Crect width='72' height='72' fill='%23888'/%3E%3C/svg%3E";

function appsPage() {
  const icon = `<div class="app-icon">
    &nbsp;
    <img src="${ICON}">
    &nbsp;
  </div>`;
  const authorized = (id, name, url, description, scopes, devs) => `<div id="authorized-app-${id}" class="authorized-app rounded">
    ${icon}
    <div class="app-details">
      <h2>
        ${url ? `<a href="${url}">${name}</a>` : name}
      </h2>
      <div class="app-permissions">
    <ul>
      ${scopes.map(([scope, text]) => `<li>
            ${scope}
            <span class="app-scope">${text}</span>
        </li>`).join('\n')}
    </ul>
  </div><br>
    </div>
    <div class="app-description">${description}</div>
    ${devs ? `<div class="app-developers">
      Developers:&#32;
        ${devs.map((d) => `<a href="/u/${d}">${d}</a>`).join(' &#32;and&#32; ')}
    </div>` : ''}
    ${ynbutton('revoke access', 'revoked', 'revokeapp', { client_id: id }, 'revoke-app-button')}
  </div>`;
  const tableRows = (id) => `<tr>
              <th>name</th>
              <td class="prefright">
                <input class="text" name="name" value="${id ? 'My reading script' : ''}">
                ${errorField('NO_TEXT', 'name')}
              </td>
            </tr>
            ${id ? '' : [['web', 'web app', 'A web based application'], ['installed', 'installed app', 'An app intended for installation, such as on a mobile phone'], ['script', 'script', 'Script for personal use. Will only have access to the developers accounts']].map(([val, title, text], i) => `<tr>
    <td class="nowrap nopadding">
      <input name="app_type" type="radio" id="app_type_${val}"
             value="${val}" class="nomargin"
             ${i === 0 ? 'checked="checked"' : ''}
             />
      <label for="app_type_${val}">${title}</label>
    </td>
      <td class="leftpad"><span class="gray">${text}</span></td>
  </tr>`).join('\n')}
            <tr>
              <th>description</th>
              <td class="prefright">
                <textarea name="description">${id ? 'Reads my saved posts.' : ''}</textarea>
              </td>
            </tr>
            <tr>
              <th>about url</th>
              <td class="prefright">
                <input class="text" name="about_url" value="">
                ${errorField('BAD_URL', 'about_url')}
              </td>
            </tr>
            <tr>
              <th>redirect uri</th>
              <td class="prefright">
                <input class="text" name="redirect_uri" value="${id ? 'http://localhost:8080/a/very/long/path/that/goes/on/and/on/callback' : ''}">
                ${errorField('NO_URL', 'redirect_uri')}
                ${errorField('BAD_URL', 'redirect_uri')}
                ${errorField('INVALID_SCHEME', 'redirect_uri')}
              </td>
            </tr>`;
  const developed = (id) => `<li id="developed-app-${id}"
      class="developed-app rounded collapsed">
    ${icon}
    <a class="edit-app-button "
       href="javascript:void(0)">
       edit
    </a>
    <div class="app-details">
      <h2>
        My reading script
      </h2>
      <h3>
          personal use script
      </h3>
      <h3>${id}</h3>
    </div>
    <div class="app-description">Reads my saved posts.</div>
    <div class="app-developers">
      Developers:&#32;
        <a href="/u/me">me</a>
    </div>
    <div class="edit-app collapsed">
      <a class="edit-app-icon-button" href="javascript:void(0)">
        change icon
      </a>
      <form method="post" enctype="multipart/form-data" target="app-icon-upload-${id}-iframe"
        id="app-icon-upload-${id}" class="ajax-upload-form pretty-form" action="/api/setappicon"
        onsubmit="return post_form(this, '/api/setappicon')">
    <input type="hidden" name="id" value="#app-icon-upload-${id}" />
    <input type="hidden" name="uh" value="hash123" />
    <input type="file" name="file" />
    <button type="submit">
      upload
    </button>
    ${errorField('IMAGE_ERROR', '')}
        <input type="hidden" name="client_id" value="${id}" />
        ${errorField('TOO_LONG', 'file')}
        ${errorField('BAD_IMAGE', 'file')}
    <span class="status"></span>
    <iframe src="about:blank" name="app-icon-upload-${id}-iframe" id="app-icon-upload-${id}-iframe">
    </iframe>
  </form>
      <div class="edit-app-form">
        <form method="post" action="/api/updateapp" class="pretty-form"
         id="update-app-${id}"
         onsubmit="return post_form(this, 'updateapp', function(x) {return 'updating...'})">
          <input type="hidden" name="uh" value="hash123" />
          <input type="hidden" name="client_id" value="${id}" />
          <input type="hidden" name="app_type" value="script" />
          <table class="preftable">
              <tr>
                <th>secret</th>
                <td class="prefright">kR3-x9Qd7LmN0pZsVbTtYhUwAaEeIiOoUu1234567890</td>
              </tr>
            ${tableRows(id)}
          </table>
          <button type="submit">update app</button>
          <span class="status"></span>
        </form>
      </div>
      <div class="edit-app-form pretty-form">
        <table class="preftable">
          <tr>
            <th>developers</th>
            <td class="prefright">
              <ul>
                  <li id="app-dev-${id}-me">
    me&#32;
      <span class="gray">(that's you!)</span>&#32;
    ${ynbutton('remove', 'removed', 'removedeveloper', { client_id: id, name: 'me' })}
  </li>
              </ul>
              <br>
              <form method="post" action="/api/adddeveloper"
               class="pretty-form" id="app-developer-${id}"
               onsubmit="return post_form(this, 'adddeveloper', function(x) {return 'adding...'})">
                <input type="hidden" name="uh" value="hash123" />
                <input type="hidden" name="client_id" value="${id}" />
                add developer: <input class="text" name="name">
                <br>
                ${errorField('TOO_MANY_DEVELOPERS', '')}
                ${errorField('USER_DOESNT_EXIST', 'name')}
                ${errorField('NO_USER', 'name')}
                <span class="status"></span>
              </form>
            </td>
          </tr>
        </table>
      </div>
      <div class="delete-app-button">
        ${ynbutton('delete app', 'deleted', 'deleteapp', { client_id: id })}
      </div>
    </div>
  </li>`;
  return page('apps', `<h1>authorized applications</h1>
  ${authorized('aB3dE5gH7jK9mN', 'Ember for Reddit', '', 'Reads your front page and lets you vote and comment from a phone.',
    [['identity', 'Access my reddit username and signup date.'], ['read', 'Access posts and comments through my account.'], ['vote', 'Submit and change my votes on comments and submissions.'], ['mysubreddits', 'Access the list of subreddits I moderate, contribute to, and subscribe to.']], ['somedeveloper', 'another_developer_with_a_long_name'])}
  ${authorized('Zy8xW6vU4tS2rQ', 'A_third_party_application_with_an_unusually_long_unbroken_name', 'https://example.com/app', '', [['identity', 'Access my reddit username and signup date.']], null)}

<div id="developed-apps">
  <h1 style="">
    developed applications
  </h1>
  <ul>
    ${developed('p-jcoLKBynTLew')}
  </ul>
</div>

<div class="edit-app-form">
  <button id="create-app-button" class="submit-img">
      create another app...
  </button>
  <form method="post" action="/api/updateapp" class="pretty-form" id="create-app"
   onsubmit="return post_form(this, 'updateapp', function(x) {return 'creating...'})">
    <h1>create application</h1>
    <p><div class="md"><p>Please <a href="/wiki/api">read the API usage guidelines</a> before creating your application. After creating, you will be required to <a href="/wiki/api">register</a> for production API use.</p></div>
    <input type="hidden" name="uh" value="hash123" />
    <table class="content preftable">
      ${tableRows('')}
    </table>
    <button type="submit">create app</button>
    <span class="status"></span>
  </form>
</div>`);
}

// -------------------------------------------------------- /prefs/feeds/

function feedsPage() {
  const buttons = (path) => {
    const base = 'https://old.reddit.com' + path.replace(/\/$/, '') + '/';
    const key = 'feed=0123456789abcdef0123456789abcdef01234567&user=me';
    return `<a class="feedlink rss-link"
     href="${base}.rss?${key}">
    RSS
  </a>
  <a class="feedlink json-link"
     href="${base}.json?${key}">
    JSON
  </a>`;
  };
  const rows = (list) => list.map(([path, text]) => `${buttons(path)}\n      ${text}`).join('\n      <br/>\n      ');
  return page('feeds', `<div class="instructions private-feeds">
<h1>Private RSS feeds</h1>

<div class="md"><p>On this page are links to private RSS feeds so that you can get listings of your content (personalized front page, message panel, saved listing, etc.) without having to deal with cookies or other auth.</p></div>
<div class="md"><p>Keep in mind that these urls are intended to be private, so <strong>share at your own risk.</strong></p></div>
<div class="md"><p>All feeds are invalidated if you change your password, however.</p></div>

<table class="preftable">
  <tr>
    <th>private listings</th>
    <td class="prefright">
      ${rows([['/', 'your front page'], ['/saved', 'your saved links']])}
    </td>
  </tr>
  <tr>
    <th>private profile pages</th>
    <td class="prefright">
      ${rows([['/user/me/upvoted', "links you've upvoted"], ['/user/me/downvoted', "links you've downvoted"], ['/user/me/hidden', "links you've hidden"]])}
    </td>
  </tr>
   <tr>
    <th>your inbox</th>
    <td class="prefright">
      ${rows([['/message/inbox/', 'everything'], ['/message/unread/', 'unread messages'], ['/message/messages/', 'messages only'], ['/message/comments/', 'comment replies only'], ['/message/selfreply', 'self-post replies only'], ['/message/mentions', 'mentions of your username only']])}
    </td>
   </tr>
   <tr>
    <th>your moderator inbox</th>
    <td class="prefright">
      ${rows([['/message/moderator/inbox/', 'everything'], ['/message/moderator/unread/', 'unread messages']])}
    </td>
  </tr>
  <tr>
    <th>moderator listings</th>
    <td class="prefright">
      ${rows([['/r/mod/about/modqueue/', 'modqueue'], ['/r/mod/about/reports/', 'reports'], ['/r/mod/about/spam/', 'spam'], ['/r/mod/about/edited/', 'edited'], ['/r/mod/about/log/', 'moderation log'], ['/r/mod/about/unmoderated/', 'unmoderated posts']])}
    </td>
  </tr>
</table>
</div>`);
}

// ---------------------------------------- /prefs/friends/ and /prefs/blocked/

function userRow(kind, name, karma, note) {
  const user = `<td>
      <span class="user">
         <a href="/user/${name}/">${name}</a>
         &nbsp;(<b>${karma}</b>)
      </span>
      &nbsp;
    </td>`;
  const remove = `<td>
      ${ynbutton('remove', 'removed', kind === 'friend' ? 'unfriend' : 'unenemy', { type: kind, id: 't2_' + name, container: 't2_me' })}
    </td>`;
  if (kind !== 'friend') return `<tr class="">${user}${remove}</tr>`;
  return `<tr class="">${user}
    <td>
      <a href="/message/compose/?to=${name}" class="access-required" data-type="account" data-fullname="t2_${name}" data-event-action="compose">
         send message
      </a>
      &nbsp;
    </td>${remove}
    <td>
      <form action="/post/friendnote" id="friendnote-r9_${name}"
          method="post" class="pretty-form medium-text rel-note friend-note"
          onsubmit="return post_form(this, 'friendnote');">
      <input type="hidden" name="name" value="${name}" />
      <input type="text" maxlength="300" name="note"
             onchange="this.parentNode.classList.add('edited')"
             value="${esc(note || '')}" />
      <button onclick="this.parentNode.classList.remove('edited')" type="submit">
        submit
      </button>
    </form>
    </td></tr>`;
}

function usersPage(kind) {
  const friend = kind === 'friend';
  const rows = friend
    ? [userRow(kind, 'alice', '12,345', 'met at the conference'), userRow(kind, 'bob_the_builder', '7', ''), userRow(kind, 'a_user_with_the_longest', '1,024,768', '')]
    : [userRow(kind, 'spammer99', '-12'), userRow(kind, 'another_blocked_user', '3')];
  return page(friend ? 'friends' : 'blocked', `<div class="${friend ? 'friends' : 'enemies'} usertable">
  ${friend ? `<form action="/post/friend"
        method="post" class="pretty-form medium-text friend-add"
        onsubmit="return post_form(this, 'friend')"
        id="friend">
    <h1>add a friend</h1>

    <input type="hidden" name="action" value="add">
    <input type="hidden" name="container" value="t2_me">
    <input type="hidden" name="type" value="friend">
        <input type="text" name="name" id="name">
    <button class="btn" type="submit">add</button>
    <span class="status"></span>
    ${errorField('NO_USER', 'name')}
    ${errorField('USER_DOESNT_EXIST', 'name')}
  </form>` : ''}

  <div class="${friend ? 'friend' : 'enemy'}-table"
    style="">
    <h1>
      ${friend ? 'your friends' : 'blocked users'}
    </h1>

    <table>
      ${rows.join('\n')}
    </table>
  </div>

</div>`);
}

// ------------------------------------------------------- /prefs/update/

function roundField(title, description, body, cssClass) {
  return `<div class="roundfield ${cssClass || ''}"
       >
    <span class="title">${title}</span>
    &#32;
    ${description ? `<span class="little gray roundfield-description">${description}</span>` : ''}
    <div class="roundfield-content">
      ${body}
    </div>
  </div>`;
}

function updatePage() {
  return page('update', `<form action="/post/update_email" method="post"
      onsubmit="return post_form(this, 'update_email')" id="pref-update-email">

  <h1>
    update your email
  </h1>

  <div class="spacer">
    ${roundField('current password', '(required)', `<input type="password" name="curpass">
      ${errorField('WRONG_PASSWORD', 'curpass')}`)}
  </div>

  <div class="spacer">
    ${roundField('email', "(verification pending;&#32;<a href='/verify'>click to resend</a>)", `<input type="text" name="email" value="someone.with.a.long.address@example.com">
      ${errorField('BAD_EMAILS', 'email')}`)}
  </div>

    <button type="submit" class="btn">save</button>
  <span class="status error"></span>
</form>

<br>

<form action="/post/update_password" method="post"
      onsubmit="return post_form(this, 'update_password')" id="pref-update-password">

  <h1>update your password</h1>

  <div class="spacer">
    ${roundField('current password', '(required)', `<input type="password" name="curpass">
      ${errorField('WRONG_PASSWORD', 'curpass')}`)}
  </div>

  <div class="spacer">
    ${roundField('new password', '', `<input type="password" name="newpass">
      ${errorField('BAD_PASSWORD', 'newpass')}`)}
  </div>

  <div class="spacer">
    ${roundField('verify password', '', `<input type="password" name="verpass">
      ${errorField('BAD_PASSWORD_MATCH', 'verpass')}`)}
  </div>
  <div class="spacer">
    ${roundField('', '', `<input type="checkbox" name="invalidate_oauth" id="invalidate_oauth">
      <label for="invalidate_oauth">
        log me out everywhere&nbsp;
        <sup class="help help-hoverable">?</sup>
      </label>
      <div class="hover-bubble help-bubble anchor-top">
        <p>
          Changing your password logs you out of all browsers on your computer(s).
          Checking this box also logs you out of all&nbsp;
          <a href="/prefs/apps">apps you have authorized</a>
          .
        </p>
      </div>`)}
  </div>
  <button type="submit" class="btn">save</button>
  <span class="status error"></span>
</form>`);
}

// --------------------------------------------------- /prefs/deactivate/

function deactivatePage() {
  return page('deactivate', `<h1>deactivate your reddit account</h1>

<form action="javascript:;" method="post"
  onsubmit="return post_form(this, 'deactivate_user', function(x) {return 'deactivating...'})" id="pref-deactivate">

<div class="spacer">
  ${roundField('sorry to see you go!', '', `<div class="rounded white-field">
      <div class="md"><ul>
<li>if you're having a problem on reddit, please consider <a href="/message/compose?to=%2Fr%2Freddit.com">contacting us</a> about it before deactivating your account.</li>
<li>deactivating your account will not delete the content of posts and comments you've made on reddit. to do so, please delete them individually.</li>
</ul>
</div>
    </div>`)}
</div>

<div class="spacer">
  ${roundField('why are you deactivating this account?', '(optional)', `<textarea name="deactivate_message" id="deactivate-message"></textarea>
    ${errorField('TOO_LONG', 'deactivate_message')}`)}
</div>

<div class="spacer">
  ${roundField('account credentials', '(for security purposes)', `<label for="deactivate-user">username</label>
    ${errorField('NOT_USER', 'user')}
    <input name="user" id="deactivate-user" type="text" />
    <label for="deactivate-password">password</label>
    ${errorField('WRONG_PASSWORD', 'passwd')}
    <input name="passwd" id="deactivate-password" type="password" />`, 'credentials')}
</div>

<div class="spacer">
  ${roundField('confirmation', '', `<div class="rounded white-field">
      <input name="confirm" id="confirm-deactivate" type="checkbox"/>
      <label for="confirm-deactivate">I understand that deactivated accounts are not recoverable.</label>
    </div>
    ${errorField('CONFIRM', 'confirm')}`)}
</div>

<div class="spacer">
  <button type="submit" class="btn">deactivate account</button>
  <span class="status"></span>
  ${errorField('RATELIMIT', 'vdelay')}
</div>
</form>`);
}

// ----------------------------------------------------------- answering

/**
 * What Reddit would answer to one request for /prefs... or /post/options:
 * { status, headers, body }, or { fail: true } for "no connection".
 */
function respond(request, world) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!world.prefs) world.prefs = Object.assign({}, DEFAULTS);
  if (!world.saves) world.saves = [];
  const html = (body) => ({ status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }, body });
  const plain = (status, words) => ({ status, headers: { 'Content-Type': 'text/html; charset=utf-8' }, body: '<html><body>' + words + '</body></html>' });

  if (path === '/post/options') {
    if (request.method !== 'POST') return plain(405, 'method not allowed');
    const todo = typeof world.saveAnswer === 'function' ? world.saveAnswer(request) : world.saveAnswer;
    if (todo === 'fail') return { fail: true };
    if (typeof todo === 'number') return plain(todo, 'error');
    const fields = Object.fromEntries(new URLSearchParams(request.postData || ''));
    world.saves.push(fields);
    if (fields.uh !== 'hash123') return plain(403, 'forbidden');
    saveOptions(world, fields);
    // Reddit answers a saved form by sending the browser back to the page, with a mark in the address.
    if (world.doneStyle === 'line') world.sayDoneOnce = true;
    return { status: 302, headers: { Location: 'https://old.reddit.com/prefs/' + (world.doneStyle ? '' : '?done=true') }, body: '' };
  }
  const tab = (/^\/prefs\/?([a-z]*)\/?$/.exec(path) || [])[1];
  if (tab === '') {
    const done = url.searchParams.get('done') === 'true' || !!world.sayDoneOnce;
    world.sayDoneOnce = false;
    return html(optionsPage(world, done));
  }
  if (tab === 'apps') return html(appsPage());
  if (tab === 'feeds') return html(feedsPage());
  if (tab === 'friends') return html(usersPage('friend'));
  if (tab === 'blocked') return html(usersPage('enemy'));
  if (tab === 'update') return html(updatePage());
  if (tab === 'deactivate') return html(deactivatePage());
  return plain(404, 'not found');
}

/**
 * Answers a request that Playwright's own routing caught (mock.js hands these over).
 *
 * Playwright cannot serve a true redirect this way: the browser would follow it,
 * but that second request is not handed back to the test, and would be sent to the
 * real Reddit. So a redirect is turned into a small page that goes to the new
 * address by script. That is close enough for a form sent by loading a page, and
 * it is NOT what Reddit does for a form sent in the background; tests that need
 * the real thing use attach() below.
 */
function answer(route, world) {
  const request = route.request();
  const reply = respond({ method: request.method(), url: request.url(), postData: request.postData(), resourceType: request.resourceType() }, world);
  if (reply.fail) return route.abort('internetdisconnected');
  const to = reply.headers.Location;
  if (to) {
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'Cache-Control': 'no-store' },
      body: '<!doctype html><html><head><script>location.replace(' + JSON.stringify(to) + ');</script></head><body></body></html>' });
  }
  const html = /text\/html/.test(reply.headers['Content-Type'] || reply.headers['content-type'] || '') && request.resourceType() === 'document';
  return route.fulfill({ status: reply.status, headers: reply.headers, body: html ? require('./mock.js').slowed(reply.body, world) : reply.body });
}

/**
 * Answers the preferences pages of one browser page through the browser's own
 * DevTools connection, ahead of Playwright's routing. Done this way a redirect is a
 * real one: the browser follows it, and the request it then makes is answered here
 * too. Nothing is ever sent to the real Reddit.
 */
async function attach(page, world) {
  const session = await page.context().newCDPSession(page);
  await session.send('Fetch.enable', { patterns: [{ urlPattern: 'https://old.reddit.com/prefs*' }, { urlPattern: 'https://old.reddit.com/post/options*' }] });
  session.on('Fetch.requestPaused', (event) => {
    const url = new URL(event.request.url);
    if (world.log) world.log.push(event.request.method + ' ' + url.pathname + url.search);
    const reply = respond({ method: event.request.method, url: event.request.url, postData: event.request.postData, resourceType: event.resourceType.toLowerCase() }, world);
    const send = () => (reply.fail
      ? session.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'InternetDisconnected' })
      : session.send('Fetch.fulfillRequest', {
        requestId: event.requestId,
        responseCode: reply.status,
        responseHeaders: Object.keys(reply.headers).map((name) => ({ name, value: reply.headers[name] })),
        body: Buffer.from(reply.body, 'utf8').toString('base64')
      })).catch(() => { /* the page went away while the answer was on its way */ });
    if (url.pathname === '/post/options' && world.saveDelay) setTimeout(send, world.saveDelay); else send();
  });
  return session;
}

module.exports = { answer, attach, respond, DEFAULTS, TABS };

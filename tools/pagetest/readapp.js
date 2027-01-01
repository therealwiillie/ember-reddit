// The app's part in "what you have opened", for the page tests: it puts down what a page
// says was opened, and answers a page that asks which of its posts are on the list
// (ReadList.kt and ReadAnswers, with their own checks in tools/hosttest).
//
// The list lives in this browser's own store, so that it outlasts a page the way the
// app's does. `test-account` says whose it is. Like the app's, it answers only to the key,
// and only marks that are marks.
//
//   window.__appList()     everything on the list
//   window.__asked         every question so far: how many marks were in it
const KEY = 'k3y0f7h1s5t4rt';

const APP = `(function () {
  if (window.top !== window.self || location.hostname !== 'old.reddit.com') return;
  var KEY = function () { return 'test-reads:' + (localStorage.getItem('test-account') || 'me'); };
  var MARK = /^[0-9a-z]{1,7}-[0-9a-z]{1,7}$/;
  var asked = [];
  var read = function () { return JSON.parse(localStorage.getItem(KEY()) || '[]'); };
  Object.defineProperty(window, '__emberReadKey', { value: '${KEY}', configurable: true });
  window.EmberReads = { ask: function (key, marks) {
    if (key !== '${KEY}' || typeof marks !== 'string' || !marks) return '';
    var list = new Set(read());
    var each = marks.split(' ');
    asked.push(each.length);
    if (each.length > 2000) return '';
    return each.map(function (mark) { return MARK.test(mark) && list.has(mark) ? '1' : '0'; }).join('');
  } };
  window.__asked = asked;
  window.__notes = [];
  window.__notes.push = function (note) {
    if (note.t === 'opened') {
      var now = read();
      note.marks.forEach(function (m) { if (now.indexOf(m) < 0) now.push(m); });
      localStorage.setItem(KEY(), JSON.stringify(now));
    }
    return Array.prototype.push.call(this, note);
  };
  window.__appList = read;
})();`;

module.exports = { APP, KEY };

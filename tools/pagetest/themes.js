// Reads the themes out of Themes.kt, so the page tests use the very colours the app does.
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'src', 'main', 'java', 'app', 'ember', 'reader', 'Themes.kt'), 'utf8');
const list = source.slice(source.indexOf('val all: List<Theme>'));

function luminance(hex) {
  const part = (i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * part(1) + 0.7152 * part(3) + 0.0722 * part(5);
}
function contrast(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function rgba(hex, alpha) {
  return `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${alpha})`;
}

/**
 * The themes' own touches, out of Touches.kt, as Touches.pageJson sends them to a page (and
 * the favourite sign, which only the app's own screens draw). { id: { up, down, favourite, ground } }
 */
function readElements() {
  const file = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'src', 'main', 'java', 'app', 'ember', 'reader', 'Elements.kt'), 'utf8');
  const part = (from, to) => [...file.slice(file.indexOf(from), file.indexOf(to)).matchAll(/"([^"]*)"/g)].map((m) => m[1]);
  return [part('val SYMBOLS', '/** The kind').join(''), part('val KINDS', '* A quiet').join(''), part('val COLOURS', 'private val symbols').join(' ')];
}
const elements = readElements();
function readTouches() {
  const file = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'src', 'main', 'java', 'app', 'ember', 'reader', 'Touches.kt'), 'utf8');
  const named = {};
  for (const m of file.matchAll(/private const val ([A-Z_]+) =\s*"([^"]+)"/g)) named[m[1]] = m[2];
  const part = file.slice(file.indexOf('// [touches: start]'), file.indexOf('// [touches: end]'));
  const starts = [...part.matchAll(/"([a-z0-9_]+)" to Touches\(/g)];
  const strokes = (text) => [...text.matchAll(/\b(fill|line)\(("[^"]+"|[A-Z_]+)(?:, ([0-9.]+))?\)/g)]
    .map((m) => [m[2][0] === '"' ? m[2].slice(1, -1) : named[m[2]], m[1] === 'line' ? Number(m[3]) : 0]);
  const all = {};
  starts.forEach((start, i) => {
    const text = part.slice(start.index, starts[i + 1] ? starts[i + 1].index : undefined);
    const touches = {};
    for (const m of text.matchAll(/\b(up|down|favourite|eye) = Mark\(\s*off = listOf\(([\s\S]*?)\n?\s*on = listOf\(([\s\S]*?)\)\n\s*\)/g)) {
      touches[m[1]] = { off: strokes(m[2]), on: strokes(m[3] + ')') };
    }
    const ground = [], hours = [];
    for (const m of text.matchAll(/\b(Glow|Dots|Row|Tile|Rings)\(([^)]*)\)/g)) {
      // (The hours a layer is there for, if not the whole day: the app sends only those of the moment.)
      const hour = (word, usual) => { const h = new RegExp(`\\b${word} = (\\d+)`).exec(m[2]); return h ? Number(h[1]) : usual; };
      hours.push([hour('from', 0), hour('until', 24)]);
      ground.push([m[1].toLowerCase(), ...m[2].split(',').map((v) => v.trim()).filter((v) => !/^(from|until) = /.test(v)).map((v) => v.replace(/^\w+ = /, '')).map((v) => v[0] === '"' ? v.slice(1, -1) : named[v] || Number(v))]);
    }
    if (/\belements = true\b/.test(text)) touches.elements = elements;
    const own = text.match(/\bown = "([a-z]+)"/);
    if (own) touches.own = own[1];
    if (ground.length) {
      // What is sent at an hour of the day. The tests take noon unless they ask for another.
      const at = (hour) => ground.filter((_, k) => [hour, hour + 24].some((h) => h >= hours[k][0] && h < hours[k][1]));
      touches.ground = at(12);
      Object.defineProperty(touches, 'at', { value: at });
    }
    all[start[1]] = touches;
  });
  return all;
}
const touches = readTouches();

const themes = [];
for (const block of list.matchAll(/theme\(([\s\S]*?)\n        \)/g)) {
  const c = {};
  for (const pair of block[1].matchAll(/(\w+) = "?([^",\n]+)"?/g)) c[pair[1]] = pair[2];
  for (const name in c) if (c[name][0] === '#') c[name] = c[name].toLowerCase();
  const onAccent = contrast('#000000', c.accent) >= contrast('#ffffff', c.accent) ? '#000000' : '#ffffff';
  themes.push({
    id: c.id, name: c.name, group: (c.group || '').replace('ThemeGroup.', ''), light: c.light === 'true',
    bar: c.bar, title: c.title || c.text,   // the app's own dialogs and title bar; Reddit's pages never see them
    vars: {
      '--bg': c.bg, '--card': c.card, '--raised': c.raised, '--line': c.line, '--text': c.text, '--muted': c.muted,
      '--read': c.read, '--link': c.link, '--accent': c.accent, '--on-accent': onAccent,
      '--accent-soft': rgba(c.accent, '0.16'), '--tap': rgba(c.accent, '0.15'), '--up': c.up, '--down': c.down,
      '--good': c.good, '--danger': c.danger, '--danger-soft': rgba(c.danger, '0.16'),
      '--sign-colour': c.sign || c.muted, '--chip-text': c.chip || c.muted
    }
  });
}
for (const id in touches) {
  const theme = themes.find((t) => t.id === id);
  if (!theme) throw new Error(`Touches.kt has touches for ${id}, which is no theme`);
  theme.touches = touches[id];
}
if (themes.length < 10) throw new Error('Could not read the themes from Themes.kt');
// Every theme must have come out whole: a name, and a proper colour for each variable.
for (const theme of themes) {
  if (!/^(PLAIN|FILM|TV|ANIME|GAME)$/.test(theme.group)) throw new Error(`The theme ${theme.id} in Themes.kt has no group`);
  if (!theme.id || !theme.name) throw new Error('A theme in Themes.kt has no id or no name');
  for (const name of ['--bg', '--card', '--raised', '--line', '--text', '--muted', '--read', '--link', '--accent', '--up', '--down', '--good', '--danger', '--sign-colour', '--chip-text']) {
    if (!/^#[0-9a-f]{6}$/.test(theme.vars[name] || '')) throw new Error(`Could not read ${name} of the theme ${theme.id} from Themes.kt`);
  }
}
module.exports = themes;

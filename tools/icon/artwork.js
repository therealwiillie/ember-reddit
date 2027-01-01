// The Ember launcher icon, as numbers: one flame whose tip is an upvote arrowhead,
// with a cream drop at its heart, on a near-black background with a faint glow.
//
// This file is the single source of the drawing. build.js turns it into
//   - the three Android drawables the adaptive icon is made of (res/drawable),
//   - the same three layers as SVG files beside this one (to open or edit by eye),
//   - the old-style PNG icons (res/mipmap-*), and a preview sheet,
//   - and all of that once more for Ember Beta, with its mark (see "Ember Beta" below).
//
// The shape is drawn on the designer's original 108 x 108 sheet ("A2, curved tip"),
// where it filled the whole sheet. An Android adaptive icon is also 108 x 108, but a
// launcher only ever shows the middle 72 x 72 of it, cut to a circle, a squircle or a
// rounded square, and only the middle circle 66 across is promised on every phone.
// So the drawing is shrunk about the centre of the sheet by SCALE, which puts every
// point of the flame inside that circle with room to spare (build.js measures it).

const CENTRE = 54;

/** How much the original drawing is shrunk to sit inside the launcher's safe circle. */
const SCALE = 0.68;

/**
 * The height on the original sheet that lands on the centre of the icon. The flame
 * runs from 12 to 93 there (middle 52.5), but it is pointed at the top and round and
 * heavy at the bottom, so its weight lies lower than its middle (at about 59). Placed
 * by its middle alone it looks as if it has slipped down; this lifts it a little.
 */
const ANCHOR_Y = 55;

// ---- the shape, on the original sheet (right-hand half; the left is its mirror image)

const FLAME_TOP = 12;
const FLAME_BODY_CENTRE_Y = 69;
const FLAME_BODY_RADIUS = 24;
const FLAME_BOTTOM = FLAME_BODY_CENTRE_Y + FLAME_BODY_RADIUS;

/** Each curve: two control points, then where it ends. It starts where the one before ended. */
const FLAME_START = [54, FLAME_TOP];
const FLAME_RIGHT = [
  [[58, 26], [70, 36], [82, 46]],       // the arrowhead's edge, curving out to the wing tip
  [[77, 46], [73, 46.5], [69, 48]],     // back in under the wing, to the neck
  [[75, 55], [78, 62], [78, 69]]        // out again and down into the round body
];

const CORE_TOP = 55;
const CORE_CENTRE_Y = 72;
const CORE_RADIUS = 9;
const CORE_START = [54, CORE_TOP];
const CORE_RIGHT = [
  [[57, 61], [63, 66], [63, 72]]        // from the drop's point down into its round base
];

// ---- colours

const FLAME_COLOURS = [               // from the bottom of the flame to its tip
  [0, '#F0461A'],
  [0.55, '#FF8A4C'],
  [1, '#FFD98A']
];
const CORE_COLOUR = '#FFF1C9';
const GLOW_COLOURS = [                // from the middle of the glow outwards
  [0, '#3A1606'],
  [1, '#000000']
];
// On the original sheet the glow sat at 50% across, 60% down, and reached 55% of the sheet.
const GLOW_CENTRE_Y = 64.8;
const GLOW_RADIUS = 59.4;

// ---- sums

/** A number the way a path is written: at most two decimal places, no trailing zeros. */
function num(value) {
  const text = (Math.round(value * 100) / 100).toFixed(2).replace(/\.?0+$/, '');
  return text === '-0' ? '0' : text;
}
/** How far right of the centre line a point of the original lands, rounded as it is written. */
function across(x) { return Math.round((x - CENTRE) * SCALE * 100) / 100; }
function down(y) { return Math.round((CENTRE + (y - ANCHOR_Y) * SCALE) * 100) / 100; }
function length(value) { return Math.round(value * SCALE * 100) / 100; }

/**
 * A closed, exactly symmetrical outline: down the right-hand curves, round the
 * bottom in a half circle, and back up the mirrored curves. `reversed` walks it the
 * other way round, which is what cuts a hole when it is drawn inside another outline.
 */
function outline(start, right, radius, reversed) {
  const point = (p, side) => num(CENTRE + side * across(p[0])) + ',' + num(down(p[1]));
  const r = num(length(radius));
  const lastRight = right[right.length - 1][2];
  const side = reversed ? -1 : 1;
  let d = 'M' + point(start, side);
  for (const curve of right) d += ' C' + curve.map((p) => point(p, side)).join(' ');
  d += ' A' + r + ',' + r + ' 0 0 ' + (reversed ? 0 : 1) + ' ' + point(lastRight, -side);
  // The same curves again from the bottom up, on the other side.
  for (let i = right.length - 1; i >= 0; i--) {
    const end = i === 0 ? start : right[i - 1][2];
    d += ' C' + [right[i][1], right[i][0], end].map((p) => point(p, -side)).join(' ');
  }
  return d + ' Z';
}

const flamePath = outline(FLAME_START, FLAME_RIGHT, FLAME_BODY_RADIUS, false);
const corePath = outline(CORE_START, CORE_RIGHT, CORE_RADIUS, false);
const coreHolePath = outline(CORE_START, CORE_RIGHT, CORE_RADIUS, true);

const flameTop = num(down(FLAME_TOP));
const flameBottom = num(down(FLAME_BOTTOM));
const glowY = num(down(GLOW_CENTRE_Y));
const glowRadius = num(length(GLOW_RADIUS));

// ---- the three layers as SVG

const svgHead = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108" width="108" height="108">\n';
const stops = (list) => list.map(([at, colour]) => `      <stop offset="${at}" stop-color="${colour}"/>\n`).join('');

const backgroundSvg = svgHead +
  '  <defs>\n' +
  `    <radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="54" cy="${glowY}" r="${glowRadius}">\n` +
  stops(GLOW_COLOURS) +
  '    </radialGradient>\n' +
  '  </defs>\n' +
  '  <rect width="108" height="108" fill="url(#glow)"/>\n' +
  '</svg>\n';

const foregroundSvg = svgHead +
  '  <defs>\n' +
  `    <linearGradient id="fire" gradientUnits="userSpaceOnUse" x1="54" y1="${flameBottom}" x2="54" y2="${flameTop}">\n` +
  stops(FLAME_COLOURS) +
  '    </linearGradient>\n' +
  '  </defs>\n' +
  `  <path d="${flamePath}" fill="url(#fire)"/>\n` +
  `  <path d="${corePath}" fill="${CORE_COLOUR}"/>\n` +
  '</svg>\n';

const monochromeSvg = svgHead +
  `  <path d="${flamePath} ${coreHolePath}" fill="#FFFFFF" fill-rule="evenodd"/>\n` +
  '</svg>\n';

// ---- the three layers as Android vector drawables

const xmlHead = (comment, gradients) =>
  '<?xml version="1.0" encoding="utf-8"?>\n' +
  '<!--\n' + comment + '\n\n' +
  '    Made by tools/icon/build.js from tools/icon/artwork.js. Change the drawing\n' +
  '    there and run the script again; do not edit this file by hand.\n' +
  '-->\n' +
  '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n' +
  (gradients ? '    xmlns:aapt="http://schemas.android.com/aapt"\n' : '') +
  '    android:width="108dp"\n' +
  '    android:height="108dp"\n' +
  '    android:viewportWidth="108"\n' +
  '    android:viewportHeight="108">\n';
const items = (list) => list.map(([at, colour]) =>
  `                <item android:offset="${at}" android:color="#FF${colour.slice(1)}" />\n`).join('');

const backgroundXml = xmlHead(
  '    The back layer of the launcher icon: black, with a faint ember glow behind\n' +
  '    the body of the flame.', true) +
  '    <path android:pathData="M0,0 H108 V108 H0 Z">\n' +
  '        <aapt:attr name="android:fillColor">\n' +
  '            <gradient\n' +
  '                android:type="radial"\n' +
  '                android:centerX="54"\n' +
  `                android:centerY="${glowY}"\n` +
  `                android:gradientRadius="${glowRadius}">\n` +
  items(GLOW_COLOURS) +
  '            </gradient>\n' +
  '        </aapt:attr>\n' +
  '    </path>\n' +
  '</vector>\n';

const foregroundXml = xmlHead(
  '    The front layer of the launcher icon: a flame whose tip is an upvote\n' +
  '    arrowhead, with a cream drop at its heart. All of it lies inside the middle\n' +
  '    circle (66 of the 108 across) that every launcher shows.', true) +
  `    <path android:pathData="${flamePath}">\n` +
  '        <aapt:attr name="android:fillColor">\n' +
  '            <gradient\n' +
  '                android:type="linear"\n' +
  '                android:startX="54"\n' +
  `                android:startY="${flameBottom}"\n` +
  '                android:endX="54"\n' +
  `                android:endY="${flameTop}">\n` +
  items(FLAME_COLOURS) +
  '            </gradient>\n' +
  '        </aapt:attr>\n' +
  '    </path>\n' +
  '    <path\n' +
  `        android:fillColor="${CORE_COLOUR}"\n` +
  `        android:pathData="${corePath}" />\n` +
  '</vector>\n';

const monochromeXml = xmlHead(
  '    The one-colour version of the launcher icon, which Android 13 and later\n' +
  '    tints to match the wallpaper when "themed icons" is switched on: the flame\n' +
  '    as a flat shape with the drop cut out of it. Only its outline matters; the\n' +
  '    launcher supplies the colour.', false) +
  '    <path\n' +
  '        android:fillColor="#FFFFFFFF"\n' +
  '        android:fillType="evenOdd"\n' +
  `        android:pathData="${flamePath} ${coreHolePath}" />\n` +
  '</vector>\n';

// ---- Ember Beta: the same flame rising from a badge that reads BETA, on a blue glow
//
// The two apps lie side by side on one phone, so they have to be told apart at a glance:
// by the word, by the colour behind the flame, and in the one-colour icon by the badge.

const BADGE_Y = 70.5;                   // the height of the badge's middle on the icon's sheet
const BADGE_RADIUS = 8.5;
const BADGE_REACH = 15;                 // from the centre line to where its round ends begin
const BADGE_EDGE = 2.2;                 // the dark line round it that keeps it clear of the flame
const BADGE_COLOUR = '#7CC8FF';
const BADGE_INK = '#001B33';
const BETA_GLOW_COLOURS = [
  [0, '#0B3A66'],
  [1, '#000000']
];

/** Block letters, each on a sheet of its own 8.6 tall: how wide, its outline, and the holes in it. */
const LETTERS = [
  [6.2, [[0, 0], [4.7, 0], [6.1, 1.3], [6.1, 3.3], [5.2, 4.25], [6.2, 5.2], [6.2, 7.2], [4.8, 8.6], [0, 8.6]],
    [[2, 1.8], [2, 3.45], [4.1, 3.45], [4.1, 1.8]], [[2, 5.15], [2, 6.8], [4.2, 6.8], [4.2, 5.15]]],
  [5.3, [[0, 0], [5.3, 0], [5.3, 1.8], [2, 1.8], [2, 3.4], [4.8, 3.4], [4.8, 5.2], [2, 5.2], [2, 6.8], [5.3, 6.8], [5.3, 8.6], [0, 8.6]]],
  [6, [[0, 0], [6, 0], [6, 1.8], [4, 1.8], [4, 8.6], [2, 8.6], [2, 1.8], [0, 1.8]]],
  [7.2, [[2.5, 0], [4.7, 0], [7.2, 8.6], [5.1, 8.6], [4.65, 6.9], [2.55, 6.9], [2.1, 8.6], [0, 8.6]], [[3.6, 2.5], [2.95, 5.2], [4.25, 5.2]]]
];
const LETTER_GAP = 1.5;
const LETTER_HEIGHT = 8.6;

function betaWord() {
  const wide = LETTERS.reduce((sum, letter) => sum + letter[0], 0) + LETTER_GAP * (LETTERS.length - 1);
  let x = CENTRE - wide / 2;
  const top = BADGE_Y - LETTER_HEIGHT / 2;
  const parts = [];
  for (const [width, ...outlines] of LETTERS) {
    for (const points of outlines) {
      parts.push('M' + points.map(([px, py]) => num(x + px) + ',' + num(top + py)).join(' L') + ' Z');
    }
    x += width + LETTER_GAP;
  }
  return parts.join(' ');
}

/** The badge: a bar with round ends, `more` larger all round. */
function badge(more) {
  const r = num(BADGE_RADIUS + more);
  const left = num(CENTRE - BADGE_REACH);
  const right = num(CENTRE + BADGE_REACH);
  const top = num(BADGE_Y - BADGE_RADIUS - more);
  const bottom = num(BADGE_Y + BADGE_RADIUS + more);
  return `M${left},${top} H${right} A${r},${r} 0 0 1 ${right},${bottom} H${left} A${r},${r} 0 0 1 ${left},${top} Z`;
}

/** The part of a curve above the height `y` (on the icon's sheet): its two control points and its end. */
function above(from, curve, y) {
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const split = (t) => {
    const a = mix(from, curve[0], t), b = mix(curve[0], curve[1], t), c = mix(curve[1], curve[2], t);
    const d = mix(a, b, t), e = mix(b, c, t);
    return [a, d, mix(d, e, t)];
  };
  let low = 0, high = 1;
  for (let i = 0; i < 40; i++) {
    const t = (low + high) / 2;
    if (CENTRE + (split(t)[2][1] - ANCHOR_Y) * SCALE < y) low = t; else high = t;
  }
  return split(low);
}

/** An outline like those above, cut off straight at the height `y`. */
function cutOutline(start, right, y, reversed) {
  const last = right.length - 1;
  const from = last === 0 ? start : right[last - 1][2];
  const curves = right.slice(0, last).concat([above(from, right[last], y)]);
  const point = (p, side) => num(CENTRE + side * across(p[0])) + ',' + num(down(p[1]));
  const side = reversed ? -1 : 1;
  let d = 'M' + point(start, side);
  for (const curve of curves) d += ' C' + curve.map((p) => point(p, side)).join(' ');
  d += ' H' + num(CENTRE - side * across(curves[last][2][0]));
  for (let i = last; i >= 0; i--) {
    const end = i === 0 ? start : curves[i - 1][2];
    d += ' C' + [curves[i][1], curves[i][0], end].map((p) => point(p, -side)).join(' ');
  }
  return d + ' Z';
}

const betaCut = BADGE_Y - BADGE_RADIUS - BADGE_EDGE;
const betaFlamePath = cutOutline(FLAME_START, FLAME_RIGHT, betaCut, false);
const betaCorePath = cutOutline(CORE_START, CORE_RIGHT, betaCut, false);
const betaCoreHolePath = cutOutline(CORE_START, CORE_RIGHT, betaCut, true);
const badgePath = badge(0);
const wordPath = betaWord();

/** The same layer in Ember Beta's colours and with its badge, made from the one above it here. */
function betaOf(text, pairs) {
  for (const [from, to] of pairs) {
    if (text.split(from).length !== 2) throw new Error('Ember Beta: this should be in the layer exactly once: ' + from);
    text = text.replace(from, () => to);
  }
  return text;
}
const betaBackgroundSvg = betaOf(backgroundSvg, [[stops(GLOW_COLOURS), stops(BETA_GLOW_COLOURS)]]);
const betaBackgroundXml = betaOf(backgroundXml, [
  ['The back layer of the launcher icon: black, with a faint ember glow behind\n    the body of the flame.',
    'Ember Beta: the back layer of the launcher icon. Black, with a blue glow where\n    Ember has an orange one.'],
  [items(GLOW_COLOURS), items(BETA_GLOW_COLOURS)]
]);
const betaForegroundSvg = betaOf(foregroundSvg, [
  [flamePath, betaFlamePath], [corePath, betaCorePath],
  ['</svg>\n', `  <path d="${badgePath}" fill="${BADGE_COLOUR}"/>\n  <path d="${wordPath}" fill="${BADGE_INK}" fill-rule="evenodd"/>\n</svg>\n`]
]);
const betaForegroundXml = betaOf(foregroundXml, [
  ['The front layer of the launcher icon: a flame whose tip is an upvote\n    arrowhead, with a cream drop at its heart.',
    'Ember Beta: the front layer of the launcher icon. Ember\'s flame, rising from a\n    badge that reads BETA.'],
  [flamePath, betaFlamePath], [corePath, betaCorePath],
  ['</vector>\n', '    <path\n' +
    `        android:fillColor="${BADGE_COLOUR}"\n` +
    `        android:pathData="${badgePath}" />\n` +
    '    <path\n' +
    `        android:fillColor="${BADGE_INK}"\n` +
    '        android:fillType="evenOdd"\n' +
    `        android:pathData="${wordPath}" />\n` +
    '</vector>\n']
]);
const betaShape = `${betaFlamePath} ${betaCoreHolePath} ${badgePath} ${wordPath}`;
const betaMonochromeSvg = betaOf(monochromeSvg, [[`${flamePath} ${coreHolePath}`, betaShape]]);
const betaMonochromeXml = betaOf(monochromeXml, [
  ['The one-colour version of the launcher icon,', 'Ember Beta: the one-colour version of the launcher icon,'],
  ['    as a flat shape with the drop cut out of it.', '    as a flat shape rising from a badge with the letters BETA cut out of it.'],
  [`${flamePath} ${coreHolePath}`, betaShape]
]);

module.exports = {
  SCALE, ANCHOR_Y,
  live: {
    flamePath,
    svg: { background: backgroundSvg, foreground: foregroundSvg, monochrome: monochromeSvg },
    xml: { background: backgroundXml, foreground: foregroundXml, monochrome: monochromeXml }
  },
  beta: {
    flamePath: betaFlamePath,
    svg: { background: betaBackgroundSvg, foreground: betaForegroundSvg, monochrome: betaMonochromeSvg },
    xml: { background: betaBackgroundXml, foreground: betaForegroundXml, monochrome: betaMonochromeXml }
  }
};

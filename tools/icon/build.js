// Makes every file of the Ember launcher icon from the drawing in artwork.js, and then
// the same files for Ember Beta, with its mark (under app/src/beta/res, and beta-*.svg
// and beta-preview.png here).
//
//   node tools/icon/build.js
//
// It writes
//   app/src/main/res/drawable/ic_launcher_background.xml   the three layers of the
//   app/src/main/res/drawable/ic_launcher_foreground.xml   adaptive icon, as Android
//   app/src/main/res/drawable/ic_launcher_monochrome.xml   vector drawables
//   app/src/main/res/mipmap-*/ic_launcher.png              the old-style icons, as
//   app/src/main/res/mipmap-*/ic_launcher_round.png        pictures in five sizes
//   tools/icon/background.svg, foreground.svg, monochrome.svg   the layers, to look at
//   tools/icon/preview.png                                 a sheet showing all of it
//                                                          (to look at; not kept in the repository)
//
// and then checks its own work: it reads the Android files back from the disk,
// measures the shape in them (is every point inside the circle all launchers show?
// is it exactly symmetrical?) and draws the pictures and the preview from those
// files, not from artwork.js, so what the sheet shows is what goes into the app.
// It stops with an error if a measurement fails.
//
// It needs Node with Playwright's Chromium, the same as the page tests.

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const artwork = require('./artwork.js');

const HERE = __dirname;
const LAYERS = ['background', 'foreground', 'monochrome'];

/** The two icons: where each one's files go, and what its drawings beside this file are called. */
const EDITIONS = [
  { art: artwork.live, res: path.join(HERE, '..', '..', 'app', 'src', 'main', 'res'), name: 'Ember', drawn: '' },
  { art: artwork.beta, res: path.join(HERE, '..', '..', 'app', 'src', 'beta', 'res'), name: 'Ember Beta', drawn: 'beta-' }
];

/** The old-style icon sizes: the folder's name and the picture's width in dots. */
const DENSITIES = [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]];

/** The circle, 66 of the 108 across, that every launcher shows whatever its shape. */
const SAFE_RADIUS = 33;
/** The flame must stay at least this far inside it, and the badge of Ember Beta this far. */
const BREATHING_ROOM = 3;
const BADGE_ROOM = 1.5;

// Everything below this line runs inside the browser page.
function inPage() {
  const ANDROID = 'http://schemas.android.com/apk/res/android';
  let serial = 0;

  /** "#AARRGGBB" or "#RRGGBB" as Android writes it, as [css colour, opacity]. */
  function colour(value) {
    if (/^#[0-9a-fA-F]{8}$/.test(value)) return ['#' + value.slice(3), parseInt(value.slice(1, 3), 16) / 255];
    if (/^#[0-9a-fA-F]{6}$/.test(value)) return [value, 1];
    throw new Error('A colour this script cannot read: ' + value);
  }

  /** One Android vector drawable as the inside of an SVG picture (the paths and their gradients). */
  function vectorToSvg(xml) {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('Not well-formed XML: ' + doc.querySelector('parsererror').textContent);
    const vector = doc.documentElement;
    const a = (node, name) => node.getAttributeNS(ANDROID, name);
    if (vector.localName !== 'vector' || a(vector, 'viewportWidth') !== '108' || a(vector, 'viewportHeight') !== '108' ||
        a(vector, 'width') !== '108dp' || a(vector, 'height') !== '108dp') {
      throw new Error('An icon layer must be a vector 108dp square with a 108 viewport');
    }
    let defs = '';
    let body = '';
    const paths = [];
    for (const node of vector.children) {
      if (node.localName !== 'path') throw new Error('Only <path> is expected in an icon layer, found <' + node.nodeName + '>');
      const d = a(node, 'pathData');
      if (!d) throw new Error('A path has no pathData');
      // What Android's path reader accepts without surprises: plain decimals only.
      if (/[eE]/.test(d) || /[^MCAHVLZ0-9., -]/.test(d)) throw new Error('Unexpected characters in pathData: ' + d);
      const rule = a(node, 'fillType') === 'evenOdd' ? 'evenodd' : 'nonzero';
      let fill;
      let opacity = 1;
      const gradient = node.querySelector('gradient');
      if (gradient) {
        const id = 'g' + (++serial);
        const stops = [...gradient.children].map((item) => {
          const [c, o] = colour(a(item, 'color'));
          return `<stop offset="${a(item, 'offset')}" stop-color="${c}" stop-opacity="${o}"/>`;
        }).join('');
        if (a(gradient, 'type') === 'radial') {
          defs += `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${a(gradient, 'centerX')}" cy="${a(gradient, 'centerY')}" r="${a(gradient, 'gradientRadius')}">${stops}</radialGradient>`;
        } else {
          defs += `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${a(gradient, 'startX')}" y1="${a(gradient, 'startY')}" x2="${a(gradient, 'endX')}" y2="${a(gradient, 'endY')}">${stops}</linearGradient>`;
        }
        fill = `url(#${id})`;
      } else {
        [fill, opacity] = colour(a(node, 'fillColor'));
      }
      body += `<path d="${d}" fill="${fill}" fill-opacity="${opacity}" fill-rule="${rule}"/>`;
      paths.push(d);
    }
    return { defs, body, paths };
  }

  /** Measures a path as the browser draws it: how far it reaches from the centre, its box, its symmetry. */
  function measure(d) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    shape.setAttribute('d', d);
    svg.appendChild(shape);
    document.body.appendChild(svg);
    const total = shape.getTotalLength();
    const steps = 6000;
    const points = [];
    let reach = 0;
    let left = 1e9, right = -1e9, top = 1e9, bottom = -1e9;
    for (let i = 0; i <= steps; i++) {
      const p = shape.getPointAtLength(total * i / steps);
      points.push(p);
      reach = Math.max(reach, Math.hypot(p.x - 54, p.y - 54));
      left = Math.min(left, p.x); right = Math.max(right, p.x);
      top = Math.min(top, p.y); bottom = Math.max(bottom, p.y);
    }
    // Symmetry: every point, mirrored in the centre line, must lie on the outline too.
    let lopsided = 0;
    for (let i = 0; i <= steps; i += 7) {
      const p = points[i];
      const mirrored = new DOMPoint(108 - p.x, p.y);
      let nearest = 1e9;
      for (let j = 0; j <= steps; j++) nearest = Math.min(nearest, Math.hypot(points[j].x - mirrored.x, points[j].y - mirrored.y));
      lopsided = Math.max(lopsided, nearest);
    }
    // Where the shape's weight lies: the middle of its area, found by counting dots.
    let count = 0, sumX = 0, sumY = 0;
    for (let y = top; y <= bottom; y += 0.1) {
      for (let x = left; x <= right; x += 0.1) {
        if (shape.isPointInFill(new DOMPoint(x, y))) { count++; sumX += x; sumY += y; }
      }
    }
    svg.remove();
    return { reach, left, right, top, bottom, lopsided, weightX: sumX / count, weightY: sumY / count };
  }

  /** The shapes launchers cut icons to, drawn in the 108 sheet's own numbers (the middle 72). */
  function maskPath(kind) {
    if (kind === 'circle') return 'M54,18 A36,36 0 1 1 54,90 A36,36 0 1 1 54,18 Z';
    if (kind === 'rounded') return 'M34,18 H74 A16,16 0 0 1 90,34 V74 A16,16 0 0 1 74,90 H34 A16,16 0 0 1 18,74 V34 A16,16 0 0 1 34,18 Z';
    if (kind === 'square') return 'M18,18 H90 V90 H18 Z';
    // A squircle: rounder than a rounded square, squarer than a circle.
    const points = [];
    for (let i = 0; i < 360; i++) {
      const t = i * Math.PI / 180;
      const power = 2 / 5;
      const x = 54 + 36 * Math.sign(Math.cos(t)) * Math.pow(Math.abs(Math.cos(t)), power);
      const y = 54 + 36 * Math.sign(Math.sin(t)) * Math.pow(Math.abs(Math.sin(t)), power);
      points.push(x.toFixed(2) + ',' + y.toFixed(2));
    }
    return 'M' + points.join(' L') + ' Z';
  }

  /**
   * The icon as a launcher shows it: the layers one on another, the middle 72 of
   * the 108, cut to a shape, `size` dots across. `inset` leaves that many dots of
   * clear edge all round (the old-style pictures have one).
   */
  function icon(layers, kind, size, inset) {
    const id = 'm' + (++serial);
    const inner = size - 2 * (inset || 0);
    const view = 72 * size / inner;
    const from = 54 - view / 2;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${from} ${from} ${view} ${view}" style="display:block">` +
      `<defs><clipPath id="${id}"><path d="${maskPath(kind)}"/></clipPath>${layers.map((l) => l.defs).join('')}</defs>` +
      `<g clip-path="url(#${id})">${layers.map((l) => l.body).join('')}</g></svg>`;
  }

  /** The one-colour layer as a themed launcher shows it: tinted, on a flat background. */
  function themed(mono, kind, size, back, ink) {
    const id = 'm' + (++serial);
    const body = mono.body.replace(/fill="#[0-9a-fA-F]{6}"/g, `fill="${ink}"`);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="18 18 72 72" style="display:block">` +
      `<defs><clipPath id="${id}"><path d="${maskPath(kind)}"/></clipPath></defs>` +
      `<g clip-path="url(#${id})"><rect width="108" height="108" fill="${back}"/>${body}</g></svg>`;
  }

  /** The whole 108 sheet with the launcher's guide lines drawn over it. */
  function sheet(layers, size) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 108 108" style="display:block">` +
      `<defs>${layers.map((l) => l.defs).join('')}</defs>${layers.map((l) => l.body).join('')}` +
      '<rect x="18" y="18" width="72" height="72" fill="none" stroke="#4FC3F7" stroke-width="0.5" stroke-dasharray="2 1.5"/>' +
      '<circle cx="54" cy="54" r="33" fill="none" stroke="#7CFC8A" stroke-width="0.5"/>' +
      '<path d="M54,0 V108 M0,54 H108" stroke="#ffffff" stroke-opacity="0.28" stroke-width="0.3"/></svg>';
  }

  window.emberIcon = { vectorToSvg, measure, icon, themed, sheet };
}

async function main() {
  for (const edition of EDITIONS) await build(edition);
}

async function build({ art, res: RES, name: NAME, drawn }) {
  const layerFile = (name) => path.join(RES, 'drawable', 'ic_launcher_' + name + '.xml');
  // ---- 1. write the layers
  fs.mkdirSync(path.join(RES, 'drawable'), { recursive: true });
  for (const name of LAYERS) {
    fs.writeFileSync(layerFile(name), art.xml[name]);
    fs.writeFileSync(path.join(HERE, drawn + name + '.svg'), art.svg[name]);
  }

  // ---- 2. read them back and measure
  const xml = {};
  for (const name of LAYERS) xml[name] = fs.readFileSync(layerFile(name), 'utf8');

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 1 });
  await page.setContent('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>');
  await page.evaluate('(' + inPage.toString() + ')()');

  const report = await page.evaluate((files) => {
    const out = {};
    for (const name of ['foreground', 'monochrome']) {
      out[name] = window.emberIcon.vectorToSvg(files[name]).paths.map((d) => window.emberIcon.measure(d));
    }
    return out;
  }, xml);

  const problems = [];
  const flame = report.foreground[0];
  for (const [name, shapes] of Object.entries(report)) {
    shapes.forEach((m, i) => {
      const label = NAME + ': ' + name + ' path ' + (i + 1);
      // The badge's letters are not the same from both sides, and the badge may reach a little further out.
      const withWord = drawn && (name === 'monochrome' || i === 3);
      const withBadge = drawn && (name === 'monochrome' || i >= 2);
      const room = withBadge ? BADGE_ROOM : BREATHING_ROOM;
      console.log(`${label}: reaches ${m.reach.toFixed(2)} from the centre (safe circle ${SAFE_RADIUS}); ` +
        `box x ${m.left.toFixed(2)}..${m.right.toFixed(2)}, y ${m.top.toFixed(2)}..${m.bottom.toFixed(2)}; ` +
        `weight at ${m.weightX.toFixed(2)}, ${m.weightY.toFixed(2)}; mirror error ${m.lopsided.toFixed(3)}`);
      if (m.reach > SAFE_RADIUS - room) problems.push(`${label} reaches ${m.reach.toFixed(2)} from the centre; the most allowed is ${SAFE_RADIUS - room}`);
      if (!withWord && m.lopsided > 0.02) problems.push(`${label} is not symmetrical (off by ${m.lopsided.toFixed(3)})`);
      if (Math.abs((m.left + m.right) / 2 - 54) > 0.005) problems.push(`${label} is not centred left to right`);
    });
  }
  console.log(`flame: ${(flame.right - flame.left).toFixed(2)} wide, ${(flame.bottom - flame.top).toFixed(2)} tall; ` +
    `${(54 - flame.top).toFixed(2)} above the centre, ${(flame.bottom - 54).toFixed(2)} below; ` +
    `clear of the safe circle by ${(SAFE_RADIUS - flame.reach).toFixed(2)}`);
  if (art.xml.monochrome.indexOf(art.flamePath) < 0) problems.push('the one-colour layer does not use the same flame outline');
  if (problems.length) {
    await browser.close();
    console.error('Icon check FAILED:\n  - ' + problems.join('\n  - '));
    process.exit(1);
  }

  // ---- 3. the old-style pictures, drawn from the files just read
  for (const [density, size] of DENSITIES) {
    const dir = path.join(RES, 'mipmap-' + density);
    fs.mkdirSync(dir, { recursive: true });
    // A little clear edge, as old-style icons have: the square a touch smaller than the circle.
    for (const [file, kind, inset] of [['ic_launcher.png', 'rounded', size / 16], ['ic_launcher_round.png', 'circle', size / 24]]) {
      await page.setViewportSize({ width: size, height: size });
      await page.evaluate(({ files, kind, size, inset }) => {
        const e = window.emberIcon;
        const layers = [e.vectorToSvg(files.background), e.vectorToSvg(files.foreground)];
        document.body.style.cssText = 'margin:0;background:transparent';
        document.body.innerHTML = e.icon(layers, kind, size, inset);
      }, { files: xml, kind, size, inset });
      await page.screenshot({ path: path.join(dir, file), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
    }
  }

  // ---- 4. the preview sheet
  const pngs = {};
  for (const [density, size] of DENSITIES) {
    for (const file of ['ic_launcher.png', 'ic_launcher_round.png']) {
      pngs[density + '/' + file] = { size, data: fs.readFileSync(path.join(RES, 'mipmap-' + density, file)).toString('base64') };
    }
  }
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.evaluate(({ files, pngs, facts, name }) => {
    const e = window.emberIcon;
    const layers = [e.vectorToSvg(files.background), e.vectorToSvg(files.foreground)];
    const mono = e.vectorToSvg(files.monochrome);
    const shapes = [['circle', 'Circle'], ['squircle', 'Squircle'], ['rounded', 'Rounded square']];
    const cell = (inner, label) => `<div class="cell"><div class="pic">${inner}</div><div class="label">${label}</div></div>`;
    let html = '<h1>' + name + ' launcher icon: final</h1>' +
      '<p class="sub">Drawn from the files that go into the app. ' + facts + '</p>';

    html += '<h2>As launchers show it</h2><div class="row wall">';
    for (const [kind, called] of shapes) html += cell(e.icon(layers, kind, 264), called);
    html += cell(e.sheet(layers, 264), 'Whole sheet: green = always visible, blue = the launcher\'s crop');
    html += '</div>';

    html += '<h2>At real sizes (48 and 96 dots), on a dark and a light wallpaper</h2><div class="row two">';
    for (const wall of ['wall', 'wall pale']) {
      html += `<div class="row ${wall} tight">`;
      for (const size of [48, 96]) for (const [kind] of shapes) html += cell(e.icon(layers, kind, size), size + '');
      html += '</div>';
    }
    html += '</div>';

    html += '<h2>Themed icon (Android 13 and later): the one-colour layer, tinted by the launcher</h2><div class="row wall">';
    const tints = [['#D8E2FF', '#00429B'], ['#F6DCE4', '#8C2B55'], ['#DDE8C6', '#3D5A10'], ['#2C3B5E', '#D8E2FF']];
    tints.forEach(([back, ink], i) => { html += cell(e.themed(mono, shapes[i % 3][0], 168, back, ink), i === 3 ? 'dark mode' : 'pastel'); });
    for (const [back, ink] of tints) html += cell(e.themed(mono, 'circle', 48, back, ink), '48');
    html += cell(`<div style="background:#fff;padding:6px;border-radius:8px">${e.themed(mono, 'square', 132, '#ffffff', '#000000').replace('viewBox="18 18 72 72"', 'viewBox="0 0 108 108"')}</div>`, 'the layer itself');
    html += '</div>';

    html += '<h2>Old-style pictures (the PNG files, at their true sizes: 48, 72, 96, 144, 192)</h2><div class="row wall">';
    for (const file of ['ic_launcher.png', 'ic_launcher_round.png']) {
      for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
        const p = pngs[density + '/' + file];
        html += cell(`<img width="${p.size}" height="${p.size}" src="data:image/png;base64,${p.data}">`, density);
      }
    }
    html += '</div>';

    document.head.insertAdjacentHTML('beforeend', `<style>
      body { margin: 0; padding: 28px 36px 36px; background: #16161a; color: #eee; font-family: Roboto, Arial, sans-serif; width: 1428px; }
      h1 { font-size: 30px; margin: 0 0 6px; }
      h2 { font-size: 18px; margin: 26px 0 10px; color: #ddd; font-weight: 600; }
      .sub { margin: 0; color: #9a9aa3; font-size: 15px; line-height: 1.4; }
      .row { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 26px; padding: 22px 26px; border-radius: 18px; }
      .row.two { padding: 0; gap: 20px; align-items: stretch; }
      .row.tight { gap: 20px; flex: 1; }
      .wall { background: linear-gradient(135deg, #31445c, #1d2a3c 60%, #3a2f4d); }
      .wall.pale { background: linear-gradient(135deg, #e9eef5, #cfd9e6 60%, #e8dff0); }
      .wall.pale .label { color: #445; }
      .cell { text-align: center; }
      .pic { display: flex; justify-content: center; }
      .label { font-size: 13px; color: #c6ccd6; margin-top: 8px; max-width: 264px; }
      img { display: block; }
    </style>`);
    document.body.style.cssText = '';
    document.body.innerHTML = html;
  }, {
    files: xml, pngs, name: NAME,
    facts: `The flame is ${(flame.right - flame.left).toFixed(1)} wide and ${(flame.bottom - flame.top).toFixed(1)} tall on the 108 sheet; ` +
      `its farthest point is ${flame.reach.toFixed(1)} from the centre, inside the always-visible circle (33) by ${(SAFE_RADIUS - flame.reach).toFixed(1)}.`
  });
  await page.screenshot({ path: path.join(HERE, drawn + 'preview.png'), fullPage: true });
  await browser.close();
  console.log(`${NAME}: icon written. Preview: tools/icon/${drawn}preview.png`);
}

main().catch((error) => { console.error(error); process.exit(1); });

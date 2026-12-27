// Node unit tests for core.js. Run: NODE_PATH=<dir with opentype.js, xlsx> node test/test-core.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const opentype = require('opentype.js');
const C = require('../core.js');
const root = path.join(__dirname, '..');
const load = f => { const b = fs.readFileSync(path.join(root, 'fonts', f)); return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const fonts = { graduate: load('graduate.woff'), oswald: load('oswald-bold.woff') };
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('csv with header and quotes', () => {
  const r = C.parseRosterText('Player Name;Jersey No;Size\n"D\'Souza, Neel";21;m\nKhan;11;L\n');
  assert.equal(r.players.length, 2);
  assert.equal(r.players[0].name, "D'Souza, Neel");
  assert.equal(r.players[0].number, '21');
  assert.equal(r.players[0].size, 'M');
});
t('csv without header guesses columns', () => {
  const r = C.parseRosterText('7,SHARMA,M\n10,PATEL,L\n4,MEHTA,S\n');
  assert.equal(r.headerFound, false);
  assert.deepEqual(r.players.map(p => [p.name, p.number, p.size]), [['SHARMA', '7', 'M'], ['PATEL', '10', 'L'], ['MEHTA', '4', 'S']]);
});
t('xlsx rows (numbers as numbers, extra column kept)', () => {
  const XLSX = require('xlsx');
  const wb = XLSX.readFile(path.join(root, 'samples/sample-roster.xlsx'));
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false });
  const r = C.rowsToPlayers(rows);
  assert.equal(r.players.length, 14);
  assert.equal(r.players[5].name, 'Arjun Venkataraghavan');
  assert.equal(r.players[5].number, '18');
  assert.equal(r.players[5].qty, 1);
});
const el = { id: 'n', field: 'name', x: 100, y: 50, height: 60, maxWidth: 300, tracking: 4, fit: 'squeeze', minSqueeze: 0.6, upper: true, fill: '#fff', outlines: [{ color: '#000', width: 3 }] };
t('layout: cap height and centre match the settings', () => {
  const l = C.layoutText(fonts.oswald, 'HELL', Object.assign({}, el, { maxWidth: 0 }), 1);
  assert.ok(Math.abs(l.bbox.h - 60) < 1.5, 'height ' + l.bbox.h);
  assert.ok(Math.abs(l.bbox.x + l.bbox.w / 2 - 100) < 0.5, 'centre x');
  assert.ok(Math.abs(l.bbox.y + l.bbox.h / 2 - 50) < 1, 'centre y ' + (l.bbox.y + l.bbox.h / 2));
});
t('layout: long name squeezed to max width, height kept', () => {
  const l = C.layoutText(fonts.graduate, 'Venkataraghavan', Object.assign({}, el, { maxWidth: 600 }), 1);
  assert.ok(l.squeeze < 1 && l.squeeze >= 0.6 && l.shrink === 1);
  assert.ok(l.bbox.w <= 600.5, 'width ' + l.bbox.w);
  assert.ok(Math.abs(l.bbox.h - 60) < 2);
});
t('layout: past the squeeze limit it shrinks too', () => {
  const l = C.layoutText(fonts.graduate, 'Venkataraghavan', el, 1);
  assert.equal(l.squeeze, 0.6); assert.ok(l.shrink < 1); assert.ok(l.bbox.w <= 300.5);
});
t('layout: shrink mode keeps proportions', () => {
  const l = C.layoutText(fonts.graduate, 'Venkataraghavan', Object.assign({}, el, { fit: 'shrink' }), 1);
  assert.equal(l.squeeze, 1); assert.ok(l.shrink < 1); assert.ok(l.bbox.w <= 300.5);
});
t('layout: arc bends the ends down', () => {
  const flat = C.layoutText(fonts.oswald, 'ARCHED', Object.assign({}, el, { maxWidth: 0 }), 1);
  const arc = C.layoutText(fonts.oswald, 'ARCHED', Object.assign({}, el, { maxWidth: 0, arc: 250 }), 1);
  assert.ok(arc.bbox.h > flat.bbox.h + 5, 'arched text spans more height');
});
t('layout: grading scales height', () => {
  const l = C.layoutText(fonts.oswald, '23', Object.assign({}, el, { field: 'number', maxWidth: 0 }), 1.1);
  assert.ok(Math.abs(l.bbox.h - 66) < 1.5, 'h ' + l.bbox.h);
});
t('missing glyphs reported', () => {
  assert.deepEqual(C.missingChars(fonts.oswald, 'ÅSHA शर्मा').slice(0, 1).length, 1);
});
const svgText = C.sanitizeSvg(fs.readFileSync(path.join(root, 'samples/sample-jersey.svg'), 'utf8'));
const info = C.svgInfo(svgText);
t('template size read from Corel-style SVG', () => {
  assert.equal(Math.round(info.widthMm), 1300); assert.equal(Math.round(info.heightMm), 800);
  assert.deepEqual(info.viewBox, [0, 0, 13000, 8000]);
});
t('sanitize strips scripts and handlers', () => {
  const s = C.sanitizeSvg('<svg onload="x()"><script>alert(1)</script><a href="javascript:x"><rect onclick="y"/></a></svg>');
  assert.ok(!/script|onload|onclick|javascript/.test(s), s);
});
const job = {
  template: Object.assign({ kind: 'svg', svgText }, info),
  elements: [Object.assign({}, el, { x: 975, y: 250, height: 55, maxWidth: 360 }), { id: 'b', field: 'number', x: 975, y: 430, height: 200, maxWidth: 380, fill: '#fff', outlines: [{ color: '#F26B1D', width: 4 }, { color: '#0B1B30', width: 3 }] }],
  players: C.parseRosterText(fs.readFileSync(path.join(root, 'samples/sample-roster.csv'), 'utf8')).players,
  gradingOn: true, grading: C.DEFAULT_GRADING, labels: true,
};
t('player SVG is well formed and has outlined paths, no live text from us', () => {
  const s = C.playerSVG(job, job.players[0], 0, fonts, { labelFont: fonts.oswald });
  assert.ok(s.startsWith('<svg') && s.endsWith('</svg>'));
  assert.ok(s.includes('id="player"'));
  assert.ok((s.match(/<path d="M/g) || []).length >= 5);
  fs.writeFileSync('/tmp/test-player.svg', s);
});
t('namespaced templates stay valid XML (Illustrator / Inkscape prefixes)', () => {
  const src = C.sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg" xmlns:i="http://ns.adobe.com/AdobeIllustrator/10.0/" width="10mm" height="10mm" viewBox="0 0 10 10"><metadata><x:x xmlns:x="adobe:ns:meta/"/></metadata><g i:extraneous="self"><rect width="5" height="5"/></g></svg>');
  const m = C.templateMarkup(Object.assign({ kind: 'svg', svgText: src }, C.svgInfo(src)));
  assert.ok(/<g id="template" xmlns:i=/.test(m), m);
  assert.ok(!/metadata/.test(m));
});
t('file names', () => { assert.equal(C.playerFileBase(job.players[13], 13), '14_No21_NEEL-D-SOUZA_M'); });
t('roster checks: duplicates and fit', () => {
  const j = Object.assign({}, job, { players: job.players.concat([{ name: 'X', number: '7', size: 'M', qty: 1, extra: {} }]) });
  const iss = C.checkRoster(j, fonts);
  assert.ok(iss[14].some(i => /also on row 1/.test(i.msg)));
  assert.ok(iss[5].some(i => /fitted/.test(i.msg)));
});
t('gang sheet: no overlaps, inside the width, all pieces placed', () => {
  const sheets = C.gangLayout(job, fonts, { width: 600, gap: 8, margin: 10, labels: true, maxLength: 1000 });
  const items = sheets.flatMap(s => s.items);
  assert.equal(items.length, 28);
  for (const s of sheets) for (let i = 0; i < s.items.length; i++) {
    const a = s.items[i];
    assert.ok(a.x >= 10 && a.x + a.w <= 590 + 1e-6, 'inside width');
    assert.ok(a.y + a.h <= 1000);
    for (let j = i + 1; j < s.items.length; j++) {
      const b = s.items[j];
      const sep = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
      assert.ok(sep, 'overlap ' + i + ' ' + j);
    }
  }
  fs.writeFileSync('/tmp/test-gang.svg', C.gangSVG(sheets[0], { labels: true }, fonts.oswald));
});
console.log(n + ' tests passed');

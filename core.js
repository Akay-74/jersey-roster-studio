/* Jersey Roster Studio: core logic.
 * Pure functions, no DOM. Works in the browser (window.JerseyCore) and in Node (require).
 * All geometry is in millimetres. Text is turned into outlines with opentype.js,
 * so exported files never depend on the printer's installed fonts.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JerseyCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- roster ----------

  const HEADER_ALIASES = {
    name: ['name', 'player', 'playername', 'player name', 'surname', 'last name', 'lastname', 'naam', 'jersey name', 'print name', 'back name'],
    number: ['number', 'no', 'no.', 'num', '#', 'jersey', 'jersey no', 'jersey number', 'jersey no.', 'shirt number', 'nr'],
    size: ['size', 'sz', 'jersey size', 'shirt size'],
    qty: ['qty', 'quantity', 'pcs', 'count'],
  };

  function detectDelimiter(text) {
    const first = text.split(/\r?\n/).find(l => l.trim()) || '';
    const counts = { ',': 0, ';': 0, '\t': 0 };
    let inQ = false;
    for (const ch of first) {
      if (ch === '"') inQ = !inQ;
      else if (!inQ && ch in counts) counts[ch]++;
    }
    let best = ',';
    for (const d of Object.keys(counts)) if (counts[d] > counts[best]) best = d;
    return best;
  }

  function parseCSV(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    const d = detectDelimiter(text);
    const rows = [];
    let row = [], cell = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false;
        } else cell += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === d) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => String(c).trim() !== ''));
  }

  function norm(s) { return String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' '); }

  /** rows: array of arrays (from CSV or a spreadsheet). Returns {players, columns, headerFound}. */
  function rowsToPlayers(rows) {
    rows = (rows || []).map(r => (r || []).map(c => (c == null ? '' : String(c).trim())));
    rows = rows.filter(r => r.some(c => c !== ''));
    if (!rows.length) return { players: [], columns: [], headerFound: false };
    const head = rows[0].map(norm);
    const map = {};
    head.forEach((h, i) => {
      for (const key of Object.keys(HEADER_ALIASES)) {
        if (map[key] === undefined && HEADER_ALIASES[key].includes(h)) map[key] = i;
      }
    });
    let headerFound = map.name !== undefined || map.number !== undefined;
    let body = rows;
    const columns = [];
    if (headerFound) {
      body = rows.slice(1);
      head.forEach((h, i) => {
        const known = Object.keys(map).find(k => map[k] === i);
        columns.push(known || rows[0][i] || ('col' + (i + 1)));
      });
    } else {
      // No header: guess. A column that is mostly 1-3 digit numbers is the number column.
      const width = Math.max(...rows.map(r => r.length));
      const isNum = i => rows.filter(r => /^\d{1,3}$/.test(r[i] || '')).length >= rows.length * 0.6;
      const isSize = i => rows.filter(r => /^(\d?x{0,3}[sml]|x{1,3}l|\dxl|youth.*|y[sml]|\d{2})$/i.test(r[i] || '')).length >= rows.length * 0.6;
      for (let i = 0; i < width; i++) {
        if (map.number === undefined && isNum(i)) map.number = i;
        else if (map.name === undefined && !isNum(i)) map.name = i;
        else if (map.size === undefined && isSize(i)) map.size = i;
      }
      for (let i = 0; i < width; i++) {
        const known = Object.keys(map).find(k => map[k] === i);
        columns.push(known || ('col' + (i + 1)));
      }
    }
    const players = body.map(r => {
      const p = { name: '', number: '', size: '', qty: 1, extra: {} };
      columns.forEach((c, i) => {
        const v = r[i] == null ? '' : String(r[i]).trim();
        if (c === 'name') p.name = v;
        else if (c === 'number') p.number = v.replace(/\.0+$/, '');
        else if (c === 'size') p.size = v.toUpperCase();
        else if (c === 'qty') p.qty = Math.max(1, parseInt(v, 10) || 1);
        else if (v !== '') p.extra[c] = v;
      });
      return p;
    }).filter(p => p.name || p.number);
    return { players, columns, headerFound };
  }

  function parseRosterText(text) { return rowsToPlayers(parseCSV(text)); }

  function rosterToCSV(players, extraCols) {
    extraCols = extraCols || [];
    const esc = v => {
      v = String(v == null ? '' : v);
      return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    };
    const lines = [['name', 'number', 'size', 'qty'].concat(extraCols).join(',')];
    for (const p of players) lines.push([p.name, p.number, p.size, p.qty || 1].concat(extraCols.map(c => (p.extra || {})[c] || '')).map(esc).join(','));
    return lines.join('\n') + '\n';
  }

  // ---------- text layout ----------

  function fieldValue(player, field) {
    if (field === 'name') return player.name || '';
    if (field === 'number') return player.number == null ? '' : String(player.number);
    if (field === 'size') return player.size || '';
    return (player.extra && player.extra[field]) || '';
  }

  function refHeightUnits(font, refChars) {
    for (const ch of refChars) {
      const g = font.charToGlyph(ch);
      if (g && g.index > 0) {
        const bb = g.getBoundingBox();
        if (bb && bb.y2 > 0) return bb.y2;
      }
    }
    const os2 = font.tables && font.tables.os2;
    if (os2 && os2.sCapHeight > 0) return os2.sCapHeight;
    return font.unitsPerEm * 0.7;
  }

  function missingChars(font, text) {
    const out = [];
    for (const ch of Array.from(text)) {
      if (ch === ' ') continue;
      const g = font.charToGlyph(ch);
      if (!g || g.index === 0) if (!out.includes(ch)) out.push(ch);
    }
    return out;
  }

  const f3 = n => (Math.round(n * 1000) / 1000).toString();

  /**
   * Lay out one text element for one value.
   * el: {x, y, height, maxWidth, tracking, arc, fit, minSqueeze, upper, field}
   * scale: size grading factor (multiplies height and maxWidth).
   * Returns {d, bbox:{x,y,w,h}, squeeze, shrink, text, missing}
   */
  function layoutText(font, value, el, scale) {
    scale = scale || 1;
    let text = String(value == null ? '' : value);
    if (el.upper !== false) text = text.toUpperCase();
    text = text.replace(/\s+/g, ' ').trim();
    const h = (el.height || 50) * scale;
    const maxW = (el.maxWidth || 0) * scale;
    const res = { d: '', bbox: null, squeeze: 1, shrink: 1, text, missing: [] };
    if (!text || !font) return res;
    res.missing = missingChars(font, text);

    const isNum = /^[0-9]+$/.test(text);
    const refU = refHeightUnits(font, isNum ? ['0', '8', 'H'] : ['H', 'E', 'X', '0']);
    const fontSize = h * font.unitsPerEm / refU; // mm per em
    const k = fontSize / font.unitsPerEm;
    const track = (el.tracking || 0) / 100 * h;

    const glyphs = font.stringToGlyphs(text);
    const pos = [];
    let x = 0;
    for (let i = 0; i < glyphs.length; i++) {
      const g = glyphs[i];
      pos.push(x);
      x += (g.advanceWidth || 0) * k;
      if (i < glyphs.length - 1) {
        x += font.getKerningValue(g, glyphs[i + 1]) * k + track;
      }
    }
    // Ink extent (not advance) so centering is visual.
    let inkL = Infinity, inkR = -Infinity;
    glyphs.forEach((g, i) => {
      const bb = g.getBoundingBox();
      if (bb.x1 === bb.x2) return;
      inkL = Math.min(inkL, pos[i] + bb.x1 * k);
      inkR = Math.max(inkR, pos[i] + bb.x2 * k);
    });
    if (!isFinite(inkL)) { inkL = 0; inkR = x; }
    const W = inkR - inkL;

    let sx = 1, s = 1;
    if (maxW > 0 && W > maxW) {
      if ((el.fit || 'squeeze') === 'squeeze') {
        const minSq = el.minSqueeze || 0.6;
        sx = Math.max(minSq, maxW / W);
        if (W * sx > maxW) s = maxW / (W * sx);
      } else {
        s = maxW / W;
      }
    }
    res.squeeze = sx; res.shrink = s;
    const R = Number(el.arc) || 0;
    const cx = el.x, cy = el.y;
    const midX = (inkL + inkR) / 2;

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const parts = [];
    glyphs.forEach((g, i) => {
      const path = g.getPath(pos[i], 0, fontSize);
      if (!path.commands.length) return;
      const bb = g.getBoundingBox();
      const gc = pos[i] + ((bb.x1 + bb.x2) / 2) * k; // glyph centre x in layout space
      let tf;
      if (!R) {
        // py is already in mm (getPath scales font units); cap height spans -h..0
        tf =(px, py) => [cx + (px - midX) * sx * s, cy + s * (py + h / 2)];
      } else {
        const u = (gc - midX) * sx * s;
        const th = u / R;
        const cos = Math.cos(th), sin = Math.sin(th);
        const ox = cx + R * sin, oy = cy + R - R * cos;
        tf = (px, py) => {
          const dx = (px - gc) * sx * s, dy = s * (py + h / 2);
          return [ox + dx * cos - dy * sin, oy + dx * sin + dy * cos];
        };
      }
      const seg = [];
      for (const c of path.commands) {
        const pt = (X, Y) => {
          const [a, b] = tf(X, Y);
          if (a < minX) minX = a; if (a > maxX) maxX = a;
          if (b < minY) minY = b; if (b > maxY) maxY = b;
          return f3(a) + ' ' + f3(b);
        };
        if (c.type === 'M') seg.push('M' + pt(c.x, c.y));
        else if (c.type === 'L') seg.push('L' + pt(c.x, c.y));
        else if (c.type === 'Q') seg.push('Q' + pt(c.x1, c.y1) + ' ' + pt(c.x, c.y));
        else if (c.type === 'C') seg.push('C' + pt(c.x1, c.y1) + ' ' + pt(c.x2, c.y2) + ' ' + pt(c.x, c.y));
        else if (c.type === 'Z') seg.push('Z');
      }
      parts.push(seg.join(''));
    });
    res.d = parts.join('');
    if (isFinite(minX)) res.bbox = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    return res;
  }

  function escXml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }

  /** Total outline thickness on one side (mm). */
  function outlineTotal(el, scale) {
    return (el.outlines || []).filter(o => o && o.width > 0).reduce((a, o) => a + o.width, 0) * (el.scaleOutlines === false ? 1 : (scale || 1));
  }

  /** SVG markup (a <g>) for one laid-out element: outer outlines first, fill on top. */
  function elementMarkup(el, lay, scale, idPrefix) {
    if (!lay.d) return '';
    const outs = (el.outlines || []).filter(o => o && o.width > 0);
    const sc = el.scaleOutlines === false ? 1 : (scale || 1);
    const join = el.join || 'miter';
    let acc = 0;
    const widths = outs.map(o => (acc += o.width * sc));
    let m = '<g id="' + escXml(idPrefix || el.id || 'text') + '">';
    for (let i = outs.length - 1; i >= 0; i--) {
      m += '<path d="' + lay.d + '" fill="' + escXml(outs[i].color) + '" stroke="' + escXml(outs[i].color) + '" stroke-width="' + f3(widths[i] * 2) +
        '" stroke-linejoin="' + join + '" stroke-miterlimit="4"/>';
    }
    m += '<path d="' + lay.d + '" fill="' + escXml(el.fill || '#000000') + '"/>';
    return m + '</g>';
  }

  // ---------- template ----------

  const UNIT_MM = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, '': 25.4 / 96 };

  function parseLength(v) {
    const m = /^\s*([\d.]+)\s*(mm|cm|in|pt|pc|px)?\s*$/i.exec(String(v || ''));
    if (!m) return null;
    return parseFloat(m[1]) * UNIT_MM[(m[2] || '').toLowerCase()];
  }

  /** Read size info from SVG source text (no DOM needed). */
  function svgInfo(svgText) {
    const open = /<svg\b[^>]*>/i.exec(svgText);
    if (!open) throw new Error('This file has no <svg> element.');
    const tag = open[0];
    const attr = n => { const m = new RegExp('\\s' + n + '\\s*=\\s*["\']([^"\']*)["\']', 'i').exec(tag); return m ? m[1] : null; };
    let vb = (attr('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const wmm = parseLength(attr('width')), hmm = parseLength(attr('height'));
    if (vb.length !== 4 || vb.some(isNaN)) {
      const w = parseFloat(attr('width')) || 1000, h = parseFloat(attr('height')) || 1000;
      vb = [0, 0, w, h];
    }
    let w = wmm, hh = hmm;
    if (!w && !hh) { w = vb[2] * UNIT_MM.px; hh = vb[3] * UNIT_MM.px; }
    else if (!w) w = hh * vb[2] / vb[3];
    else if (!hh) hh = w * vb[3] / vb[2];
    return { viewBox: vb, widthMm: w, heightMm: hh, unitsGuessed: !wmm && !hmm };
  }

  /** Remove scripts and event handlers from user SVG before we embed it anywhere. */
  function sanitizeSvg(svgText) {
    return String(svgText)
      .replace(/<\?xml[^>]*\?>/gi, '')
      .replace(/<!DOCTYPE[^>[]*(\[[^\]]*\])?>/gi, '')
      .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
      .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '')
      .replace(/<metadata[\s\S]*?<\/metadata\s*>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
      .replace(/(href\s*=\s*["'])\s*javascript:[^"']*/gi, '$1#')
      .trim();
  }

  /** Inner markup of a template SVG, placed into a W×H mm page. */
  function templateMarkup(tpl) {
    if (!tpl) return '';
    if (tpl.kind === 'raster') {
      return '<image x="0" y="0" width="' + f3(tpl.widthMm) + '" height="' + f3(tpl.heightMm) + '" preserveAspectRatio="none" href="' + tpl.dataUrl + '" xlink:href="' + tpl.dataUrl + '"/>';
    }
    const src = tpl.svgText;
    const open = /<svg\b[^>]*>/i.exec(src);
    const close = src.lastIndexOf('</svg');
    const inner = src.slice(open.index + open[0].length, close);
    const vb = tpl.viewBox;
    const sx = tpl.widthMm / vb[2], sy = tpl.heightMm / vb[3];
    // Keep namespace declarations (Illustrator i:, Inkscape sodipodi:, …) or the markup stops being valid XML.
    const ns = (open[0].match(/\sxmlns:[\w.-]+\s*=\s*("[^"]*"|'[^']*')/g) || []).filter(a => !/xmlns:xlink\b/.test(a)).join('');
    return '<g id="template"' + ns + ' transform="scale(' + f3(sx) + ' ' + f3(sy) + ') translate(' + f3(-vb[0]) + ' ' + f3(-vb[1]) + ')">' + inner + '</g>';
  }

  // ---------- composing a player's page ----------

  function gradeFor(job, player) {
    const g = job.grading || {};
    const s = (player.size || '').toUpperCase();
    return job.gradingOn && g[s] ? Number(g[s]) : 1;
  }

  /** Lay out every element for one player. fonts: {id: opentypeFont}. */
  function layoutPlayer(job, player, fonts) {
    const scale = gradeFor(job, player);
    return (job.elements || []).filter(el => el.visible !== false).map(el => {
      const font = fonts[el.font] || fonts[Object.keys(fonts)[0]];
      const value = (el.prefix || '') + fieldValue(player, el.field) + (el.suffix || '');
      const lay = layoutText(font, fieldValue(player, el.field) ? value : '', el, scale);
      return { el, lay, scale };
    });
  }

  function labelMarkup(job, player, index, fonts, labelFont) {
    if (!job.labels || !labelFont) return '';
    const txt = [String(index + 1).padStart(2, '0'), player.number ? '#' + player.number : '', player.name, player.size].filter(Boolean).join('  ');
    const lay = layoutText(labelFont, txt, { x: 0, y: 0, height: 5, upper: true }, 1);
    if (!lay.bbox) return '';
    const dx = 8 - lay.bbox.x, dy = job.template.heightMm - 8 - (lay.bbox.y + lay.bbox.h);
    return '<g id="label" transform="translate(' + f3(dx) + ' ' + f3(dy) + ')"><path d="' + lay.d + '" fill="#6b7280"/></g>';
  }

  function playerSVG(job, player, index, fonts, opts) {
    opts = opts || {};
    const t = job.template;
    const lays = layoutPlayer(job, player, fonts);
    let body = '';
    lays.forEach(({ el, lay, scale }, i) => { body += elementMarkup(el, lay, scale, (el.field + '-' + (i + 1)).replace(/[^\w-]/g, '_')); });
    const title = escXml([player.number, player.name, player.size].filter(Boolean).join(' · '));
    return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + f3(t.widthMm) + 'mm" height="' + f3(t.heightMm) +
      'mm" viewBox="0 0 ' + f3(t.widthMm) + ' ' + f3(t.heightMm) + '"><title>' + title + '</title>' +
      (opts.noTemplate ? '' : templateMarkup(t)) + '<g id="player">' + body + '</g>' + labelMarkup(job, player, index, fonts, opts.labelFont) + '</svg>';
  }

  function safeName(s) {
    return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  }

  function playerFileBase(player, index) {
    return [String(index + 1).padStart(2, '0'), player.number ? 'No' + safeName(player.number) : '', safeName(String(player.name || '').toUpperCase()), safeName(player.size)].filter(Boolean).join('_');
  }

  // ---------- checks ----------

  function checkRoster(job, fonts) {
    const issues = [];
    const seen = {};
    (job.players || []).forEach((p, i) => {
      const list = [];
      if (!p.name && (job.elements || []).some(e => e.field === 'name' && e.visible !== false)) list.push({ level: 'warn', msg: 'No name' });
      if (!p.number && (job.elements || []).some(e => e.field === 'number' && e.visible !== false)) list.push({ level: 'warn', msg: 'No number' });
      if (p.number) {
        if (seen[p.number] !== undefined) list.push({ level: 'warn', msg: 'Number ' + p.number + ' also on row ' + (seen[p.number] + 1) });
        else seen[p.number] = i;
      }
      if (job.gradingOn && p.size && !(job.grading || {})[p.size.toUpperCase()]) list.push({ level: 'info', msg: 'Size ' + p.size + ' not in grading, printed at 100%' });
      if (fonts) {
        layoutPlayer(job, p, fonts).forEach(({ el, lay }) => {
          if (lay.missing.length) list.push({ level: 'error', msg: 'Font has no ' + lay.missing.join(' ') });
          if (lay.squeeze < 0.999 || lay.shrink < 0.999) {
            const pct = Math.round(lay.squeeze * lay.shrink * 100);
            list.push({ level: pct < 70 ? 'warn' : 'info', msg: (el.label || el.field) + ' fitted to ' + pct + '%' });
          }
        });
      }
      issues.push(list);
    });
    return issues;
  }

  function sizeSummary(players) {
    const out = {};
    (players || []).forEach(p => { const s = (p.size || '-').toUpperCase(); out[s] = (out[s] || 0) + (p.qty || 1); });
    return out;
  }

  // ---------- gang sheet ----------

  /**
   * Pack every enabled element of every player onto sheets of a fixed width.
   * Keeps roster order (shops press player by player). Returns [{width, height, items:[{player, index, el, lay, x, y, w, h}]}].
   */
  function gangLayout(job, fonts, opt) {
    const W = opt.width, gap = opt.gap == null ? 8 : opt.gap, margin = opt.margin == null ? 10 : opt.margin, maxLen = opt.maxLength || 0;
    const labelH = opt.labels ? 4 : 0;
    const pieces = [];
    (job.players || []).forEach((p, idx) => {
      const qty = Math.max(1, p.qty || 1);
      for (let q = 0; q < qty; q++) {
        layoutPlayer(job, p, fonts).forEach(({ el, lay, scale }) => {
          if (!lay.bbox || el.gang === false) return;
          const o = outlineTotal(el, scale);
          pieces.push({ player: p, index: idx, el, lay, scale, bx: lay.bbox.x - o, by: lay.bbox.y - o, w: lay.bbox.w + 2 * o, h: lay.bbox.h + 2 * o + labelH + (labelH ? 1.5 : 0) });
        });
      }
    });
    const sheets = [];
    let sheet = null, x = margin, y = margin, rowH = 0;
    const newSheet = () => { sheet = { width: W, height: 0, items: [] }; sheets.push(sheet); x = margin; y = margin; rowH = 0; };
    newSheet();
    for (const pc of pieces) {
      if (pc.w > W - 2 * margin) throw new Error('"' + pc.lay.text + '" is ' + Math.ceil(pc.w) + ' mm wide. Make the roll at least ' + Math.ceil(pc.w + 2 * margin) + ' mm wide or lower that max width.');
      if (x + pc.w > W - margin && x > margin) { x = margin; y += rowH + gap; rowH = 0; }
      if (maxLen && y + pc.h > maxLen - margin && sheet.items.length) { newSheet(); }
      sheet.items.push(Object.assign({}, pc, { x, y }));
      x += pc.w + gap;
      rowH = Math.max(rowH, pc.h);
      sheet.height = Math.max(sheet.height, y + rowH + margin);
    }
    return sheets.filter(s => s.items.length);
  }

  function gangSVG(sheet, opt, labelFont) {
    let body = '';
    for (const it of sheet.items) {
      const dx = it.x - it.bx, dy = it.y - it.by;
      body += '<g transform="translate(' + f3(dx) + ' ' + f3(dy) + ')">' + elementMarkup(it.el, it.lay, it.scale, 'p' + (it.index + 1) + '-' + it.el.field) + '</g>';
      if (opt.labels && labelFont) {
        const t = [it.player.number ? '#' + it.player.number : '', it.player.name, it.player.size].filter(Boolean).join(' ');
        const lay = layoutText(labelFont, t, { x: 0, y: 0, height: 3, upper: true }, 1);
        if (lay.bbox) body += '<path transform="translate(' + f3(it.x - lay.bbox.x) + ' ' + f3(it.y + it.h - 0.5 - (lay.bbox.y + lay.bbox.h)) + ')" d="' + lay.d + '" fill="#888888"/>';
      }
    }
    const W = sheet.width, H = sheet.height;
    const inner = opt.mirror ? '<g transform="translate(' + f3(W) + ' 0) scale(-1 1)">' + body + '</g>' : body;
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + f3(W) + 'mm" height="' + f3(H) + 'mm" viewBox="0 0 ' + f3(W) + ' ' + f3(H) + '">' + inner + '</svg>';
  }

  // ---------- defaults ----------

  const DEFAULT_GRADING = { XS: 0.88, S: 0.92, M: 0.96, L: 1, XL: 1.04, '2XL': 1.08, XXL: 1.08, '3XL': 1.12, '4XL': 1.16 };

  return {
    parseCSV, rowsToPlayers, parseRosterText, rosterToCSV,
    layoutText, elementMarkup, outlineTotal, missingChars, fieldValue,
    svgInfo, sanitizeSvg, templateMarkup, parseLength,
    layoutPlayer, playerSVG, playerFileBase, safeName, gradeFor,
    checkRoster, sizeSummary, gangLayout, gangSVG,
    DEFAULT_GRADING, escXml,
  };
});

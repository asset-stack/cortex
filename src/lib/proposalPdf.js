// A proposal as a designed PDF (docs/PHASE2.md §49, §61), in the look of AssetStack's proposals: a blue cover with the
// headline and figures, then each section on its own page (an amber-marked eyebrow, a big heading, lead and body text,
// a blue band of figures, cards as a list, a grid, boxes or rollout stages, a table, a callout), the pricing from the
// line items, and a closing band with the contact line. Drawn with pdf-lib from proposalModel() (src/lib/proposals.js),
// the same model the email uses. Reached only through import(), so pdf-lib stays in its own chunk. Pure (relative
// imports), so the Node tests render it too.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { proposalModel } from './proposals.js';
import { winAnsi } from './invoicePdf.js';

const W = 595.28;
const H = 841.89; // A4
const M = 48;
const R = W - M;
const CW = R - M; // content width
const TOP = H - 64;
const BOTTOM = 76; // above the footer
const BLUE = rgb(0.02, 0.02, 0.78);
const AMBER = rgb(0.96, 0.72, 0.18);
const INK = rgb(0.05, 0.05, 0.09);
const BODY = rgb(0.2, 0.21, 0.25);
const GREY = rgb(0.42, 0.44, 0.5);
const RULE = rgb(0.88, 0.89, 0.92);
const LIGHT = rgb(0.955, 0.96, 0.975);
const PILL = rgb(0.88, 0.9, 1);
const PALE = rgb(0.8, 0.82, 1);
const DEEP_RULE = rgb(0.35, 0.35, 0.9);
const WHITE = rgb(1, 1, 1);

/** The proposal as PDF bytes. */
export async function proposalPdf(input = {}) {
  const m = proposalModel(input);
  const d = m.doc;
  const doc = await PDFDocument.create();
  const F = { r: await doc.embedFont(StandardFonts.Helvetica), b: await doc.embedFont(StandardFonts.HelveticaBold) };
  const width = (t, size, bold) => (bold ? F.b : F.r).widthOfTextAtSize(winAnsi(t), size);
  // Lines that fit `w`; line breaks kept, a word longer than a line broken.
  const wrap = (t, size, w, bold) => {
    const out = [];
    String(t ?? '').split(/\r\n|[\n\r]/).forEach((para) => {
      let line = '';
      winAnsi(para).replace(/ +/g, ' ').trim().split(' ').forEach((word) => {
        const joined = line ? `${line} ${word}` : word;
        if (width(joined, size, bold) <= w) { line = joined; return; }
        if (line) out.push(line);
        line = '';
        for (const ch of word) {
          if (line && width(line + ch, size, bold) > w) { out.push(line); line = ''; }
          line += ch;
        }
      });
      out.push(line);
    });
    while (out.length && !out.at(-1)) out.pop();
    return out;
  };

  let page;
  let y = TOP;
  let tone = ''; // 'blue': the page is blue, the text white
  let n = 0; // page number
  const blue = () => tone === 'blue';
  const fg = () => (blue() ? WHITE : INK);
  const fgBody = () => (blue() ? WHITE : BODY);
  const fgMuted = () => (blue() ? PALE : GREY);
  const fgRule = () => (blue() ? DEEP_RULE : RULE);
  const text = (t, x, top, size, { bold = false, color = fg(), align = 'left', spacing = 0 } = {}) => {
    const s = winAnsi(t);
    if (!s) return;
    const base = top - size * 0.8;
    const font = bold ? F.b : F.r;
    const total = spacing ? [...s].reduce((a, ch) => a + width(ch, size, bold) + spacing, -spacing) : width(s, size, bold);
    let cx = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
    if (!spacing) { page.drawText(s, { x: cx, y: base, size, font, color }); return; }
    for (const ch of s) { page.drawText(ch, { x: cx, y: base, size, font, color }); cx += width(ch, size, bold) + spacing; }
  };
  const rect = (x, top, w, h, color, border) => page.drawRectangle({ x, y: top - h, width: w, height: h, color, ...(border ? { borderColor: border, borderWidth: 0.8 } : {}) });
  const rule = (x1, x2, at, color = fgRule(), thickness = 0.6) => page.drawLine({ start: { x: x1, y: at }, end: { x: x2, y: at }, thickness, color });
  const tick = (cx, top, color) => {
    page.drawLine({ start: { x: cx - 3.5, y: top - 6 }, end: { x: cx - 1, y: top - 8.6 }, thickness: 1.3, color });
    page.drawLine({ start: { x: cx - 1, y: top - 8.6 }, end: { x: cx + 4, y: top - 2.6 }, thickness: 1.3, color });
  };
  const pageNumber = (onBlue) => {
    rect(R - 18, 52, 18, 18, onBlue ? AMBER : BLUE);
    text(String(n).padStart(2, '0'), R - 9, 46.5, 7.5, { bold: true, color: onBlue ? INK : WHITE, align: 'center' });
  };
  const newPage = (t = tone) => {
    tone = t;
    page = doc.addPage([W, H]);
    n += 1;
    if (blue()) rect(0, H, W, H, BLUE);
    if (d.footer) text(d.footer.toUpperCase(), M, 46, 7, { spacing: 1.4, color: fgMuted() });
    pageNumber(blue());
    y = TOP;
  };
  const room = (h) => { if (y - h < BOTTOM) newPage(); };
  const paragraphs = (t, x, w, size, lead, opts = {}) => {
    String(t || '').split(/\n{2,}/).forEach((para, i) => {
      if (i) y -= lead * 0.55;
      wrap(para, size, w, opts.bold).forEach((l) => { room(lead); text(l, x, y, size, opts); y -= lead; });
    });
  };
  const label = (t) => { if (!t) return; room(64); // with room for what follows it
    text(t.toUpperCase(), M, y, 7.5, { bold: true, spacing: 1.5 }); y -= 18; };

  // A band of figures: amber values, small labels; on a white page it's a full-width blue band.
  const stats = (list, note) => {
    if (!list.length) return;
    const per = list.length > 4 ? 3 : 4;
    const colW = CW / per;
    const rows = [];
    for (let i = 0; i < list.length; i += per) rows.push(list.slice(i, i + per));
    const labelLines = rows.map((row) => Math.max(1, ...row.map((s) => wrap(s.label, 8.5, colW - 16).length)));
    const noteLines = note ? wrap(note, 9.5, CW) : [];
    const h = 22 + rows.reduce((a, _, i) => a + 30 + labelLines[i] * 11.5 + 16, 0) + (noteLines.length ? noteLines.length * 13.5 + 6 : 0) + 8;
    room(h + 10);
    if (!blue()) rect(0, y, W, h, BLUE);
    let top = y - 22;
    rows.forEach((row, ri) => {
      row.forEach((s, i) => {
        const x = M + i * colW;
        text(s.value, x, top, 22, { bold: true, color: AMBER });
        wrap(s.label, 8.5, colW - 16).forEach((l, j) => text(l, x, top - 30 - j * 11.5, 8.5, { color: WHITE }));
      });
      top -= 30 + labelLines[ri] * 11.5 + 16;
    });
    noteLines.forEach((l, j) => text(l, M, top - j * 13.5, 9.5, { color: WHITE }));
    y -= h + 24;
  };

  const cardsBlock = (s) => {
    if (!s.cards.length) return;
    label(s.cardsTitle);
    if (s.layout === 'list') {
      s.cards.forEach((c) => {
        const t = wrap(c.title, 10.5, CW, true);
        const b = wrap(c.text, 10, CW);
        room(18 + (c.label ? 12 : 0) + t.length * 14 + b.length * 14.5);
        rule(M, R, y);
        y -= 12;
        if (c.label) { text(c.label.toUpperCase(), M, y, 7, { bold: true, spacing: 1.2, color: fgMuted() }); y -= 12; }
        t.forEach((l) => { text(l, M, y, 10.5, { bold: true }); y -= 14; });
        if (b.length) y -= 2;
        b.forEach((l) => { text(l, M, y, 10, { color: fgBody() }); y -= 14.5; });
        y -= 6;
      });
      y -= 10;
      return;
    }
    const cols = s.layout === 'boxes' ? 2 : s.layout === 'stages' ? Math.min(4, Math.max(2, s.cards.length)) : 3;
    const gap = s.layout === 'grid' ? 22 : 14;
    const cw = (CW - gap * (cols - 1)) / cols;
    const pad = s.layout === 'grid' ? 0 : 14;
    const inner = cw - pad * 2;
    const titleSize = s.layout === 'boxes' ? 14 : s.layout === 'stages' ? 12 : 10.5;
    for (let i = 0; i < s.cards.length; i += cols) {
      const laid = s.cards.slice(i, i + cols).map((c) => {
        const t = wrap(c.title, titleSize, inner, true);
        const paras = (s.layout === 'stages' ? String(c.text || '').split('\n') : [c.text]).filter(Boolean).map((p) => wrap(p, 9.5, inner));
        const bodyH = paras.reduce((a, p) => a + p.length * 12.5 + (s.layout === 'stages' ? 6 : 0), 0);
        const h = (pad || 12) + (c.label ? 16 : 0) + t.length * (titleSize + 4) + (bodyH ? bodyH + 4 : 0) + (c.tag ? 26 : 0) + (pad || 6);
        return { c, t, paras, h };
      });
      const h = Math.max(s.layout === 'stages' ? 190 : 0, ...laid.map((x) => x.h));
      room(h + 12);
      laid.forEach(({ c, t, paras }, j) => {
        const x = M + j * (cw + gap);
        const hi = c.highlight && s.layout !== 'grid';
        if (s.layout === 'boxes') rect(x, y, cw, h, hi ? AMBER : blue() ? rgb(0.1, 0.1, 0.85) : LIGHT, blue() ? null : RULE);
        if (s.layout === 'stages') rect(x, y, cw, h, hi ? AMBER : blue() ? BLUE : WHITE, hi ? null : (blue() ? WHITE : INK));
        if (s.layout === 'grid') rule(x, x + cw, y);
        const ink = hi ? INK : fg();
        let cy = y - (pad || 12);
        if (c.label) {
          if (s.layout === 'boxes') text(c.label, x + pad, cy, 8.5, { color: hi ? INK : fgMuted() });
          else text(c.label.toUpperCase(), x + pad, cy, 7.5, { bold: true, spacing: 1.4, color: hi ? INK : fgMuted() });
          cy -= 16;
        }
        t.forEach((l) => { text(l, x + pad, cy, titleSize, { bold: true, color: ink }); cy -= titleSize + 4; });
        cy -= 4;
        paras.forEach((p) => { p.forEach((l) => { text(l, x + pad, cy, 9.5, { color: hi ? INK : fgBody() }); cy -= 12.5; }); if (s.layout === 'stages') cy -= 6; });
        if (c.tag) {
          const tag = c.tag.toUpperCase();
          cy -= 4;
          rect(x + pad, cy, Math.min(width(tag, 7, true) + 14, inner), 16, hi ? WHITE : PILL);
          text(tag, x + pad + 7, cy - 4.5, 7, { bold: true, color: BLUE });
        }
      });
      y -= h + (s.layout === 'grid' ? 10 : 14);
    }
    y -= 8;
  };

  const tableBlock = (head, rows, { title = '', firstBlue = false, numeric = false } = {}) => {
    if (!rows.length) return;
    if (title) { room(44); text(title, M, y, 13, { bold: true }); y -= 24; }
    const cols = Math.max(head.length, ...rows.map((r) => r.length));
    // `numeric` (the pricing): the first column takes the room, the rest are figures on the right.
    const short = (i) => !numeric && i > 0 && cols > 2 && rows.every((r) => String(r[i] || '').length <= 16);
    const fixed = numeric ? [0, 40, 104, 104] : Array.from({ length: cols }, (_, i) => (short(i) ? 84 : 0));
    const flex = fixed.filter((v) => !v).length || 1;
    const rest = CW - fixed.reduce((a, b) => a + b, 0);
    const widths = cols === 2 ? [CW * 0.4, CW * 0.6] : fixed.map((v) => v || rest / flex);
    const xs = widths.reduce((a, w) => [...a, a.at(-1) + w], [M]);
    const right = (i) => numeric && i > 0;
    const at = (i) => (short(i) ? xs[i] + widths[i] / 2 : right(i) ? xs[i + 1] : xs[i]);
    const align = (i) => (short(i) ? 'center' : right(i) ? 'right' : 'left');
    const drawHead = () => {
      if (!head.some(Boolean)) return;
      head.forEach((h, i) => text(h.toUpperCase(), at(i), y, 7, {
        bold: true, spacing: 1.2, align: align(i), color: i === 1 && cols === 2 ? (blue() ? AMBER : BLUE) : fgMuted(),
      }));
      y -= 14;
      rule(M, R, y, fg(), 0.9);
      y -= 10;
    };
    room(48);
    drawHead();
    rows.forEach((r) => {
      const cells = Array.from({ length: cols }, (_, i) => {
        const [first, ...more] = String(r[i] || '').split('\n');
        const w = widths[i] - 16;
        return { main: wrap(first, 9.5, w, i === 0), sub: more.length ? wrap(more.join(' '), 8.5, w) : [] };
      });
      const h = Math.max(13, ...cells.map((c) => c.main.length * 13 + c.sub.length * 11.5)) + 12;
      if (y - h < BOTTOM) { newPage(); drawHead(); }
      cells.forEach((c, i) => {
        const v = String(r[i] || '').trim();
        if (short(i) && (v === '✓' || v === '✔')) { tick(at(i), y, blue() ? AMBER : BLUE); return; }
        let cy = y;
        const color = i === 0 ? (firstBlue ? (blue() ? AMBER : BLUE) : fg()) : fgBody();
        c.main.forEach((l) => { text(l, at(i), cy, 9.5, { bold: i === 0, color, align: align(i) }); cy -= 13; });
        c.sub.forEach((l) => { text(l, xs[i], cy, 8.5, { color: fgMuted() }); cy -= 11.5; });
      });
      y -= h - 4;
      rule(M, R, y);
      y -= 10;
    });
    y -= 12;
  };

  const pricing = () => {
    tableBlock(['Item', 'Qty', 'Unit (ex GST)', 'Amount (ex GST)'], m.lines.map((l) => [l.desc, l.qty, l.unit, l.amount]), { title: 'What the subscription covers', firstBlue: true, numeric: true });
    room(m.totals.length * 20 + 16);
    m.totals.forEach(([k, v], i) => {
      const last = i === m.totals.length - 1;
      if (last) { rule(R - 230, R, y + 3, fg(), 1.1); y -= 6; }
      text(k, R - 230, y, last ? 11.5 : 10, { bold: last });
      text(v, R, y, last ? 11.5 : 10, { bold: last, align: 'right' });
      y -= last ? 24 : 17;
    });
    if (m.terms) { y -= 4; label('Terms'); paragraphs(m.terms, M, CW, 9, 13, { color: fgBody() }); y -= 10; }
  };

  // ── The cover: white strip with the wordmark and date line, then blue ──
  page = doc.addPage([W, H]);
  n = 1;
  tone = 'blue';
  rect(0, H - 86, W, H - 86, BLUE);
  text('Asset', M, H - 34, 21, { color: BLUE });
  text('Stack', M + width('Asset', 21), H - 34, 21, { bold: true, color: BLUE });
  text(d.eyebrow.toUpperCase(), R, H - 40, 7.5, { bold: true, spacing: 1.5, color: BLUE, align: 'right' });
  if (d.draft) text('DRAFT', R, H - 54, 7.5, { bold: true, spacing: 1.5, color: AMBER, align: 'right' });
  let cy = H * 0.64;
  wrap(d.headline.toUpperCase(), 38, CW * 0.92, true).forEach((l) => { text(l, M, cy, 38, { bold: true, color: WHITE }); cy -= 41; });
  cy -= 34;
  if (d.preparedFor) { text(d.preparedFor.toUpperCase(), M, cy, 8, { bold: true, spacing: 1.6, color: AMBER }); cy -= 22; }
  wrap(d.subtitle, 12.5, CW * 0.84).forEach((l) => { text(l, M, cy, 12.5, { color: WHITE }); cy -= 18; });
  if (d.attn) { cy -= 6; text(d.attn, M, cy, 9.5, { color: PALE }); }
  if (d.stats.length) {
    const colW = CW / 4;
    rule(M, R, 152, DEEP_RULE);
    d.stats.slice(0, 4).forEach((s, i) => {
      text(s.value, M + i * colW, 132, 22, { bold: true, color: AMBER });
      wrap(s.label, 8.5, colW - 14).forEach((l, j) => text(l, M + i * colW, 102 - j * 11.5, 8.5, { color: WHITE }));
    });
  }

  // ── Sections, each from a new page ──
  d.sections.forEach((s) => {
    newPage(s.tone === 'blue' ? 'blue' : '');
    if (s.eyebrow) {
      rect(M, y - 1.5, 6, 6, AMBER);
      text(s.eyebrow.toUpperCase(), M + 12, y, 7.5, { bold: true, spacing: 1.5 });
      y -= 24;
    }
    if (s.heading) { wrap(s.heading, 27, CW * 0.86, true).forEach((l) => { room(31); text(l, M, y, 27, { bold: true }); y -= 31; }); y -= 10; }
    if (s.lead) { paragraphs(s.lead, M, CW * 0.92, 12.5, 18); y -= 14; }
    if (s.body) { paragraphs(s.body, M, CW, 10, 14.5, { color: fgBody() }); y -= 20; }
    if (!s.statsLast) stats(s.stats, s.statsNote);
    cardsBlock(s);
    if (s.pricing) pricing();
    if (s.table) tableBlock(s.table.head, s.table.rows, { title: s.tableTitle });
    if (s.statsLast) stats(s.stats, s.statsNote);
    if (s.note) {
      const lines = wrap(s.note, 10.5, CW - 18, true);
      room(lines.length * 15 + 18);
      page.drawRectangle({ x: M, y: y - lines.length * 15 + 3, width: 2.5, height: lines.length * 15, color: AMBER });
      lines.forEach((l) => { text(l, M + 14, y, 10.5, { bold: true }); y -= 15; });
      y -= 18;
    }
    if (s.footnote) { paragraphs(s.footnote, M, CW, 8.5, 12, { color: fgMuted() }); y -= 8; }
  });

  // ── The closing band: wordmark and contact, at the foot of the last page (a new one when there's no room) ──
  if (y < 230 || blue()) newPage('');
  page.drawRectangle({ x: 0, y: 0, width: W, height: 172, color: BLUE });
  text('Asset', M, 124, 21, { color: WHITE });
  text('Stack', M + width('Asset', 21), 124, 21, { bold: true, color: WHITE });
  text(d.contact, M, 90, 9, { color: WHITE });
  pageNumber(true);

  const title = [m.title, m.meta.find(([k]) => k === 'Proposal')?.[1]].filter(Boolean).join(' ');
  doc.setTitle(title);
  doc.setAuthor(m.supplier.name);
  doc.setCreator('Cortex');
  doc.setProducer('Cortex');
  doc.setLanguage('en-AU');
  return doc.save();
}

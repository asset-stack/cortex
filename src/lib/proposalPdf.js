// A proposal as a PDF (the file that is emailed or downloaded, docs/PHASE2.md §49), drawn with pdf-lib from
// proposalModel(): the same model as the printed copy (PrintedProposal in src/components/crm/Proposals.jsx), so the two
// never disagree. Reached only through import(), so pdf-lib stays in its own chunk. Pure (relative imports), so the
// Node tests render it too.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { proposalModel } from './proposals.js';
import { winAnsi } from './invoicePdf.js';

const PAGE = [595.28, 841.89]; // A4
const MARGIN = 48;
const LEFT = MARGIN;
const RIGHT = PAGE[0] - MARGIN;
const WIDTH = RIGHT - LEFT;
const TOP = PAGE[1] - MARGIN;
const BOTTOM = MARGIN + 14; // room for the footer
const PAD = [6.2, 4.5];
const INK = rgb(0, 0, 0);
const GREY = rgb(0.4, 0.4, 0.4);
const RULE = rgb(0.75, 0.75, 0.75);
const T = {
  title: { bold: true, size: 22, lead: 26 },
  name: { bold: true, size: 11, lead: 15 },
  body: { size: 10, lead: 14 },
  label: { bold: true, size: 10, lead: 14 },
  heading: { bold: true, size: 8, lead: 12, color: GREY },
  big: { bold: true, size: 14, lead: 19 },
  head: { bold: true, size: 9, lead: 12 },
  cell: { size: 9.5, lead: 13 },
  total: { bold: true, size: 11.5, lead: 15 },
  foot: { size: 8, lead: 10, color: GREY },
};
// The lines table: Description takes what the number columns leave.
const COLS = [{ head: 'Description' }, { head: 'Qty', w: 40 }, { head: 'Unit price (ex GST)', w: 112 }, { head: 'Amount (ex GST)', w: 104 }];
const baseline = (top, s) => top - (s.lead - 0.925 * s.size) / 2 - 0.718 * s.size;

/** The proposal as PDF bytes (A4, Helvetica). Text flows onto new pages; the table's header repeats on each. */
export async function proposalPdf(input = {}) {
  const m = proposalModel(input);
  const doc = await PDFDocument.create();
  const fonts = { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
  const fontOf = (s) => (s.bold ? fonts.bold : fonts.regular);
  const widthOf = (t, s) => fontOf(s).widthOfTextAtSize(winAnsi(t), s.size);
  // Lines that fit `width`; line breaks kept, a word longer than a line broken.
  const wrap = (t, s, width) => {
    const fits = (x) => widthOf(x, s) <= width;
    const out = [];
    String(t ?? '').split(/\r\n|[\n\r\u2028\u2029]/).map((p) => winAnsi(p).replace(/ +/g, ' ').trim()).forEach((p) => {
      let line = '';
      p.split(' ').forEach((word) => {
        const joined = line ? `${line} ${word}` : word;
        if (fits(joined)) { line = joined; return; }
        if (line) out.push(line);
        line = '';
        for (const ch of word) {
          if (line && !fits(line + ch)) { out.push(line); line = ''; }
          line += ch;
        }
      });
      out.push(line);
    });
    while (out.length && !out.at(-1)) out.pop();
    return out;
  };

  const pages = [];
  let page;
  let y;
  const newPage = () => { page = doc.addPage(PAGE); pages.push(page); y = TOP; };
  const text = (t, x, top, s, align) => {
    const str = winAnsi(t);
    if (!str) return;
    page.drawText(str, { x: align === 'right' ? x - widthOf(str, s) : x, y: baseline(top, s), font: fontOf(s), size: s.size, color: s.color || INK });
  };
  const rule = (x1, x2, at, thickness = 0.6, color = RULE) => page.drawLine({ start: { x: x1, y: at }, end: { x: x2, y: at }, thickness, color });
  const room = (h) => { if (y - h < BOTTOM) newPage(); };
  // A paragraph, flowing across pages line by line.
  const para = (t, s, gapAfter = 0) => {
    wrap(t, s, WIDTH).forEach((l) => { room(s.lead); text(l, LEFT, y, s); y -= s.lead; });
    y -= gapAfter;
  };
  const section = (label) => { room(40); y -= 14; rule(LEFT, RIGHT, y); y -= 11; text(label.toUpperCase(), LEFT, y, T.heading); y -= T.heading.lead + 4; };

  newPage();
  // Header: title left, supplier right.
  const supplier = [[m.supplier.name, T.name], [m.supplier.abn, T.body], [m.supplier.address, T.body], [m.supplier.contact, T.body]]
    .flatMap(([t, s]) => wrap(t, s, WIDTH * 0.55).map((l) => [l, s]));
  text(m.title, LEFT, y, T.title);
  let sy = y;
  supplier.forEach(([l, s]) => { text(l, RIGHT, sy, s, 'right'); sy -= s.lead; });
  y = Math.min(y - T.title.lead, sy) - 26;

  // Prepared for (left), details (right).
  const keyW = Math.max(0, ...m.meta.map(([k]) => widthOf(k, T.label)));
  const valW = Math.max(0, ...m.meta.map(([, v]) => widthOf(v, T.body)));
  let my = y;
  m.meta.forEach(([k, v]) => { text(k, RIGHT - valW - 17 - keyW, my, T.label); text(v, RIGHT, my, T.body, 'right'); my -= T.body.lead + 1.7; });
  let py = y;
  text('PREPARED FOR', LEFT, py, T.heading);
  py -= T.heading.lead + 4;
  const forW = WIDTH - keyW - valW - 17 - 34;
  [[m.preparedFor.name, T.name], [m.preparedFor.attn, T.body]].forEach(([t, s]) => wrap(t, s, forW).forEach((l) => { text(l, LEFT, py, s); py -= s.lead; }));
  y = Math.min(my, py) - 24;

  if (m.heading) para(m.heading, T.big, 6);
  if (m.intro) para(m.intro, T.body, 10);
  y -= 6;

  // The lines table.
  const widths = COLS.map((c) => c.w || 0);
  widths[0] = WIDTH - widths.reduce((a, b) => a + b, 0);
  const xs = widths.reduce((e, w) => [...e, e.at(-1) + w], [LEFT]);
  const headH = T.head.lead + 2 * PAD[1];
  const header = () => {
    COLS.forEach((c, i) => text(c.head, i ? xs[i + 1] - PAD[0] : xs[i] + PAD[0], y - PAD[1], T.head, i ? 'right' : 'left'));
    rule(LEFT, RIGHT, y);
    y -= headH;
    rule(LEFT, RIGHT, y, 0.9, GREY);
  };
  room(headH + T.cell.lead + 2 * PAD[1]);
  let tableTop = y;
  const sides = () => xs.forEach((x) => page.drawLine({ start: { x, y: tableTop }, end: { x, y }, thickness: 0.6, color: RULE }));
  header();
  m.lines.forEach((l) => {
    const cols = [l.desc, l.qty, l.unit, l.amount].map((t, i) => { const w = wrap(t, T.cell, widths[i] - 2 * PAD[0]); return w.length ? w : ['']; });
    const h = Math.max(...cols.map((c) => c.length)) * T.cell.lead + 2 * PAD[1];
    if (y - h < BOTTOM) { sides(); newPage(); tableTop = y; header(); }
    cols.forEach((lines, i) => lines.forEach((t, j) => text(t, i ? xs[i + 1] - PAD[0] : xs[i] + PAD[0], y - PAD[1] - j * T.cell.lead, T.cell, i ? 'right' : 'left')));
    y -= h;
    rule(LEFT, RIGHT, y);
  });
  sides();

  // Totals, kept together.
  const totalsH = m.totals.length * (T.total.lead + 5.6) + 12;
  room(totalsH);
  y -= 11;
  const totalsX = RIGHT - 220;
  m.totals.forEach(([k, v], i) => {
    const last = i === m.totals.length - 1;
    const s = last ? T.total : T.body;
    if (last) { rule(totalsX, RIGHT, y, 1.2, INK); y -= 1.7; }
    text(k, totalsX + PAD[0], y - 2.8, s);
    text(v, RIGHT - PAD[0], y - 2.8, s, 'right');
    y -= s.lead + 5.6;
  });

  if (m.terms) { section('Terms'); para(m.terms, T.body); }

  // Acceptance: name, signature, date lines, kept together.
  room(80);
  section('Acceptance');
  y -= 30;
  const third = (WIDTH - 2 * 24) / 3;
  ['Name', 'Signature', 'Date'].forEach((label, i) => {
    const x = LEFT + i * (third + 24);
    page.drawLine({ start: { x, y }, end: { x: x + third, y }, thickness: 0.75, color: INK });
    text(label, x, y - 4, T.label);
  });

  const title = [m.title, m.meta.find(([k]) => k === 'Proposal')?.[1]].filter(Boolean).join(' ');
  if (pages.length > 1) {
    pages.forEach((pg, i) => {
      page = pg;
      text(title, LEFT, MARGIN - 2, T.foot);
      text(`Page ${i + 1} of ${pages.length}`, RIGHT, MARGIN - 2, T.foot, 'right');
    });
  }
  doc.setTitle(title);
  doc.setAuthor(m.supplier.name);
  doc.setCreator('Cortex');
  doc.setProducer('Cortex');
  doc.setLanguage('en-AU');
  return doc.save();
}

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FONTS } from '../js/data/fonts.js';
import { DESIGNS } from '../js/data/designs.js';
import { BUILT_IN, LETTERS, pieceOf } from '../js/charts.js';
import {
  clearMask, cornerShift, count, DEFAULT_STITCH, dims, flatten, freeSpot, fromRows, inUnit, layoutText, packBits, readDrawing, readJournal,
  recenter, resizeJournal, transform, trim, unpackBits, isWhole, sideOf,
} from '../js/core.js';
import { chartSheets, coverTemplates, PdfDocument } from '../js/pdf.js';

const journal = (extra = {}) => ({
  id: 'a', name: 'Test', w: 139.7, h: 210.82, st: DEFAULT_STITCH, sp: 10, sf: 0, u: 'in', cover: '#1f2a44', thread: '#f4efe6', items: [], ...extra,
});
const font = (id) => FONTS.find((f) => f.id === id);

test('a 5.5 x 8.3 inch cover holds 42 x 63 stitches at a third of a centimetre', () => {
  assert.deepEqual(dims(journal()), { front: 42, rows: 63, spine: 3, total: 87 });
});

test('measurements read back without trailing zeros', () => {
  assert.equal(inUnit(139.7, 'in'), '5.5');
  assert.equal(inUnit(210, 'cm'), '21');
});

test('stitches survive being packed for saving', () => {
  const d = Uint8Array.from({ length: 77 }, (_, i) => (i * 7) % 3 === 0 ? 1 : 0);
  assert.deepEqual(unpackBits(packBits(d), 77), d);
});

test('trim, recenter and transform keep every stitch', () => {
  const a = fromRows(['....', '.##.', '..#.', '....']);
  assert.deepEqual([trim(a).w, trim(a).h], [2, 2]);
  assert.equal(count(recenter(trim(a), 9, 7).d), 3);
  assert.equal(count(transform(trim(a), { r: 1, f: 1 }).d), 3);
  assert.equal(count(transform(trim(a), { s: 3 }).d), 27);
  assert.equal(trim(fromRows(['...'])), null);
});

test('four quarter turns come back to the start', () => {
  const a = fromRows(['##.', '#..']);
  let b = a;
  for (let i = 0; i < 4; i++) b = transform(b, { r: 1 });
  assert.deepEqual(b, a);
});

test('the clear space is one stitch all round, and fills holes', () => {
  const ring = fromRows(['###', '#.#', '###']);
  assert.equal(count(clearMask(ring)), 25);
});

test('every glyph in a style has the same height', () => {
  for (const f of FONTS) assert.equal(new Set(Object.values(f.glyphs).map((g) => g.length)).size, 1, f.name);
});

test('chart ids are unique and every chart has stitches', () => {
  const all = [...LETTERS, ...BUILT_IN];
  assert.equal(new Set(all.map((c) => c.id)).size, all.length);
  assert.equal(BUILT_IN.length, DESIGNS.length);
  for (const c of all) assert.ok(count(c.d) > 0, c.id);
});

test('styles without small letters use capitals, and unknown characters are counted', () => {
  assert.equal(layoutText('ab', font('b')).w, layoutText('AB', font('b')).w);
  assert.equal(layoutText('a@b', font('p')).skipped, 1);
  assert.equal(layoutText('', font('p')).w, 0);
});

test('joined letters touch', () => {
  const { w, h, d } = trim(layoutText('nana', font('s')));
  for (let x = 0; x < w; x++) assert.ok(Array.from({ length: h }, (_, y) => d[y * w + x]).some(Boolean), `gap at ${x}`);
});

test('new pieces go to a free spot near the middle', () => {
  const j = journal();
  const it = { p: 'flower-little-daisy', r: 0, s: 1 };
  const a = pieceOf(it);
  const first = freeSpot(j, a, 1, pieceOf);
  j.items.push({ ...it, x: first.x, y: first.y });
  const second = freeSpot(j, a, 1, pieceOf);
  assert.ok(!second.full);
  assert.ok(Math.abs(second.y - first.y) > a.h || Math.abs(second.x - first.x) > a.w);
});

test('resizing keeps a centred piece centred', () => {
  const it = { p: 'flower-bluebells', r: 0, s: 1 };
  const a = pieceOf(it);
  const j = journal();
  j.items = [{ ...it, ...freeSpot(j, a, 1, pieceOf) }];
  resizeJournal(j, { w: 190.5, h: 247.65 }, pieceOf);
  const D = dims(j);
  assert.ok(Math.abs(j.items[0].x + a.w / 2 - (D.front * 1.5 + D.spine)) <= 1);
});

test('a piece that was on the cover stays on it when the notebook gets smaller', () => {
  const j = journal({ items: [{ p: 'flower-tiny-blossom', x: 45, y: 56, s: 1 }, { p: 'flower-leafy-sprig', x: 74, y: 0, s: 1 }] });
  resizeJournal(j, { w: 105, h: 148 }, pieceOf);
  const D = dims(j);
  for (const it of j.items) {
    const a = pieceOf(it);
    assert.ok(it.x >= D.front + D.spine && it.x + a.w <= D.total && it.y >= 0 && it.y + a.h <= D.rows, it.p);
  }
});

test('pieces keep their side and their arrangement when the notebook grows or shrinks', () => {
  const start = [{ p: 'small-a', x: 2, y: 5, s: 1 }, { p: 'small-b', x: 3, y: 30, s: 1 }, { p: 'antique-c', x: 60, y: 10, s: 1 }];
  for (const [w, h] of [[250, 300], [105, 148], [139.7, 240]]) {
    const j = journal({ items: structuredClone(start) }), old = dims(j);
    resizeJournal(j, { w, h }, pieceOf);
    const D = dims(j);
    j.items.forEach((it, i) => {
      const a = pieceOf(it);
      assert.equal(sideOf(it, a, D), sideOf(start[i], a, old), `${it.p} at ${w} x ${h}`);
      assert.ok(isWhole(it, a, D));
    });
    if (w > 139) assert.deepEqual([j.items[1].x - j.items[0].x, j.items[1].y - j.items[0].y], [1, 25]);
  }
});

test('a clear edge never outgrows the journal', () => {
  const j = journal({ sf: 60 });
  resizeJournal(j, { w: 88.9, h: 139.7 }, pieceOf);
  assert.ok(j.sf < 88.9 / 2);
});

test('neighbours stay whole, and crossing pieces get a gap', () => {
  const bar = { p: 'text', txt: '-', z: 'p', s: 1, b: 1 }, a = pieceOf(bar);
  const total = (gap) => flatten(journal({ items: [{ ...bar, x: 50, y: 20 }, { ...bar, x: 50, y: 20 + gap }] }), pieceOf).o.filter(Boolean).length;
  assert.equal(total(1), 2 * count(a.d));
  assert.equal(total(0), count(a.d));
});

test('growing a grid and shrinking it back keeps every stitch', () => {
  const full = { w: 30, h: 1, d: new Uint8Array(30).fill(1) };
  for (const w of [31, 32, 37]) assert.equal(count(recenter(recenter(full, w, 4), 30, 1).d), 30, w);
});

test('redrawing a chart leaves its other stitches in place on a journal', () => {
  const before = fromRows(['.....', '..##.', '..#..', '.....']), after = fromRows(['......', '......', '.#.##.', '...#..', '..#...']);
  const spots = (a, it) => {
    const b = transform(trim(a), it);
    return [...b.d].flatMap((v, i) => (v ? [`${it.x + (i % b.w)},${it.y + Math.floor(i / b.w)}`] : []));
  };
  for (const how of [{}, { r: 1 }, { r: 2, f: 1 }, { r: 3, v: 1, s: 2 }]) {
    const it = { x: 10, y: 20, ...how }, [dx, dy] = cornerShift(before, after, how, [1, 1]);
    const now = new Set(spots(after, { ...it, x: it.x + dx, y: it.y + dy }));
    for (const spot of spots(before, it)) assert.ok(now.has(spot), JSON.stringify(how));
  }
});

test('a small letter tucks in beside a capital without touching it', () => {
  const both = layoutText('Pa', font('s')), apart = layoutText('P', font('s')).w + 1 + layoutText('a', font('s')).w;
  assert.ok(both.w < apart);
  assert.equal(count(both.d), count(layoutText('P', font('s')).d) + count(layoutText('a', font('s')).d));
});

test('stitches past the edge stay in the margin', () => {
  const j = journal({ items: [{ p: 'flower-bluebells', x: 82, y: 5, r: 0, s: 1 }] });
  const { o, w } = flatten(j, pieceOf);
  assert.ok(o.some((v, i) => v && i % w >= 9 + 87));
});

test('older saved journals are brought up to date', () => {
  const j = readJournal({ id: 'x', name: 'Old', spine: 3, items: [{ p: 'letter-a', x: 50, y: 5 }, { p: 'gone', x: 0, y: 0 }] }, pieceOf);
  assert.equal(dims(j).front, 42);
  assert.equal(j.items.length, 1);
  assert.equal(j.items[0].x, 54);
});

test('damaged saved work is refused or repaired, never trusted', () => {
  assert.equal(readJournal(null, pieceOf), null);
  assert.equal(readJournal({ id: 'x' }, pieceOf), null);
  const j = readJournal({ id: 'x', w: 1e9, st: -4, h: 'tall', cover: 'url(x)', items: [null, { p: 'letter-a', x: NaN, s: 77 }] }, pieceOf);
  assert.deepEqual([j.w, j.st, j.h, j.cover, j.items[0].s, j.items[0].x], [420, 1.5, 210.82, '#1f2a44', 1, 0]);
  assert.equal(readDrawing({ id: 'm', bits: '%%%', w: 5, h: 5 }), null);
});

test('PDFs open with the right number of pages', async () => {
  const pages = async (blob) => (await blob.text()).match(/\/Type\/Page\//g).length;
  assert.equal(await pages(await chartSheets(LETTERS.filter((c) => c.group === 'Cute print'), { stitch: DEFAULT_STITCH })), 2);
  const cells = new Uint8Array(42 * 63);
  cells[0] = 1;
  const side = (name) => ({ name, title: name, cells });
  const cover = { measured: '5.5 x 8.3 in', width: 139.7, height: 210.82, stitch: DEFAULT_STITCH, clear: 0, cols: 42, rows: 63 };
  const pdf = new PdfDocument();
  await coverTemplates(pdf, [side('front'), side('back')], cover, [{ hex: '#c01f35', name: 'Red' }]);
  assert.equal(await pages(pdf.toBlob()), 2);
});

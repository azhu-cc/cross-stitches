// Sizes, text and placement. No page or canvas code here, so it can run in tests.
//
// A "piece" is a trimmed block of stitches: { w, h, d } where d has one 0 or 1 per square.
// A journal is saved as { id, name, w, h, st, sp, sf, u, cover, thread, items }:
//   w, h, sp, sf  cover width, height, spine and clear edge, in millimetres
//   st            stitch spacing in millimetres
//   u             the unit shown to the person: "in", "cm" or "mm"
// An item on a journal is { p, x, y, r, f, v, s, b, c } plus { txt, z } for text:
//   p     chart id, or "text"         x, y  position in stitches from the back cover's top left
//   r     quarter turns               f, v  flipped sideways, flipped upside down
//   s     scale (1, 2 or 3)           b     clear a one-stitch space where it overlaps another
//   c     thread colour               z     letter style

export const MARGIN = 9; // stitches kept past the edge of the cover
export const DEFAULT_STITCH = 10 / 3;
export const UNITS = { in: 25.4, cm: 10, mm: 1 };
export const SCALES = [1, 2, 3];
export const LIMITS = { w: [40, 420], h: [40, 420], sp: [0, 80], st: [1.5, 12], sf: [0, 60] };

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const count = (d) => d.reduce((a, b) => a + (b ? 1 : 0), 0);
export const hexColor = (c, fallback = '#888888') => (/^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : fallback);

/** Millimetres as text in the chosen unit, without trailing zeros. */
export const inUnit = (mm, unit) => String(+(mm / UNITS[unit]).toFixed(unit === 'mm' ? 1 : 2));

/** Whole stitches across the front, down the cover, and across the spine. */
export function dims(j) {
  const fit = (mm) => Math.max(1, Math.floor(mm / j.st + 0.1));
  const front = fit(j.w);
  const spine = Math.round(j.sp / j.st);
  return { front, rows: fit(j.h), spine, total: front * 2 + spine };
}

// ---- stitches as text, for saving ----

export function packBits(d) {
  let s = '';
  for (let i = 0; i < d.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | (d[i + j] || 0);
    s += String.fromCharCode(v);
  }
  return btoa(s);
}

export function unpackBits(text, length) {
  const s = atob(text);
  const d = new Uint8Array(length);
  for (let i = 0; i < length; i++) d[i] = (s.charCodeAt(i >> 3) >> (7 - (i % 8))) & 1;
  return d;
}

/** Rows of "#" or "1" to a block of stitches. */
export function fromRows(rows) {
  const w = Math.max(...rows.map((r) => r.length));
  const d = new Uint8Array(w * rows.length);
  rows.forEach((r, y) => [...r].forEach((c, x) => (d[y * w + x] = c === '#' || c === '1' ? 1 : 0)));
  return { w, h: rows.length, d };
}

// ---- shaping ----

/** The edges of the stitched part, or null when there are no stitches. */
export function bounds({ w, h, d }) {
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let i = 0; i < d.length; i++) {
    if (!d[i]) continue;
    const x = i % w, y = Math.floor(i / w);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return x1 < 0 ? null : { left: x0, top: y0, right: x1 + 1, bottom: y1 + 1 };
}

/** Cut away the empty edges. Returns null when there are no stitches. */
export function trim(a) {
  const b = bounds(a);
  return b && build(b.right - b.left, b.bottom - b.top, (x, y) => a.d[(b.top + y) * a.w + b.left + x]);
}

/**
 * How far the top left corner of a journal item moves when its chart is redrawn from `before` to `after`.
 * Moving the item by this much keeps the stitches that did not change where they were.
 * [dx, dy] is where the first square of `before` is on the grid of `after`.
 */
export function cornerShift(before, after, { s = 1, f, v, r = 0 }, [dx, dy] = [0, 0]) {
  const corner = (a, x, y) => {
    let { left, top, right, bottom } = bounds(a);
    [left, right, top, bottom] = [left + x, right + x, top + y, bottom + y].map((n) => n * s);
    if (f) [left, right] = [-right, -left];
    if (v) [top, bottom] = [-bottom, -top];
    for (let i = 0; i < r % 4; i++) [left, top, right, bottom] = [-bottom, left, -top, right];
    return [left, top];
  };
  const [x0, y0] = corner(before, dx, dy), [x1, y1] = corner(after, 0, 0);
  return [x1 - x0, y1 - y0];
}

function build(w, h, get) {
  const d = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = get(x, y);
  return { w, h, d };
}

/** The same stitches in the middle of a grid of another size. */
export function recenter(a, w, h) {
  const dx = Math.trunc((w - a.w) / 2), dy = Math.trunc((h - a.h) / 2); // trunc, so growing and shrinking match
  return build(w, h, (x, y) => {
    const u = x - dx, v = y - dy;
    return u >= 0 && v >= 0 && u < a.w && v < a.h ? a.d[v * a.w + u] : 0;
  });
}

/** Scale, flip and turn a piece the way a journal item asks. */
export function transform(a, { s = 1, f, v, r = 0 }) {
  const at = (b, x, y) => (x < b.w && y < b.h ? b.d[y * b.w + x] : 0);
  let b = a;
  if (s > 1) b = build(a.w * s, a.h * s, (x, y) => at(a, Math.floor(x / s), Math.floor(y / s)));
  if (f) b = ((c) => build(c.w, c.h, (x, y) => at(c, c.w - 1 - x, y)))(b);
  if (v) b = ((c) => build(c.w, c.h, (x, y) => at(c, x, c.h - 1 - y)))(b);
  for (let i = 0; i < r % 4; i++) b = ((c) => build(c.h, c.w, (x, y) => at(c, y, c.h - 1 - x)))(b);
  return b;
}

/** Squares to clear behind a piece: its holes, plus one stitch all round. The mask is 1 wider on each side. */
export function clearMask({ w, h, d }) {
  const cw = w + 2, ch = h + 2;
  const inked = (x, y) => x > 0 && y > 0 && x <= w && y <= h && d[(y - 1) * w + x - 1];
  const outside = new Uint8Array(cw * ch);
  const todo = [0];
  outside[0] = 1;
  while (todo.length) {
    const i = todo.pop(), x = i % cw, y = Math.floor(i / cw);
    for (const [u, v] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (u < 0 || v < 0 || u >= cw || v >= ch || outside[v * cw + u] || inked(u, v)) continue;
      outside[v * cw + u] = 1;
      todo.push(v * cw + u);
    }
  }
  return outside.map((out, i) => {
    if (!out) return 1;
    const x = i % cw, y = Math.floor(i / cw);
    for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) if (inked(x + u, y + v)) return 1;
    return 0;
  });
}

// ---- text ----

/**
 * Lay out text in a letter style. Joined small letters touch at the baseline; the rest keep a gap.
 * Characters the style does not have are counted in `skipped`.
 */
export function layoutText(text, font) {
  const { glyphs } = font;
  const h = Object.values(glyphs)[0].length;
  const placed = [];
  let x = 0, before = '', skipped = 0;
  for (let ch of text.replace(/<3/g, '♥').replace(/[’‘]/g, "'")) {
    if (ch === ' ') {
      x += font.space;
      before = '';
      continue;
    }
    if (!glyphs[ch]) ch = ch.toUpperCase();
    const rows = glyphs[ch];
    if (!rows) {
      skipped++;
      continue;
    }
    if (font.joined && /[a-z]/.test(ch)) {
      const [left, right] = joinSpan(rows);
      if (before === 'apart') x += font.gap - tuck(placed.at(-1), [x - left + font.gap, rows], font.gap);
      placed.push([x - left, rows]);
      x += right - left + 1;
      before = 'joined';
    } else {
      if (before) x += font.gap;
      placed.push([x, rows]);
      x += rows[0].length;
      before = 'apart';
    }
  }
  if (!placed.length) return { w: 0, h, d: new Uint8Array(0), skipped };
  const from = Math.min(...placed.map(([o]) => o));
  const w = Math.max(...placed.map(([o, rows]) => o + rows[0].length)) - from;
  const d = new Uint8Array(w * h);
  for (const [o, rows] of placed)
    rows.forEach((row, y) => [...row].forEach((c, i) => c === '1' && (d[y * w + o - from + i] = 1)));
  return { w, h, d, skipped };
}

// How far a small letter can slide back under a capital, up to 5 stitches, and still leave a gap.
function tuck([capitalX, capital], [letterX, letter], gap) {
  let room = 5;
  letter.forEach((row, y) => {
    const first = row.indexOf('1');
    if (first < 0) return;
    for (const near of [y - 1, y, y + 1]) {
      const last = capital[near]?.lastIndexOf('1') ?? -1;
      if (last >= 0) room = Math.min(room, letterX + first - (capitalX + last) - 1 - gap);
    }
  });
  return Math.max(0, room);
}

// The part of a joined letter that meets its neighbours: rows 8 to 13, between the loops and the tails.
function joinSpan(rows) {
  let left = Infinity, right = 0;
  for (const row of rows.slice(8, 14)) {
    if (!row.includes('1')) continue;
    left = Math.min(left, row.indexOf('1'));
    right = Math.max(right, row.lastIndexOf('1'));
  }
  return [left, right];
}

// ---- journals ----

/** All stitches on a journal. Each square holds 0, or the number of the item on top plus 1. */
export function flatten(j, pieceOf) {
  const D = dims(j);
  const w = D.total + 2 * MARGIN, h = D.rows + 2 * MARGIN;
  const o = new Uint16Array(w * h);
  j.items.forEach((it, n) => {
    const a = pieceOf(it);
    if (!a) return;
    const each = (reach, visit) => {
      for (let y = -reach; y < a.h + reach; y++)
        for (let x = -reach; x < a.w + reach; x++) {
          const X = it.x + x + MARGIN, Y = it.y + y + MARGIN;
          if (X >= 0 && Y >= 0 && X < w && Y < h) visit(x, y, Y * w + X);
        }
    };
    // Clear a space only where the stitches really cross, so a close neighbour stays whole.
    let crossing = false;
    if (it.b) each(0, (x, y, i) => (crossing ||= o[i] > 0 && a.d[y * a.w + x] > 0));
    if (crossing) each(1, (x, y, i) => a.clear[(y + 1) * (a.w + 2) + x + 1] && (o[i] = 0));
    each(0, (x, y, i) => a.d[y * a.w + x] && (o[i] = n + 1));
  });
  return { o, w, h };
}

/** 0 when a piece sits mostly on the back, 1 when it sits mostly on the front. */
export const sideOf = (it, a, D) => (it.x + a.w / 2 < D.front + D.spine / 2 ? 0 : 1);
export const sideLeft = (side, D) => (side ? D.front + D.spine : 0);
export const centeredX = (side, a, D) => sideLeft(side, D) + Math.floor((D.front - a.w) / 2);

const inWidth = (it, a, D) => {
  const left = sideLeft(sideOf(it, a, D), D);
  return it.x >= left && it.x + a.w <= left + D.front;
};
const inHeight = (it, a, D) => it.y >= 0 && it.y + a.h <= D.rows;
/** Is every stitch of a piece on the front or on the back? */
export const isWhole = (it, a, D) => inWidth(it, a, D) && inHeight(it, a, D);

const between = (v, low, high) => Math.max(low, Math.min(high, v));

/** Keep at least two stitches of a piece in reach, counted from the columns given or the whole cover. */
export function keepInReach(j, it, a, [from, to] = [0, dims(j).total]) {
  it.x = between(it.x, from + 2 - a.w, to - 2);
  it.y = between(it.y, 2 - a.h, dims(j).rows - 2);
}

/** Bring a piece fully onto its side, or centre it there when it is too big. */
export function bringIn(it, a, side, D) {
  const left = sideLeft(side, D);
  it.x = a.w > D.front ? centeredX(side, a, D) : between(it.x, left, left + D.front - a.w);
  it.y = a.h > D.rows ? Math.floor((D.rows - a.h) / 2) : between(it.y, 0, D.rows - a.h);
}

/**
 * The free spot nearest the middle of a side, or nearest its outer edge. Sideways moves count for more.
 * `full` means there was none.
 */
export function freeSpot(j, a, side, pieceOf, { byEdge = false } = {}) {
  const D = dims(j), left = sideLeft(side, D);
  const edge = side ? left + D.front - a.w - 3 : left + 3;
  const cx = byEdge && a.w < D.front - 6 ? edge : centeredX(side, a, D), cy = Math.floor((D.rows - a.h) / 2);
  const others = j.items.map((it) => [it, pieceOf(it)]).filter(([, b]) => b);
  const wide = a.w > D.front - 2;
  for (const gap of [3, 1]) {
    const free = (x, y) =>
      !others.some(([it, b]) => x < it.x + b.w + gap && it.x < x + a.w + gap && y < it.y + b.h + gap && it.y < y + a.h + gap);
    let best = null;
    for (let y = 1; y + a.h <= D.rows - 1; y++)
      for (let x = wide ? cx : left + 1; wide ? x === cx : x + a.w <= left + D.front - 1; x++) {
        const far = Math.abs(y - cy) + Math.abs(x - cx) * 4;
        if ((!best || far < best.far) && free(x, y)) best = { far, x, y };
      }
    if (best) return best;
  }
  return { x: cx, y: cy, full: others.length > 0 };
}

/**
 * Change a journal's measurements. Pieces stay at the same distance from the middle of their side.
 * What was inside an edge stays inside it: those pieces move as a group, and close up when the group is too big.
 */
export function resizeJournal(j, patch, pieceOf) {
  const a = dims(j);
  Object.assign(j, patch);
  j.sf = between(j.sf, 0, mostClearEdge(j));
  const b = dims(j);
  const all = j.items.map((it) => ({ it, a: pieceOf(it) })).filter((p) => p.a);
  const sides = [0, 1].map((side) => all.filter((p) => sideOf(p.it, p.a, a) === side)); // sorted before anything moves
  for (const [side, pieces] of sides.entries()) {
    const across = pieces.filter((p) => inWidth(p.it, p.a, a)), down = pieces.filter((p) => inHeight(p.it, p.a, a));
    const from = sideLeft(side, a), to = sideLeft(side, b);
    const gapsX = groupGaps(across, 'x', 'w', from, a.front), gapsY = groupGaps(down, 'y', 'h', 0, a.rows);
    for (const { it } of pieces) {
      it.x += to + Math.floor(b.front / 2) - (from + Math.floor(a.front / 2));
      it.y += Math.floor(b.rows / 2) - Math.floor(a.rows / 2);
    }
    if (across.length) fitGroup(across, 'x', 'w', to, b.front, gapsX);
    if (down.length) fitGroup(down, 'y', 'h', 0, b.rows, gapsY);
    for (const p of pieces) keepInReach(j, p.it, p.a);
  }
}

/** Where a group of pieces starts and ends along one direction. */
const groupSpan = (pieces, at, long) => [Math.min(...pieces.map((p) => p.it[at])), Math.max(...pieces.map((p) => p.it[at] + p.a[long]))];

/** The space a group keeps from each edge: what it had, up to two stitches. */
function groupGaps(pieces, at, long, start, room) {
  const [first, last] = groupSpan(pieces, at, long);
  return [Math.min(2, first - start), Math.min(2, start + room - last)];
}

/** Bring a group between two edges. It moves together, and closes up when it is too long to fit as it is. */
function fitGroup(pieces, at, long, start, room, [before, after]) {
  const [first, last] = groupSpan(pieces, at, long), span = last - first;
  for (const { it, a } of pieces) {
    const spare = room - a[long];
    if (span <= room - before - after) it[at] += between(first, start + before, start + room - after - span) - first;
    else if (spare <= before + after) it[at] = start + Math.floor(spare / 2);
    else {
      const along = (it[at] - first) / (span - a[long]) || 0; // 0 for the first piece, 1 for the last
      it[at] = start + before + Math.round(along * (spare - before - after));
    }
  }
}

/** Does any piece cross another? */
export function hasCrossing(j, pieceOf) {
  const taken = new Set();
  return j.items.some((it) => {
    const a = pieceOf(it), mine = [];
    a?.d.forEach((v, i) => v && mine.push(`${it.x + (i % a.w)},${it.y + Math.floor(i / a.w)}`));
    const hit = mine.some((square) => taken.has(square));
    mine.forEach((square) => taken.add(square));
    return hit;
  });
}

/** The widest clear edge that still leaves room for stitches. */
export const mostClearEdge = (j) => Math.max(0, Math.min(LIMITS.sf[1], Math.min(j.w, j.h) / 2 - 2 * j.st));

const num = (v, fallback, [low, high] = [-Infinity, Infinity]) => (Number.isFinite(v) ? between(v, low, high) : fallback);

/** Check a saved or imported journal, fill the gaps, and bring old ones up to date. Returns null if unusable. */
export function readJournal(raw, pieceOf) {
  if (!raw || typeof raw.id !== 'string' || !Array.isArray(raw.items)) return null;
  const old = !raw.st; // before sizes could be changed: 5.5 x 8.3 in, and the oldest were 38 stitches wide
  const j = {
    id: raw.id,
    name: String(raw.name ?? 'Journal').slice(0, 40),
    w: num(raw.w, 139.7, LIMITS.w),
    h: num(raw.h, 210.82, LIMITS.h),
    st: num(raw.st, DEFAULT_STITCH, LIMITS.st),
    sp: num(old ? (raw.spine ?? 3) * DEFAULT_STITCH : raw.sp, 10, LIMITS.sp),
    sf: num(raw.sf, 0, LIMITS.sf),
    u: UNITS[raw.u] ? raw.u : 'in',
    cover: hexColor(raw.cover, '#1f2a44'),
    thread: hexColor(raw.thread, '#f4efe6'),
    items: [],
    t: num(raw.t, Date.now()),
    m: num(raw.m, 0),
  };
  j.sf = Math.min(j.sf, mostClearEdge(j));
  for (const r of raw.items) {
    if (!r || typeof r.p !== 'string') continue;
    const it = {
      p: r.p,
      x: Math.round(num(r.x, 0)),
      y: Math.round(num(r.y, 0)),
      r: num(r.r, 0) & 3,
      f: r.f ? 1 : 0,
      v: r.v ? 1 : 0,
      s: SCALES.includes(r.s) ? r.s : 1, // an early version also had half size, which broke up letters
      b: r.b ? 1 : 0,
      c: hexColor(r.c, j.thread),
    };
    if (r.p === 'text') Object.assign(it, { txt: String(r.txt ?? '').slice(0, 24), z: r.z || 'l' });
    const piece = pieceOf(it);
    if (!piece) continue;
    const width = raw.fw || 38;
    if (old && width !== 42 && it.x + piece.w / 2 >= width) it.x += 42 - width;
    j.items.push(it);
  }
  return j;
}

/** Check a saved or imported drawing. */
export function readDrawing(raw) {
  if (!raw || typeof raw.id !== 'string' || typeof raw.bits !== 'string') return null;
  const w = num(raw.w ?? raw.n, 60, [1, 200]) | 0, h = num(raw.h ?? raw.n, 60, [1, 200]) | 0;
  try {
    const title = String(raw.title ?? 'My chart').slice(0, 40);
    const d = unpackBits(raw.bits, w * h);
    return count(d) ? { id: raw.id, title, w, h, d, t: num(raw.t, Date.now()), m: num(raw.m, 0) } : null;
  } catch {
    return null;
  }
}

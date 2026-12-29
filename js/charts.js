// Every chart the page can show: one per letter, one per built-in design, and the person's own drawings.
import { FONTS } from './data/fonts.js';
import { DESIGNS } from './data/designs.js';
import { clearMask, fromRows, layoutText, recenter, transform, trim } from './core.js';

export const MY_GROUP = 'My stitches';
const PREFIX = { p: 'print-', b: 'bubble-', s: 'small-', a: 'antique-', l: 'letter-' };
const SIGN_NAMES = { '&': 'and', '!': 'exclamation', '?': 'question', '.': 'stop', ',': 'comma', "'": 'apostrophe', '-': 'dash', '+': 'plus', '♥': 'heart' };

const rank = (ch) => (/[A-Z]/.test(ch) ? 0 : /[a-z]/.test(ch) ? 1 : /\d/.test(ch) ? 2 : 3);

function onGrid(rows, size) {
  const a = trim(fromRows(rows));
  return recenter(a, Math.max(size, a.w), Math.max(size, a.h));
}

function letterCharts(font) {
  const own = font.id === 'p' || font.id === 'b'; // the cursive styles borrow their signs, so leave those out
  return Object.keys(font.glyphs)
    .filter((ch) => rank(ch) < 3 || ch === '&' || own)
    .sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))
    .map((ch) => ({
      id: PREFIX[font.id] + (rank(ch) === 1 ? 'lower-' : '') + (SIGN_NAMES[ch] || ch.toLowerCase()),
      kind: 'letters',
      group: font.name,
      label: ch,
      title: `${ch}, ${font.name.toLowerCase()}`,
      ...onGrid(font.glyphs[ch], font.joined && rank(ch) === 1 ? 15 : font.cell),
    }));
}

function designChart({ id, title, group, rows }) {
  const a = trim(fromRows(rows)), long = Math.max(a.w, a.h);
  return { id, kind: 'designs', group, label: title, title, look: lookOf(a), ...onGrid(rows, long <= 24 ? 26 : long + 4) };
}
/** Two charts with the same look have the same stitches, wherever they are on their grids. */
const lookOf = (a) => a && `${a.w}:${a.d.join('')}`;

export const LETTERS = FONTS.flatMap(letterCharts);
export const BUILT_IN = DESIGNS.map(designChart);
const byId = new Map([...LETTERS, ...BUILT_IN].map((c) => [c.id, c]));

let drawings = [];
export function setDrawings(list) {
  drawings = list;
  pieces.clear();
}
export const drawingChart = (m) => ({ ...m, kind: 'designs', group: MY_GROUP, label: m.title, look: lookOf(trim(m)) });
export const findChart = (id) => byId.get(id) || drawings.find((c) => c.id === id);
export const fontById = (id) => FONTS.find((f) => f.id === id) || FONTS.find((f) => f.id === 'l');

const pieces = new Map();
/** The finished stitches for a journal item, or null when its chart is gone. */
export function pieceOf(it) {
  const key = [it.p, it.txt, it.z, it.r, it.f, it.v, it.s].join('|');
  if (pieces.has(key)) return pieces.get(key);
  const source = it.p === 'text' ? layoutText(it.txt || '', fontById(it.z)) : findChart(it.p);
  const base = source?.w ? trim(source) : null;
  if (!base) return null;
  const piece = transform(base, it);
  piece.clear = clearMask(piece);
  if (pieces.size > 400) pieces.clear();
  pieces.set(key, piece);
  return piece;
}

// The Journals section: the row of journals, the cover, and the panel beside it.
import { COVER_COLORS, MAX_JOURNALS, MAX_PIECES, NOTEBOOK_SIZES, THREAD_COLORS } from './config.js';
import { FONTS } from './data/fonts.js';
import {
  bringIn, centeredX, cornerShift, count, DEFAULT_STITCH, dims, flatten, freeSpot, hasCrossing, hexColor, inUnit, isWhole,
  keepInReach, layoutText, LIMITS, MARGIN, mostClearEdge, newId, resizeJournal, SCALES, sideLeft, sideOf, transform, trim, UNITS,
} from './core.js';
import { findChart, fontById, LETTERS, pieceOf } from './charts.js';
import { coverPreview, drawMockup, hardToSee, paintChart, piecePreview, showing, stitchedTile, threadOf } from './paint.js';
import { coverTemplates, PdfDocument, printable, sheetPlan } from './pdf.js';
import { safeName, saveFile } from './download.js';
import { remember } from './storage.js';
import { designs, dropBlank, saveJournal, state } from './state.js';
import { $, $$, confirmPress, el, hush, plural, redraw, say, squareAt } from './ui.js';

const board = $('board');
const narrow = () => innerWidth < 900;
const selectedItem = () => state.journal?.items[state.selected];
const colorName = (hex) => [...THREAD_COLORS, ...COVER_COLORS].find(([, c]) => c === hex)?.[0] || hex;
const nameOf = (it) => (it.p === 'text' ? `“${it.txt}”` : findChart(it.p).title);

/** Is part of a text piece off its side? Designs are often meant to run over the edge, and words are not. */
const isCutText = (j, it) => it.p === 'text' && !isWhole(it, pieceOf(it), dims(j));

/** Let go of a piece on the side that is not showing, so the buttons cannot change it by surprise. */
function letGoIfHidden() {
  const it = selectedItem();
  if (it && state.view !== 'all' && sideOf(it, pieceOf(it), dims(state.journal)) !== (state.view === 'front' ? 1 : 0)) state.selected = -1;
}

function openPanel(name) {
  state.panel = name;
  renderJournals();
  if (!narrow()) return;
  // on a phone the panel is under the cover, so bring it up. Colors keep the cover above them.
  const room = name === 'colors' ? $('stage').offsetHeight + 8 : 8;
  scrollTo({ top: $('panel-' + name).parentElement.getBoundingClientRect().top + scrollY - room });
}

// ---- changes and undo ----

const history = []; // { before: [copies of the journals a change touched], selected, tag, at }

/** Call this before a change. The function it returns records the change, saves it and redraws. */
function begin(journals = [state.journal]) {
  const before = journals.map((j) => structuredClone(j)), { selected } = state;
  return (tag) => {
    hush({ exceptOffers: true }); // it was about something earlier
    const touched = journals.filter((j, i) => JSON.stringify(j) !== JSON.stringify(before[i]));
    let step = null;
    if (touched.length) {
      const last = history.at(-1), run = tag && `${state.journal.id} ${tag}`;
      // a run of the same small change, such as arrow keys, is one step back
      if (run && last?.run === run && Date.now() - last.at < 1500) step = last;
      else history.push((step = { before: before.filter((b) => touched.some((j) => j.id === b.id)), selected, run }));
      step.at = Date.now();
      if (history.length > 200) history.shift();
      touched.forEach(saveJournal);
      remember('journal', state.journal.id);
    }
    renderJournals();
    return step;
  };
}
/** Make a change that Undo can take back. Returns its step in the history. */
function change(edit, tag, journals) {
  const commit = begin(journals);
  edit();
  return commit(tag);
}

const touches = (step, id) => step.before.some((b) => b.id === id);
const lastStepFor = (j) => history.findLast((step) => touches(step, j?.id));

function undo(step = lastStepFor(state.journal)) {
  const i = history.indexOf(step);
  if (i < 0) return;
  hush();
  history.splice(i, 1);
  for (const before of step.before) {
    const j = state.journals.find((one) => one.id === before.id);
    // a step can cover several journals: leave the ones that have changed again since
    if (!j || history.slice(i).some((later) => touches(later, j.id))) continue;
    before.items = before.items.filter((it) => pieceOf(it));
    Object.assign(j, before, { name: j.name });
    saveJournal(j);
  }
  if (touches(step, state.journal.id)) state.selected = step.selected < state.journal.items.length ? step.selected : -1;
  letGoIfHidden();
  if (state.editing && selectedItem()?.p === 'text') loadText(selectedItem());
  renderJournals();
}

// ---- the row of journals ----

export function newJournal() {
  let i = 1;
  while (state.journals.some((j) => j.name === 'Journal ' + i)) i++;
  const [size] = NOTEBOOK_SIZES;
  const like = state.journal || {
    w: size.width, h: size.height, u: size.unit, st: DEFAULT_STITCH, sp: 10, sf: 0, cover: '#9aab8c', thread: '#fafafa',
  };
  const { w, h, u, st, sp, sf, cover, thread } = like;
  return { id: newId(), name: 'Journal ' + i, w, h, u, st, sp, sf, cover, thread, items: [], t: Date.now() };
}

export function openJournal(j) {
  stopEditing();
  state.journal = j;
  state.selected = -1;
  resetDelete();
  if (j !== state.blank) remember('journal', j.id);
}

function addJournal(j) {
  state.journals.push(j);
  openJournal(j);
  const kept = saveJournal(j);
  remember('journal', j.id);
  renderJournals();
  $('journal-tabs').scrollLeft = $('journal-tabs').scrollWidth;
  return kept;
}

function renderTabs() {
  const box = $('journal-tabs');
  redraw(
    box,
    state.journals.map((j) =>
      el('button', {
        data: { key: j.id },
        title: j.items.some((it) => isCutText(j, it)) ? `${j.name}: some of the text is off the cover` : j.name,
        'aria-pressed': j === state.journal,
        onclick: () => {
          openJournal(j);
          renderJournals();
        },
        ondblclick: () => askName('Rename this journal'),
      }, coverPreview(j), el('span', {}, j.name || 'Untitled'), j.items.some((it) => isCutText(j, it)) ? el('i', { className: 'alert' }) : ''),
    ),
  );
  const full = state.journals.length >= MAX_JOURNALS;
  $('new-journal').disabled = $('copy-journal').disabled = full;
  $('journal-count').textContent = full
    ? `${state.journals.length} journals. Delete one to add another.`
    : `${state.journals.length} of ${MAX_JOURNALS}`;
  $('journal-count').classList.toggle('full', full);
}

$('new-journal').onclick = () => {
  if (addJournal(newJournal())) say('Here is a new journal, the same size and colors as the last one.');
};
$('copy-journal').onclick = () => {
  const { t, m, ...rest } = structuredClone(state.journal);
  addJournal({ ...rest, id: newId(), name: `${rest.name} copy`.slice(0, 40), t: Date.now() });
  askName('Name the copy', () => {
    // most copies only need different words, so go straight to them
    const words = state.journal.items.map((it) => (it.p === 'text' ? it.txt.length : 0));
    if (Math.max(...words, 0)) editText(words.indexOf(Math.max(...words)));
  });
};
$('rename-journal').onclick = () => {
  state.selected = -1;
  renderJournals();
  askName('Rename this journal');
};

let afterName = null;
function askName(title, then = null) {
  afterName = then;
  $('name-title').textContent = title;
  $('name').value = state.journal.name;
  $('name-dialog').showModal();
  $('name').select();
}
$('name-form').onsubmit = () => {
  state.journal.name = $('name').value.trim() || state.journal.name;
  saveJournal(state.journal);
  renderJournals();
};
$('name-cancel').onclick = () => $('name-dialog').close();
$('name-dialog').onclose = () => afterName?.();

const resetDelete = confirmPress($('delete-journal'), 'Delete', 'Delete?', () => {
  const old = state.journal, i = state.journals.indexOf(old);
  state.journals.splice(i, 1);
  state.store.remove('journals', old.id);
  if (old === state.blank) state.blank = null;
  if (!state.journals.length) state.journals.push((state.blank = newJournal()));
  openJournal(state.journals[Math.max(0, i - 1)]);
  renderJournals();

  say(`${old.name || 'The journal'} was deleted.`, {
    action: {
      label: 'Undo',
      run: () => {
        dropBlank();
        state.journals.splice(i, 0, old); // even past the limit: getting work back comes first
        saveJournal(old);
        openJournal(old);
        renderJournals();
      },
    },
  });
});

// ---- the cover ----

let frame = 0;
export const redrawBoard = () => (frame ||= requestAnimationFrame(drawBoard));
let shown = null; // the part of the cover on screen: { from, pad, cols, rows }
let drag = null;

function drawBoard() {
  frame = 0;
  const j = state.journal;
  if (!j || $('section-journals').hidden) return;
  const D = dims(j), pad = state.view === 'all' ? 6 : 5;
  const first = state.view === 'front' ? D.front : 0, end = state.view === 'back' ? D.front + D.spine : D.total;
  const from = first - pad, cols = end - first + 2 * pad, rows = D.rows + 2 * pad;
  shown = { from, pad, cols, rows };

  // As large as fits, with the buttons under it still on the screen.
  // Measured from the bench, because the desk moves with the page as it scrolls.
  const top = (id) => $(id).getBoundingClientRect().top;
  const above = top('bench') + scrollY + top('stage') - top('desk');
  const tallest = narrow() ? Math.max(280, innerHeight * 0.44) : Math.max(320, innerHeight - above - 112);
  const sharp = Math.min(devicePixelRatio || 1, 3);
  const fit = Math.min($('stage').clientWidth, (tallest * cols) / rows);
  const size = Math.max(2, Math.min(30, Math.floor((fit * sharp) / cols))); // whole pixels, so the lines stay even

  const g = board.getContext('2d');
  const X = (x) => (x - from) * size, Y = (y) => (y + pad) * size;
  const stitches = flatten(j, pieceOf);
  if (state.look === 'mockup') {
    board.width = cols * size;
    board.height = rows * size;
    drawMockup(g, j, { size, from, top: pad, side: state.view, faded: true });
    if (!j.items.length) drawExample(g, j, D, { size, X, Y });
  } else drawCoverChart(g, D, stitches, { size, X, Y, first, end });
  board.style.width = board.width / sharp + 'px';
  if (j.sf > 0) drawClearEdge(g, j, D, { size, X, Y });

  g.fillStyle = getComputedStyle(document.body).color;
  g.font = `700 ${sharp * 15}px Figtree, sans-serif`;
  Object.assign(g, { textAlign: 'center', textBaseline: 'middle' });
  if (state.view !== 'front') g.fillText('Back', X(D.front / 2), Y(-pad / 2));
  if (state.view !== 'back') g.fillText('Front', X(D.front * 1.5 + D.spine), Y(-pad / 2));

  const it = selectedItem(), a = it && pieceOf(it);
  if (a) {
    if (drag?.centered) {
      const x = X(sideLeft(sideOf(it, a, D), D) + D.front / 2);
      g.strokeStyle = '#3a352c';
      g.lineWidth = Math.max(1, size / 5);
      g.beginPath();
      g.moveTo(x, Y(0));
      g.lineTo(x, Y(D.rows));
      g.stroke();
    }
    const outline = [X(it.x - 0.5), Y(it.y - 0.5), (a.w + 1) * size, (a.h + 1) * size];
    g.lineWidth = Math.max(2, size / 3);
    g.strokeStyle = '#fff';
    g.strokeRect(...outline);
    g.setLineDash([size * 1.2, size * 0.8]);
    g.strokeStyle = '#3a352c';
    g.strokeRect(...outline);
    g.setLineDash([]);
  }
}

/** On an empty cover: a faint flower and a word, to show what goes here. Never printed. */
function drawExample(g, j, D, { size, X, Y }) {
  const left = sideLeft(state.view === 'back' ? 0 : 1, D);
  const pieces = [{ p: 'flower-bluebells' }, { p: 'text', txt: 'hello', z: 's' }].map(pieceOf).filter((a) => a && a.w <= D.front - 2);
  let y = Math.floor((D.rows - pieces.reduce((sum, a) => sum + a.h + 5, -5)) / 2);
  if (y < 1) return;
  g.globalAlpha = 0.28;
  for (const a of pieces) {
    const x = left + Math.floor((D.front - a.w) / 2);
    g.drawImage(piecePreview(a, size, showing(hexColor(j.thread), hexColor(j.cover)), 'rgba(0,0,0,0)'), X(x - 1), Y(y - 1));
    y += a.h + 5;
  }
  g.globalAlpha = 1;
}

function drawCoverChart(g, D, stitches, { size, X, Y, first, end }) {
  const { from, pad, cols, rows } = shown;
  const get = (cx, cy) => {
    const x = cx + from, y = cy - pad;
    const v = stitches.o[(y + MARGIN) * stitches.w + x + MARGIN];
    if (!v) return 0;
    if (x < 0 || y < 0 || x >= D.total || y >= D.rows) return 2; // off the cover
    return x >= first && x < end ? 1 : 0;
  };
  const under = () => {
    g.clearRect(0, 0, board.width, board.height);
    g.fillStyle = '#fff';
    g.fillRect(X(first), Y(0), (end - first) * size, D.rows * size);
    g.fillStyle = '#fff3cf';
    g.fillRect(X(D.front), Y(0), D.spine * size, D.rows * size);
  };
  paintChart(board, cols, rows, size, get, { flat: true, under });
  // heavier lines every 10 stitches, counted from each cover's own corner
  const sides = [0, D.front + D.spine].filter((x) => x >= first && x < end);
  g.strokeStyle = '#8a8a8a';
  g.lineWidth = 1;
  g.beginPath();
  for (let y = 10; y < D.rows; y += 10) {
    g.moveTo(X(first), Y(y) + 0.5);
    g.lineTo(X(end), Y(y) + 0.5);
  }
  for (const left of sides)
    for (let x = 10; x < D.front; x += 10) {
      g.moveTo(X(left + x) + 0.5, Y(0));
      g.lineTo(X(left + x) + 0.5, Y(D.rows));
    }
  g.stroke();
  g.strokeStyle = '#6a5c42';
  g.lineWidth = Math.max(2, size / 4);
  g.strokeRect(X(D.front), Y(0), D.spine * size, D.rows * size);
  for (const left of sides) g.strokeRect(X(left), Y(0), D.front * size, D.rows * size);
}

function drawClearEdge(g, j, D, { size, X, Y }) {
  const m = j.sf / j.st;
  g.save();
  g.setLineDash([size, size]);
  g.lineWidth = Math.max(1, size / 6);
  const sides = [state.view !== 'front' && 0, state.view !== 'back' && D.front + D.spine].filter((x) => x !== false);
  for (const left of sides)
    ['rgba(0,0,0,.5)', 'rgba(255,255,255,.75)'].forEach((color, i) => {
      g.strokeStyle = color;
      g.lineDashOffset = i * size;
      g.strokeRect(X(left + m), Y(m), (D.front - 2 * m) * size, (D.rows - 2 * m) * size);
    });
  g.restore();
}

// ---- counting stitches ----

/** Stitches in each place, and how many of each thread are on the cover. */
function countStitches(j) {
  const D = dims(j), { o, w } = flatten(j, pieceOf);
  const places = { front: 0, back: 0, spine: 0, off: 0 }, threads = new Map();
  o.forEach((v, i) => {
    if (!v) return;
    const x = (i % w) - MARGIN, y = Math.floor(i / w) - MARGIN;
    const on = x >= 0 && y >= 0 && x < D.total && y < D.rows;
    places[!on ? 'off' : x < D.front ? 'back' : x < D.front + D.spine ? 'spine' : 'front']++;
    if (!on) return;
    const c = threadOf(j, j.items[v - 1]);
    threads.set(c, (threads.get(c) || 0) + 1);
  });
  return { ...places, threads };
}
const listThreads = (threads) => [...threads].map(([c, n], i) => `${colorName(c)} (${i ? n : plural(n, 'stitch', 'stitches')})`).join(', ');

/** What the printed template leaves out, in words, or an empty string. */
function leftOut({ spine, off }) {
  const parts = [off && `${off} past the edge`, spine && `${spine} on the spine`].filter(Boolean);
  if (!parts.length) return '';
  return `Not printed: ${parts.join(' and ')}.`;
}

// ---- everything around the cover ----

export function renderJournals() {
  const j = state.journal;
  if (!j) return;
  $('bench').inert = $('journal-tools').inert = false;
  const it = selectedItem(), counts = countStitches(j);
  if (it?.p !== 'text') stopEditing();
  renderTabs();
  for (const b of $$('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === state.view);
  $('chart-look').setAttribute('aria-pressed', state.look === 'chart');
  for (const b of $$('[data-panel]')) {
    const open = b.dataset.panel === state.panel;
    b.setAttribute('aria-selected', open);
    b.tabIndex = open ? 0 : -1;
    $('panel-' + b.dataset.panel).hidden = !open;
  }
  $('undo').disabled = !lastStepFor(j);
  renderPieceTools(j, it);
  renderNote(j, it, counts);
  if (state.panel === 'size') renderSizes(j);
  if (state.panel === 'colors') renderColors(j, it);
  if (state.panel === 'letters') renderText();
  if (state.panel === 'letters' || state.panel === 'designs') refreshTrays();
  if (state.panel === 'print') renderPrint(counts);
  redrawBoard();
}

function renderPieceTools(j, it) {
  $('empty-hint').hidden = !!it || j.items.length > 0;
  $('tap-hint').hidden = !!it || !j.items.length;
  $('piece-tools').hidden = $('piece-more').hidden = !it;
  if (!it) return;
  const pressed = { flip: it.f, invert: it.v, clear: it.b };
  for (const b of $$('[data-act]')) {
    const act = b.dataset.act;
    if (act in pressed) b.setAttribute('aria-pressed', !!pressed[act]);
    if (act === 'smaller' || act === 'bigger') b.classList.toggle('off', !!sizeStop(act));
    if (act === 'copy') b.disabled = j.items.length >= MAX_PIECES;
  }
}

/** Why the selected piece cannot get smaller or bigger, or an empty string when it can. */
function sizeStop(act) {
  const it = selectedItem(), a = pieceOf(it), D = dims(state.journal), next = SCALES[SCALES.indexOf(it.s) + 1];
  if (act === 'smaller') {
    if (it.s > SCALES[0]) return '';
    return it.p === 'text' ? 'This is as small as this style goes. Pick a smaller letter style in Letters.' : 'This is its smallest size.';
  }
  if (!next) return 'This is its biggest size.';
  const w = (a.w * next) / it.s, h = (a.h * next) / it.s;
  return w > Math.max(D.front, D.rows) || h > D.rows ? 'Any bigger and it would not fit on the cover.' : '';
}

/** The lines under the cover: a piece that does not fit, with ways to fix it, and the stitch counts. */
function renderNote(j, selected, counts) {
  const D = dims(j);
  const it = selected && !isWhole(selected, pieceOf(selected), D) ? selected : j.items.find((each) => isCutText(j, each));
  const buttons = [];
  let note = '';
  if (it) {
    const a = pieceOf(it), side = sideOf(it, a, D), where = side ? 'front' : 'back';
    if (a.w > D.front || a.h > D.rows) {
      note = a.w > D.front ? `${nameOf(it)} is ${a.w} stitches wide, and the ${where} is ${D.front}.` : `${nameOf(it)} is ${a.h} stitches tall, and the ${where} is ${D.rows}.`;
      const scale = SCALES.findLast((s) => s < it.s && (a.w * s) / it.s <= D.front && (a.h * s) / it.s <= D.rows);
      if (it.s > 1) buttons.push(['Make it smaller', () => refit(it, side, { scale: scale || 1, turn: it.r % 2 === 1 })]);
      if (it.p === 'text') for (const way of waysToFit(it.txt, it.z, it.s)) buttons.push([way.label, () => refit(it, side, way)]);
      else if (a.w <= D.rows && a.h <= D.front) buttons.push([it.r % 2 ? 'Turn it upright' : 'Turn it sideways', () => refit(it, side, { turn: it.r % 2 === 0 })]);
      const smaller = smallerStitches(it, a);
      if (smaller) buttons.push([smaller.label, () => fitSpacing(it, side, smaller)]);
      else if (!buttons.length) note += ' It is too long for this notebook. Try it as two pieces.';
    } else {
      note = `Part of ${nameOf(it)} is off the ${where}. That part will not print.`;
      buttons.push(['Move it in', () => change(() => bringIn(it, a, side, D))]);
    }
  }
  redraw($('problem'), note ? [el('span', {}, note), ...buttons.map(([label, run]) => el('button', { data: { key: label }, onclick: run }, label))] : []);
  $('problem').hidden = !note;

  const { front, back, spine, threads } = counts, total = front + back + spine;
  const places = [[front, 'front'], [back, 'back'], [spine, 'spine']].filter(([n]) => n).map(([n, where]) => `${n} on the ${where}`);
  $('count').textContent = !j.items.length
    ? ''
    : !total
      ? 'Nothing is on the cover. Drag a piece back onto it, or press Undo.'
      : `${plural(total, 'stitch', 'stitches')}${places.length > 1 ? `: ${places.join(', ')}` : ` ${places[0].replace(/^\d+ /, '')}`}. Thread: ${listThreads(threads)}. ${leftOut(counts)}${hasCrossing(j, pieceOf) ? ' Some pieces cross each other.' : ''}`;
}

/** A stitch spacing that makes a piece fit: upright, unless the stitches would be tiny and sideways allows bigger ones. */
function smallerStitches(it, a) {
  const j = state.journal, [w, h] = it.r % 2 ? [a.h, a.w] : [a.w, a.h];
  const largest = (across, down) => Math.floor(Math.min(j.w / (across + 2), j.h / (down + 2)) * 10) / 10;
  const upright = largest(w, h), sideways = largest(h, w), turn = upright < 2.5 && sideways > upright;
  const st = turn ? sideways : upright;
  if (st < LIMITS.st[0] || st >= j.st) return null;
  return { st, turn, label: turn ? `Turn it sideways with ${st} mm stitches` : `Use ${st} mm stitches` };
}

/** Ways to make words fit on one side: another style, or running up the cover. */
function waysToFit(txt, z, scale = 1) {
  const D = dims(state.journal), now = fontById(z);
  const sized = FONTS.map((font) => ({ font, ...layoutText(txt, font) }))
    .filter((laid) => laid.w && !laid.skipped)
    .map((laid) => ({ font: laid.font, a: transform(trim(laid), { s: scale }) }));
  const upright = sized.filter(({ font, a }) => font !== now && a.w <= D.front).map(({ font }) => ({ label: `Use ${font.name}`, font }));
  const sideways = sized
    .filter(({ a }) => a.w <= D.rows && a.h <= D.front)
    .map(({ font }) => ({ label: font === now ? 'Turn it sideways' : `Use ${font.name}, sideways`, font, turn: true }));
  const own = sideways.filter((way) => way.font === now);
  return [...upright.slice(0, 2), ...(own.length || upright.length ? own : sideways.slice(0, 1))];
}

/** Move a piece to a free spot among the others. */
function placeFree(it, side, byEdge) {
  const others = { ...state.journal, items: state.journal.items.filter((each) => each !== it) };
  const { x, y } = freeSpot(others, pieceOf(it), side, pieceOf, { byEdge });
  Object.assign(it, { x, y });
}

/** Give a piece another style or turn it, and find it a place on the same side. */
function refit(it, side, { font, turn, scale = it.s }) {
  const j = state.journal;
  change(() => {
    if (font) it.z = font.id;
    it.s = scale;
    it.r = turn ? it.r | 1 : font ? 0 : it.r & 2;
    placeFree(it, side, turn);
    if (state.editing && it === selectedItem()) loadText(it);
  });
}

function fitSpacing(it, side, { st, turn }) {
  const j = state.journal;
  change(() => {
    resizeJournal(j, { st }, pieceOf);
    it.r = turn ? it.r | 1 : it.r & 2;
    if (turn) placeFree(it, side, true);
    else bringIn(it, pieceOf(it), side, dims(j));
  });
  say(`Stitches on this journal are now ${st} mm.`);
}

// ---- changing the selected piece ----

let pivot = null; // the middle that the last turn or resize went around: { it, x, y, middle, whole, side }

function changePiece(act) {
  const j = state.journal, it = selectedItem();
  if (!it) return;
  const stop = (act === 'smaller' || act === 'bigger') && sizeStop(act);
  if (stop) {
    say(stop, { warning: true });
    return;
  }
  const commit = begin();
  const D = dims(j), a = pieceOf(it);
  const nudge = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[act];
  const moveTo = (i) => {
    j.items.splice(state.selected, 1);
    j.items.splice(i, 0, it);
    state.selected = i;
  };
  /** Turn or scale around the middle of the piece. */
  const around = (edit) => {
    // Until the piece is moved, keep using the first middle, so four turns end where they began.
    if (pivot?.it !== it || pivot.x !== it.x || pivot.y !== it.y)
      pivot = { it, middle: [2 * it.x + a.w, 2 * it.y + a.h], whole: isWhole(it, a, D), side: sideOf(it, a, D) };
    edit();
    const b = pieceOf(it);
    [it.x, it.y] = [Math.floor((pivot.middle[0] - b.w) / 2), Math.floor((pivot.middle[1] - b.h) / 2)];
    if (pivot.whole) bringIn(it, b, pivot.side, D);
    else keepInReach(j, it, b);
    Object.assign(pivot, { x: it.x, y: it.y });
  };
  const actions = {
    center: () => (it.x = centeredX(sideOf(it, a, D), a, D)),
    turn: () => around(() => (it.r = (it.r + 1) % 4)),
    smaller: () => around(() => (it.s = SCALES[SCALES.indexOf(it.s) - 1])),
    bigger: () => around(() => (it.s = SCALES[SCALES.indexOf(it.s) + 1])),
    flip: () => (it.f = it.f ? 0 : 1),
    invert: () => (it.v = it.v ? 0 : 1),
    clear: () => (it.b = it.b ? 0 : 1),
    front: () => moveTo(j.items.length - 1),
    back: () => moveTo(0),
    copy: () => {
      const twin = { ...it, x: it.x + 3, y: it.y + 3 };
      keepInReach(j, twin, a);
      state.selected = j.items.push(twin) - 1;
    },
    remove: () => {
      j.items.splice(state.selected, 1);
      state.selected = -1;
    },
  };
  if (nudge) {
    it.x += nudge[0];
    it.y += nudge[1];
    keepInReach(j, it, a);
  } else actions[act]();
  commit(nudge && `nudge ${state.selected}`);
}

/** Put a text piece's words and style in the text box. */
function loadText(it) {
  $('text').value = it.txt;
  state.letterStyle = fontById(it.z).id;
  renderLetterStyles();
  renderLetterTray();
}

/** Select a text piece and let the text box change it. */
function editText(i, focus = true) {
  Object.assign(state, { selected: i, editing: true });
  if (focus) state.panel = 'letters';
  loadText(selectedItem());
  renderJournals();
  if (!focus) return;
  $('text').focus();
  $('text').select();
}

function stopEditing() {
  if (!state.editing) return;
  state.editing = false;
  $('text').value = '';
  renderLetterStyles();
}

// ---- adding pieces ----

/** Put a piece on the open journal: at a square if one is given, otherwise in the nearest free spot. */
export function addPiece(what, at) {
  const j = state.journal;
  if (!j) return false;
  if (j.items.length >= MAX_PIECES) {
    say(`This journal already has ${MAX_PIECES} pieces, the most it can hold.`, { warning: true });
    return false;
  }
  const it = { x: 0, y: 0, r: 0, f: 0, v: 0, s: 1, b: 1, c: hexColor(j.thread), ...what };
  const a = pieceOf(it);
  if (!a) return false;
  let full = false;
  change(() => {
    if (at) {
      it.x = Math.round(at[0] - a.w / 2);
      it.y = Math.round(at[1] - a.h / 2);
      keepInReach(j, it, a, reachInView());
    } else ({ x: it.x, y: it.y, full } = freeSpot(j, a, state.view === 'back' ? 0 : 1, pieceOf, { byEdge: it.p === 'text' && it.r % 2 === 1 }));
    stopEditing();
    state.selected = j.items.push(it) - 1;
  });
  if (full) say('This side is full, so it landed on top of another piece. Drag it where you want it.', { warning: true });
  if (narrow() && !at) showCover();
  return true;
}
function showCover() {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('view-tools').scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
}

/** The panel shows charts stitched in the open journal's colors. */
const trayColors = () => {
  const cover = hexColor(state.journal?.cover, '#9aab8c');
  return { cover, thread: showing(hexColor(state.journal?.thread, '#fafafa'), cover) };
};

const LIFT_DELAY = 260; // a finger has to rest this long before a tile lifts, so a swipe still scrolls
/** A chart in the panel: tap to add it, or drag it onto the cover. */
function tile(chart) {
  const button = el('button', { title: chart.title, 'aria-label': 'Add ' + chart.title });
  const { cover, thread } = trayColors(), letter = chart.kind === 'letters';
  button.append(stitchedTile(pieceOf({ p: chart.id }), thread, cover, letter ? chart.w : 26));
  let start = null, ghost = null, dragged = false, timer = 0;
  const follow = (e) => {
    ghost.style.left = e.clientX + 'px';
    ghost.style.top = e.clientY + 'px';
  };
  const lift = (e) => {
    button.setPointerCapture(e.pointerId);
    ghost = piecePreview(pieceOf({ p: chart.id }), 7, thread, cover);
    ghost.id = 'ghost';
    document.body.append(ghost);
    follow(e);
  };
  const stop = () => {
    clearTimeout(timer);
    start = null;
    ghost?.remove();
    ghost = null;
  };
  button.onclick = () => {
    if (!dragged) addPiece({ p: chart.id });
    dragged = false;
  };
  button.ondragstart = (e) => e.preventDefault();
  button.oncontextmenu = (e) => e.pointerType !== 'mouse' && e.preventDefault();
  button.onpointerdown = (e) => {
    if (e.button) return;
    dragged = false;
    start = [e.clientX, e.clientY];
    if (e.pointerType === 'mouse') button.setPointerCapture(e.pointerId);
    else timer = setTimeout(lift, LIFT_DELAY, e);
  };
  button.onpointermove = (e) => {
    if (!start) return;
    const far = Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 7;
    if (ghost) follow(e);
    else if (far && e.pointerType === 'mouse') lift(e);
    else if (far) stop();
  };
  button.onpointerup = (e) => {
    const moved = !!ghost;
    stop();
    if (!moved) return;
    dragged = true;
    setTimeout(() => (dragged = false), 60);
    const r = board.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    const [x, y] = squareAt(board, e, shown.cols, shown.rows);
    addPiece({ p: chart.id }, [x + shown.from, y - shown.pad]);
  };
  button.onpointercancel = stop;
  // once a tile is lifted, the page must not scroll under it
  button.addEventListener('touchmove', (e) => ghost && e.cancelable && e.preventDefault(), { passive: false });
  return button;
}

let trayLook = '';
/** Redraw the trays when the journal's colors have changed. */
function refreshTrays() {
  const look = Object.values(trayColors()).join();
  if (look === trayLook) return;
  trayLook = look;
  renderDesignTray();
  renderLetterTray();
}

export function renderDesignTray() {
  const list = designs(), hidden = designs({ all: true }).length - list.length;
  $('design-tray').replaceChildren(...list.map(tile));
  $('design-tray').hidden = !list.length;
  $('no-designs').hidden = list.length > 0;
  $('hidden-designs').hidden = !hidden;
  $('hidden-count').textContent = `${plural(hidden, 'design is', 'designs are')} hidden.`;
}

// ---- moving pieces on the cover ----

/** The columns a dragged piece has to stay in touch with. */
function reachInView() {
  const D = dims(state.journal);
  if (state.view === 'all') return [0, D.total];
  const left = sideLeft(state.view === 'front' ? 1 : 0, D);
  return [left, left + D.front];
}

/** The top piece under a square: one with a stitch there or beside it, or failing that one whose box covers it. */
function pieceUnder(x, y) {
  const { items } = state.journal;
  for (const exact of [true, false])
    for (let i = items.length - 1; i >= 0; i--) {
      const a = pieceOf(items[i]);
      const u = x - items[i].x, v = y - items[i].y;
      if (!a || u < -1 || v < -1 || u > a.w || v > a.h) continue;
      if (!exact) return i;
      for (let q = v - 1; q <= v + 1; q++)
        for (let p = u - 1; p <= u + 1; p++)
          if (p >= 0 && q >= 0 && p < a.w && q < a.h && a.d[q * a.w + p]) return i;
    }
  return -1;
}

const pointAt = (e) => {
  const [x, y] = squareAt(board, e, shown.cols, shown.rows);
  return [x + shown.from, y - shown.pad];
};
board.onpointerdown = (e) => {
  if (!state.journal || !shown || e.button || !e.isPrimary) return;
  const [x, y] = pointAt(e), i = pieceUnder(Math.floor(x), Math.floor(y));
  const it = state.journal.items[i];
  if (it) {
    drag = { it, dx: x - it.x, dy: y - it.y, commit: begin(), moved: false, centered: false };
    board.setPointerCapture(e.pointerId);
    if (it.p === 'text' && !(state.editing && i === state.selected)) {
      editText(i, false);
      return;
    }
  }
  state.selected = i;
  renderJournals();
};
board.onpointermove = (e) => {
  if (!drag) return;
  const { it } = drag, a = pieceOf(it), D = dims(state.journal);
  const [px, py] = pointAt(e);
  let x = Math.round(px - drag.dx);
  const y = Math.round(py - drag.dy);
  // slip into the middle of the side when it is one stitch away
  const middle = centeredX(sideOf({ x }, a, D), a, D);
  if (x === it.x && y === it.y) return;
  drag.centered = Math.abs(x - middle) <= 1;
  if (drag.centered) x = middle;
  drag.moved = true;
  Object.assign(it, { x, y });
  keepInReach(state.journal, it, a, reachInView());
  redrawBoard();
};
board.onpointerup = board.onpointercancel = () => {
  if (!drag) return;
  const { commit, moved } = drag;
  drag = null;
  if (moved) commit();
};
// The page scrolls from the cover unless the finger is on a piece.
board.addEventListener('touchstart', (e) => drag && e.cancelable && e.preventDefault(), { passive: false });
board.ondblclick = () => selectedItem()?.p === 'text' && editText(state.selected);
board.onkeydown = (e) => {
  if (!selectedItem()) return;
  const act = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Delete: 'remove', Backspace: 'remove' }[e.key];
  if (act) {
    e.preventDefault();
    changePiece(act);
  } else if (e.key === 'Escape') {
    state.selected = -1;
    renderJournals();
  }
};

// ---- size panel ----

$('notebook').append(...NOTEBOOK_SIZES.map((s, i) => new Option(s.name, i)), new Option('Custom size', 'custom'));

const SIZE_FIELDS = { width: 'w', height: 'h', spine: 'sp', spacing: 'st', clear: 'sf' };
const SIZE_NAMES = { w: 'The width', h: 'The height', sp: 'The spine', st: 'Stitch spacing', sf: 'The margin guide' };

function renderSizes(j) {
  for (const [id, key] of Object.entries(SIZE_FIELDS)) {
    if (document.activeElement === $(id)) continue;
    $(id).value = key === 'st' ? String(+j.st.toFixed(2)) : inUnit(j[key], j.u);
  }
  for (const s of $$('.unit')) s.textContent = j.u;
  $('unit').value = j.u;
  const known = NOTEBOOK_SIZES.findIndex((s) => Math.abs(s.width - j.w) < 0.6 && Math.abs(s.height - j.h) < 0.6);
  $('notebook').value = known < 0 ? 'custom' : known;
  const D = dims(j);
  $('size-note').textContent =
    `Each side is ${D.front} x ${D.rows} stitches, and the spine is ${D.spine}. ` +
    `That is ${(25.4 / j.st).toFixed(1)} stitches per inch.`;
  $('same-size').hidden = state.journals.length < 2;
}

for (const [id, key] of Object.entries(SIZE_FIELDS))
  $(id).onchange = () => {
    const j = state.journal, unit = key === 'st' ? 'mm' : j.u;
    const typed = parseFloat($(id).value);
    let mm = typed * UNITS[unit];
    if (Number.isFinite(mm)) {
      const [low, high] = key === 'sf' ? [0, mostClearEdge(j)] : LIMITS[key];
      if (mm < low || mm > high) {
        const set = Math.min(high, Math.max(low, mm));
        const range = `${SIZE_NAMES[key]} can be ${inUnit(low, unit)} to ${inUnit(high, unit)} ${unit}.`;
        // 21 inches is almost always a notebook measured in centimetres
        const inCm = (key === 'w' || key === 'h') && unit === 'in' && typed <= 42;
        say(inCm ? `${range} Did you mean ${typed} cm?` : `${range} I set it to ${inUnit(set, unit)}.`, {
          warning: true,
          action: inCm && { label: 'Yes, use cm', run: () => useCentimetres(j, key, typed) },
        });
        mm = set;
      }
      if (key === 'st' && Math.abs(mm - DEFAULT_STITCH) < 0.005) mm = DEFAULT_STITCH;
      change(() => resizeJournal(j, { [key]: mm }, pieceOf));
    }
    $(id).value = key === 'st' ? String(+j.st.toFixed(2)) : inUnit(j[key], unit);
  };

/** Read the numbers already typed as inches as centimetres. */
function useCentimetres(j, key, typed) {
  const twin = key === 'w' ? 'h' : 'w';
  const [low] = LIMITS[twin], also = (j[twin] / UNITS.in) * UNITS.cm;
  const patch = { u: 'cm', [key]: typed * UNITS.cm };
  if (also >= Math.max(low, 90)) patch[twin] = also; // 14.8 typed just before belongs with it
  change(() => resizeJournal(j, patch, pieceOf), '', [j]);
}

$('notebook').onchange = (e) => {
  const size = NOTEBOOK_SIZES[e.target.value];
  if (size) change(() => resizeJournal(state.journal, { w: size.width, h: size.height, u: size.unit }, pieceOf));
  else {
    $('width').focus();
    $('width').select();
  }
};
$('unit').onchange = (e) => change(() => (state.journal.u = e.target.value));
$('same-size').onclick = () => {
  const { w, h, st, sp, sf, u } = state.journal;
  const hasCut = (j) => j.items.some((it) => isCutText(j, it));
  const troubled = () => state.journals.filter((j) => hasCrossing(j, pieceOf) || j.items.some((it) => !isWhole(it, pieceOf(it), dims(j))));
  const already = troubled(); // overlaps and overhangs that were there before may be on purpose, but cut-off words are not
  const resizeAll = () => state.journals.forEach((j) => j !== state.journal && resizeJournal(j, { w, h, st, sp, sf, u }, pieceOf));
  const step = change(resizeAll, '', state.journals);
  const cut = troubled().filter((j) => hasCut(j) || !already.includes(j)).map((j) => j.name);
  say(
    `All ${state.journals.length} journals are now this size.` +
      (cut.length ? ` Not everything fits on ${cut.slice(0, 4).join(', ')}${cut.length > 4 ? ` and ${cut.length - 4} more` : ''}.` : ''),
    { action: { label: 'Undo', run: () => undo(step) } },
  );
};

// ---- color panel ----

function renderSwatches(box, colors, now, pick) {
  if (!box.children.length) {
    let commit = null; // one undo step for a whole visit to the color picker
    box.append(
      ...colors.map(([name, c]) => {
        const b = el('button', { className: 'swatch', title: name, 'aria-label': name, data: { color: c }, onclick: () => change(() => pick(c)) });
        b.style.background = c;
        return b;
      }),
      el('label', { className: 'any-color' },
        el('input', {
          type: 'color',
          'aria-label': 'Any color',
          oninput: (e) => {
            commit ||= begin();
            pick(e.target.value);
            redrawBoard();
          },
          onchange: () => {
            commit?.();
            commit = null;
          },
        }),
        'Any color',
      ),
    );
  }
  for (const b of $$('.swatch', box)) b.setAttribute('aria-pressed', b.dataset.color === now);
  $$('input', box)[0].value = now;
}

function renderColors(j, it) {
  const thread = threadOf(j, it);
  $('cover-title').textContent = `Cover: ${colorName(hexColor(j.cover))}`;
  $('thread-title').textContent = `${it ? 'Thread for the selected piece' : 'Thread for everything'}: ${colorName(thread)}`;
  renderSwatches($('covers'), COVER_COLORS, hexColor(j.cover), (c) => (state.journal.cover = c));
  renderSwatches($('threads'), THREAD_COLORS, thread, (c) => {
    const picked = selectedItem();
    for (const each of picked ? [picked] : state.journal.items) each.c = c;
    state.journal.thread = c;
  });
  const lost = hardToSee(thread, hexColor(j.cover));
  $('thread-tip').textContent = lost
    ? 'This thread is close to the cover color, so it will be hard to see.'
    : 'To color one piece on its own, tap it on the cover first.';
  $('thread-tip').hidden = !lost && (!!it || j.items.length < 2);
  $('thread-all').hidden = !it || j.items.length < 2;
}
$('thread-all').onclick = () =>
  change(() => {
    const c = threadOf(state.journal, selectedItem());
    for (const it of state.journal.items) it.c = c;
    state.journal.thread = c;
  });

// ---- letter panel ----

export function renderLetterStyles() {
  const ink = getComputedStyle(document.body).color, typed = $('text').value.trim().slice(0, 6);
  redraw(
    $('styles'),
    FONTS.map((font) => {
      const on = font.id === state.letterStyle;
      const sample = trim(layoutText(typed, font)) || trim(layoutText(font.glyphs.a ? 'Abc' : 'ABC', font));
      return el('button', {
        type: 'button',
        data: { key: font.id },
        'aria-pressed': on,
        onclick: () => {
          const it = selectedItem();
          if (it?.p === 'text' && !$('text').value.trim()) {
            // words that were only just added: the style is for them
            state.editing = true;
            $('text').value = it.txt;
          }
          state.letterStyle = font.id;
          renderLetterStyles();
          renderLetterTray();
          typeText();
        },
      }, piecePreview(sample, 4, ink), el('span', {}, font.name), el('small', {}, font.about));
    }),
  );
}
export const renderLetterTray = () =>
  $('letter-tray').replaceChildren(...LETTERS.filter((c) => c.group === fontById(state.letterStyle).name).map(tile));

function renderText() {
  const j = state.journal, typed = $('text').value.trim(), z = state.letterStyle, font = fontById(z);
  $('text-label').textContent = state.editing ? 'Change the selected text' : 'Your text';
  $('add-text').textContent = state.editing ? 'Done' : 'Add to cover';
  const laid = layoutText(typed, font), a = laid.w ? trim(laid) : null;
  $('add-text').disabled = !a;
  $('preview').hidden = !a;
  $('fit').hidden = !typed;
  $('fit-fixes').hidden = true;
  if (!typed || !j) return;
  if (!a) {
    $('fit').textContent = 'None of those characters are in this style. Try A to Z, numbers or &.';
    return;
  }
  const size = Math.max(4, Math.min(12, Math.floor(640 / a.w))), cover = hexColor(j.cover), D = dims(j);
  $('preview').style.background = cover;
  $('preview').replaceChildren(piecePreview(a, size, threadOf(j, selectedItem()), cover));

  const sideways = state.editing && selectedItem().r % 2 === 1, room = sideways ? D.rows : D.front, tooWide = a.w > room;
  const notes = [`${a.w} stitches ${sideways ? 'long, sideways' : 'wide'}. One side is ${room}${sideways ? ' tall' : ''}${tooWide ? '' : ', so it fits'}.`];
  if (!font.glyphs.a && /[a-z]/.test(typed)) notes.push('This style has capitals only.');
  if (laid.skipped) notes.push(`${plural(laid.skipped, 'character is', 'characters are')} not in this style and will be left out.`);
  if (tooWide && !state.editing) {
    // while editing, the same choices are under the cover
    const ways = waysToFit(typed, z);
    if (!ways.length) notes.push('It is too long for one piece. Try adding it as two.');
    $('fit-fixes').hidden = !ways.length;
    $('fit-fixes').replaceChildren(
      ...ways.map((way) =>
        el('button', {
          type: 'button',
          onclick: () => {
            state.letterStyle = way.font.id;
            if (way.turn) addText({ r: 1 });
            renderLetterStyles();
            renderLetterTray();
            renderText();
          },
        }, !way.turn ? way.label : way.font === font ? 'Add it sideways' : `Add it sideways in ${way.font.name}`),
      ),
    );
  }
  $('fit').textContent = notes.join(' ');
}

/** The text box or style changed. While editing, the piece on the cover follows along. */
function typeText() {
  const it = selectedItem(), txt = $('text').value.trim(), z = state.letterStyle;
  const b = state.editing && txt && pieceOf({ ...it, txt, z });
  if (!b) {
    renderText();
    return;
  }
  change(() => {
    const D = dims(state.journal), a = pieceOf(it), side = sideOf(it, a, D);
    const centered = Math.abs(it.x - centeredX(side, a, D)) <= 1;
    Object.assign(it, { txt, z, y: it.y + Math.trunc((a.h - b.h) / 2) });
    it.x = centered ? centeredX(side, b, D) : it.x + Math.trunc((a.w - b.w) / 2);
    keepInReach(state.journal, it, b);
  }, `text ${state.selected}`);
}
$('text').oninput = () => {
  renderLetterStyles();
  typeText();
};
function addText(how) {
  const txt = $('text').value.trim();
  if (!txt || !addPiece({ p: 'text', txt, z: state.letterStyle, ...how })) return;
  $('text').value = '';
  $('text').blur();
  renderLetterStyles();
  renderJournals();
}
$('text-form').onsubmit = (e) => {
  e.preventDefault();
  if (!state.editing) {
    addText();
    return;
  }
  state.selected = -1;
  $('text').blur();
  renderJournals();
  if (narrow()) showCover();
};

// ---- print panel ----

for (const id of ['stitch-look', 'paper']) {
  const before = remember(id);
  if (before && [...$(id).options].some((o) => o.value === before)) $(id).value = before;
  $(id).onchange = () => {
    remember(id, $(id).value);
    renderJournals();
  };
}

const coverSizes = (j) => {
  const D = dims(j);
  return {
    width: j.w, height: j.h, stitch: j.st, clear: j.sf, cols: D.front, rows: D.rows,
    measured: `${inUnit(j.w, j.u)} x ${inUnit(j.h, j.u)} ${j.u}`,
  };
};

function renderPrint(counts) {
  $('not-printed').textContent = leftOut(counts);
  $('not-printed').hidden = !leftOut(counts);
  const { across, down } = sheetPlan(coverSizes(state.journal), $('paper').value);
  $('cut-step').textContent =
    across * down === 1
      ? 'Cut along the thick line and tape the sheet to the cover.'
      : `Each side prints on ${across * down} sheets. Trim them on the dashed lines, tape them together, then tape that to the cover.`;

  const many = state.journals.length > 1;
  $('print-all').hidden = $('all-counts').hidden = !many;
  $('cut-off').hidden = true;
  if (!many) return;
  const totals = new Map(), cut = [];
  for (const j of state.journals) {
    const each = countStitches(j);
    if (j !== state.journal && leftOut(each)) cut.push(j);
    for (const [c, n] of each.threads) totals.set(c, (totals.get(c) || 0) + n);
  }
  $('all-counts').textContent = totals.size ? `Thread for all ${state.journals.length} journals: ${listThreads(totals)}.` : '';
  $('cut-off').hidden = !cut.length;
  const open = (j) => () => {
    openJournal(j);
    renderJournals();
    if (narrow()) showCover();
  };
  $('cut-off').replaceChildren(
    el('p', {}, 'Some stitches on these journals will not print. Open one to fix it:'),
    ...cut.map((j) => el('button', { className: 'link', onclick: open(j) }, j.name || 'Untitled')),
  );
}

async function addTemplates(pdf, j) {
  const D = dims(j), F = flatten(j, pieceOf);
  const colors = [];
  const side = (name) => {
    const left = sideLeft(name === 'front' ? 1 : 0, D);
    const cells = new Uint16Array(D.front * D.rows);
    for (let y = 0; y < D.rows; y++)
      for (let x = 0; x < D.front; x++) {
        const v = F.o[(y + MARGIN) * F.w + x + left + MARGIN];
        if (!v) continue;
        const hex = threadOf(j, j.items[v - 1]);
        let i = colors.findIndex((c) => c.hex === hex);
        if (i < 0) i = colors.push({ hex, name: colorName(hex) }) - 1;
        cells[y * D.front + x] = i + 1;
      }
    return { name, title: `${printable(j.name) || 'Journal'}, ${name}`, cells };
  };
  const both = [side('front'), side('back')], want = $('sides').value;
  let sides = both.filter((s) => (want === 'stitched' ? count(s.cells) : want === 'both' || want === s.name));
  if (!sides.length) sides = [both[0]];
  await coverTemplates(pdf, sides, coverSizes(j), colors, { style: $('stitch-look').value, paper: $('paper').value });
}

/** Make a file and hand it over, with a message either way. */
export async function deliver(name, extension, make) {
  say(extension === 'pdf' ? 'Making the PDF…' : 'Making the file…');
  await new Promise((done) => setTimeout(done, 30)); // let the message show first
  try {
    await saveFile(`${safeName(name)}.${extension}`, await make());
    say(extension === 'pdf' ? 'PDF saved. Print it at 100%.' : 'File saved.');
  } catch (e) {
    if (e?.code === 'declined') say('Download cancelled.');
    else if (e?.message === 'unavailable') say('Downloads are not available in this view. Open the page while signed in.', { warning: true });
    else say('That download did not go through. Try again.', { warning: true });
  }
}

$('print-journal').onclick = () =>
  deliver(`${state.journal.name || 'Journal'} template`, 'pdf', async () => {
    const pdf = new PdfDocument();
    await addTemplates(pdf, state.journal);
    return pdf.toBlob();
  });
$('print-all').onclick = () =>
  deliver('All journal templates', 'pdf', async () => {
    const pdf = new PdfDocument();
    const used = state.journals.filter((j) => j.items.length);
    for (const j of used.length ? used : [state.journal]) await addTemplates(pdf, j);
    return pdf.toBlob();
  });
$('save-picture').onclick = () =>
  deliver(`${state.journal.name || 'Journal'} mockup`, 'png', () => {
    const j = state.journal, D = dims(j), room = 4;
    const size = Math.max(6, Math.min(16, Math.floor(3000 / D.total)));
    const canvas = Object.assign(document.createElement('canvas'), { width: (D.total + 2 * room) * size, height: (D.rows + 2 * room) * size });
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff5d9';
    g.fillRect(0, 0, canvas.width, canvas.height);
    drawMockup(g, j, { size, from: -room, top: room });
    return Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), (c) => c.charCodeAt(0));
  });

// ---- buttons ----

for (const b of $$('[data-view]'))
  b.onclick = () => {
    state.view = b.dataset.view;
    letGoIfHidden();
    renderJournals();
  };
$('chart-look').onclick = () => {
  state.look = state.look === 'chart' ? 'mockup' : 'chart';
  renderJournals();
};
for (const b of $$('[data-act]')) b.onclick = () => changePiece(b.dataset.act);
for (const b of $$('[data-open]'))
  b.onclick = () => {
    openPanel(b.dataset.open);
    if (b.dataset.open === 'letters') $('text').focus();
  };
$$('[data-panel]').forEach((b, i, all) => {
  b.onclick = () => openPanel(b.dataset.panel);
  b.onkeydown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = all[(i + step + all.length) % all.length];
    next.click();
    next.focus();
  };
});
$('undo').onclick = () => undo();
new ResizeObserver(redrawBoard).observe($('stage'));
addEventListener('resize', redrawBoard);

/** Take a drawing off every journal. Returns a function that puts everything back. */
export function forgetChart(id) {
  const touched = state.journals.filter((j) => j.items.some((it) => it.p === id));
  const before = touched.map((j) => j.items);
  for (const j of touched) {
    j.items = j.items.filter((it) => it.p !== id);
    saveJournal(j);
  }
  state.selected = -1;
  return () =>
    touched.forEach((j, i) => {
      if (!state.journals.includes(j)) return;
      j.items = before[i];
      saveJournal(j);
    });
}
/**
 * A drawing on some journals was changed: keep its other stitches where they were, in the undo history too.
 * `moved` is how far the drawing slid on its grid.
 */
export function holdPlace(before, after, moved) {
  const hold = (j) => {
    for (const it of j.items.filter((each) => each.p === after.id)) {
      const [dx, dy] = cornerShift(before, after, it, moved);
      it.x += dx;
      it.y += dy;
    }
  };
  history.forEach((step) => step.before.forEach(hold));
  for (const j of state.journals) {
    if (!j.items.some((it) => it.p === after.id)) continue;
    hold(j);
    saveJournal(j);
  }
}
export const journalsUsing = (id) => state.journals.filter((j) => j.items.some((it) => it.p === id)).length;

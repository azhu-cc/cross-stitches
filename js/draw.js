// The Draw section: a grid of any size for making your own charts.
import { bounds, count, DEFAULT_STITCH, dims, inUnit, newId, packBits, recenter, trim, unpackBits } from './core.js';
import { findChart, MY_GROUP } from './charts.js';
import { paintChart } from './paint.js';
import { chartSheets } from './pdf.js';
import { addPiece, deliver, holdPlace } from './journals.js';
import { remember } from './storage.js';
import { designs, hooks, state, storeDrawing } from './state.js';
import { $, $$, plural, say, squareAt } from './ui.js';

const SMALLEST = 5, LARGEST = 120;
const PRESETS = [[20, 20], [30, 30], [40, 40], [60, 60]];
const pad = $('pad'), room = $('pad-room');
// moved is how far the drawing has slid on its grid since it was opened or saved
const blank = (w, h) => ({ w, h, d: new Uint8Array(w * h), moved: [0, 0] });
const slid = ([x, y], dx, dy) => [x + dx, y + dy];

let art = blank(30, 30);
let editing = null; // id of the saved chart being changed
let sitting = {}; // stands for the drawing being worked on, from opening or starting it to the next one
let tool = 'pen';
let zoomed = false;
const past = [], future = [];
const mirror = { x: false, y: false };

try {
  const draft = JSON.parse(remember('draft'));
  if (draft?.bits && draft.w && draft.h) {
    art = { w: draft.w, h: draft.h, d: unpackBits(draft.bits, draft.w * draft.h), moved: draft.moved || [0, 0] };
    editing = draft.id || null;
    $('drawing-name').value = draft.name || '';
  }
} catch {
  /* no draft yet */
}

let frame = 0;
export function renderPad() {
  frame ||= requestAnimationFrame(() => {
    frame = 0;
    if ($('section-draw').hidden) return;
    // keep the squares a comfortable size, and whole pixels so the lines stay even
    const sharp = Math.min(devicePixelRatio || 1, 2), above = room.getBoundingClientRect().top + scrollY;
    const tallest = innerWidth < 900 ? innerHeight * 0.74 : Math.max(320, innerHeight - above - 60);
    const fit = Math.min(room.clientWidth, (tallest * art.w) / art.h, art.w * 26);
    const size = Math.max(3, Math.floor(((zoomed ? Math.max(fit * 2.2, room.clientWidth) : fit) * sharp - 1) / art.w));
    pad.style.width = (art.w * size + 1) / sharp + 'px';
    paintChart(pad, art.w, art.h, size, (x, y) => art.d[y * art.w + x]);
  });
  $('draw-undo').disabled = !past.length;
  $('draw-redo').disabled = !future.length;
  for (const id of ['grid-width', 'grid-height'])
    if (document.activeElement !== $(id)) $(id).value = id === 'grid-width' ? art.w : art.h;
  const j = state.journal, D = j && dims(j);
  $('cover-grid').textContent = D ? `My cover, ${D.front} x ${D.rows}` : 'My cover';
  const preset = PRESETS.findIndex(([w, h]) => w === art.w && h === art.h);
  $('grid-preset').value = preset >= 0 ? preset : D && D.front === art.w && D.rows === art.h ? 'cover' : 'custom';
  const st = j?.st || DEFAULT_STITCH, unit = j?.u || 'cm';
  $('grid-note').textContent = `Stitched, that is ${inUnit(art.w * st, unit)} x ${inUnit(art.h * st, unit)} ${unit} at your spacing.`;
  const name = editing && findChart(editing)?.title;
  $('pad-note').textContent =
    `${plural(count(art.d), 'stitch', 'stitches')}. ${name ? `Changing ${name}. ` : ''}` +
    (zoomed ? 'Use Move, or two fingers, to see the rest.' : '');
  $('save-drawing').textContent = name ? 'Save changes' : 'Save to my designs';
  for (const b of $$('[data-tool]')) b.setAttribute('aria-pressed', b.dataset.tool === tool);
  document.querySelector('[data-tool="move"]').hidden = !zoomed;
  pad.classList.toggle('moving', tool === 'move');
  $('zoom').textContent = zoomed ? 'Zoom out' : 'Zoom in';
}

// ---- changes and undo ----

const snapshot = () => ({ art: { ...art, d: art.d.slice() }, editing, sitting, name: $('drawing-name').value });
function show(saved) {
  ({ art, editing, sitting } = saved);
  if (editing && !findChart(editing)) editing = null; // it was deleted since
  $('drawing-name').value = saved.name;
  finish();
}
function step() {
  past.push(snapshot());
  if (past.length > 100) past.shift();
  future.length = 0;
}
function finish() {
  remember('draft', JSON.stringify({ w: art.w, h: art.h, bits: packBits(art.d), moved: art.moved, id: editing, name: $('drawing-name').value }));
  renderPad();
}
function change(next) {
  step();
  art = next;
  finish();
}
export function undoDrawing() {
  if (!past.length) return;
  future.push(snapshot());
  show(past.pop());
}
export function redoDrawing() {
  if (!future.length) return;
  past.push(snapshot());
  show(future.pop());
}
$('draw-undo').onclick = undoDrawing;
$('draw-redo').onclick = redoDrawing;

// ---- drawing ----

/** A square and its mirror images. */
const mirrored = (x, y) =>
  (mirror.x ? [x, art.w - 1 - x] : [x]).flatMap((u) => (mirror.y ? [y, art.h - 1 - y] : [y]).map((v) => [u, v]));
const onGrid = (x, y) => x >= 0 && y >= 0 && x < art.w && y < art.h;

function dot(x, y, value) {
  if (onGrid(x, y)) for (const [u, v] of mirrored(x, y)) art.d[v * art.w + u] = value;
}
function fill(x, y) {
  const from = art.d[y * art.w + x], todo = mirrored(x, y);
  while (todo.length) {
    const [u, v] = todo.pop();
    if (!onGrid(u, v) || art.d[v * art.w + u] !== from) continue;
    art.d[v * art.w + u] = 1 - from;
    todo.push([u + 1, v], [u - 1, v], [u, v + 1], [u, v - 1]);
  }
}

let stroke = null; // { last, value, tapped }
const fingers = new Map(); // pointers on the grid
const squareUnder = (e) => squareAt(pad, e, art.w, art.h).map(Math.floor);

/** Slide the zoomed grid, or the page when the grid already fits. */
function pan(dx, dy) {
  const before = room.scrollTop;
  room.scrollBy(-dx, -dy);
  if (room.scrollTop === before) scrollBy(0, -dy);
}

pad.onpointerdown = (e) => {
  if (e.button) return;
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  pad.setPointerCapture(e.pointerId);
  if (fingers.size > 1) {
    // a second finger means moving, so take back what the first one drew
    if (stroke) {
      stroke = null;
      ({ art } = past.pop());
      finish();
    }
    return;
  }
  const [x, y] = squareUnder(e);
  if (tool === 'move' || !onGrid(x, y)) return;
  step();
  if (tool === 'fill') {
    fill(x, y);
    finish();
    return;
  }
  const was = art.d[y * art.w + x];
  stroke = { last: [x, y], value: tool === 'pen' ? 1 : 0, tapped: tool === 'pen' && was === 1 };
  dot(x, y, stroke.value);
  renderPad();
};
pad.onpointermove = (e) => {
  const from = fingers.get(e.pointerId);
  if (!from) return;
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (tool === 'move' || fingers.size > 1) {
    pan((e.clientX - from[0]) / fingers.size, (e.clientY - from[1]) / fingers.size);
    return;
  }
  if (!stroke) return;
  const [x, y] = squareUnder(e), [x0, y0] = stroke.last;
  const steps = Math.max(Math.abs(x - x0), Math.abs(y - y0));
  if (!steps) return;
  for (let i = 1; i <= steps; i++)
    dot(Math.round(x0 + ((x - x0) * i) / steps), Math.round(y0 + ((y - y0) * i) / steps), stroke.value);
  Object.assign(stroke, { last: [x, y], tapped: false });
  renderPad();
};
pad.onpointerup = pad.onpointercancel = (e) => {
  fingers.delete(e.pointerId);
  if (!stroke) return;
  if (stroke.tapped) dot(...stroke.last, 0); // a tap on a stitch takes it out
  stroke = null;
  finish();
};

for (const b of $$('[data-tool]'))
  b.onclick = () => {
    tool = b.dataset.tool;
    renderPad();
  };
for (const axis of ['x', 'y'])
  $('mirror-' + axis).onclick = (e) => {
    mirror[axis] = !mirror[axis];
    e.target.setAttribute('aria-pressed', mirror[axis]);
  };
$('zoom').onclick = () => {
  zoomed = !zoomed;
  if (!zoomed && tool === 'move') tool = 'pen';
  renderPad();
  // after the grid has its new size, look at the middle of it
  if (zoomed) requestAnimationFrame(() => room.scrollTo((room.scrollWidth - room.clientWidth) / 2, (room.scrollHeight - room.clientHeight) / 2));
};
$('swap').onclick = () => change({ ...art, d: art.d.map((v) => 1 - v) });
$('clear-grid').onclick = () => change(blank(art.w, art.h));
for (const b of $$('[data-shift]'))
  b.onclick = () => {
    const [dx, dy] = b.dataset.shift.split(',').map(Number);
    const moved = blank(art.w, art.h);
    art.d.forEach((v, i) => {
      const x = (i % art.w) + dx, y = Math.floor(i / art.w) + dy;
      if (v && onGrid(x, y)) moved.d[y * art.w + x] = 1;
    });
    change({ ...moved, moved: slid(art.moved, dx, dy) });
  };

// ---- grid size ----

function setGrid(w, h) {
  if (w === art.w && h === art.h) return;
  const before = count(art.d), next = recenter(art, w, h);
  change({ ...next, moved: slid(art.moved, Math.trunc((w - art.w) / 2), Math.trunc((h - art.h) / 2)) });
  if (count(next.d) < before) say('Some stitches were outside the smaller grid.', { action: { label: 'Undo', run: undoDrawing } });
}
const TOO_BIG = `A grid can be ${SMALLEST} to ${LARGEST} stitches each way`;
$('grid-preset').onchange = (e) => {
  const v = e.target.value;
  if (v === 'custom') {
    $('grid-width').focus();
    $('grid-width').select();
  } else if (v === 'cover' && state.journal) {
    const D = dims(state.journal);
    if (Math.max(D.front, D.rows) > LARGEST) say(`${TOO_BIG}, so this is as much of your cover as fits.`);
    setGrid(Math.min(LARGEST, D.front), Math.min(LARGEST, D.rows));
  } else if (PRESETS[v]) setGrid(...PRESETS[v]);
};
for (const id of ['grid-width', 'grid-height'])
  $(id).onchange = () => {
    const typed = Math.round(parseFloat($(id).value));
    const n = Math.min(LARGEST, Math.max(SMALLEST, typed));
    if (Number.isFinite(typed)) {
      if (n !== typed) say(`${TOO_BIG}, so I set it to ${n}.`);
      setGrid(id === 'grid-width' ? n : art.w, id === 'grid-height' ? n : art.h);
    }
    $(id).value = id === 'grid-width' ? art.w : art.h;
    renderPad();
  };
$('trim-grid').onclick = () => {
  const a = trim(art);
  if (!a) say('Add some stitches first.');
  else {
    const w = Math.max(SMALLEST, a.w), h = Math.max(SMALLEST, a.h), { left, top } = bounds(art);
    change({ ...recenter(a, w, h), moved: slid(art.moved, Math.trunc((w - a.w) / 2) - left, Math.trunc((h - a.h) / 2) - top) });
  }
};

// ---- opening and saving ----

/** Open a chart here: one of your own to change it, or any chart as a new copy. */
export function openInDraw(chart, { copy = false } = {}) {
  const own = chart.group === MY_GROUP;
  step();
  editing = own && !copy ? chart.id : null;
  $('drawing-name').value = (!copy && own ? chart.title : own ? `${chart.title} copy` : `My ${chart.title.toLowerCase()}`).slice(0, 40);
  art = { w: chart.w, h: chart.h, d: chart.d.slice(), moved: [0, 0] };
  sitting = {};
  finish();
  hooks.openSection('draw');
  room.scrollIntoView({ block: 'nearest' });
}
/** A saved chart was deleted. Returns a function for when it is put back. */
export function forgetDrawing(id) {
  const held = editing === id ? sitting : null;
  if (held) editing = null;
  finish();
  return () => {
    if (held && sitting === held) editing = id;
    finish();
  };
}
export function renderStartList() {
  $('start-from').replaceChildren(new Option('Pick a design', ''), ...designs().map((c) => new Option(c.title, c.id)));
}
$('start-from').onchange = (e) => {
  const chart = findChart(e.target.value);
  e.target.value = '';
  if (!chart) return;
  openInDraw(chart, { copy: true });
  say(`Started from ${chart.title}.`, { action: { label: 'Undo', run: undoDrawing } });
};
$('new-drawing').onclick = () => {
  const busy = count(art.d) > 0;
  step();
  editing = null;
  $('drawing-name').value = '';
  art = blank(art.w, art.h);
  sitting = {};
  finish();
  if (busy) say('Here is a clean grid.', { action: { label: 'Undo', run: undoDrawing } });
};
$('drawing-name').oninput = finish;
$('drawing-name').onkeydown = (e) => {
  if (e.key === 'Enter') $('save-drawing').click();
};

$('save-drawing').onclick = () => {
  if (!state.ready) {
    say('Still opening your saved charts. Try again in a moment.');
    return;
  }
  if (!count(art.d)) {
    say('Add some stitches first.');
    return;
  }
  const old = state.drawings.find((m) => m.id === editing);
  const title = $('drawing-name').value.trim() || `My chart ${state.drawings.length + (old ? 0 : 1)}`;
  const m = { id: old?.id || 'm-' + newId(), title, w: art.w, h: art.h, d: art.d.slice(), t: old?.t || Date.now() };
  editing = m.id;
  $('drawing-name').value = title;
  const kept = storeDrawing(m);
  if (old) holdPlace(old, m, art.moved);
  // undo steps from before this save now belong to the saved chart, and count from where it is
  const [x, y] = art.moved;
  for (const each of [...past, ...future]) {
    if (each.sitting !== sitting && each.editing !== m.id) continue;
    each.editing = m.id;
    each.art.moved = slid(each.art.moved, -x, -y);
  }
  art.moved = [0, 0];
  finish();
  hooks.chartsChanged();
  if (!kept) return;
  say(`${title} is saved in Designs.`, {
    action: {
      label: 'Put it on a journal',
      run: () => {
        if (state.view === 'back') state.view = 'front';
        hooks.openSection('journals');
        addPiece({ p: m.id });
      },
    },
  });
};
$('drawing-pdf').onclick = () => {
  if (!count(art.d)) {
    say('Add some stitches first.');
    return;
  }
  const title = $('drawing-name').value.trim() || 'My chart';
  const stitch = state.journal?.st || DEFAULT_STITCH;
  deliver(title, 'pdf', () => chartSheets([{ title, label: title, group: MY_GROUP, ...art }], { stitch, paper: $('paper').value }));
};
addEventListener('resize', renderPad);

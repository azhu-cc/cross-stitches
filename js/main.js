// Start here: opens saved work, then wires the sections together.
import { MAX_JOURNALS } from './config.js';
import { newId, readDrawing, readJournal } from './core.js';
import { BUILT_IN, pieceOf } from './charts.js';
import { openStore, remember } from './storage.js';
import {
  deliver, newJournal, openJournal, redrawBoard, renderDesignTray, renderJournals, renderLetterStyles, renderLetterTray,
} from './journals.js';
import { openLibrary, renderLibrary, startChoosing } from './library.js';
import { redoDrawing, renderPad, renderStartList, undoDrawing } from './draw.js';
import { stitchHeading } from './paint.js';
import { dropBlank, hooks, packDrawing, saveJournal, state, storeDrawing, useDrawings } from './state.js';
import { $, $$, hush, plural, say } from './ui.js';

const SECTIONS = ['journals', 'letters', 'designs', 'draw'];

hooks.chartsChanged = () => {
  renderDesignTray();
  renderStartList();
  renderLibrary();
  renderJournals();
};

hooks.openSection = (name) => {
  if (location.hash.slice(1) !== name) location.hash = name; // showSection follows, see hashchange below
  showSection();
};

let section = '';
function showSection() {
  let name = location.hash.slice(1);
  if (!SECTIONS.includes(name)) name = SECTIONS[0];
  if (name !== section) {
    hush();
    scrollTo(0, 0);
  }
  section = name;
  const library = name === 'letters' || name === 'designs';
  $('section-journals').hidden = name !== 'journals';
  $('section-library').hidden = !library;
  $('section-draw').hidden = name !== 'draw';
  for (const a of $$('nav a')) {
    if (a.hash === '#' + name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (library) openLibrary(name);
  else if (name === 'draw') renderPad();
  else renderJournals();
}

function readReview(raw) {
  const known = new Set(BUILT_IN.map((c) => c.id));
  const ids = (list) => (Array.isArray(list) ? list.filter((id) => known.has(id)) : []);
  const done = !!raw?.done;
  return { id: 'review', done, keep: done ? ids(raw.keep) : [...known], draft: ids(raw?.draft) };
}

/** Put loaded work on the page. Drawings come first, because journals use them. */
function useWork({ journals, mine, settings }) {
  useDrawings(mine.map(readDrawing).filter(Boolean).sort((a, b) => b.t - a.t));
  state.journals = journals.map((j) => readJournal(j, pieceOf)).filter(Boolean).sort((a, b) => a.t - b.t);
  state.review = readReview(settings.find((s) => s.id === 'review'));
}

const SAVED_WHERE = {
  claude: 'Your work saves by itself to your Claude account.',
  browser: 'Your work saves by itself in this browser. Keep a backup file if it matters to you.',
  nowhere: 'This browser will not store your work. Save a backup file before you leave.',
};

async function start() {
  state.store = await openStore((message) => say(message, { warning: true }));
  useWork(await state.store.load());
  if (!state.journals.length) state.journals = [(state.blank = newJournal())];
  const last = before.journal || remember('journal');
  openJournal(state.journals.find((j) => j.id === last) || state.journals[0]);
  state.ready = true;
  $('saved-where').textContent = SAVED_WHERE[state.store.where()];
  $('backup').disabled = $('restore').disabled = false;
  hooks.chartsChanged();
  showSection();
}

// ---- backup files ----

$('backup').onclick = () =>
  deliver('Stitch journals backup', 'json', () =>
    JSON.stringify(
      { app: 'stitch-journals', version: 1, journals: state.journals, mine: state.drawings.map(packDrawing), settings: [state.review] },
      null,
      1,
    ),
  );

$('restore').onclick = () => $('restore-file').click();
$('restore-file').onchange = async (e) => {
  const [file] = e.target.files;
  e.target.value = '';
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    /* not JSON: the check below says so */
  }
  if (data?.app === 'stitch-journals') addFromBackup(data);
  else say('That file is not a stitch journals backup.');
};

const list = (v) => (Array.isArray(v) ? v : []);
const FROM_BACKUP = ' (from backup)';
const rename = (name) => name.replace(FROM_BACKUP, '').slice(0, 40 - FROM_BACKUP.length) + FROM_BACKUP;
/** Do two saved things look the same? Ids, dates, the order of fields and "(from backup)" do not count. */
const same = (a, b) => {
  const content = ({ id, t, m, ...rest }) =>
    JSON.stringify(rest, (key, v) => {
      if (key === 'name' || key === 'title') return v.replace(FROM_BACKUP, '').slice(0, 40 - FROM_BACKUP.length);
      return v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v;
    });
  return content(a) === content(b);
};

/** Add a backup beside what is already here. Nothing is overwritten, and exact copies are skipped. */
function addFromBackup(data) {
  let skipped = 0, charts = 0, stored = true;
  const renamed = new Map(); // drawings that needed a new id
  for (const m of list(data.mine).map(readDrawing).filter(Boolean)) {
    const twin = state.drawings.find((one) => same(packDrawing(one), packDrawing(m)));
    if (twin) {
      renamed.set(m.id, twin.id);
      skipped++;
      continue;
    }
    if (state.drawings.some((one) => one.id === m.id)) {
      const id = 'm-' + newId();
      renamed.set(m.id, id);
      Object.assign(m, { id, title: rename(m.title) });
    }
    stored = storeDrawing(m) && stored;
    charts++;
  }

  // the blank journal a new visitor starts with makes way
  dropBlank();
  const added = [];
  let left = 0;
  for (const raw of list(data.journals)) {
    const items = list(raw?.items).map((it) => ({ ...it, p: renamed.get(it?.p) || it?.p }));
    const j = readJournal({ ...raw, items }, pieceOf);
    if (!j) continue;
    if (state.journals.some((one) => same(one, j))) skipped++;
    else if (state.journals.length >= MAX_JOURNALS) left++;
    else {
      if (state.journals.some((one) => one.id === j.id)) Object.assign(j, { id: newId(), name: rename(j.name) });
      state.journals.push(j);
      stored = saveJournal(j) && stored;
      added.push(j);
    }
  }
  if (!state.journals.length) state.journals = [(state.blank = newJournal())];
  if (added.length || !state.journals.includes(state.journal)) openJournal(added[0] || state.journals[0]);

  const review = list(data.settings).find((s) => s?.id === 'review');
  if (review?.done && !state.review.done) {
    state.review = readReview(review);
    stored = state.store.save('settings', state.review) && stored;
  }
  hooks.chartsChanged();
  if (!stored) return; // the store has already said so
  say(
    `Added ${plural(added.length, 'journal')} and ${plural(charts, 'chart')}.` +
      (skipped ? ` ${skipped} already here.` : '') +
      (left ? ` ${plural(left, 'journal')} did not fit, because ${MAX_JOURNALS} is the most you can have.` : ''),
  );
}

// ---- whole page ----

for (const a of $$('nav a'))
  a.onclick = (e) => {
    e.preventDefault();
    hooks.openSection(a.hash.slice(1));
    scrollTo(0, 0);
  };
$('choose-more').onclick = (e) => {
  e.preventDefault();
  hooks.openSection('designs');
  startChoosing();
};
addEventListener('hashchange', showSection);
addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  const key = e.key.toLowerCase(), redo = key === 'y' || (key === 'z' && e.shiftKey);
  if (key !== 'z' && !redo) return;
  if (section === 'draw') (redo ? redoDrawing : undoDrawing)();
  else if (section === 'journals' && !redo) $('undo').click();
  else return;
  e.preventDefault();
});

const touch = matchMedia('(hover: none)').matches;
for (const p of $$('.drag-tip'))
  p.textContent = touch ? 'Tap one to add it, or hold and drag it onto the cover.' : 'Click one to add it, or drag it onto the cover.';

document.fonts?.ready.then(redrawBoard);

// Inside Claude, a new version of the page reloads it: keep the person's place.
let before = {};
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({
  journal: state.journal?.id,
  view: state.view,
  look: state.look,
  panel: state.panel,
  letterStyle: state.letterStyle,
  text: $('text').value,
}));
hot?.ready?.((saved) => {
  if (!saved?.panel) return;
  before = saved;
  const { view, look, panel, letterStyle } = saved;
  Object.assign(state, { view, look, panel, letterStyle });
  $('text').value = saved.text || '';
  const j = state.journals.find((one) => one.id === saved.journal);
  if (j) openJournal(j);
  renderLetterStyles();
  renderLetterTray();
  renderJournals();
});

if (innerWidth < 900) state.view = 'front'; // the whole cover is too small to work on there
$$('.stitched').forEach(stitchHeading);
renderLetterStyles();
renderLetterTray();
showSection();
start();

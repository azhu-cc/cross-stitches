// The Letters and Designs sections, and choosing which built-in designs to keep.
import { ASK_TO_CHOOSE } from './config.js';
import { FONTS } from './data/fonts.js';
import { count, DEFAULT_STITCH, hexColor, trim } from './core.js';
import { LETTERS, MY_GROUP, pieceOf } from './charts.js';
import { paintSquare, showing, stitchedTile, stitchHeading, thumbnail } from './paint.js';
import { chartSheets } from './pdf.js';
import { addPiece, deliver, forgetChart, journalsUsing, openJournal } from './journals.js';
import { forgetDrawing, openInDraw } from './draw.js';
import { designs, hooks, offered, state, storeDrawing, useDrawings } from './state.js';
import { $, confirmPress, el, plural, redraw, say } from './ui.js';

let kind = 'letters';
let choosing = false;
const picked = { letters: FONTS[0].name, designs: 'All' };

export function openLibrary(which) {
  if (which !== kind) choosing = false;
  kind = which;
  renderLibrary();
}

const stitch = () => state.journal?.st || DEFAULT_STITCH;
const paper = () => $('paper').value;

function chartsInView() {
  if (kind === 'letters') return LETTERS.filter((c) => c.group === picked.letters);
  return designs({ all: choosing }).filter((c) => picked.designs === 'All' || c.group === picked.designs);
}

export function renderLibrary() {
  if ($('section-library').hidden) return;
  const letters = kind === 'letters';
  const groups = letters ? FONTS.map((f) => f.name) : ['All', ...new Set(designs({ all: choosing }).map((c) => c.group))];
  if (!groups.includes(picked[kind])) picked[kind] = groups[0];

  $('library-title').dataset.words = letters ? 'Letters' : 'Designs';
  stitchHeading($('library-title'));
  $('library-pdf').textContent = letters ? 'This alphabet (PDF)' : 'All designs (PDF)';
  $('library-groups').hidden = groups.length < 3;
  redraw(
    $('library-groups'),
    groups.map((name) =>
      el('button', {
        data: { key: name },
        'aria-pressed': name === picked[kind],
        onclick: () => {
          picked[kind] = name;
          renderLibrary();
        },
      }, name),
    ),
  );
  renderChoosing();

  const list = chartsInView();
  $('library-pdf').disabled = !list.length;
  const sections = letters
    ? [
        ['Capitals', (c) => /[A-Z]/.test(c.label)],
        ['Small letters', (c) => /^[a-z]$/.test(c.label)],
        ['Numbers and signs', (c) => !/[A-Za-z]/.test(c.label)],
      ].map(([title, test]) => [title, list.filter(test)])
    : [...new Set(list.map((c) => c.group))].map((group) => [group, list.filter((c) => c.group === group)]);
  $('library-list').replaceChildren(
    ...sections
      .filter(([, charts]) => charts.length)
      .flatMap(([title, charts]) => [
        el('h3', {}, title),
        el('div', { className: letters ? 'cards small-cards' : 'cards' }, ...charts.map(card)),
      ]),
  );
  $('library-empty').hidden = list.length > 0;
}

/** Letters show as charts. Designs show stitched, in the open journal's colors. */
function picture(chart) {
  if (chart.kind === 'letters') return thumbnail(chart);
  const j = state.journal, cover = hexColor(j?.cover, '#9aab8c');
  return stitchedTile(pieceOf({ p: chart.id }), showing(hexColor(j?.thread, '#fafafa'), cover), cover, 26);
}

function card(chart) {
  if (!choosing || chart.group === MY_GROUP)
    return el('button', { className: 'card', 'aria-label': chart.title, onclick: () => openChart(chart) },
      picture(chart), el('span', {}, chart.label));
  // while choosing, the whole card is the checkbox
  const { review } = state;
  const box = el('input', {
    type: 'checkbox',
    checked: review.draft.includes(chart.id),
    onchange: () => {
      setDraft(box.checked ? [...review.draft, chart.id] : review.draft.filter((id) => id !== chart.id));
      holder.classList.toggle('kept', box.checked);
      renderChoosing();
    },
  });
  const holder = el('label', { className: 'card choice' + (box.checked ? ' kept' : '') }, picture(chart), el('span', {}, box, chart.label));
  return holder;
}

// ---- choosing designs ----

function renderChoosing() {
  const show = kind === 'designs' && state.ready, ids = offered().map((c) => c.id), of = ids.length;
  const checked = state.review.draft.filter((id) => ids.includes(id)).length;
  const kept = state.review.keep.filter((id) => ids.includes(id)).length;
  const asking = ASK_TO_CHOOSE && !state.review.done;
  $('review-ask').hidden = !show || choosing || !asking;
  $('review-open').hidden = !show || choosing || asking || (!ASK_TO_CHOOSE && kept === of); // nothing to choose or bring back
  $('review-help').hidden = $('review-bar').hidden = !show || !choosing;
  $('review-open').textContent = kept < of ? `Choose designs (${kept} of ${of} kept)` : 'Choose designs';
  $('review-count').textContent = `${checked} of ${of} checked`;
  $('review-all').textContent = checked === of ? 'Uncheck all' : 'Check all';
  $('review-done').disabled = !checked;
  $('review-done').textContent = checked ? `Keep ${plural(checked, 'design')}` : 'Keep designs';
}

/** Checks are saved as they are made, so leaving halfway loses nothing. They count once Keep is pressed. */
function setDraft(ids) {
  state.review.draft = ids;
  return state.store.save('settings', state.review);
}

export function startChoosing() {
  kind = 'designs';
  choosing = true;
  picked.designs = 'All';
  if (state.review.done && !state.review.draft.length) state.review.draft = [...state.review.keep];
  renderLibrary();
}
$('review-open').onclick = $('review-start').onclick = startChoosing;
$('review-all').onclick = () => {
  const ids = offered().map((c) => c.id);
  setDraft(ids.every((id) => state.review.draft.includes(id)) ? [] : ids);
  renderLibrary();
};
$('review-cancel').onclick = () => {
  choosing = false;
  if (state.review.done) setDraft([]);
  renderLibrary();
  scrollTo(0, 0);
};
$('review-done').onclick = () => {
  const { draft } = state.review;
  Object.assign(state.review, { keep: draft, done: true });
  const kept = setDraft([]);
  choosing = false;
  hooks.chartsChanged();
  scrollTo(0, 0);
  if (!kept) return;
  const ids = offered().map((c) => c.id), count = draft.filter((id) => ids.includes(id)).length, all = count === ids.length;
  say(`${plural(count, 'design is', 'designs are')} in your set.` + (all ? '' : ' The rest are hidden, not deleted.'));
};

// ---- one chart, up close ----

let chart = null;
const dialog = $('chart');

function openChart(c) {
  chart = c;
  const a = trim(c), own = c.group === MY_GROUP;
  $('chart-title').textContent = c.title;
  $('chart-note').textContent = `${a.w} wide, ${a.h} tall, ${plural(count(c.d), 'stitch', 'stitches')}`;
  $('chart-journal').replaceChildren(...state.journals.map((j) => new Option(j.name || 'Untitled', j.id)));
  $('chart-journal').value = state.journal?.id || '';
  $('chart-journal').hidden = state.journals.length < 2;
  $('chart-add').disabled = !state.ready;
  $('chart-edit').hidden = $('chart-delete').hidden = !own;
  $('chart-copy').textContent = own ? 'Make a copy' : 'Make my own';
  resetDelete();
  dialog.showModal();
  paintSquare($('chart-canvas'), c);
}
$('chart-close').onclick = () => dialog.close();
dialog.onclick = (e) => {
  const r = dialog.getBoundingClientRect();
  const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  if (e.target === dialog && !inside) dialog.close();
};

$('chart-add').onclick = () => {
  const j = state.journals.find((one) => one.id === $('chart-journal').value) || state.journal;
  dialog.close();
  openJournal(j);
  if (state.view === 'back') state.view = 'front';
  hooks.openSection('journals');
  if (addPiece({ p: chart.id })) say(`Added to ${j.name || 'your journal'}.`);
};
$('chart-edit').onclick = () => {
  dialog.close();
  openInDraw(chart);
};
$('chart-copy').onclick = () => {
  dialog.close();
  openInDraw(chart, { copy: true });
};
$('chart-pdf').onclick = () => {
  dialog.close();
  deliver(chart.title, 'pdf', () => chartSheets([chart], { stitch: stitch(), paper: paper() }));
};
const deleteLabel = () => {
  const used = chart ? journalsUsing(chart.id) : 0;
  return used ? `Delete, and take it off ${plural(used, 'journal')}` : 'Delete';
};
const resetDelete = confirmPress($('chart-delete'), deleteLabel, 'Press again to delete', () => {
  const old = chart, putBack = forgetChart(old.id);
  useDrawings(state.drawings.filter((m) => m.id !== old.id));
  state.store.remove('mine', old.id);
  const reopen = forgetDrawing(old.id);
  dialog.close();
  hooks.chartsChanged();
  say(`${old.title} was deleted.`, {
    action: {
      label: 'Undo',
      run: () => {
        storeDrawing(old);
        putBack();
        reopen();
        hooks.chartsChanged();
      },
    },
  });
});

$('library-pdf').onclick = () => {
  const list = chartsInView();
  if (kind === 'designs') list.sort((a, b) => a.w - b.w || a.h - b.h || a.group.localeCompare(b.group));
  const name = kind === 'letters' ? `${picked.letters} alphabet` : 'Stitch designs';
  deliver(name, 'pdf', () => chartSheets(list, { stitch: stitch(), paper: paper() }));
};
$('blank-grid').onclick = () => {
  const n = Math.max(10, Math.min(100, Math.floor(190 / stitch() / 10) * 10));
  const blank = { title: 'Blank grid', group: '', label: '', w: n, h: n, d: new Uint8Array(n * n) };
  deliver('Blank stitch grid', 'pdf', () => chartSheets([blank], { stitch: stitch(), paper: paper() }));
};

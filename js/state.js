// What the page is showing right now, shared by the three sections.
import { BUILT_IN, drawingChart, setDrawings } from './charts.js';
import { packBits } from './core.js';

export const state = {
  ready: false, // saved work has been opened
  store: null,
  journals: [],
  drawings: [], // the person's own charts
  // Which built-in designs are in the set. draft holds the checks until Keep is pressed.
  review: { id: 'review', keep: [], draft: [], done: false },
  journal: null, // the open journal
  blank: null, // the empty journal a new visitor starts with, until something is saved on it
  selected: -1, // index of the selected piece, or -1
  editing: false, // the text box is changing the selected piece, not writing a new one
  view: 'all', // all, front or back
  look: 'mockup', // mockup or chart
  panel: 'letters',
  letterStyle: 'p',
};

/** Set by main.js: redraw everything that lists charts. */
export const hooks = { chartsChanged() {}, openSection() {} };

/** The built-in designs, without any that the person already has as a drawing of their own. */
export const offered = () => BUILT_IN.filter((c) => !state.drawings.some((m) => m.look === c.look));

/** Own drawings first, then the built-in designs that were kept. */
export function designs({ all = false } = {}) {
  const { done, keep } = state.review;
  return [...state.drawings, ...offered().filter((c) => all || !done || keep.includes(c.id))];
}

export function useDrawings(list) {
  state.drawings = list.map(drawingChart);
  setDrawings(state.drawings);
}

/** A drawing in the form it is saved in. */
export const packDrawing = ({ id, title, w, h, d, t }) => ({ id, title, w, h, t, bits: packBits(d) });

/** Add or replace one drawing, and save it. Returns false when the browser refuses to store it. */
export function storeDrawing(m) {
  useDrawings([m, ...state.drawings.filter((one) => one.id !== m.id)].sort((a, b) => b.t - a.t));
  return state.store.save('mine', packDrawing(m));
}

/** Take away the empty starting journal, if it is still there and unused. */
export function dropBlank() {
  state.journals = state.journals.filter((j) => j !== state.blank);
  state.blank = null;
}

/** Returns false when the browser refuses to store it. */
export function saveJournal(j) {
  if (state.blank === j) state.blank = null;
  return state.store.save('journals', j);
}

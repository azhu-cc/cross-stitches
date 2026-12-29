// Settings you may want to change before you put the site online.

/** Ask new visitors to choose which built-in designs to keep. Useful after adding a lot of new ones. */
export const ASK_TO_CHOOSE = false;

export const MAX_JOURNALS = 10;
export const MAX_PIECES = 80;

/** Sizes in millimetres. The first one is the default for a new journal. */
export const NOTEBOOK_SIZES = [
  { name: '5.5 x 8.3 in', width: 139.7, height: 210.82, unit: 'in' },
  { name: 'A5, 14.8 x 21 cm', width: 148, height: 210, unit: 'cm' },
  { name: 'A6, 10.5 x 14.8 cm', width: 105, height: 148, unit: 'cm' },
  { name: 'B5, 17.6 x 25 cm', width: 176, height: 250, unit: 'cm' },
  { name: 'Pocket, 3.5 x 5.5 in', width: 88.9, height: 139.7, unit: 'in' },
  { name: 'Classic, 5 x 8.25 in', width: 127, height: 209.55, unit: 'in' },
  { name: 'Composition, 7.5 x 9.75 in', width: 190.5, height: 247.65, unit: 'in' },
];

export const COVER_COLORS = [
  ['Navy', '#1f2a44'], ['Black', '#1c1b1c'], ['Kraft', '#b98d5f'], ['Forest', '#24452f'],
  ['Burgundy', '#6a1a2b'], ['Dusty pink', '#d9a3a8'], ['Sage', '#9aab8c'], ['Sky', '#9dbbd0'],
  ['Lavender', '#b3a5cb'], ['Mustard', '#d2a02f'], ['Cream', '#efe6d2'], ['White', '#fafafa'],
];

export const THREAD_COLORS = [
  ['White', '#fafafa'], ['Ecru', '#f4efe6'], ['Black', '#1c1b1c'], ['Red', '#c01f35'], ['Coral', '#ee7a62'],
  ['Pink', '#f0a3b8'], ['Orange', '#e2852a'], ['Gold', '#e3b23c'], ['Leaf green', '#5b8f3f'],
  ['Forest green', '#23553a'], ['Sky blue', '#79aed3'], ['Royal blue', '#27509b'], ['Purple', '#7d5aa6'],
  ['Brown', '#7a4c2c'], ['Silver', '#b9bcc2'],
];

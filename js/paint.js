// Everything drawn on a canvas: charts, thread crosses and the notebook mockup.
import { dims, flatten, hexColor, layoutText, MARGIN } from './core.js';
import { fontById, pieceOf } from './charts.js';

export const threadOf = (j, it) => hexColor(it?.c || j.thread, '#f4efe6');

/**
 * A chart: black squares with a grey X on a grid.
 * get(x, y) gives 0 for empty, 1 for a stitch, 2 for a faded one.
 */
export function paintChart(canvas, cols, rows, size, get, { under, bold = 10, flat = false } = {}) {
  // one pixel extra, for the last line on the right and at the bottom
  if (canvas.width !== cols * size + 1 || canvas.height !== rows * size + 1) {
    canvas.width = cols * size + 1;
    canvas.height = rows * size + 1;
  }
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  under?.(g);

  const lines = (color, isBold) => {
    g.strokeStyle = color;
    g.lineWidth = 1;
    g.beginPath();
    for (let x = 0; x <= cols; x++)
      if ((x % bold === 0) === isBold) {
        g.moveTo(x * size + 0.5, 0);
        g.lineTo(x * size + 0.5, rows * size);
      }
    for (let y = 0; y <= rows; y++)
      if ((y % bold === 0) === isBold) {
        g.moveTo(0, y * size + 0.5);
        g.lineTo(cols * size, y * size + 0.5);
      }
    g.stroke();
  };
  if (size > 3) {
    lines('#cfcfcf', false);
    if (flat) lines('#cfcfcf', true);
  }

  const inset = size > 4 ? 1 : 0;
  const crosses = [];
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const v = get(x, y);
      if (!v) continue;
      g.fillStyle = v === 1 ? '#111' : '#cdbf9f';
      g.fillRect(x * size + inset, y * size + inset, size - inset, size - inset);
      if (v === 1) crosses.push([x * size, y * size]);
    }
  if (size > 4) {
    g.strokeStyle = '#9c9c9c';
    g.lineWidth = Math.max(1, size * 0.12);
    g.beginPath();
    const a = size * 0.25, b = size * 0.8;
    for (const [x, y] of crosses) {
      g.moveTo(x + a, y + a);
      g.lineTo(x + b, y + b);
      g.moveTo(x + b, y + a);
      g.lineTo(x + a, y + b);
    }
    g.stroke();
  }
  if (!flat) lines('#8a8a8a', true);
}

/** A chart in the middle of a square, drawn at the size it is shown so every grid line is even. */
export function paintSquare(canvas, chart) {
  const pixels = Math.round(canvas.clientWidth * Math.min(devicePixelRatio || 1, 3)), least = Math.max(chart.w, chart.h);
  const size = Math.max(2, Math.floor(pixels / least));
  const n = least + 2 * Math.ceil((pixels - least * size) / size / 2); // the grid runs on to the frame
  const dx = Math.floor((n - chart.w) / 2), dy = Math.floor((n - chart.h) / 2);
  const get = (x, y) => {
    const u = x - dx, v = y - dy;
    return u >= 0 && v >= 0 && u < chart.w && v < chart.h ? chart.d[v * chart.w + u] : 0;
  };
  const whole = document.createElement('canvas');
  paintChart(whole, n, n, size, get, { flat: true });
  canvas.width = canvas.height = pixels;
  const at = Math.floor((pixels - whole.width) / 2);
  canvas.getContext('2d').drawImage(whole, at, at);
}

const whenSeen = new IntersectionObserver(
  (entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      whenSeen.unobserve(target);
      paintSquare(target, target.chart);
    }
  },
  { rootMargin: '300px' },
);

/** A thumbnail that is only painted once it scrolls into view. */
export function thumbnail(chart) {
  const canvas = Object.assign(document.createElement('canvas'), { chart, width: 240, height: 240 });
  whenSeen.observe(canvas);
  return canvas;
}

const shade = (hex, toward, amount) => {
  const part = (i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - amount) + toward * amount);
  return `rgb(${part(1)},${part(3)},${part(5)})`;
};

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Thread so close to the cover's color that it would vanish. */
export const hardToSee = (thread, cover) =>
  /^#/.test(cover) && Math.hypot(...channels(thread).map((v, i) => v - channels(cover)[i])) < 100;
/** Near black on a light cover, near white on a dark one. */
const inkOn = (cover) => (channels(cover).reduce((a, b) => a + b) > 380 ? '#3a352c' : '#fafafa');
/** The thread for pictures to choose from: the journal's own, or plain ink when that would vanish. */
export const showing = (thread, cover) => (hardToSee(thread, cover) ? inkOn(cover) : thread);

const crosses = new Map();
/** One thread cross, drawn once per colour and size and then reused. */
function threadCross(color, size, cover = '') {
  // thread like the cover gets a fine edge in a shade of the cover, so it can still be found
  const rim = hardToSee(color, cover) ? shade(cover, inkOn(cover) === '#fafafa' ? 255 : 0, 0.3) : '';
  const key = color + size + rim;
  if (crosses.has(key)) return crosses.get(key);
  const pad = Math.ceil(size * 0.15);
  const canvas = Object.assign(document.createElement('canvas'), { width: size + 2 * pad, height: size + 2 * pad, pad });
  const g = canvas.getContext('2d');
  g.lineCap = 'round';
  const a = pad + size * 0.14, b = pad + size * 0.86, width = size * 0.3;
  const stitch = (style, w, shift, rising) => {
    g.strokeStyle = style;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(a + shift, (rising ? b : a) + shift);
    g.lineTo(b + shift, (rising ? a : b) + shift);
    g.stroke();
  };
  if (rim) {
    stitch(rim, width + Math.max(1, size * 0.14), 0, false);
    stitch(rim, width + Math.max(1, size * 0.14), 0, true);
  } else if (size > 5) {
    stitch('rgba(0,0,0,.16)', width, size * 0.05, false);
    stitch('rgba(0,0,0,.16)', width, size * 0.05, true);
  }
  stitch(shade(color, 0, 0.1), width, 0, false);
  if (size > 7) stitch(shade(color, 255, 0.1), width * 0.3, -size * 0.03, false);
  if (size > 7) stitch('rgba(0,0,0,.13)', width * 1.2, 0, true);
  stitch(color, width, 0, true);
  if (size > 7) stitch(shade(color, 255, 0.35), width * 0.28, -size * 0.03, true);
  if (crosses.size > 200) crosses.clear();
  crosses.set(key, canvas);
  return canvas;
}

let cloth;
function clothPattern(g) {
  if (!cloth) {
    cloth = Object.assign(document.createElement('canvas'), { width: 4, height: 4 });
    const q = cloth.getContext('2d');
    q.fillStyle = 'rgba(255,255,255,.07)';
    q.fillRect(0, 0, 2, 1);
    q.fillRect(2, 2, 2, 1);
    q.fillStyle = 'rgba(0,0,0,.08)';
    q.fillRect(0, 2, 1, 2);
    q.fillRect(2, 0, 1, 2);
  }
  return g.createPattern(cloth, 'repeat');
}

/**
 * The notebook as it will look, with the grid square (from, -top) at the canvas's top left.
 * side is "all", or "front" or "back" for that cover with the spine beside it.
 * With faded on, stitches past the edge show faintly.
 */
export function drawMockup(g, j, { size, from, top, side = 'all', faded = false }) {
  const D = dims(j), F = flatten(j, pieceOf);
  const first = side === 'front' ? D.front : 0, end = side === 'back' ? D.front + D.spine : D.total;
  const X = (x) => (x - from) * size, Y = (y) => (y + top) * size;
  const left = X(first), width = (end - first) * size, height = D.rows * size;
  const outline = () => {
    g.beginPath();
    g.roundRect(left, Y(0), width, height, size * 1.4);
  };

  g.save();
  Object.assign(g, { shadowColor: 'rgba(90,66,15,.3)', shadowBlur: size * 3.5, shadowOffsetY: size * 1.2, fillStyle: hexColor(j.cover) });
  outline();
  g.fill();
  g.restore();

  g.save();
  outline();
  g.clip();
  g.fillStyle = clothPattern(g);
  g.fillRect(left, Y(0), width, height);
  // a crease on each side of the spine, and a soft light along the edge
  for (const x of [X(D.front), X(D.front + D.spine)]) {
    const crease = g.createLinearGradient(x - size * 0.9, 0, x + size * 0.9, 0);
    for (const [at, color] of [[0, 'rgba(0,0,0,0)'], [0.45, 'rgba(0,0,0,.26)'], [0.6, 'rgba(255,255,255,.12)'], [1, 'rgba(255,255,255,0)']])
      crease.addColorStop(at, color);
    g.fillStyle = crease;
    g.fillRect(x - size * 0.9, Y(0), size * 1.8, height);
  }
  outline();
  g.strokeStyle = 'rgba(255,255,255,.16)';
  g.lineWidth = Math.max(2, size * 0.4);
  g.stroke();
  g.restore();

  F.o.forEach((v, i) => {
    if (!v) return;
    const x = (i % F.w) - MARGIN, y = Math.floor(i / F.w) - MARGIN;
    const past = x < 0 || y < 0 || x >= D.total || y >= D.rows;
    if (past ? !faded : x < first || x >= end) return; // off the cover, or on a side that is not showing
    const cross = threadCross(past ? '#a58a55' : threadOf(j, j.items[v - 1]), size, past ? '' : hexColor(j.cover));
    g.globalAlpha = past ? 0.55 : 1;
    g.drawImage(cross, X(x) - cross.pad, Y(y) - cross.pad);
  });
  g.globalAlpha = 1;
}

/** A small picture of the front cover. */
export function coverPreview(j) {
  const D = dims(j), size = Math.max(2, Math.min(6, Math.round(260 / D.rows)));
  const canvas = Object.assign(document.createElement('canvas'), {
    width: (D.front + D.spine + 4) * size,
    height: (D.rows + 4) * size,
  });
  drawMockup(canvas.getContext('2d'), j, { size, from: D.front - 2, top: 2, side: 'front' });
  return canvas;
}

/** A chart stitched on a cover colour, in the middle of a square of at least `least` stitches. */
export function stitchedTile(a, color, cover, least) {
  const box = Math.max(least, a.w + 2, a.h + 2), size = box > 20 ? 8 : 10;
  const canvas = Object.assign(document.createElement('canvas'), { width: box * size, height: box * size });
  const g = canvas.getContext('2d');
  g.fillStyle = cover;
  g.fillRect(0, 0, canvas.width, canvas.height);
  const middle = (n) => Math.floor((box - n - 2) / 2) * size;
  g.drawImage(piecePreview(a, size, color, 'rgba(0,0,0,0)'), middle(a.w), middle(a.h));
  return canvas;
}

/** Turn a heading into stitches. Its words stay on the page for screen readers and search. */
export function stitchHeading(node) {
  const words = node.dataset.words || node.textContent.trim();
  node.dataset.words = words;
  const [r, g, b] = getComputedStyle(node).color.match(/[\d.]+/g).map(Number);
  const ink = '#' + [r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('');
  // the same 15 rows of the lettering for every heading, so stitches match in size and words share a line
  const { w, d } = layoutText(words, fontById('s')), first = 2, h = 15;
  const canvas = piecePreview({ w, h, d: d.slice(w * first, w * (first + h)) }, 8, ink, 'rgba(0,0,0,0)');
  canvas.setAttribute('aria-hidden', 'true');
  const hidden = Object.assign(document.createElement('span'), { className: 'sr-only', textContent: words });
  node.replaceChildren(hidden, canvas);
}

/** A piece on its own: thread crosses on a cover colour, or plain squares when there is no cover. */
export function piecePreview(a, size, color, cover) {
  const canvas = Object.assign(document.createElement('canvas'), { width: (a.w + 2) * size, height: (a.h + 2) * size });
  const g = canvas.getContext('2d');
  if (cover) {
    g.fillStyle = cover;
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  g.fillStyle = color;
  a.d.forEach((v, i) => {
    if (!v) return;
    const x = ((i % a.w) + 1) * size, y = (Math.floor(i / a.w) + 1) * size;
    if (cover && size > 5) {
      const cross = threadCross(color, size, cover);
      g.drawImage(cross, x - cross.pad, y - cross.pad);
    } else g.fillRect(x, y, size, size);
  });
  return canvas;
}

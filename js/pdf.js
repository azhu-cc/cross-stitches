// A small PDF writer for true-size stitch charts and cover templates. No libraries.
// PDF lengths are in points, 72 to the inch, and y runs upwards from the bottom of the page.

const MM = 72 / 25.4;
const PAPER = { letter: [612, 792], a4: [595.28, 841.89] };

const n = (v) => String(Math.round(v * 100) / 100);
const rgb = (hex, darker = 0) =>
  [1, 3, 5].map((i) => n((parseInt(hex.slice(i, i + 2), 16) / 255) * (1 - darker))).join(' ');
// The built-in PDF fonts only have Western European letters, so anything else is left out.
export const printable = (s) =>
  s
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7e\xa1-\xff]/g, '')
    .trim();
const plain = (s) => printable(s).replace(/[\\()]/g, '\\$&');
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

const line = (x0, y0, x1, y1) => `${n(x0)} ${n(y0)} m ${n(x1)} ${n(y1)} l S`;
const box = (x, y, w, h) => `${n(x)} ${n(y)} ${n(w)} ${n(h)} re`;
/** Regular or bold text. */
const text = (size, x, y, s, bold = false) => `BT /F${bold ? 1 : 2} ${size} Tf ${n(x)} ${n(y)} Td (${plain(s)}) Tj ET`;

export class PdfDocument {
  #objects = [];
  #pages = [];
  #shapes = '';

  constructor() {
    this.#add('<</Type/Catalog/Pages 2 0 R>>');
    this.#add(''); // the page list, filled in at the end
    this.#add('<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>');
    this.#add('<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>');
  }

  #add(object) {
    this.#objects.push(object);
    return this.#objects.length;
  }

  static #bytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);

  async #stream(dictionary, body) {
    let bytes = PdfDocument.#bytes(body), filter = '';
    if (typeof CompressionStream !== 'undefined') {
      const packed = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
      bytes = new Uint8Array(await new Response(packed).arrayBuffer());
      filter = '/Filter/FlateDecode';
    }
    return this.#add([`<<${dictionary}${filter}/Length ${bytes.length}>>\nstream\n`, bytes, '\nendstream']);
  }

  /** Store a drawing of one square so pages can repeat it. Returns its name. */
  async shape(size, body) {
    const name = 'S' + this.#objects.length;
    const room = [-0.2, -0.2, 1.2, 1.2].map((k) => n(k * size)).join(' ');
    this.#shapes += `/${name} ${await this.#stream(`/Type/XObject/Subtype/Form/BBox[${room}]`, body)} 0 R`;
    return name;
  }

  async page(width, height, parts) {
    this.#pages.push([width, height, await this.#stream('', parts.join('\n'))]);
  }

  toBlob() {
    const kids = this.#pages.map(([w, h, content]) =>
      this.#add(
        `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>` +
          `/XObject<<${this.#shapes}>>>>/Contents ${content} 0 R>>`,
      ),
    );
    this.#objects[1] = `<</Type/Pages/Count ${kids.length}/Kids[${kids.map((k) => k + ' 0 R').join(' ')}]>>`;

    const parts = [], offsets = [];
    let length = 0;
    const put = (v) => {
      const bytes = typeof v === 'string' ? PdfDocument.#bytes(v) : v;
      parts.push(bytes);
      length += bytes.length;
    };
    put('%PDF-1.5\n');
    this.#objects.forEach((object, i) => {
      offsets.push(length);
      put(`${i + 1} 0 obj\n`);
      [object].flat().forEach(put);
      put('\nendobj\n');
    });
    const start = length, size = this.#objects.length + 1;
    const table = offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
    put(`xref\n0 ${size}\n0000000000 65535 f \n${table}trailer\n<</Size ${size}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`);
    return new Blob(parts, { type: 'application/pdf' });
  }
}

function blackSquare(c) {
  const a = c * 0.2, b = c * 0.8;
  return `0 g ${box(0, 0, c, c)} f .62 G ${n(c * 0.12)} w 1 J ${line(a, a, b, b)} ${line(a, b, b, a)}`;
}

/** A thread cross with a darker edge, so pale thread still shows on white paper, and a dot at each needle hole. */
function coloredCross(c, hex) {
  const a = c * 0.16, b = c * 0.84;
  const stitch = (color, width, up) => `${color} RG ${n(width * c)} w ${up ? line(a, a, b, b) : line(a, b, b, a)}`;
  const holes = [[0, 0], [c, 0], [0, c], [c, c]].map(([x, y]) => line(x, y, x, y)).join(' ');
  return [
    '1 J 1 j',
    stitch(rgb(hex, 0.55), 0.36, false),
    stitch(rgb(hex, 0.12), 0.2, false),
    stitch(rgb(hex, 0.55), 0.36, true),
    stitch(rgb(hex), 0.22, true),
    `.15 G ${n(c * 0.13)} w ${holes}`,
  ].join(' ');
}

const place = (shape, x, y) => `q 1 0 0 1 ${n(x)} ${n(y)} cm /${shape} Do Q`;

function ruler(x, y) {
  const w = 50 * MM;
  return [
    '0 G 1 w',
    line(x, y, x + w, y),
    line(x, y - 3, x, y + 3),
    line(x + w, y - 3, x + w, y + 3),
    '0 g',
    text(9, x + w + 8, y - 3, 'This line is 5 cm when printed at 100% (turn off "fit to page").'),
  ].join('\n');
}

/** As many chart names as fit on one line. */
function listNames(charts) {
  const names = charts.map((c) => c.label);
  while (names.join('  ').length > 90) names.pop();
  return names.join('  ') + (names.length < charts.length ? '  and more' : '');
}

/**
 * Sheets of charts, as many to a page as fit.
 * charts: [{ title, label, group, w, h, d }]; stitch: spacing in millimetres.
 */
export async function chartSheets(charts, { stitch, paper = 'letter' }) {
  const pdf = new PdfDocument();
  const [W, H] = PAPER[paper];
  const shapes = new Map();
  const groups = [];
  for (const c of charts) {
    const last = groups.at(-1)?.[0];
    if (last && last.w === c.w && last.h === c.h && last.group === c.group) groups.at(-1).push(c);
    else groups.push([c]);
  }

  for (const group of groups) {
    const { w, h } = group[0];
    const roomX = W - 45, roomY = H - 130;
    const size = Math.min(stitch * MM, roomX / w, roomY / h);
    const across = Math.max(1, Math.floor((roomX + 0.5) / size / w)), down = Math.max(1, Math.floor((roomY + 0.5) / size / h));
    if (!shapes.has(size)) shapes.set(size, await pdf.shape(size, blackSquare(size)));

    for (let i = 0; i < group.length; i += across * down) {
      const part = group.slice(i, i + across * down);
      const cols = Math.min(across, part.length) * w, rows = Math.ceil(part.length / across) * h;
      const left = (W - Math.max(cols * size, 300)) / 2, top = H - 72, bottom = top - rows * size;
      const scale = size < stitch * MM - 0.01 ? 'Shrunk to fit the paper, so not true size.' : `1 square = ${n(stitch)} mm.`;
      const about = part.length > 1 ? listNames(part) : plural(part[0].d.reduce((a, b) => a + b, 0), 'stitch', 'stitches');
      const out = ['0 g', text(16, left, H - 42, part.length > 1 ? group[0].group : printable(part[0].title) || 'Chart', true), text(9, left, H - 57, `${scale}  ${about}`)];

      part.forEach((c, k) => {
        const x0 = left + (k % across) * w * size, y0 = top - Math.floor(k / across) * h * size;
        c.d.forEach((v, q) => v && out.push(place(shapes.get(size), x0 + (q % w) * size, y0 - (Math.floor(q / w) + 1) * size)));
      });
      const boldX = w % 10 ? w : 10, boldY = h % 10 ? h : 10;
      for (const bold of [false, true]) {
        out.push(bold ? '.35 G .9 w' : '.72 G .35 w');
        for (let x = 0; x <= cols; x++) if ((x % boldX === 0) === bold) out.push(line(left + x * size, bottom, left + x * size, top));
        for (let y = 0; y <= rows; y++) if ((y % boldY === 0) === bold) out.push(line(left, top - y * size, left + cols * size, top - y * size));
      }
      out.push(ruler(left, bottom - 20));
      await pdf.page(W, H, out);
    }
  }
  return pdf.toBlob();
}

const HEAD = 34, FOOT = 44; // the least room above and below a cover on its sheet
/** The paper for one side of a cover, in points: a single sheet if it fits either way round, or several to tape together. */
export function sheetPlan({ width, height, stitch, cols, rows }, paper) {
  const [short, long] = PAPER[paper], size = stitch * MM;
  const fits = [[short, long], [long, short]].find(([W, H]) => width * MM <= W - 40 && height * MM <= H - HEAD - FOOT);
  if (fits) return { W: fits[0], H: fits[1], across: 1, down: 1 };
  const stitchesAcross = Math.max(1, Math.floor((short - 56) / size) - 1), stitchesDown = Math.max(1, Math.floor((long - 140) / size) - 1);
  return { W: short, H: long, across: Math.ceil(cols / stitchesAcross), down: Math.ceil(rows / stitchesDown), stitchesAcross, stitchesDown };
}

/**
 * Cover templates: one sheet per side, the exact size of the cover, to cut out and lay on top.
 * sides:  [{ title, name: 'front' | 'back', cells }], where a cell is 0 or a colour number from 1
 * cover:  { width, height, stitch, clear } in millimetres, { cols, rows } in stitches, and
 *         `measured`, the cover's size in words
 * colors: [{ hex, name }]
 * Adds to `pdf` so several journals can share a file.
 */
export async function coverTemplates(pdf, sides, cover, colors, { style = 'cross', paper = 'letter' } = {}) {
  const { cols, rows } = cover;
  const size = cover.stitch * MM, w = cover.width * MM, h = cover.height * MM;
  const padX = (w - cols * size) / 2, padY = (h - rows * size) / 2; // whole stitches rarely fill a cover exactly
  const shapes = [];
  if (style === 'square') shapes.push(await pdf.shape(size, blackSquare(size)));
  else for (const c of colors) shapes.push(await pdf.shape(size, coloredCross(size, c.hex)));

  const { W, H, across, down, stitchesAcross, stitchesDown } = sheetPlan(cover, paper);
  const measures = `Cover ${cover.measured}, ${cols} x ${rows} stitches, 1 square = ${n(cover.stitch)} mm.`;

  // Where grid line i falls, measured from the cover's own corner and never outside it.
  const lineX = (i) => Math.min(w, Math.max(0, padX + i * size));
  const lineY = (i) => Math.min(h, Math.max(0, padY + i * size));

  const artwork = (cells, left, top) => {
    const out = [];
    for (const bold of [false, true]) {
      out.push(bold ? '.5 G .7 w' : '.78 G .35 w');
      for (let x = 0; x <= cols; x++) if ((x % 10 === 0) === bold) out.push(line(left + lineX(x), top, left + lineX(x), top - h));
      for (let y = 0; y <= rows; y++) if ((y % 10 === 0) === bold) out.push(line(left, top - lineY(y), left + w, top - lineY(y)));
    }
    if (cover.clear > 0) {
      const m = cover.clear * MM;
      out.push(`.45 G .8 w [4 3] 0 d ${box(left + m, top - h + m, w - 2 * m, h - 2 * m)} S [] 0 d`);
    }
    cells.forEach((c, i) => {
      if (!c) return;
      const shape = shapes[style === 'square' ? 0 : c - 1];
      out.push(place(shape, left + padX + (i % cols) * size, top - padY - (Math.floor(i / cols) + 1) * size));
    });
    out.push(`0 G 1.4 w ${box(left, top - h, w, h)} S`);
    return out;
  };

  // Counts for part of the grid, and a key that wraps when it reaches the edge of the paper.
  const legend = (cells, x0, y, [c0, c1, r0, r1] = [0, cols, 0, rows]) => {
    const used = colors.map(() => 0);
    cells.forEach((c, i) => {
      const x = i % cols, row = Math.floor(i / cols);
      if (c && x >= c0 && x < c1 && row >= r0 && row < r1) used[c - 1]++;
    });
    const entries = colors.map((c, i) => ({ ...c, label: `${c.name}, ${plural(used[i], 'stitch', 'stitches')}`, used: used[i] })).filter((c) => c.used);
    const wide = (c) => 22 + c.label.length * 4.9;
    const lines = [[]];
    let x = x0;
    for (const c of entries) {
      if (x + wide(c) > W - 20 && lines.at(-1).length) {
        lines.push([]);
        x = x0;
      }
      lines.at(-1).push([x, c]);
      x += wide(c);
    }
    const out = lines.flatMap((entry, i) =>
      entry.flatMap(([at, c]) => [
        `${rgb(c.hex)} rg .3 G .5 w ${box(at, y - i * 11 - 1, 8, 8)} B 0 g`,
        text(8.5, at + 11, y - i * 11, c.label),
      ]),
    );
    return { out, height: lines.length * 11 };
  };

  // Stitch numbers along the top and left, and which edge meets the spine.
  const guides = (side, left, top, [c0, c1, r0, r1] = [0, cols, 0, rows]) => {
    const out = ['.3 g'];
    for (let x = 10; x <= cols; x += 10) if (x > c0 && x <= c1) out.push(text(7, left + lineX(x) - lineX(c0) - 4, top + 3, String(x)));
    for (let y = 10; y <= rows; y += 10) if (y > r0 && y <= r1) out.push(text(7, left - 12, top - (lineY(y) - lineY(r0)) - 2, String(y)));
    const height = lineY(r1) - lineY(r0), front = side.name === 'front';
    if (front ? c0 === 0 : c1 === cols) {
      const at = front ? left - 14 : left + (c1 === cols ? w : lineX(c1)) - (c0 ? lineX(c0) : 0) + 10;
      out.push(`BT /F2 8 Tf 0 1 -1 0 ${n(at)} ${n(top - height / 2 - 32)} Tm (Spine side) Tj ET`);
    }
    return [...out, '0 g'];
  };

  for (const side of sides) {
    if (across * down === 1) {
      const snug = h > H - 130; // a tall cover: one line of heading, close to the grid
      const left = (W - w) / 2, top = snug ? H - HEAD : H - 60 - (H - 130 - h) / 6;
      const margin = Math.max(24, Math.min(left, W - 470));
      const heading = snug
        ? [text(9, margin, H - 20, `${side.title}. ${measures} Cut on the thick line.`)]
        : [
            text(15, margin, H - 32, side.title, true),
            text(8.5, margin, H - 45, `${measures} Cut on the thick line and lay it on the ${side.name} cover.`),
          ];
      const key = legend(side.cells, margin, top - h - (snug ? 11 : 18));
      const rulerY = Math.max(16, top - h - (snug ? 11 : 24) - key.height);
      await pdf.page(W, H, ['0 g', ...heading, ...artwork(side.cells, left, top), ...guides(side, left, top), ...key.out, ruler(margin, rulerY)]);
      continue;
    }

    // Bigger than the paper: sheets cut on whole stitches, taped edge to edge.
    for (let j = 0; j < down; j++)
      for (let i = 0; i < across; i++) {
        const c0 = i * stitchesAcross, c1 = Math.min(cols, c0 + stitchesAcross);
        const r0 = j * stitchesDown, r1 = Math.min(rows, r0 + stitchesDown);
        // the outside sheets also carry the thin strip between the grid and the edge of the cover
        const x0 = i ? lineX(c0) : 0, x1 = i < across - 1 ? lineX(c1) : w;
        const y0 = j ? lineY(r0) : 0, y1 = j < down - 1 ? lineY(r1) : h;
        const left = 30, top = H - 62, bottom = top - (y1 - y0);
        const key = legend(side.cells, left, bottom - 16, [c0, c1, r0, r1]);
        await pdf.page(W, H, [
          '0 g',
          text(15, left, H - 30, `${side.title}, sheet ${j * across + i + 1} of ${across * down}`, true),
          text(8, left, H - 43, `Row ${j + 1}, column ${i + 1}. Trim on the dashed lines and tape edge to edge. ${measures}`),
          `q ${box(left - 1, bottom - 1, x1 - x0 + 2, y1 - y0 + 2)} W n`,
          ...artwork(side.cells, left - x0, top + y0),
          'Q',
          `.2 G .6 w [2 2] 0 d ${box(left, bottom, x1 - x0, y1 - y0)} S [] 0 d`,
          ...guides(side, left, top, [c0, c1, r0, r1]),
          ...key.out,
          ruler(left, Math.max(16, bottom - 20 - key.height)),
        ]);
      }
  }
}

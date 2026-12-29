// Where work is kept. On an ordinary website that is this browser (localStorage).
// Inside Claude the page has a small database, which follows the person between devices.
// Both offer the same calls: load, save and remove.

const KEY = 'stitch-journals-v1';
const COLLECTIONS = ['journals', 'mine', 'settings'];
const SAVE_PAUSE = 500; // wait this long after the last change before sending it
const PATIENCE = 10000; // give up on an answer after this long

const isDoc = (d) => d && typeof d === 'object' && typeof d.id === 'string';
const asList = (v) => (Array.isArray(v) ? v.filter(isDoc) : []);

function readLocal() {
  let raw;
  try {
    raw = JSON.parse(localStorage.getItem(KEY));
  } catch {
    /* blocked or damaged: start empty */
  }
  return Object.fromEntries(COLLECTIONS.map((c) => [c, asList(raw?.[c])]));
}
function writeLocal(data) {
  try {
    if (COLLECTIONS.some((c) => data[c].length)) localStorage.setItem(KEY, JSON.stringify(data));
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}
function putLocal(col, doc) {
  const all = readLocal();
  all[col] = [...all[col].filter((d) => d.id !== doc.id), doc];
  return writeLocal(all);
}
function dropLocal(col, id) {
  const all = readLocal();
  if (!all[col].some((d) => d.id === id)) return true;
  all[col] = all[col].filter((d) => d.id !== id);
  return writeLocal(all);
}
function browserKeepsWork() {
  try {
    localStorage.setItem(KEY + '-test', '1');
    localStorage.removeItem(KEY + '-test');
    return true;
  } catch {
    return false;
  }
}

/** Small per-browser notes, such as the paper size last used. */
export function remember(key, value) {
  try {
    if (value === undefined) return localStorage.getItem('stitch-' + key);
    localStorage.setItem('stitch-' + key, value);
  } catch {
    /* private windows may refuse; nothing depends on it */
  }
  return null;
}

/** The promise's answer, or an error once PATIENCE runs out. */
const inTime = (promise) =>
  Promise.race([promise, new Promise((_, fail) => setTimeout(() => fail(new Error('too slow')), PATIENCE))]);

/** The newest copy of each document wins. */
function merge(a, b) {
  const byId = new Map(a.map((d) => [d.id, d]));
  for (const d of b) if (!byId.has(d.id) || (d.m || 0) > (byId.get(d.id).m || 0)) byId.set(d.id, d);
  return [...byId.values()];
}

/**
 * Open the store. `onProblem(message)` hears about saves that fail.
 * `where()` is "claude", "browser" or "nowhere".
 */
export async function openStore(onProblem) {
  let db = null;
  if (window.claude?.use) db = await inTime(window.claude.use('db')).catch(() => null);
  let online = false;

  // One queue per document: { timer, next, sending, removed }. Only the newest version is ever sent.
  const queues = new Map();
  const queueFor = (key) => {
    if (!queues.has(key)) queues.set(key, { timer: 0, next: null, sending: null, removed: false });
    return queues.get(key);
  };

  function send(key) {
    const q = queueFor(key);
    clearTimeout(q.timer);
    if (q.sending || !q.next) return q.sending;
    const doc = q.next, col = key.split('/')[0];
    q.next = null;
    // the copy in this browser goes once the newest version has arrived
    q.sending = inTime(db.doc(key).set(doc))
      .then(() => q.next || dropLocal(col, doc.id))
      .catch(() => {
        if (q.removed) return;
        const kept = q.next || putLocal(col, doc);
        onProblem(kept ? 'Could not save online. A copy is kept in this browser.' : 'Could not save. Save a backup file before you leave.');
      })
      .then(() => {
        q.sending = null;
        if (q.next) send(key);
      });
    return q.sending;
  }

  async function load() {
    const local = readLocal();
    if (!db) return local;
    let remote;
    try {
      const snaps = await inTime(Promise.all(COLLECTIONS.map((c) => db.collection(c).get())));
      remote = snaps.map((s) => asList(s.docs.map((d) => JSON.parse(JSON.stringify(d.data())))));
    } catch {
      onProblem('Could not open your saved work online. Changes are kept in this browser for now.');
      return local;
    }
    online = true;
    return Object.fromEntries(
      COLLECTIONS.map((c, i) => {
        const all = merge(remote[i], local[c]);
        // Send up anything only this browser had. It leaves this browser once that has worked.
        for (const doc of all) {
          if (remote[i].includes(doc)) continue;
          queueFor(`${c}/${doc.id}`).next = doc;
          send(`${c}/${doc.id}`);
        }
        for (const doc of local[c]) if (!all.includes(doc)) dropLocal(c, doc.id);
        return [c, all];
      }),
    );
  }

  /** Keep a document. Returns false when this browser refuses to store it. */
  function save(col, doc) {
    const copy = JSON.parse(JSON.stringify({ ...doc, m: Date.now() }));
    if (!online) {
      const kept = putLocal(col, copy);
      if (!kept) onProblem('This browser will not store your work. Save a backup file before you leave.');
      return kept;
    }
    const key = `${col}/${doc.id}`, q = queueFor(key);
    putLocal(col, copy); // in case the page closes before it is sent
    q.removed = false;
    q.next = copy;
    clearTimeout(q.timer);
    q.timer = setTimeout(send, SAVE_PAUSE, key);
    return true;
  }

  async function remove(col, id) {
    const key = `${col}/${id}`, q = queueFor(key);
    clearTimeout(q.timer);
    Object.assign(q, { next: null, removed: true });
    dropLocal(col, id);
    if (!online) return;
    await q.sending; // a save on its way would bring the document back
    if (!q.removed) return; // Undo put it back in the meantime
    q.sending = inTime(db.doc(key).delete())
      .catch(() => onProblem('Could not delete that online. Try again.'))
      .then(() => {
        q.sending = null;
        if (q.next) send(key);
      });
  }

  const sendAll = () => [...queues.keys()].forEach(send);
  addEventListener('pagehide', sendAll);
  document.addEventListener('visibilitychange', () => document.hidden && sendAll());

  return { load, save, remove, where: () => (online ? 'claude' : browserKeepsWork() ? 'browser' : 'nowhere') };
}

// Feedback: browser mein sabse naye records, Firebase se sirf naya / badla hua / agla page
import { collection, query, where, orderBy, limit, startAfter, getDocs, onSnapshot, Timestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { load, save } from "./cache.js";

let sources = [], stops = [], state = [], notify = () => {}, paused = false, round = 0;
const at = r => r.feedback_date?.toMillis() || 0;
const col = i => collection(sources[i].db, "feedback");
const data = (d, i) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }), _s: i });
const key = i => "fb:" + sources[i].db.app?.options.projectId + ":" + i;
function keep(i) {
  const s = state[i];
  save(key(i), { items: s.items.slice(0, 200), more: s.more || s.items.length > 200, changed: s.changed });
}
function upsert(i, rows) {
  const map = new Map(state[i].items.map(r => [r.id, r]));
  const fresh = rows.filter(r => !map.has(r.id));
  rows.forEach(r => map.set(r.id, r));
  state[i].items = [...map.values()].sort((a, b) => at(b) - at(a));
  return fresh;
}

export async function init(src, onChange) {
  stop(); sources = src; state = []; notify = onChange; paused = false;
  await Promise.all(src.map(async (_, i) => {
    let s = load(key(i));
    if (!s?.items) {
      const docs = (await getDocs(query(col(i), orderBy("feedback_date", "desc"), limit(10)))).docs;
      s = { items: docs.map(d => data(d, i)), more: docs.length === 10, changed: Date.now() - 60000 };
      state[i] = s;
    } else {
      s.items.forEach(r => r._s = i); state[i] = s;
      await catchUp(i);
    }
    keep(i);
    await listen(i, false);
  }));
}
// doosre phone se badla status / notes. upto: isse naye record listener hi layega
async function catchUp(i, upto = Infinity) {
  const s = state[i];
  const changed = (await getDocs(query(col(i), where("changed", ">", Timestamp.fromMillis(s.changed)), orderBy("changed"), limit(100)))).docs.map(d => data(d, i));
  const oldest = s.items.length ? at(s.items.at(-1)) : 0;
  const rows = changed.filter(r => (at(r) >= oldest || !s.more) && at(r) <= upto);
  upsert(i, rows);
  s.changed = Math.max(s.changed, ...changed.map(r => r.changed?.toMillis() || 0));
  return rows.length;
}
// sirf sabse naye se aage ka sunna. tellFirst: ruke hue samay ka naya feedback bhi batana hai
function listen(i, tellFirst) {
  const since = state[i].items[0]?.feedback_date || Timestamp.fromMillis(0);
  let first = true;
  return new Promise(ready => stops.push(onSnapshot(query(col(i), where("feedback_date", ">", since), orderBy("feedback_date", "desc"), limit(200)), snap => {
    const rows = snap.docs.map(d => data(d, i)), gap = first && rows.length === 200;
    // bahut din baad khola: 200 se zyada naye, to purana hissa chhod do (page par phir aa jayega)
    if (gap) { state[i].items = []; state[i].more = true; }
    const fresh = upsert(i, rows); keep(i);
    const tell = tellFirst || !first; first = false; ready();
    if (tell) notify(fresh, gap);
  }, x => { console.error(x); ready(); })));
}
function stop() { round++; stops.forEach(s => s()); stops = []; }
export function pause() { if (!paused) { paused = true; stop(); } }
// wapas aane par: sirf badle hue aur naye. true = kuch purane record badle
export async function resume() {
  if (!paused) return false;
  paused = false;
  const me = ++round;
  let changed = 0;
  await Promise.all(sources.map(async (_, i) => {
    try { changed += await catchUp(i, at(state[i].items[0] || {})); keep(i); } catch (x) { console.warn(x); }
    if (me === round) await listen(i, true);
  }));
  return changed > 0;
}

// pichhle page ke liye jitne chahiye utne hi aur lao
async function ensure(i, n) {
  const s = state[i];
  if (s.items.length >= n || !s.more || !s.items.length) return;
  const want = n - s.items.length;
  const docs = (await getDocs(query(col(i), orderBy("feedback_date", "desc"), startAfter(s.items.at(-1).feedback_date), limit(want)))).docs;
  s.more = docs.length === want;
  upsert(i, docs.map(d => data(d, i))); keep(i);
}
const unique = list => [...new Map(list.map(x => [x.id, x])).values()];
const merged = () => unique(state.flatMap(s => s.items).sort((a, b) => at(b) - at(a)));
export async function page(p, size) {
  await Promise.all(sources.map((_, i) => ensure(i, (p + 1) * size + 1)));
  const all = merged();
  return { rows: all.slice(p * size, (p + 1) * size), hasNext: all.length > (p + 1) * size };
}
export const latest = n => merged().slice(0, n);
export function patch(r, fields) {
  const s = state[r._s], x = s?.items.find(x => x.id === r.id);
  if (x) { Object.assign(x, fields); keep(r._s); }
}

// Browser mein data rakhna, taaki Firebase se sirf naya aaye.
// "Keep me logged in" ho to localStorage, warna sessionStorage (tab band = data gayab).
import { Timestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
let box = sessionStorage, prefix = "rfc:none:";
export function openCache(keep, id) {
  box = keep ? localStorage : sessionStorage; prefix = `rfc:${id}:`;
  try { box.removeItem(prefix + "offers"); } catch {} // purani jagah
}
const read = text => { try { return JSON.parse(text, (k, v) => v && v.$t ? new Timestamp(v.$t[0], v.$t[1]) : v); } catch { return null; } };
const write = value => JSON.stringify(value, function (k, v) {
  const o = this[k]; return o && typeof o.toMillis === "function" ? { $t: [o.seconds, o.nanoseconds] } : v; });
export function load(name) { try { return read(box.getItem(prefix + name)); } catch { return null; } }
export function save(name, value) {
  try { box.setItem(prefix + name, write(value)); }
  catch { try { box.removeItem(prefix + name); } catch {} } // jagah bhar gayi: purana data na rahe
}
// badi jagah (photos). Na chale to null, aur data Firebase se aa jayega
const idb = (mode, run) => new Promise(done => {
  try {
    const open = indexedDB.open("rfc", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("kv");
    open.onerror = () => done(null);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction("kv", mode), req = run(tx.objectStore("kv"));
      tx.oncomplete = () => { db.close(); done(req.result); };
      tx.onabort = tx.onerror = () => { db.close(); done(null); };
    };
  } catch { done(null); }
});
export const loadBig = async name => read(await idb("readonly", s => s.get(prefix + name)) ?? null);
export const saveBig = (name, value) => idb("readwrite", s => s.put(write(value), prefix + name));
export function clearCache() {
  try { for (const s of [localStorage, sessionStorage]) Object.keys(s).filter(k => k.startsWith("rfc:")).forEach(k => s.removeItem(k)); } catch {}
  return new Promise(done => {
    try { const r = indexedDB.deleteDatabase("rfc"); r.onsuccess = r.onerror = r.onblocked = () => done(); } catch { done(); }
  });
}

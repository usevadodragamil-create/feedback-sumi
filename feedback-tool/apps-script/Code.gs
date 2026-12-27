/** @OnlyCurrentDoc */
// Is Sheet se juda script. Ise Web app ki tarah deploy karein (Execute as: Me, Who has access: Anyone).
// Data restaurant owner ka dashboard bhejta hai. Secret key ke bina kuch nahi likha jaata.
const SHEETS = {
  'Customers': ['Mobile', 'Name', 'First Visit', 'Last Visit', 'Total Visits', 'DOB', 'Anniversary'],
  'Visit History': ['Feedback ID', 'Date', 'Mobile', 'Name', 'Rating', 'Reasons', 'Message', 'Staff', 'Source', 'Bill Amount'],
  'Special Occasions': ['Mobile', 'Name', 'Occasion', 'Date']
};

// ek baar Run karein: tabs banenge aur secret key log mein dikhegi
function setup() {
  const book = SpreadsheetApp.getActive();
  Object.keys(SHEETS).forEach(name => {
    const sh = book.getSheetByName(name) || book.insertSheet(name);
    if (sh.getLastRow() === 0) { sh.appendRow(SHEETS[name]); sh.setFrozenRows(1); }
    sh.getRange(name === 'Visit History' ? 'C:C' : 'A:A').setNumberFormat('@');
  });
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('key');
  if (!key) { key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); props.setProperty('key', key); }
  Logger.log('SECRET KEY: ' + key);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const body = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    const key = props.getProperty('key');
    if (!key || body.key !== key) return reply_({ ok: false, error: 'Wrong key' });
    lock.waitLock(20000);
    locked = true;
    const saved = body.rows ? save_(body.rows, props) : 0;
    return reply_({ ok: true, saved: saved, last: Number(props.getProperty('last') || 0) });
  } catch (x) {
    return reply_({ ok: false, error: String(x.message || x) });
  } finally {
    if (locked) lock.releaseLock();
  }
}
function reply_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

function save_(rows, props) {
  const book = SpreadsheetApp.getActive();
  const customers = book.getSheetByName('Customers');
  const history = book.getSheetByName('Visit History');
  const occasions = book.getSheetByName('Special Occasions');
  const seen = new Set(column_(history, 1));
  const custRow = indexRows_(customers, r => r[0]);
  const occRow = indexRows_(occasions, r => r[0] + '|' + r[2]);
  let last = Number(props.getProperty('last') || 0), saved = 0;

  rows.forEach(d => {
    last = Math.max(last, Number(d.time) || 0);
    const id = safe_(d.id);
    if (!id || seen.has(id)) return;
    const date = new Date(Number(d.time));
    const mobile = String(d.mobile || '').replace(/\D/g, '').slice(-10);
    const name = safe_(d.name), dob = safe_(d.dob), anniversary = safe_(d.anniversary);

    if (mobile) upsertCustomer_(customers, custRow, mobile, name, date, dob, anniversary);
    history.appendRow([id, date, mobile, name, Number(d.rating), safe_(d.reasons), safe_(d.message), safe_(d.staff), safe_(d.source), '']);
    if (mobile) [['Birthday', dob], ['Anniversary', anniversary]].forEach(o => {
      if (!o[1]) return;
      const k = mobile + '|' + o[0], row = [mobile, name, o[0], o[1]];
      if (occRow[k]) occasions.getRange(occRow[k], 1, 1, 4).setValues([row]);
      else { occasions.appendRow(row); occRow[k] = occasions.getLastRow(); }
    });
    seen.add(id);
    saved++;
  });
  SpreadsheetApp.flush();
  props.setProperty('last', String(last));
  return saved;
}

// Total Visits aur dates badhte hain; staff ke doosre columns ko chheda nahi jaata
function upsertCustomer_(sh, rows, mobile, name, date, dob, anniversary) {
  const n = rows[mobile];
  if (!n) {
    sh.appendRow([mobile, name, date, date, 1, dob, anniversary]);
    rows[mobile] = sh.getLastRow();
    return;
  }
  const r = sh.getRange(n, 1, 1, 7).getValues()[0];
  sh.getRange(n, 2, 1, 6).setValues([[name || r[1], r[2], date, Number(r[4] || 0) + 1, dob || r[5], anniversary || r[6]]]);
}
function column_(sh, c) {
  return sh.getLastRow() < 2 ? [] : sh.getRange(2, c, sh.getLastRow() - 1, 1).getValues().map(r => String(r[0]));
}
function indexRows_(sh, key) {
  const map = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues().forEach((r, i) => map[key(r)] = i + 2);
  return map;
}
// = + - @ se shuru text formula na ban jaye
function safe_(v) {
  v = String(v || '');
  return /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
}

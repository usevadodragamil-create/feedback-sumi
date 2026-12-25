// Is Sheet se juda script. Koi web app deploy NAHI karna hai.
const PROJECT_ID = 'PASTE_RESTAURANT_PROJECT_ID';
const SHEETS = {
  'Customers': ['Mobile', 'Name', 'First Visit', 'Last Visit', 'Total Visits', 'DOB', 'Anniversary'],
  'Visit History': ['Feedback ID', 'Date', 'Mobile', 'Name', 'Rating', 'Reasons', 'Message', 'Staff', 'Source', 'Bill Amount'],
  'Special Occasions': ['Mobile', 'Name', 'Occasion', 'Date']
};

// ek baar haath se chalayein
function setup() {
  const book = SpreadsheetApp.getActive();
  Object.keys(SHEETS).forEach(name => {
    const sh = book.getSheetByName(name) || book.insertSheet(name);
    if (sh.getLastRow() === 0) { sh.appendRow(SHEETS[name]); sh.setFrozenRows(1); }
    if (name !== 'Visit History') sh.getRange('A:A').setNumberFormat('@');
    else sh.getRange('C:C').setNumberFormat('@');
  });
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'syncFeedback').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('syncFeedback').timeBased().everyHours(1).create();
  syncFeedback();
}

function syncFeedback() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const book = SpreadsheetApp.getActive();
    const customers = book.getSheetByName('Customers');
    const history = book.getSheetByName('Visit History');
    const occasions = book.getSheetByName('Special Occasions');
    const seen = new Set(column_(history, 1));
    const custRow = indexRows_(customers, r => r[0]);
    const occRow = indexRows_(occasions, r => r[0] + '|' + r[2]);

    let last = props.getProperty('lastSync') || '1970-01-01T00:00:00Z';
    let docs;
    do {
      docs = query_(last);
      docs.forEach(d => {
        last = d.f.feedback_date.timestampValue;
        if (seen.has(d.id)) return;
        const v = k => d.f[k] ? (d.f[k].stringValue !== undefined ? d.f[k].stringValue : d.f[k].integerValue) : '';
        const date = new Date(last);
        const mobile = String(v('mobile') || '').replace(/\D/g, '').slice(-10);
        const name = safe_(v('customer_name'));
        const reasons = ((d.f.reasons && d.f.reasons.arrayValue.values) || []).map(x => x.stringValue).join(', ');

        if (mobile) upsertCustomer_(customers, custRow, mobile, name, date, v('dob'), v('anniversary'));
        history.appendRow([d.id, date, mobile, name, Number(v('rating')), safe_(reasons), safe_(v('message')), safe_(v('staff_name')), safe_(v('source')), '']);
        if (mobile) [['Birthday', v('dob')], ['Anniversary', v('anniversary')]].forEach(o => {
          if (!o[1]) return;
          const key = mobile + '|' + o[0], row = [mobile, name, o[0], o[1]];
          if (occRow[key]) occasions.getRange(occRow[key], 1, 1, 4).setValues([row]);
          else { occasions.appendRow(row); occRow[key] = occasions.getLastRow(); }
        });
        seen.add(d.id);
      });
      SpreadsheetApp.flush();
      props.setProperty('lastSync', last);
    } while (docs.length === 200);
  } finally {
    lock.releaseLock();
  }
}

// sirf naya feedback, sabse purana pehle
function query_(after) {
  const url = 'https://firestore.googleapis.com/v1/projects/' + PROJECT_ID + '/databases/(default)/documents:runQuery';
  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
    payload: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: 'feedback' }],
      where: { fieldFilter: { field: { fieldPath: 'feedback_date' }, op: 'GREATER_THAN', value: { timestampValue: after } } },
      orderBy: [{ field: { fieldPath: 'feedback_date' }, direction: 'ASCENDING' }],
      limit: 200
    } })
  });
  if (res.getResponseCode() !== 200) throw new Error('Firestore ' + res.getResponseCode() + ': ' + res.getContentText());
  return JSON.parse(res.getContentText()).filter(r => r.document)
    .map(r => ({ id: r.document.name.split('/').pop(), f: r.document.fields }));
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

// core/log.js — יומן הפעולות
// הגיבוי אינו כאן — הוא בשרת: משימה לילית במסד (bk_nightly) שומרת עותק של כל הטבלאות, ואינה תלויה במכשיר, ברשת או בכניסה.

import { app, netTimeout, sbSession } from './util.js';
import { lsGet, lsSet, lsWire } from './storage.js';

var LOG_TABLE = 'sh_sync_log'; // הכתיבה היא insert בלבד
var LOG_MAX = 50;

function _logVal(v) { return (typeof v === 'function') ? v() : v; }
function _logCfg(name, dflt) {
  try {
    if (typeof app.LOG_CFG === 'undefined' || app.LOG_CFG[name] === undefined) return dflt;
    return _logVal(app.LOG_CFG[name]);
  } catch (e) { return dflt; }
}
function _logClient() { try { return app.LOG_CFG.client(); } catch (e) { return null; } }

// ── יומן הפעולות ──
function _logRow(action, key, count, details) {
  return {
    device_id: _logCfg('device', null),
    user_name: _logCfg('user', null),
    action: action,
    key: key || null,
    record_count: (count === undefined || count === null) ? null : count,
    details: details || null,
    // רגע האירוע במכשיר — שורה מהתור מגיעה לשרת מאוחר, ו-created_at הוא רגע ההגעה
    client_at: new Date().toISOString()
  };
}
// הרישום אינו משנה את הזרימה — הכתיבה נכשלת כפי שנכשלה אך אינה שקטה; תיעוד שמפיל שמירה גרוע מהיעדרו.
function _logWriteFail(where, e) {
  try { console.warn('[log] ' + where, (e && e.message) ? e.message : e); } catch (e0) { }
}
function _logQueue(rows) {
  try {
    var qk = _logVal(app.LOG_CFG.logQueueKey);
    var q = JSON.parse(lsGet(qk, '[]') || '[]');
    if (!Array.isArray(q)) q = [];
    q = q.concat(rows);
    if (q.length > LOG_MAX) q = q.slice(-LOG_MAX);
    return lsSet(qk, JSON.stringify(q));
  } catch (e) { _logWriteFail('_logQueue', e); return false; }
}
// לעולם אינו חוסם ואינו מפיל את המסלול שקרא לו — תיעוד שמפיל כניסה או שמירה גרוע מהיעדרו.
function logAction(action, key, count, details) {
  var row = null;
  try {
    row = _logRow(action, key, count, details);
    var c = _logClient();
    if (!c) { _logQueue([row]); return; }
    sbSession(c).then(function (has) { return has ? c.from(LOG_TABLE).insert(row) : { error: true }; }).then(
      function (r) { if (r && r.error) _logQueue([row]); },
      function () { _logQueue([row]); }
    );
  } catch (e) { if (row) _logQueue([row]); }
}
// רישום שהמסלול תלוי בו — הזריקה בעידן מחכה לו, ולכן הוא ממתין לתשובה ואינו נופל לתור.
// entries: [{ key, details }] — שורה לכל אחד, בבקשה אחת; true רק כשהמסד קיבל את כולן.
function logAwait(action, entries) {
  var c = _logClient();
  if (!c || !Array.isArray(entries)) return Promise.resolve(false);
  var rows = entries.map(function (e) { return _logRow(action, e.key, 1, e.details); });
  return netTimeout(c.from(LOG_TABLE).insert(rows)).then(
    function (r) { if (r && r.error) { _logWriteFail('logAwait', r.error); return false; } return true; },
    function (e) { _logWriteFail('logAwait', e); return false; });
}
// מפתח שנמחק בעלייה כשיש ממתין נרשם דרך התור — העלייה אינה ממתינה לרשת, והתור נשלח בעלייה ובחזרת הרשת.
lsWire({ log: function (action, entries) {
  return _logQueue(entries.map(function (e) { return _logRow(action, e.key, 1, e.details); }));
} });
async function logFlush() {
  var qk, q;
  try { qk = _logVal(app.LOG_CFG.logQueueKey); q = JSON.parse(lsGet(qk, '[]') || '[]'); } catch (e) { return 0; }
  if (!Array.isArray(q) || !q.length) return 0;
  var c = _logClient();
  if (!c || !(await sbSession(c))) return 0;
  lsSet(qk, '[]');
  var failed = [], sent = 0;
  for (var i = 0; i < q.length; i++) {
    try {
      var r = await c.from(LOG_TABLE).insert(q[i]);
      if (r && r.error) failed.push(q[i]); else sent++;
    } catch (e2) { failed.push(q[i]); }
  }
  if (failed.length) {
    try {
      var q2 = JSON.parse(lsGet(qk, '[]') || '[]');
      if (!Array.isArray(q2)) q2 = [];
      lsSet(qk, JSON.stringify(q2.concat(failed).slice(-LOG_MAX)));
    } catch (e3) { _logWriteFail('logFlush', e3); }
  }
  return sent;
}

// ── נקודת ההפעלה ──
// התור נשלח בעלייה ובחזרת הרשת — בלי המאזין, תור שנצבר בלי רשת מחכה לפתיחה הבאה.
var _logWired = false;
function logBoot() {
  try { logFlush(); } catch (e) { }
  if (_logWired || typeof window === 'undefined') return;
  _logWired = true;
  try { window.addEventListener('online', function () { logFlush(); }); }
  catch (e) { console.warn('[log] online', e); }
}

// ייצוא בשם ולא default — שם שנעלם נשבר בטעינה, ו-default היה נבלע בשקט.
export { logBoot, logAction, logAwait, logFlush };

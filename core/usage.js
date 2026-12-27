// core/usage.js — מדידת השימוש: כניסות וזמן פעיל, לכל משתמש, מכשיר ויום (sh_usage, דרך השער sh-gate)
// כניסה — פתיחה של האפליקציה, וחזרה לחזית אחרי 5 דקות ברקע; רענון בתוך 5 דקות אינו כניסה.
// זמן — כל 15 שניות שבהן המסך גלוי והייתה פעולה (נגיעה, הקלדה, גלילה, עכבר) ב-5 הדקות האחרונות.
// מה שנצבר נשמר במכשיר, לכל משתמש בנפרד, עד שהשער אישר — כל דקה (כך ידוע מי מחובר עכשיו), במעבר לרקע, ביציאה ובחזרת הרשת; כשל שקט, ושום דבר אינו מוצג.
// השער רושם על שם מי שמחובר, ולכן נשלח רק מה שצבר המשתמש המחובר; של אחר — ממתין במכשיר עד שהוא נכנס שוב, ועד שבוע (USAGE_KEEP_DAYS).
// המשתמש — מהשער ולא מהמכשיר; סוג המכשיר (pc · app · mobile) גם בכותרת x-device-kind של כל בקשה למסד (sh_history.devkind).

import { lsGet, lsSet, lsSpace } from './storage.js';
import { gatePost, pushDevice, pushUser } from './push.js';

var USAGE_IDLE_MS = 5 * 60000, USAGE_FLUSH_MS = 60000, USAGE_TICK_MS = 15000, USAGE_KEEP_DAYS = 7;
function _k(name) { return 'usage_' + name + '_' + self.APP.id; }
// q — מה שנצבר ועוד לא אושר, לכל משתמש ויום ({משתמש: {יום: {o, s}}}) · seen — הרגע האחרון שהאפליקציה הייתה בחזית, ומי היה מחובר
var USAGE_KEYS = ['q', 'seen'];
lsSpace({ keys: function () { return USAGE_KEYS.map(_k); }, owns: function (k) { return USAGE_KEYS.map(_k).indexOf(k) >= 0; } });

function usageKind() {
  var u = navigator.userAgent || '';
  if (self.AndroidPush || (self.matchMedia && self.matchMedia('(display-mode: standalone)').matches)) return 'app';
  return /Android|iPhone|iPad|Mobi/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? 'mobile' : 'pc';
}
// המכשיר עצמו, אחד לכל האפליקציות (sh_usage.hw) — מזהה המכשיר נבדל בכל אפליקציה, ולכן אותו טלפון היה נספר כמה פעמים.
// אנדרואיד — הדגם (מהכתובת של המעטפת, ובכרום מהדפדפן); אייפון — בלי דגם; מחשב — מספר אקראי ב-localStorage, שהאפליקציות חולקות באותו מקור.
var _hw = '';
async function _hwRead() {
  var u = navigator.userAgent || '';
  if (/iPhone|iPod/.test(u)) return 'iPhone';
  if (/iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(u)) {
    var m = /Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?[;)]/.exec(u), v = m ? m[1].replace(/^SAMSUNG\s+/i, '') : '';
    if (!v || v === 'K' || /^(Mobile|Tablet)$/.test(v)) {
      var d = navigator.userAgentData;
      v = d && d.getHighEntropyValues ? (await d.getHighEntropyValues(['model'])).model : '';
    }
    return String(v || '').replace(/[^\w .()+-]/g, '').trim().slice(0, 40);
  }
  var k = 'sh_computer', id = self.localStorage.getItem(k);
  if (!/^[0-9a-f]{16}$/.test(id || '')) {
    var b = new Uint8Array(8);
    crypto.getRandomValues(b);
    id = Array.from(b).map(function (x) { return (x + 0x100).toString(16).slice(1); }).join('');
    self.localStorage.setItem(k, id);
  }
  return (/Windows/.test(u) ? 'Windows' : /Mac OS/.test(u) ? 'Mac' : 'Linux') + '#' + id;
}
// לקוח המסד — הכותרת בכל בקשה
function usageHeaders() { return { 'x-device-kind': usageKind() }; }

function _dayOf(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function _day() { return _dayOf(new Date()); }
function _json(k) { try { var v = JSON.parse(lsGet(_k(k)) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } }
// בלי מה שהשער כבר אינו מקבל — יום לפני יותר משבוע, ומשתמש שלא נשאר לו דבר
function _q() {
  var q = _json('q'), out = {}, f = new Date();
  f.setDate(f.getDate() - USAGE_KEEP_DAYS);
  var floor = _dayOf(f);
  Object.keys(q).forEach(function (u) {
    var days = q[u] && typeof q[u] === 'object' ? q[u] : {};
    Object.keys(days).forEach(function (d) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < floor || !days[d]) return;
      (out[u] = out[u] || {})[d] = { o: Number(days[d].o) || 0, s: Number(days[d].s) || 0 };
    });
  });
  return out;
}
function _qSet(q) { lsSet(_k('q'), JSON.stringify(q)); }
function _add(u, o, s) {
  if (!u) return;
  var q = _q(), d = _day(), m = q[u] = q[u] || {}, c = m[d] || { o: 0, s: 0 };
  m[d] = { o: c.o + o, s: c.s + s };
  _qSet(q);
}

// _uid — מי שהזמן נצבר על שמו
var _on = false, _uid = '', _wired = false, _act = 0, _secs = 0, _hidAt = 0, _busy = false;
function _who() { var u = pushUser(); return u && u.client_id != null ? String(u.client_id) : ''; }
function _seen() { lsSet(_k('seen'), JSON.stringify({ u: _uid, t: Date.now() })); }
function _open() { _add(_uid, 1, 0); _seen(); }
function _keep() { if (_secs) { _add(_uid, 0, _secs); _secs = 0; } }
// המשתמש התחלף בלי יציאה («החלף משתמש») — מה שנצבר נשמר על שם הקודם, ומכאן נצבר על שם הנוכחי; כניסה שלו — אלא אם היה כאן ב-5 הדקות האחרונות
function _turn() {
  var u = _who();
  if (u === _uid) return;
  _keep();
  _uid = u;
  if (!u) return;
  var l = _json('seen');
  if (l.u !== u || Date.now() - (Number(l.t) || 0) >= USAGE_IDLE_MS) _open();
}

async function _flush(keep) {
  if (!_on) return;
  _turn();
  _keep();
  var u = _uid;
  if (_busy || !u || !navigator.onLine) return;
  var q = _q()[u] || {}, days = Object.keys(q).map(function (d) { return { d: d, o: q[d].o, s: q[d].s }; });
  if (!days.length) return;
  _busy = true;
  try {
    // לפני השליחה, אחרי שהזהות נקראה — אם בינתיים נכנס משתמש אחר, אין שליחה: היא הייתה נרשמת על שמו
    var r = await gatePost({ action: 'usage', device: pushDevice(), kind: usageKind(), hw: _hw, days: days }, keep,
      function () { var w = _who(); return !w || w === u; });
    if (r && r.ok) {
      // מה שנצבר בזמן השליחה נשאר לפעם הבאה
      var now = _q(), m = now[u] || {};
      days.forEach(function (x) {
        var c = m[x.d];
        if (!c) return;
        c.o -= x.o; c.s -= x.s;
        if (c.o <= 0 && c.s <= 0) delete m[x.d];
      });
      if (!Object.keys(m).length) delete now[u];
      _qSet(now);
    } else console.warn('[usage] flush', r && r.error);
  } catch (e) { console.warn('[usage] flush', e); }
  _busy = false;
}

function _tick() {
  if (!_on || document.visibilityState !== 'visible') return;
  _turn();
  if (!_uid) return;
  if (Date.now() - _act <= USAGE_IDLE_MS) { _secs += USAGE_TICK_MS / 1000; _seen(); }
  if (_secs >= 60) _keep();
}

// אחרי כל כניסה מוצלחת; קריאה חוזרת — אינה נדרכת שוב, ורק מחליפה משתמש אם התחלף
function usageStart() {
  try {
    if (_on) { _flush(false); return; }
    _on = true;
    _act = Date.now();
    _hwRead().then(function (v) { _hw = v; }, function (e) { console.warn('[usage] device', e); }).then(function () { _flush(false); });
    if (_wired) return;
    _wired = true;
    ['pointerdown', 'keydown', 'wheel', 'scroll', 'mousemove', 'touchstart'].forEach(function (ev) {
      self.addEventListener(ev, function () { _act = Date.now(); }, { passive: true, capture: true });
    });
    document.addEventListener('visibilitychange', function () {
      if (!_on) return;
      if (document.visibilityState === 'hidden') { _hidAt = Date.now(); _seen(); _flush(true); return; }
      _act = Date.now();
      if (_hidAt && Date.now() - _hidAt >= USAGE_IDLE_MS) { _turn(); _open(); }
      _hidAt = 0;
    });
    self.addEventListener('online', function () { _flush(false); });
    setInterval(_tick, USAGE_TICK_MS);
    setInterval(function () { _flush(false); }, USAGE_FLUSH_MS);
  } catch (e) { console.warn('[usage] start', e); }
}
// ביציאה — מה שנצבר נשלח על שם מי שיצא, ומה שלא אושר נשאר במכשיר על שמו. המדידה נעצרת מיד, ולא אחרי התשובה:
// מי שנכנס בזמן שהשליחה בדרך מתחיל מדידה משלו
async function usageStop() {
  if (!_on) return;
  var p = _flush(false);
  _on = false;
  _uid = '';
  try { await p; } catch (e) { console.warn('[usage] stop', e); }
}

export { usageHeaders, usageKind, usageStart, usageStop };

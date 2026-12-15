// core/usage.js — מדידת השימוש: כניסות וזמן פעיל, לכל משתמש, מכשיר ויום (sh_usage, דרך השער sh-gate)
// כניסה — פתיחה של האפליקציה, וחזרה לחזית אחרי 5 דקות ברקע; רענון בתוך 5 דקות אינו כניסה.
// זמן — כל 15 שניות שבהן המסך גלוי והייתה פעולה (נגיעה, הקלדה, גלילה, עכבר) ב-5 הדקות האחרונות.
// מה שנצבר נשמר במכשיר עד שהשער אישר — כל 5 דקות, במעבר לרקע ובחזרת הרשת; כשל שקט, ושום דבר אינו מוצג.
// המשתמש — מהשער ולא מהמכשיר; סוג המכשיר (pc · app · mobile) גם בכותרת x-device-kind של כל בקשה למסד (sh_history.devkind).

import { lsGet, lsSet, lsSpace } from './storage.js';
import { gatePost, pushDevice } from './push.js';

var USAGE_IDLE_MS = 5 * 60000, USAGE_FLUSH_MS = 5 * 60000, USAGE_TICK_MS = 15000;
function _k(name) { return 'usage_' + name + '_' + self.APP.id; }
// q — מה שנצבר ועוד לא אושר, לכל יום ({יום: {o, s}}) · seen — הרגע האחרון שהאפליקציה הייתה בחזית
var USAGE_KEYS = ['q', 'seen'];
lsSpace({ keys: function () { return USAGE_KEYS.map(_k); }, owns: function (k) { return USAGE_KEYS.map(_k).indexOf(k) >= 0; } });

function usageKind() {
  var u = navigator.userAgent || '';
  if (self.AndroidPush || (self.matchMedia && self.matchMedia('(display-mode: standalone)').matches)) return 'app';
  return /Android|iPhone|iPad|Mobi/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? 'mobile' : 'pc';
}
// לקוח המסד — הכותרת בכל בקשה
function usageHeaders() { return { 'x-device-kind': usageKind() }; }

function _day() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function _q() { try { var q = JSON.parse(lsGet(_k('q')) || '{}'); return q && typeof q === 'object' ? q : {}; } catch (e) { return {}; } }
function _add(o, s) {
  var q = _q(), d = _day();
  q[d] = { o: ((q[d] && q[d].o) || 0) + o, s: ((q[d] && q[d].s) || 0) + s };
  lsSet(_k('q'), JSON.stringify(q));
}

var _on = false, _wired = false, _act = 0, _secs = 0, _hidAt = 0, _busy = false;
function _seen() { lsSet(_k('seen'), String(Date.now())); }
function _open() { _add(1, 0); _seen(); }
function _keep() { if (_secs) { _add(0, _secs); _secs = 0; } }

async function _flush(keep) {
  _keep();
  if (_busy || !_on || !navigator.onLine) return;
  var q = _q(), days = Object.keys(q).map(function (d) { return { d: d, o: q[d].o, s: q[d].s }; });
  if (!days.length) return;
  _busy = true;
  try {
    var r = await gatePost({ action: 'usage', device: pushDevice(), kind: usageKind(), days: days }, keep);
    if (r && r.ok) {
      // מה שנצבר בזמן השליחה נשאר לפעם הבאה
      var now = _q();
      days.forEach(function (x) {
        var c = now[x.d];
        if (!c) return;
        c.o -= x.o; c.s -= x.s;
        if (c.o <= 0 && c.s <= 0) delete now[x.d];
      });
      lsSet(_k('q'), JSON.stringify(now));
    } else console.warn('[usage] flush', r && r.error);
  } catch (e) { console.warn('[usage] flush', e); }
  _busy = false;
}

function _tick() {
  if (!_on || document.visibilityState !== 'visible') return;
  if (Date.now() - _act <= USAGE_IDLE_MS) { _secs += USAGE_TICK_MS / 1000; _seen(); }
  if (_secs >= 60) _keep();
}

// אחרי כל כניסה מוצלחת; קריאה חוזרת — אינה נדרכת שוב
function usageStart() {
  try {
    if (_on) return;
    _on = true;
    _act = Date.now();
    if (Date.now() - (Number(lsGet(_k('seen'))) || 0) >= USAGE_IDLE_MS) _open();
    _flush(false);
    if (_wired) return;
    _wired = true;
    ['pointerdown', 'keydown', 'wheel', 'scroll', 'mousemove', 'touchstart'].forEach(function (ev) {
      self.addEventListener(ev, function () { _act = Date.now(); }, { passive: true, capture: true });
    });
    document.addEventListener('visibilitychange', function () {
      if (!_on) return;
      if (document.visibilityState === 'hidden') { _hidAt = Date.now(); _seen(); _flush(true); return; }
      _act = Date.now();
      if (_hidAt && Date.now() - _hidAt >= USAGE_IDLE_MS) _open();
      _hidAt = 0;
    });
    self.addEventListener('online', function () { _flush(false); });
    setInterval(_tick, USAGE_TICK_MS);
    setInterval(function () { _flush(false); }, USAGE_FLUSH_MS);
  } catch (e) { console.warn('[usage] start', e); }
}
// ביציאה — מה שנצבר נשלח על שם מי שיצא, ומה שלא עבר יורד: הוא אינו נרשם על שם מי שייכנס אחריו
async function usageStop() {
  if (!_on) return;
  try { await _flush(false); } catch (e) { console.warn('[usage] stop', e); }
  _on = false;
  lsSet(_k('q'), '{}');
}

export { usageHeaders, usageKind, usageStart, usageStop };

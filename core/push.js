// core/push.js — ההתראות במכשיר: הפעלה, בדיקה וכיבוי, מול שער ההתראות (sh-gate)
// במעטפת — אסימון FCM מהגשר AndroidPush (מוגבל למקור, כמו גשר השיתוף); בדפדפן — מינוי Web Push של ה-service worker.
// מי שמקבל — לפי «מקבל התראות» בטבלת המשתמשים, בשרת; כאן רק נרשם המכשיר, על שם המשתמש המחובר.
// זהות המשתמש מול השער — מהאפליקציה (app.NOTIFY_CFG.auth): בהנהלה אסימון השער, ובכניסה עם Google — אסימון הסשן;
// ומי המשתמש ואם סומן — app.NOTIFY_CFG.user().
// החלון «התראות» והכרטיס שמזמין להפעיל — כאן, אחידים בכל האפליקציות; האייקונים — מהסט של האפליקציה (shellIcon).

import { app, fnUrl } from './util.js';
import { lsGet, lsSet, lsSpace } from './storage.js';
import { closeModal, esc, openModal, toast } from './ui.js';
import { shellIcon } from './icons.js';
import { usageStart, usageStop } from './usage.js';

// המקור משותף לכל האפליקציות — המפתחות נושאים את מזהה האפליקציה
function _k(name) { return 'push_' + name + '_' + self.APP.id; }
// המפתחות נרשמים במרשם — מפתח שאינו במרשם נמחק בכל עלייה, וההתראות היו «כבויות» אחרי כל עדכון
var PUSH_KEYS = ['on', 'asked', 'dev', 'blocked', 'vapid', 'srv'];
lsSpace({ keys: function () { return PUSH_KEYS.map(_k); }, owns: function (k) { return PUSH_KEYS.map(_k).indexOf(k) >= 0; } });
function _gateUrl() { return fnUrl('sh-gate'); }
function _cfg() { return app.NOTIFY_CFG || {}; }
function _me() { try { return _cfg().user ? _cfg().user() : null; } catch (e) { return null; } }

// מזהה המכשיר — אקראי, נוצר פעם אחת; השער מחליף בו את האסימון הקודם של אותו מכשיר
// המזהה נשמר גם ב-localStorage: עלייה שבה המסד לא נפתח בזמן (מצב זיכרון) הייתה יוצרת מזהה חדש — התראת «כניסה ממכשיר חדש» ושורה כפולה בהתראות
function _rawGet(k) { try { return self.localStorage.getItem(k); } catch (e) { return null; } }
function _rawSet(k, v) { try { self.localStorage.setItem(k, v); } catch (e) { /* */ } }
function pushDevice() {
  var k = _k('dev'), d = lsGet(k) || _rawGet(k);
  if (!d) {
    var b = new Uint8Array(12);
    crypto.getRandomValues(b);
    d = Array.from(b).map(function (x) { return (x + 0x100).toString(16).slice(1); }).join('');
  }
  if (lsGet(k) !== d) lsSet(k, d);
  if (_rawGet(k) !== d) _rawSet(k, d);
  return d;
}

function _shell() { return !!(self.AndroidPush && typeof self.AndroidPush.postMessage === 'function'); }
// שאלה אחת למעטפת בכל פעם; בלי תשובה תוך 20 שניות — כאילו אין אסימון
var _shellQ = Promise.resolve();
function _shellAsk(op) {
  _shellQ = _shellQ.then(function () {
    return new Promise(function (resolve) {
      var t = setTimeout(function () { resolve(null); }, 20000);
      self.AndroidPush.onmessage = function (e) {
        clearTimeout(t);
        try { resolve(JSON.parse(e.data)); } catch (x) { resolve(null); }
      };
      self.AndroidPush.postMessage(JSON.stringify({ op: op }));
    });
  });
  return _shellQ;
}

function pushSupported() {
  if (_shell()) return true;
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in self && 'Notification' in self;
}
// on — הופעל במכשיר הזה ולא כובה; ההרשאה עצמה עשויה להשתנות בהגדרות המערכת
function pushIsOn() { return lsGet(_k('on')) === '1'; }
// srv — מה שהשער אישר על המכשיר הזה, ולא מה שהמכשיר זוכר: '1' רשום בשרת על שם המשתמש המחובר · '0' לא רשום · ריק — עוד לא נבדק.
// «פועלות» מוצג רק כשהשער אישר; הופעל במכשיר ולא נרשם בשרת (כניסה בלי רשת, סשן שפג) — «לא רשום בשרת», והרישום חוזר מעצמו
function _srvSet(ok) { lsSet(_k('srv'), ok ? '1' : '0'); }
function pushOnServer() { return lsGet(_k('srv')) === '1'; }
// חסום — המשתמש סירב בחלון של המערכת; רק הגדרות המכשיר מבטלות סירוב
function pushBlocked() {
  if (_shell()) return lsGet(_k('blocked')) === '1';
  return pushSupported() && Notification.permission === 'denied';
}

// keep — הבקשה נשלחת גם כשהדף יורד לרקע או נסגר (keepalive) · okSend — נבדק אחרי שהזהות נקראה ולפני השליחה; false — אינה יוצאת
async function _post(body, keep, okSend) {
  var a = {};
  try { a = _cfg().auth ? (await _cfg().auth()) || {} : {}; } catch (e) { a = {}; }
  if (okSend && !okSend()) return { error: 'user' };
  var k = self.APP.supabase.key;
  var j = null;
  try {
    // זמן קצוב — בלי תשובה תוך 20 שניות הבקשה נחשבת כשל, ושום חלון אינו נשאר תקוע
    var res = await Promise.race([fetch(_gateUrl(), {
      method: 'POST',
      keepalive: !!keep,
      headers: Object.assign({ apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }, a.headers || {}),
      body: JSON.stringify(Object.assign({ app: self.APP.id }, a.body || {}, body))
    }), new Promise(function (_, no) { setTimeout(function () { no(new Error('timeout')); }, 20000); })]);
    j = await res.json();
  } catch (e) { j = null; }
  return j || { error: 'net' };
}

function _b64ToBytes(s) {
  var p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'));
  var o = new Uint8Array(b.length);
  for (var i = 0; i < b.length; i++) o[i] = b.charCodeAt(i);
  return o;
}

// ask — מותר לשאול את המשתמש על ההרשאה (רק מלחיצה שלו); בלי — רק אם כבר ניתנה
// מחזיר { kind, push } או 'denied' או null
async function _token(ask) {
  if (_shell()) {
    var r = await _shellAsk(ask ? 'enable' : 'token');
    lsSet(_k('blocked'), r && r.perm === 'denied' ? '1' : '0');
    if (r && r.token) return { kind: 'fcm', push: String(r.token) };
    return (r && r.perm === 'denied') ? 'denied' : null;
  }
  if (!pushSupported()) return null;
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') {
    if (!ask) return null;
    var p = await Notification.requestPermission();
    // החלון של הדפדפן נסגר בלי בחירה — לא חסימה, ואפשר לבקש שוב
    if (p !== 'granted') return p === 'denied' ? 'denied' : 'dismissed';
  }
  var reg = await navigator.serviceWorker.ready;
  var sub = await reg.pushManager.getSubscription();
  // המפתח הציבורי — מהשרת בכל רישום, ובלי רשת — מה שבמכשיר. מינוי שנוצר במפתח אחר (למשל לפני העברת הפרויקט)
  // נדחה בשרת ההתראות לעולם (403 VAPID), ולכן מוחלף במינוי חדש במפתח של השרת
  var v = await _post({ action: 'vapid' }), key = v && v.key ? v.key : lsGet(_k('vapid'));
  if (v && v.key) lsSet(_k('vapid'), v.key);
  if (sub && key && !_sameKey(sub, key)) { try { await sub.unsubscribe(); } catch (e) { /* */ } sub = null; }
  if (!sub) {
    if (!key) { var er = new Error('לא התקבל מפתח מהשרת'); er.name = 'שרת'; throw er; }
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: _b64ToBytes(key) });
  }
  return { kind: 'web', push: JSON.stringify(sub) };
}
// המינוי נוצר במפתח הזה? (מינוי בלי מפתח ידוע — נחשב תואם)
function _sameKey(sub, key) {
  var a = sub.options && sub.options.applicationServerKey;
  if (!a) return true;
  a = new Uint8Array(a);
  var b = _b64ToBytes(key);
  if (a.length !== b.length) return false;
  for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// 'ok' · 'denied' (ההרשאה נחסמה במכשיר) · 'dismissed' (חלון הדפדפן נסגר בלי בחירה) · 'unsupported' ·
// 'device' (הרישום במכשיר נכשל — והשגיאה עצמה ב-_lastErr, בקונסולה) · 'fail' (השרת לא אישר את הרישום)
var _lastErr = '';
async function pushEnable() {
  if (!pushSupported()) return 'unsupported';
  var t;
  _lastErr = '';
  try { t = await _token(true); } catch (e) { console.warn('[push] token', e); _lastErr = String((e && (e.name + ': ' + e.message)) || e); t = null; }
  if (t === 'denied' || t === 'dismissed') return t;
  if (!t) return 'device';
  var r = await _post({ action: 'reg', device: pushDevice(), kind: t.kind, push: t.push });
  _srvSet(!!(r && r.ok));
  if (!r || !r.ok) return 'fail';
  lsSet(_k('on'), '1');
  return 'ok';
}
async function pushDisable() {
  lsSet(_k('on'), '0');
  _srvSet(false);
  try { await _post({ action: 'unreg', device: pushDevice() }); } catch (e) { /* */ }
  if (!_shell() && pushSupported()) {
    try { var reg = await navigator.serviceWorker.ready; var s = await reg.pushManager.getSubscription(); if (s) await s.unsubscribe(); }
    catch (e) { /* */ }
  }
  return 'ok';
}
// ההתראה מגיעה למכשירי המשתמש המחובר בלבד — בלי תלות בסימון «מקבל התראות»
async function pushTest() {
  var r = await _post({ action: 'test' });
  return r && r.push ? r.push : null;
}
// שם המכשיר להתראת הכניסה — אפליקציה מותקנת או הדפדפן ומערכת ההפעלה
function _devName() {
  var u = navigator.userAgent || '';
  var os = /Android/.test(u) ? 'אנדרואיד' : /iPhone|iPad/.test(u) ? 'אייפון' : /Windows/.test(u) ? 'Windows' : /Mac OS/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : '';
  if (_shell()) return 'האפליקציה המותקנת' + (os ? ' · ' + os : '');
  var br = /Edg\//.test(u) ? 'Edge' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : 'דפדפן';
  return br + (os ? ' · ' + os : '');
}
// הכניסה נרשמת בשער (seen) — כניסה ראשונה של חשבון, או חשבון מוכר במכשיר חדש: התראה ומייל לבעלים
// ומדידת השימוש מתחילה — אחרי כניסה מוצלחת בלבד
async function pushSeen() {
  usageStart();
  try { await _post({ action: 'seen', device: pushDevice(), devname: _devName() }); } catch (e) { /* */ }
}
// אחרי כל כניסה — הכניסה נרשמת, ואסימון שהתחלף נרשם מחדש בשקט, על שם המשתמש שנכנס; בלי שאלה למשתמש
// רישום שלא עבר (אין סשן עדיין, אין רשת) — ננסה שוב כל דקה, עד עשר פעמים, וגם כשהרשת חוזרת
var _retryN = 0, _retryT = null;
function _retryLater() {
  if (_retryT || _retryN >= 10) return;
  _retryN++;
  _retryT = setTimeout(function () { _retryT = null; pushRefresh(true); }, 60000);
}
// ההתראות קבועות: מכשיר שההרשאה בו כבר ניתנה נרשם מעצמו בכל כניסה, על שם מי שנכנס — בלי לחיצה ובלי תלות במה שהמכשיר זוכר;
// רק «כיבוי ההתראות» במכשיר (on = '0') עוצר את הרישום בו. מכשיר שעוד לא נתן הרשאה — מקבל את ההזמנה בכל כניסה
async function pushRefresh(again) {
  if (!again) { _retryN = 0; pushSeen(); }
  if (lsGet(_k('on')) === '0') return false;
  var ok = false;
  try {
    var t = await _token(false);
    if (t === 'denied') { _srvSet(false); return false; }
    if (!t) return false;
    var r = await _post({ action: 'reg', device: pushDevice(), kind: t.kind, push: t.push });
    ok = !!(r && r.ok);
    if (ok) lsSet(_k('on'), '1');
  } catch (e) { ok = false; }
  _srvSet(ok);
  if (!ok) _retryLater();
  return ok;
}
self.addEventListener('online', function () { if (pushIsOn() && !pushOnServer()) pushRefresh(true); });
// מה שבשרת על המכשיר הזה — בכל פתיחה של החלון «התראות»; לא רשום — רישום מחדש מיד
async function pushVerify() {
  var r = await _post({ action: 'state', device: pushDevice() });
  if (!r || typeof r.on !== 'boolean') return pushOnServer();
  _srvSet(r.on);
  if (!r.on && pushIsOn()) return pushRefresh(true);
  return r.on;
}
// ביציאה — מדידת השימוש נסגרת, והמכשיר יורד מהרשימה: משתמש אחר שנכנס בו אינו מקבל את ההתראות של הקודם
async function pushSignOut() {
  await usageStop();
  if (!pushIsOn()) return;
  try { await _post({ action: 'unreg', device: pushDevice() }); } catch (e) { /* */ }
}
// מי הפעיל התראות — מספר המכשירים לכל משתמש; למנהל בלבד ({} כשאין)
async function pushDevices() {
  try { var r = await _post({ action: 'devices' }); return (r && r.devices) || {}; } catch (e) { return {}; }
}
// הגדרות ההתראות של המכשיר — במעטפת המסך של האפליקציה בהגדרות הטלפון; בדפדפן אין דרך לפתוח, ומוצג הסבר
function pushOpenSettings() {
  if (_shell()) { _shellAsk('settings'); return true; }
  return false;
}

// הפעמון — מלא: הפעיל במכשיר אחד לפחות (ולידו המספר, כשיש יותר); ריק: עוד לא הפעיל; בלי סימון (בהנהלה) — מקום ריק, כדי שהעמודה לא תזוז
function bellHTML(notify, devices) {
  if (!notify) return '<span class="ga-bell is-none"></span>';
  var n = devices || 0;
  return '<span class="ga-bell' + (n ? ' is-on' : '') + '" title="' + (n ? 'התראות פועלות · ' + n + ' מכשירים' : 'עוד לא הפעיל התראות במכשיר') + '">' +
    shellIcon('bell') + (n > 1 ? '<i>' + n + '</i>' : '') + '</span>';
}

// סיכום המשתמשים — בראש הרשימה, למנהל: הפעילים בסך הכל, וכמה בכל תפקיד; ומושבתים — רק כשיש.
// labels — [תפקיד, השם ברבים], בסדר התצוגה
function usersSumHTML(rows, labels) {
  var on = rows.filter(function (u) { return u.active; }), off = rows.length - on.length;
  var cells = [['פעילים', on.length, ' is-all']].concat(labels.map(function (l) {
    return [l[1], on.filter(function (u) { return u.role === l[0]; }).length, ''];
  }));
  if (off) cells.push(['מושבתים', off, ' is-off']);
  return '<div class="ga-sum">' + cells.map(function (x) { return '<span class="ga-sum-c' + x[2] + '"><b>' + x[1] + '</b><small>' + esc(x[0]) + '</small></span>'; }).join('') + '</div>';
}

// ── החלון «התראות» ──
var MSG_PUSH = {
  ok: 'ההתראות הופעלו במכשיר הזה', off: 'ההתראות כובו במכשיר הזה',
  denied: 'ההתראות חסומות בהגדרות המכשיר', unsupported: 'המכשיר או הדפדפן אינם תומכים בהתראות',
  fail: 'ההפעלה נכשלה — בדקו את החיבור ונסו שוב',
  dismissed: 'לא נבחר «אפשר» בחלון של הדפדפן — לחצו שוב «הפעלת ההתראות» ובחרו «אפשר»',
  device: 'הדפדפן לא הצליח להירשם להתראות', test: 'נשלחה התראת בדיקה', testNone: 'לא נמצא מכשיר רשום — הפעילו שוב את ההתראות',
  testKey: 'המכשיר רשום, אבל השליחה לטלפונים עוד לא הוגדרה בשרת'
};
function _ic(n) { return shellIcon(n); }
// המצב — שבב בכותרת; והפעולות — שורות כמו בכרטיס החשבון (אייקון בעיגול · שם · חץ), בלי כפתורים בתחתית
function _row(act, ic, label, cls) {
  return '<button type="button" class="ga-row' + (cls ? ' ' + cls : '') + '" data-act="' + act + '">' +
    '<span class="ga-ri">' + _ic(ic) + '</span><span class="ga-rl">' + esc(label) + '</span><span class="ga-chev" aria-hidden="true"></span></button>';
}
function _stateHTML() {
  var on = pushIsOn(), sup = pushSupported(), blocked = pushBlocked(), srv = pushOnServer();
  var state = !sup ? 'לא נתמך' : blocked ? 'חסומות' : !on ? 'כבויות' : srv ? 'פועלות' : 'לא רשום בשרת';
  return '<span id="push-st-l" class="push-st-l' + (on && srv && !blocked ? ' is-on' : (blocked || (on && !srv)) ? ' is-bad' : '') + '">' + esc(state) + '</span>';
}
function _bodyHTML() {
  var on = pushIsOn(), sup = pushSupported(), blocked = pushBlocked(), me = _me();
  if (!sup) return '<div class="push-st"><p>המכשיר או הדפדפן אינם תומכים בהתראות.</p></div>';
  if (blocked) return '<div class="push-st"><p class="push-fix">' + (_shell()
      ? 'ההתראות חסומות בהגדרות המכשיר. כדי לבטל את החסימה — פותחים את הגדרות ההתראות ומפעילים את ההתראות של האפליקציה.'
      : 'ההתראות חסומות בדפדפן. כדי לבטל את החסימה — לוחצים על סמל המנעול שליד הכתובת, ומאפשרים «התראות».') + '</p>' +
    (_shell() ? '<div class="ga-rows">' + _row('push-settings', 'power', 'פתיחת הגדרות ההתראות', 'is-pri') + '</div>' : '') + '</div>';
  // בהנהלה — רק מי שסומן «מקבל התראות» מקבל; ההסבר — רק למי שלא סומן
  var why = (me && me.notify === false) ? '<p>לא סומנת «מקבל התראות» — המכשיר יירשם, וההתראות יגיעו כשהמנהל יסמן אותך.</p>' : '';
  var lost = on && !pushOnServer() ? '<p class="push-fix">המכשיר הזה אינו רשום בשרת, ולכן ההתראות לא מגיעות אליו. הרישום חוזר מעצמו כשיש חיבור; אפשר גם להפעיל מחדש עכשיו.</p>' : '';
  return '<div class="push-st">' + why + lost + '<div class="ga-rows">' + (on
    ? (pushOnServer() ? '' : _row('push-on', 'power', 'הפעלה מחדש', 'is-pri')) + _row('push-test', 'bell', 'שליחת התראת בדיקה') + _row('push-off', 'power', 'כיבוי ההתראות', 'is-out')
    : _row('push-on', 'power', 'הפעלת ההתראות', 'is-pri')) + '</div></div>';
}
function pushModal(checked) {
  openModal('התראות', _bodyHTML(), '', _ic('bell'));
  var t = document.getElementById('modal-title');
  if (t) t.insertAdjacentHTML('beforeend', _stateHTML());
  // המצב בשרת — נבדק ברקע, והחלון מתעדכן כשהתשובה שונה ממה שהוצג
  if (checked || !pushIsOn()) return;
  var was = pushOnServer();
  pushVerify().then(function (now) { if (!!now !== was && document.getElementById('push-st-l')) pushModal(true); });
}
async function _act(kind) {
  if (kind === 'test') {
    var r = await pushTest();
    toast(r && (r.ok || 0) > 0 ? MSG_PUSH.test : r && r.nokey ? MSG_PUSH.testKey : MSG_PUSH.testNone, null, r && r.ok ? 'good' : 'warn');
    return;
  }
  if (kind === 'off') { await pushDisable(); toast(MSG_PUSH.off, null, 'good'); closeModal(); return; }
  var res = await pushEnable();
  _promptHide();
  // כשל ברישום במכשיר — עם השגיאה של הדפדפן, כדי שאפשר יהיה לאבחן מצילום מסך
  // השגיאה הגולמית של הדפדפן נשמרת בקונסולה (_lastErr) ואינה מוצגת — רק חסימה בהגדרות נאמרת במסך, כי היא פעולה של המשתמש.
  toast((res === 'device' && /NotAllowed/.test(_lastErr) ? MSG_PUSH.denied : (MSG_PUSH[res] || MSG_PUSH.fail)), null, res === 'ok' ? 'good' : 'warn');
  pushModal();
}

// ── הכרטיס שמזמין להפעיל — בכל כניסה, למי שסומן והמכשיר שלו אינו רשום בשרת; «לא עכשיו» — עד הכניסה הבאה, ו«כיבוי» במכשיר — לצמיתות ──
var _laterNow = false;
function _promptHide() { var el = document.getElementById('push-prompt'); if (el) el.remove(); }
function pushPrompt() {
  var me = _me();
  if (!me || me.notify === false || !pushSupported() || (pushIsOn() && pushOnServer()) || lsGet(_k('on')) === '0' || pushBlocked() || _laterNow) return false;
  if (document.getElementById('push-prompt')) return true;
  var el = document.createElement('div');
  el.id = 'push-prompt';
  // הצעה לפעולה — באותה צורה כמו באנר העדכון: אייקון · הנוסח · כפתור הפעולה · ✕ («לא עכשיו», שאינו חוזר)
  el.className = 'offer show push-prompt';
  el.setAttribute('role', 'dialog');
  el.innerHTML = '<div class="in"><span class="upd-ic">' + _ic('bell') + '</span><span>להפעיל התראות מהאפליקציה במכשיר הזה?</span>' +
    '<button data-act="push-on">הפעלה</button>' +
    '<button class="x" data-act="push-later" aria-label="לא עכשיו">' + _ic('close') + '</button></div>';
  document.body.appendChild(el);
  return true;
}

// מפת הפעולות — האפליקציה פורשת אותה לתוך DOM_ACTIONS שלה
var PUSH_ACTIONS = {
  'push-open': function () { pushModal(); },
  'push-on': function () { lsSet(_k('asked'), '1'); return _act('on'); },
  'push-off': function () { return _act('off'); },
  'push-test': function () { return _act('test'); },
  'push-settings': function () { pushOpenSettings(); },
  'push-later': function () { _laterNow = true; _promptHide(); }
};

export { _post as gatePost, _me as pushUser, PUSH_ACTIONS, bellHTML, pushBlocked, pushDevice, pushDevices, pushDisable, pushEnable, pushIsOn, pushModal, pushOnServer, pushOpenSettings,
         pushPrompt, pushRefresh, pushSignOut, pushSupported, pushTest, pushVerify, usersSumHTML };

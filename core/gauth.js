// core/gauth.js — כניסה עם חשבון Google (Supabase Auth), רשימת המשתמשים המורשים, וניתוק אחרי 30 יום בלי שימוש
// מי שנכנס — לפי הטבלה <prefix>users של האפליקציה (login = כתובת המייל, active); מי שאינו בה — נחסם, נרשם בשער ומתריעים לבעלים.
// במעטפת — כניסה מקורית (הגשר AndroidGoogle, Credential Manager) ואסימון זהות ל-signInWithIdToken: Google חוסמת כניסה בתוך WebView;
// בדפדפן — הכפתור של Google בדף, בלי הפניה וחזרה. הסשן — במפתח של האפליקציה, ולא משותף עם אפליקציה אחרת באותו מקור.
// הכניסה חובה רק כשהתצורה אומרת (APP.auth.required); בלעדיה — האפליקציה פתוחה כמו תמיד, והמודול אינו עושה דבר.
// הלקוח — app.GAUTH_CFG.sb(); האייקונים — מהסט של האפליקציה (shellIcon).

import { MSG_PULL_STALE, app, fnUrl } from './util.js';
import { lsGet, lsSet, lsRemove, lsSpace } from './storage.js';
import { appVersionHTML, closeModal, esc, openModal, toast } from './ui.js';
import { shellIcon } from './icons.js';
import { PUSH_ACTIONS, bellHTML, pushDevices, pushPrompt, pushRefresh, pushSignOut } from './push.js';
import { usageHeaders } from './usage.js';

var AUTH_IDLE_MS = 30 * 864e5;          // ניתוק אחרי 30 יום בלי שימוש — בתוכנית החינמית אין זמן קצוב לסשן בשרת
var AUTH_TOUCH_MS = 60 * 60 * 1000;     // חותמת השימוש נכתבת לכל היותר פעם בשעה
var MSG_NOT_LISTED = 'הכתובת {1} עדיין לא נרשמה באפליקציה.';
// מי שאינו ברשימה — פנייה לבעלים בוואטסאפ, בהודעה מוכנה ובה הכתובת שבה ניסה להיכנס; שם האפליקציה — GAUTH_CFG.title גובר, כששתיים נושאות אותו שם
var OWNER_WA = '972512953770';
var MSG_ASK_SUB = 'לקבלת גישה אפשר לפנות למנהל בוואטסאפ. ההודעה כבר מוכנה, ובה כתובת המייל שלכם.';
var MSG_ASK_BTN = 'בקשת גישה בוואטסאפ';
var MSG_ASK_TEXT = 'שלום, אשמח לקבל גישה לאפליקציה «{1}».\nכתובת המייל שלי: {2}\nהשם שלי: ';
var MSG_SESSION_RENEW = 'החיבור פג — יש להיכנס שוב.';
var MSG_SIGNIN_FAIL = 'הכניסה לא הושלמה — נסו שוב';
var MSG_GSI_FAIL = 'הכניסה עם Google לא נטענה — רעננו את הדף ונסו שוב';
var MSG_ROW_NET = 'אין תשובה מהשרת — נסו שוב';
var ROW_TRIES = 3, ROW_WAIT_MS = 1200;
var MSG_NEEDS_NET = 'הכניסה הראשונה דורשת חיבור לרשת';

function _app() { return self.APP || {}; }
function _k(n) { return 'gauth_' + n + '_' + _app().id; }
// המפתחות נרשמים במרשם — מפתח שאינו במרשם נמחק בכל עלייה
var GAUTH_KEYS = ['user', 'seen', 'users'];
lsSpace({ keys: function () { return GAUTH_KEYS.map(_k); }, owns: function (k) { return GAUTH_KEYS.map(_k).indexOf(k) >= 0; } });
function _ic(n) { return shellIcon(n); }
function _sb() { return app.GAUTH_CFG && app.GAUTH_CFG.sb ? app.GAUTH_CFG.sb() : null; }
function gauthRequired() { var a = _app().auth; return !!(a && a.required === true); }
function _usersTable() { return _app().prefix + 'users'; }
function _gateUrl() { return fnUrl('sh-gate'); }

// אפשרויות הלקוח — הסשן במפתח של האפליקציה; אין הפניה ל-Google, ולכן אין מה לקלוט מהכתובת · וסוג המכשיר בכל בקשה (usageHeaders)
function gauthClientOpts() {
  return { auth: { storageKey: 'sb-auth-' + _app().id, persistSession: true, autoRefreshToken: true,
                   detectSessionInUrl: false },
           global: { headers: usageHeaders() } };
}

// ── המשתמש המחובר — השורה מהטבלה, ועותק במכשיר לעלייה בלי רשת ──
var _user = null;
function gauthUser() { return _user; }
function gauthIsAdmin() { return !!_user && _user.role === 'admin'; }
// כאן יורד גם עותק הרשימה — ביציאה, וכשהמשתמש אינו מנהל
function _cache(u) { if (!u || u.role !== 'admin') _usersDrop(); if (u) lsSet(_k('user'), JSON.stringify(u)); else lsRemove(_k('user')); }
function _cached() { try { return JSON.parse(lsGet(_k('user')) || 'null'); } catch (e) { return null; } }

// ── 30 יום בלי שימוש ──
var _touched = 0;
function _touch() {
  var now = Date.now();
  if (now - _touched < AUTH_TOUCH_MS) return;
  _touched = now;
  lsSet(_k('seen'), String(now));
}
function _idleExpired() {
  var t = Number(lsGet(_k('seen')) || 0);
  return t > 0 && Date.now() - t > AUTH_IDLE_MS;
}
var _wired = false;
function _wireTouch() {
  if (_wired) return;
  _wired = true;
  ['click', 'keydown', 'touchstart'].forEach(function (ev) { document.addEventListener(ev, _touch, { passive: true }); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) _touch(); });
}

// ── מסך הכניסה ──
// סמל Google הרשמי בכפתור הכניסה — כך דורשות הנחיות הכפתור של Google
var G_LOGO = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.3 5.7c4.3-3.9 7-9.8 7-17z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.6 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.3-5.7c-2 1.4-4.7 2.3-8.6 2.3-6.3 0-11.6-4.2-13.5-10l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>';
// סמל וואטסאפ הרשמי (whatsapp.com, ערכת המותג), בצבע אחד
var W_LOGO = '<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(1.6 1.6) scale(.0578)" fill="currentColor" stroke="none"><path fill-rule="evenodd" d="M307.546 52.5655C273.709 18.685 228.706 0.0171895 180.756 0C81.951 0 1.53846 80.404 1.50408 179.235C1.48689 210.829 9.74646 241.667 25.4319 268.844L0 361.736L95.0236 336.811C121.203 351.096 150.683 358.616 180.679 358.625H180.756C279.544 358.625 359.966 278.212 360 179.381C360.017 131.483 341.392 86.4547 307.546 52.5741V52.5655ZM180.756 328.354H180.696C153.966 328.346 127.744 321.16 104.865 307.589L99.4242 304.358L43.034 319.149L58.0834 264.168L54.5423 258.53C39.6304 234.809 31.749 207.391 31.7662 179.244C31.8006 97.1036 98.6334 30.2707 180.817 30.2707C220.61 30.2879 258.015 45.8015 286.145 73.9665C314.276 102.123 329.755 139.562 329.738 179.364C329.703 261.513 262.871 328.346 180.756 328.346V328.354ZM262.475 216.777C257.997 214.534 235.978 203.704 231.869 202.209C227.761 200.713 224.779 199.966 221.796 204.452C218.814 208.939 210.228 219.029 207.615 222.011C205.002 225.002 202.389 225.372 197.911 223.128C193.434 220.885 179.003 216.158 161.891 200.902C148.578 189.024 139.587 174.362 136.975 169.875C134.362 165.389 136.7 162.965 138.934 160.739C140.945 158.728 143.412 155.505 145.655 152.892C147.899 150.279 148.638 148.406 150.133 145.423C151.629 142.432 150.881 139.82 149.764 137.576C148.646 135.333 139.691 113.287 135.952 104.323C132.316 95.5909 128.621 96.777 125.879 96.6309C123.266 96.5019 120.284 96.4762 117.293 96.4762C114.302 96.4762 109.454 97.5935 105.346 102.08C101.238 106.566 89.6691 117.404 89.6691 139.441C89.6691 161.478 105.716 182.785 107.959 185.776C110.202 188.767 139.544 234.001 184.469 253.408C195.153 258.023 203.498 260.782 210.004 262.845C220.731 266.257 230.494 265.776 238.212 264.624C246.816 263.335 264.71 253.786 268.44 243.326C272.17 232.866 272.17 223.893 271.053 222.028C269.936 220.163 266.945 219.037 262.467 216.794L262.475 216.777Z"/></g></svg>';
function _screen(show) {
  var el = document.getElementById('ga-screen');
  if (!show) { if (el) el.classList.add('ga-hidden'); return null; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'ga-screen';
    el.className = 'ga-screen'; // העיצוב במחלקה — אין מזהה בבורר
    el.innerHTML = '<div class="ga-box">' +
      '<svg class="ga-ico" viewBox="60 60 168 168" aria-hidden="true"><use href="#app-splash" width="288" height="288"/></svg>' +
      '<div class="ga-name">' + esc(_app().name || '') + '</div>' +
      '<div class="ga-sub">כניסה בחשבון Google שהמנהל אישר</div>' +
      '<div class="ga-gsi" id="ga-gsi"></div>' +
      '<button type="button" class="ga-btn" id="ga-go">' + G_LOGO + '<span>כניסה עם Google</span></button>' +
      '<div class="ga-err" id="ga-err" role="alert"></div><div class="ga-ask" id="ga-ask" hidden></div></div>';
    document.body.appendChild(el);
  }
  el.classList.remove('ga-hidden', 'is-busy');
  return el;
}
// כניסה באמצע — עד שהמסך יורד או חוזר לכפתור: גרסה חדשה שמשתלטת אינה מרעננת את הדף (swBusy), אחרת התשובה של Google הולכת לאיבוד ונכנסים פעמיים
function _busy(on) { var el = document.getElementById('ga-screen'); if (el) el.classList.toggle('is-busy', !!on); }
function _err(msg) { var e = document.getElementById('ga-err'); if (e) e.textContent = msg || ''; _ask(''); }
function _ask(email) {
  var e = document.getElementById('ga-ask');
  if (!e) return;
  e.hidden = !email;
  e.innerHTML = !email ? '' : '<p>' + esc(MSG_ASK_SUB) + '</p><a class="ga-wa" target="_blank" rel="noopener" href="https://wa.me/' + OWNER_WA + '?text=' +
    encodeURIComponent(MSG_ASK_TEXT.replace('{1}', (app.GAUTH_CFG && app.GAUTH_CFG.title) || _app().name || '').replace('{2}', email)) + '">' + W_LOGO + '<span>' + esc(MSG_ASK_BTN) + '</span></a>';
}

// ── הכניסה עצמה ──
function _native() { return !!(self.AndroidGoogle && typeof self.AndroidGoogle.postMessage === 'function'); }
function _nativeIdToken() {
  return new Promise(function (resolve) {
    var t = setTimeout(function () { resolve(null); }, 120000);
    self.AndroidGoogle.onmessage = function (e) {
      clearTimeout(t);
      try { resolve(JSON.parse(e.data)); } catch (x) { resolve(null); }
    };
    self.AndroidGoogle.postMessage(JSON.stringify({ op: 'signin' }));
  });
}
async function _signIn(sb) {
  if (!navigator.onLine) { _err(MSG_NEEDS_NET); return false; }
  if (_native()) {
    var r = await _nativeIdToken();
    if (!r || !r.token) { _err(r && r.cancel ? '' : MSG_SIGNIN_FAIL); return false; }
    var res = await sb.auth.signInWithIdToken({ provider: 'google', token: r.token });
    if (res.error) { console.warn('[gauth] idToken', res.error); _err(MSG_SIGNIN_FAIL); return false; }
    return true;
  }
  // בדפדפן, כשכפתור Google לא נטען — אין הפניה ל-Google: הלקוח של כל אפליקציה הוא בפרויקט משלה, ובשרת יש מקום
  // ללקוח הפניה אחד בלבד, שהיה מציג את שם האפליקציה הלא נכונה. נסיון נוסף לטעון את הכפתור.
  _err(MSG_GSI_FAIL);
  return false;
}

// ── בדפדפן — כפתור Google עצמו (Google Identity Services): חלון הבחירה של Google נפתח מעל הדף, בשם האפליקציה
// ולא בכתובת השרת, והאסימון שחוזר נכנס ל-Supabase (signInWithIdToken) — כמו במעטפת. בלי הספרייה — הכפתור שלנו והודעה.
var GSI_SRC = 'https://accounts.google.com/gsi/client';
var _gsiP = null;
function _gsiLoad() {
  if (self.google && self.google.accounts && self.google.accounts.id) return Promise.resolve(true);
  if (_gsiP) return _gsiP;
  _gsiP = new Promise(function (resolve) {
    var sc = document.createElement('script');
    sc.src = GSI_SRC; sc.async = true;
    sc.onload = function () { resolve(!!(self.google && self.google.accounts && self.google.accounts.id)); };
    sc.onerror = function () { _gsiP = null; resolve(false); };
    document.head.appendChild(sc);
    setTimeout(function () { resolve(false); }, 8000);
  });
  return _gsiP;
}
function _clientId() { return ((_app().android || {}).google) || ''; }
// מצייר את כפתור Google במקום הכפתור שלנו; done — נקרא כשהכניסה הצליחה
async function _gsiButton(sb, done) {
  if (_native() || !_clientId() || !(await _gsiLoad())) return false;
  var host = document.getElementById('ga-gsi'), mine = document.getElementById('ga-go');
  if (!host) return false;
  self.google.accounts.id.initialize({
    client_id: _clientId(), ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true,
    callback: async function (resp) {
      _err(''); _busy(true);
      var res = await sb.auth.signInWithIdToken({ provider: 'google', token: resp.credential });
      if (res.error) { console.warn('[gauth] gsi', res.error); _busy(false); _err(MSG_SIGNIN_FAIL); return; }
      done();
    }
  });
  host.innerHTML = '';
  self.google.accounts.id.renderButton(host, { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with',
    locale: 'he', width: Math.min(312, host.clientWidth || 312), logo_alignment: 'center' });
  if (mine) mine.style.display = 'none'; // כפתור אחד — של Google, עם החשבון שכבר מחובר במכשיר
  return true;
}

// השורה של המשתמש — המסד מחזיר אותה רק למי שברשימה ופעיל; בלעדיה — חסימה: השער רושם, מתריע ומנתק בשרת
async function _row(sb, email) {
  var r = await sb.from(_usersTable()).select('client_id,login,full_name,role,active,notify').eq('login', email).maybeSingle();
  // אסימון שהמסד אינו מכיר (מפתחות החתימה של הפרויקט הוחלפו) — אינו תקלת רשת: מחדשים את הסשן, ובלי הצלחה — כניסה מחדש
  if (r.error && (r.status === 401 || /jwt/i.test(String(r.error.message || '') + String(r.error.code || '')))) return { jwt: true };
  if (r.error) return { net: true };
  return { row: r.data && r.data.active ? r.data : null };
}
async function _blocked(session) {
  try {
    var k = _app().supabase.key;
    await fetch(_gateUrl(), { method: 'POST',
      headers: { apikey: k, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'blocked', app: _app().id }) });
  } catch (e) { /* */ }
}
async function _verifyLater(sb, s, email) {
  if (!navigator.onLine) return;
  try {
    var got = await _row(sb, email);
    if (got.jwt) {
      var ok = false;
      try { ok = !(await sb.auth.refreshSession()).error; } catch (e) { ok = false; }
      if (ok) got = await _row(sb, email);
      if (got.jwt) { console.warn('[gauth] session rejected — sign in again'); await gauthSignOut(true); location.reload(); return; }
    }
    if (got.net) return;
    if (got.row) { _user = got.row; _cache(_user); lsSet(_k('seen'), String(Date.now())); return; }
    await _blocked(s);
    await gauthSignOut(true);
    location.reload();
  } catch (e) { /* רשת — נשארים בעותק */ }
}
function _ready() {
  _screen(false);
  setTimeout(function () { pushRefresh().then(function () { pushPrompt(); }); }, 3000);
  return _user;
}

// הסשן השמור, בקריאה ישירה מהאחסון ובלי רשת — getSession ממתינה לחידוש האסימון כשפג (שעה בלי שימוש),
// וזה היה מעכב את המסך בשנייה ויותר, וברשת איטית בכמה שניות.
function _storedEmail() {
  try {
    var o = JSON.parse(localStorage.getItem('sb-auth-' + _app().id) || 'null');
    var u = o && (o.user || (o.currentSession && o.currentSession.user));
    return u && u.email ? String(u.email).toLowerCase() : '';
  } catch (e) { return ''; }
}
// ברקע, אחרי שהמסך עלה מהעותק: הסשן (וחידוש האסימון) והבדיקה מול הרשימה; סשן שנדחה בשרת — יציאה, ותקלת רשת — נשארים
async function _sessionLater(sb, email) {
  var r = null;
  try { r = await sb.auth.getSession(); } catch (e) { return; }
  var s = r && r.data && r.data.session;
  if (s && s.user) { _verifyLater(sb, s, email); return; }
  var err = r && r.error;
  if (err && (err.status === 0 || /fetch|network/i.test(String(err.name) + ' ' + String(err.message)))) return;
  if (!navigator.onLine) return;
  await gauthSignOut(true);
  location.reload();
}

// השער של העלייה — נפתר כשיש משתמש מורשה (או מיד, כשהכניסה אינה חובה). מסך הכניסה נשאר עד אז.
async function gauthGate() {
  if (!gauthRequired()) return null;
  var sb = _sb();
  _wireTouch();
  if (_idleExpired()) await gauthSignOut(true);
  // העותק שבמכשיר והסשן השמור של אותה כתובת — המסך עולה מיד, בלי להמתין לרשת; וחזרה מ-Google (?code=) — במסלול הרגיל
  var c0 = _cached(), se = _storedEmail();
  if (c0 && se && c0.login === se && !/[?&]code=/.test(location.search)) {
    _user = c0; _touch(); _sessionLater(sb, se); return _ready();
  }
  var renewed = false;
  for (;;) {
    var s = null;
    try { s = (await sb.auth.getSession()).data.session; } catch (e) { s = null; }
    if (s && s.user) {
      var email = String(s.user.email || '').toLowerCase();
      var c = _cached();
      // העותק שבמכשיר, כשהוא של אותה כתובת — המסך עולה ממנו מיד, גם ברשת: הבדיקה מול הרשימה רצה ברקע,
      // ומי שהוסר מהרשימה, או שהסשן שלו נדחה, יוצא אל מסך הכניסה כשהתשובה מגיעה
      if (c && c.login === email) { _user = c; _touch(); _verifyLater(sb, s, email); return _ready(); }
      var got = await _row(sb, email);
      // הכניסה הצליחה והבדיקה ברשימה לא נענתה — מנסים שוב, ולא מחזירים למסך הכניסה
      for (var n = 0; got.net && n < ROW_TRIES; n++) { await new Promise(function (r) { setTimeout(r, ROW_WAIT_MS); }); got = await _row(sb, email); }
      if (got.jwt) {
        var ok = false;
        if (!renewed) { renewed = true; try { ok = !(await sb.auth.refreshSession()).error; } catch (e) { ok = false; } }
        if (ok) continue;
        console.warn('[gauth] session rejected — sign in again');
        await gauthSignOut(true);
        _screen(true);
        _err(MSG_SESSION_RENEW);
      }
      if (got.net && c && c.login === email) { _user = c; _touch(); return _ready(); }
      if (got.row) { _user = got.row; _cache(_user); lsSet(_k('seen'), String(Date.now())); return _ready(); }
      if (!got.net && !got.jwt) {
        await _blocked(s);
        await gauthSignOut(true);
        _screen(true);
        _err(MSG_NOT_LISTED.replace('{1}', email));
        _ask(email);
      }
    }
    _screen(true);
    if (s && got && got.net) _err(MSG_ROW_NET);
    await new Promise(function (resolve) {
      // בדפדפן — הכפתור של Google בלבד: עד שהספרייה נטענת — ספינר, ולא הכפתור שלנו. הכפתור שלנו — רק כשהספרייה לא נטענה.
      var b = document.getElementById('ga-go'), host = document.getElementById('ga-gsi');
      if (!_native() && _clientId()) {
        b.style.display = 'none';
        if (host && !host.firstChild) host.innerHTML = '<span class="busy-spin" role="status" aria-label="טוען"></span>';
      }
      _gsiButton(sb, resolve).then(function (ok) {
        if (ok) return;
        if (host && host.querySelector('.busy-spin')) host.innerHTML = '';
        b.style.display = '';
      });
      b.onclick = async function () {
        b.disabled = true; _err(''); _busy(true);
        var ok = false;
        try { ok = await _signIn(sb); } finally { b.disabled = false; if (!ok) _busy(false); }
        if (ok) resolve();
      };
    });
  }
}

// יציאה — המכשיר יורד מרשימת ההתראות, והסשן שלו יורד בשרת ובמכשיר — שלו בלבד (scope local): בלעדיו יורדים כל הסשנים
// של אותו חשבון, בכל המכשירים ובכל האפליקציות שבאותו פרויקט; quiet — בלי טעינה מחדש (הקורא מציג)
async function gauthSignOut(quiet) {
  var sb = _sb();
  await pushSignOut();
  _user = null; _cache(null); lsRemove(_k('seen'));
  try { await sb.auth.signOut({ scope: 'local' }); } catch (e) { /* */ }
  if (!quiet) location.reload();
}
// לשער ההתראות — אסימון הסשן
// זמן קצוב — בקשה שנתקעה (רשת, נעילת הסשן) אינה משאירה «טוען…» לנצח
function gauthTimed(p, ms) {
  return Promise.race([p, new Promise(function (_, no) { setTimeout(function () { no(new Error('timeout')); }, ms); })]);
}
async function gauthHeaders() {
  var s = null;
  try { s = (await gauthTimed(_sb().auth.getSession(), 8000)).data.session; } catch (e) { s = null; }
  return s ? { Authorization: 'Bearer ' + s.access_token } : {};
}

// ── הכרטיס «החשבון» — בתחתית מסך ההגדרות, אחיד בכל האפליקציות עם כניסה ──
// התוכן מהליבה, והמעטפת מהאפליקציה (GAUTH_CFG.card(title, inner)) — כך הכרטיס בצורת שאר הכרטיסים שלה
function _initials(n) {
  var w = String(n || '').trim().split(/\s+/).filter(Boolean);
  return w.length ? (w[0][0] + (w[1] ? w[1][0] : '')) : '?';
}
function _accountInner() {
  var nm = _user.full_name || _user.login;
  var row = function (act, ic, label, cls) {
    return '<button type="button" class="ga-row' + (cls ? ' ' + cls : '') + '" data-act="' + act + '">' +
      '<span class="ga-ri">' + _ic(ic) + '</span><span class="ga-rl">' + label + '</span><span class="ga-chev" aria-hidden="true"></span></button>';
  };
  return '<div class="ga-me"><span class="ga-av"><b class="lc">' + esc(_initials(nm)) + '</b></span>' +
      '<span class="ga-who"><b>' + esc(nm) + '</b><small>' + esc(_user.login) + '</small></span>' +
      '<span class="ga-role">' + esc(ROLE_LABELS[_user.role] || '') + '</span></div>' +
    '<div class="ga-rows">' +
      (gauthIsAdmin() ? row('ga-users', 'user', 'משתמשים') : '') +
      row('push-open', 'bell', 'התראות') +
      row('ga-signout', 'logout', 'יציאה', 'is-out') +
    '</div>';
}
function gauthCardHTML() {
  if (!gauthRequired() || !_user) return '';
  var wrap = app.GAUTH_CFG && app.GAUTH_CFG.card;
  return (wrap ? wrap('החשבון', _accountInner()) : '<div class="card ga-card">' + _accountInner() + '</div>') + appVersionHTML();
}

// אותו תוכן בחלון — לאפליקציה שאין בה מסך הגדרות
function gauthAccountOpen() {
  if (!_user) return;
  openModal('החשבון', '<div class="ga-card">' + _accountInner() + '</div>', '', _ic('user'));
}

// ── ניהול המשתמשים — מנהל בלבד, דרך השער (הטבלה נכתבת רק במפתח השירות) ──
var ROLE_LABELS_BASE = { admin: 'מנהל', junior: 'משתמש', manager: 'משתמש' };
// התפקידים — מנהל ומשתמש (GAUTH_CFG.roles · GAUTH_CFG.roleLabels גוברים)
function _roles() { var r = app.GAUTH_CFG && app.GAUTH_CFG.roles; return Array.isArray(r) && r.length ? r : ['admin', 'junior']; }
var ROLE_LABELS = new Proxy({}, { get: function (_, k) { var o = (app.GAUTH_CFG && app.GAUTH_CFG.roleLabels) || {}; return o[k] || ROLE_LABELS_BASE[k]; } });
var _rows = [], _devs = {};
// הרשימה והפעמונים — עותק במכשיר של מנהל בלבד: החלון נפתח ממנו מיד, ומתעדכן מהשרת
function _usersDrop() { _rows = []; _devs = {}; lsRemove(_k('users')); }
function _usersRead() {
  try { var o = JSON.parse(lsGet(_k('users')) || 'null'); if (o && Array.isArray(o.rows)) { _rows = o.rows; _devs = o.devs || {}; } } catch (e) { /* עותק פגום — מהשרת */ }
}
function _usersPut(rows, devs) {
  // המנהלים בראש, ואחריהם לפי א״ב — בכל האפליקציות אותו סדר
  _rows = rows.slice().sort(function (a, b) {
    return ((b.role === 'admin') - (a.role === 'admin')) || String(a.full_name || a.login).localeCompare(String(b.full_name || b.login), 'he');
  });
  _devs = devs;
  lsSet(_k('users'), JSON.stringify({ rows: _rows, devs: _devs }));
}
async function _gate(body) {
  var k = _app().supabase.key;
  var h = Object.assign({ apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }, await gauthHeaders());
  try {
    var r = await gauthTimed(fetch(_gateUrl(), { method: 'POST', headers: h, body: JSON.stringify(Object.assign({ app: _app().id }, body)) }), 20000);
    return await r.json();
  } catch (e) { console.warn('[gauth] gate', body.action, e); return { error: 'net' }; }
}
// המשתמשים הפעילים — למסך של האפליקציה שבו המנהל בוחר «של מי»: מהעותק שבמכשיר, ובלעדיו מהשרת
function gauthPeople() {
  if (!gauthIsAdmin()) return [];
  if (!_rows.length) _usersRead();
  return _rows.filter(function (u) { return u.active; }).map(function (u) { return { login: String(u.login).toLowerCase(), name: u.full_name || u.login }; });
}
async function gauthPeopleLoad() {
  if (!gauthIsAdmin()) return false;
  var r = await _gate({ action: 'users_list' });
  if (!r || !r.rows || !_user) return false;
  _usersPut(r.rows, _devs);
  return true;
}
function _listHTML() {
  if (!_rows.length) return '<div class="ga-empty">אין משתמשים</div>';
  return _rows.map(function (u) {
    return '<button type="button" class="ga-ur' + (u.active ? '' : ' is-off') + '" data-act="ga-user-edit" data-id="' + esc(u.client_id) + '">' +
      '<span class="ga-ur-n"><b>' + esc(u.full_name || u.login) + '</b><small>' + esc(u.login) + '</small></span>' +
      '<span class="ga-ur-r">' + esc(u.active ? ROLE_LABELS[u.role] || u.role : 'מושבת') + '</span>' +
      bellHTML(true, _devs[u.client_id]) + '</button>';
  }).join('');
}
async function gauthUsersOpen() {
  if (!gauthIsAdmin()) return;
  _usersRead();
  var had = _rows.length > 0, shown = had ? _listHTML() : '';
  openModal('משתמשים', '<div class="ga-list" id="ga-list">' + (shown || '<div class="ga-empty"><span class="view-spin" role="status" aria-label="טוען"></span></div>') + '</div>',
    '<button class="btn ga-pri ga-users-add" data-act="ga-user-edit" data-id="">' + _ic('plus') + 'הוספת משתמש</button>', _ic('user'));
  // הרשימה והמכשירים במקביל; המכשירים — תוספת, ובלעדיהם נשארים הפעמונים שבעותק
  var both;
  try { both = await Promise.all([_gate({ action: 'users_list' }), pushDevices()]); }
  catch (e) { both = [{ error: String(e && e.message || e) }, {}]; }
  var r = both[0], l = document.getElementById('ga-list');
  if (!_user) return; // יצאו בזמן המשיכה
  if (!r || !r.rows) {
    var perm = r && r.error === 'perm';
    if (perm) _usersDrop();
    else if (had) { if (l) toast(MSG_PULL_STALE, null, 'off'); return; }
    if (l) l.innerHTML = '<div class="ga-empty">' + (perm ? 'רק מנהל רואה את המשתמשים' : 'אין חיבור לשרת — נסו שוב') + (r && r.error && !perm ? '<br><small>' + esc(String(r.error)) + '</small>' : '') + '</div>';
    return;
  }
  _usersPut(r.rows, both[1] && Object.keys(both[1]).length ? both[1] : _devs);
  // תקלה בציור — מוצגת בחלון, ולא «טוען…» שנשאר; ורשימה שלא השתנתה אינה מצוירת שוב
  try { var h = _listHTML(); if (l && h !== shown) l.innerHTML = h; } catch (e) { console.error('[gauth] users', e); if (l) l.innerHTML = '<div class="ga-empty">שגיאה בהצגת הרשימה: ' + esc(String(e && e.message || e)) + '</div>'; }
}
function gauthUserEdit(id) {
  var u = _rows.filter(function (x) { return x.client_id === id; })[0] || { client_id: '', login: '', full_name: '', role: _roles()[_roles().length - 1], active: true, notify: true };
  var me = _user && _user.client_id === u.client_id;
  openModal(u.client_id ? 'עריכת משתמש' : 'הוספת משתמש',
    '<div class="ga-form"><input type="hidden" id="ga-id" value="' + esc(u.client_id) + '">' +
    '<label for="ga-name">שם</label><input type="text" id="ga-name" value="' + esc(u.full_name) + '">' +
    '<label for="ga-login">כתובת Google *</label><input type="email" id="ga-login" dir="ltr" value="' + esc(u.login) + '" placeholder="name@gmail.com">' +
    '<label for="ga-role">תפקיד</label><select id="ga-role"' + (me ? ' disabled' : '') + '>' +
      _roles().map(function (r) { return '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + ROLE_LABELS[r] + '</option>'; }).join('') + '</select>' +
    '<label class="ga-sw"><span>' + _ic('power') + 'פעיל</span><input type="checkbox" class="ga-swi" id="ga-active"' + (u.active ? ' checked' : '') + (me ? ' disabled' : '') + '></label>' +
    '<div class="ga-err2" id="ga-err2"></div></div>',
    '<button class="btn out" data-act="ga-users">חזרה</button><button class="btn ga-pri" data-act="ga-user-save">' + _ic('save') + 'שמירה</button>', _ic('user'));
}
var SAVE_ERR = { bad_request: 'כתובת לא תקינה', dup: 'הכתובת כבר ברשימה', self: 'אי אפשר להוריד את עצמך מניהול', perm: 'רק מנהל מנהל משתמשים' };
async function gauthUserSave() {
  var row = {
    client_id: document.getElementById('ga-id').value || undefined,
    full_name: document.getElementById('ga-name').value.trim(),
    login: document.getElementById('ga-login').value.trim().toLowerCase(),
    role: document.getElementById('ga-role').value,
    notify: true,
    active: document.getElementById('ga-active').checked
  };
  var r = await _gate({ action: 'users_save', row: row });
  if (!r || !r.ok) { var e = document.getElementById('ga-err2'); if (e) e.textContent = SAVE_ERR[r && r.error] || 'השמירה נכשלה'; return; }
  toast('המשתמש נשמר', null, 'good');
  if (_user && r.row && r.row.client_id === _user.client_id) { _user = r.row; _cache(_user); }
  if (r.row) _usersPut(_rows.filter(function (x) { return x.client_id !== r.row.client_id; }).concat(r.row), _devs);
  await gauthUsersOpen();
}

// מפת הפעולות — האפליקציה פורשת אותה לתוך DOM_ACTIONS שלה (כולל פעולות ההתראות)
var GAUTH_ACTIONS = Object.assign({}, PUSH_ACTIONS, {
  'ga-account': function () { gauthAccountOpen(); },
  // החלון מציג את הטעינה בעצמו — בלי «שומר…» על השורה שנלחצה
  'ga-users': function () { gauthUsersOpen(); },
  'ga-user-edit': function (el) { gauthUserEdit(el.getAttribute('data-id') || ''); },
  'ga-user-save': function () { return gauthUserSave(); },
  'ga-signout': function () { closeModal(); return gauthSignOut(false); }
});

export { gauthTimed, AUTH_IDLE_MS, GAUTH_ACTIONS, gauthAccountOpen, gauthCardHTML, gauthClientOpts, gauthGate, gauthHeaders, gauthIsAdmin, gauthPeople, gauthPeopleLoad,
         gauthRequired, gauthSignOut, gauthUser };

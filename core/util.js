// core/util.js — עוזרי הליבה
// הסיומת .js ולא .mjs — שרת סטטי שאינו מכיר .mjs מחזיר application/octet-stream, והמודול נדחה כולו.

import { lsGet, lsSet } from './storage.js';
import { toast } from './ui.js';

// ── קריאת ערך מספרי ──
// המרה ישירה מחזירה NaN על שדה ריק, ו-NaN בהשוואה נכשל בשקט; והברירה מוצהרת בקריאה.
// הקלט הוא האלמנט ולא ערכו — אלמנט חסר הוא מסלול תקף ומחזיר את הברירה.
function readNum(inp, dflt) {
  var d = (dflt === undefined) ? 0 : dflt;
  if (!inp) return d;
  // פסיקי האלפים של שדה סכום (data-amt) אינם חלק מהמספר
  var raw = String(inp.value == null ? '' : inp.value).replace(/,/g, '').trim();
  if (raw === '') return d;
  var n = Number(raw);
  return isFinite(n) ? n : d;
}

// ── כיווץ רשימת ערכים ──
// uniqHas ו-uniqList מכריעות לפי אותה זהות — שני מימושים נבדלים בשקט.
// הראשון שורד — מי שדורש שהחדש ינצח ממיין לפני הקריאה.
function uniqKeyOf(v, keyFn) { return String(keyFn ? keyFn(v) : v); }
function uniqList(list, keyFn) {
  if (!Array.isArray(list)) return list;
  var seen = {}, out = [];
  list.forEach(function (v) {
    var k = uniqKeyOf(v, keyFn);
    if (seen[k]) return;
    seen[k] = 1;
    out.push(v);
  });
  return out;
}
function uniqHas(list, val, keyFn) {
  if (!Array.isArray(list)) return false;
  var k = uniqKeyOf(val, keyFn);
  return list.some(function (v) { return uniqKeyOf(v, keyFn) === k; });
}

// ── היום ועוגן הצהריים ──
// אין להחליף ב-toISOString — UTC מקדים את התאריך המקומי בשעות הקצה, ותנועה אחרי חצות נופלת ליום הקודם.
// Date מעוגן בצהריים מקומיים — חצות ועוד כפולות של 24 שעות נופל ליום הקודם במעבר לשעון חורף.
function _dayPad(n) { return (n < 10 ? '0' : '') + n; }
function dayNoon(a, m0, d) {
  if (a instanceof Date) return new Date(a.getFullYear(), a.getMonth(), a.getDate(), 12, 0, 0);
  if (typeof a === 'string') {
    var p = a.slice(0, 10).split('-');
    return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0);
  }
  return new Date(a, m0, d, 12, 0, 0);
}
function dayToday(n) {
  var t = new Date();
  return dayIso(dayNoon(t.getFullYear(), t.getMonth(), t.getDate() + (+n || 0)));
}
function dayIso(d) {
  return d.getFullYear() + '-' + _dayPad(d.getMonth() + 1) + '-' + _dayPad(d.getDate());
}
// חשבון ימים בלוח ולא במילישניות — יום אינו תמיד 24 שעות, וחיבור שלהן חוצה את גבול שעון-הקיץ ליום הלא נכון.
function dayAdd(iso, n) {
  var d = dayNoon(iso);
  return dayIso(dayNoon(d.getFullYear(), d.getMonth(), d.getDate() + (+n || 0)));
}
// הפרש ימים בין שני תאריכים (ISO או Date) — ב-UTC של רכיבי הלוח, שאין בו מעבר שעון.
function dayDiff(a, b) {
  var x = dayNoon(a), y = dayNoon(b);
  return Math.round((Date.UTC(y.getFullYear(), y.getMonth(), y.getDate()) -
                     Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())) / 86400000);
}
// שמות החודשים הלועזיים — רשימה אחת; צורה מקוצרת נגזרת ממנה אצל הצרכן.
var DAY_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

// ── מסירת התצורה ──
// המסירה מצטברת — קריאה לכל שכבה שמוסרת, ושומרי get לחיווט שמוגדר אחרי המסירה.
// שם שאינו נמסר הוא undefined ולא שגיאה — מודול שנושא יכולת שאין לאפליקציה אינו קורא לה.
const app = {};
// גרסת הליבה — נרשמת בכל כניסה ביומן הסנכרון, כדי לדעת מהשרת איזה קוד רץ בכל מכשיר.
const CORE_REV = '2026-12-31.11';
function appConfigure(cfg) {
  Object.defineProperties(app, Object.getOwnPropertyDescriptors(cfg));
}

// ── מחרוזות ההודעה המשותפות ──
// MSG_OFFLINE נאמר על קריאה שנכשלה ואין בו הבטחת סנכרון; ההבטחה רק ב-MSG_SAVED_LOCAL, על כתיבה שכבר בתור.
// אין לאחד הודעות חסימה זו עם זו או עם «סיסמה שגויה» — כל אחת מתארת מצב אחר.
var MSG_SAVED = 'נשמר בהצלחה';
var MSG_SAVED_LOCAL = 'נשמר במכשיר — יסונכרן כשתחזור הרשת';
var MSG_SAVE_FAIL = 'השמירה נכשלה';
var MSG_NO_DIALOG = 'שגיאה: הדיאלוג אינו זמין (#';
var MSG_OFFLINE = 'אין חיבור לאינטרנט — יש להתחבר ולנסות שוב';
var MSG_STALE_CODE = 'הגרסה הזו מיושנת — יש לעדכן את האפליקציה';
// כשל המשיכה מהענן — בפס המצב (pendCounterText), ולא בבאנר בתוך המסך
var MSG_PULL_STALE = 'הרענון מהענן נכשל — המוצג הוא העותק שבמכשיר';
var MSG_SW_TIMEOUT = 'העדכון לא הושלם — יש לנסות שוב';
var MSG_DELETE = 'מחיקה';
// שאלת השינויים שלא נשמרו — חלון או שורת הוספה עם כפתור שמירה, שיוצאים מהם אחרי שינוי (modalDismiss · data-guard ב-core/ui.js)
var MSG_UNSAVED_TITLE = 'יש שינויים שלא נשמרו';
var MSG_UNSAVED_TEXT = 'לשמור אותם לפני הסגירה?';
var MSG_UNSAVED_SAVE = 'שמירה';
var MSG_UNSAVED_DROP = 'סגירה בלי שמירה';
var MSG_FILL_ALL = 'נא למלא את כל השדות';
var MSG_FILL_LOGIN = 'נא למלא שם משתמש וסיסמה';
var MSG_KV_BAD = 'ערך פגום בענן';
var MSG_LOGIN_ERR = 'הכניסה נכשלה: ';
var MSG_MY_PASS_TITLE = 'שינוי הסיסמה שלי';
var MSG_NO_MATCH = 'אין תוצאות';
var MSG_COMBO_MORE = 'עוד אפשרויות';
var MSG_OFFLINE_LOGIN = 'כניסה במצב אופליין — הנתונים יסונכרנו כשהרשת תחזור';
var MSG_PASS_CUR_BAD = 'הסיסמה הנוכחית שגויה';
var MSG_PASS_MISMATCH = 'הסיסמאות החדשות אינן זהות';
var MSG_PASS_LEN = 'הסיסמה — 8 ספרות לפחות';
var MSG_LOCKED = 'יותר מדי ניסיונות שגויים — הכניסה למשתמש הזה נעולה ל-15 דקות';
var MSG_PASS_UPDATE_FAIL = 'עדכון הסיסמה נכשל: ';
var MSG_PASS_VERIFY_FAIL = 'לא ניתן לאמת את הסיסמה הנוכחית: ';
var MSG_SERVER_ERR = 'תקלה בשרת — יש לנסות שוב';
var MSG_SWITCHED_TO = 'הוחלף ל';
var MSG_OFF_UNKNOWN = 'אין חיבור, והמשתמש הזה אינו בעותק שבמכשיר — יש להתחבר לאינטרנט פעם אחת';
var MSG_OFF_NO_FP = 'אין חיבור, והמשתמש הזה עוד לא הוכן לכניסה בלי רשת — יש להתחבר לאינטרנט פעם אחת';
var MSG_OFF_NO_CRYPTO = 'הדפדפן אינו תומך בהצפנה הנדרשת לכניסה בלי רשת — יש לעדכן את הדפדפן';
var MSG_NO_CRYPTO = 'הדפדפן אינו תומך בהצפנה הנדרשת לאימות הסיסמה — יש לעדכן את הדפדפן';
var MSG_OFF_USER_WRITE = 'אין חיבור — יש להתחבר לאינטרנט כדי לנהל משתמשים';
var MSG_USER_DISABLED_OUT = 'המשתמש הושבת — מתנתק';
var MSG_PASS_CHANGED_OUT = 'הסיסמה שונתה — יש להיכנס מחדש';

// ── עוזרי הרשת ──
// בלי קידומת אפליקציה — השם הזהה הוא מה שמאפשר להשוות ביניהן.
// MSG_OFFLINE נקרא מבחוץ — נוסחו נבדל פר-אפליקציה.
var NET_TIMEOUT_MS = 8000;
function isNetErr(e) {
  if (!navigator.onLine) return true;
  var m = ((e && (e.message || e.details || '')) + '').toLowerCase();
  return m.indexOf('fetch') !== -1 || m.indexOf('network') !== -1 ||
         m.indexOf('failed to') !== -1 || m.indexOf('timeout') !== -1;
}
// יש סשן במכשיר — בלעדיו המסד סגור, וכתיבה הייתה נדחית שורה אחר שורה. נקרא מהאחסון ולא מהלקוח: קריאה מהלקוח מרעננת ברשת וממתינה לה.
async function sbSession(c) {
  try { return !!(await c.auth.storage.getItem(c.auth.storageKey)); } catch (e) { return true; }
}
function netTimeout(p, ms) {
  return Promise.race([
    Promise.resolve(p),
    new Promise(function(_, reject) {
      setTimeout(function(){ reject(new Error('timeout')); }, ms || NET_TIMEOUT_MS);
    })
  ]);
}
// הודעת הכשל במסך — בעברית ולפי סוגו; ההודעה הגולמית (באנגלית, בשמות טבלאות וקודים) נרשמת בקונסולה ואינה מוצגת.
// הודעה שכבר בעברית — של האפליקציה עצמה, שנזרקה כדי שתוצג — עוברת כמות שהיא.
var MSG_ERR_AUTH = 'החיבור לשרת פג — יש לנסות שוב בעוד רגע';
var MSG_ERR_DENIED = 'אין הרשאה לפעולה הזו — יש לפנות למנהל';
var MSG_ERR_SERVER = 'תקלה בשרת — יש לנסות שוב';
var MSG_ERR_OTHER = 'תקלה לא צפויה — יש לנסות שוב';
function errKind(e) {
  if (isNetErr(e)) return 'net';
  var st = Number(e && (e.status || e.statusCode)) || 0;
  var m = (((e && (e.message || e.error_description)) || '') + ' ' + ((e && e.code) || '')).toLowerCase();
  if (st === 401 || m.indexOf('jwt') !== -1 || m.indexOf('not authenticated') !== -1 || m.indexOf('pgrst301') !== -1) return 'auth';
  if (st === 403 || m.indexOf('42501') !== -1 || m.indexOf('permission') !== -1 || m.indexOf('row-level security') !== -1) return 'denied';
  if (st >= 500 || (e && e.code && /^(pgrst|[0-9a-z]{5}$)/i.test(String(e.code)))) return 'server';
  return 'other';
}
function errMsg(e) {
  var raw = (e && (e.message || e.error_description)) || (typeof e === 'string' ? e : '');
  if (raw && /[\u0590-\u05FF]/.test(raw)) return raw;
  try { console.warn('[err]', e); } catch (x) { }
  var k = errKind(e);
  return k === 'net' ? MSG_OFFLINE : k === 'auth' ? MSG_ERR_AUTH : k === 'denied' ? MSG_ERR_DENIED : k === 'server' ? MSG_ERR_SERVER : MSG_ERR_OTHER;
}

// ── מזהה מכשיר ──
var _deviceIdMem = null;
function getDeviceId() {
  var id = lsGet(app.DEV_CFG.key, null);
  if (!id) {
    id = _deviceIdMem || _randDeviceId();
    lsSet(app.DEV_CFG.key, id);
  }
  _deviceIdMem = id;
  return id;
}
function _randDeviceId() {
  var c = 'abcdefghijklmnopqrstuvwxyz0123456789', id = '';
  for (var i = 0; i < 8; i++) id += c.charAt(Math.floor(Math.random() * c.length));
  return id;
}

// ── ערך מפתח-ערך ──
// null הוא ערך שאינו קיים ולא כשל, וערך שאינו JSON הוא כשל שנוקב בשם המפתח — «נכשל» לשניהם שולח לחפש רשת שלא נפלה.
function kvParse(key, raw) {
  if (raw === null || raw === undefined || raw === '') return { ok: true, value: null, bad: false };
  try { return { ok: true, value: JSON.parse(raw), bad: false }; }
  catch (e) {
    // ההודעה יוצאת מכאן ולא מאתר הקריאה — נקודת יציאה אחת שומרת על נוסח אחד לכשל.
    console.error('[sync] ' + MSG_KV_BAD + ' [' + key + ']:', e);
    toast(kvBadLabel(key), null, 'warn');
    return { ok: false, value: null, bad: true };
  }
}
function kvBadLabel(name) { return name + ' (' + MSG_KV_BAD + ')'; }

// ── משווה עברי ──
// אחד לכל העץ — localeCompare בונה משווה בכל קריאה, ובתוך sort זה O(n log n) פעמים;
// בלי Intl.Collator — נפילה-חזרה ל-localeCompare עם אותו he, באותו סדר.
var SORT_COLLATOR = (function () {
  try { return new Intl.Collator('he'); }
  catch (e) { return { compare: function (a, b) { return String(a).localeCompare(String(b), 'he'); } }; }
})();
function sortCompare(a, b) { return SORT_COLLATOR.compare(a, b); }

// כתובת פונקציית Edge — באזור של המסד (APP.supabase.region): בלעדיו היא רצה באזור הקרוב למשתמש,
// וכל פנייה שלה למסד חוצה את המרחק בין האזורים. qs — פרמטרים נוספים, בלי '?'.
function fnUrl(name, qs) {
  var s = self.APP.supabase, q = s.region ? 'forceFunctionRegion=' + s.region : '';
  if (qs) q = q ? qs + '&' + q : qs;
  return s.url + '/functions/v1/' + name + (q ? '?' + q : '');
}

// ייצוא בשם ולא default — שם שנעלם נשבר בטעינה, ו-default היה נבלע בשקט.
export { CORE_REV, app, appConfigure, fnUrl, readNum, sortCompare, uniqList, uniqHas,
         MSG_COMBO_MORE, MSG_DELETE, MSG_FILL_ALL, MSG_UNSAVED_DROP, MSG_UNSAVED_SAVE, MSG_UNSAVED_TEXT, MSG_UNSAVED_TITLE, MSG_FILL_LOGIN,
         MSG_KV_BAD, MSG_LOGIN_ERR, MSG_MY_PASS_TITLE,
         MSG_NO_CRYPTO, MSG_NO_DIALOG, MSG_NO_MATCH, MSG_OFFLINE, MSG_OFFLINE_LOGIN, MSG_OFF_NO_CRYPTO,
         MSG_OFF_NO_FP, MSG_OFF_UNKNOWN, MSG_OFF_USER_WRITE,
         MSG_PASS_CHANGED_OUT, MSG_PASS_CUR_BAD, MSG_PASS_MISMATCH, MSG_PASS_LEN, MSG_LOCKED,
         MSG_PASS_UPDATE_FAIL, MSG_PASS_VERIFY_FAIL, MSG_SAVED,
         MSG_PULL_STALE, MSG_SAVED_LOCAL, MSG_SAVE_FAIL, MSG_SERVER_ERR, MSG_STALE_CODE,
         MSG_SWITCHED_TO, MSG_SW_TIMEOUT,
         MSG_USER_DISABLED_OUT,
         errMsg, getDeviceId, isNetErr, kvParse, netTimeout, sbSession, DAY_MONTHS, dayAdd, dayDiff, dayIso,
         dayNoon,
         dayToday };

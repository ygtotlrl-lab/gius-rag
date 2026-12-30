// core/sync.js — סנכרון, מיזוג ודחיפה

import { MSG_PULL_STALE, MSG_SAVED_LOCAL, MSG_SAVE_FAIL, MSG_STALE_CODE, app, errMsg, getDeviceId, isNetErr,
         kvParse, netTimeout, sbSession } from './util.js';
import { lsFlush, lsGet, lsKeys, lsLog, lsSet, lsWire } from './storage.js';
import { alertHide, alertShow, closeModal, esc, pullRender, swShowUpdate, toast } from './ui.js';
import { mirrorWipe } from './mirror.js';
import { logAction } from './log.js';
import { stIcon } from './icons.js';

// ── מזהי רשומות ──
function newClientId(){
  try{
    if(typeof crypto!=='undefined'&&crypto&&typeof crypto.randomUUID==='function')return crypto.randomUUID();
  }catch(e){}
  var b=null;
  try{
    if(typeof crypto!=='undefined'&&crypto&&typeof crypto.getRandomValues==='function'){
      b=new Uint8Array(16);crypto.getRandomValues(b);
    }
  }catch(e){b=null;}
  if(!b){b=new Array(16);for(var i=0;i<16;i++)b[i]=Math.floor(Math.random()*256);}
  b[6]=(b[6]&0x0f)|0x40;b[8]=(b[8]&0x3f)|0x80; // גרסה 4, variant RFC 4122
  var h=[],j;for(j=0;j<16;j++)h.push((b[j]+0x100).toString(16).slice(1));
  return h.slice(0,4).join('')+'-'+h.slice(4,6).join('')+'-'+h.slice(6,8).join('')+'-'+h.slice(8,10).join('')+'-'+h.slice(10,16).join('');
}
// תמיד כמחרוזת — מזהה שעובר דרך מאפיין HTML חוזר כמחרוזת, וההשוואה חוצה סוגים.
function idEq(a, b) {
  if (a == null || b == null) return false;
  return String(a) === String(b);
}

// ── מיזוג רשומות ──
// מנוע אחד לכולן, גם פריט-פריט בתוך רשומה — המפתח client_id, ובטבלת הגדרות key, ובפריט בתוך ערך JSON id, והחותמת updated_at; חותמת חסרה נקראת 0.
// הסימון הממתין שובר שוויון בלבד ואינו גובר על חותמת חדשה יותר — אחרת עריכה מקומית ישנה שלא נדחפה מוחקת עריכה מאוחרת שכבר סונכרנה.
// mergePair, כשהוא קיים, מכריע את הבסיס ב-mergeWinner וממזג ב-mergeCore את האוסף שבתוך הרשומה.
function mergeTs(r) {
  var t = r ? Number(r.updated_at) : NaN;
  return isFinite(t) ? t : 0;
}
// הכרעת הבסיס — אחת לכל המנוע ולכל פונקציית זוג: החותמת, והממתין שובר שוויון בלבד.
function mergeWinner(loc, rem, isPend) {
  return mergeTs(loc) > mergeTs(rem) ? loc
       : (mergeTs(loc) === mergeTs(rem) && isPend ? loc : rem);
}
function _mergePick(loc, rem, k, isPend, mergePair) {
  if (mergePair) return mergePair(loc, rem, k, isPend);
  return mergeWinner(loc, rem, isPend);
}
// opts: key ('client_id' כברירת מחדל, ובפריט בתוך ערך JSON — id) · isPending(k) · mergePair — והפלט עובר בגריעת המצבות.
// כפילות מפתח בתוך צד אחד מוכרעת בחותמת, כמו בין הצדדים — בענן השוויון נופל על המאוחר במערך.
// רשומה מקומית-בלבד נשארת — היעדרות אצל הצד השני אינה מחיקה.
// הגריעה על המיזוג החיצוני בלבד — מיזוג פנימי מתוך mergePair היה צורך את דגל העלייה לפני הרשומות עצמן.
var _mergeDepth = 0;
function mergeCore(local, remote, opts) {
  _mergeDepth++;
  var out;
  try { out = _mergeRun(local, remote, opts); } finally { _mergeDepth--; }
  return _mergeDepth ? out : tombPruneMerged(out);
}
function _mergeRun(local, remote, opts) {
  var o = opts || {};
  var keyName = o.key || 'client_id', mergePair = o.mergePair || null;
  var pend = function (k) { return !!(o.isPending && o.isPending(k)); };
  var keyOf = function (r) {
    var k = r ? r[keyName] : null;
    return (k == null || k === '') ? null : String(k);
  };
  var map = {}, order = [];
  (Array.isArray(remote) ? remote : []).forEach(function (r) {
    var k = keyOf(r); if (k == null) return;
    if (!(k in map)) { order.push(k); map[k] = r; return; }
    map[k] = _mergePick(map[k], r, k, false, mergePair);
  });
  var revive = [];
  (Array.isArray(local) ? local : []).forEach(function (r) {
    var k = keyOf(r); if (k == null) return;
    if (!(k in map)) {
      order.push(k); map[k] = r;
      // שורה מקומית שאין בענן כלל, במשיכה מלאה (`full`) ובלי ⏳ — כתיבה שלא הגיעה לשרת אף פעם: מסומנת מחדש.
      // רק במשיכה מלאה ובעמודים — בחלון, או במשיכה שנחתכה, היעדרות בענן אינה ראיה; ומצבה ישנה מסף הגריעה אינה חוזרת.
      if (o.full && o.pendKey && !pend(k) && !(r.deleted && mergeTs(r) < Date.now() - TOMB_TTL_MS)) revive.push(o.pendKey(k, r));
      return;
    }
    var rem = map[k], isP = pend(k);
    map[k] = _mergePick(r, rem, k, isP, mergePair);
    // שורה מקומית חדשה מהענן שאינה ממתינה — כתיבה שלא עלתה ואיש לא ישלח שוב: מסומנת מחדש (`pendRevive`).
    if (o.pendKey && !isP && mergeTs(map[k]) > mergeTs(rem)) revive.push(o.pendKey(k, map[k]));
  });
  if (revive.length) pendRevive(revive);
  return order.map(function (k) { return map[k]; });
}

// ── החייאת ממתין ──
// הענן מחזיק ערך ישן מהמקומי, והשורה אינה מסומנת ⏳ — הדחיפה לא תיגע בה לעולם, והמיזוג ישאיר את הפער לנצח.
// סימון מחדש, פעם אחת לכל שורה בעלייה (שורה שנדחית בכשל סמכותי אינה חוזרת בלולאה), ונרשם ביומן.
var _pendRevived = {};
function pendRevive(keys) {
  var fresh = keys.filter(function (k) { return k && !_pendRevived[k]; });
  if (!fresh.length) return;
  fresh.forEach(function (k) { _pendRevived[k] = 1; });
  pendMarkMany(fresh);
  try { lsLog('pend-revive', fresh.length + ' שורות חדשות מהענן סומנו מחדש לדחיפה: ' + fresh.slice(0, 20).join(' · '), 0); } catch (e) { }
  try { logAction('pend_revive', null, fresh.length, { keys: fresh.slice(0, 100) }); } catch (e) { }
  try { setTimeout(schedulePush, 0); } catch (e) { }
}

// ── גריעת tombstones ──
// רק tombstone עם חותמת מספרית נגרע — חותמת חסרה נקראת 0, וגריעה לפיה הייתה מוחקת דווקא את הישנים ביותר.
// המסד גורע באותו סף, ולכן מכשיר שלא נמשך בתוכו — עותקו אינו תקף (עידן הנתונים).
var TOMB_TTL_MS = 90 * 24 * 60 * 60 * 1000;

// הגריעה רצה על תוצאת המיזוג, פעם אחת לעלייה — גריעה מקומית בלבד הייתה מוחזרת מהענן תוך שניות.
var _tombPrunePending = false;

function tombStamp(r) {
  if (!r || typeof r !== 'object') return null;
  return typeof r.updated_at === 'number' ? r.updated_at : null;
}

// אל תקרא לשעון כשיש חותמת — דחיפה חוזרת של אותה מצבה הייתה מזיזה את זמן המחיקה.
function tombAt(ts) {
  return new Date((typeof ts === 'number' && isFinite(ts)) ? ts : Date.now()).toISOString();
}

// ── מחיקה ──
// כל מחיקה — רשומה או פריט בתוך JSON — עוברת כאן: ארבעת השדות ברגע אחד, ו-deleted_at הוא רגע ה-updated_at שלה.
// ts משותף למחיקה של כמה רשומות באירוע אחד — שתי חותמות לאירוע אחד הן שתי הכרעות במנוע המיזוג.
function tombKill(r, ts) {
  if (!r || typeof r !== 'object') return r;
  var t = (typeof ts === 'number' && isFinite(ts)) ? ts : Date.now();
  r.deleted = true;
  r.updated_at = t;
  r.deleted_at = tombAt(t);
  r.deleted_by = getDeviceId();
  return r;
}
// הבן יורש את ארבעת השדות מהאב — מחיקת אב ובניו היא אירוע אחד.
function tombInherit(parent, kid) {
  if (!kid || typeof kid !== 'object' || !parent) return kid;
  kid.deleted = true;
  kid.updated_at = parent.updated_at;
  kid.deleted_at = parent.deleted_at;
  kid.deleted_by = parent.deleted_by;
  return kid;
}

function prunePastTombstones(arr, nowTs) {
  if (!Array.isArray(arr)) return [];
  var cutoff = (typeof nowTs === 'number' ? nowTs : Date.now()) - TOMB_TTL_MS;
  return arr.filter(function (r) {
    if (!r || typeof r !== 'object') return false;
    if (!r.deleted) return true;
    var t = tombStamp(r);
    if (t === null) return true;
    return t >= cutoff;
  });
}

// נקודת ההפעלה האחת — עוטף שני היה מאפשר לגרוע מכל מקום בקוד ובכל בדיקה מחזורית.
function tombPruneMerged(arr) {
  if (!_tombPrunePending) return arr;
  _tombPrunePending = false;
  var before = Array.isArray(arr) ? arr.length : 0;
  var out = prunePastTombstones(arr);
  if (before !== out.length) console.log('[tomb] נגרעו ' + (before - out.length) + ' tombstones מעבר לסף');
  return out;
}
// הדגל מורם פעם אחת בעלייה — הרמה בכל בדיקה מחזורית הייתה גורעת בכל מחזור.
function tombBoot() { _tombPrunePending = true; }

// ── שומר ההקשר ──
// בין ה-await הראשון לאחרון ההקשר יכול להתחלף, וכתיבה שאחריו נזקפת להקשר החדש.
// נלכד מונה ולא שם ההקשר — החלפה הלוך-ושוב מחזירה את אותו שם.
var _ctxEpoch = 0;
function ctxEpoch() { return _ctxEpoch; }
// נקרא לפני הטעינה החדשה — קידום אחריה משאיר את המחזור הרץ סבור שהוא עדיין בהקשר שלו.
// ומה שנדחה בגלל ההרשאה של הקודם נשלח שוב, בשם מי שנכנס.
function ctxSwitch() {
  _ctxEpoch++;
  if (Object.keys(_pendDenied).length) { _pendDenied = {}; try { setTimeout(rtyNote, 0); } catch (e) { } }
  return _ctxEpoch;
}
// הקורא לוכד את הערך בכניסה ומוסר אותו כאן, ואינו קורא את הגלובלי פעמיים.
function ctxStale(ep) { return ep !== _ctxEpoch; }

// ── משיכה מסוננת בשרת ──
// בעמודים ולא בבקשה אחת — db-max-rows של PostgREST חותך בשקט, ועמוד שנכשל מחזיר null ולא את מה שהספיק.
// mkQuery היא פונקציה ולא בונה — בונה PostgREST נצרך בשליחה, וכל עמוד חייב אחד טרי.
// העימוד לפי המפתח (order — עמודה ייחודית, מפתח המיזוג; חובה): כל עמוד ממשיך אחרי המפתח האחרון שהגיע (.gt ו-.limit),
// ולא בדילוג (range) — דילוג סורק בשרת מחדש את כל מה שלפניו, והעמוד ה-30 עולה פי 30. בלי מפתח, או מפתח שאינו
// בשורות שנבחרו — «אין ראיה» (null), ולא דילוג.
var ROWS_PAGE = 1000;
var ROWS_CAP = 500000;
async function _rowsPaged(mkQuery, order, win) {
  if (!order) { console.error('[rows] משיכה בלי מפתח עימוד'); return null; }
  var out = [], last = null;
  for (;;) {
    var q = mkQuery();
    if (win && win.col) {
      if (win.from) q = q.gte(win.col, win.from);
      if (win.to) q = q.lte(win.col, win.to);
    }
    if (last !== null) q = q.gt(order, last);
    var res = await netTimeout(q.order(order, { ascending: true }).limit(ROWS_PAGE));
    if (!res || res.error || !Array.isArray(res.data)) return null;
    out = out.concat(res.data);
    if (res.data.length < ROWS_PAGE) return out;
    if (out.length > ROWS_CAP) return out;
    last = res.data[res.data.length - 1][order];
    if (last === null || last === undefined) { console.error('[rows] מפתח העימוד אינו בשורות — ' + order); return null; }
  }
}

// ── האזנת הסכימה ──
// 42P01, 42703 ו-404 על טבלה אינן שגיאת רשת — ניסיון חוזר לא יצליח לעולם, ולכן הבאנר עולה מיד.
// הדגל אינו נכבה — הקוד הרץ אינו מתעדכן בלי טעינה מחדש.
var _staleSchema = false;
function isStaleSchema(e) {
  if (!e) return false;
  var m = ((e.message || e.details || '') + '').toLowerCase();
  var c = ((e.code || '') + '');
  var s = Number(e.status || e.statusCode || 0);
  return c === '42P01' || c === '42703' || s === 404 ||
         m.indexOf('does not exist') !== -1;
}
function staleSchemaHalt(e) {
  if (!isStaleSchema(e)) return false;
  if (!_staleSchema) {
    _staleSchema = true;
    // הטיימרים נעצרים כאן והדגל לבדו אינו מספיק — טיימר שכבר נדרך היה יורה עוד בקשה.
    rtyStop();
    plStop();
    try { swShowUpdate(); } catch (x) {}
    try { toast(MSG_STALE_CODE, 6000, 'bad'); } catch (x) {}
  }
  return true;
}
// ההאזנה יושבת על הלקוח ולא בכל אתר שגיאה, כדי לראות כל שאילתה בלי תלות בקורא.
// העטיפה על פעלי השאילתה ולא על from — from() מחזיר בונה שאינו thenable.
function sbWatch(c) {
  if (!c || c._staleWatch || typeof c.from !== 'function') return c;
  c._staleWatch = true;
  var from0 = c.from.bind(c);
  c.from = function (t) {
    var qb = from0(t);
    // הרשימה כאן ולא כמשתנה מודול — לקוח שנוצר לפני טעינת המודול היה פוגש undefined ברגע העטיפה.
    ['select', 'insert', 'update', 'upsert', 'delete'].forEach(function (v) {
      if (!qb || typeof qb[v] !== 'function') return;
      var f0 = qb[v].bind(qb);
      qb[v] = function () {
        var b = f0.apply(null, arguments);
        if (b && typeof b.then === 'function' && !b._staleWatch) {
          b._staleWatch = true;
          var t0 = b.then.bind(b);
          b.then = function (ok, no) {
            return t0(function (r) { if (r && r.error) staleSchemaHalt(r.error); return ok ? ok(r) : r; }, no);
          };
        }
        return b;
      };
    });
    return qb;
  };
  return c;
}

// ── צינור השמירה ──
// runSave מחזירה את ההבטחה — בלעדיה השומר שבניתוב אינו מנטרל דבר.
// undefined מהמטפל פירושו שהוולידציה עצרה וחלון הדו-שיח נשאר פתוח; כל ערך אחר הוא הצלחה.
function errToast(e) {
  console.error('[save]', e);
  // הודעה של האפליקציה (בעברית) מוצגת כמות שהיא; כשל של מערכת — «השמירה נכשלה» וסוג הכשל.
  var raw = (e && (e.message || e.error_description)) || '';
  toast(/[\u0590-\u05FF]/.test(raw) ? raw : MSG_SAVE_FAIL + ': ' + errMsg(e), null, 'bad');
}
function afterSave(msg) {
  closeModal();
  app.saveRefresh();
  // בלי רשת ההודעה אומרת «במכשיר» — «נשמר» סתם נקרא «נשמר בענן».
  if (msg) toast(navigator.onLine ? msg : MSG_SAVED_LOCAL, null, 'good');
  schedulePush();
  return Promise.resolve();
}
// «נשמר» מוצג רק אחרי שהתור נכתב לדיסק — כתיבה שלא נכתבה היא שגיאה, והבאנר הקבוע כבר עלה.
function runSave(fn, msg) {
  return Promise.resolve()
    .then(fn)
    .then(function (r) {
      if (r === undefined) return;
      return lsFlush().then(function (ok) {
        if (!ok) throw new Error(MSG_SAVE_FAIL);
        // מחרוזת מהמטפל היא ההודעה — יש הודעות שנגזרות מהנתון שנשמר וידועות רק בתוך המטפל.
        return afterSave(typeof r === 'string' ? r : msg);
      });
    })
    .catch(function (e) { errToast(e); });
}

// ── ממתין לסנכרון ──
var PEND_LATE_MS = 24 * 60 * 60 * 1000; // סף ההתרעה
var MSG_PEND_DENIED = 'יעלו כשייכנס משתמש מורשה';
var PEND_MAX = 800; // תקרת המפה — הגנה מפני צמיחה בלי גבול
var _pendMap = null;
var _pendAlertDismissed = 0;

// ── השהיית ציור ──
// אישור מגיע לרוב תוך שניות וסימון חדש היה מהבהב — לכן רק הציור מושהה (15 שניות), והסימון הלוגי נכתב מיד;
// דחיפה שנכשלה ברשת חושפת את הסימון מיד (`pendReveal`). ההחזקה בזיכרון בלבד — סימון שנטען מהדיסק מצויר מיד.
var PEND_DRAW_DELAY_MS = 15000;
var _pendDrawHold = {}; // key - הרגע שממנו מותר לצייר; בזיכרון בלבד

function pendHoldDraw(key, now) {
  _pendDrawHold[key] = (now || Date.now()) + PEND_DRAW_DELAY_MS;
}
// 0 כל עוד הסימון מוחזק; סימון שנטען מהדיסק מצויר מיד.
function pendDrawSince(key) {
  var t = pendSince(key);
  if (!t) return 0;
  var h = _pendDrawHold[key];
  if (h && Date.now() < h) return 0;
  if (h) delete _pendDrawHold[key];
  return t;
}
// משמש רק להחלטה אם להציג את הסרגל — המספר המוצג הוא תמיד pendCount() המלא.
function pendDrawCount() {
  var m = pendAll(), keys = Object.keys(m), n = 0, now = Date.now();
  for (var i = 0; i < keys.length; i++) {
    var h = _pendDrawHold[keys[i]];
    if (!h || now >= h) n++;
  }
  return n;
}
// כשל רשת בדחיפה — הסימון כבר אינו «בדרך», והסרגל מוצג בלי לחכות לסוף ההשהיה.
function pendReveal(key) {
  if (!_pendDrawHold[key]) return;
  delete _pendDrawHold[key];
  try { setTimeout(function () { pendRender(); pullRender(pendRedrawRun); }, 0); } catch (e) { }
}
function pendDrawFlush() {
  var m = pendAll(), now = Date.now(), revealed = false;
  Object.keys(_pendDrawHold).forEach(function (k) {
    if (now >= _pendDrawHold[k]) {
      delete _pendDrawHold[k];
      if (m[k]) revealed = true;
    }
  });
  if (!revealed) return;
  pendRender();
  pullRender(pendRedrawRun);
}
// ציור התגיות עובר בשומר של הציור שאחרי משיכה — הוא רץ מעצמו אחרי כל שמירה, ובונה מחדש מסכים שמישהו מקליד בהם.
function pendRedrawRun() {
  try { if (typeof app.PEND_CFG === 'object' && app.PEND_CFG.redraw) app.PEND_CFG.redraw(); } catch (e) { }
}
// סימון שירד יורד גם מהשורות שכבר צוירו — מונה שהתאפס ליד תגית שנשארה הוא שני מצבים לאותה רשומה.
// ציור אחד לכל מחזור — דחיפה מנקה שורה-שורה, וציור לכל שורה היה מצייר את המסך מאות פעמים.
var _pendRedrawTimer = null;
function pendRedrawSoon() {
  if (_pendRedrawTimer) return;
  try {
    _pendRedrawTimer = setTimeout(function () {
      _pendRedrawTimer = null;
      pullRender(pendRedrawRun);
    }, 0);
  } catch (e) { _pendRedrawTimer = null; }
}
function pendScheduleFlush() {
  try { setTimeout(pendDrawFlush, PEND_DRAW_DELAY_MS + 50); } catch (e) { }
}

// פונקציה כשסימוני מוסד אחד אינם תקפים לשני באותו origin.
function pendKeyName() {
  var k = (typeof app.PEND_CFG === 'object') ? app.PEND_CFG.key : null;
  if (typeof k === 'function') { try { k = k(); } catch (e) { k = null; } }
  return k || 'pending_sync';
}
function pendReload() { _pendMap = null; _pendDrawHold = {}; pendPrune(); pendRender(); }
// סימון שקידומתו אינה מוצהרת אין לו כותב — הוא מקבע את המונה ואת הניסיון החוזר לנצח, וחוסם את זריקת העידן.
// רשימה ריקה או זורקת נקראת «אין ראיה» ואינה מורידה דבר.
function pendPrune() {
  var m = pendAll(), marks = null, drop;
  try { marks = app.PEND_CFG.marks(); } catch (e) { console.error('[pend] הקידומות אינן נקראות — אין ניקוי', e); return 0; }
  if (!Array.isArray(marks) || !marks.length) { console.error('[pend] אין קידומות מוצהרות — אין ניקוי'); return 0; }
  drop = Object.keys(m).filter(function (k) {
    return !marks.some(function (p) { return typeof p === 'string' && p && k.indexOf(p) === 0; });
  });
  if (!drop.length) return 0;
  drop.forEach(function (k) { delete m[k]; });
  pendSave();
  try { lsLog('סימון שקידומתו אינה מוצהרת ירד', drop.join(' · '), 0); } catch (e1) { }
  console.warn('[pend] ' + drop.length + ' סימונים שקידומתם אינה מוצהרת ירדו');
  return drop.length;
}
function pendAlertDismiss() { _pendAlertDismissed = Date.now(); }
// בלי טעינה מחדש — בהחלפת הקשר הטעינה שייכת להקשר החדש.
function pendForget() { _pendMap = null; _pendDrawHold = {}; }

function pendAll() {
  if (_pendMap) return _pendMap;
  var v = null;
  try { var raw = lsGet(pendKeyName(), null); v = raw == null ? null : JSON.parse(raw); }
  catch (e) { v = null; }
  _pendMap = (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
  Object.keys(_pendMap).forEach(function (k) {
    var t = Number(_pendMap[k]);
    if (!isFinite(t) || t <= 0) delete _pendMap[k];
  });
  return _pendMap;
}

// כישלון כאן אינו שקט — lsSet מרימה באנר ורושמת ליומן.
function pendSave() {
  var m = pendAll();
  var keys = Object.keys(m);
  if (keys.length > PEND_MAX) {
    // רק הסימון יורד והרשומה נשארת — ובכל זאת נרשם ליומן, כי סימון שנעלם בלי אישור הוא מה שהמודול בא למנוע.
    keys.sort(function (a, b) { return m[a] - m[b]; });
    var drop = keys.slice(0, keys.length - PEND_MAX);
    drop.forEach(function (k) { delete m[k]; });
    try { lsLog('pend-overflow', drop.length + ' סימונים נגרעו (תקרה ' + PEND_MAX + ')', 0); } catch (e) { }
  }
  return lsSet(pendKeyName(), JSON.stringify(m));
}

// חותמת קיימת אינה נדרסת — אחרת עריכה חוזרת הייתה מאפסת את שעון ההתרעה לנצח.
// אבל כל כתיבה נרשמת ב-`_pendTouch` (רגע ומונה, בזיכרון): דחיפה שיצאה לפני הכתיבה אינה מורידה את הסימון שלה.
// בלי זה כתיבה שנעשתה בזמן שדחיפה באוויר אובדת — הדחיפה שלחה את הערך הישן ומחקה את הסימון של החדש.
var _pendTouch = {}, _pendSeq = 0;
function pendTouch(key) { _pendTouch[key] = { s: ++_pendSeq, t: Date.now() }; }
function pendMark(key) {
  if (!key) return 0;
  pendTouch(key);
  var m = pendAll();
  if (!m[key]) {
    m[key] = Date.now();
    pendHoldDraw(key, m[key]); pendScheduleFlush();
    pendSave(); pendRender();
  }
  return m[key];
}
function pendMarkMany(keys) {
  if (!keys || !keys.length) return;
  var m = pendAll(), now = Date.now(), ch = false;
  for (var j = 0; j < keys.length; j++) if (keys[j]) pendTouch(keys[j]);
  for (var i = 0; i < keys.length; i++) {
    if (keys[i] && !m[keys[i]]) { m[keys[i]] = now; pendHoldDraw(keys[i], now); ch = true; }
  }
  if (ch) { pendScheduleFlush(); pendSave(); pendRender(); }
}

function pendClear(key) {
  if (!key) return;
  var m = pendAll();
  delete _pendTouch[key];
  if (m[key]) { delete m[key]; delete _pendDrawHold[key]; pendSave(); pendRender(); pendRedrawSoon(); }
}
function pendClearMany(keys) {
  if (!keys || !keys.length) return;
  var m = pendAll(), ch = false;
  for (var i = 0; i < keys.length; i++) if (m[keys[i]]) { delete m[keys[i]]; delete _pendDrawHold[keys[i]]; ch = true; }
  if (ch) { pendSave(); pendRender(); pendRedrawSoon(); }
}

// כשל סמכותי — הכתיבה לא נכנסה, וסימון שנשאר היה מקבע את המונה ואת הניסיון החוזר לנצח.
function pendFailed(key) { pendClear(key); }

// ── ממתין למורשה ──
// שורה שהמשתמש המחובר אינו רשאי לכתוב (נכתבה בידי מי שהיה לפניו באותו מכשיר) אינה פסולה — היא נשארת ממתינה,
// ואינה נשלחת שוב בשמו: רק בהחלפת משתמש, בעלייה, או אחרי ההשהיה — הסשן החדש או ההרשאה יכולים להגיע אחרי ההחלפה.
var PEND_DENY_MS = 10 * 60 * 1000;
var _pendDenied = {}, _pendDenySaid = {}, _pendDenyTimer = null; // key ⟵ הרגע שממנו מותר לנסות שוב; בזיכרון בלבד
function pendDenied(key) { return _pendDenied[key] > Date.now() && pendHas(key); }
function pendDeniedAll() { var ks = Object.keys(pendAll()); return ks.length > 0 && ks.every(pendDenied); }
function pendDeny(key) {
  if (!_pendDenyTimer) _pendDenyTimer = setTimeout(function () { _pendDenyTimer = null; rtyNote(); }, PEND_DENY_MS + 1000);
  _pendDenied[key] = Date.now() + PEND_DENY_MS;
  pendReveal(key);
}

// prefix מגביל לקטגוריה אחת — דחיפה של מפתח אחד אינה מאשרת את השאר.
// שורה שנכתבה ב-t0 או אחריו נשארת ממתינה — הכתיבה האחרונה שלה לא הייתה בדחיפה (`_pendTouch`).
function pendConfirmPush(prefix, t0) {
  var m = pendAll(), ch = false, later = false;
  t0 = Number(t0) || 0;
  if (!t0) return;
  Object.keys(m).forEach(function (k) {
    if (prefix && k.indexOf(prefix) !== 0) return;
    if (_pendTouch[k] && _pendTouch[k].t >= t0) { later = true; return; }
    if (m[k] < t0) { delete m[k]; delete _pendDrawHold[k]; delete _pendTouch[k]; ch = true; }
  });
  if (ch) { pendSave(); pendRender(); pendRedrawSoon(); }
  if (later) { try { setTimeout(schedulePush, 0); } catch (e) { } }
}

function pendHas(key) { return !!pendAll()[key]; }
function pendSince(key) { return pendAll()[key] || 0; }
function pendCount() { return Object.keys(pendAll()).length; }
function pendOldest() {
  var m = pendAll(), keys = Object.keys(m), t = 0;
  for (var i = 0; i < keys.length; i++) if (!t || m[keys[i]] < t) t = m[keys[i]];
  return t;
}
function pendLateCount() {
  var m = pendAll(), keys = Object.keys(m), n = 0, cut = Date.now() - PEND_LATE_MS;
  for (var i = 0; i < keys.length; i++) if (m[keys[i]] < cut) n++;
  return n;
}

function pendFmtAge(ms) {
  if (!isFinite(ms) || ms < 0) ms = 0;
  var mi = Math.floor(ms / 60000);
  if (mi < 1) return 'פחות מדקה';
  if (mi < 60) return mi + ' דק׳';
  var h = Math.floor(mi / 60);
  if (h < 24) return h + ' שע׳';
  return Math.floor(h / 24) + ' ימים';
}

// ── תצוגה ──

// מחזירה מחרוזת ריקה כשאין מה להציג, כדי שאפשר לשרשר בלי תנאי.
function pendTag(key) {
  var t = pendDrawSince(key); // השהיית ציור — ולא pendSince
  if (!t) return '';
  var age = Date.now() - t, late = age > PEND_LATE_MS;
  var title = 'ממתין לסנכרון מאז ' + new Date(t).toLocaleString('he-IL') +
              ' (' + pendFmtAge(age) + ') — שמור במכשיר, טרם אושר בענן';
  return '<span class="pend-tag' + (late ? ' late' : '') + '" title="' + esc(title) + '">' +
         stIcon(late ? 'warn' : 'wait') + 'ממתין</span>';
}

// «פעולה אחת ממתינה» · «3 פעולות ממתינות» — המספר והפועל מתאימים זה לזה.
function pendPhrase(n) { return n === 1 ? 'פעולה אחת ממתינה לסנכרון' : n + ' פעולות ממתינות לסנכרון'; }
function pendCounterText() {
  var n = pendCount(), off = (typeof navigator !== 'undefined' && navigator && navigator.onLine === false);
  // ברשת שהמשיכה ממנה נכשלה — «המוצג הוא העותק שבמכשיר»; בלי רשת «אין רשת» כבר אומר זאת
  var head = off ? 'אין רשת' : (_plStale ? MSG_PULL_STALE : '');
  // כשהסרגל מוצג, n הוא הספירה הלוגית המלאה ולא רק מה שמותר לצייר.
  if (!n || !pendDrawCount()) return head;
  var late = pendLateCount();
  var s = (head && !(late && off) ? head + ' · ' : '') + pendPhrase(n);
  if (pendDeniedAll()) s += ' · ' + MSG_PEND_DENIED;
  var old = pendOldest();
  if (old) s += ' · מלפני ' + pendFmtAge(Date.now() - old);
  return s;
}

// הסרגל יושב מעל שורת הניווט התחתונה של האפליקציה, ולא מכסה אותה: נמדד כל רכיב קבוע שצמוד לתחתית המסך.
var _pendPlaceOn = false, _pendPlaceRaf = 0;
function pendPlace() {
  var bar = document.getElementById('pend-bar');
  if (!bar || bar.classList.contains('hidden')) return;
  var vh = window.innerHeight, lift = 0;
  document.querySelectorAll('nav, footer, [class*="bar"], [class*="nav"]').forEach(function (n) {
    if (n === bar || bar.contains(n) || n.contains(bar)) return;
    var cs = getComputedStyle(n);
    if (cs.position !== 'fixed' && cs.position !== 'sticky') return;
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    var r = n.getBoundingClientRect();
    if (!r.height || r.bottom < vh - 4 || r.top < vh / 2) return;
    lift = Math.max(lift, Math.round(vh - r.top));
  });
  bar.style.bottom = lift + 'px';
  bar.style.paddingBottom = lift ? '' : 'calc(8px + env(safe-area-inset-bottom, 0px))';
  if (!_pendPlaceOn) {
    _pendPlaceOn = true;
    var soon = function () {
      if (_pendPlaceRaf) return;
      _pendPlaceRaf = requestAnimationFrame(function () { _pendPlaceRaf = 0; pendPlace(); });
    };
    window.addEventListener('resize', soon, { passive: true });
    window.addEventListener('scroll', soon, { passive: true });
    document.addEventListener('transitionend', soon, true);
  }
}

function pendRender() {
  if (typeof document === 'undefined' || !document.body) return;
  var txt = pendCounterText(), bar = document.getElementById('pend-bar');
  if (!txt) { if (bar) bar.classList.add('hidden'); }
  else {
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'pend-bar';
      document.body.appendChild(bar);
    }
    var extra = '';
    try { if (typeof app.PEND_CFG === 'object' && app.PEND_CFG.extra) extra = app.PEND_CFG.extra() || ''; } catch (e) { }
    // האייקון לפי המצב: באיחור או בלי רשת — אזהרה, ואחרת — המתנה.
    var offNow = (typeof navigator !== 'undefined' && navigator && navigator.onLine === false);
    bar.innerHTML = stIcon(pendLateCount() || offNow || _plStale ? 'warn' : 'wait') + '<span>' + esc(txt + (extra ? ' · ' + extra : '')) + '</span>';
    bar.className = 'statusbar';
    pendPlace();
  }
  pendRenderAlert();
}

// ההתרעה נפרדת מהמונה בכוונה — מונה הוא מידע (פס מצב), וממתין מעל יממה הוא תקלה שדורשת פעולה (התרעה).
// הסגירה משתיקה אותה לשש שעות, ואז היא חוזרת אם התקלה עדיין שם.
function pendRenderAlert() {
  var late = pendLateCount();
  if (!late || (_pendAlertDismissed && (Date.now() - _pendAlertDismissed) < 6 * 60 * 60 * 1000)) { alertHide('pend'); return; }
  alertShow('pend', pendPhrase(late) + ' מעל 24 שעות — ' + (pendDeniedAll() ? MSG_PEND_DENIED : 'יש לבדוק את החיבור לאינטרנט') + '. הנתונים שמורים במכשיר בלבד.', pendAlertDismiss);
}

// רענון תקופתי — סף ה-24 שעות חייב להיחצות גם כשהמשתמש לא נגע בכלום.
// המפה נטענת מחדש בכל קריאה — מפתח הסימונים יכול לשאת את ההקשר; הטיימר והמאזינים נדרכים פעם אחת.
var _pendTick = null;
function pendBoot() {
  pendReload();
  if (_pendTick) return;
  _pendTick = setInterval(pendRender, 60000);
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('online', pendRender);
    window.addEventListener('offline', pendRender);
  }
}

// ── ניסיון חוזר בסנכרון ──
var RTY_BASE_MS = 15000;
var RTY_MAX_MS  = 60000;
var _rtyTimer = null, _rtyDelay = RTY_BASE_MS, _rtyBusy = false, _rtyWired = false;

function _rtyPending() {
  if (pendDeniedAll()) return false; // אין מה לשלוח בשם המשתמש הזה
  try { return !!(typeof app.RTY_CFG !== 'undefined' && app.RTY_CFG && app.RTY_CFG.pending && app.RTY_CFG.pending()); }
  catch (e) { return false; }
}
function _rtyOnline() {
  try { return typeof navigator === 'undefined' || navigator.onLine !== false; } catch (e) { return true; }
}
function _rtyVisible() {
  try { return typeof document === 'undefined' || document.visibilityState !== 'hidden'; } catch (e) { return true; }
}
// סכימה שהשתנתה אינה כשל חולף — לולאה שמנסה שוב מולה נראית למשתמש כאיטיות בלבד.
function rtyReady() { return !_staleSchema && _rtyPending() && _rtyOnline() && _rtyVisible(); }

function rtyStop() { if (_rtyTimer) { clearTimeout(_rtyTimer); _rtyTimer = null; } }

function rtyArm() {
  if (_rtyTimer || !rtyReady()) return false;
  _rtyTimer = setTimeout(_rtyFire, _rtyDelay);
  return true;
}

function _rtyFire() {
  _rtyTimer = null;
  rtyKick();
}

// כל החלטה לנסות עוברת כאן — בדיקות מפוזרות הן מקומות שבהם תנאי נשכח.
// מה שאינו מוכן אינו נדרך — online ו-visibilitychange מעירים אותו.
function rtyKick() {
  if (_rtyBusy) return Promise.resolve(false);
  if (!rtyReady()) { rtyStop(); return Promise.resolve(false); }
  _rtyBusy = true;
  rtyStop();
  var p;
  try { p = Promise.resolve(app.RTY_CFG.flush()); } catch (e) { p = Promise.reject(e); }
  var grow = function () { _rtyDelay = Math.min(_rtyDelay * 2, RTY_MAX_MS); };
  return p.then(function () { if (_rtyPending()) grow(); else _rtyDelay = RTY_BASE_MS; }, grow)
          .then(function () { _rtyBusy = false; rtyArm(); return true; });
}

function rtyNote() { _rtyDelay = RTY_BASE_MS; rtyArm(); }

function rtyBoot() {
  if (!_rtyWired) {
    _rtyWired = true;
    try {
      window.addEventListener('online', function () { _rtyDelay = RTY_BASE_MS; rtyKick(); });
      document.addEventListener('visibilitychange', function () {
        if (_rtyVisible()) { _rtyDelay = RTY_BASE_MS; rtyKick(); }
      });
    } catch (e) { console.warn('[rty] wiring', e); }
  }
  rtyArm();
}

// ── מנגנון המשיכה ──
var PL_FALLBACK_MS = 60000; // אין שורת חותמת בענן - משיכה מלאה אחת לדקה
// כשל המשיכה מסומן גלוי — בפס המצב, אחד לכל המסכים: הבדיקה המחזורית מסמנת ומנקה, וכך גם משיכה של מסך (pullStale)
var _plStale = false;
function pullStale(bad) {
  if (_plStale === !!bad) return;
  _plStale = !!bad;
  pendRender();
}
var _plTimer = null, _plBusy = false, _plFullAt = 0, _plWired = false;
// הרגע האחרון שבו הבדיקה המחזורית אישרה שהמראה זהה לענן — אחרי משיכה מלאה, או חותמת שלא השתנתה מאז.
var _plOkAt = 0;
// טרי — הבדיקה המחזורית אישרה בתוך ms; פעולה שצריכה נתון טרי (בדיקת כפילות) אינה מושכת שוב.
function plFreshWithin(ms) { return _plFullAt > 0 && Date.now() - _plOkAt <= ms; }
function plForget() { _plFullAt = 0; _plOkAt = 0; }

// חותמת מהענן: מספר, מחרוזת JSON של מספר, או כל דבר אחר - 0.
function plNum(v) {
  if (v === null || v === undefined) return 0;
  if (typeof v === 'number') return Math.floor(v) || 0;
  try { var p = JSON.parse(v); if (typeof p === 'number') return Math.floor(p) || 0; } catch (e) { }
  return parseInt(v, 10) || 0;
}

function _plSeen() { try { return plNum(app.PL_CFG.seen()); } catch (e) { return 0; } }

// מקדמת קודם את החותמת המקומית, כדי שהתקתוק הבא לא ימשוך מלא בגלל שינוי של המכשיר הזה.
// כשל בכתיבת החותמת אינו מפיל את הכתיבה שקדמה לה — הנתון כבר בענן.
function plTouch(ts) {
  var t = plNum(ts) || Date.now();
  try { app.PL_CFG.note(t); } catch (e) { }
  return plStampWrite(t).then(function () { return t; });
}

// כותב אחד וקורא אחד — updated_at הוא not null, וכותב שני שנבדל בעמודה נכשל בכל כתיבה.
// הלקוח והטבלה נלכדים בשורה הראשונה — אחרי ההמתנה ההקשר יכול להתחלף.
var PL_STAMP_KEY = 'last_changed';
function plStampWrite(ts) {
  var c, tbl;
  try { c = app.PL_CFG.client(); tbl = app.PL_CFG.table(); } catch (e) { c = null; }
  if (!c || !tbl) return Promise.resolve({ ok: false });
  var row = { key: PL_STAMP_KEY, value: JSON.stringify(plNum(ts)), updated_at: Date.now() };
  var fail = function (e) {
    console.warn('[pl] כתיבת החותמת נכשלה', tbl, e && e.message ? e.message : e);
    return { ok: false, error: e };
  };
  try {
    return netTimeout(c.from(tbl).upsert(row, { onConflict: 'key' })).then(function (r) {
      if (!r || r.error) return fail(r && r.error);
      return { ok: true };
    }, fail);
  } catch (e) { return Promise.resolve(fail(e)); }
}
// ts: null פירושו שאין שורת חותמת, ו-ok: false שאין ראיה — כשל שנקרא «אין שורה» היה מפעיל משיכה מלאה על כל תקלה.
function plStampRead() {
  var c, tbl;
  try { c = app.PL_CFG.client(); tbl = app.PL_CFG.table(); } catch (e) { c = null; }
  if (!c || !tbl) return Promise.resolve({ ok: false, ts: null });
  try {
    return netTimeout(c.from(tbl).select('value').eq('key', PL_STAMP_KEY).maybeSingle())
      .then(function (r) {
        if (!r || r.error) return { ok: false, ts: null };
        return { ok: true, ts: r.data ? plNum(kvParse(PL_STAMP_KEY, r.data.value).value) : null };
      }, function () { return { ok: false, ts: null }; });
  } catch (e) { return Promise.resolve({ ok: false, ts: null }); }
}

function _plFull() {
  var done = function (v) { _plBusy = false; return v; };
  try {
    return Promise.resolve(app.PL_CFG.pull()).then(
      function () { _plFullAt = _plOkAt = Date.now(); eraNotePull(); pullStale(false); return done(true); },
      function () { pullStale(true); return done(false); });
  } catch (e) { return Promise.resolve(done(false)); }
}

function plStop() { if (_plTimer) { clearInterval(_plTimer); _plTimer = null; } }

function plTick() {
  if (_plBusy || _staleSchema) return Promise.resolve(false);
  var live; try { live = !!app.PL_CFG.active(); } catch (e) { live = false; }
  if (!live) return Promise.resolve(false);
  _plBusy = true;
  var done = function (v) { _plBusy = false; return v; };
  var p;
  try { p = plStampRead(); } catch (e) { p = Promise.reject(e); }
  return p.then(function (r) {
    if (!r || !r.ok) { pullStale(true); return done(false); }
    try { app.PL_CFG.ok(); } catch (e) { }
    if (r.ts === null || r.ts === undefined) {
      if (Date.now() - _plFullAt >= PL_FALLBACK_MS) return _plFull();
      return done(false);
    }
    var ts = plNum(r.ts);
    if (ts > _plSeen()) { try { app.PL_CFG.note(ts); } catch (e) { } return _plFull(); }
    _plOkAt = Date.now();
    eraNotePull();
    pullStale(false);
    return done(false);
  }, function () { pullStale(true); return done(false); });
}

function plBoot() {
  if (!_plWired) {
    _plWired = true;
    try { window.addEventListener('online', function () { plTick(); }); }
    catch (e) { console.warn('[pl] wiring', e); }
  }
  if (_plTimer || _staleSchema) return false;
  var ms = 0;
  try { ms = parseInt(app.PL_CFG.every, 10) || 0; } catch (e) { ms = 0; }
  if (!ms) ms = 3000;
  _plTimer = setInterval(function () { plTick(); }, ms);
  plTick();
  return true;
}

// ── שכבת הדחיפה ──
// מנה שנכשלה נדחפת שוב שורה-שורה — כתיבת מנה היא הכל-או-כלום.
// rows שמחזירה null מדלגת — טבלה שלא נטענה אינה נדחפת.
var _pushTimer = null, _eraHoldSaid = false;

// נדחף רק מה שמסומן ⏳ — הסימון הוא הראיה שהרשומה טרם עלתה, והעידן כבר נשען עליו.
// האפליקציה מוסרת את הרשומות המקומיות ואת מפתח הסימון בלבד; השוואה לחותמות הענן הייתה מקור אמת שני.
function pushPending(t, ctx) {
  return Promise.resolve(app.PUSH_CFG.rows(t, ctx)).then(function (rows) {
    if (!Array.isArray(rows)) return null;
    return rows.filter(function (r) {
      var k = r ? app.PUSH_CFG.key(t, r) : null;
      return k != null && pendHas(k);
    });
  });
}

// תשובה שנושאת error אינה זורקת מעצמה — הבדיקה שלה היא כאן.
function pushRow(t, rows) {
  return Promise.resolve(app.PUSH_CFG.send(t, rows)).then(function (res) {
    if (res && res.error) throw res.error;
    return rows.length;
  });
}

// כשל רשת משאיר את הסימון וננסה שוב; כשל סמכותי (ולידציה, מפתח זר, הרשאה, סכימה) יחזור לנצח, ולכן הסימון יורד והסיבה נרשמת.
// עותק שאינו תקף אינו נדחף — הוא נרשם ונזרק בעידן, ושורה ממנו הייתה מחזירה נתון שנמחק או נופלת על הסכימה.
// עד שעידן הענן נקרא בעלייה הזו — אין ראיה שהקוד אינו ישן, והדחיפה ממתינה וקוראת שוב.
// בקשה בלי סשן, או בסשן שפג — anon אינו נושא הרשאה בשום טבלה (42501 «permission denied»), ואסימון פגום או שפג נדחה ב-PGRST301/302/303 («JWT expired»).
// זו אינה הכרעה על השורה, ולא «new row violates row-level security» — שם המשתמש המחובר אינו רשאי (`userDenied`).
function noSession(e) {
  var c = String((e && e.code) || ''), m = String((e && e.message) || '');
  return (c === '42501' && /permission denied for/.test(m)) || /^PGRST30[123]$/.test(c) || /jwt expired/i.test(m);
}
// המסד ענה שהמשתמש המחובר אינו רשאי לכתוב את השורה — הכרעה עליו, ולא על השורה.
function userDenied(e) {
  return String((e && e.code) || '') === '42501' && /row-level security/.test(String((e && e.message) || ''));
}
// בלי סשן אין דחיפה — הממתינים נשארים, ונדחפים כשהוא נוצר.
function pushTable(t, ctx) {
  return sbSession(app.PL_CFG.client()).then(function (has) {
    return has ? _pushTable(t, ctx) : { ok: false, still: [], n: 0 };
  });
}
function _pushTable(t, ctx) {
  if (_eraCloud === undefined) { eraKick(); return Promise.resolve({ ok: false, still: [], n: 0 }); }
  if (!eraValid()) {
    if (!_eraHoldSaid) { _eraHoldSaid = true; console.warn('[push] העותק המקומי אינו תקף — הדחיפה ממתינה לעידן'); }
    return Promise.resolve({ ok: false, still: [], n: 0 });
  }
  var ep0 = ctxEpoch();
  var seq0 = _pendSeq; // המצב שנשלח — כל כתיבה אחרי הרגע הזה אינה בדחיפה הזו
  return pushPending(t, ctx).then(function (rows) {
    if (!rows) return { ok: false, still: [], n: 0 };
    // מה שממתין למורשה אינו נשלח, ונמסר כממתין — אחרת הניקוי שאחרי הדחיפה היה מוריד את הסימון.
    var still = rows.map(function (r) { return app.PUSH_CFG.key(t, r); }).filter(pendDenied);
    if (still.length) rows = rows.filter(function (r) { return !pendDenied(app.PUSH_CFG.key(t, r)); });
    if (!rows.length) return { ok: !still.length, still: still, n: 0 };
    var n = 0, bad = 0, i = 0, later = false, rejected = [], why = '';
    // השורה עלתה — אבל אם נכתבה שוב מאז שנלקח המצב, הסימון נשאר, והדחיפה הבאה שולחת את החדש.
    function won(row) {
      var k = app.PUSH_CFG.key(t, row);
      n++;
      if (k == null) return;
      if (_pendTouch[k] && _pendTouch[k].s > seq0) { later = true; return; }
      pendClear(k);
    }
    function lost(row, e) {
      var k = app.PUSH_CFG.key(t, row);
      console.warn('[push] ' + t, e && (e.message || e));
      // בלי סשן תקף — הכתיבה לא הוכרעה: השורה נשארת ממתינה ונדחפת אחרי הכניסה, כמו בכשל רשת.
      if (isNetErr(e) || noSession(e)) { if (k != null) { still.push(k); pendReveal(k); } }
      else if (userDenied(e)) {
        if (k != null) {
          still.push(k);
          if (!ctxStale(ep0)) pendDeny(k); // תשובה למשתמש שכבר הוחלף אינה דוחה את מי שבא אחריו
          if (!_pendDenySaid[k]) { _pendDenySaid[k] = 1; rejected.push(k); }
        }
        if (!why) why = errMsg(e);
      }
      else { bad++; if (k != null) { pendFailed(k); rejected.push(k); } if (!why) why = errMsg(e); }
    }
    // המנה נדחתה ואיננו יודעים איזו שורה פגומה — כל שורה נשלחת לבדה, והפגומה אינה חוסמת את התקינות.
    function solo(part, j) {
      if (j >= part.length) return Promise.resolve();
      var row = part[j];
      return pushRow(t, [row]).then(function () { won(row); },
                                    function (e) { lost(row, e); })
        .then(function () { return solo(part, j + 1); });
    }
    function batch() {
      if (i >= rows.length) return Promise.resolve();
      var part = rows.slice(i, i + app.PUSH_CFG.chunk);
      i += part.length;
      return pushRow(t, part).then(function () { part.forEach(won); },
                                   function (e) {
          if (!noSession(e)) return solo(part, 0);
          // סשן שפג או בוטל — כל השורות ייפלו כמותה, ולכן אף אחת אינה נשלחת לבדה
          part.concat(rows.slice(i)).forEach(function (r) { lost(r, e); });
          i = rows.length;
        })
        .then(batch);
    }
    return batch().then(function () {
      // הדחייה והסיבה נרשמות ביומן, שורה אחת לטבלה — בלעדיה השורה נעלמת או ממתינה בשקט ואיש אינו יודע; ממתין למורשה — פעם אחת לעלייה.
      if (rejected.length) { try { logAction('push_reject', t, rejected.length, { keys: rejected.slice(0, 100), error: why }); } catch (e) { } }
      // בלי קידום החותמת הדחיפה נשארת בלתי-נראית למכשירים האחרים — הם מושכים רק כשהיא מתקדמת.
      if (n) plTouch();
      if (later) { try { setTimeout(schedulePush, 0); } catch (e) { } }
      return { ok: !still.length && !bad, still: still, n: n };
    });
  });
}

// הסדר ב-PUSH_CFG.tables שומר על המפתח הזר — האב נכתב לפני הבן; כשל בטבלה אחת אינו עוצר את הבאות.
function pushDirty(ctx) {
  var acc = [], ok = true, n = 0, i = 0;
  function step() {
    if (i >= app.PUSH_CFG.tables.length) return Promise.resolve({ ok: ok, still: acc, n: n });
    return pushTable(app.PUSH_CFG.tables[i++], ctx).then(function (r) {
      acc = acc.concat(r.still);
      n += r.n;
      if (!r.ok) ok = false;
      return step();
    });
  }
  return step();
}

// ההשהיה מתחילה מחדש בכל כתיבה — שתי שמירות רצופות הן מחזור אחד, והרשומה כבר מסומנת לפני ההשהיה.
function schedulePush() {
  rtyNote();
  if (_pushTimer) clearTimeout(_pushTimer);
  // ההקשר נלכד בקביעת המועד ולא בהתעוררות — ההקשר יכול להתחלף בתוך ההשהיה.
  var _ep = ctxEpoch();
  _pushTimer = setTimeout(function () {
    _pushTimer = null;
    if (ctxStale(_ep)) return;
    app.PUSH_CFG.run();
  }, app.PUSH_CFG.delay);
}

// ── עידן הנתונים ──
// זו הפעולה ההרסנית היחידה — נתון שלא נדחף ונזרק אבוד, ולכן אין זריקה בלי רשת ובלי ראיה.
// עותק שאינו תקף — עידנו ישן מהקוד או מהענן — אינו נדחף: הממתין נרשם ביומן, ורק אחר כך נזרק.
var ERA_CLOUD_KEY = 'data_era';
// ברישום ביומן — שדה שנראה כסוד אינו עוזב את המכשיר.
var ERA_SECRET_RX = /pass|secret|token/i;
// כתיבת חותמת המשיכה מוגבלת — הבדיקה המחזורית רצה כל שלוש שניות, והחותמת נמדדת בימים.
var ERA_PULLED_EVERY_MS = 60 * 60 * 1000;
// undefined — טרם נקרא בעלייה הזו; null — הענן אינו נושא עידן, ואינו חוסם.
var _eraCloud;
var _eraBusy = false, _eraDone = false, _eraWired = false;
// הסימן הוא חותמת ולא מונה — מספר סידורי אינו אומר מה נוקה ומתי.
function eraResetKey(prefix) { return String(prefix == null ? '' : prefix) + 'era_reset'; }
function eraStamp(now) {
  return new Date(typeof now === 'number' && isFinite(now) ? now : Date.now()).toISOString();
}
// ההשוואה נכשלת סגור — ערך שאינו מספר אינו «הענן חדש», וזריקה על סמך כשל מוחקת נתונים.
function eraBehind(local, cloud) {
  var c = Number(cloud), l = Number(local);
  if (!isFinite(c) || !isFinite(l)) return false;
  return c > l;
}
// התקנה טרייה נושאת את עידן הקוד — אין בה עותק ישן, ואפס היה זורק אותה בעלייה הראשונה.
function eraLocalKey() { return app.ERA_CFG.prefix + 'era'; }
function eraPulledKey() { return app.ERA_CFG.prefix + 'era_pulled'; }
// המרשם קורא את המפתחות מכאן — שם מוקלד במקום שני מתיישן, והניקוי בעלייה מוחק אותו.
function eraKeys() { return [eraLocalKey(), eraResetKey(app.ERA_CFG.prefix), eraPulledKey()]; }
function eraLocal() {
  var v = parseInt(lsGet(eraLocalKey(), ''), 10);
  return isFinite(v) ? v : app.DATA_ERA;
}
function eraSave(era) {
  lsSet(eraLocalKey(), String(era));
  lsSet(eraResetKey(app.ERA_CFG.prefix), JSON.stringify(eraStamp()));
}
// חותמת המשיכה המלאה האחרונה, או של בדיקה מחזורית שראתה שאין מה למשוך — שניהם «העותק ראה את הענן».
function eraNotePull(force) {
  try {
    var now = Date.now(), was = Number(lsGet(eraPulledKey(), '')) || 0;
    if (force || now - was >= ERA_PULLED_EVERY_MS) lsSet(eraPulledKey(), String(now));
  } catch (e) { console.warn('[era] חותמת המשיכה', e); }
}
// עותק שאינו תקף: עידנו ישן מעידן הקוד או מעידן הענן — צורת הרשומה השתנתה, וקוד ישן נושא עידן ישן ורואה את עותקו תקף —
// או שלא נמשך בחלון המצבות — המסד גרע מצבה שהייתה עוצרת רשומה שנמחקה, והדחיפה הייתה מחזירה אותה.
// חותמת חסרה אינה ראיה — עותק שנוצר לפני החותמת נבדק בעידנו.
function eraTarget() { return Math.max(Number(app.DATA_ERA), _eraCloud == null ? -Infinity : _eraCloud); }
function eraValid() {
  if (eraLocal() < eraTarget()) return false;
  var was = Number(lsGet(eraPulledKey(), '')) || 0;
  return !(was && Date.now() - was > TOMB_TTL_MS);
}
// כל אפליקציה נושאת מספר עידן משלה — צורת השורה נבדלת, ומספר משותף היה זורק על שינוי שלא נעשה כאן.
// הקריאה אינה ב-single — שם שורה שאינה קיימת מסומנת כשגיאה, ומסד בלי עידן הוא המצב הרגיל.
// כשל רשת — undefined: אין ראיה, והקריאה חוזרת; ערך שאינו מספר — null, כמו מסד בלי עידן.
function eraCloudRead() {
  var c = app.ERA_CFG.client(), eraTbl = app.ERA_CFG.table();
  // לקוח שטרם נבנה — אין ראיה, והדחיפה הבאה קוראת שוב.
  if (!c) return Promise.resolve(undefined);
  if (!eraTbl) return Promise.resolve(null);
  return netTimeout(c.from(eraTbl).select('value').eq('key', ERA_CLOUD_KEY).maybeSingle())
    .then(function (r) {
      if (r && r.error && isNetErr(r.error)) return undefined;
      if (!r || r.error || !r.data) return null;
      var pr = kvParse(ERA_CLOUD_KEY, r.data.value);
      var n = pr.ok && pr.value != null ? Number(pr.value) : NaN;
      return isFinite(n) ? n : null;
    }, function () { return undefined; });
}
// הממתין כמות שהוא במכשיר: המפתח, רגע הסימון והרשומה שמזהה הסימון מוצא במרחב האפליקציה.
// המזהה הוא מה שאחרי הקידומת המוצהרת — client_id, או key בטבלת הגדרות; רשומה שלא נמצאה נרשמת בלי גוף.
function _eraClean(r) {
  var out = {};
  Object.keys(r).forEach(function (f) { if (!ERA_SECRET_RX.test(f)) out[f] = r[f]; });
  return out;
}
// כל מפות הממתינים של האפליקציה — סימונים פר-הקשר נזרקים יחד עם העותק, ולכן נרשמים כולם.
function _eraPendKeys() {
  var ks = null;
  try { ks = (typeof app.PEND_CFG.keys === 'function') ? app.PEND_CFG.keys() : null; } catch (e) { ks = null; }
  return (Array.isArray(ks) && ks.length) ? ks : [pendKeyName()];
}
function _eraPendMap(lk) {
  if (lk === pendKeyName()) return pendAll();
  try { var v = JSON.parse(lsGet(lk, null) || '{}'); return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {}; }
  catch (e) { return {}; }
}
function eraPendingRows() {
  var m = {}, marks = [], found = {};
  _eraPendKeys().forEach(function (lk) {
    var pm = _eraPendMap(lk);
    Object.keys(pm).forEach(function (k) { m[k] = pm[k]; });
  });
  try { marks = app.PEND_CFG.marks() || []; } catch (e) { marks = []; }
  var ids = {};
  Object.keys(m).forEach(function (k) {
    var p = marks.filter(function (x) { return typeof x === 'string' && x && k.indexOf(x) === 0; })
                 .sort(function (a, b) { return b.length - a.length; })[0];
    ids[k] = p ? k.slice(p.length) : k;
  });
  try {
    lsKeys().forEach(function (lk) {
      if (lk.indexOf(app.ERA_CFG.prefix) !== 0) return;
      var v = null;
      try { v = JSON.parse(lsGet(lk, null)); } catch (e1) { return; }
      var rows = Array.isArray(v) ? v : (v && Array.isArray(v.rows) ? v.rows : null);
      if (!rows) return;
      rows.forEach(function (r) {
        if (!r || typeof r !== 'object') return;
        Object.keys(ids).forEach(function (k) {
          if (found[k]) return;
          if (String(r.client_id) === ids[k] || String(r.key) === ids[k]) found[k] = { ls: lk, row: _eraClean(r) };
        });
      });
    });
  } catch (e) { console.warn('[era] סריקת העותק המקומי', e); }
  return Object.keys(m).map(function (k) {
    return { key: k, since: m[k], ls: found[k] ? found[k].ls : null, row: found[k] ? found[k].row : null };
  });
}
// קריאה בלבד מהדיסק — רצה בעלייה לפני שמפת ההקשר נטענה, וטעינה שלה כאן הייתה נלכדת בהקשר הלא נכון.
function eraPendAny() {
  return _eraPendKeys().some(function (lk) {
    var v = null;
    try { v = JSON.parse(lsGet(lk, null) || '{}'); } catch (e) { return true; }
    return !!v && typeof v === 'object' && Object.keys(v).length > 0;
  });
}
lsWire({ pending: eraPendAny });
// הזריקה: מחיקת העותק והממתינים, העידן נכתב, והמשיכה המלאה ממלאת.
// המחיקה קודמת לכתיבה — זריקה שנקטעת משאירה עידן ישן והעלייה הבאה זורקת שוב; הסדר ההפוך משאיר מכשיר חצי-ריק שסבור שהוא מעודכן.
// ERA_CFG.wipe — מה שהאפליקציה מחזיקה מעבר למראה (זיכרון שנבנה ממנה, מפתחות של הקשר שאינו פתוח); בלעדיו — המראה לבדה.
function _eraWipe(era) {
  mirrorWipe();
  if (typeof app.ERA_CFG.wipe === 'function') app.ERA_CFG.wipe();
  _eraPendKeys().forEach(function (lk) { if (lk !== pendKeyName()) lsSet(lk, '{}'); });
  var m = pendAll();
  Object.keys(m).forEach(function (k) { delete m[k]; });
  _pendDrawHold = {};
  pendSave(); pendRender();
  eraSave(era);
  return Promise.resolve(app.ERA_CFG.refresh()).then(function (v) { eraNotePull(true); return v; });
}
// עותק שאינו תקף אינו נדחף; הממתין נרשם ב-sh_sync_log, ורק רישום שהצליח מתיר את הזריקה.
function eraDiscard(ep) {
  if (!navigator.onLine) return Promise.resolve(false);
  var rows = eraPendingRows(), era = eraTarget();
  var logged = !rows.length ? Promise.resolve(true)
    : Promise.resolve(app.ERA_CFG.log('era_discard', rows.map(function (r) {
        return { key: r.key, details: { since: r.since, ls: r.ls, row: r.row } };
      })));
  return logged.then(function (ok) {
    if (!ok || ctxStale(ep)) return false;
    console.log('[era] עותק שאינו תקף — ' + rows.length + ' ממתינים נרשמו, העותק נזרק ונמשך מלא');
    return _eraWipe(era).then(function () { return true; });
  }, function () { return false; });
}
// פעם אחת לעלייה ולא בבדיקה המחזורית, ושוב בחזרת הרשת ובכל דחיפה עד שהוכרע — קידום עידן הוא פעולת מנהל נדירה.
// ההקשר נלכד לפני הקריאה ונבדק אחריה — מחזור שמתעורר בהקשר אחר היה זורק את העותק של האחר.
function eraKick() {
  if (!_eraWired) {
    _eraWired = true;
    try { window.addEventListener('online', function () { eraKick(); }); }
    catch (e) { console.warn('[era] wiring', e); }
  }
  if (_eraDone || _eraBusy) return Promise.resolve(false);
  _eraBusy = true;
  var ep = ctxEpoch();
  var p = eraCloudRead().then(function (cloud) {
    if (cloud === undefined || ctxStale(ep)) return false;
    _eraCloud = cloud;
    if (eraValid()) { _eraDone = true; return true; }
    if (eraBehind(eraLocal(), cloud)) console.log('[era] עידן ' + cloud + ' בענן — העותק המקומי אינו נדחף');
    return eraDiscard(ep).then(function (threw) { if (threw) _eraDone = true; return threw; });
  });
  return p.then(function (v) { _eraBusy = false; if (v) schedulePush(); return v; },
                function () { _eraBusy = false; return false; });
}

// ייצוא בשם ולא default — שם שנעלם נשבר בטעינה, ו-default היה נבלע בשקט.
export { newClientId, idEq, mergeCore, mergeWinner, tombAt, tombInherit, tombKill, TOMB_TTL_MS,
         prunePastTombstones, tombPruneMerged, tombBoot, ctxEpoch,
         ctxSwitch, ctxStale, _rowsPaged, eraNotePull, afterSave, eraKeys, eraKick,
         errToast, pendAlertDismiss, pendAll, pendBoot,
         pendClearMany, pendConfirmPush, pendCount, pendFailed, pendForget,
         pendHas, pendMark, pendMarkMany, pendRender, pendTag,
         PL_STAMP_KEY, plBoot, plForget, plStampRead, plStampWrite,
         plFreshWithin, plTick, plTouch, pullStale, pushDirty, pushTable,
         rtyBoot, rtyKick, rtyNote, runSave, sbWatch, schedulePush };

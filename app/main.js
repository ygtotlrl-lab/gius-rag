// app/main.js — העלייה, הקליפה, מפת הפעולות והניווט
import { appConfigure, dayToday, getDeviceId, uniqHas,
         netTimeout } from '../core/util.js';
import { afterSave, eraKeys, errToast, idEq, newClientId, pendCount, pendRender,
         runSave, sbWatch, schedulePush, tombKill } from '../core/sync.js';

import { lsOpen } from '../core/storage.js';
import { MIRROR, mirrorKey, mirrorTables } from '../core/mirror.js';
import { logAwait } from '../core/log.js';
import { bootRun } from '../core/boot-run.js';
import { GAUTH_ACTIONS, gauthAccountOpen, gauthClientOpts, gauthGate, gauthHeaders, gauthIsAdmin, gauthUser } from '../core/gauth.js';
import { actWire, alertClose, ask, closeAsk, closeModal, comboFocus, comboInput, comboMake, comboMore, comboPick, dragCancel, dragDown, dragMove,
         dragUp, esc, goTake, lookupSeed, modalDismiss, openModal, scrollKeep, scrollPut, shellBare, swApply, swHideUpdate, toast, uiNoDialog } from '../core/ui.js';
import { KV_TABLE, MORE, MSG_DELETE_ACT, MSG_REMOVE_ACT, MSG_DEL_DONOR, MSG_DEL_LOOKUP,
         MSG_DEL_NOTE, MSG_DEL_DED, MSG_DEL_PAY, MSG_DEL_PLAN, MSG_DEL_PLEDGE, MSG_DEL_TASK,
         MSG_NEED_VALUE, MSG_VALUE_EXISTS, PUSH_TABLES, SUPABASE_ANON_KEY, SUPABASE_URL, TABLES,
         TABS, APP_FIRST_MONTH, MSG_DELETED, MSG_GOAL_BONUS_SAVED, MSG_GOAL_DEFAULT_SAVED, MSG_REMOVED, MSG_SAVED_OK, MSG_TASK_SAVED, TTL_MORE } from './constants.js';
import { S, shell, state } from './state.js';
import { $, applyMirrorToState, donorById, donorNewCancel, donorNewSave, initials, listDef, lookupById,
         lookupPut, lookupRows, mirrorHasData, monthKeyOf, pendRowKey, pledgeById, rowPendingKey,
         shiftMonth, softDelete, stripRows, syncNow, tableMeta, update, viewBare } from './domain.js';
import { icon } from './icons.js';
import { STEPS_ACTIONS } from '../core/steps.js';
import { cheerCheck, cheerMonth } from './cheer.js';
import { motionHeld, motionLeft } from './motion.js';
import { viewDash } from './screens/dash.js';
import { journalBody, journalShare, viewJournal } from './screens/journal.js';
import { DATEPAIR_ACTIONS } from '../core/datepair.js';
import { cardDial, cardNoteSave, datesToggle, datesAdd, datesAlsoRm, datesDel, datesEdit, datesOff, dxShowAuto, dxShowFree, cardRowsHTML, cardShare, formDonor, methodPick, payAfter, payNew, formPay, formPledge, pSoSync, saveDonor, savePay, savePledge, soSync,
         soClrDraw, soClrPick, soFreeToggle, soUneqToggle, viewCards } from './screens/cards.js';
import { formPlan, formSuggest, planShare, savePlan, saveSuggest, viewPlan } from './screens/plan.js';
import { dtClear, dtDay, dtDone, dtDow, dtInput, dtMon, dtToggle, formTask, saveTask, subAdd, subEdDot, subRm, taskStep, taskSubToggle, tasksBodyHTML, tasksShare, tasksStarRefresh, tasksStarred, viewTasks } from './screens/tasks.js';
import { closeNoteFull, formNote, noteColorPick, viewNotes } from './screens/notes.js';
import { formCfg, formDed, formEv, saveCfg, saveDed, saveEv, scrAllToggle, scrPause, scrVipPause, scrLinkCopy, scrLiveMount, scrViewPut, scrWeekAll, viewScreen } from './screens/screen.js';
import { formTargetBonus, formTargetDefault, lookupForm, saveTargetBonus, saveTargetDefault,
         viewSettings } from './screens/settings.js';

// ── החיווט ──
// החיווט נמסר בשומרי קריאה — ה-CFG מוגדרים בהמשך, והשומר קורא אותם בזמן הקריאה ולא בזמן המסירה.
appConfigure({
  get LOG_CFG() { return LOG_CFG; },
  get DEV_CFG() { return DEV_CFG; },
  get DOM_ACTIONS() { return DOM_ACTIONS; },
  get GAUTH_CFG() { return GAUTH_CFG; },
  get NOTIFY_CFG() { return NOTIFY_CFG; },
  get ERA_CFG() { return ERA_CFG; },
  get LOOKUP_CFG() { return LOOKUP_CFG; },
  get LS_CFG() { return LS_CFG; },
  get MIRROR_CFG() { return MIRROR_CFG; },
  get PEND_CFG() { return PEND_CFG; },
  get PL_CFG() { return PL_CFG; },
  get PUSH_CFG() { return PUSH_CFG; },
  get RTY_CFG() { return RTY_CFG; },
  get saveRefresh() { return saveRefresh; }
});

// הכניסה עם Google (core/gauth.js) — הלקוח של האפליקציה, וכרטיס החשבון בצורת שאר הכרטיסים;
// וההתראות (core/push.js) — המשתמש מזוהה מול השער באסימון הסשן
var GAUTH_CFG = {
  title: 'גיוס רמת אביב ג׳', // בבקשת הגישה — להבדיל מגיוס
  sb: function () { return S.sb; },
  card: function (title, inner) { return '<section class="card ga-card"><h2>' + esc(title) + '</h2>' + inner + '</section>'; }
};
var NOTIFY_CFG = {
  auth: async function () { return { headers: await gauthHeaders() }; },
  user: function () { return gauthUser(); }
};

// הרשימות לסידור — השורות והכתיבה של גיוס, והזריעה והסידור בליבה; הכתיבה המקומית כבר דורכת את הדחיפה.
var LOOKUP_CFG = {
  rows:   function (kind) { return lookupRows(kind); },
  put:    function (row) { lookupPut(row); },
  after:  function () { schedulePush(); },
  render: function () { render(); }
};

// tables היא פונקציה ולא מערך — TABLES מוצהר אחרי הבלוק, וקריאה בו כאן הייתה מקבלת undefined.
// טבלה שאינה נדחפת מוכרזת ב-noPush עם המסלול שדוחף אותה — רשומת אב או סוד.
var MIRROR_CFG = {
  prefix: self.APP.prefix + 'mirror_',
  tables: function () { return TABLES.map(function (m) { return m.t; }); },
  // ריק ומוצהר — שדה חסר נקרא «לא נשאל», וריק נקרא «נמדד ואין».
  noPush: [],
  empty:  function () { return []; },
  clean:  function (t, rows) { return stripRows(t, rows); },
  fail:   function (where, e) { console.error('[mirror] ' + where, e); },
};

var LS_CFG = {
  // cachePrefix נגזר משם האפליקציה שבתצורה ולא מקידומת האחסון — שם אחסון שישתנה היה מחזיר רשימה ריקה, והבאנר היה חוזר בכל טעינה.
  cachePrefix: self.APP.id + '-',
  logKey: 'g_ls_log',
  // הסימן נושא את תחילית האפליקציה — ה-origin משותף, וסימן אחד היה נדרס בכל דחייה.
  dismissKey: 'g_sw_dismissed',
  // מפתח שאינו במרשם נמחק בעלייה.
  keys: function () {
    return [LS_CFG.logKey, LS_CFG.dismissKey, DEV_CFG.key, PEND_CFG.key,
            LOG_CFG.logQueueKey]
      .concat(eraKeys(), mirrorTables().map(mirrorKey));
  }
};

// האפליקציה בפרויקט Supabase נפרד — ולכן sh_sync_log נוצרת בקובץ הסכימה שלה.
var LOG_CFG = {
  client: function () { return S.sb; },
  logQueueKey: 'g_log_queue',
  device: function () { try { return getDeviceId(); } catch (e) { return null; } },
  user: function () { var u = gauthUser(); return u ? (u.full_name || u.login) : null; }
};

// אין כאן תור ולכן אין extra — הסימונים הם מקור האמת היחיד.
var PEND_CFG = {
  key: 'g_pending',
  // סימון שקידומתו אינה כאן יורד בעלייה — אין לו כותב ואין שורה שתידחף ותוריד אותו.
  marks: function () { return PUSH_TABLES.map(function (t) { return pendRowKey(t, ''); }); },
  // בתום ההחזקה, תגית ממתין שנותרה צריכה להיכנס לשורות שכבר רונדרו — render שומר על מיקום הגלילה.
  redraw: function () { try { renderSoft(); } catch (e) { } }
};

// הריקון הוא syncNow ואין פונקציית דחיפה נפרדת — דחיפה בלי משיכה שקדמה לה מחזירה לחיים שורה שנמחקה במכשיר אחר.
var RTY_CFG = {
  flush:   function () { return syncNow(); },
  pending: function () { try { return pendCount() > 0; } catch (e) { return false; } },
};

// שורת החותמת מוחרגת מהמראה ב-stripRows — דחיפת-מצב שלה הייתה מחזירה לענן חותמת ישנה.
// ok() אינו נוגע ב-_lastPullOk — הוא עד המשיכה המלאה, ושיחה מוצלחת אחרת אינה עדות על מצב הענן.
var PL_CFG = {
  every:  3000,
  // הבדיקה המחזורית — כל עוד הלשונית גלויה ויש משתמש מחובר
  active: function () { return document.visibilityState !== 'hidden' && !!gauthUser(); },
  seen:   function () { return S._gSeenTs; },
  note:   function (ts) { S._gSeenTs = ts; },
  ok:     function () { S._lastSeenOk = Date.now(); },
  pull:   function () { return syncNow(); },
  client: function () { return S.sb; },
  table:  function () { return KV_TABLE; },
};

var PUSH_CFG = {
  tables: PUSH_TABLES,
  chunk:  500,
  delay:  400,
  rows:   function (t) { return MIRROR[t] || []; },
  key:    function (t, row) { return rowPendingKey(t, row); },
  send:   function (t, rows) {
    return netTimeout(S.sb.from(t).upsert(stripRows(t, rows), { onConflict: tableMeta(t).key }));
  },
  run:    function () { syncNow(); },
};

var ERA_CFG = {
  prefix: self.APP.prefix,
  client: function () { return S.sb; },
  table:  function () { return KV_TABLE; },
  refresh: function () { return syncNow(); },
  log:    function (action, entries) { return logAwait(action, entries); }
};

// מזהה מכשיר אינו מזהה רשומה — אינו עובר ב-newClientId, ודי בשמונה תווים קריאים ביומן.
// מזהה שכבר במכשיר אינו משתנה לעולם — החלפתו מנתקת רישומים קיימים ביומן ממקורם.
var DEV_CFG = { key: 'g_device_id' };

document.title = self.APP.name;

// ── מעטפת המסך ──
var VIEW_LOADING = '<div class="view-loading" role="status" aria-label="טוען"><span class="view-spin"></span></div>';

// הכפתור הצף — הוספה במסך שיש בו מה להוסיף; בלוח הבקרה ובהגדרות אין.
var FAB_ACT = { cards: 'donor-new', plan: 'plan-new', tasks: 'task-new', notes: 'note-new' };

var VIEWS = { dash: viewDash, cards: viewCards, plan: viewPlan, journal: viewJournal, tasks: viewTasks,
              notes: viewNotes, screen: viewScreen, settings: viewSettings };

// ההגדרות — למנהלים בלבד, כמו בגיוס, וכך גם במסד (gr_is_admin): מי שאינו מנהל אינו רואה את המסך, ובמקומו — «חשבון» (התראות במכשיר ויציאה), בחלון.
var ACCOUNT_TAB = { id: 'account', ic: 'user', label: 'חשבון' };
function moreTabs() { return MORE.map(function (t) { return t.id === 'settings' && !gauthIsAdmin() ? ACCOUNT_TAB : t; }); }

function tabOf(id) {
  var all = TABS.concat(moreTabs());
  for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
  return TABS[0];
}

function inMore(id) { return moreTabs().some(function (t) { return t.id === id; }); }


function renderShell() {
  // המשניים נצבעים גם הם, ומוצגים רק במסך רחב — שם «עוד» נעלם והסרגל פורס את כל המסכים.
  var tabsHTML = TABS.concat(moreTabs()).map(function (t) {
    var cls = (state.screen === t.id ? 'on' : '') + (inMore(t.id) ? ' wide-only' : '');
    return '<button data-act="tab" data-tab="' + t.id + '" class="' + cls.trim() + '">' +
      '<span class="ic">' + icon(t.ic) + '</span><span>' + t.label + '</span></button>';
  }).join('') +
    '<button data-act="more" class="narrow-only' + (inMore(state.screen) ? ' on' : '') + '" aria-haspopup="dialog">' +
      '<span class="ic">' + icon('more') + '</span><span>עוד</span></button>';
  var t = tabOf(state.screen);

  shellBare(false);
  $('header.topbar').innerHTML =
      '<div class="brand"><svg class="brand-mark" aria-hidden="true"><use href="#app-mark"/></svg><span class="brand-t">' + esc(t.title || t.label) + '</span></div>' +
      '<nav class="tabbar">' + tabsHTML + '</nav>' +
      '<button class="hd-av" data-act="ga-account" aria-label="החשבון" title="החשבון"><b class="lc">' + esc(initials((gauthUser() || {}).full_name)) + '</b></button>';
  var fab = $('#app > .fab'), act = FAB_ACT[state.screen];
  if (!act) { if (fab) fab.remove(); return; }
  if (!fab) { $('#app').insertAdjacentHTML('beforeend', '<button class="fab" aria-label="הוספה">' + icon('plus') + '</button>'); fab = $('#app > .fab'); }
  fab.setAttribute('data-act', act);
}

// ציור שלא המשתמש ביקש (סנכרון, תגית ממתין) — ממתין לסוף המילוי שבדשבורד
var _softT = 0;
function renderSoft() {
  clearTimeout(_softT);
  var left = state.screen === 'dash' ? motionLeft() : 0;
  if (left > 0) _softT = setTimeout(renderSoft, left); else render();
}
function render() {
  renderShell();
  // יומן — שדה שמקלידים בו אינו נדרס בציור שאחרי הסנכרון; הוא נשמר בעצמו בהפסקת ההקלדה
  var ae = document.activeElement;
  if (state.screen === 'journal' && S.lastViewKey === 'journal' && ae && ae.dataset && ae.dataset.inp === 'j-body') return;
  // הערת הכרטיס — שדה שמקלידים בו אינו נדרס; הציור הבא, אחרי היציאה ממנו
  var ae = document.activeElement;
  if (ae && ae.dataset && ae.dataset.inp === 'card-note' && $('#view').contains(ae)) return;
  // חלון כרטיס שנבנה מחדש — הגלילה שבתוכו חוזרת למקומה
  var win = $('#view .card-win'), scr = win ? scrollKeep(win) : [];
  var html = (VIEWS[state.screen] || viewDash)();
  // מסך התצוגה — «עכשיו במסך» נשאר במקומו, ודף התצוגה שבתוכו אינו נטען מחדש בכל ציור
  if (state.screen === 'screen') scrViewPut($('#view'), html); else $('#view').innerHTML = html;
  scrollPut(scr);
  if (state.screen === 'screen') scrLiveMount();
  // חלון «מועדפים» שפתוח מעל המשימות — מתעדכן עם המסך (סימון, השלמה, כוכב)
  if (state.screen === 'tasks') tasksStarRefresh();
  // קופצים לראש רק במעבר מסך — render נקראת גם מהבדיקה המחזורית, וגלילה ללא תנאי הייתה מקפיצה את המסך באמצע עבודה.
  if (state.screen !== S.lastViewKey) { window.scrollTo(0, 0); S.lastViewKey = state.screen; }
  cheerCheck();
}

// כניסה למסך — לוח הבקרה והתכנית בחודש של היום; הכרטיסים בלי סינון, לפי א״ב ובלי כרטיס פתוח.
function go(screen) {
  if (screen === 'account') { gauthAccountOpen(); return; }
  if (screen === 'settings' && !gauthIsAdmin()) screen = 'dash';
  state.screen = screen;
  var m = monthKeyOf(dayToday());
  if (screen === 'dash') { state.month = m; state.dashPayAll = false; }
  if (screen === 'plan') { state.planMonth = m; state.planOpen = {}; }
  if (screen === 'cards') state.cards = { q: '', aff: '', pf: '', sort: 'abc', open: null, plOpen: null, tlOpen: false };
  if (screen === 'tasks') { state.tasks_ui.extra = ''; state.tasks_ui.q = ''; }
  if (screen === 'journal') { state.jDay = dayToday(); state.jArc = false; state.jWho = ''; }
  if (screen === 'screen') state.scrDay = dayToday();
  closeModal();
  render();
}

// החיפוש מצייר את גוף המסך בלבד — ציור מלא היה מחליף את השדה ומפיל את המקלדת באמצע ההקלדה.
function tasksRefresh() {
  var box = $('#tasks-body');
  if (box) box.innerHTML = tasksBodyHTML(); else render();
}

// החלון של הכרטיס נבנה מחדש — הגלילה שבתוכו חוזרת למקומה, ולא לראש הכרטיס.
function cardsRefresh() {
  var box = $('#cards-list');
  if (!box) { render(); return; }
  var win = box.querySelector('.card-win'), scr = win ? scrollKeep(win) : [];
  box.innerHTML = cardRowsHTML();
  scrollPut(scr);
}

// ── גרירה ──
// כל גרירה עוברת במנגנון שבליבה — הרשימות בהגדרות והפתקים; המחיל לכל סוג רשום ב-dragDef.
document.addEventListener('pointerdown', function (e) { dragDown(e); });
document.addEventListener('pointermove', function (e) { dragMove(e); });
document.addEventListener('pointerup', function (e) { dragUp(e); });
document.addEventListener('pointercancel', function (e) { dragCancel(e); });

// ── פעולות ──
// אין onclick עם קוד בתוך מאפיין — המסכים נבנים כמחרוזות, וגרש בשם תורם שובר את הקוד והופך הזרקה לביצוע.
// saveRefresh אינה ממתינה לרשת — הכתיבה כבר במראה ובתור, והסנכרון מרנדר שוב ברקע.
function saveRefresh() {
  applyMirrorToState();
  render();
  pendRender();
}

function findIn(list, id) {
  for (var i = 0; i < list.length; i++) if (idEq(list[i].client_id, id)) return list[i];
  return null;
}

// מחיקה רכה אחרי אישור — ומחיקת אב מפילה איתה את הבנים (PC_CHILDREN).
function delAsk(msg, table, id, done) {
  return ask(MSG_DELETE_ACT, msg, MSG_DELETE_ACT, null, null, true).then(function (yes) {
    if (!yes) return;
    return softDelete(table, id).then(function () { if (done) done(); return afterSave(MSG_DELETED); }).catch(errToast);
  });
}

function saver(fn, msg) { return function (el) { return runSave(function () { return fn(el.dataset.id, el); }, msg); }; }

var DOM_ACTIONS = {
  'sw-apply':            function (el) { swApply(el); },
  'sw-dismiss':          function () { swHideUpdate(); },
  // התראות התשתית מנותבות במפה — הכפתור נבנה ב-JS, ומאזין ישיר עליו היה מחוץ למנגנון.
  'alert-close':         function (el) { alertClose(el); },
  'tab': function (el) { go(el.dataset.tab); },
  'more': function () {
    openModal('', '<div class="more-tiles">' + moreTabs().map(function (t) {
      return '<button data-act="tab" data-tab="' + t.id + '" class="' + (state.screen === t.id ? 'on' : '') + '">' +
        '<span class="ic">' + icon(t.ic) + '</span><span>' + esc(t.label) + '</span></button>';
    }).join('') + '</div>', '', '<span class="more-hd" role="img" aria-label="' + TTL_MORE + '">' + icon('more') + '</span>');
  },
  'modal-close': function () { modalDismiss(); },
  'ask-yes': function () { closeAsk(true); },
  'ask-no': function () { closeAsk(false); },

  // ── לוח הבקרה ──
  // הדשבורד מתחיל בחודש הראשון של האפליקציה — אין חודש לפניו.
  'month': function (el) { var k = shiftMonth(state.month, +el.dataset.d); if (k < APP_FIRST_MONTH) return; state.month = k; state.dashPayAll = false; render(); cheerMonth(); },
  'dash-pay-all': function () { state.dashPayAll = !state.dashPayAll; render(); },
  'dash-who': function (el) { go('tasks'); state.tasks_ui.who = el.dataset.who; render(); },
  'card-go': function (el) { go('cards'); state.cards.open = el.dataset.id; render(); },

  // ── כרטיסים ──
  'cards-sort': function (el) { state.cards.sort = el.dataset.v; render(); },
  'card-toggle': function (el) {
    state.cards.open = state.cards.open === el.dataset.id ? null : el.dataset.id;
    state.cards.plOpen = null; state.cards.tlOpen = false;
    cardsRefresh();
  },
  'pledge-toggle': function (el) {
    state.cards.plOpen = state.cards.plOpen === el.dataset.id ? null : el.dataset.id;
    cardsRefresh();
  },
  'card-close': function () { state.cards.open = null; cardsRefresh(); },
  'card-share': function (el) { cardShare(el.dataset.id); },
  'card-tl': function () { state.cards.tlOpen = !state.cards.tlOpen; cardsRefresh(); },
  // העיגול שבפס — פותח וסוגר את פרטי הכרטיס (שגריר, תפקיד, טלפון, שייכויות, הערות)
  'card-who': function (el) {
    var band = el.closest('.cp-band'), more = band && band.querySelector('.cp-more');
    if (!more) return;
    more.hidden = !more.hidden;
    el.setAttribute('aria-expanded', String(!more.hidden));
  },
  'card-star': function (el) {
    var d = donorById(el.dataset.id);
    if (!d) return;
    return update('gr_donors', d.client_id, { starred: !d.starred }).then(function () { cardsRefresh(); }).catch(errToast);
  },
  'donor-new': function () { formDonor(null); },
  'donor-edit': function (el) { formDonor(donorById(el.dataset.id)); },
  'donor-save': saver(saveDonor, MSG_SAVED_OK),
  'dx-add': function () { datesAdd(); },
  'dx-toggle': function (el) { datesToggle(el); },
  'card-call': function (el) { cardDial(el.dataset.id, 'tel'); },
  'card-wa': function (el) { cardDial(el.dataset.id, 'wa'); },
  'dx-del': function (el) { datesDel(el.dataset.i); },
  'dx-show': function () { dxShowFree(); },
  'dx-edit': function (el) { datesEdit(el.dataset.i); },
  'dx-off': function (el) { datesOff(el.dataset.i, el.dataset.id); },
  'dx-also-rm': function (el) { datesAlsoRm(el.dataset.id); },
  'donor-del': function (el) {
    return delAsk(MSG_DEL_DONOR, 'gr_donors', el.dataset.id, function () { state.cards.open = null; });
  },
  'pledge-new': function (el) { formPledge(null, el.dataset.donor); },
  'pledge-edit': function (el) { formPledge(pledgeById(el.dataset.id)); },
  'pledge-save': function (el) {
    var made = null, pay = el.dataset.pay;
    return runSave(function () {
      var r = savePledge(el.dataset.id, el.dataset.donor);
      return pay && r ? r.then(function (p) { made = p; return p; }) : r;
    }, 'ההתחייבות נשמרה').then(function () { if (made) payAfter(made); });
  },
  'pledge-del': function (el) { return delAsk(MSG_DEL_PLEDGE, 'gr_pledges', el.dataset.id); },
  'pay-new': function (el) { payNew(el.dataset.donor, el.dataset.pledge); },
  'method-pick': function (el) { methodPick(el); },
  'pay-edit': function (el) { var t = findIn(state.txns, el.dataset.id); if (t) formPay(t); },
  'pay-save': function (el) {
    return runSave(function () { return savePay(el.dataset.id, el.dataset.pledge); }, 'התשלום נשמר');
  },
  'pay-del': function (el) { return delAsk(MSG_DEL_PAY, 'gr_txns', el.dataset.id); },

  // ── תכנית ──
  'plan-share': function (el) { planShare(el.dataset.amb); },
  'tasks-share': function () { tasksShare(); },
  'plan-grp': function (el) { var a = el.dataset.amb; state.planOpen[a] = !state.planOpen[a]; render(); },
  // גם התכנית אינה חוזרת לפני החודש הראשון של האפליקציה.
  'plan-month': function (el) { var k = shiftMonth(state.planMonth, +el.dataset.d); if (k < APP_FIRST_MONTH) return; state.planMonth = k; render(); },
  'plan-new': function () { formPlan(null); },
  'plan-edit': function (el) { var r = findIn(state.plan, el.dataset.id); if (r) formPlan(r); },
  'plan-save': saver(savePlan, MSG_SAVED_OK),
  // הצעת הגיוס לפי הקטגוריות — עריכת הסכומים
  'sg-edit': function () { formSuggest(); },
  'sg-save': saver(saveSuggest, MSG_SAVED_OK),
  'plan-del': function (el) { return delAsk(MSG_DEL_PLAN, 'gr_plan_items', el.dataset.id); },
  // ידני בלבד — השורה יורדת לתחתית ואינה נספרת בצפי ובבפועל.
  'plan-irr': function (el) {
    var r = findIn(state.plan, el.dataset.id);
    if (!r) return;
    return update('gr_plan_items', r.client_id, { irrelevant: !r.irrelevant }).then(function () { render(); }).catch(errToast);
  },

  // ── משימות ──
  'task-who': function (el) { state.tasks_ui.who = el.dataset.who; render(); },
  // «הושלמו» · «לא רלוונטי» — לחיצה פורשת, ונוספת סוגרת
  'task-extra': function (el) {
    state.tasks_ui.extra = state.tasks_ui.extra === el.dataset.stage ? '' : el.dataset.stage;
    render();
  },
  'task-starred': function () { tasksStarred(); },
  'task-new': function () { formTask(null); },
  'task-open': function (el) { var t = findIn(state.tasks, el.dataset.id); if (t) formTask(t); },
  // העיגול שבשורת המשימה — שואל: בעבודה ⟵ הושלמה, ומהושלמה או מלא רלוונטית — חזרה לעבודה
  'task-step': function (el) { return taskStep(el.dataset.id).then(function (ch) { if (ch) render(); }).catch(errToast); },
  'task-star': function (el) {
    var t = findIn(state.tasks, el.dataset.id);
    if (!t) return;
    return update('gr_tasks', t.client_id, { starred: !t.starred }).then(function () { render(); }).catch(errToast);
  },
  // תת-משימה — העיגול בשורה מסמן «הושלם» בלי לפתוח; בעורך — הוספה, הסרה וסימון שנשמרים עם המשימה
  'task-sub': function (el) { var p = taskSubToggle(el); return p && p.then(function () { render(); }).catch(errToast); },
  'sub-add': function () { subAdd(); },
  // בורר התאריך, השעה והחזרה שבטופס המשימה
  'dtp-open': function () { dtToggle(); },
  'dtp-day': function (el) { dtDay(el); },
  'dtp-mon': function (el) { dtMon(el); },
  'dtp-dow': function (el) { dtDow(el); },
  'dtp-clear': function () { dtClear(); },
  'dtp-done': function () { dtDone(); },
  'sub-rm': function (el) { subRm(el); },
  'sub-ed-dot': function (el) { subEdDot(el); },
  'task-save': saver(saveTask, MSG_TASK_SAVED),
  'task-del': function (el) { return delAsk(MSG_DEL_TASK, 'gr_tasks', el.dataset.id); },

  // ── יומן ──
  'j-day': function (el) { state.jDay = el.dataset.day; state.jArc = false; render(); },
  'j-arc': function () { state.jArc = !state.jArc; render(); },
  'j-share': function () { return journalShare(state.jDay); },

  // ── מסך התצוגה ──
  'scr-day': function (el) { state.scrDay = el.dataset.day; render(); },
  'scr-ded': function (el) { formDed(el.dataset.id || ''); },
  'scr-ded-save': saver(saveDed, MSG_SAVED_OK),
  'scr-del': function (el) { return delAsk(MSG_DEL_DED, 'gr_screen', el.dataset.id); },
  'scr-ev': function (el) { formEv(el.dataset.key); },
  'scr-pause': function (el) { return scrPause(el.dataset.key, el.dataset.id, el.dataset.day).then(function () { render(); }).catch(errToast); },
  'scr-vip': function (el) { return scrVipPause(el.dataset.id).then(function () { render(); }).catch(errToast); },
  'scr-week-all': function () { return scrWeekAll().then(function () { render(); }).catch(errToast); },
  'scr-ev-save': function (el) { return runSave(function () { return saveEv(el.dataset.key); }, MSG_SAVED_OK); },
  'scr-cfg': function () { formCfg(); },
  'scr-cfg-save': function () { return runSave(saveCfg, MSG_SAVED_OK); },
  'scr-link': function () { return scrLinkCopy(); },

  // ── שטרות ──
  'note-new': function () { formNote(null); },
  'note-edit': function (el) { var n = findIn(state.notes, el.dataset.id); if (n) formNote(n); },
  'note-close': function () { return runSave(function () { return closeNoteFull(true); }, MSG_SAVED_OK); },
  'note-del': function (el) { return delAsk(MSG_DEL_NOTE, 'gr_notes', el.dataset.id, function () { closeNoteFull(false); }); },

  // ── הגדרות: הרשימות ──
  // הזריעה קודמת לכל עריכה — רשימה שמוצגת מנקודת הפתיחה אינה נושאת שורות, ופריט אחד שנוסף היה מוחק את השאר.
  'look-add': function (el) {
    var l = listDef(el.dataset.k);
    if (!l) { uiNoDialog('look-add', el.dataset.k); return; }
    lookupSeed(l.kind, l.dflt);
    lookupForm(l.kind, null);
  },
  'look-edit': function (el) {
    var l = listDef(el.dataset.k);
    if (l) lookupSeed(l.kind, l.dflt);
    var r = lookupById(el.dataset.id);
    if (!r) { uiNoDialog('look-edit', el.dataset.id); return; }
    lookupForm(r.kind, r);
  },
  'look-save': function (el) {
    var inp = $('#l-label');
    if (!inp) { uiNoDialog('look-save', 'l-label'); return; }
    var txt = inp.value.trim(), id = el.dataset.id, kind = el.dataset.k;
    if (!txt) { toast(MSG_NEED_VALUE, null, 'warn'); return; }
    // השורה שנערכת מוחרגת מהבדיקה — אחרת היא מתנגשת בעצמה.
    var others = lookupRows(kind).filter(function (x) { return !idEq(x.client_id, id); })
      .map(function (x) { return x.label; });
    if (uniqHas(others, txt)) { toast(MSG_VALUE_EXISTS, null, 'warn'); return; }
    return runSave(function () {
      var r = id ? lookupById(id) : null;
      var row = r ? Object.assign({}, r, { label: txt, updated_at: Date.now() })
                  : { client_id: newClientId(), kind: kind, label: txt,
                      sort: lookupRows(kind).length + 1, deleted: false, deleted_at: null };
      lookupPut(row);
      return row;
    }, MSG_SAVED_OK);
  },
  'look-del': function (el) {
    var r = lookupById(el.dataset.id);
    if (!r) { uiNoDialog('look-del', el.dataset.id); return; }
    return ask(MSG_REMOVE_ACT, MSG_DEL_LOOKUP, MSG_REMOVE_ACT, null, null, true).then(function (yes) {
      if (!yes) return;
      // המחיקה סימון וחותמת על אותה שורה — tombKill חותם את deleted_at ברגע ה-updated_at שלה.
      lookupPut(tombKill(Object.assign({}, r)));
      return afterSave(MSG_REMOVED);
    });
  },

  // ── הגדרות: יעד ──
  'target-bonus': function () { formTargetBonus(); },
  'target-bonus-save': function () { return runSave(saveTargetBonus, MSG_GOAL_BONUS_SAVED); },
  'target-default': function () { formTargetDefault(false); },
  'target-year': function () { formTargetDefault(true); },
  'target-default-save': function (el) { return runSave(function () { return saveTargetDefault(!!el.dataset.year); }, MSG_GOAL_DEFAULT_SAVED); },
  'reload':            function () { location.reload(); },
  'combo-pick':        function (el) { return comboPick(el); },
  'combo-make':        function (el) { return comboMake(el); },
  'combo-more':        function (el) { return comboMore(el); },
  'donor-new-cancel':  function (el) { donorNewCancel(el.dataset.id); },
  'donor-new-save':    function (el) { return donorNewSave(el.dataset.id); },
};

// ── מאזינים גלובליים ──
Object.assign(DOM_ACTIONS, GAUTH_ACTIONS, DATEPAIR_ACTIONS, STEPS_ACTIONS);
actWire(DOM_ACTIONS);

// החיפוש מרנדר רק את הרשימה — רינדור מלא בונה מחדש את השדה ומאבד את הפוקוס אחרי כל תו.
document.addEventListener('input', function (e) {
  if (comboInput(e)) return;
  var el = e.target;
  if (!el.dataset) return;
  if (el.dataset.inp === 'cards-q') { state.cards.q = el.value; cardsRefresh(); }
  if (el.dataset.inp === 'tasks-q') { state.tasks_ui.q = el.value; tasksRefresh(); }
  if (el.dataset.inp === 'dtp-time') dtInput(el);
  if (el.dataset.inp === 'j-body') { journalBody(el); return; }
  if (el.dataset.inp === 'dx-label') { dxShowAuto(); return; }
  if (el.dataset.inp === 'pay-so') { soSync(); soClrDraw('t'); }
  if (el.dataset.inp === 'p-so' || el.id === 'p-amount') { pSoSync(); soClrDraw('p'); }
});

// Enter בשורת תת-משימה פותח את הבאה — ואינו שומר את הטופס
document.addEventListener('keydown', function (e) {
  if (e.key === 'Enter' && e.target && e.target.classList && e.target.classList.contains('sub-in')) { e.preventDefault(); e.stopPropagation(); subAdd(); }
}, true);
document.addEventListener('note-close', function () { DOM_ACTIONS['note-close'](); });
document.addEventListener('change', function (e) {
  var el = e.target;
  if (!el.dataset) return;
  if (el.dataset.chg === 'note-color') { noteColorPick(el.value); return; }
  if (el.id === 'dx-kind') { dxShowAuto(); return; }
  if (el.dataset.inp === 'dtp-rep' || el.dataset.inp === 'dtp-c') { dtInput(el); return; }
  if (el.dataset.inp === 'card-note') { var pn = cardNoteSave(el); if (pn) pn.then(function () { render(); }).catch(errToast); return; }
  if (el.dataset.chg === 'scr-all') { scrAllToggle(); return; }
  if (el.dataset.chg === 'j-who') { state.jWho = el.value; state.jArc = false; render(); return; }
  if (el.dataset.chg === 'cards-aff') { state.cards.aff = el.value; cardsRefresh(); return; }
  if (el.dataset.chg === 'cards-pf') { state.cards.pf = el.value; cardsRefresh(); return; }
  if (el.dataset.chg === 'p-now') { var nb = $('#p-now-box'); if (nb) nb.hidden = !el.checked; return; }
  // תאריך שנבחר מעביר את החודש אחריו — שני שדות שסותרים זה את זה היו נשמרים בשקט.
  if (el.dataset.chg === 'so-uneq') { soUneqToggle(el.dataset.px); return; }
  if (el.dataset.chg === 'so-free') { soFreeToggle(el.dataset.px); return; }
  if (el.dataset.chg === 'when-date') {
    var mInp = document.getElementById(el.dataset.m);
    if (mInp && el.value) mInp.value = monthKeyOf(el.value);
    soClrDraw(el.dataset.m.split('-')[0]);
    return;
  }
  // שייכות — בטופס הכרטיס; נשמרת עם השמירה.
  if (el.dataset.chg === 'when-month') { soClrDraw(el.dataset.px); return; }
  if (el.dataset.chg === 'so-clr') { soClrPick(el); return; }
  if (el.dataset.chg === 'aff-pick') { var ch = el.closest('.chip'); if (ch) ch.classList.toggle('on', el.checked); return; }
});

// focusin ולא focus — focus אינו עולה בעץ, ומאזין על השדה עצמו מת עם חלון הדו-שיח שנבנה מחדש.
document.addEventListener('focusin', comboFocus);

// ── עלייה ──
// אין להזיז את mirrorLoad אחרי הסנכרון הראשון — המסך עולה מהדיסק לפני שנוגעים ברשת.
function boot() {
  viewBare(VIEW_LOADING);
  // קריאה מהעותק המקומי לפני כל נגיעה ברשת — זה ההבדל בין עבודה אופליין לספינר.
  applyMirrorToState();
  pendRender();

  if (mirrorHasData()) {
    render();
    syncNow();
    return Promise.resolve();
  }

  // אין עותק מקומי כלל — כאן רשת היא חובה.
  return syncNow().then(function (okPull) {
    if (okPull || mirrorHasData()) { render(); return; }
    viewBare('<div class="load-err"><div class="load-err-card">' +
      '<h1>שגיאת טעינה</h1><div class="sub">אין עדיין עותק מקומי של הנתונים, ולא הצלחנו לטעון מהשרת. ' +
      'יש להתחבר לרשת פעם אחת — מכאן והלאה האפליקציה תעבוד גם בלעדיה.</div>' +
      '<button class="reload-btn btn block" data-act="reload">רענון</button>' +
      '</div></div>');
  });
}

// המילוי שעוד לא התחיל — ממתינים לו עד שלוש שניות (פעימות של עשירית)
var CALM_TRIES = 30;
function start() {
  shell.render = renderSoft;
  // הסנכרון — אחרי שהמילוי שבדשבורד נגמר: המסך רץ מיד מהעותק שבמכשיר, ומה שהתחדש בענן מתווסף אליו בסוף
  shell.calm = function (n) {
    n = +n || 0;
    var left = state.screen !== 'dash' || document.hidden ? 0 : motionLeft() || (motionHeld() && n < CALM_TRIES ? 100 : 0);
    return left > 0 ? new Promise(function (r) { setTimeout(r, left); }).then(function () { return shell.calm(n + 1); }) : Promise.resolve();
  };
  state.month = state.planMonth = monthKeyOf(dayToday());
  // בלי ספריית החיבור — מסך השגיאה של שומר העלייה (core/boot.js), אחד בכל האפליקציות.
  if (!window.supabase || !window.supabase.createClient) return;
  // הלקוח — עם הסשן של האפליקציה (core/gauth.js): המסד פתוח רק למשתמש מהרשימה, מחובר
  S.sb = sbWatch(window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, gauthClientOpts()));
  return true;
}
// התראה שנלחצה — לאן היא מובילה (go, מהשרת): card:<כרטיס> — הכרטיס פתוח · tasks — המשימות ·
// dates — הכרטיסים לפי התאריכים; כשהאפליקציה פתוחה — מה-service worker או מהמעטפת (window.shellGo)
function appGo(g) {
  var m = /^card:(.+)$/.exec(String(g || ''));
  if (m && donorById(m[1])) { go('cards'); state.cards.open = m[1]; render(); return; }
  if (g === 'tasks') { go('tasks'); return; }
  if (g === 'dates') { go('cards'); state.cards.sort = 'date'; render(); }
}
window.shellGo = appGo;

function startData() {
  // הליבה עולה לפני המסך — הסימונים, הגיבוי והמראה, והמסך עולה מהדיסק לפני שנוגעים ברשת.
  bootRun();
  // התראה שנלחצה ופתחה את האפליקציה — אחרי הציור הראשון, למקום שההתראה מובילה אליו
  Promise.resolve(boot()).then(function () { var g = goTake(); if (g) appGo(g); });
}

// האחסון נפתח לפני כל קריאה ממנו — אחרי שה-CFG הוגדרו, כי המרשם קורא אותם.
await lsOpen();
if (start()) {
  window.bootOk();
  // הכניסה — מסך הכניסה מעל הכל, עד שנכנס משתמש מהרשימה; והנתונים רק אחריה
  await gauthGate();
  startData();
} else window.bootOk();

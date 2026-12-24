// app/screens/settings.js — ההגדרות: שש הרשימות והיעד החודשי
import { dragDef, esc, lookupDragApply, lookupSeed, openModal, toast } from '../../core/ui.js';
import { readNum } from '../../core/util.js';
import { KV_TABLE, LISTS, MSG_AMOUNT_POSITIVE, MSG_MONTH_GOAL, MSG_PICK_VALID_MONTH, TTL_ADD_PRE, TTL_EDIT_PRE, TTL_GOAL_BONUS, TTL_GOAL_DEFAULT, TTL_GOAL_YEAR } from '../constants.js';
import { gauthCardHTML } from '../../core/gauth.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { $, TARGET_BONUS_KEY, targetBonus, TARGET_DEFAULT_KEY, TARGET_YEAR_KEY, targetYear, emptyBox, ils, insert, listDef, lookupRows, monthAmount, monthLabel, monthTxnsInit, num, sum,
         targetDefault, targetOwn, upsertBy, val } from '../domain.js';

// ── הרשימות ──
// רשימה שעוד לא נזרעה מוצגת מנקודת הפתיחה, במזהים שהזריעה תיתן לה — עריכה וגרירה זורעות קודם.
function lookupShown(l) {
  var rows = lookupRows(l.kind);
  if (rows.length) return rows;
  return l.dflt.map(function (label) { return { client_id: l.kind + ':' + label, label: label }; });
}

function lookupCardHTML(l) {
  var rows = lookupShown(l);
  var h = '<section class="card look-card"><h2>' + esc(l.title) + '<span class="cnt">' + rows.length + '</span>' +
    '<span class="sp"><button class="btn sm" data-act="look-add" data-k="' + esc(l.kind) + '">' + icon('plus') + esc(l.one) + '</button></span></h2>';
  if (!rows.length) return h + emptyBox('settings', 'אין עדיין פריטים ברשימה') + '</section>';
  return h + '<div class="look-list">' + rows.map(function (r) {
    return '<div class="list-item" data-act="look-edit" data-k="' + esc(l.kind) + '" data-drag="' + esc(l.kind) + '" data-id="' + esc(r.client_id) + '">' +
      '<span class="grip" data-grip aria-hidden="true">⣿</span>' +
      '<span class="list-val">' + esc(r.label) + '</span>' +
      '</div>';
  }).join('') + '</div></section>';
}


LISTS.forEach(function (l) {
  dragDef(l.kind, function (list, kind) { lookupSeed(kind, l.dflt); lookupDragApply(list, kind); });
});

function viewSettings() {
  var h = '<div class="grid2">' + LISTS.map(lookupCardHTML).join('') + '</div>';

  // ── היעד החודשי ──
  // יעד קבוע לכל החודשים, וחודש שנקבע לו יעד משלו — גובר עליו.
  var dflt = targetDefault(), bonus = targetBonus();
  var tg = state.targets.slice().sort(function (a, b) { return a.target_month < b.target_month ? 1 : -1; });
  var yr = targetYear();
  h += '<section class="card"><h2>יעד חודשי ושנתי</h2>' +
    '<div class="row" data-act="target-year">' +
      '<div class="main"><b>יעד שנתי</b><small>מינואר עד דצמבר — בדשבורד, מול מה שנגבה מתחילת השנה</small></div>' +
      '<div class="end">' + (yr > 0 ? ils(yr) : '— לא הוגדר —') + '</div></div>' +
    '<div class="row" data-act="target-default">' +
      '<div class="main"><b>יעד קבוע</b><small>חל על כל חודש שאין לו יעד משלו</small></div>' +
      '<div class="end">' + (dflt > 0 ? ils(dflt) : '— לא הוגדר —') + '</div></div>' +
    '<div class="row" data-act="target-bonus">' +
      '<div class="main"><b>יעד בונוס</b><small>מעבר ליעד החודש — נפתח בדשבורד כשעומדים ביעד</small></div>' +
      '<div class="end">' + (bonus > 0 ? ils(bonus) : '— לא הוגדר —') + '</div></div>' +
    '<div class="sec-t tg-own">חודשים עם יעד משלהם<span class="cnt">' + tg.length + '</span>' +
      '<button class="btn sm" data-act="target-set">' + icon('plus') + 'יעד לחודש</button></div>';
  if (!tg.length) h += '<div class="hint">אין עדיין יעד לחודש מסוים — כל החודשים ביעד הקבוע</div>';
  else h += tg.map(function (t) {
    var got = sum(monthTxnsInit(t.target_month), function (x) { return monthAmount(x, t.target_month); });
    var pct = num(t.amount) > 0 ? got / num(t.amount) * 100 : 0;
    return '<div class="row" data-act="target-set" data-month="' + esc(t.target_month) + '">' +
      '<div class="main"><b>' + esc(monthLabel(t.target_month)) + '</b><small>נגבה ' + ils(got) + ' · ' + pct.toFixed(0) + '%</small></div>' +
      '<div class="end">' + ils(t.amount) + '<small>יעד</small></div></div>';
  }).join('');
  // החשבון — בתחתית: המשתמש, «משתמשים» למנהל, התראות ויציאה
  return h + '</section>' + gauthCardHTML();
}

// כפתור אחד לשני המסלולים, ומחיקה רק בעריכה.
function lookupForm(kind, r) {
  var l = listDef(kind);
  openModal((r ? TTL_EDIT_PRE : TTL_ADD_PRE) + (l ? l.one : ''),
    '<label class="fld"><span>' + esc(l ? l.one : 'ערך') + '</span>' +
    '<input class="inp" id="l-label" autocomplete="off" value="' + esc(r ? r.label : '') + '"></label>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    (r ? '<button class="btn danger" data-act="look-del" data-id="' + esc(r.client_id) + '">מחיקה</button>' : '') +
    '<button class="btn" data-act="look-save" data-id="' + esc(r ? r.client_id : '') + '" data-k="' + esc(kind) + '" data-ksave>' + icon('save') + 'שמירה</button>');
  var inp = $('#l-label'); if (inp) inp.focus();
}

function formTarget(month) {
  var m = month || state.month, own = targetOwn(m);
  openModal(MSG_MONTH_GOAL,
    '<div class="f2">' +
      '<label class="fld"><span>חודש *</span><input class="inp" type="month" id="tg-month" value="' + esc(m) + '"></label>' +
      '<label class="fld"><span>סכום יעד *</span><input class="inp" data-amt id="tg-amount" inputmode="decimal" value="' + (own ? num(own.amount) : '') + '"></label>' +
    '</div>' +
    '<div class="hint">היעד הקבוע: ' + ils(targetDefault()) + '. יעד שנקבע כאן חל על החודש הזה בלבד.</div>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    (own ? '<button class="btn danger" data-act="target-clear" data-id="' + esc(own.client_id) + '">חזרה ליעד הקבוע</button>' : '') +
    '<button class="btn" data-act="target-save" data-ksave>' + icon('save') + 'שמירה</button>', icon('target'));
}

function saveTarget() {
  var m = val('tg-month');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) { toast(MSG_PICK_VALID_MONTH, null, 'warn'); return; }
  // המזהה הוא החודש — שני מכשירים שקובעים את אותו חודש מגיעים לאותה שורה.
  return upsertBy('gr_targets', { client_id: m, target_month: m, amount: readNum($('#tg-amount'), 0), deleted: false, deleted_at: null });
}

// היעד הקבוע והיעד השנתי — אותו טופס; year — השנתי (`target_year`)
function formTargetDefault(year) {
  openModal(year ? TTL_GOAL_YEAR : TTL_GOAL_DEFAULT,
    '<label class="fld"><span>סכום *</span><input class="inp" data-amt id="tgd-amount" inputmode="decimal" value="' + ((year ? targetYear() : targetDefault()) || '') + '"></label>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    '<button class="btn" data-act="target-default-save"' + (year ? ' data-year="1"' : '') + ' data-ksave>' + icon('save') + 'שמירה</button>');
}

function saveTargetDefault(year) {
  var n = readNum($('#tgd-amount'), 0);
  if (!(n > 0)) { toast(MSG_AMOUNT_POSITIVE, null, 'warn'); return; }
  return upsertBy(KV_TABLE, { key: year ? TARGET_YEAR_KEY : TARGET_DEFAULT_KEY, value: JSON.stringify(n) });
}

// יעד הבונוס — ריק מבטל אותו
function formTargetBonus() {
  openModal(TTL_GOAL_BONUS,
    '<label class="fld"><span>סכום</span><input class="inp" data-amt id="tgb-amount" inputmode="decimal" value="' + (targetBonus() || '') + '"></label>' +
    '<div class="hint">מעבר ליעד החודש, בכל חודש. ריק — בלי יעד בונוס.</div>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    '<button class="btn" data-act="target-bonus-save" data-ksave>' + icon('save') + 'שמירה</button>');
}
function saveTargetBonus() {
  return upsertBy(KV_TABLE, { key: TARGET_BONUS_KEY, value: JSON.stringify(Math.max(0, readNum($('#tgb-amount'), 0))) });
}

export { formTarget, formTargetBonus, formTargetDefault, lookupForm, saveTarget, saveTargetBonus, saveTargetDefault, viewSettings };

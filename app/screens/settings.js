// app/screens/settings.js — ההגדרות: חמש הרשימות והיעד החודשי
import { dragDef, esc, lookupDragApply, lookupSeed, openModal, toast } from '../../core/ui.js';
import { readNum } from '../../core/util.js';
import { KV_TABLE, LISTS, MSG_AMOUNT_POSITIVE, TTL_ADD_PRE, TTL_EDIT_PRE, TTL_GOAL_BONUS, TTL_GOAL_DEFAULT, TTL_GOAL_YEAR } from '../constants.js';
import { gauthCardHTML } from '../../core/gauth.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { $, TARGET_BONUS_KEY, targetBonus, TARGET_DEFAULT_KEY, TARGET_YEAR_KEY, targetYear, emptyBox, ils, insert, listDef, lookupRows,
         targetDefault, upsertBy, val } from '../domain.js';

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

function goalRow(act, label, n) {
  return '<div class="row" data-act="' + act + '"><div class="main"><b>' + label + '</b></div>' +
    '<div class="end">' + (n > 0 ? ils(n) : '— לא הוגדר —') + '</div>' +
    '<button class="btn ghost sm ic" data-act="' + act + '" aria-label="עריכת ' + label + '">' + icon('edit') + '</button></div>';
}

function viewSettings() {
  var h = '<div class="grid2">' + LISTS.map(lookupCardHTML).join('') + '</div>';

  // ── היעדים — השנתי, והחודשי והבונוס: אחד לכל החודשים ──
  h += '<section class="card"><h2>יעד חודשי ושנתי</h2>' + goalRow('target-year', 'יעד שנתי', targetYear()) +
    goalRow('target-default', 'יעד קבוע', targetDefault()) + goalRow('target-bonus', 'יעד בונוס', targetBonus());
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
    '<label class="fld"><span>סכום</span><input class="inp" data-amt id="tgb-amount" inputmode="decimal" value="' + (targetBonus() || '') + '"></label>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    '<button class="btn" data-act="target-bonus-save" data-ksave>' + icon('save') + 'שמירה</button>');
}
function saveTargetBonus() {
  return upsertBy(KV_TABLE, { key: TARGET_BONUS_KEY, value: JSON.stringify(Math.max(0, readNum($('#tgb-amount'), 0))) });
}

export { formTargetBonus, formTargetDefault, lookupForm, saveTargetBonus, saveTargetDefault, viewSettings };

// core/datepair.js — בורר התאריך: באנדרואיד — חלון התאריך של המערכת עצמה (sysDate); באייפון, במחשב ובלוח העברי — אותו חלון מצויר: שלושה גלגלים (יום · חודש · שנה), «ביטול» ו«בסדר».
// dateWheel(לוח, יום, פונקציה) — לכל שדה; והבורר הכפול — שני שדות לאותו יום, לועזי ועברי, ולכל אחד אותו חלון בלוח שלו.
// הערך של הבורר הכפול — <px>-date, השדה הנסתר, ב-ISO. אייקון הלוח — מהסט של האפליקציה (shellIcon('date')).
import { dayIso, dayNoon, dayToday } from './util.js';
import { esc, fadeOut } from './ui.js';
import { shellIcon } from './icons.js';
import { hebDate, hebDayLabel, hebIsLeap, hebMonthNames, hebToGreg, hebYearInfo, hebYearLabelFull } from './hebrew.js';

var DP_H = 58;
var DP_YEARS = { g: [1900, 2100], h: [5660, 5860] };
var GREG_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
// שמות החודשים בגלגל — מקוצרים
var GREG_SHORT = ['ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'];
var MSG_DP = { ok: 'בסדר', cancel: 'ביטול', title: 'בחירת תאריך', today: 'היום', cols: ['יום', 'חודש', 'שנה'], greg: 'תאריך לועזי', heb: 'תאריך עברי', pick: 'בחירה', clear: 'ניקוי התאריך' };

function $(s) { return document.querySelector(s); }
function hebOf(iso) {
  var h;
  if (!iso) return null;
  try { h = hebDate(dayNoon(String(iso))); } catch (e) { return null; }
  return (h && h.ok) ? h : null;
}
function gregFull(iso) {
  var d = iso ? dayNoon(iso) : null;
  return d ? d.getDate() + ' ב' + GREG_MONTHS[d.getMonth()] + ' ' + d.getFullYear() : '';
}
// במספרים, כמו בבנק: «היום, 31.12.26»
function dayShort(iso) {
  var p = String(iso || '').slice(0, 10).split('-'), n = new Date();
  if (p.length < 3) return '';
  var t = +p[0] === n.getFullYear() && +p[1] === n.getMonth() + 1 && +p[2] === n.getDate();
  return (t ? MSG_DP.today + ', ' : '') + p[2] + '.' + p[1] + '.' + p[0].slice(2);
}
function hebFull(iso) {
  var h = hebOf(iso);
  return h ? hebDayLabel(h.day) + ' ' + h.monthName + ' ' + hebYearLabelFull(h.year) : '';
}

// opts.empty — מותר בלי תאריך (הכפתורים מציגים «בחירה», והחלון נפתח ב-opts.start או היום); opts.clear — ✕ שמרוקן
// opts.short — הלועזי במספרים (dayShort), ובלעדיו במילים
// opts.labels — [לועזי, עברי]; ובלי — «תאריך לועזי» · «תאריך עברי»
function datePairHTML(px, iso, opts) {
  opts = opts || {};
  var lab = opts.labels || [MSG_DP.greg, MSG_DP.heb];
  return '<input type="hidden" id="' + px + '-date" value="' + esc(iso || '') + '"' + (opts.start ? ' data-start="' + esc(opts.start) + '"' : '') + (opts.short ? ' data-short' : '') + '>' +
    dpFieldHTML(px, 'g', lab[0], iso ? (opts.short ? dayShort : gregFull)(iso) : '', opts) + dpFieldHTML(px, 'h', lab[1], iso ? hebFull(iso) : '', opts);
}
function dpFieldHTML(px, cal, lab, txt, opts) {
  return '<div class="fld dp-fld"><label for="' + px + '-' + cal + 'btn">' + esc(lab) + '</label>' +
    '<div class="dp-row"><button type="button" class="dp-trg" id="' + px + '-' + cal + 'btn" data-act="dp-open" data-px="' + px + '" data-cal="' + cal + '">' +
    '<span id="' + px + '-' + cal + 'lbl"' + (txt ? '' : ' class="dp-ph"') + '>' + esc(txt || MSG_DP.pick) + '</span>' + shellIcon('date') + '</button>' +
    (opts.clear && cal === 'h' ? '<button type="button" class="dp-clr" data-act="dp-clear" data-px="' + px + '" aria-label="' + MSG_DP.clear + '"' + (txt ? '' : ' hidden') + '>' + shellIcon('close') + '</button>' : '') +
    '</div></div>';
}

// העמודות של לוח אחד ביום הנבחר — [תוויות, אינדקס הנבחר] לכל גלגל, מימין לשמאל: יום · חודש · שנה.
function dpCols(cal, iso) {
  var i, days = [], years = [], r = DP_YEARS[cal], d, h, info;
  if (cal === 'g') {
    d = dayNoon(iso);
    for (i = 1; i <= new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); i++) days.push(String(i));
    for (i = r[0]; i <= r[1]; i++) years.push(String(i));
    return { y: d.getFullYear(), cols: [[days, d.getDate() - 1], [GREG_SHORT, d.getMonth()], [years, d.getFullYear() - r[0]]] };
  }
  h = hebOf(iso); info = hebYearInfo(h.year);
  for (i = 1; i <= info.ml[h.monthIndex]; i++) days.push(hebDayLabel(i));
  for (i = r[0]; i <= r[1]; i++) years.push(hebYearLabelFull(i));
  return { y: h.year, cols: [[days, h.day - 1], [hebMonthNames(h.year), h.monthIndex], [years, h.year - r[0]]] };
}
function dpIso(px) {
  var inp = $('#' + px + '-date');
  return (inp && inp.value) || (inp && inp.dataset.start) || dayToday();
}
function dpOpen(el) {
  var px = el.dataset.px;
  dateWheel(el.dataset.cal, dpIso(px), function (iso) { dpSet(px, iso); });
}
function dpSet(px, iso) {
  var inp = $('#' + px + '-date'), clr = document.querySelector('[data-act="dp-clear"][data-px="' + px + '"]');
  if (!inp) return;
  inp.value = iso || '';
  inp.dispatchEvent(new Event('change', { bubbles: true }));
  ['g', 'h'].forEach(function (cal) {
    var l = $('#' + px + '-' + cal + 'lbl');
    if (!l) return;
    l.textContent = iso ? (cal === 'h' ? hebFull : 'short' in inp.dataset ? dayShort : gregFull)(iso) : MSG_DP.pick;
    l.classList.toggle('dp-ph', !iso);
  });
  if (clr) clr.hidden = !iso;
}
function dpClear(el) { dpSet(el.dataset.px, ''); }

// ── החלון של אנדרואיד ──
// במעטפת — הגשר AndroidDate (חלון המערכת בגלגלים); בדפדפן של אנדרואיד ובמעטפת שקדמה לגשר — החלון ששדה תאריך פותח. false — אין חלון מערכת, והליבה מציירת.
var IS_ANDROID = /Android/.test(navigator.userAgent), sysInp = null;
function sysDate(iso, done) {
  var b = window.AndroidDate;
  if (b) {
    b.onmessage = function (e) { b.onmessage = null; done(String(e.data)); };
    b.postMessage(iso);
    return true;
  }
  if (!IS_ANDROID || !HTMLInputElement.prototype.showPicker) return false;
  if (sysInp) sysInp.remove();
  sysInp = document.createElement('input');
  sysInp.type = 'date'; sysInp.className = 'dp-sys'; sysInp.tabIndex = -1; sysInp.value = iso;
  document.body.appendChild(sysInp);
  sysInp.addEventListener('change', function () { var v = this.value; this.remove(); if (v) done(v); });
  try { sysInp.showPicker(); } catch (e) { sysInp.remove(); return false; }
  return true;
}
// שדה תאריך רגיל בטופס — במעטפת נפתח באותו חלון ולא בלוח החודש של הדפדפן
if (window.AndroidDate) document.addEventListener('click', function (e) {
  var i = e.target;
  if (!i.matches || !i.matches('input[type=date]') || i.disabled || i.readOnly) return;
  e.preventDefault();
  sysDate(i.value || dayToday(), function (iso) {
    i.value = iso;
    ['input', 'change'].forEach(function (t) { i.dispatchEvent(new Event(t, { bubbles: true })); });
  });
}, true);

// ── החלון ──
// הבחירה נכנסת רק ב«בסדר»; «ביטול», הרקע, Escape ו«חזור» סוגרים בלי שינוי. יום שאינו בחודש וחודש שאינו בשנה — האחרון שקיים.
var W = null;
function dateWheel(cal, iso, done) {
  if (W || cal === 'g' && sysDate(iso || dayToday(), done)) return;
  var el = document.createElement('div');
  el.className = 'dpk' + (cal === 'h' ? ' is-h' : ''); el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', MSG_DP.title);
  el.innerHTML = '<div class="dpk-box"><div class="dpk-cols"></div><div class="dpk-ft"><button type="button">' + MSG_DP.cancel + '</button><button type="button">' + MSG_DP.ok + '</button></div></div>';
  W = { el: el, cal: cal, iso: iso || dayToday(), y: 0, t: 0, back: document.activeElement, done: done };
  document.body.appendChild(el);
  wDraw();
  el.addEventListener('click', wClick);
  el.addEventListener('scroll', wScroll, true);
  window.addEventListener('keydown', wKey, true);
  el.querySelector('.dpk-col').focus({ preventScroll: true });
}
function dateWheelClose(ok) {
  if (!W) return false;
  var w = W;
  if (ok) wSettle();
  W = null;
  window.removeEventListener('keydown', wKey, true);
  clearTimeout(w.t);
  fadeOut(w.el);
  if (w.back && w.back.focus) w.back.focus({ preventScroll: true });
  if (ok) w.done(w.iso);
  return true;
}
function wDraw() {
  var c = dpCols(W.cal, W.iso), box = W.el.querySelector('.dpk-cols');
  W.y = c.y;
  box.innerHTML = c.cols.map(function (col, k) {
    return '<div class="dpk-w"><div class="dpk-col" tabindex="0" role="listbox" aria-label="' + MSG_DP.cols[k] + '">' + col[0].map(function (t, n) {
      return '<div role="option" class="dpk-it' + (n === col[1] ? ' on' : '') + '" data-n="' + n + '">' + esc(t) + '</div>';
    }).join('') + '</div></div>';
  }).join('');
  wCols().forEach(function (e, k) { e.scrollTop = c.cols[k][1] * DP_H; });
}
function wCols() { return [].slice.call(W.el.querySelectorAll('.dpk-col')); }
function wAt(e) { return Math.max(0, Math.min(Math.round(e.scrollTop / DP_H), e.children.length - 1)); }
function wScroll(e) {
  var col = e.target, n = wAt(col), on = col.querySelector('.on');
  if (on && +on.dataset.n !== n) { on.classList.remove('on'); col.children[n].classList.add('on'); }
  clearTimeout(W.t);
  W.t = setTimeout(function () { if (W && wSettle()) wDraw(); }, 160);
}
// היום משלושת הגלגלים; אמת כשמספר הימים או החודשים השתנה, והגלגלים מצוירים מחדש
function wSettle() {
  var cs = wCols(), n = cs.map(wAt), y = DP_YEARS[W.cal][0] + n[2], m = n[1], d = n[0] + 1, py = W.y, info, g;
  if (W.cal === 'g') W.iso = dayIso(dayNoon(y, m, Math.min(d, new Date(y, m + 1, 0).getDate())));
  else {
    // מעבר בין שנה רגילה למעוברת — אדר נשאר אדר, והחודשים שאחריו נשארים בשמם.
    if (hebIsLeap(py) && !hebIsLeap(y) && m >= 6) m -= 1;
    else if (!hebIsLeap(py) && hebIsLeap(y) && m >= 5) m += 1;
    info = hebYearInfo(y);
    if (!info) return false;
    m = Math.min(m, info.ml.length - 1);
    g = hebToGreg(y, m, Math.min(d, info.ml[m]));
    if (!g) return false;
    W.iso = dayIso(g);
  }
  var c = dpCols(W.cal, W.iso);
  W.y = c.y;
  return c.cols.some(function (col, k) { return col[0].length !== cs[k].children.length || col[1] !== n[k]; });
}
function wClick(e) {
  var it = e.target.closest('.dpk-it'), b = e.target.closest('.dpk-ft button');
  e.stopPropagation();
  if (it) it.parentElement.scrollTo({ top: +it.dataset.n * DP_H, behavior: 'smooth' });
  else if (b) dateWheelClose(!b.previousElementSibling ? false : true);
  else if (e.target === W.el) dateWheelClose(false);
}
function wKey(e) {
  var k = e.key, col = document.activeElement;
  if (k === 'Escape' || k === 'Enter' && !e.target.closest('.dpk-ft')) { e.preventDefault(); e.stopImmediatePropagation(); dateWheelClose(k === 'Enter'); return; }
  if (/^Arrow(Up|Down)$/.test(k) && col && col.classList.contains('dpk-col')) { e.preventDefault(); col.scrollTo({ top: (wAt(col) + (k === 'ArrowUp' ? -1 : 1)) * DP_H }); }
  if (k === 'Tab') {
    var f = wCols().concat([].slice.call(W.el.querySelectorAll('.dpk-ft button'))), i = f.indexOf(col);
    e.preventDefault(); f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus({ preventScroll: true });
  }
}

// מפת הפעולות — האפליקציה פורשת אותה לתוך DOM_ACTIONS שלה
var DATEPAIR_ACTIONS = { 'dp-open': dpOpen, 'dp-clear': dpClear };

export { DATEPAIR_ACTIONS, GREG_MONTHS, GREG_SHORT, datePairHTML, dateWheel, dateWheelClose, dayShort, dpSet, gregFull, hebFull };

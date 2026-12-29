// core/steps.js — רישום בשלבים על כל המסך, כמו העברה באפליקציה של בנק: עמוד לכל קבוצת נתונים, אישור ומסך סיום. גוף אחד בכל האפליקציות
// הפס — בצבע האפליקציה: חזרה · השם ומתחתיו שם האפליקציה · ✕ · קו ההתקדמות; מתחתיו מה שכבר נבחר בתגיות, השאלה, השדות והכפתור. האייקונים — מהסט של האפליקציה (shellIcon).
import { ask, amtSync, esc } from './ui.js';
import { shellIcon } from './icons.js';

// cfg: title · steps(d) ⟵ [שלב] · okLab · ask(d, go) — שאלה בחלון אחרי האישור ולפני השמירה: אמת כשנפתחה, והתשובה קוראת ל-go · save(d) ⟵ הבטחה, true כשנשמר · done(d) ⟵ { t, big, sub }, ובלעדיו המסך נסגר
//      · who(d) ⟵ [שם, ערך] — מה שנקבע לפני השלבים (הכרטיס שממנו נפתחו): ראשון בתגיות ובאישור, בלי עריכה · again(d) ⟵ טיוטה לרישום נוסף · againLab · sumTitle
// שלב: title · html(d) · wire(root, d) · read(d) — מהשדות לטיוטה · check(d) ⟵ אמת כשתקין, ואחרת קוראת ל-stepsBad · chip(d) · sum(d) ⟵ [[שם, ערך]]
//      · to — היעד בכפתור של השלב שלפניו: «המשך לבחירת סכום»
//      · pick(d, id) — שלב שהבחירה היא המעבר בו, והכפתור בסוף העמוד (next — צמוד לתחתית, כשאפשר גם להקליד); false — נשארים
var F = null;
var MSG_ST = { sum: 'לפני אישור הפעולה יש לוודא שהפרטים נכונים', next: 'המשך', end: 'סיום', back: 'חזרה', close: 'סגירה', clear: 'ניקוי', none: 'ללא תאריך', today: 'היום', when: 'מתי?', whenHint: 'ניתן לבחור תאריך מלוח השנה', note: 'הערה', noteHint: 'כאן ניתן להוסיף הערה שתוצג בתנועה',
  drop: 'לצאת בלי לשמור?', dropText: 'הפרטים שמולאו יימחקו.', dropYes: 'יציאה', dropNo: 'המשך' };

function root() { return document.getElementById('steps'); }
function list() { return F.cfg.steps(F.d); }
function cur() { return list()[F.i]; }

// at — 'sum' פותח ישר באישור, ומספר — בשלב הזה
function stepsOpen(cfg, d, at) {
  if (root()) return;
  F = { cfg: cfg, d: d, i: 0, back: false, done: false, first: JSON.stringify(d) };
  if (at === 'sum') { F.i = list().length; F.first = ''; } else if (at) F.i = at;
  var el = document.createElement('div');
  el.id = 'steps'; el.className = 'steps';
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', cfg.title);
  document.body.appendChild(el);
  document.body.classList.add('locked');
  history.pushState({ steps: 1 }, '');
  window.addEventListener('popstate', onPop);
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('input', badClear);
  // תאריך שנבחר מעביר איתו את החודש (האפליקציה, באותו אירוע) — הכיתוב של שניהם מתעדכן אחריה
  if (window.visualViewport) { visualViewport.addEventListener('resize', fit); fit(); }
  paint(1);
}
// המסך בגובה שמעל המקלדת — הכפתור שבתחתית נשאר גלוי גם כשמקלידים
function fit() { var el = root(); if (el) el.style.setProperty('--st-h', Math.round(visualViewport.height) + 'px'); }

// ── הציור ──
function headHTML(n) {
  return '<header class="steps-hd"><div class="steps-in">' +
    '<button type="button" class="steps-ib" data-act="step-back" aria-label="' + MSG_ST.back + '"' + (F.done ? ' hidden' : '') + '>' + shellIcon('prev') + '</button>' +
    '<div class="steps-t"><h2>' + esc(F.cfg.title) + '</h2><p>' + esc(self.APP.name) + '</p></div>' +
    '<button type="button" class="steps-ib" data-act="step-close" aria-label="' + MSG_ST.close + '">' + shellIcon('close') + '</button>' +
    '<div class="steps-bar" role="progressbar" aria-valuemin="1" aria-valuemax="' + (n + 2) + '" aria-valuenow="' + (F.done ? n + 2 : F.i + 1) + '"><i></i></div></div></header>';
}
// מה שכבר נבחר — תגיות מחוברות בקו, ולחיצה פותחת את השלב
function chipsHTML(ss) {
  var h = ss.slice(0, F.back ? ss.length : F.i).map(function (s, i) {
    var c = s.chip ? s.chip(F.d) : '';
    return c && i !== F.i ? '<button type="button" class="steps-chip" data-act="step-go" data-i="' + i + '">' + esc(c) + '</button>' : '';
  }).join('');
  var w = h && F.cfg.who ? F.cfg.who(F.d) : null;
  return h ? '<div class="steps-chips"><div class="steps-in">' + (w ? '<span class="steps-chip is-fixed">' + esc(w[1]) + '</span>' : '') + h + '</div></div>' : '';
}
function sumHTML(ss) {
  var w = F.cfg.who ? F.cfg.who(F.d) : null;
  return (w ? '<div class="steps-row is-fixed"><small>' + esc(w[0]) + '</small><b>' + esc(w[1]) + '</b></div>' : '') + ss.map(function (s, i) {
    return (s.sum ? s.sum(F.d) : []).map(function (r) {
      return '<button type="button" class="steps-row" data-act="step-go" data-i="' + i + '"><small>' + esc(r[0]) + '</small><b>' + esc(r[1]) + '</b></button>';
    }).join('');
  }).join('');
}
function nextLab(ss) { var n = F.back ? null : ss[F.i + 1]; return MSG_ST.next + (n && n.to ? ' ' + n.to : ''); }
// dir — הכיוון שממנו נכנס השלב: 1 קדימה · ‎-1 חזרה
function paint(dir) {
  var el = root(), ss = list(), s = ss[F.i];
  el.innerHTML = headHTML(ss.length) + '<div class="steps-pg ' + (dir > 0 ? 'is-fwd' : 'is-back') + '" data-ks>' + chipsHTML(ss) +
    '<div class="steps-q"><h3>' + esc(s ? s.title : F.cfg.sumTitle || MSG_ST.sum) + '</h3></div>' +
    '<div class="steps-in steps-bd">' + (s ? s.html(F.d) : sumHTML(ss)) + '</div>' +
    '<div class="steps-ft' + (s && s.pick && !s.next ? ' is-end' : '') + '"><button type="button" class="btn" data-act="step-next" data-ksave data-noguard>' + esc(s ? nextLab(ss) : F.cfg.okLab) + '</button></div></div>';
  el.querySelector('.steps-bar i').style.setProperty('--p', Math.round((F.i + 1) / (ss.length + 2) * 100) + '%');
  dress(el);
  amtSync(el);
  if (s && s.wire) s.wire(el, F.d);
  var c = el.querySelector('.steps-chips .steps-in'); if (c && c.lastElementChild) c.lastElementChild.scrollIntoView({ block: 'nearest', inline: 'end' });
  var inp = el.querySelector('[data-first]'); if (inp) inp.focus();
}
// השדות בצורת הבנק: סכום — ה-₪ צמוד למספר ו-✕ לניקוי; תאריך — «היום, 28.12.26», וחודש — «דצמבר 2026», ולוח בקצה, והבורר של המכשיר נפתח בלחיצה
function dress(el) {
  if (!el.dataset.dressed) { el.dataset.dressed = '1'; el.addEventListener('change', function () { setTimeout(function () { el.querySelectorAll('.sf-date input').forEach(dateText); }, 0); }); }
  el.querySelectorAll('input[data-amt]').forEach(function (i) {
    var w = document.createElement('span'); w.className = 'sf-amt';
    i.replaceWith(w); w.appendChild(i);
    w.insertAdjacentHTML('beforeend', '<i class="sf-nis" aria-hidden="true">₪</i><button type="button" class="sf-x" data-act="step-clear" tabindex="-1" aria-label="' + MSG_ST.clear + '">' + shellIcon('close') + '</button>');
    if (!i.placeholder) i.placeholder = '0';
  });
  el.querySelectorAll('input[type=date],input[type=month]').forEach(function (i) {
    var w = document.createElement('span'); w.className = 'sf-date';
    i.replaceWith(w); w.innerHTML = '<b></b>' + shellIcon('date'); w.appendChild(i);
    dateText(i);
    i.addEventListener('click', function () { try { i.showPicker(); } catch (e) { /* המכשיר פותח בעצמו */ } });
  });
}
function dateText(i) { var b = i.parentElement.querySelector('b'); b.textContent = !i.value ? MSG_ST.none : i.type === 'month' ? new Date(i.value + '-15T12:00').toLocaleDateString('he-IL', { month: 'long', year: 'numeric' }) : stepsDay(i.value); b.classList.toggle('is-none', !i.value); }
// «היום, 28.12.26» · «24.12.26»
function stepsDay(iso) {
  var p = String(iso || '').slice(0, 10).split('-'), n = new Date();
  if (p.length < 3) return '';
  var t = +p[0] === n.getFullYear() && +p[1] === n.getMonth() + 1 && +p[2] === n.getDate();
  return (t ? MSG_ST.today + ', ' : '') + p[2] + '.' + p[1] + '.' + p[0].slice(2);
}

// אותם שדות בחלון (עריכה) — html של stepsField בתוך stepsForm, ואחרי שהחלון נפתח — stepsDress
function stepsForm(html) { return '<div class="steps is-in">' + html + '</div>'; }
function stepsDress(box) { var el = box && box.querySelector('.steps.is-in'); if (el) { dress(el); amtSync(el); } }

// ── אבני הבניין של העמודים ──
// שדה — התווית מעל, והערך גדול על קו; שדה טקסט ריק (placeholder=" ") — התווית בתוכו; hint — שורה קטנה מתחת לקו; type=search — חיפוש ברשימה שמתחתיו, בקו העבה של רשימה נפתחת
function stepsField(lab, input, hint) { return '<label class="sf"><span>' + esc(lab) + '</span>' + input + (hint ? '<small class="sf-h">' + esc(hint) + '</small>' : '') + '</label>'; }
// תאריך והערה — אותו נוסח ואותו הסבר בכל רישום ובכל עריכה; attrs — מאפיינים נוספים לשדה
function stepsWhen(id, iso, attrs) { return stepsField(MSG_ST.when, '<input id="' + id + '" type="date" ' + (attrs || '') + ' value="' + esc(iso || '') + '">', MSG_ST.whenHint); }
function stepsNote(id, txt) { return stepsField(MSG_ST.note, '<input id="' + id + '" type="text" autocomplete="off" placeholder=" " value="' + esc(txt || '') + '">', MSG_ST.noteHint); }
// הסבר אחד מתחת לשני הבוררים (לועזי ועברי)
function stepsDates(html) { return html + '<small class="sf-h">' + MSG_ST.whenHint + '</small>'; }
function nameMark(n) { var p = String(n || '?').trim().split(/\s+/); return (p[0] || '?').charAt(0) + (p[1] ? p[1].charAt(0) : ''); }
// האחרונים — עיגולים בשורה: [{ id, name, ico }]; השם בשתי שורות, המילה הראשונה למעלה
function stepsFaces(a) {
  return a.length ? '<div class="steps-faces">' + a.map(function (x) {
    return '<button type="button" data-act="step-pick" data-id="' + esc(x.id) + '"><i>' + (x.ico || esc(nameMark(x.name))) + '</i><span>' + esc(x.name).replace(' ', '<br>') + '</span></button>';
  }).join('') + '</div>' : '';
}
// רשימה לבחירה — [{ h: כותרת, rows: [{ id, name, sub, end, on, ico }] }]
function stepsList(gs) {
  return gs.map(function (g) {
    return (g.h ? '<h4 class="steps-h">' + esc(g.h) + '</h4>' : '') + g.rows.map(function (x) {
      return '<button type="button" class="steps-li' + (x.on ? ' is-on' : '') + '" data-act="step-pick" data-id="' + esc(x.id) + '">' + (x.ico ? '<i>' + x.ico + '</i>' : '') +
        '<span><b>' + esc(x.name) + '</b>' + (x.sub ? '<small>' + esc(x.sub) + '</small>' : '') + '</span>' + (x.end ? '<em>' + esc(x.end) + '</em>' : '') + shellIcon('next') + '</button>';
    }).join('');
  }).join('');
}
// חסר או אינו תקין — באדום מתחת לשדה id (ובלעדיו — בסוף העמוד); מחזירה false כשאין מסך פתוח, והקורא מציג טוסט
function stepsBad(msg, id) {
  var el = root(); if (!el) return false;
  badClear();
  var i = id && document.getElementById(id), f = i && i.closest('.sf,.fld');
  var p = document.createElement('p'); p.className = 'sf-err'; p.setAttribute('role', 'alert'); p.textContent = msg;
  if (f) { f.classList.add('is-bad'); f.appendChild(p); } else el.querySelector('.steps-bd').appendChild(p);
  p.scrollIntoView({ block: 'center' });
  return true;
}
function badClear() { root().querySelectorAll('.sf-err').forEach(function (e) { e.remove(); }); root().querySelectorAll('.is-bad').forEach(function (e) { e.classList.remove('is-bad'); }); }

// ── התנועה בין העמודים ──
function goNext() { var n = list().length; F.i = F.back ? n : F.i + 1; F.back = false; paint(1); }
function stepNext() {
  if (!F || F.done || F.busy) return;
  var s = cur();
  if (s) {
    if (s.read) s.read(F.d);
    badClear();
    if (s.check && !s.check(F.d)) return;
    goNext(); return;
  }
  if (F.cfg.ask && F.cfg.ask(F.d, stepNext)) return;
  F.busy = true;
  return F.cfg.save(F.d).then(function (ok) {
    if (!F) return;
    F.busy = false;
    document.body.classList.add('locked'); // הסגירה שאחרי השמירה מורידה אותו
    if (!ok) return;
    if (!F.cfg.done) { stepsQuit(); return; }
    var x = F.cfg.done(F.d), n = list().length;
    F.done = true;
    root().innerHTML = headHTML(n) + '<div class="steps-pg steps-done"><div class="steps-ok">' + shellIcon('good') + '</div><h2>' + esc(x.t) + '</h2>' +
      '<div class="steps-big">' + esc(x.big) + '</div><p>' + esc(x.sub || '') + '</p><div class="steps-ends">' +
      (F.cfg.again ? '<button type="button" class="btn" data-act="step-again">' + esc(F.cfg.againLab) + '</button>' : '') +
      '<button type="button" class="steps-end" data-act="step-close">' + MSG_ST.end + '</button></div></div>';
    root().querySelector('.steps-bar i').style.setProperty('--p', '100%');
  }, function (e) { if (F) F.busy = false; throw e; });
}
function stepPick(id) {
  var s = F && cur(); if (!s || !s.pick) return;
  if (s.pick(F.d, id) === false || !F) return;
  goNext();
}
function keep() { var s = cur(); if (!F.done && s && s.read) s.read(F.d); }
function stepBack() {
  if (!F) return;
  if (F.i === 0 && !F.back) return stepsClose();
  keep();
  F.i = F.back ? list().length : F.i - 1;
  F.back = false;
  paint(-1);
}
// מהאישור ומהתגיות — השלב נפתח, ו«המשך» חוזר לאישור
function stepGo(i) { var end = F.i === list().length || F.back; keep(); F.back = end; F.i = i; paint(-1); }
function stepAgain() { F.d = F.cfg.again(F.d); F.first = JSON.stringify(F.d); F.i = 0; F.back = F.done = false; paint(1); }

// ── הסגירה ──
function shut() {
  window.removeEventListener('popstate', onPop);
  document.removeEventListener('keydown', onKey, true);
  if (window.visualViewport) visualViewport.removeEventListener('resize', fit);
  var el = root(); if (el) el.remove();
  F = null;
  document.body.classList.remove('locked');
}
// סגירה בלי שאלה — מה שנפתח במקומו נפתח אחריה
function stepsQuit() { if (!F) return; shut(); if (history.state && history.state.steps) history.back(); }
function stepsClose() {
  if (!F) return;
  keep();
  if (F.done || JSON.stringify(F.d) === F.first) { stepsQuit(); return; }
  return ask(MSG_ST.drop, MSG_ST.dropText, MSG_ST.dropYes, 'warn', MSG_ST.dropNo, true).then(function (v) {
    if (!F) return;
    if (v === true) stepsQuit(); else document.body.classList.add('locked');
  });
}
// «חזור» של הטלפון ושל הדפדפן — עמוד אחד אחורה, ומהראשון ומהסיום — סגירה
function onPop() {
  if (!F) return;
  if (F.done) { shut(); return; }
  history.pushState({ steps: 1 }, '');
  if (!document.querySelector('.veil.open')) stepBack();
}
function onKey(e) {
  if (e.key !== 'Escape' || document.querySelector('.veil.open')) return;
  e.preventDefault(); e.stopPropagation(); stepsClose();
}

var STEPS_ACTIONS = {
  'step-next':  function () { return stepNext(); },
  'step-back':  function () { stepBack(); },
  'step-go':    function (el) { stepGo(+el.dataset.i); },
  'step-pick':  function (el) { stepPick(el.dataset.id); },
  'step-again': function () { stepAgain(); },
  'step-close': function () { stepsClose(); },
  'step-clear': function (el) { var i = el.parentElement.querySelector('input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); }
};

// בחירה שנעשתה מחוץ לעמוד — בחלון שנפתח מעליו; false — אין מסך פתוח
function stepsPick(id) { if (!root()) return false; stepPick(id); return true; }

export { stepsWhen, stepsNote, stepsDates, stepsPick, stepsForm, stepsDress, STEPS_ACTIONS, stepsBad, stepsDay, stepsFaces, stepsField, stepsList, stepsOpen, stepsQuit };

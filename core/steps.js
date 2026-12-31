// core/steps.js — רישום בשלבים על כל המסך, כמו העברה באפליקציה של בנק: עמוד לכל קבוצת נתונים, אישור ומסך סיום. גוף אחד בכל האפליקציות
// הפס — בצבע האפליקציה: חזרה · השם ומתחתיו שם האפליקציה · ✕ · קו ההתקדמות; מתחתיו מה שכבר נבחר בתגיות, השאלה, השדות והכפתור. האייקונים — מהסט של האפליקציה (shellIcon).
import { amtSync, esc, fadeOut } from './ui.js';
import { shellIcon } from './icons.js';
import { dateWheel, dateWheelClose } from './datepair.js';
import { dayToday } from './util.js';

// cfg: title · steps(d) ⟵ [שלב] · okLab · ask(d, go) — שאלה בחלון אחרי האישור ולפני השמירה: אמת כשנפתחה, והתשובה קוראת ל-go · save(d) ⟵ הבטחה, true כשנשמר · done(d) ⟵ { t, big, sub }, ובלעדיו המסך נסגר
//      · who(d) ⟵ [שם, ערך] — מה שנקבע לפני השלבים (הכרטיס שממנו נפתחו): ראשון בתגיות ובאישור, בלי עריכה · again(d) ⟵ טיוטה לרישום נוסף · againLab · sumTitle
// שלב: title · html(d) · wire(root, d) · read(d) — מהשדות לטיוטה · check(d) ⟵ אמת כשתקין, ואחרת קוראת ל-stepsBad · chip(d) · sum(d) ⟵ [[שם, ערך]]
//      · to — היעד בכפתור של השלב שלפניו: «המשך לבחירת סכום»
// עריכה (stepsEdit): עמוד אחד באותה כותרת ובאותם שדות — page (הכותרת) · parts ⟵ [שלב], זה מתחת לזה · chips(d) ⟵ [טקסט] · save(d) ⟵ הבטחה · del(d) ⟵ הבטחה, true כשנמחק · closed() — אחרי הסגירה
//      · pick(d, id) — שלב שהבחירה היא המעבר בו; false — נשארים
var F = null;
var MSG_ST = { sum: 'לפני אישור הפעולה יש לוודא שהפרטים נכונים', next: 'המשך', end: 'סיום', back: 'חזרה', close: 'סגירה', clear: 'ניקוי', none: 'ללא תאריך', today: 'היום', when: 'מתי?', whenHint: 'ניתן לבחור תאריך מלוח השנה', note: 'הערה', noteHint: 'כאן ניתן להוסיף הערה שתוצג בתנועה',
  leave: ['לא השלמת את הפעולה.', 'בטוח שאתה רוצה לצאת?'], stay: 'חזרה', go: 'רוצה לצאת', save: 'שמירה', del: 'מחיקה' };

// נוסחי השדה החסר — כמו באפליקציה של בנק, אחד לכל הרישומים: סכום · מספר מתחת למותר · שדה ריק · בחירה שלא נעשתה
var STEP_ERR = {
  amt: 'אנא הקלד ערך גדול או שווה ל-₪0.01',
  min: function (n) { return 'אנא הקלד ערך גדול או שווה ל-' + n; },
  fld: function (name) { return 'השדה ' + name + ' אינו תקין. אנא נסה שנית'; },
  pick: function (what) { return 'בחר ' + what; }
};

// סכום בשלבים — ה-₪ צמוד למספר, משמאלו, כמו בבנק: בתגיות, בהסבר שמתחת לשדה, בעיגולים ובהצעות
function stepsNis(s) { return String(s).replace(/[\s\u200e\u200f\u00a0]*₪/g, '\u200f₪'); }

function root() { return document.getElementById('steps'); }
function list() { return F.cfg.steps(F.d); }
function cur() { return list()[F.i]; }

// at — 'sum' פותח ישר באישור, ומספר — בשלב הזה
function stepsOpen(cfg, d, at) {
  if (root()) return;
  F = { cfg: cfg, d: d, i: 0, back: false, done: false, first: JSON.stringify(d) };
  F.p = 0;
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
  if (window.visualViewport) { visualViewport.addEventListener('resize', fit); fit(); }
  paint(0);
}
// עריכה — מה שהעמוד קורא מעצמו הוא נקודת ההשוואה: יציאה בלי שינוי אינה שואלת
function stepsEdit(cfg, d) {
  if (root()) return;
  var each = function (f) { return function (a, b) { cfg.parts.forEach(function (s) { if (s[f]) s[f](a, b); }); }; };
  var one = { title: cfg.page, wire: each('wire'), read: each('read'),
    html: function (x) { return cfg.parts.map(function (s, i) { return (i && s.title ? '<h4 class="steps-h">' + esc(s.title) + '</h4>' : '') + s.html(x); }).join(''); },
    check: function (x) { return !cfg.parts.filter(function (s) { return s.check && !s.check(x); }).length; } };
  stepsOpen(Object.assign({ edit: true, okLab: MSG_ST.save, steps: function () { return [one]; } }, cfg), d);
  one.read(F.d); F.first = JSON.stringify(F.d);
}
// המסך בגובה שמעל המקלדת — הכפתור שבתחתית נשאר גלוי גם כשמקלידים
function fit() {
  var el = root(), h = Math.round(visualViewport.height); if (!el) return;
  if (h > F.h + 100) sugClose(); // המקלדת נסגרה
  F.h = h; el.style.setProperty('--st-h', h + 'px');
  var b = el.querySelector('.sf-sug'); if (b) b.scrollIntoView({ block: 'nearest' });
}

// ── הציור ──
function headHTML(n) {
  return '<header class="steps-hd"><div class="steps-in">' +
    '<button type="button" class="steps-ib" data-act="step-back" aria-label="' + MSG_ST.back + '"' + (F.done ? ' hidden' : '') + '>' + shellIcon('prev') + '</button>' +
    '<div class="steps-t"><h2>' + esc(F.cfg.title) + '</h2><p>' + esc(self.APP.name) + '</p></div>' +
    '<button type="button" class="steps-ib" data-act="step-close" aria-label="' + MSG_ST.close + '">' + shellIcon('close') + '</button>' +
    '<div class="steps-bar' + (F.cfg.edit ? ' is-off' : '') + '" role="progressbar" aria-valuemin="1" aria-valuemax="' + (n + 2) + '" aria-valuenow="' + (F.done ? n + 2 : F.i + 1) + '"><i></i></div></div></header>';
}
// מה שכבר נבחר — תגיות מחוברות בקו, ולחיצה פותחת את השלב; החדשה (is-new) יוצאת מאחורי הקודמת, אחרי שהעמוד נכנס
function chipsHTML(ss, dir) {
  if (F.cfg.edit) return F.cfg.chips ? '<div class="steps-chips"><div class="steps-in">' + F.cfg.chips(F.d).filter(Boolean).map(function (c) { return '<span class="steps-chip is-fixed">' + esc(stepsNis(c)) + '</span>'; }).join('') + '</div></div>' : '';
  var h = ss.slice(0, F.back ? ss.length : F.i).map(function (s, i) {
    var c = s.chip ? s.chip(F.d) : '';
    return c && i !== F.i ? '<button type="button" class="steps-chip' + (dir > 0 && i === F.i - 1 ? ' is-new' : '') + '" data-act="step-go" data-i="' + i + '">' + esc(stepsNis(c)) + '</button>' : '';
  }).join('');
  var w = h && F.cfg.who ? F.cfg.who(F.d) : null;
  return h ? '<div class="steps-chips"><div class="steps-in">' + (w ? '<span class="steps-chip is-fixed">' + esc(w[1]) + '</span>' : '') + h + '</div></div>' : '';
}
function sumHTML(ss) {
  var w = F.cfg.who ? F.cfg.who(F.d) : null;
  return (w ? '<div class="steps-row is-fixed"><small>' + esc(w[0]) + '</small><b>' + esc(w[1]) + '</b></div>' : '') + ss.map(function (s, i) {
    return (s.sum ? s.sum(F.d) : []).map(function (r) {
      return '<button type="button" class="steps-row" data-act="step-go" data-i="' + i + '"><small>' + esc(r[0]) + '</small><b>' + esc(r[1]).replace(/[\s\u200e\u200f\u00a0]*₪[\u200e\u200f]*$/, '&rlm;<i>₪</i>') + '</b></button>';
    }).join('');
  }).join('');
}
function nextLab(ss) { if (F.cfg.edit) return F.cfg.okLab; var n = F.back ? null : ss[F.i + 1]; return MSG_ST.next + (n && n.to ? ' ' + n.to : ''); }
// dir — הכיוון שממנו נכנס השלב: 1 קדימה · ‎-1 חזרה · 0 — הפתיחה. העמוד שהיה יוצא מהצד השני, והקו שלמעלה מתארך מהמקום שבו עמד
function paint(dir) {
  var el = root(), ss = list(), s = ss[F.i], old = dir ? el.querySelector('.steps-pg') : null, at = old ? old.scrollTop : 0;
  el.innerHTML = headHTML(ss.length) + '<div class="steps-pg' + (dir ? dir > 0 ? ' is-fwd' : ' is-back' : '') + '" data-ks>' + chipsHTML(ss, dir) +
    '<div class="steps-q' + (s ? '' : ' is-sum') + '"><h3>' + esc(s ? s.title : F.cfg.sumTitle || MSG_ST.sum) + '</h3></div>' +
    '<div class="steps-in steps-bd' + (s ? '' : ' is-sum') + '">' + (s ? s.html(F.d) : sumHTML(ss)) + (F.cfg.del ? '<button type="button" class="steps-del" data-act="step-del">' + MSG_ST.del + '</button>' : '') + '</div>' +
    '<div class="steps-ft' + (s ? ' is-end' : '') + '"><button type="button" class="btn" data-act="step-next" data-ksave data-noguard>' + esc(s ? nextLab(ss) : F.cfg.okLab) + '</button></div></div>';
  barTo((F.i + 1) / (ss.length + 2) * 100);
  if (old) ghost(el, old, at, dir);
  dress(el);
  amtSync(el);
  if (s && s.wire) s.wire(el, F.d);
  var c = el.querySelector('.steps-chips .steps-in'); if (c) c.scrollLeft = -c.scrollWidth;
  var inp = el.querySelector('[data-first]'); if (inp) inp.focus();
}
function barTo(p) {
  var b = root().querySelector('.steps-bar i');
  b.style.setProperty('--p', F.p + '%'); void b.offsetWidth;
  F.p = Math.round(p); b.style.setProperty('--p', F.p + '%');
}
// העמוד היוצא — תמונה בלבד: בלי מזהים, בלי לחיצות, ויורד בסוף התנועה
function ghost(el, old, at, dir) {
  old.querySelectorAll('[id]').forEach(function (e) { e.removeAttribute('id'); });
  old.className = 'steps-pg is-out' + (dir > 0 ? ' to-r' : ' to-l'); old.inert = true;
  old.style.top = el.querySelector('.steps-hd').offsetHeight + 'px';
  el.appendChild(old); old.scrollTop = at;
  setTimeout(function () { old.remove(); }, 260);
}
// השדות בצורת הבנק: סכום — ה-₪ צמוד למספר; שדה טקסט — שמו עולה מעליו ונקטן כשעומדים עליו; ובשניהם ✕ לניקוי; תאריך — «היום, 28.12.26» ולוח בקצה, ולחיצה פותחת את הבורר (core/datepair.js)
function xBtn(c) { return '<button type="button" class="sf-x' + (c || '') + '" data-act="step-clear" tabindex="-1" aria-label="' + MSG_ST.clear + '">' + shellIcon('close') + '</button>'; }
function dress(el) {
  el.querySelectorAll('.sf>input[placeholder=" "]:not([readonly])').forEach(function (i) { if (!i.nextElementSibling || !i.nextElementSibling.matches('.sf-x')) i.insertAdjacentHTML('afterend', xBtn(' sf-xt')); });
  el.querySelectorAll('input[data-amt]').forEach(function (i) {
    if (i.closest('.sf-amt')) return;
    var w = document.createElement('span'); w.className = 'sf-amt';
    i.replaceWith(w); w.appendChild(i);
    w.insertAdjacentHTML('beforeend', '<i class="sf-nis" aria-hidden="true">₪</i>' + xBtn());
    if (!i.placeholder) i.placeholder = '0';
  });
  el.querySelectorAll('input[type=date]').forEach(function (i) {
    var w = document.createElement('span'); w.className = 'sf-date';
    i.type = 'hidden';
    i.replaceWith(w); w.innerHTML = '<b></b>' + shellIcon('date') + '<button type="button" class="sf-db"></button>'; w.appendChild(i);
    dateText(i);
    w.querySelector('.sf-db').addEventListener('click', function () {
      dateWheel('g', i.value || dayToday(), function (iso) { i.value = iso; dateText(i); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); });
    });
  });
}
function dateText(i) {
  var b = i.parentElement.querySelector('b'), t = i.value ? stepsDay(i.value) : MSG_ST.none;
  b.textContent = t; b.classList.toggle('is-none', !i.value);
  i.parentElement.querySelector('.sf-db').setAttribute('aria-label', MSG_ST.when + ' ' + t);
}
// «היום, 28.12.26» · «24.12.26»
function stepsDay(iso) {
  var p = String(iso || '').slice(0, 10).split('-'), n = new Date();
  if (p.length < 3) return '';
  var t = +p[0] === n.getFullYear() && +p[1] === n.getMonth() + 1 && +p[2] === n.getDate();
  return (t ? MSG_ST.today + ', ' : '') + p[2] + '.' + p[1] + '.' + p[0].slice(2);
}

// שדות שנוספו לעמוד אחרי הציור
function stepsDress(el) { if (el) { dress(el); amtSync(el); } }

// ── אבני הבניין של העמודים ──
// שדה — התווית מעל, והערך גדול על קו; שדה טקסט ריק (placeholder=" ") — התווית בתוכו, וכשעומדים עליו או ממלאים — מעליו; hint — שורה קטנה מתחת לקו
function stepsField(lab, input, hint) { return '<label class="sf"><span>' + esc(lab) + '</span>' + input + (hint ? '<small class="sf-h">' + esc(stepsNis(hint)) + '</small>' : '') + '</label>'; }
// תאריך והערה — אותו נוסח ואותו הסבר בכל רישום ובכל עריכה; attrs — מאפיינים נוספים לשדה
function stepsWhen(id, iso, attrs) { return stepsField(MSG_ST.when, '<input id="' + id + '" type="date" ' + (attrs || '') + ' value="' + esc(iso || '') + '">', MSG_ST.whenHint); }
function stepsNote(id, txt) { return stepsField(MSG_ST.note, '<input id="' + id + '" type="text" autocomplete="off" placeholder=" " value="' + esc(txt || '') + '">', MSG_ST.noteHint); }
// שדה שם עם הצעות — כמו בחירת שם בבנק: עומדים על השדה והרשימה נפתחת מתחתיו, שתי שורות והשאר בגלילה; ההקלדה מצמצמת לפי תחילת מילה, ובלי התאמה הרשימה נסגרת; ועל שדה שכבר נבחר בו — הרשימה כולה.
// הבחירה ממלאת את השדה, והמעבר — בכפתור. items() ⟵ [{ id, name, sub }], והסדר — של האפליקציה (האחרונים ראשונים)
function stepsName(lab, id, val) { return '<div class="sf"><span>' + esc(lab) + '</span><input id="' + id + '" type="text" autocomplete="off" placeholder=" " role="combobox" aria-expanded="false" aria-label="' + esc(lab) + '" value="' + esc(val || '') + '"></div>'; }
function stepsSug(id, items) {
  var i = document.getElementById(id), f = i.parentElement;
  var open = function () {
    var q = i.dataset.id ? '' : i.value.trim(), l = items().filter(function (x) { return !q || (' ' + x.name).indexOf(' ' + q) >= 0; });
    if (q) l = l.filter(function (x) { return x.name.indexOf(q) === 0; }).concat(l.filter(function (x) { return x.name.indexOf(q) !== 0; }));
    sugClose();
    if (!l.length || l.length === 1 && l[0].name === q) return;
    var b = document.createElement('div'); b.className = 'sf-sug';
    b.innerHTML = '<div role="listbox">' + l.map(function (x) { return '<button type="button" role="option" tabindex="-1" data-id="' + esc(x.id || '') + '"><span>' + esc(x.name) + '</span>' + (x.sub ? '<small>' + esc(stepsNis(x.sub)) + '</small>' : '') + '</button>'; }).join('') + '</div><i></i>';
    b.addEventListener('mousedown', function (e) { e.preventDefault(); }); // הלחיצה אינה מוציאה מהשדה
    b.addEventListener('click', function (e) { var o = e.target.closest('button'); if (o) stepsFill(id, o.firstChild.textContent, o.dataset.id); });
    f.appendChild(b); i.setAttribute('aria-expanded', 'true');
    // פס הגלילה, בזמנים של הבנק: מופיע בפתיחה לשנייה וחצי ונמוג, חוזר בכל גלילה ונמוג כשהיא נעצרת; רשימה שנכנסת כולה — בלי פס
    var v = b.firstChild, bar = b.lastChild, h = v.clientHeight, over = v.scrollHeight - h, len = Math.max(8.5, h * h / v.scrollHeight), off;
    var glow = function (ms) { clearTimeout(off); bar.classList.add('is-on'); off = setTimeout(function () { bar.classList.remove('is-on'); }, ms); };
    if (over > 4) {
      bar.style.height = len + 'px'; glow(1550);
      v.addEventListener('scroll', function () { bar.style.top = v.scrollTop / over * (h - len) + 'px'; glow(320); });
    }
    b.scrollIntoView({ block: 'nearest' });
  };
  i.addEventListener('focus', open); i.addEventListener('click', open); i.addEventListener('input', function () { i.dataset.id = ''; if (document.activeElement === i) open(); }); i.addEventListener('blur', sugClose);
}
function sugClose() {
  var b = root() && root().querySelector('.sf-sug'); if (!b) return false;
  b.parentElement.querySelector('input').setAttribute('aria-expanded', 'false'); b.remove(); return true;
}
// ערך שנבחר — בהצעות או בעיגול; key — המזהה שלו, ב-data-id של השדה, והקלדה מוחקת אותו
function stepsFill(id, v, key) {
  var i = document.getElementById(id); i.value = v;
  i.dispatchEvent(new Event('input', { bubbles: true })); sugClose();
  i.dataset.id = key || '';
}
// שדה שבוחרים בו מרשימה קבועה — כמו בחירת בנק: חץ בקצה, ולחיצה פותחת חלון על כל המסך, שורה לכל אפשרות; הערך הוא השם. סגירה בלי בחירה — miss באדום, וב«המשך» — STEP_ERR.fld, כמו בבנק.
// names() ⟵ השמות · ico(name) ⟵ האייקון שבעיגול, וגם בשדה עצמו אחרי הבחירה
function stepsSelect(lab, id, val) {
  return '<div class="sf sf-sel"><span>' + esc(lab) + '</span><input id="' + id + '" type="text" readonly placeholder=" " role="button" aria-haspopup="dialog" aria-label="' + esc(lab) + '" value="' + esc(val || '') + '"><i class="sf-ic"></i>' + shellIcon('next') + '</div>';
}
function stepsWin(id, title, names, ico, miss) {
  var i = document.getElementById(id), mark = i.nextElementSibling;
  var face = function () { mark.innerHTML = i.value ? ico(i.value) : ''; };
  face();
  var open = function () {
    if (document.querySelector('.stw:not(.is-gone)')) return;
    var w = document.createElement('div'); w.className = 'stw';
    w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true'); w.setAttribute('aria-label', title);
    w.innerHTML = '<div class="stw-box"><button type="button" class="stx-x" aria-label="' + MSG_ST.close + '">' + shellIcon('close') + '</button><h3>' + esc(title) + '</h3><div class="stw-ls">' +
      names().map(function (x) { return '<button type="button"' + (x === i.value ? ' aria-current="true"' : '') + '><i>' + ico(x) + '</i><span>' + esc(x) + '</span></button>'; }).join('') + '</div></div>';
    w._miss = function () { if (!i.value) { badClear({ target: i }); stepsBad(miss, id); } };
    w.addEventListener('click', function (e) {
      var b = e.target.closest('.stw-ls button');
      if (b) { i.value = b.lastChild.textContent; face(); i.dispatchEvent(new Event('input', { bubbles: true })); }
      if (b || e.target === w || e.target.closest('.stx-x')) winClose();
    });
    root().appendChild(w); w.querySelector('.stx-x').focus({ preventScroll: true });
  };
  i.addEventListener('click', open);
  i.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
}
function winClose() { var w = document.querySelector('.stw:not(.is-gone)'); if (w) { w._miss(); fadeOut(w); } return !!w; }
// הסבר אחד מתחת לשני הבוררים (לועזי ועברי)
function stepsDates(html) { return html + '<small class="sf-h">' + MSG_ST.whenHint + '</small>'; }
function nameMark(n) { var p = String(n || '?').trim().split(/\s+/); return (p[0] || '?').charAt(0) + (p[1] ? p[1].charAt(0) : ''); }
// האחרונים — עיגולים בשורה: [{ id, name, sub, ico }]; השם בשתי שורות, המילה הראשונה למעלה — או name ומתחתיו sub
function stepsFaces(a) {
  return a.length ? '<div class="steps-faces">' + a.map(function (x) {
    return '<button type="button" data-act="step-pick" data-id="' + esc(x.id) + '"><i>' + (x.ico || esc(nameMark(x.name))) + '</i><span>' + (x.sub ? esc(stepsNis(x.name)) + '<br>' + esc(x.sub) : esc(x.name).replace(' ', '<br>')) + '</span></button>';
  }).join('') + '</div>' : '';
}
// חסר או אינו תקין — הקו באדום, והכיתוב במקום ההסבר שמתחת לשדה id, בלי להזיז את העמוד (ובלי id — בסוף העמוד); כל השדות החסרים מסומנים יחד,
// וכל אחד מתנקה כשמתקנים אותו. מחזירה false כשאין מסך פתוח, והקורא מציג טוסט
function stepsBad(msg, id) {
  var el = root(); if (!el) return false;
  var i = id && document.getElementById(id), f = i && i.closest('.sf,.fld'), one = !el.querySelector('.sf-err');
  var p = document.createElement('p'); p.className = 'sf-err'; p.setAttribute('role', 'alert'); p.textContent = msg;
  if (f) { f.classList.add('is-bad'); f.appendChild(p); } else el.querySelector('.steps-bd').appendChild(p);
  if (one) p.scrollIntoView({ block: 'nearest' });
  return true;
}
function badClear(e) {
  var f = e && e.target.closest('.is-bad');
  root().querySelectorAll('.sf-err').forEach(function (p) { if (!e || p.parentElement === f || !p.parentElement.matches('.is-bad')) p.remove(); });
  root().querySelectorAll('.is-bad').forEach(function (x) { if (!e || x === f) x.classList.remove('is-bad'); });
}

// ── התנועה בין העמודים ──
function goNext() { var n = list().length; F.i = F.back ? n : F.i + 1; F.back = false; paint(1); }
function stepNext() {
  if (!F || F.done || F.busy) return;
  var s = cur();
  if (s) {
    if (s.read) s.read(F.d);
    badClear();
    if (s.check && !s.check(F.d)) return;
    if (!F.cfg.edit) { goNext(); return; }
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
    barTo(100);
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
  var el = root(), c = F && F.cfg.closed; if (el) fadeOut(el);
  F = null;
  document.body.classList.remove('locked');
  if (c) c();
}
// סגירה בלי שאלה — מה שנפתח במקומו נפתח אחריה
function stepsQuit() { if (!F) return; shut(); if (history.state && history.state.steps) history.back(); }
function stepsClose() {
  if (!F) return;
  keep();
  if (F.done || JSON.stringify(F.d) === F.first) { stepsQuit(); return; }
  leaveAsk();
}
// יציאה באמצע — חלון משלו, כמו באפליקציה של בנק ושונה מחלון השאלה: ציור, שתי שורות ושני כפתורים שווים; ✕, Escape ו«חזור» — נשארים
var LEAVE_ART = '<svg viewBox="6 19 116 124" aria-hidden="true"><path class="a-bg" d="M12 58c8-10 26-3 44-16S92 18 110 32s16 48 10 66-22 28-48 32-52 2-62-16S2 70 12 58z"/>' +
  '<g transform="rotate(-6 60 72)"><rect class="a-pg" x="31" y="24" width="60" height="82" rx="6"/><path class="a-ln" d="M57 46h22M57 65h22M57 84h14"/><path class="a-ok" d="M40.5 46l3.5 3.5 6-7M40.5 65l3.5 3.5 6-7"/><circle class="a-no" cx="45" cy="84" r="4.5"/></g>' +
  '<g transform="rotate(38 92 92)"><path class="a-pen" d="M87 62h11v36l-5.5 11-5.5-11z"/><path class="a-tip" d="M87 98h11l-5.5 11z"/><path class="a-cap" d="M87 62h11v7H87z"/></g></svg>';
function leaveAsk() {
  if (document.querySelector('.stx:not(.is-gone)')) return;
  var x = document.createElement('div');
  x.className = 'stx'; x.setAttribute('role', 'alertdialog'); x.setAttribute('aria-modal', 'true'); x.setAttribute('aria-label', MSG_ST.leave.join(' '));
  x.innerHTML = '<div class="stx-box"><button type="button" class="stx-x" data-act="step-stay" aria-label="' + MSG_ST.close + '">' + shellIcon('close') + '</button>' + LEAVE_ART +
    '<p>' + MSG_ST.leave.join('<br>') + '</p><div class="stx-b"><button type="button" data-act="step-stay">' + MSG_ST.stay + '</button><button type="button" data-act="step-leave">' + MSG_ST.go + '</button></div></div>';
  root().appendChild(x);
  x.tabIndex = -1; x.focus();
}
function leaveNo() { var x = document.querySelector('.stx:not(.is-gone)'); if (x) fadeOut(x); return !!x; }
// «חזור» של הטלפון ושל הדפדפן — עמוד אחד אחורה, ומהראשון ומהסיום — סגירה
function onPop() {
  if (!F) return;
  if (F.done) { shut(); return; }
  history.pushState({ steps: 1 }, '');
  if (!dateWheelClose(false) && !winClose() && !sugClose() && !leaveNo() && !document.querySelector('.veil.open')) stepBack();
}
function onKey(e) {
  if (e.key !== 'Escape' || document.querySelector('.veil.open')) return;
  e.preventDefault(); e.stopPropagation(); if (!winClose() && !sugClose() && !leaveNo()) stepsClose();
}

var STEPS_ACTIONS = {
  'step-next':  function () { return stepNext(); },
  'step-back':  function () { stepBack(); },
  'step-go':    function (el) { stepGo(+el.dataset.i); },
  'step-pick':  function (el) { stepPick(el.dataset.id); },
  'step-again': function () { stepAgain(); },
  'step-close': function () { stepsClose(); },
  'step-stay':  function () { leaveNo(); },
  'step-leave': function () { leaveNo(); setTimeout(stepsQuit, 160); }, // החלון נמוג, ואחריו המסך
  'step-del':   function () { return F.cfg.del(F.d).then(function (ok) { if (!F) return; if (ok === true) stepsQuit(); else document.body.classList.add('locked'); }); },
  'step-clear': function (el) { var i = el.parentElement.querySelector('input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); }
};

export { STEP_ERR, stepsFill, stepsName, stepsSug, stepsWhen, stepsNote, stepsDates, stepsSelect, stepsWin, stepsDress, stepsEdit, STEPS_ACTIONS, stepsBad, stepsDay, stepsFaces, stepsField, stepsNis, stepsOpen, stepsQuit };

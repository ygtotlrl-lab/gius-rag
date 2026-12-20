// app/screens/screen.js — מסך התצוגה («יש קונה עולמו»): מה מוצג במסך בכל יום, וההגדרות שלו
// האירועים — ימי ההולדת, ימי ההולדת במשפחה, היארצייטים והתאריכים האחרים מהכרטיסים, לפי התאריך העברי, וימי הנישואין —
// מושהים כברירת מחדל, ונכנסים למסך רק כשמשחררים אותם ליום שלהם (kind 'ev', hidden: false), בשורה שלהם או ב«השבוע במסך»;
// ובאירוע — גם שעות ליום אחד. הקדשה ידנית (`gr_screen`, kind 'ded') — במסך מרגע שנרשמה.
// תאריך בכרטיס בלי «שם לתצוגה במסך» — מושהה, ובמקום השם «חסר פרטים», עד שמשלימים אותו בכרטיס.
// «לזכות השותפים» שבתחתית המסך — הכרטיסים שמסומנים VIP. דף התצוגה — בריפו הדפים, דרך השער gr-gate, באותו חישוב.
import { comboValue, esc, openModal, toast } from '../../core/ui.js';
import { dayAdd, dayNoon, dayToday } from '../../core/util.js';
import { hebNext, hebrewDate } from '../../core/hebrew.js';
import { datePairHTML, hebFull } from '../../core/datepair.js';
import { KV_TABLE } from '../constants.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { $, checked, dmyDate, donorById, emptyHint, pauseBtnHTML, pauseTagHTML, gSortDonors, insert, settingJson, update, upsertBy, val } from '../domain.js';
import { comboDef, comboHTML } from '../../core/ui.js';

var SCR_PAGE_URL = 'https://ygtotlrl-lab.github.io/dapim/screen/';
var SCR_CFG_KEY = 'screen_cfg', SCR_CODE_KEY = 'screen_code';
var SCR_DOW = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
// «השבוע במסך» עובר לשבוע הבא במוצאי שבת, בשעה הזו
var SCR_WEEK_HOUR = 20;
// הסוגים — כמו בתאריכים שבכרטיס, ויום ההולדת של בעל הכרטיס עצמו
var SCR_KINDS = { birth: 'יום הולדת', family: 'יום הולדת במשפחה', yahrzeit: 'יארצייט', other: 'תאריך', wed: 'יום נישואין', ded: 'הקדשה' };
// ברירת המחדל — כמו ב«יש קונה עולמו», ונערכת בהגדרות המסך
var SCR_DEFAULT = {
  layout: 'port', secs: 10, title: 'הפעילות במרכז החסד', sub: 'מוקדשת היום, {תאריך},', board: 'לזכות השותפים היקרים',
  texts: { birth: 'מזל טוב ליום הולדתו', family: 'מזל טוב ליום ההולדת', yahrzeit: 'לעילוי נשמת', other: 'לזכות', wed: 'מזל טוב ליום הנישואין' }
};
var MSG_SCR_NEED_TEXT = 'נא למלא כותרת או שם';
var MSG_SCR_TIMES = 'שעת הסיום — אחרי שעת ההתחלה';
var MSG_SCR_NEED_DAY = 'נא לבחור תאריך';
var MSG_SCR_NEED_WED = 'נא לבחור את תאריך החתונה';
var MSG_SCR_MISSING = 'חסר «שם לתצוגה במסך» — משלימים בתאריכים הנוספים שבכרטיס ';
var SCR_MISSING = 'חסר פרטים';
var MSG_SCR_COPIED = 'הקישור למסך הועתק';
var MSG_SCR_COPY_FAIL = 'ההעתקה נכשלה';

function scrCfg() {
  var c = settingJson(SCR_CFG_KEY, {}) || {};
  return {
    layout: c.layout === 'land' ? 'land' : 'port',
    title: c.title != null ? String(c.title) : SCR_DEFAULT.title,
    sub: c.sub != null ? String(c.sub) : SCR_DEFAULT.sub,
    secs: Math.min(60, Math.max(4, +c.secs || SCR_DEFAULT.secs)),
    board: c.board != null ? String(c.board) : SCR_DEFAULT.board,
    texts: Object.assign({}, SCR_DEFAULT.texts, c.texts || {})
  };
}

// ── היום במסך — אותו חישוב כמו בשער של דף התצוגה ──
function onDay(iso, day) { return !!iso && hebNext(String(iso).slice(0, 10), dayNoon(day)) === day; }
function scrAutos(day) {
  var out = [];
  state.donors.forEach(function (d) {
    if (d.is_general) return;
    if (onDay(d.birth_date, day)) out.push({ key: d.client_id + '|b', kind: 'birth', name: d.name, donor: d });
    (Array.isArray(d.dates) ? d.dates : []).forEach(function (x) {
      if (!x || !onDay(x.date, day)) return;
      var k = SCR_KINDS[x.kind] && x.kind !== 'birth' && x.kind !== 'ded' ? x.kind : 'other';
      out.push({ key: d.client_id + '|' + x.id, kind: k, name: String(x.show || '').trim(), donor: d });
    });
  });
  // ימי הנישואין — במסך הזה ולא בכרטיס, כדי שזוג לא ייכנס פעמיים (פעם מכל אחד מבני הזוג); חוזרים בכל שנה באותו תאריך עברי
  state.scrRows.forEach(function (r) {
    if (r.kind !== 'wed' || r.sday > day || !onDay(r.sday, day)) return;
    var d = r.donor_client_id ? donorById(r.donor_client_id) : null;
    out.push({ key: 'w|' + r.client_id, kind: 'wed', name: r.body, donor: d, wed: r });
  });
  return out;
}
function scrEvRow(day, key) {
  for (var i = 0; i < state.scrRows.length; i++) {
    var r = state.scrRows[i];
    if (r.kind === 'ev' && r.sday === day && r.ev_key === key) return r;
  }
  return null;
}
function scrSlides(day) {
  var cfg = scrCfg(), out = [];
  scrAutos(day).forEach(function (a) {
    var r = scrEvRow(day, a.key);
    out.push({ auto: a, row: r, kind: a.kind, head: cfg.texts[a.kind] || '', name: a.name, missing: !a.name,
               hidden: !a.name || !r || !!r.hidden, all_day: !r || r.all_day, from: r && r.t_from, to: r && r.t_to });
  });
  state.scrRows.forEach(function (r) {
    if (r.kind !== 'ded') return;
    var d = r.donor_client_id ? donorById(r.donor_client_id) : null;
    if (r.donor_client_id && !d) return;
    if (r.sday !== day) return;
    out.push({ row: r, kind: 'ded', head: r.head, name: r.body, donor: d, hidden: !!r.hidden, all_day: r.all_day, from: r.t_from, to: r.t_to });
  });
  return out.sort(function (a, b) {
    var x = a.all_day ? '' : a.from, y = b.all_day ? '' : b.from;
    return x < y ? -1 : x > y ? 1 : 0;
  });
}
function scrVip() { return state.donors.filter(function (d) { return d.starred && !d.is_general; }); }

// השם בהקדשה — כמו בשאר המסכים: חיפוש כרטיס או שם חופשי
comboDef('donor-screen', { val: true, max: 30,
  items: function () {
    return gSortDonors(state.donors, 'abc').map(function (d) {
      return { value: d.client_id, label: d.name, sub: d.phone || '', find: [d.name, d.phone || ''].join('\n') };
    });
  },
  pick: function () {} });

function scrDayTitle(day) { return 'יום ' + SCR_DOW[dayNoon(day).getDay()] + ' · ' + hebrewDate(dayNoon(day)); }
function scrHours(s) { return s.all_day ? 'כל היום' : s.from + '–' + s.to; }

function viewScreen() {
  var day = state.scrDay || dayToday(), today = dayToday(), cfg = scrCfg();
  var list = scrSlides(day), shown = list.filter(function (s) { return !s.hidden; }).length;
  var h = '<section class="card">' +
    '<div class="jn-nav">' +
      '<button class="btn ghost sm ic" data-act="scr-day" data-day="' + esc(dayAdd(day, -1)) + '" aria-label="היום הקודם">' + icon('prev') + '</button>' +
      '<b>' + esc(scrDayTitle(day)) + '<small>' + esc(dmyDate(day) + (day === today ? ' · היום' : '')) + '</small></b>' +
      '<button class="btn ghost sm ic" data-act="scr-day" data-day="' + esc(dayAdd(day, 1)) + '" aria-label="היום הבא">' + icon('next') + '</button>' +
    '</div>' +
    '<div class="scr-acts">' +
      '<button class="scr-act" data-act="scr-ded">' + icon('plus') + 'הקדשה</button>' +
      '<button class="scr-act" data-act="scr-wed">' + icon('plus') + 'יום נישואין</button>' +
      '<button class="scr-act" data-act="scr-link">' + icon('link') + 'קישור מסך תצוגה</button>' +
      '<button class="scr-act" data-act="scr-cfg">' + icon('settings') + 'הגדרות</button>' +
    '</div>' +
  '</section>';
  h += scrWeekHTML();
  if (day === today) h += '<section class="card"><h2 class="scr-now">' + icon('screen') + 'עכשיו במסך</h2><div id="scr-live" class="scr-live ' + cfg.layout + '"></div></section>';
  h += '<section class="card"><h2>במסך ביום הזה<span class="cnt">' + shown + '</span></h2>';
  h += list.length ? '<div class="scr-list">' + list.map(scrRowHTML).join('') + '</div>' : emptyHint('אין במסך ביום הזה — רק «' + cfg.board + '»');
  h += '</section>';
  h += scrWedListHTML();
  var vip = scrVip();
  h += '<section class="card"><h2>' + esc(cfg.board || SCR_DEFAULT.board) + '<span class="cnt">' + vip.length + '</span></h2>' +
    (vip.length ? '<p class="scr-vip">' + vip.map(function (d) { return esc(d.name); }).join(' · ') + '</p>'
                : emptyHint('אין כרטיסי VIP — מסמנים בכוכב בטופס הכרטיס')) + '</section>';
  return h;
}
function scrRowHTML(s) {
  var id = s.row ? s.row.client_id : '';
  var act = s.auto ? 'data-act="scr-ev" data-key="' + esc(s.auto.key) + '"' : 'data-act="scr-ded" data-id="' + esc(id) + '"';
  return '<div class="scr-row k-' + s.kind + (s.hidden ? ' off' : '') + '">' +
    '<button class="scr-main" ' + act + '>' +
      // התגיות בשורה משלהן מעל הטקסט — הסוג, השעות והמצב; והטקסט מתחתן, מיושר לאותו קו בכל השורות
      '<span class="scr-top"><span class="scr-k">' + esc(SCR_KINDS[s.kind]) + '</span>' +
        '<span class="scr-h" dir="ltr">' + esc(scrHours(s)) + '</span>' + (s.hidden ? pauseTagHTML('מושהה') : '') + '</span>' +
      '<small>' + esc(s.head || '') + '</small><b' + (s.missing ? ' class="miss"' : '') + '>' + esc(s.missing ? SCR_MISSING : s.name) + '</b>' +
      (s.donor && s.donor.name !== s.name ? '<em>' + esc(s.donor.name) + '</em>' : '') +
    '</button>' +
    // בכל שורה — והשורה שחסרים בה פרטים מושהית עד שמשלימים בכרטיס, והכפתור שלה אינו פעיל
    (s.missing ? pauseBtnHTML('scr-pause', 'disabled', true, '', MSG_SCR_MISSING + s.auto.donor.name)
               : pauseBtnHTML('scr-pause', s.auto ? 'data-key="' + esc(s.auto.key) + '"' : 'data-id="' + esc(id) + '"', s.hidden, s.auto ? 'השהייה ליום הזה' : 'השהייה', s.auto ? 'שחרור למסך' : 'חידוש')) +
  '</div>';
}

// ── השבוע במסך — האירועים של השבוע, מראשון עד שבת, לאישור מראש; ממוצאי שבת בשעה SCR_WEEK_HOUR — השבוע הבא ──
function scrWeek() {
  var today = dayToday(), dow = dayNoon(today).getDay();
  var start = dow === 6 && new Date().getHours() >= SCR_WEEK_HOUR ? dayAdd(today, 1) : dayAdd(today, -dow), days = [];
  for (var i = 0; i < 7; i++) { var d = dayAdd(start, i); if (d >= today) days.push(d); }
  return { start: start, end: dayAdd(start, 6), days: days };
}
function scrWeekItems() {
  var out = [];
  scrWeek().days.forEach(function (day) {
    scrSlides(day).forEach(function (s) { if (s.auto) out.push({ day: day, s: s }); });
  });
  return out;
}
function scrWeekHTML() {
  var w = scrWeek(), items = scrWeekItems();
  var pend = items.filter(function (x) { return x.s.hidden && !x.s.missing; }).length, h = '', cur = '';
  items.forEach(function (x) {
    if (x.day !== cur) { cur = x.day; h += '<h3 class="scr-wday">יום ' + esc(SCR_DOW[dayNoon(x.day).getDay()]) + '<span>' + esc(hebrewDate(dayNoon(x.day)) + ' · ' + dmyDate(x.day)) + '</span></h3>'; }
    var s = x.s, k = 'data-key="' + esc(s.auto.key) + '" data-day="' + esc(x.day) + '"';
    h += '<div class="scr-row k-' + s.kind + (s.hidden ? ' off' : '') + '">' +
      '<button class="scr-main" data-act="scr-day" data-day="' + esc(x.day) + '">' +
        '<span class="scr-top"><span class="scr-k">' + esc(SCR_KINDS[s.kind]) + '</span>' + (s.hidden ? pauseTagHTML('מושהה') : '') + '</span>' +
        '<b' + (s.missing ? ' class="miss"' : '') + '>' + esc(s.missing ? SCR_MISSING : s.name) + '</b>' +
        (s.donor && s.donor.name !== s.name ? '<em>' + esc(s.donor.name) + '</em>' : '') +
      '</button>' +
      (s.missing ? pauseBtnHTML('scr-pause', 'disabled', true, '', MSG_SCR_MISSING + s.auto.donor.name)
                 : pauseBtnHTML('scr-pause', k, s.hidden, 'השהייה ליום הזה', 'שחרור למסך')) +
    '</div>';
  });
  return '<section class="card"><h2>השבוע במסך<span class="cnt">' + pend + '</span></h2>' +
    '<p class="scr-wsub">' + esc(dmyDate(w.start) + ' – ' + dmyDate(w.end)) + (pend ? ' · ממתינים לאישור ' + pend : '') + '</p>' +
    (items.length ? '<div class="scr-list">' + h + '</div>' +
      (pend ? '<button class="btn scr-wall" data-act="scr-week-all">' + icon('check') + 'אישור כל השבוע</button>' : '')
                  : emptyHint('אין אירועים מהכרטיסים בשבוע הזה')) + '</section>';
}
// אישור כל השבוע — כל אירוע מושהה שאינו חסר פרטים משוחרר ליום שלו
function scrWeekAll() {
  return scrWeekItems().filter(function (x) { return x.s.hidden && !x.s.missing; })
    .reduce(function (p, x) { return p.then(function () { return scrPause(x.s.auto.key, '', x.day); }); }, Promise.resolve());
}

// הציור — כרטיס «עכשיו במסך» נשאר במקומו, וכל השאר מתחלף סביבו: iframe שיוצא מהדף ונכנס אליו נטען מחדש,
// והציור שאחרי כל בדיקה מחזורית היה מהבהב את דף התצוגה
function scrViewPut(view, html) {
  var keep = _live && _live.isConnected ? _live.closest('section') : null;
  if (!keep || keep.parentNode !== view) { view.innerHTML = html; return; }
  var tmp = document.createElement('div');
  tmp.innerHTML = html;
  var ph = tmp.querySelector('#scr-live'), sec = ph ? ph.closest('section') : null;
  if (!sec || sec.parentNode !== tmp) { view.innerHTML = html; return; }
  var before = true;
  Array.prototype.slice.call(view.childNodes).forEach(function (c) { if (c !== keep) view.removeChild(c); });
  Array.prototype.slice.call(tmp.children).forEach(function (c) {
    if (c === sec) { before = false; return; }
    if (before) view.insertBefore(c, keep); else view.appendChild(c);
  });
}

// ── עכשיו במסך — דף התצוגה עצמו, מוקטן; נטען פעם אחת ונשמר בין הציורים, ונטען מחדש כשמשהו במסך השתנה ──
var _live = null, _liveVer = '', _liveT = 0, _liveRO = null;
var LIVE_W = { land: [1920, 1080], port: [1080, 1920] };
function scrLiveMount() {
  var box = $('#scr-live');
  if (!box) return;
  var code = settingJson(SCR_CODE_KEY, ''), cfg = scrCfg();
  if (!code) { box.innerHTML = '<button class="jn-act" data-act="scr-link">' + icon('link') + 'יצירת הקישור למסך</button>'; return; }
  var ver = JSON.stringify([cfg, state.scrRows.map(function (r) { return r.updated_at; }), state.donors.length]);
  if (!_live) {
    _live = document.createElement('iframe');
    _live.title = 'עכשיו במסך'; _live.setAttribute('tabindex', '-1'); _live.setAttribute('loading', 'lazy');
    _live.src = SCR_PAGE_URL + '#' + code;
    _liveVer = ver;
  } else if (ver !== _liveVer) {
    // השינוי נשמר במכשיר ונדחף לשרת תוך שניות — הדף נטען מחדש אחרי הדחיפה
    _liveVer = ver; clearTimeout(_liveT);
    _liveT = setTimeout(function () { if (_live) _live.src = SCR_PAGE_URL + '?' + Date.now() + '#' + code; }, 4000);
  }
  var wh = LIVE_W[cfg.layout];
  box.className = 'scr-live ' + cfg.layout;
  _live.style.width = wh[0] + 'px'; _live.style.height = wh[1] + 'px';
  if (_live.parentNode !== box) box.appendChild(_live);
  var fit = function () { var sc = box.clientWidth / wh[0]; _live.style.transform = 'scale(' + sc + ')'; box.style.height = Math.round(wh[1] * sc) + 'px'; };
  fit();
  if (_liveRO) _liveRO.disconnect();
  if (window.ResizeObserver) { _liveRO = new ResizeObserver(fit); _liveRO.observe(box); }
}

// השהייה — הקדשה: בשורה שלה; אירוע אוטומטי: ליום שלו, בשורת התערבות לאירוע ולתאריך, ובלעדיה — חדשה,
// שמשחררת אותו למסך (בלי שורה — מושהה)
function scrPause(key, id, day) {
  if (id) { var r = state.scrRows.filter(function (x) { return x.client_id === id; })[0]; return r ? update('gr_screen', id, { hidden: !r.hidden }) : Promise.resolve(); }
  day = day || state.scrDay || dayToday();
  var cur = scrEvRow(day, key);
  return cur ? update('gr_screen', cur.client_id, { hidden: !cur.hidden })
             : insert('gr_screen', { kind: 'ev', sday: day, ev_key: key, hidden: false, all_day: true });
}

// ── שעות — כל היום, או משעה עד שעה ──
function hoursHTML(r) {
  var all = !r || r.all_day !== false;
  return '<label class="fld chk"><input type="checkbox" id="sc-all" data-chg="scr-all"' + (all ? ' checked' : '') + '><span>כל היום</span></label>' +
    '<div class="f2 f2-tight" id="sc-hours"' + (all ? ' hidden' : '') + '>' +
      '<label class="fld"><span>משעה</span><input class="inp" type="time" id="sc-from" value="' + esc(r && r.t_from || '') + '"></label>' +
      '<label class="fld"><span>עד שעה</span><input class="inp" type="time" id="sc-to" value="' + esc(r && r.t_to || '') + '"></label>' +
    '</div>';
}
function scrAllToggle() { var h = $('#sc-hours'); if (h) h.hidden = checked('sc-all'); }
function hoursRead() {
  if (checked('sc-all')) return { all_day: true, t_from: null, t_to: null };
  var f = val('sc-from'), t = val('sc-to');
  if (!f || !t || f >= t) { toast(MSG_SCR_TIMES, null, 'warn'); return; }
  return { all_day: false, t_from: f, t_to: t };
}

// ── הקדשה ידנית ──
function formDed(id) {
  var r = id ? state.scrRows.filter(function (x) { return x.client_id === id; })[0] : null;
  openModal(r ? 'עריכת הקדשה' : 'הקדשה חדשה',
    '<label class="fld"><span>כותרת</span><input class="inp" id="sc-head" value="' + esc(r ? r.head : '') + '"></label>' +
    '<div class="fld"><span>שם</span>' + comboHTML('donor-screen', { id: 'sc-donor', label: 'שם — חיפוש כרטיס או שם חופשי', placeholder: 'חיפוש כרטיס או שם חופשי…',
      picked: r && (r.donor_client_id || r.body) ? { value: r.donor_client_id || '', label: r.donor_client_id && donorById(r.donor_client_id) ? donorById(r.donor_client_id).name : r.body } : null }) + '</div>' +
    '<div class="f2 f2-tight dp-pair">' + datePairHTML('sd', r ? r.sday : (state.scrDay || dayToday()), {}) + '</div>' +
    hoursHTML(r),
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    (r ? '<button class="btn danger" data-act="scr-del" data-id="' + esc(r.client_id) + '">מחיקה</button>' : '') +
    '<button class="btn" data-act="scr-ded-save" data-id="' + esc(r ? r.client_id : '') + '" data-ksave>' + icon('save') + 'שמירה</button>', 'screen');
}
function saveDed(id) {
  var dv = comboValue('sc-donor'), d = dv ? donorById(dv) : null, q = $('#sc-donor [data-combo-q]');
  var head = val('sc-head').trim(), body = d ? d.name : (q ? q.value.trim() : ''), day = val('sd-date');
  if (!head && !body) { toast(MSG_SCR_NEED_TEXT, null, 'warn'); return; }
  if (!day) { toast(MSG_SCR_NEED_DAY, null, 'warn'); return; }
  var hr = hoursRead(); if (!hr) return;
  var row = Object.assign({ kind: 'ded', sday: day, head: head, body: body, donor_client_id: d ? d.client_id : null }, hr);
  return id ? update('gr_screen', id, row) : insert('gr_screen', row);
}

// ── ימי נישואין — הרשימה כולה, לפי הקרוב מהיום ──
function scrWedListHTML() {
  var today = dayToday();
  var list = state.scrRows.filter(function (r) { return r.kind === 'wed'; }).map(function (r) {
    return { r: r, next: hebNext(r.sday, dayNoon(today)) || '9999' };
  }).sort(function (a, b) { return a.next < b.next ? -1 : a.next > b.next ? 1 : 0; });
  var open = !!state.scrWedOpen;
  return '<section class="card"><h2 class="scr-fold" data-act="scr-wed-fold" role="button" tabindex="0" aria-expanded="' + open + '">ימי נישואין<span class="cnt">' + list.length + '</span>' +
    '<span class="sp">' + icon(open ? 'up' : 'down') + '</span></h2>' +
    (!open ? '' : list.length ? '<div class="scr-list">' + list.map(function (x) {
      return '<div class="scr-row k-wed"><button class="scr-main" data-act="scr-wed" data-id="' + esc(x.r.client_id) + '">' +
        '<span class="scr-top"><span class="scr-k">' + esc(hebFull(x.r.sday)) + '</span><span class="scr-h">' + (x.next === today ? 'היום' : esc(dmyDate(x.next))) + '</span></span>' +
        '<b>' + esc(x.r.body) + '</b></button></div>';
    }).join('') + '</div>' : emptyHint('אין עדיין ימי נישואין')) + '</section>';
}
function formWed(id) {
  var r = id ? state.scrRows.filter(function (x) { return x.client_id === id; })[0] : null;
  openModal(r ? 'עריכת יום נישואין' : 'יום נישואין חדש',
    '<div class="fld"><span>שם</span>' + comboHTML('donor-screen', { id: 'sc-donor', label: 'שם — חיפוש כרטיס או שם חופשי', placeholder: 'חיפוש כרטיס או שם חופשי…',
      picked: r ? { value: r.donor_client_id || '', label: r.body } : null }) + '</div>' +
    '<p class="hint">השם כפי שיוצג במסך, למשל «הרב משה ושרה כהן». החתונה חוזרת בכל שנה באותו תאריך עברי.</p>' +
    '<div class="f2 f2-tight dp-pair">' + datePairHTML('sd', r ? r.sday : '', { empty: true, start: '2000-01-01', labels: ['תאריך החתונה — לועזי', 'תאריך החתונה — עברי'] }) + '</div>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    (r ? '<button class="btn danger" data-act="scr-del" data-id="' + esc(r.client_id) + '">מחיקה</button>' : '') +
    '<button class="btn" data-act="scr-wed-save" data-id="' + esc(r ? r.client_id : '') + '" data-ksave>' + icon('save') + 'שמירה</button>', 'screen');
}
function saveWed(id) {
  var dv = comboValue('sc-donor'), d = dv ? donorById(dv) : null, q = $('#sc-donor [data-combo-q]');
  var body = q ? q.value.trim() : '', day = val('sd-date');
  if (!body) { toast(MSG_SCR_NEED_TEXT, null, 'warn'); return; }
  if (!day) { toast(MSG_SCR_NEED_WED, null, 'warn'); return; }
  var row = { kind: 'wed', sday: day, head: '', body: body, donor_client_id: d ? d.client_id : null, all_day: true, t_from: null, t_to: null };
  return id ? update('gr_screen', id, row) : insert('gr_screen', row);
}

// ── אירוע אוטומטי — הסתרה או שעות, ליום הזה בלבד ──
function formEv(key) {
  var day = state.scrDay || dayToday();
  var s = scrSlides(day).filter(function (x) { return x.auto && x.auto.key === key; })[0];
  if (!s) return;
  if (s.missing) { toast(MSG_SCR_MISSING + s.auto.donor.name, null, 'warn'); return; }
  openModal(SCR_KINDS[s.kind] + ' · ' + s.name,
    '<p class="hint">' + esc(scrDayTitle(day)) + ' — השעות חלות על היום הזה בלבד. הנוסח — בהגדרות המסך, והשם — בתאריכים שבכרטיס ' + esc(s.auto.donor.name) + '.</p>' +
    hoursHTML(s.row),
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    '<button class="btn" data-act="scr-ev-save" data-key="' + esc(key) + '" data-ksave>' + icon('save') + 'שמירה</button>', 'screen');
}
function saveEv(key) {
  var day = state.scrDay || dayToday(), hr = hoursRead();
  if (!hr) return;
  var cur = scrEvRow(day, key);
  // שעות לאירוע מושהה — נשמרות והוא נשאר מושהה עד שמשחררים אותו
  return cur ? update('gr_screen', cur.client_id, hr) : insert('gr_screen', Object.assign({ kind: 'ev', sday: day, ev_key: key, hidden: true }, hr));
}

// ── הגדרות המסך ──
function formCfg() {
  var c = scrCfg();
  var kinds = ['birth', 'family', 'yahrzeit', 'other', 'wed'];
  openModal('הגדרות המסך',
    '<div class="fld"><span>פריסה</span><div class="chips">' +
      [['port', 'לאורך'], ['land', 'לרוחב']].map(function (o) {
        return '<label class="chip' + (c.layout === o[0] ? ' on' : '') + '"><input type="radio" name="sc-layout" value="' + o[0] + '"' + (c.layout === o[0] ? ' checked' : '') + '>' + o[1] + '</label>';
      }).join('') + '</div></div>' +
    '<label class="fld"><span>שניות לכל שקופית</span><input class="inp" type="number" inputmode="numeric" min="4" max="60" id="sc-secs" value="' + c.secs + '"></label>' +
    '<h3 class="scr-sub">בכל שקופית</h3>' +
    '<label class="fld"><span>שורה ראשונה</span><input class="inp" id="sc-title" value="' + esc(c.title) + '"></label>' +
    '<label class="fld"><span>שורה שנייה</span><input class="inp" id="sc-sub" value="' + esc(c.sub) + '"></label>' +
    '<h3 class="scr-sub">לפי האירוע</h3>' +
    kinds.map(function (k) {
      return '<label class="fld"><span>' + esc(SCR_KINDS[k]) + '</span><input class="inp" id="sc-t-' + k + '" value="' + esc(c.texts[k]) + '"></label>';
    }).join('') +
    '<label class="fld"><span>כשאין אירוע — ושם מהשותפים מתחלף</span><input class="inp" id="sc-board" value="' + esc(c.board) + '"></label>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    '<button class="btn" data-act="scr-cfg-save" data-ksave>' + icon('save') + 'שמירה</button>', 'settings');
}
function saveCfg() {
  var lay = document.querySelector('input[name="sc-layout"]:checked');
  var c = {
    layout: lay && lay.value === 'land' ? 'land' : 'port',
    secs: Math.min(60, Math.max(4, Math.round(+val('sc-secs') || SCR_DEFAULT.secs))),
    title: val('sc-title').trim(),
    sub: val('sc-sub').trim(),
    board: val('sc-board').trim(),
    texts: {}
  };
  ['birth', 'family', 'yahrzeit', 'other', 'wed'].forEach(function (k) { c.texts[k] = val('sc-t-' + k).trim(); });
  return upsertBy(KV_TABLE, { key: SCR_CFG_KEY, value: JSON.stringify(c) });
}

// ── הקישור למסך — הלחיצה הראשונה יוצרת קוד, והבאות מעתיקות אותו ──
function linkCode() {
  var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', buf = new Uint8Array(24), out = '';
  crypto.getRandomValues(buf);
  for (var i = 0; i < buf.length; i++) out += abc.charAt(buf[i] % abc.length);
  return out;
}
function copyText(txt) {
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt);
  return new Promise(function (ok, fail) {
    var ta = document.createElement('textarea');
    ta.value = txt; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var done = false; try { done = document.execCommand('copy'); } catch (e) { }
    ta.remove();
    if (done) ok(); else fail(new Error('copy'));
  });
}
function scrLinkCopy() {
  var code = settingJson(SCR_CODE_KEY, '');
  var p = code ? Promise.resolve(code) : (code = linkCode(), upsertBy(KV_TABLE, { key: SCR_CODE_KEY, value: JSON.stringify(code) }).then(function () { return code; }));
  return p.then(function (c) { return copyText(SCR_PAGE_URL + '#' + c); })
    .then(function () { toast(MSG_SCR_COPIED, null, 'good'); }, function () { toast(MSG_SCR_COPY_FAIL, null, 'warn'); });
}

export { formCfg, formDed, formEv, formWed, saveWed, saveCfg, saveDed, saveEv, scrAllToggle, scrPause, scrLinkCopy, scrLiveMount, scrViewPut, scrWeekAll, viewScreen };

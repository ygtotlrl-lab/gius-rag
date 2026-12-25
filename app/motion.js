// ═══════════════ התנועה שבדשבורד ═══════════════
// בכל כניסה לאפליקציה הטבעת מתמלאת מאפס, ומיד אחריה — כשעמדנו ביעד — המדחום מתחתיתו, והסכומים שבהם רצים איתם מאפס; ובגרפים הבזק שקוף, על הצבע שיש,
// עובר על הקו (קו החוב · פס היעד השנתי) לפי הזמן, ובאותו זמן הוא עולה מלמטה למעלה בכל עמודות הכסף שנכנס וההחזרים יחד, פעמיים, בקצב של הקו; ואחריו הפסקה.
// הציור מחליף את ה-DOM גם באמצע (סנכרון): כל תנועה נמדדת מרגע התחלתה, ובציור חדש ממשיכה מהמקום שבו הייתה.
import { state } from './state.js';
import { ils } from './domain.js';

var RING_MS = 2500, TUBE_MS = 2500, FLAG_MS = 900, GROW_MS = 1400;
var WAVE_MS = 5000, REST_MS = 10000;
var EASE = 'cubic-bezier(.3,.1,.2,1)';
var _fillAt = 0, _hold = false, _waveAt = 0, _timer = 0;

function still() { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) || !document.body.animate; }
function all(sel) { return Array.prototype.slice.call(document.querySelectorAll('#view ' + sel)); }
// at — הרגע שבו התחילה התנועה; null — ממתינה בתחילתה
function run(el, frames, o, at) {
  // ההמתנה הריקה יורדת לפני שהמילוי מתחיל — אחרת היא חוזרת כשהוא נגמר
  if (!o.pseudoElement) el.getAnimations().forEach(function (x) { x.cancel(); });
  o.fill = 'backwards';
  var a = el.animate(frames, o);
  if (at === null) a.pause(); else a.currentTime = performance.now() - at;
}

// ── הטבעת והמדחום ──
// צבע הסכום שבטבעת לפי שלב ההתקדמות
function stageCls(pct) { return pct >= 100 ? 'st-done' : pct >= 50 ? 'st-mid' : pct >= 25 ? 'st-low' : 'st-start'; }
// הסכום שבתוך המדחום — באלפים (41K · 1.5K), מעוגל כלפי מטה, שלא יראה את היעד לפני שהושג
function bonusShort(v) {
  return v >= 10000 ? Math.floor(v / 1000) + 'K' : v >= 1000 ? Math.floor(v / 100) / 10 + 'K' : String(Math.floor(v));
}
// הסכום יושב מעל החלק המלא, וכשהוא כמעט עד הראש — בתוכו
function inTube(p) { return p > 72; }
// המילוי שרץ: כמה זמן לטבעת, למדחום ובסך הכל (len — נקבע כשהוא מתחיל, כי נתון חדש יכול לפתוח מדחום), ומאיפה — מאפס בכניסה ובמעבר חודש, ומהמצב שהוצג כשנתון חדש מוסיף
var ZERO = { len: 0, v: 0, pct: 0, h: 0, bv: 0, flag: false };
var _f = { ring: RING_MS, tube: TUBE_MS, len: 0, from: ZERO }, _last = null;
// המצב שמצויר עכשיו — הטבעת, המדחום והסכומים שבהם
function shown() {
  var g = all('.gauge .fg')[0], v = all('.gauge-val')[0], b = all('.bn-fill')[0], t = all('.bn-got')[0];
  return { month: state.month, len: g ? parseFloat(g.getAttribute('stroke-dasharray')) : 0, v: v ? +v.dataset.v : 0, pct: v ? +v.dataset.pct : 0,
    h: b ? parseFloat(b.style.height) : 0, bv: t ? +t.dataset.v : 0, flag: all('.bn-flag').length > 0 };
}
// הסכומים רצים עם המילוי עצמו: החלק שכבר התמלא נקרא מהתנועה שלו, כך שהם מתחילים ומסתיימים יחד
function part(el) { var a = el && el.getAnimations()[0]; return a ? a.effect.getComputedTiming().progress || 0 : 1; }
function mid(a, b, r) { return a + (b - a) * r; }
function countDraw() {
  var o = _f.from, r = part(all('.gauge .fg')[0]), t = part(all('.bn-fill')[0]);
  all('.gauge-val[data-v]').forEach(function (el) {
    el.textContent = ils(Math.round(mid(o.v, +el.dataset.v, r)));
    el.className = 'gauge-val ' + stageCls(mid(o.pct, +el.dataset.pct, r));
  });
  all('.bn-got[data-v]').forEach(function (el) {
    var p = mid(o.h, +el.dataset.pct, t);
    el.textContent = bonusShort(mid(o.bv, +el.dataset.v, t));
    el.style.setProperty('--p', p + '%');
    el.classList.toggle('in', inTube(p));
  });
}
function countRun() {
  countDraw();
  if (performance.now() - _fillAt < _f.ring + _f.tube + 100) requestAnimationFrame(countRun);
}
function fillPlay(at) {
  var o = _f.from;
  all('.gauge .fg').forEach(function (el) {
    // היסט ולא אורך הקו: אורך הקו (dasharray) מתחלף בקפיצה ואינו זורם
    run(el, [{ strokeDashoffset: (parseFloat(el.getAttribute('stroke-dasharray')) - o.len) + 'px' }, { strokeDashoffset: '0px' }], { duration: _f.ring, easing: EASE }, at);
  });
  all('.bn-fill').forEach(function (el) { run(el, [{ height: o.h + '%' }, {}], { duration: _f.tube, delay: _f.ring, easing: EASE }, at); });
  countDraw();
  // הבונוס הושלם — הדגל צומח מראש המדחום, ויחד איתו הטבעת והמדחום יורדים ומפנים לו מקום
  if (o.flag || !all('.bn-flag').length) return;
  var d = function () { return { duration: FLAG_MS, delay: Math.max(0, _f.ring + _f.tube - 300), easing: 'cubic-bezier(.3,0,.2,1)' }; };
  all('.bn-flag').forEach(function (el) { run(el, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], d(), at); });
  all('.has-bonus .gauge, .has-bonus .bonus').forEach(function (el) { run(el, [{ transform: 'translateY(-14px)' }, { transform: 'translateY(0)' }], d(), at); });
}
function fillLen() { return _f.ring + (all('.bn-fill').length ? _f.tube : 0) + (!_f.from.flag && all('.bn-flag').length ? FLAG_MS : 0); }

// המילוי מתחיל אחרי שהמסך כבר צויר — אחרת הציור עצמו אוכל את תחילת התנועה
function fillStart() {
  if (still()) return;
  _f = { ring: RING_MS, tube: TUBE_MS, from: ZERO };
  _hold = true; fillPlay(null);
  requestAnimationFrame(function () { requestAnimationFrame(function () {
    _hold = false;
    fillGo();
    waveIn(fillLen() + 700);
  }); });
}
function fillGo() {
  _fillAt = performance.now(); _f.len = fillLen();
  fillPlay(_fillAt);
  _last = shown();
  countRun();
}
// נתון חדש שהגיע אחרי המילוי — הטבעת והמדחום ממשיכים מהמקום שבו עמדו אל הסכום החדש; ומה שירד — מוצג מיד
function grow() {
  var n = shown(), o = _last;
  _last = n;
  if (!o || o.month !== n.month || n.v <= o.v) return;
  _f = { ring: n.len > o.len ? GROW_MS : 1, tube: n.bv > o.bv ? GROW_MS : 1, from: o };
  fillGo();
}

// כמה זמן נשאר למילוי — הסנכרון (המשיכה, המיזוג והציור) ממתין לסופו, כי כל אחד מהם קוטע את התנועה; וכשהמילוי עוד לא התחיל — רגע, ובודקים שוב
function motionLeft() {
  if (still()) return 0;
  return _fillAt ? Math.max(0, _fillAt + _f.len + 50 - performance.now()) : 0;
}

// ── ההבזק שעל הקו והעמודות ──
// ההבזק עולה בעמודות פעמיים בזמן שהוא עובר על הקו
var RISES = 2;
function wavePlay(at) {
  all('.ix-glow').forEach(function (el) {
    run(el, [{ maskPosition: '-70% 0', webkitMaskPosition: '-70% 0' }, { maskPosition: '170% 0', webkitMaskPosition: '170% 0' }], { duration: WAVE_MS }, at);
  });
  all('.yr-bar .btrack > i').forEach(function (el) {
    run(el, [{ transform: 'translateX(100%)' }, { transform: 'translateX(-100%)' }], { duration: WAVE_MS, pseudoElement: '::after' }, at);
  });
  all(':is(.ix .fl-bar.inc, .ix .fl-bar.rep, .yr-cols .yr-fill)').forEach(function (el) {
    run(el, [{ transform: 'translateY(100%)' }, { transform: 'translateY(-100%)' }],
      { duration: WAVE_MS / RISES, iterations: RISES, pseudoElement: '::after' }, at);
  });
}
function waveIn(ms) {
  clearTimeout(_timer);
  _timer = setTimeout(function () {
    if (state.screen === 'dash' && !document.hidden && !still()) { _waveAt = performance.now(); wavePlay(_waveAt); }
    waveIn(WAVE_MS + REST_MS);
  }, ms);
}

// אחרי כל ציור של הדשבורד. hold — הכניסה עוד לא התחילה: הטבעת והמדחום ממתינים ריקים
function motionDraw(hold) {
  if (still()) return;
  var now = performance.now();
  if (hold) _hold = true;
  if (_hold) fillPlay(null);
  else if (_fillAt && now - _fillAt < _f.len + 100) fillPlay(_fillAt);
  else grow();
  if (_waveAt && now - _waveAt < WAVE_MS) wavePlay(_waveAt);
  if (!_timer) waveIn(4000);
}

function motionHeld() { return _hold && !still(); }

export { bonusShort, fillStart, inTube, motionDraw, motionHeld, motionLeft, stageCls };

// ═══════════════ התנועה שבדשבורד ═══════════════
// בכל כניסה לאפליקציה הטבעת מתמלאת מאפס, ומיד אחריה — כשעמדנו ביעד — המדחום מתחתיתו; ובגרפים הבזק שקוף, על הצבע שיש,
// עובר על הקו (קו החוב · פס היעד השנתי) לפי הזמן, ובעמודות הכסף שנכנס וההחזרים הוא עולה מלמטה למעלה כשהוא חולף מעליהן, ואחריו הפסקה.
// הציור מחליף את ה-DOM גם באמצע (סנכרון): כל תנועה נמדדת מרגע התחלתה, ובציור חדש ממשיכה מהמקום שבו הייתה.
import { state } from './state.js';

var RING_MS = 2500, TUBE_MS = 2500;
var WAVE_MS = 5000, BAR_MS = 2400, REST_MS = 15000;
var EASE = 'cubic-bezier(.3,.1,.2,1)';
var _fillAt = 0, _waveAt = 0, _timer = 0;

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
function fillPlay(at) {
  all('.gauge .fg').forEach(function (el) {
    // היסט ולא אורך הקו: אורך הקו (dasharray) מתחלף בקפיצה ואינו זורם
    run(el, [{ strokeDashoffset: el.getAttribute('stroke-dasharray').split(' ')[0] + 'px' }, { strokeDashoffset: '0px' }], { duration: RING_MS, easing: EASE }, at);
  });
  all('.bn-fill').forEach(function (el) { run(el, [{ height: '0%' }, {}], { duration: TUBE_MS, delay: RING_MS, easing: EASE }, at); });
  // הסכום והדגל — כשהמילוי הגיע אליהם
  all('.bn-got, .bn-flag').forEach(function (el) { run(el, [{ opacity: 0 }, {}], { duration: 350, delay: RING_MS + TUBE_MS - 250 }, at); });
}
function fillStart() {
  if (still()) return;
  _fillAt = performance.now();
  fillPlay(_fillAt);
  waveIn(RING_MS + (all('.bn-fill').length ? TUBE_MS : 0) + 700);
}

// ── ההבזק שעל הקו והעמודות ──
// הגרפים ועמודותיהם; rtl — הזמן בו רץ מימין לשמאל, וכך גם ההבזק
var PLOTS = [{ box: '.ixm-plot, .fl-track', bars: '.fl-bar.inc, .fl-bar.rep' }, { box: '.yr-cols', bars: '.yr-fill', rtl: true }];
function wavePlay(at) {
  all('.ix-glow').forEach(function (el) {
    run(el, [{ maskPosition: '-70% 0', webkitMaskPosition: '-70% 0' }, { maskPosition: '170% 0', webkitMaskPosition: '170% 0' }], { duration: WAVE_MS }, at);
  });
  all('.yr-bar .btrack > i').forEach(function (el) {
    run(el, [{ transform: 'translateX(100%)' }, { transform: 'translateX(-100%)' }], { duration: WAVE_MS, pseudoElement: '::after' }, at);
  });
  PLOTS.forEach(function (g) { all(g.box).forEach(function (box) {
    var b = box.getBoundingClientRect();
    if (!b.width) return;
    box.querySelectorAll(g.bars).forEach(function (el) {
      var r = el.getBoundingClientRect(), x = (r.left + r.width / 2 - b.left) / b.width;
      if (g.rtl) x = 1 - x;
      run(el, [{ transform: 'translateY(100%)' }, { transform: 'translateY(-100%)' }],
        { duration: BAR_MS, delay: x * (WAVE_MS - BAR_MS), easing: 'ease-in-out', pseudoElement: '::after' }, at);
    });
  }); });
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
  if (hold) fillPlay(null);
  else if (_fillAt && now - _fillAt < RING_MS + TUBE_MS + 100) fillPlay(_fillAt);
  if (_waveAt && now - _waveAt < WAVE_MS) wavePlay(_waveAt);
  if (!_timer) waveIn(4000);
}

export { fillStart, motionDraw };

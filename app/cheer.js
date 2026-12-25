// ═══════════════ יעד הבונוס והקונפטי ═══════════════
// הבונוס — מעבר ליעד החודש: המדחום נפתח ליד המד רק כשעמדנו ביעד, ומתמלא ממה שנגבה מעליו.
import { dayToday } from '../core/util.js';
import { icon } from './icons.js';
import { FLAG_DEF, FLAG_USE } from './flag.js';
import { shell, state } from './state.js';
import { $, monthKeyOf } from './domain.js';
import { bonusShort, fillStart, inTube, motionDraw } from './motion.js';

// goal — יעד הבונוס, got — מה שנגבה מעבר ליעד; null — לא הוגדר בונוס, או שעוד לא עמדנו ביעד
function bonusOf(collected, target, goal) {
  return goal > 0 && target > 0 && collected >= target ? { goal: goal, got: collected - target } : null;
}

// דגל משיח — עומד מעל המדחום כשהבונוס הושלם. הבד (`flag.js`) חתוך לרצועות של שתי נקודות, וכל אחת עולה ויורדת
// מעט אחרי שלפניה: כך הגל עובר מהמוט לקצה.
var FLAG_N = 22, FLAG_STRIP = 2;
function flagHTML() {
  var h = '';
  for (var i = 0; i < FLAG_N; i++) {
    h += '<i style="--x:' + (i * FLAG_STRIP) + 'px;--a:' + (0.3 + i * 0.1).toFixed(1) + 'px;--d:' + (i * 0.06 - 3).toFixed(2) + 's">' + FLAG_USE + '</i>';
  }
  return '<div class="bn-flag" role="img" aria-label="דגל משיח">' + FLAG_DEF + h + '</div>';
}

function bonusHTML(b) {
  var p = Math.max(0, Math.min(100, b.got / b.goal * 100));
  return '<div class="bonus' + (b.got >= b.goal ? ' done' : '') + '"><div class="bn-th">' + (b.got >= b.goal ? flagHTML() : '') +
    '<span class="bn-lab">יעד<br>בונוס</span>' +
    // הגובה נמדד מתחתית המדחום, והבסיס בכלל; הגביע פעמיים — בסגול על הריק ובלבן בתוך המילוי, כך שהוא מתחלף בדיוק בקו
    '<div class="bn-tube">' + icon('trophy') + '<i class="bn-fill" style="height:' + p.toFixed(1) + '%">' + icon('trophy') + '</i></div>' +
    // מעל החלק המלא; וכשהוא כמעט עד הראש — בתוכו, בלבן
    '<b class="bn-got' + (inTube(p) ? ' in' : '') + '" data-v="' + b.got + '" data-pct="' + p.toFixed(1) + '" style="--p:' + p.toFixed(1) + '%">' + bonusShort(b.got) + '</b></div></div>';
}

// ── הכניסה: מילוי הטבעת והמדחום (`motion.js`), והקונפטי ── המילוי בכל כניסה לאפליקציה, והקונפטי — בכל כניסה לאפליקציה כשעמדנו ביעד החודש, וברגע שהיעד או הבונוס מושגים.
// כניסה — עלייה, או חזרה אחרי שהאפליקציה הייתה ברקע יותר מחמש דקות: חזרה מחיוג או משיתוף אינה כניסה.
var CHEER_AWAY_MS = 300000, SYNC_WAIT_MS = 3000;
var _fresh = true, _level = 0, _wait = false, _hidAt = 0;
document.addEventListener('visibilitychange', function () {
  if (document.hidden) { _hidAt = Date.now(); return; }
  if (_hidAt && Date.now() - _hidAt > CHEER_AWAY_MS) { _fresh = true; cheerCheck(); }
});

// הדשבורד מוסר את המצב בכל ציור: 0 — לפני היעד · 1 — היעד הושג · 2 — גם הבונוס. _shown — בחודש המוצג, ו-_now — בחודש של היום.
var _now = 0, _shown = 0;
function cheerLevel(collected, target, goal) {
  _shown = target > 0 && collected >= target ? (goal > 0 && collected >= target + goal ? 2 : 1) : 0;
  if (state.month === monthKeyOf(dayToday())) _now = _shown;
}
function cheerCheck() {
  if (state.screen !== 'dash') return;
  var cur = state.month === monthKeyOf(dayToday());
  motionDraw(cur && _fresh);
  if (!cur || _wait) return;
  if (!_fresh && _now <= _level) { _level = _now; return; }
  _wait = true;
  var t0 = Date.now();
  (function ready() {
    // מסך הפתיחה עוד מכסה — ממתינים שיירד
    // ובעלייה — גם למשיכה הראשונה, עד שלוש שניות: המיזוג שלה קוטע את התנועה, והסכום רץ כבר למספר המעודכן
    if (document.hidden || document.querySelector('.view-loading') || (!shell.synced && Date.now() - t0 < SYNC_WAIT_MS)) { setTimeout(ready, 100); return; }
    setTimeout(function () {
      _wait = false;
      if (state.screen !== 'dash' || state.month !== monthKeyOf(dayToday())) return;
      if (_now) confetti();
      if (_fresh) fillStart();
      _fresh = false; _level = _now;
    }, 400);
  })();
}

// מעבר בין החודשים — כמו כניסה, לפי החודש שנפתח: המילוי, והקונפטי כשעמדו בו ביעד
function cheerMonth() {
  var c = $('#confetti');
  if (c) c.remove();
  if (state.month === monthKeyOf(dayToday())) { _fresh = false; _level = _now; }
  if (_shown) confetti();
  fillStart();
}

function confetti() {
  if ($('#confetti') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  var c = document.createElement('canvas'), g = c.getContext('2d');
  if (!g) return;
  var w = innerWidth, h = innerHeight, d = 1;
  c.id = 'confetti'; c.setAttribute('aria-hidden', 'true'); c.width = w * d; c.height = h * d;
  g.scale(d, d);
  var cs = getComputedStyle(document.documentElement);
  var cols = ['--brand-fill', '--accent-2', '--bonus', '--ok', '--stage-low'].map(function (k) { return cs.getPropertyValue(k).trim(); });
  var ps = [];
  for (var i = 0, n = w < 640 ? 200 : 340; i < n; i++) ps.push({ x: Math.random() * w, y: -20 - Math.random() * h * 1.7, v: h * (0.5 + Math.random() * 0.25),
    s: (Math.random() - 0.5) * 60, a: Math.random() * 6, r: (Math.random() - 0.5) * 9, t: Math.random() * 6, c: cols[i % cols.length], o: i % 4 === 0 });
  document.body.appendChild(c);
  var t0 = performance.now(), LEN = 5000;
  (function frame(now) {
    var t = Math.max(0, now - t0) / 1000;
    if (t * 1000 > LEN || !c.isConnected) { c.remove(); return; }
    g.clearRect(0, 0, w, h);
    g.globalAlpha = Math.min(1, (LEN / 1000 - t) / 0.5);
    ps.forEach(function (p) {
      g.save();
      g.translate(p.x + p.s * t + Math.sin(p.t + t * 3) * 12, p.y + p.v * t);
      g.rotate(p.a + p.r * t);
      g.fillStyle = p.c;
      if (p.o) { g.beginPath(); g.arc(0, 0, 4, 0, 7); g.fill(); }
      else { g.scale(1, Math.cos(p.t + t * 7) * 0.7 + 0.3); g.fillRect(-4.5, -3, 9, 6); }
      g.restore();
    });
    requestAnimationFrame(frame);
  })(t0);
}

export { bonusHTML, bonusOf, cheerCheck, cheerLevel, cheerMonth };

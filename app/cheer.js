// ═══════════════ יעד הבונוס והקונפטי ═══════════════
// הבונוס — מעבר ליעד החודש: המדחום נפתח ליד המד רק כשעמדנו ביעד, ומתמלא ממה שנגבה מעליו.
import { dayToday } from '../core/util.js';
import { icon } from './icons.js';
import { state } from './state.js';
import { $, ils, monthKeyOf } from './domain.js';

// goal — יעד הבונוס, got — מה שנגבה מעבר ליעד; null — לא הוגדר בונוס, או שעוד לא עמדנו ביעד
function bonusOf(collected, target, goal) {
  return goal > 0 && target > 0 && collected >= target ? { goal: goal, got: collected - target } : null;
}

// דגל משיח — עומד מעל המדחום כשהבונוס הושלם. הבד חתוך לרצועות, וכל אחת עולה ויורדת מעט אחרי שלפניה: כך הגל עובר מהמוט לקצה.
var FLAG_N = 32, FLAG_W = 64, FLAG_H = 40;
function flagHTML() {
  var w = FLAG_W / FLAG_N, cloth = '<rect class="fg-c" width="' + FLAG_W + '" height="' + FLAG_H + '"/>' +
    '<g class="fg-i"><path d="M20 20.5 17.5 9.5l7 4.6L32 6.5l7.5 7.6 7-4.6L44 20.5z"/><path d="M20 22.2h24v2.3H20z"/>' +
    '<circle cx="17.5" cy="8.4" r="1.7"/><circle cx="32" cy="5" r="1.9"/><circle cx="46.5" cy="8.4" r="1.7"/>' +
    '<text x="32" y="36.6" text-anchor="middle">משיח</text></g>', h = '';
  for (var i = 0; i < FLAG_N; i++) {
    h += '<g class="fg-s" style="--a:' + (0.4 + i * 0.1).toFixed(1) + 'px;animation-delay:' + (i * 0.07 - 3).toFixed(2) + 's">' +
      '<svg x="' + (5 + i * w) + '" y="6" width="' + (w + 0.4) + '" height="' + FLAG_H + '" viewBox="' + (i * w) + ' 0 ' + (w + 0.4) + ' ' + FLAG_H + '">' + cloth +
      '<rect class="fg-d" style="animation-delay:' + (i * 0.07 - 3).toFixed(2) + 's" x="' + (i * w) + '" width="' + (w + 0.4) + '" height="' + FLAG_H + '"/></svg></g>';
  }
  return '<svg class="bn-flag" viewBox="0 0 74 72" role="img" aria-label="דגל משיח"><rect class="fg-p" x="2" y="3" width="3" height="69" rx="1.5"/><circle class="fg-p" cx="3.5" cy="3" r="3"/>' + h + '</svg>';
}

function bonusHTML(b) {
  var p = Math.max(0, Math.min(100, b.got / b.goal * 100));
  return '<div class="bonus">' + (b.got >= b.goal ? flagHTML() : '') + '<div class="bn-tube"><i style="height:' + p.toFixed(1) + '%"></i></div>' +
    '<div class="bn-bulb">' + icon('trophy') + '</div>' +
    '<div class="bn-txt"><span>יעד בונוס</span><b>' + ils(b.got) + '</b><small>מתוך ' + ils(b.goal) + '</small></div></div>';
}

// ── קונפטי ── בכל כניסה לאפליקציה כשעמדנו ביעד החודש, וברגע שהיעד או הבונוס מושגים.
// כניסה — עלייה, או חזרה אחרי שהאפליקציה הייתה ברקע יותר מחמש דקות: חזרה מחיוג או משיתוף אינה כניסה.
var CHEER_AWAY_MS = 300000;
var _fresh = true, _level = 0, _wait = false, _hidAt = 0;
document.addEventListener('visibilitychange', function () {
  if (document.hidden) { _hidAt = Date.now(); return; }
  if (_hidAt && Date.now() - _hidAt > CHEER_AWAY_MS) { _fresh = true; cheerCheck(); }
});

// הדשבורד מוסר את המצב בכל ציור: 0 — לפני היעד · 1 — היעד הושג · 2 — גם הבונוס. רק החודש של היום.
var _now = 0;
function cheerLevel(collected, target, goal) {
  if (state.month !== monthKeyOf(dayToday())) return;
  _now = target > 0 && collected >= target ? (goal > 0 && collected >= target + goal ? 2 : 1) : 0;
}
function cheerCheck() {
  if (state.screen !== 'dash' || state.month !== monthKeyOf(dayToday()) || _wait) return;
  if (!_now) { _level = 0; return; }
  if (!_fresh && _now <= _level) { _level = _now; return; }
  _wait = true;
  (function ready() {
    // מסך הפתיחה עוד מכסה — ממתינים שיירד
    if (document.hidden || document.querySelector('.view-loading')) { setTimeout(ready, 200); return; }
    setTimeout(function () {
      _wait = false;
      if (state.screen !== 'dash' || !_now) return;
      _fresh = false; _level = _now;
      confetti();
    }, 400);
  })();
}

function confetti() {
  if ($('#confetti') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  var c = document.createElement('canvas'), g = c.getContext('2d');
  if (!g) return;
  var w = innerWidth, h = innerHeight, d = Math.min(2, devicePixelRatio || 1);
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
    if (t * 1000 > LEN) { c.remove(); return; }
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

export { bonusHTML, bonusOf, cheerCheck, cheerLevel };

// core/ui.js — שכבת התצוגה המשותפת

import { MSG_COMBO_MORE, MSG_NO_DIALOG, MSG_NO_MATCH, MSG_SW_TIMEOUT, MSG_UNSAVED_DROP, MSG_UNSAVED_SAVE, MSG_UNSAVED_TEXT, MSG_UNSAVED_TITLE, app } from './util.js';
import { lsGet, lsGuardToast, lsSet } from './storage.js';
import { shellIcon, stIcon } from './icons.js';

// ── שדה סכום (data-amt) — פסיקים באלפים תוך כדי הקלדה, ו-₪ בקצה (ב-ui.css) ──
// הערך נקרא ב-readNum, שמסיר את הפסיקים; ערך שנכתב מהקוד — דרך amtSet, וערך שהגיע עם הציור — מעוצב מעצמו.
function amtFmt(v) {
  var s = String(v == null ? '' : v).replace(/,/g, '').trim();
  if (!/^-?\d*\.?\d*$/.test(s)) return String(v == null ? '' : v);
  var neg = s.charAt(0) === '-', p = (neg ? s.slice(1) : s).split('.');
  var i = p[0].replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : '') + i + (p.length > 1 ? '.' + p[1] : '');
}
function amtSet(el, v) { if (el) el.value = amtFmt(v); }
function amtSync(root) {
  var l = (root || document).querySelectorAll('input[data-amt]');
  for (var k = 0; k < l.length; k++) if (document.activeElement !== l[k]) { var f = amtFmt(l[k].value); if (f !== l[k].value) l[k].value = f; }
}
if (typeof document !== 'undefined') {
  // בשלב הלכידה — לפני מטפלי האפליקציה, שקוראים את הערך; הסמן נשאר אחרי אותה ספרה
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || !el.matches || !el.matches('input[data-amt]')) return;
    var pos = el.selectionStart == null ? el.value.length : el.selectionStart;
    var before = el.value.slice(0, pos).replace(/[^\d.\-]/g, '').length, nv = amtFmt(el.value);
    if (nv === el.value) return;
    el.value = nv;
    var i = 0, n = 0;
    while (i < nv.length && n < before) { if (/[\d.\-]/.test(nv.charAt(i))) n++; i++; }
    try { el.setSelectionRange(i, i); } catch (e1) { /* */ }
  }, true);
  if (typeof MutationObserver === 'function')
    new MutationObserver(function () { amtSync(); }).observe(document.documentElement, { childList: true, subtree: true });
}

// ── כפתור עסוק ──
// ההשבתה בנקודת הניתוב ולא באתר הקריאה — מטפל שמחזיר הבטחה מסמן המתנה; מטפל סינכרוני נגמר לפני שלחיצה שנייה נוחתת.
// התווית היא פרמטר — יש פעולות רשת שאינן שמירה, ו«שומר…» עליהן מתאר פעולה שאינה מתרחשת.
function busy(btn, on, label) {
  if (!btn) return;
  if (on) {
    if (btn._busyTxt === undefined) { btn._busyTxt = btn.innerHTML; btn._busyW = btn.style.minWidth; btn.style.minWidth = btn.offsetWidth + 'px'; }
    btn.disabled = true; btn.classList.add('is-busy');
    // ספינר בלי מילים, והכפתור שומר על רוחבו — «שומר…» היה מקפיץ את הכפתור ואת השורה
    // שורה עם מקום לאייקון (ga-ri, או data-busy-slot) — הספינר נכנס במקום האייקון, והתווית נשארת
    var spin = label || '<span class="busy-spin" role="status" aria-label="שומר"></span>', slot = btn.querySelector('[data-busy-slot], .ga-ri');
    if (slot) slot.innerHTML = spin; else btn.innerHTML = spin;
  } else {
    btn.disabled = false; btn.classList.remove('is-busy');
    if (btn._busyTxt !== undefined) { btn.innerHTML = btn._busyTxt; btn._busyTxt = undefined; btn.style.minWidth = btn._busyW || ''; }
  }
}
// הדגל נדרש גם לאלמנט שאינו כפתור — disabled אינו קיים על div או על שורת טבלה.
function actRun(el, fn) {
  if (el._actBusy) return;
  var out;
  try { out = fn(el); }
  catch (e) { console.error('[act] ' + el.getAttribute('data-act'), e); return; }
  if (!out || typeof out.then !== 'function') return;
  el._actBusy = true;
  var isBtn = el.tagName === 'BUTTON';
  // התווית מ-data-busy — פעולה שבודקת אינה «שומרת».
  // data-busy הוא HTML שלם (ספינר, או אייקון וטקסט) — נכנס כמות שהוא; בלעדיו — שעון החול ו«שומר…».
  if (isBtn) busy(el, true, el.getAttribute('data-busy') || '');
  out.then(function () { }, function (e) {
    console.error('[act] ' + el.getAttribute('data-act'), e);
  }).then(function () {
    el._actBusy = false;
    if (isBtn) busy(el, false);
  });
}

// ── ניתוב הלחיצה והמקלדת ──
// מאזין אחד לכל אירוע ב-document, בהאצלה — המסכים נבנים מחדש בכל ציור, ומאזין שנקשר לאלמנט מת איתו; והמפה (DOM_ACTIONS) — של האפליקציה.
// במקלדת: בורר פתוח ושדה עריכה קודמים לסגירת חלון הדו-שיח — אחרת Escape בשדה שבתוך חלון היה סוגר אותו במקום לבטל את השדה.
// הסדר: סגירת התפריטים הצפים והבורר שהלחיצה מחוצה להם · סגירת הרקע, שאינו נושא data-act · ידית גרירה — סופה של גרירה
// ולא בחירה בשורה · ורק אז הניתוב. רכיב data-act שהוא קישור אינו מנותב — הניווט הוא פעולתו.
function menuOutside(ev) {
  var inside = ev.target && ev.target.closest ? ev.target.closest('[data-menu]') : null;
  document.querySelectorAll('[data-menu]').forEach(function (m) {
    if (m === inside) return;
    m.querySelectorAll('[data-menu-pop]').forEach(function (p) { p.classList.add('hidden'); });
  });
}
function actWire(actions) {
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target : null;
    menuOutside(ev);
    comboOutside(ev);
    if (modalBackdrop(ev)) return;
    if (!t || t.closest('[data-grip]')) return;
    var el = t.closest('[data-act]');
    if (!el || el.tagName === 'A') return;
    var fn = actions[el.getAttribute('data-act')];
    if (!fn) return;
    ev.preventDefault();
    var g = _gDirty(el);
    if (g) { _gLeave(g, function () { actRun(el, fn); }, function (b) { var f = actions[b.getAttribute('data-act')]; return f ? f(b) : null; }); return; }
    var after = _gSaved(el);
    actRun(el, fn);
    after();
  });
  document.addEventListener('keydown', function (e) {
    if (comboKey(e) || ksKey(e) || cardWinKey(e)) return;
    modalEsc(e);
  });
}

// מסך שמשתמש במסגרת חושף אותה יחד עם הציור שלו, ולא לפניו.
function shellBare(on) {
  var v = document.getElementById('view');
  if (!v || !v.parentElement) { console.error('[ui] אין מיכל תוכן — #view'); return; }
  v.parentElement.classList.toggle('is-bare', !!on);
}

// ── מסך הפתיחה — זמן קבוע, והמסך הראשון נחשף בבת אחת ──
// מציין הטעינה של הדף (view-boot) יורד מ-#view עם הציור הראשון. כאן הוא חוזר מיד מעל המסך — לפני שהדפדפן צייר — ונשאר עד שהגופן והתמונות
// שבמסך מוכנים, ולפחות BOOT_MIN_MS מתחילת הטעינה: אותו זמן בכל פתיחה, ולכל היותר BOOT_MAX_MS, והיציאה (BOOT_OUT_MS) בתוך הזמן הזה. במעטפת המותקנת הזמן הקבוע — שלה
// (SPLASH_MIN_MS), ומסך הפתיחה שלה מחכה עד שזה ירד: מסך אחד, ולא שניים זה אחרי זה.
var BOOT_MIN_MS = 1000, BOOT_MAX_MS = 3000, BOOT_OUT_MS = 380;
function _bootReveal(el) {
  document.body.appendChild(el);
  var after = function (ms) { return new Promise(function (r) { setTimeout(r, Math.max(0, ms - performance.now())); }); };
  var imgs = [].map.call(document.querySelectorAll('#view img:not([loading="lazy"])'), function (i) { return i.decode ? i.decode().catch(function () { /* תמונה שלא נטענה אינה מעכבת */ }) : null; });
  var shell = /; wv\)/.test(navigator.userAgent || '');
  var wait = Promise.all([document.fonts ? document.fonts.ready : null, shell ? null : after(BOOT_MIN_MS - BOOT_OUT_MS)].concat(imgs));
  Promise.race([wait, after(BOOT_MAX_MS - BOOT_OUT_MS)]).then(function () {
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      if (shell) { el.remove(); return; }
      el.classList.add('out');
      setTimeout(function () { el.remove(); }, BOOT_OUT_MS + 40);
    }); });
  });
}
(function () {
  var v = document.getElementById('view'), el = v && v.querySelector('.view-boot');
  if (!el || !self.MutationObserver) return;
  var ob = new MutationObserver(function () {
    if (v.contains(el)) return;
    ob.disconnect();
    _bootReveal(el);
  });
  ob.observe(v, { childList: true, subtree: true });
})();

// ── הרשמת service worker ──
// updateViaCache: 'none' — ברירת המחדל מתירה לדפדפן להשוות את sw.js מול עותק ישן שלו במטמון ה-HTTP.
// ההשתלטות הראשונה אינה עדכון — claim() של העובד הראשון יורה controllerchange על דף שכבר מריץ את החדש; ערך קצר ל-SW_APPLY_MS יורה לפני ההשתלטות ויגרום לרענון שני.
var SW_APPLY_MS = 10000;
// _swTaken — העובד החדש כבר שולט והבאנר מוצג במקום רענון: אין עובד ממתין, והלחיצה היא רענון ולא SKIP_WAITING.
var _swReg = null, _swAccepted = false, _swReloaded = false, _swWait = 0, _swTaken = false;
function swBanner() { return document.getElementById('updater'); }
// בזמן התקנה יש שני שמות מטמון, הישן והחדש — ולכן הסימן נושא את שניהם ומשתנה בדיוק כשגרסה נוספת או יורדת.
function swVer() {
  if (typeof caches === 'undefined') return Promise.resolve('');
  return caches.keys().then(function (ks) {
    return ks.filter(function (n) { return n.indexOf(app.LS_CFG.cachePrefix) === 0; }).sort().join('|');
  }).catch(function () { return ''; });
}
// הגובה נמדד מהבאנר ואינו מוקלד — נוסח ארוך נשבר לשתי שורות.
function swToastsLift(h) {
  var t = document.getElementById('toasts');
  if (t) t.style.setProperty('--toasts-lift', h ? 'calc(' + h + 'px + var(--sp-4))' : '0px');
}
function swBannerHide() { var el = swBanner(); if (el) el.classList.remove('show'); swToastsLift(0); }
// סימן הדחייה מתמיד ונושא את הגרסה שנדחתה — סימן בזיכרון מתאפס בטעינה, ועובד ממתין ששרד היה מציג את הבאנר בכל טעינה.
function swShowUpdate() {
  var el = swBanner();
  if (!el) { console.error('[sw] אין מיכל לבאנר העדכון — #updater'); return; }
  swVer().then(function (v) {
    if (v && v === lsGet(app.LS_CFG.dismissKey, '')) return;
    el.classList.add('show');
    swToastsLift(el.offsetHeight);
  });
}
function swHideUpdate() {
  swBannerHide();
  swVer().then(function (v) { if (v) lsSet(app.LS_CFG.dismissKey, v); });
}
// הרענון שאחרי SKIP_WAITING הוא ב-controllerchange — טיימר שמרענן בעצמו יורה לפני ההשתלטות, ו-reg.waiting שורד.
// בלי עובד שולט ובלי עובד ממתין העובד בדרך להשתלטות, והלחיצה ממתינה לה ולא מודיעה «אין גרסה».
function swApply(btn) {
  _swAccepted = true;
  busy(btn, true, 'מעדכן…');
  if (_swTaken) { swReload(); return; }
  if (_swReg && _swReg.waiting) _swReg.waiting.postMessage({ type: 'SKIP_WAITING' });
  _swWait = setTimeout(function () { swApplyFail(btn, MSG_SW_TIMEOUT); }, SW_APPLY_MS);
}
// עובד ממתין ששרד את הלחיצה הוא כשל — הבאנר יורד והכשל נאמר, ולא מזמין לחיצה נוספת.
function swApplyFail(btn, msg) {
  _swWait = 0;
  if (_swReloaded) return;
  busy(btn, false);
  swBannerHide();
  toast(msg, 6000, 'bad');
}
// הרענון של העדכון — נקודה אחת: האפליקציה מוסרת לפניו את מה שהרענון היה מאבד (swBeforeReload, רשות).
function swReload() {
  if (_swReloaded) return;
  _swReloaded = true;
  try { if (typeof app.swBeforeReload === 'function') app.swBeforeReload(); }
  catch (e) { console.warn('[sw] before reload', e); }
  location.reload();
}
// באמצע עבודה — דיאלוג פתוח, שדה בפוקוס, שדה ששונה מערכו בציור, או הקשה בשניות האחרונות; רענון אז מאבד את מה שהוקלד.
// שדה שערכו נקבע בקוד אחרי הציור נספר כמשונה — הטעות היא לצד הבאנר, ולא לצד רענון שמוחק.
var SW_IDLE_MS = 5000, SW_POLL_MS = 3000, _swKeyAt = 0;
function swFieldDirty(el) {
  if (el.disabled || el.readOnly) return false;
  if (el.tagName === 'SELECT') {
    for (var i = 0; i < el.options.length; i++) if (el.options[i].selected !== el.options[i].defaultSelected) return true;
    return false;
  }
  var t = (el.type || '').toLowerCase();
  if (t === 'hidden' || t === 'button' || t === 'submit' || t === 'reset' || t === 'file') return false;
  if (t === 'checkbox' || t === 'radio') return el.checked !== el.defaultChecked;
  return el.value !== el.defaultValue;
}
// כשהדף ברקע — הקשה אחרונה אינה עבודה: אף אחד אינו מסתכל, ורק מה שהרענון היה מאבד (דיאלוג, שדה) עוצר אותו.
function swBusy() {
  if (!document.hidden && Date.now() - _swKeyAt < SW_IDLE_MS) return true;
  if (document.body.classList.contains('locked')) return true;
  var a = document.activeElement;
  // כניסה עם Google באמצע (core/gauth.js) — או שהכפתור של Google נלחץ, והחלון שלו פתוח
  var ga = document.querySelector('.ga-screen:not(.ga-hidden)');
  if (ga && (ga.classList.contains('is-busy') || (a && a.tagName === 'IFRAME' && ga.contains(a)))) return true;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) && !(a.type === 'hidden')) return true;
  var fs = document.querySelectorAll('input, textarea, select, [contenteditable="true"]');
  for (var i = 0; i < fs.length; i++) {
    if (fs[i].isContentEditable) { if (document.activeElement === fs[i]) return true; continue; }
    if (fs[i].offsetParent !== null && swFieldDirty(fs[i])) return true;
  }
  return false;
}
// עובד חדש השתלט: בלי עבודה פתוחה — רענון מיד; באמצע עבודה — הבאנר, וכשהעבודה נגמרת (שתי בדיקות רצופות) — רענון מעצמו.
function swTakeover() {
  if (!swBusy()) { swReload(); return; }
  _swTaken = true;
  swShowUpdate();
  var calm = 0;
  var t = setInterval(function () {
    if (_swReloaded) { clearInterval(t); return; }
    calm = swBusy() ? 0 : calm + 1;
    if (calm >= 2) { clearInterval(t); swReload(); }
  }, SW_POLL_MS);
}
function swRegister() {
  if (!('serviceWorker' in navigator)) return;
  document.addEventListener('keydown', function () { _swKeyAt = Date.now(); }, true);
  var hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (_swWait) { clearTimeout(_swWait); _swWait = 0; }
    if (_swReloaded || !hadController) return;
    if (_swAccepted) { swReload(); return; }
    swTakeover();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
    console.log('[sw] registered:', reg.scope);
    _swReg = reg;
    if (reg.waiting && navigator.serviceWorker.controller) swShowUpdate();
    reg.addEventListener('updatefound', function () {
      var nw = reg.installing;
      if (!nw) return;
      // העובד החדש משתלט מעצמו (skipWaiting), וההשתלטות מחליטה — רענון שקט, או הבאנר באמצע עבודה; הבאנר כאן — רק לעובד שנתקע בהמתנה.
      nw.addEventListener('statechange', function () {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          setTimeout(function () { if (reg.waiting === nw) swShowUpdate(); }, SW_APPLY_MS);
        }
      });
    });
    // הבאנר יורד כשהעובד מפסיק להמתין — ולא כשהעובד החדש כבר שולט, שם הדף עדיין מריץ את הישן והלחיצה היא הרענון.
    function checkForUpdate() {
      try {
        reg.update().then(function () { if (!reg.waiting && !_swTaken) swBannerHide(); })
           .catch(function () {});
      } catch (e) {}
    }
    checkForUpdate();
    setInterval(checkForUpdate, 30 * 60 * 1000);
    // ברקע — כשעוברים לאפליקציה אחרת או מכבים את המסך: העדכון נבדק ויורד, ועדכון שחיכה לסוף העבודה נטען בלי שאיש רואה;
    // ובחזרה — בדיקה נוספת, כי דף ברקע במכשיר נייד מושהה ואינו בודק.
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && _swTaken && !swBusy()) { swReload(); return; }
      checkForUpdate();
    });
  }).catch(function (err) { console.warn('[sw] registration failed:', err); });
  // התראה שנלחצה כשהאפליקציה פתוחה — ה-service worker מוסר לאן היא מובילה, והאפליקציה עוברת לשם (window.shellGo)
  navigator.serviceWorker.addEventListener('message', function (e) {
    if (e.data && e.data.type === 'shell-go' && typeof window.shellGo === 'function') window.shellGo(String(e.data.go || ''));
  });
}
window.addEventListener('load', swRegister);
// התראה שנלחצה כשהאפליקציה סגורה — היא נפתחת בכתובת ?go=…: האפליקציה לוקחת את היעד אחרי הציור הראשון, והכתובת חוזרת נקייה
function goTake() {
  var m = /[?&]go=([^&#]*)/.exec(location.search);
  if (!m) return '';
  try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* */ }
  try { return decodeURIComponent(m[1]); } catch (e) { return ''; }
}

// ── שכבת חלון הדו-שיח ──
// הכותרת ב-textContent ולא ב-HTML — היא מגיעה גם משם שהמשתמש הקליד.
// הסרת locked מותנית בכך שהדיאלוג השני סגור — אחרת סגירת אחד משחררת את גלילת השני.
// חלון או מסך שנסגר — נמוג ויורד; מרגע הסגירה אינו נלחץ ואין לו מזהים
function fadeOut(el) {
  [el].concat([].slice.call(el.querySelectorAll('[id]'))).forEach(function (e) { e.removeAttribute('id'); });
  el.inert = true; el.classList.add('is-gone');
  setTimeout(function () { el.remove(); }, 160);
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) {
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
  });
}
// מיכל שאינו ב-DOM מדווח ולא יוצא בשקט — מיכל שיושב בתוך מסך נמחק איתו, ו-return שקט נראה כ«הכפתור לא עשה כלום».
// locked מוסרת גם במסלול הכשל — מחלקה ששרדה חוסמת את גלילת הדף.
function uiNoDialog(where, id) {
  try { console.error('[ui] ' + where + ': #' + id + ' אינו ב-DOM'); } catch (e) {}
  try { document.body.classList.remove('locked'); } catch (e) {}
  try { toast(MSG_NO_DIALOG + id + ')', null, 'bad'); } catch (e) {}
}
// ic — שם אייקון לכותרת (stIcon); בלעדיו — הכותרת לבדה.
function openModal(title, body, foot, ic) {
  var m = document.getElementById('modal');
  var ttl = document.getElementById('modal-title');
  var bd = document.getElementById('modal-body');
  var ft = document.getElementById('modal-foot');
  if (!m || !ttl || !bd || !ft) { uiNoDialog('openModal', 'modal'); return; }
  ttl.innerHTML = stIcon(ic) + esc(title || '');
  bd.innerHTML = body || '';
  ft.innerHTML = foot || '';
  _mSnap = null;
  m.classList.add('open');
  document.body.classList.add('locked');
}
function closeModal() {
  var m = document.getElementById('modal');
  if (!m) { uiNoDialog('closeModal', 'modal'); return; }
  _mSnap = null;
  m.classList.remove('open');
  var bd = document.getElementById('modal-body');
  var ft = document.getElementById('modal-foot');
  if (bd) bd.innerHTML = '';
  if (ft) ft.innerHTML = '';
  var a = document.getElementById('ask');
  if (!a || !a.classList.contains('open')) document.body.classList.remove('locked');
}
var askResolve = null;
// מיכל חסר נענה «לא» — הבטחה שלא נפתרת תולה את הקורא, ו-true היה מבצע פעולה הרסנית בלי אישור.
// noLabel — הכפתור השני (ברירת המחדל «ביטול»). danger — שאלת מחיקה: האישור באדום הרך; בלעדיו — בצבע האפליקציה.
// התשובה: true — הכפתור הראשי · false — השני · null — הרקע או Escape, כלומר «לא החלטתי».
function ask(title, text, yesLabel, ic, noLabel, danger) {
  var a = document.getElementById('ask');
  var ttl = document.getElementById('ask-title');
  var bd = document.getElementById('ask-body');
  var yes = document.getElementById('ask-yes');
  if (!a || !ttl || !bd || !yes) { uiNoDialog('ask', 'ask'); return Promise.resolve(false); }
  ttl.innerHTML = stIcon(ic) + esc(title || '');
  bd.textContent = text || '';
  yes.textContent = yesLabel || 'אישור';
  yes.classList.toggle('danger', !!danger);
  var no = a.querySelector('[data-act="ask-no"]');
  if (no) no.textContent = noLabel || 'ביטול';
  a.classList.add('open');
  document.body.classList.add('locked');
  return new Promise(function (res) { askResolve = res; });
}
function closeAsk(v) {
  var a = document.getElementById('ask');
  if (!a) uiNoDialog('closeAsk', 'ask');
  else a.classList.remove('open');
  var m = document.getElementById('modal');
  if (!m || !m.classList.contains('open')) document.body.classList.remove('locked');
  if (askResolve) { askResolve(v); askResolve = null; }
}
// kind הוא סוג ההודעה ולא משך — מי שאין לו ערך מוסר null; המשך ב-TOAST_DEFAULT_MS.
// הסוג קובע את הצבע ואת אייקון המצב: good — הצלחה · bad — כישלון · warn — אזהרה או חסימה · off — אין רשת.
var TOAST_DEFAULT_MS = 2500;
var TOAST_CLS = { good: 'good', bad: 'bad', warn: 'bad', off: 'bad' };
function toast(msg, dur, kind) {
  // אין טוסט הצלחה אחרי כישלון שמירה מקומית — אין להסיר.
  if (typeof lsGuardToast === 'function' && !lsGuardToast(kind)) return;
  var box = document.getElementById('toasts');
  // קונסולה בלבד — זה משפך ההודעות היחיד, ודיווח דרך טוסט היה חוזר לכאן.
  if (!box) { try { console.error('[ui] toast: #toasts אינו ב-DOM — ' + msg); } catch (e) {} return; }
  var el = document.createElement('div');
  el.className = 'toast' + (TOAST_CLS[kind] ? ' ' + TOAST_CLS[kind] : (kind ? ' ' + kind : ''));
  el.innerHTML = stIcon(TOAST_CLS[kind] ? kind : '') + '<span>' + esc(msg == null ? '' : msg) + '</span>';
  box.appendChild(el);
  setTimeout(function () {
    el.classList.add('out');
    setTimeout(function () { el.remove(); }, 260);
  }, dur || TOAST_DEFAULT_MS);
}
// ── התרעה — אחד מארבעת סוגי ההודעה: תקלה שדורשת תשומת לב (האחסון חסום או מלא · ממתין מעל יממה) ──
// פס אדום בראש המסך, אייקון אזהרה, הנוסח ו-✕ אחד; כמה התרעות — זו מתחת לזו, במיכל אחד (#alerts).
// הסגירה מורידה את ההתרעה עד שהתקלה חוזרת — מה שקורה אחרי הסגירה (השהיה) נמסר ב-onClose.
var _alertClose = {};
function alertShow(key, msg, onClose) {
  var box = document.getElementById('alerts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'alerts';
    box.className = 'alerts';
    (document.body || document.documentElement).appendChild(box);
  }
  _alertClose[key] = onClose || null;
  var el = box.querySelector('[data-k="' + key + '"]');
  if (!el) {
    el = document.createElement('div');
    el.className = 'alert';
    el.setAttribute('role', 'alert');
    el.dataset.k = key;
    el.innerHTML = stIcon('warn') + '<span class="alert-t"></span>' +
      '<button type="button" data-act="alert-close" data-k="' + key + '" aria-label="סגירה">' + shellIcon('close') + '</button>';
    box.appendChild(el);
  }
  el.querySelector('.alert-t').textContent = String(msg == null ? '' : msg);
}
function alertHide(key) {
  var el = document.querySelector('#alerts [data-k="' + key + '"]');
  if (el) el.remove();
}
function alertClose(btn) {
  var key = btn && btn.getAttribute('data-k'), cb = _alertClose[key];
  alertHide(key);
  if (cb) cb();
}
// ארוך מברירת המחדל — הודעה על כשל כתיבה, והקורא חייב זמן לקרוא אותה.
var LS_TOAST_MS = 5000;
function lsToast(msg, dur, kind) { try { toast(msg, dur || LS_TOAST_MS, kind); } catch (e) {} }
// לחיצה על הרקע ו-Escape נקראים מהמאזין האחד — מאזין נפרד לכל אחד היה מפזר את הסגירה.
function modalBackdrop(e) {
  if (!e.target) return false;
  var v = e.target.getAttribute ? e.target.getAttribute('data-veil') : null;
  if (v === 'modal') { modalDismiss(); return true; }
  if (v === 'ask') { closeAsk(null); return true; }
  return false;
}
function modalEsc(e) {
  if (e.key !== 'Escape') return false;
  var a = document.getElementById('ask'), m = document.getElementById('modal');
  if (a && a.classList.contains('open')) { closeAsk(null); return true; }
  if (m && m.classList.contains('open')) { modalDismiss(); return true; }
  return false;
}

// ── שינויים שלא נשמרו ──
// טופס שנשמר בכפתור (data-ksave) ושינו בו שדה — היציאה ממנו שואלת «לשמור?» (TABLE.md, «שינויים שלא נשמרו — `modalDismiss`»):
// «שמירה» לוחץ על כפתור השמירה · «סגירה בלי שמירה» ממשיך ביציאה · הרקע או Escape של השאלה — חזרה לטופס.
// חלון (#modal) — ✕, «ביטול», הרקע ו-Escape עוברים ב-modalDismiss. שורת הוספה או טופס בתוך מסך, אריח או כרטיס —
// היקף הטופס, data-ks («שמירה ב-`Enter` בכל שדה עריכה»): לחיצה על data-act מחוץ לו (מעבר מסך, סגירת אריח או חלון כרטיס) שואלת, ואחרי «שמירה» שהצליחה — ממשיכה.
// טופס שהבוררים שלו מחוץ להיקף (שבבי קטגוריה, רשת אמצעים, כרטיס שלם) — המיכל שלו נושא data-ks-area, ולחיצה בתוכו אינה יציאה;
// וכפתור סגירה שבתוך המיכל (✕ של הכרטיס) — data-ks-leave: הוא יציאה.
// מצב השדות נלכד בנגיעה הראשונה בטופס ולא בציור — ערך שהאפליקציה ממלאת אחרי הציור אינו נחשב שינוי.
// data-noguard — כפתור Enter שאינו שמירה (כניסה, «המשך» בתהליך): הטופס אינו שואל עליו.
var _mSnap = null;
var _gSnap = new WeakMap();
var KSAVE = '[data-ksave]:not([data-noguard])';
function _fState(box) {
  if (!box) return '';
  return Array.prototype.map.call(box.querySelectorAll('input,select,textarea,[data-rich]'), function (el) {
    return el.type === 'checkbox' || el.type === 'radio' ? (el.checked ? '1' : '0') : el.value;
  }).join('\u0001');
}
function _mState() { return _fState(document.getElementById('modal-body')); }
// כפתור השמירה של החלון — בתחתית קודם: כפתור Enter בגוף (יצירה מתוך בורר) אינו שמירת החלון
function _mSaveBtn() {
  var m = document.getElementById('modal');
  return m ? (m.querySelector('#modal-foot ' + KSAVE) || m.querySelector('#modal-body ' + KSAVE)) : null;
}
function _mTouch(e) {
  var t = e.target;
  if (!t || !t.closest) return;
  var m = document.getElementById('modal');
  if (_mSnap === null && m && m.classList.contains('open') && t.closest('#modal-body')) _mSnap = _mState();
  var g = t.closest('[data-ks]');
  if (g && !g.closest('#modal') && !_gSnap.has(g)) _gSnap.set(g, _fState(g));
}
if (typeof document !== 'undefined') {
  ['focusin', 'pointerdown', 'keydown'].forEach(function (t) { document.addEventListener(t, _mTouch, true); });
}
function modalDirty() { return _mSnap !== null && !!_mSaveBtn() && _mState() !== _mSnap; }
function _unsavedAsk() { return ask(MSG_UNSAVED_TITLE, MSG_UNSAVED_TEXT, MSG_UNSAVED_SAVE, 'warn', MSG_UNSAVED_DROP); }
function modalDismiss() {
  if (!modalDirty()) { closeModal(); return Promise.resolve(); }
  return _unsavedAsk().then(function (v) {
    if (v === true) { var b = _mSaveBtn(); if (b) b.click(); }
    else if (v === false) closeModal();
  });
}
// שורת הוספה שהשתנתה ושהלחיצה מחוץ לה — הראשונה; חלון השאלה עצמו אינו יציאה, וגם לא חלון שנפתח מתוך הטופס (`#modal`),
// וגם לא בחירה ברשימה נפתחת — הרשימה מצוירת ב-body, מחוץ לטופס שהשדה שלה בתוכו או לצדו
function _gDirty(el) {
  if (el.closest('#ask') || el.closest('#modal') || el.closest('[data-combo-list]')) return null;
  var hit = null;
  document.querySelectorAll('[data-ks]').forEach(function (g) {
    if (hit || (!el.hasAttribute('data-ks-leave') && (g.closest('[data-ks-area]') || g).contains(el)) || g.closest('#modal') || !_gSnap.has(g) || !g.querySelector(KSAVE)) return;
    if (_fState(g) !== _gSnap.get(g)) hit = g;
  });
  return hit;
}
// שמירה בתוך טופס שנשאר במסך (שורת הוספה): השדות שהתרוקנו — המצב החדש הוא נקודת המוצא; שמירה שנחסמה (שדה חסר) אינה משנה דבר
function _gSaved(b) {
  var g = b.matches && b.matches(KSAVE) ? b.closest('[data-ks]') : null;
  if (!g || g.closest('#modal')) return function () {};
  var before = _fState(g);
  return function () {
    setTimeout(function () { if (g.isConnected && _fState(g) !== before) _gSnap.set(g, _fState(g)); }, 0);
  };
}
// «שמירה» — פעולת כפתור השמירה, וממתינים להבטחה שהיא מחזירה ולא לשעון: טופס שירד מהמסך או שהשדות שלו השתנו — נשמר, וממשיכים למה שנלחץ;
// טופס שנשאר כמות שהיה — השמירה נחסמה (שדה חסר), ונשארים בו.
function _gLeave(g, go, save) {
  return _unsavedAsk().then(function (v) {
    if (v === null) return;
    if (v === false) { _gSnap.set(g, _fState(g)); go(); return; }
    var b = g.querySelector(KSAVE), dirty = _fState(g);
    return Promise.resolve(b ? save(b) : null).then(function () {
      if (g.isConnected && _fState(g) === dirty) return;
      go();
    }, function (e) { console.error('[ks] השמירה שלפני היציאה נכשלה', e); });
  });
}

// ── ציור שאחרי משיכה ──
// ציור ממשיכה נדחה כשיש קלט פתוח ורץ פעם אחת כשנסגר; ציור שהמשתמש גרם לו אינו עובר כאן — דחייתו נראית כלחיצה שלא עשתה דבר.
// הבדיקה במרווח ולא במאזין — אין אירוע אחד ל«הקלט נסגר»: יציאה ממיקוד, ביטול עריכה וסגירת דיאלוג.
var PULL_WAIT_MS = 400;
var _pullQ = [], _pullT = 0;
var PULL_FIELD = 'input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]),textarea,select,[contenteditable="true"]';
// שדה מוסתר אינו קלט פתוח — מיקוד נשאר לעיתים על שדה במסך שירד, והציור היה נדחה לנצח.
function inputOpen() {
  var a = document.activeElement;
  if (a && a.matches && a.matches(PULL_FIELD) && a.getClientRects().length) return true;
  // עריכה בשורה נספרת גם כשהלשונית שלה מוסתרת — ההקלדה מחכה לחזרה, וציור היה מוחק אותה.
  if (document.querySelector('[data-editing]')) return true;
  // גרירה באמצע — ציור היה מחליף את האלמנט שבאצבע; התקרה מבטיחה שחרור גם אם סוף הגרירה נבלע
  if (Date.now() < _holdUntil) return true;
  return !!document.querySelector('#modal.open,#ask.open');
}
var _holdUntil = 0, UI_HOLD_MAX_MS = 15000;
function uiHold(on) {
  _holdUntil = on ? Date.now() + UI_HOLD_MAX_MS : 0;
  if (!on && _pullQ.length) pullFlush();
}
function pullRender(fn) {
  if (_pullQ.indexOf(fn) < 0) _pullQ.push(fn);
  pullFlush();
}
function pullFlush() {
  clearTimeout(_pullT); _pullT = 0;
  if (!_pullQ.length) return;
  if (inputOpen()) { _pullT = setTimeout(pullFlush, PULL_WAIT_MS); return; }
  var q = _pullQ; _pullQ = [];
  var kept = typedKeep(), scr = scrollKeep();
  q.forEach(function (f) { try { f(); } catch (e) { console.error('[pull] ציור אחרי משיכה נכשל', e); } });
  typedPut(kept);
  scrollPut(scr);
}

// ── מיקום הגלילה ──
// מיכל גלילה שנבנה מחדש חוזר להתחלה — הציור שאחרי משיכה, וציור מלחיצה בתוך חלון, מחזירים אותו למקומו, לפי מזהה, ובלעדיו לפי המחלקה ומקומו בין שותפיה.
// גלילת הדף עצמו אינה כאן — הציור אינו מחליף את המסמך, והיא נשארת.
function scrollKey(el) {
  if (el.id) return '#' + el.id;
  var c = el.getAttribute('class');
  if (!c) return '';
  var sel = '.' + c.trim().split(/\s+/).join('.');
  var all; try { all = document.querySelectorAll(sel); } catch (e) { return ''; }
  return sel + '@' + Array.prototype.indexOf.call(all, el);
}
// within — רק המיכלים שבתוכו (חלון הכרטיס), ובלעדיו — כל הדף.
function scrollKeep(within) {
  var out = [], root = document.scrollingElement;
  (within ? [within].concat(Array.prototype.slice.call(within.querySelectorAll('*'))) : document.querySelectorAll('body *')).forEach(function (el) {
    if (el === root || (!el.scrollLeft && !el.scrollTop)) return;
    var k = scrollKey(el);
    if (k) out.push({ k: k, l: el.scrollLeft, t: el.scrollTop });
  });
  return out;
}
function scrollPut(kept) {
  kept.forEach(function (s) {
    var el = null;
    if (s.k.charAt(0) === '#') el = document.getElementById(s.k.slice(1));
    else {
      var at = s.k.lastIndexOf('@');
      try { el = document.querySelectorAll(s.k.slice(0, at))[Number(s.k.slice(at + 1))] || null; } catch (e) { el = null; }
    }
    if (el) { el.scrollLeft = s.l; el.scrollTop = s.t; }
  });
}

// ── מה שהוקלד ולא נשמר ──
// שדה שהמשתמש הקליד בו ויצא ממנו בלי לשמור — הציור שאחרי משיכה מחזיר אליו את מה שהוקלד, בשדה החדש שבאותו מזהה.
// הסימון על האלמנט עצמו — ציור שהמשתמש גרם לו בונה אלמנט חדש בלי סימון, ובו הערך השמור הוא האמת.
function typedMark(ev) {
  var t = ev.target;
  if (t && t.id && t.matches && t.matches(PULL_FIELD) && !t.closest('#modal,#ask')) t._typed = true;
}
function typedKeep() {
  var out = [];
  document.querySelectorAll(PULL_FIELD).forEach(function (el) {
    if (el._typed && el.id && el.isConnected) out.push({ id: el.id, v: el.value });
  });
  return out;
}
function typedPut(kept) {
  kept.forEach(function (k) {
    var el = document.getElementById(k.id);
    if (!el || el.value === k.v) return;
    if (el.tagName === 'SELECT' && !Array.prototype.some.call(el.options, function (o) { return o.value === k.v; })) return;
    el.value = k.v; el._typed = true;
  });
}
try { document.addEventListener('input', typedMark, true); document.addEventListener('change', typedMark, true); } catch (e) { }

// ── Enter שומר בשדה עריכה ──
// ההיקף הוא הטופס ולא השדה — שדה שנוסף לטופס מקבל את המקש בלי שאיש ייגע בו.
// textarea אינו נכנס — Enter בו הוא שורה חדשה.
// הנבחר הוא הכפתור הראשון שגלוי — חלק שהוסתר נשאר בעץ עם כפתוריו, והמקש היה מפעיל פעולה שאינה על המסך.
function ksFire(scope, attr) {
  var b = Array.prototype.find.call(scope.querySelectorAll('[' + attr + ']'), function (x) {
    return x.getClientRects().length > 0;
  });
  if (!b || b.disabled) return false;
  var act = b.getAttribute('data-act');
  var fn = app.DOM_ACTIONS[act];
  if (!fn) { console.error('[ks] כפתור ' + attr + ' בלי פעולה במפה: ' + act); return false; }
  var after = _gSaved(b);
  fn(b);
  after();
  return true;
}
// Escape מחזיר את הערך השמור לפני השחרור — השמירה ביציאה רואה ערך שלא השתנה ואינה כותבת.
function kentKey(e, t) {
  if (!t.hasAttribute('data-kent')) return false;
  if (e.key === 'Escape') t.value = t.defaultValue;
  t.blur();
  e.preventDefault();
  return true;
}
// נקרא מהמאזין האחד שבאפליקציה ואינו רושם משלו — סדר ההרצה בין שני מאזינים אינו מוצהר.
function ksKey(e) {
  if (e.key !== 'Enter' && e.key !== 'Escape') return false;
  var t = e.target;
  if (!t || t.tagName !== 'INPUT' || !t.closest) return false;
  var scope = t.closest('[data-ks]');
  if (!scope) return kentKey(e, t);
  if (!ksFire(scope, e.key === 'Enter' ? 'data-ksave' : 'data-kesc')) return false;
  e.preventDefault();
  return true;
}

// ── רשימה נפתחת עם חיפוש ──
// הרכיב נושא את השדה, הסינון, הרשימה והבחירה; האפליקציה מגדירה ב-comboDef את הפריטים ואת מה שקורה בבחירה.
// הסגירה בלחיצה מחוץ לרכיב ולא ב-focusout — במגע הכפתור אינו מקבל מיקוד, ו-focusout היה סוגר את הרשימה לפני שהלחיצה נוחתת.
// הרשימה נבנית ב-body ולא בתוך הרכיב — מיכל שחותך גלישה (overflow:hidden) חותך רשימה שבתוכו; והיא נושאת קישור לרכיב שלה.
var _combo = {}, _comboOpen = null, _comboWired = false;
var COMBO_EDGE = 8, COMBO_MIN_ROOM = 120;
function comboDef(kind, cfg) { _combo[kind] = cfg; }
function comboCfg(root) {
  var kind = root.getAttribute('data-combo');
  if (!_combo[kind]) console.error('[combo] סוג שלא הוגדר: ' + kind);
  return _combo[kind];
}
function comboQ(root) { return root.querySelector('[data-combo-q]'); }
// פריט: { value, label } — הערך הוא מה שהשדה הנסתר מחזיק, כמו <option value>, ואינו רשומה.
// o: id · label · placeholder · picked ({ value, label }) · qid · cls
// cfg: items · pick · val · hl · make · makeLabel · query · focusOpen · max · more (עם max — «עוד אפשרויות» עד more)
function comboHTML(kind, o) {
  var cfg = _combo[kind] || {}, v = o.picked || null;
  return '<div class="combo' + (o.cls ? ' ' + o.cls : '') + '" id="' + esc(o.id) + '" data-combo="' + esc(kind) + '">' +
    '<input type="text" class="combo-q" data-combo-q' + (o.qid ? ' id="' + esc(o.qid) + '"' : '') +
      ' aria-label="' + esc(o.label) + '" placeholder="' + esc(o.placeholder || o.label) + '"' +
      ' role="combobox" aria-expanded="false" aria-autocomplete="list" autocomplete="off"' +
      ' value="' + esc(v ? v.label : '') + '">' +
    (cfg.val ? '<input type="hidden" data-combo-val value="' + esc(v ? v.value : '') + '">' : '') +
  '</div>';
}
function comboValue(id) {
  var el = document.getElementById(id), v = el ? el.querySelector('[data-combo-val]') : null;
  if (!v) { console.error('[combo] אין ערך לרכיב #' + id); return ''; }
  return v.value;
}
// ההדגשה נבנית על הטקסט הגולמי ורק אז עוברת בריחה — ביטוי על טקסט שכבר עבר בריחה אינו מוצא «&» או «"».
function comboMark(label, q) {
  var s = String(label), low = s.toLowerCase(), out = '', i = 0, j;
  if (!q) return esc(s);
  while ((j = low.indexOf(q, i)) >= 0) {
    out += esc(s.slice(i, j)) + '<mark>' + esc(s.slice(j, j + q.length)) + '</mark>';
    i = j + q.length;
  }
  return out + esc(s.slice(i));
}
// הרכיב של אלמנט — מתוך הרכיב עצמו, או מתוך הרשימה שלו שיושבת ב-body.
function comboRootOf(el) {
  var l = el && el.closest ? el.closest('[data-combo-list]') : null;
  return l ? l._comboRoot || null : (el && el.closest ? el.closest('[data-combo]') : null);
}
function comboList(root) {
  if (root._comboList) return root._comboList;
  var list = document.createElement('div');
  list.className = 'combo-list';
  list.setAttribute('data-combo-list', '');
  list.setAttribute('role', 'listbox');
  if (root.id) list.id = root.id + '-list';
  list._comboRoot = root;
  root._comboList = list;
  return list;
}
// המיקום נגזר ממלבן השדה: מתחתיו, ומעליו כשאין מקום — והגובה עד קצה החלון.
function comboPlace(root) {
  var list = root._comboList, q = comboQ(root);
  if (!list || !q) return;
  var r = q.getBoundingClientRect(), vh = window.innerHeight;
  if (r.bottom < 0 || r.top > vh) { comboClose(root); return; }
  var below = vh - r.bottom - COMBO_EDGE, above = r.top - COMBO_EDGE;
  var up = below < COMBO_MIN_ROOM && above > below;
  list.style.setProperty('--combo-left', r.left + 'px');
  list.style.setProperty('--combo-w', r.width + 'px');
  list.style.setProperty('--combo-room', Math.max(0, up ? above : below) + 'px');
  list.classList.toggle('is-up', up);
  list.style.setProperty('--combo-top', (up ? r.top - list.offsetHeight : r.bottom) + 'px');
}
// גלילה ושינוי גודל מזיזים את השדה — הרשימה עוברת איתו, וכשהוא יוצא מהחלון היא נסגרת.
// הגלילה נתפסת ב-document בלכידה — היא אינה מבעבעת; resize מגיע ל-window בלבד.
function comboWire() {
  if (_comboWired) return;
  _comboWired = true;
  function follow() {
    if (!_comboOpen) return;
    if (!_comboOpen.isConnected) { comboClose(_comboOpen); return; }
    comboPlace(_comboOpen);
  }
  document.addEventListener('scroll', function (e) {
    if (_comboOpen && _comboOpen._comboList && _comboOpen._comboList.contains(e.target)) return;
    follow();
  }, true);
  window.addEventListener('resize', follow);
}
function comboClose(root) {
  var list = root._comboList, q = comboQ(root);
  if (list) { list.innerHTML = ''; list.remove(); }
  if (q) q.setAttribute('aria-expanded', 'false');
  if (_comboOpen === root) _comboOpen = null;
  root._comboMore = false;
}
function comboPaint(root) {
  var cfg = comboCfg(root), q = comboQ(root), list = comboList(root);
  if (!cfg || !q) { console.error('[combo] רכיב חסר חלק: #' + root.id); return; }
  var ql = q.value.trim().toLowerCase();
  if (!ql && cfg.focusOpen === false) { comboClose(root); return; }
  var items = (cfg.items() || []).filter(function (it) {
    return !ql || String(it.find != null ? it.find : it.label).toLowerCase().indexOf(ql) >= 0;
  });
  // רשימה קצרה ו«עוד»: max פריטים, והכפתור פותח עד more — הרחבה נשארת עד שהרשימה נסגרת.
  var all = items.length, cap = cfg.more && root._comboMore ? cfg.more : cfg.max;
  if (cap) items = items.slice(0, cap);
  root._comboItems = items;
  var h = items.map(function (it, i) {
    return '<button type="button" class="combo-opt' + (i ? '' : ' is-on') + '" role="option" data-act="combo-pick" data-combo-opt="' + i + '">' +
      '<span class="combo-lbl">' + (cfg.hl ? comboMark(it.label, ql) : esc(it.label)) + '</span>' +
      (it.sub ? '<span class="combo-sub">' + esc(it.sub) + '</span>' : '') + '</button>';
  }).join('');
  if (cfg.make) h += '<button type="button" class="combo-opt combo-make' + (items.length ? '' : ' is-on') + '" data-act="combo-make" data-combo-opt="make">' + esc(cfg.makeLabel(q.value.trim())) + '</button>';
  else if (!items.length) h = '<div class="combo-empty">' + esc(MSG_NO_MATCH) + '</div>';
  if (cfg.more && !root._comboMore && all > items.length)
    h += '<button type="button" class="combo-more" data-act="combo-more">' + esc(MSG_COMBO_MORE) + '</button>';
  if (_comboOpen && _comboOpen !== root) comboClose(_comboOpen);
  list.innerHTML = h;
  if (!list.isConnected) document.body.appendChild(list);
  q.setAttribute('aria-expanded', 'true');
  if (list.id) q.setAttribute('aria-controls', list.id);
  _comboOpen = root;
  comboWire();
  comboPlace(root);
}
// בחירה ממלאת את השדה ואת הערך הנסתר, ואז עוברת לאפליקציה — ו-null מנקה את שניהם.
function comboChoose(root, it) {
  var cfg = comboCfg(root), q = comboQ(root), v = root.querySelector('[data-combo-val]');
  if (q) q.value = it ? it.label : '';
  if (v) v.value = it ? it.value : '';
  comboClose(root);
  return cfg && cfg.pick ? cfg.pick(it, root) : undefined;
}
function comboSet(id, it) {
  var root = document.getElementById(id);
  if (!root) { console.error('[combo] אין רכיב #' + id); return; }
  return comboChoose(root, it);
}
function comboPick(el) {
  var root = comboRootOf(el);
  var it = root && root._comboItems ? root._comboItems[+el.getAttribute('data-combo-opt')] : null;
  if (!it) { console.error('[combo] פריט שאינו ברשימה'); return; }
  return comboChoose(root, it);
}
// «עוד אפשרויות» — הרשימה נבנית מחדש עד more, והמיקוד חוזר לשדה: ההקלדה ממשיכה לסנן.
function comboMore(el) {
  var root = comboRootOf(el), q = root ? comboQ(root) : null;
  if (!root) return;
  root._comboMore = true;
  comboPaint(root);
  if (q) q.focus();
}
function comboMake(el) {
  var root = comboRootOf(el), cfg = root ? comboCfg(root) : null;
  if (!cfg || !cfg.make) return;
  var q = comboQ(root).value.trim();
  comboClose(root);
  return cfg.make(q, root);
}
// טקסט שנערך אחרי בחירה אינו הערך שנבחר — הערך מתנקה, והאפליקציה שומעת על כך.
function comboInput(e) {
  var t = e.target;
  if (!t || !t.hasAttribute || !t.hasAttribute('data-combo-q')) return false;
  var root = t.closest('[data-combo]'), cfg = comboCfg(root), v = root.querySelector('[data-combo-val]');
  if (!cfg) return true;
  if (v && v.value) { v.value = ''; if (cfg.pick) cfg.pick(null, root); }
  if (cfg.query) cfg.query(t.value, root);
  comboPaint(root);
  return true;
}
function comboFocus(e) {
  var t = e.target;
  if (!t || !t.hasAttribute || !t.hasAttribute('data-combo-q')) return false;
  var root = t.closest('[data-combo]'), cfg = comboCfg(root);
  if (cfg && cfg.focusOpen !== false) comboPaint(root);
  return true;
}
function comboOutside(e) {
  if (!_comboOpen) return;
  if (!_comboOpen.isConnected) { comboClose(_comboOpen); return; }
  if (comboRootOf(e.target) !== _comboOpen) comboClose(_comboOpen);
}
// נקרא מהמאזין האחד לפני ksKey — Enter ברשימה פתוחה בוחר, ו-Escape סוגר אותה ולא את הדיאלוג.
function comboKey(e) {
  var t = e.target;
  if (!t || !t.hasAttribute || !t.hasAttribute('data-combo-q') || e.isComposing) return false;
  var root = t.closest('[data-combo]');
  var open = _comboOpen === root;
  if (e.key === 'Tab') { if (open) comboClose(root); return false; }
  if (e.key === 'ArrowDown' && !open) { comboPaint(root); e.preventDefault(); return true; }
  if (!open) return false;
  var list = root._comboList;
  var opts = Array.prototype.slice.call(list.querySelectorAll('[data-combo-opt]'));
  var cur = list.querySelector('[data-combo-opt].is-on');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!opts.length) return false;
    var i = opts.indexOf(cur) + (e.key === 'ArrowDown' ? 1 : -1);
    i = (i + opts.length) % opts.length;
    if (cur) cur.classList.remove('is-on');
    opts[i].classList.add('is-on');
    opts[i].scrollIntoView({ block: 'nearest' });
    e.preventDefault();
    return true;
  }
  if (e.key === 'Escape') { comboClose(root); e.preventDefault(); return true; }
  if (e.key !== 'Enter' || !cur) return false;
  e.preventDefault();
  if (cur.getAttribute('data-combo-opt') === 'make') comboMake(cur); else comboPick(cur);
  return true;
}

// ── חלון כרטיס מעל רשימה ──
// פריט שנפתח מתוך רשימה — בחלון משלו מעליה: על כל המסך בטלפון, וממורכז במסך רחב; מעל הסרגל ומתחת לחלונות העריכה.
// הרקע סוגר כ-✕ — פעולת הסגירה של האפליקציה (close); ו-Escape לוחץ עליו, כשאין מעליו חלון עריכה או אישור.
// o: label · close (שם הפעולה) · body · id
function cardWinHTML(o) {
  return '<div class="card-win"' + (o.id ? ' id="' + esc(o.id) + '"' : '') + ' role="dialog" aria-modal="true" aria-label="' + esc(o.label || '') + '">' +
    '<div class="cw-bg" data-act="' + esc(o.close) + '"></div><div class="cw-in">' + (o.body || '') + '</div></div>';
}
function cardWinKey(e) {
  if (e.key !== 'Escape') return false;
  var bg = document.querySelector('.card-win .cw-bg');
  if (!bg || document.querySelector('.veil.open')) return false;
  e.preventDefault();
  bg.click();
  return true;
}

// ── רשימת תשלומים — «קבלה» ──
// כמו בפלט הבנק — שורה לכל תשלום, בלי קבוצות: בצד — התאריך (היום ומתחתיו החודש, בלי השנה) ·
// השם, ומתחתיו אייקון האמצעי ושמו והפרט המשני · ובקצה — הסכום בצבעו, ₪ אחריו ואגורות בקטן רק כשאינן אפס.
// הרכיב מקבל פריטים מוכנים, והאפליקציה מחליטה מה נכנס — הסדר, הסינון והחיתוך שלה.
// it: date (YYYY-MM-DD, או YYYY-MM לחודש בלבד) · dateText (בלי תאריך) · group (כותרת לפני השורה, כשמשתנה) · n (סכום) או amt (HTML) · sign (הסימן לפני הסכום; בלעדיו — פלוס, ובשורה מיוחדת (cls · dashed) — בלי) ·
//     who (HTML — השם) · sub (HTML — הפרט המשני) · tag (HTML — תגית בשורת הפרטים) · method · ico (HTML) · dashed · muted · cls · act · id · title · tail (HTML)
var RC_CHEV = '<svg viewBox="0 0 7 13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5.5l-6 6 6 6"/></svg>';
var RC_MONTHS = ['ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'];
function rcDateHTML(it) {
  var m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(it.date || '');
  if (!m) return '<span class="rc-date rc-nodate"><small>' + esc(it.dateText || '—') + '</small></span>';
  var mon = RC_MONTHS[+m[2] - 1] || '';
  if (!m[3]) return '<span class="rc-date rc-month"><b>' + esc(mon) + '</b></span>';
  return '<span class="rc-date"><b>' + m[3] + '</b><small>' + esc(mon) + '</small></span>';
}
function rcAmtHTML(n, sign) {
  n = Number(n) || 0;
  var neg = n < 0, a = Math.abs(n), w = Math.floor(a), c = Math.round((a - w) * 100);
  if (c === 100) { w += 1; c = 0; }
  return '<span class="rc-n" dir="ltr">' + (neg ? '<s>−</s>' : sign ? '<s>' + sign + '</s>' : '') + w.toLocaleString('en-US') + (c ? '<s>.' + (c < 10 ? '0' : '') + c + '</s>' : '') + '</span><i>₪</i>';
}
function receiptHTML(items) {
  var last = null;
  return (items || []).map(function (it) {
    var head = '';
    if (it.group && it.group !== last) head = '<div class="rc-day">' + esc(it.group) + '</div>';
    last = it.group || null;
    var meta = (it.ico || '') + (it.method ? '<span class="rc-m">' + esc(it.method) + '</span>' : '');
    var sub = [meta, it.sub || ''].filter(Boolean).join('<span class="rc-dot"> · </span>') + (it.tag || '');
    var amt = it.n != null ? rcAmtHTML(it.n, it.sign != null ? it.sign : it.cls || it.dashed ? '' : '+') : (it.amt || '');
    return head + '<div class="rc' + (it.dashed ? ' rc-dashed' : '') + (it.muted ? ' rc-muted' : '') + (it.cls ? ' ' + it.cls : '') + '"' +
      (it.act ? ' data-act="' + esc(it.act) + '" data-id="' + esc(it.id) + '"' : '') + (it.title ? ' title="' + esc(it.title) + '"' : '') + '>' +
      rcDateHTML(it) +
      '<div class="rc-who">' + (it.who ? '<b>' + it.who + '</b>' : '') + (sub ? '<small>' + sub + '</small>' : '') + '</div>' +
      (amt ? '<span class="rc-amt">' + amt + '</span>' : '') +
      (it.tail || (it.act ? '<span class="rc-chev">' + RC_CHEV + '</span>' : '')) + '</div>';
  }).join('');
}

// ── רשת בחירת אמצעי ──
// אמצעי תשלום או אופן — רשת אחת: עיגול ובו אייקון האמצעי, והשם מתחתיו; לחיצה על הנבחר מבטלת.
// הערך בשדה נסתר שהאפליקציה מחזיקה (target); הליבה בונה ומסמנת, והאפליקציה מחליטה מה תלוי בבחירה.
// האייקון נגזר מהשם במפה אחת — מילה בשם; שם שאינו מוכר — אייקון כללי. השמות — בסט של כל אפליקציה שמשתמשת ברשת.
var METHOD_ICONS = [[/הרשאה/, 'mandate'], [/אשראי|דיירקט/, 'credit'], [/העברה|בנק/, 'bank'], [/מזומן/, 'cash'], [/צ׳ק|צ'ק|צק/, 'cheque'],
  [/ביט|פייבוקס/, 'phone'], [/הו״ק|הו"ק|קבע/, 'repeat']];
function methodIcon(m) {
  m = String(m || '');
  for (var i = 0; i < METHOD_ICONS.length; i++) if (METHOD_ICONS[i][0].test(m)) return METHOD_ICONS[i][1];
  return 'cards';
}
// o: target (מזהה השדה הנסתר) · list (השמות, בסדר) · cur · ico (שם ⟵ ציור האייקון) · label · name (שם ⟵ השם המוצג, כשהוא קצר מהנשמר) · off (שמות שמוצגים מוקפאים)
// ערך שנרשם ואינו ברשימה נשאר בבורר.
function methodGridHTML(o) {
  var list = (o.list || []).slice(), cur = o.cur || '';
  if (cur && list.indexOf(cur) < 0) list.push(cur);
  return '<div class="mpick" role="radiogroup" aria-label="' + esc(o.label || '') + '">' + list.map(function (l) {
    var on = l === cur;
    return '<button type="button" class="mp' + (on ? ' is-on' : '') + '" role="radio" aria-checked="' + on +
      '" data-act="method-pick" data-target="' + esc(o.target) + '" data-val="' + esc(l) + '"' + (o.off && o.off.indexOf(l) >= 0 && !on ? ' disabled' : '') + '>' +
      '<span class="mp-ic">' + o.ico(l) + '</span><span>' + esc(o.name ? o.name(l) : l) + '</span></button>';
  }).join('') + '</div>';
}
// אמצעי התשלום — אותם שבעה, באותו סדר ובאותו נוסח, בכל אפליקציה שרושמת תשלום; ומה שמיוחד לאפליקציה (extra) — מתחתיהם, תחת «בדרך אחרת»
var PAY_METHODS = ['העברה בנקאית', 'צ׳ק', 'ביט ופייבוקס', 'מזומן', 'אשראי', 'הו״ק', 'הרשאה לחיוב חשבון'];
function payExtra(list) { return (list || []).filter(function (x) { return PAY_METHODS.indexOf(x) < 0; }); }
// o: כמו ב-methodGridHTML, ו-extra במקום list
function payMethodsHTML(o) {
  var x = payExtra(o.extra), cur = o.cur || '';
  if (cur && PAY_METHODS.indexOf(cur) < 0 && x.indexOf(cur) < 0) x.push(cur);
  var grid = function (l, c, lab) { return methodGridHTML({ target: o.target, list: l, cur: c, label: lab, ico: o.ico, name: o.name, off: o.off }); };
  return grid(PAY_METHODS, PAY_METHODS.indexOf(cur) < 0 ? '' : cur, 'אמצעי תשלום') +
    (x.length ? '<h4 class="mp-h">בדרך אחרת</h4>' + grid(x, x.indexOf(cur) < 0 ? '' : cur, 'בדרך אחרת') : '');
}
// בחירה — מעדכנת את השדה הנסתר ואת הסימון, ומחזירה את השדה; האפליקציה ממשיכה ממנו.
function methodPick(el) {
  var h = document.getElementById(el.getAttribute('data-target')), v = el.getAttribute('data-val');
  if (!h) { console.error('[method] אין שדה #' + el.getAttribute('data-target')); return null; }
  h.value = h.value === v ? '' : v;
  // כל הרשתות של אותו שדה — בחירה באחת מבטלת את הנבחר שבאחרת
  document.querySelectorAll('.mp[data-target="' + h.id + '"]').forEach(function (b) {
    var on = b.getAttribute('data-val') === h.value;
    b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on));
  });
  return h;
}

// ── גרירה לסידור ──
// על אירועי מצביע ולא HTML5 — dragstart, dragover ו-drop אינם נורים במגע. הגרירה מתחילה מהידית בלבד — שורה שכולה נגררת חוטפת את הגלילה.
// המנגנון מזיז בעץ ומחיל בשחרור את מה שהאפליקציה הגדירה ב-dragDef לסוג; סוג בלי מחיל מסתיים בלי כתיבה.
var _dragApply = {}, _drag = null;
function dragDef(kind, apply) { _dragApply[kind] = apply; }
function dragOrder(list, kind, attr) {
  return Array.prototype.filter.call(list.children, function (x) {
    return x.getAttribute('data-drag') === kind;
  }).map(function (x) { return x.getAttribute(attr); });
}
function dragDown(e) {
  var g = e.target && e.target.closest ? e.target.closest('[data-grip]') : null;
  var el = g ? g.closest('[data-drag]') : null;
  if (!el) return false;
  _drag = { el: el, list: el.parentNode, home: el.nextSibling, kind: el.getAttribute('data-drag'), moved: false };
  el.classList.add('dragging');
  uiHold(true);
  // בלי לכידת המצביע אצבע שיוצאת מגבול האלמנט מפסיקה לשדר, והגרירה נתקעת.
  try { g.setPointerCapture(e.pointerId); } catch (e1) {}
  e.preventDefault();
  return true;
}
function dragMove(e) {
  if (!_drag) return false;
  e.preventDefault();
  var over = document.elementFromPoint(e.clientX, e.clientY);
  var el = over && over.closest ? over.closest('[data-drag="' + _drag.kind + '"]') : null;
  if (!el || el === _drag.el || el.parentNode !== _drag.list) return true;
  _drag.moved = true;
  // הציר נקרא מ-data-drag-axis של המיכל; בציר האופקי הכיוון מהמסמך — בימין-לשמאל nextSibling יושב משמאל.
  var r = el.getBoundingClientRect(), after;
  if (_drag.list.getAttribute('data-drag-axis') === 'x') {
    var rtl = getComputedStyle(_drag.list).direction === 'rtl';
    after = rtl ? e.clientX < r.left + r.width / 2 : e.clientX > r.left + r.width / 2;
  } else after = e.clientY > r.top + r.height / 2;
  _drag.list.insertBefore(_drag.el, after ? el.nextSibling : el);
  return true;
}
function dragUp() {
  if (!_drag) return false;
  var d = _drag; _drag = null;
  d.el.classList.remove('dragging');
  uiHold(false);
  var fn = _dragApply[d.kind];
  if (d.moved && fn) fn(d.list, d.kind);
  return true;
}
// גרירה שבוטלה — גלילה שהדפדפן לקח, שיחה נכנסת — מחזירה את הפריט למקומו ואינה מחילה.
function dragCancel() {
  if (!_drag) return false;
  var d = _drag; _drag = null;
  d.el.classList.remove('dragging');
  uiHold(false);
  if (d.moved) d.list.insertBefore(d.el, d.home);
  return true;
}

// ── רשימות לסידור — lookups ──
// השורות, הכתיבה והרינדור — של האפליקציה (LOOKUP_CFG); הזריעה, הסידור והמחיל בגרירה — כאן, אחד לכולן.
// rows(kind) — השורות החיות בסדרן · put(row) — כתיבה מקומית ⏳ · after() — דריכת הדחיפה · render() — ציור מחדש.
function lookupList(kind, dflt) {
  var l = app.LOOKUP_CFG.rows(kind).map(function (r) { return r.label; });
  return l.length ? l : (dflt || []);
}
// ברירות המחדל מתממשות לשורות בפעולת המשתמש הראשונה ולא ברינדור — עריכה וגרירה דורשות מזהה, וכתיבה ברינדור הייתה כותבת במכשיר שרק קורא.
// המזהה נגזר ממקום הפריט בזריעה — <kind>:<תווית ברירת המחדל> — ושני מכשירים ריקים שזורעים מגיעים לאותה שורה; התווית עצמה ניתנת לעריכה.
function lookupSeed(kind, dflt) {
  if (app.LOOKUP_CFG.rows(kind).length) return;
  for (var i = 0; i < dflt.length; i++)
    app.LOOKUP_CFG.put({ client_id: kind + ':' + dflt[i], kind: kind, label: dflt[i],
                         sort: i + 1, updated_at: Date.now(), deleted: false });
  app.LOOKUP_CFG.after();
}
// הסדר נכתב מחדש לכל השורות — שתי שורות באותו sort הן סדר שאיש לא הכריע, והמיזוג מקבע אותו.
// הקלט הוא הסדר הסופי שב-DOM ולא צמד «מאיפה לאן», וסדר שאינו מכיל בדיוק את כל השורות נדחה.
function lookupReorder(kind, ids) {
  var rows = app.LOOKUP_CFG.rows(kind), by = {}, out = [], i, changed = false;
  for (i = 0; i < rows.length; i++) by[String(rows[i].client_id)] = rows[i];
  for (i = 0; i < ids.length; i++) if (by[String(ids[i])]) out.push(by[String(ids[i])]);
  if (out.length !== rows.length) return false;
  for (i = 0; i < out.length; i++) if (+out[i].sort !== i + 1) changed = true;
  if (!changed) return false;
  for (i = 0; i < out.length; i++)
    app.LOOKUP_CFG.put(Object.assign({}, out[i], { sort: i + 1, updated_at: Date.now() }));
  app.LOOKUP_CFG.after();
  return true;
}
function lookupDragApply(list, kind) {
  if (lookupReorder(kind, dragOrder(list, kind, 'data-id'))) app.LOOKUP_CFG.render();
}

// ייצוא בשם ולא default — שם שנעלם נשבר בטעינה, ו-default היה נבלע בשקט.
// ── מספור אוטומטי בשדה טקסט חופשי ──
// בכל textarea (ובשדה העשיר — core/rich.js, באותו כלל): שורה שנפתחת ב«1. » (או «1) », «- », «• ») — Enter פותח את השורה הבאה במספר הבא (או באותו סימן);
// Enter בשורה שיש בה רק המספר — מסיים את הרשימה ומוחק אותו. Shift+Enter — שורה רגילה. השינוי יורה input, כדי שהשמירה תתפוס אותו.
function listAutoKey(e) {
  if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.defaultPrevented) return;
  var t = e.target;
  if (!t || t.tagName !== 'TEXTAREA' || t.readOnly || t.disabled || t.selectionStart !== t.selectionEnd) return;
  var v = t.value, pos = t.selectionStart, ls = v.lastIndexOf('\n', pos - 1) + 1, line = v.slice(ls, pos);
  var m = /^(\s*)(?:(\d+)([.)])|([-•]))\s+(.*)$/.exec(line);
  if (!m) return;
  e.preventDefault();
  if (!m[5].trim() && v.slice(pos).split('\n')[0].trim() === '') {
    t.setRangeText('', ls, pos, 'end');
  } else {
    var mark = m[2] ? (+m[2] + 1) + m[3] : m[4];
    t.setRangeText('\n' + m[1] + mark + ' ', pos, pos, 'end');
  }
  t.dispatchEvent(new Event('input', { bubbles: true }));
}
if (typeof document !== 'undefined' && !self.__listAuto) { self.__listAuto = true; document.addEventListener('keydown', listAutoKey); }

// ── מספר הגרסה — בתחתית מסך ההגדרות, אחיד בכל האפליקציות ──
// הגרסה — של ה-APK (android.versionName), ובסוגריים מספר העדכון של האתר — מספר המטמון של ה-service worker (CACHE_NAME)
var _appBuild = '';
function _appBuildLoad() {
  try {
    if (!self.caches || !self.APP) return;
    var re = new RegExp('^' + self.APP.id.replace(/[-]/g, '\\-') + '-v(\\d+)$');
    caches.keys().then(function (ks) {
      var n = 0;
      ks.forEach(function (k) { var m = re.exec(k); if (m && +m[1] > n) n = +m[1]; });
      if (!n) return;
      _appBuild = String(n);
      document.querySelectorAll('.app-ver-b').forEach(function (e) { e.textContent = ' (' + _appBuild + ')'; });
    }, function () {});
  } catch (e) { /* */ }
}
function appVersionHTML() {
  var a = self.APP || {}, v = (a.android || {}).versionName || '';
  if (!_appBuild) _appBuildLoad();
  // המספרים — בבידוד משמאל לימין, כדי שהסוגריים לא יתהפכו בשורה העברית
  return '<p class="app-ver">' + esc(a.name || '') + ' · גרסה <bdi dir="ltr">' + esc(v) +
    '<span class="app-ver-b">' + (_appBuild ? ' (' + _appBuild + ')' : '') + '</span></bdi></p>';
}

// האות בעיגול — במרכז לפי הגליף עצמו: מידות השורה (ascent · descent) שונות בין גופנים ומחשבים, וכל מרכוז ב-CSS נשען עליהן.
// כאן נמדדים קצות האות בפועל (measureText), והאות מוזזת כך שמרכזה במרכז העיגול.
var _lcCtx = null;
function centerLetters() {
  var run = function () {
    document.querySelectorAll('.lc').forEach(function (b) {
      if ((b.textContent || '').length !== 1) return;
      var cs = getComputedStyle(b), fs = parseFloat(cs.fontSize) || 16;
      _lcCtx = _lcCtx || document.createElement('canvas').getContext('2d');
      _lcCtx.font = cs.fontWeight + ' ' + fs + 'px ' + cs.fontFamily;
      var m = _lcCtx.measureText(b.textContent || '');
      if (!m.fontBoundingBoxAscent) return;
      var base = (fs - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent;
      var mid = base - (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
      b.style.top = (fs / 2 - mid).toFixed(2) + 'px';
    });
  };
  run();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(run);
}

export { appVersionHTML, actRun, actWire, alertClose, alertHide, alertShow, amtFmt, amtSet, amtSync, ask, busy, cardWinHTML, centerLetters, closeAsk, closeModal, comboDef, comboFocus, fadeOut,
         comboHTML, comboInput, comboMake, comboMore, comboPick, comboSet, comboValue, dragCancel,
         dragDef, dragDown, goTake, dragMove, dragOrder, dragUp, esc, ksKey, lookupDragApply, lookupList,
         lookupSeed, lsToast, PAY_METHODS, payExtra, payMethodsHTML, methodGridHTML, methodIcon, methodPick, modalDismiss, openModal, pullRender,
         receiptHTML, scrollKeep, scrollPut, shellBare, swApply, swHideUpdate, swShowUpdate, toast, uiHold, uiNoDialog };

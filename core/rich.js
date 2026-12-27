// core/rich.js — טקסט חופשי עם הדגשה וקו תחתון: שדה עורך, קריאה ותצוגה, אחד לכל האפליקציות
// השדה — contenteditable; Ctrl+B ו-Ctrl+U של הדפדפן. הערך שנשמר — טקסט פשוט כשאין עיצוב,
// ו-HTML מצומצם (b · u · br) כשיש; כך שדה שלא עוצב נשאר כמות שהוא, לייצוא, להתראות ולמחבר.
// עצמאי — בלי ייבוא מהליבה, כדי שגם דף ציבורי (dapim) יטען אותו לבדו.
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

var RICH_RE = /<(b|u|br)\b[^>]*>/i;

function isRich(v) { return RICH_RE.test(String(v || '')); }

// מה שמותר לעבור: טקסט, b/strong ⟵ b, u ⟵ u, שורה חדשה; כל השאר — התוכן בלבד.
function clean(node, out) {
  node.childNodes.forEach(function (c) {
    if (c.nodeType === 3) { out.push(esc(c.nodeValue).replace(/\n/g, '<br>')); return; }
    if (c.nodeType !== 1) return;
    var t = c.tagName;
    if (t === 'SCRIPT' || t === 'STYLE') return;
    if (t === 'BR') { out.push('<br>'); return; }
    var block = t === 'DIV' || t === 'P' || t === 'LI';
    if (block && out.length && out[out.length - 1] !== '<br>') out.push('<br>');
    var w = t === 'B' || t === 'STRONG' ? 'b' : t === 'U' ? 'u' : '';
    if (!w && c.style) w = /^(bold|[6-9]00)$/.test(c.style.fontWeight) ? 'b' : /underline/.test(c.style.textDecoration) ? 'u' : '';
    if (w) out.push('<' + w + '>');
    clean(c, out);
    if (w) out.push('</' + w + '>');
  });
  return out;
}

// הערך השמור ⟵ HTML בטוח לתצוגה: טקסט פשוט — מוסתר ושורותיו ל-<br>; HTML — דרך הסינון.
function richShow(v) {
  v = String(v == null ? '' : v);
  if (!isRich(v)) return esc(v).replace(/\n/g, '<br>');
  // הפענוח — במסמך נפרד ודומם: ב-innerHTML של הדף גם אלמנט מנותק מריץ onerror, והסינון היה מגיע אחרי שהקוד רץ
  return clean(new DOMParser().parseFromString(v, 'text/html').body, []).join('');
}

// השדה. id · הערך השמור · opts: cls (מחלקות נוספות) · ph (טקסט ממלא) · label · attrs (מאפיינים נוספים כמחרוזת) · ro (לקריאה בלבד)
// · bar:false — בלי B ו-U שמעל השדה, כשהמסך נותן להם מקום משלו (כפתור עם data-rich-cmd ו-data-rich-for של השדה).
// מעל השדה, בפינה, כשהוא בפוקוס — B ו-U: לטלפון, שאין בו מקלדת לקיצורים, ולמי שמעדיף ללחוץ.
var BAR = '<span class="rich-bar" aria-hidden="true">' +
  '<button type="button" tabindex="-1" class="rich-cmd" data-rich-cmd="bold" title="הדגשה (Ctrl+B)"><b>B</b></button>' +
  '<button type="button" tabindex="-1" class="rich-cmd" data-rich-cmd="underline" title="קו תחתון (Ctrl+U)"><u>U</u></button></span>';
function richHTML(id, v, opts) {
  opts = opts || {};
  return '<div class="rich-box">' + (opts.ro || opts.bar === false ? '' : BAR) + '<div class="rich' + (opts.cls ? ' ' + opts.cls : '') + '"' + (id ? ' id="' + esc(id) + '"' : '') +
    ' contenteditable="' + (opts.ro ? 'false" aria-readonly="true' : 'true') + '" role="textbox" aria-multiline="true" data-rich' +
    (opts.ph ? ' data-ph="' + esc(opts.ph) + '"' : '') + (opts.label ? ' aria-label="' + esc(opts.label) + '"' : '') +
    (opts.attrs ? ' ' + opts.attrs : '') + '>' + richShow(v) + '</div></div>';
}

// השדה ⟵ הערך לשמירה: בלי עיצוב — טקסט פשוט, שורה לכל שורה; עם עיצוב — b · u · br בלבד.
function richRead(el) {
  if (typeof el === 'string') el = document.getElementById(el);
  if (!el) return '';
  var h = clean(el, []).join('').replace(/(<br>)+$/, '').replace(/<(b|u)><\/\1>/g, '');
  if (isRich(h.replace(/<br>/g, ''))) return h;
  var d = document.createElement('div');
  d.innerHTML = h.replace(/<br>/g, '\n');
  return d.textContent;
}

// טקסט שמוצג בלי עיצוב — בתג, בתקציר, בהתראה: ה-HTML לטקסט.
function richPlain(v) {
  v = String(v == null ? '' : v);
  if (!isRich(v)) return v;
  var d = document.createElement('div');
  d.innerHTML = richShow(v).replace(/<br>/g, '\n');
  return d.textContent;
}

// הכפתור של מה שחל במקום הסמן — מסומן
function richBarState() {
  var el = document.activeElement;
  if (!el || !el.hasAttribute || !el.hasAttribute('data-rich')) return;
  var bs = Array.prototype.slice.call(el.parentNode.querySelectorAll('.rich-cmd'));
  if (el.id) bs = bs.concat(Array.prototype.slice.call(document.querySelectorAll('[data-rich-for="' + el.id + '"]')));
  bs.forEach(function (b) {
    b.classList.toggle('on', document.queryCommandState(b.getAttribute('data-rich-cmd')));
  });
}

// Enter — שורה חדשה, ובשורה שנפתחת ב«1. » (או «1) », «- », «• ») — הבאה במספר הבא, כמו ב-textarea (listAutoKey שבליבה);
// Enter בשורה שיש בה רק המספר — מסיים את הרשימה ומוחק אותו.
var LIST_RE = /^(\s*)(?:(\d+)([.)])|([-•]))\s+(.*)$/;
function richEnter(el) {
  var sel = window.getSelection(), line = '';
  if (sel.rangeCount && sel.isCollapsed) {
    var r = document.createRange();
    r.setStart(el, 0);
    r.setEnd(sel.anchorNode, sel.anchorOffset);
    var d = document.createElement('div');
    d.appendChild(r.cloneContents());
    d.querySelectorAll('br').forEach(function (b) { b.replaceWith('\n'); });
    line = d.textContent.split('\n').pop();
  }
  var m = LIST_RE.exec(line);
  if (m && !m[5].trim()) {
    for (var i = 0; i < line.length; i++) sel.modify('extend', 'backward', 'character');
    document.execCommand('delete');
    return;
  }
  document.execCommand('insertLineBreak');
  if (m) document.execCommand('insertText', false, m[1] + (m[2] ? (+m[2] + 1) + m[3] : m[4]) + ' ');
}

// הדבקה — טקסט בלבד, בלי העיצוב של המקור; ו-Enter — שורה חדשה, בלי div של הדפדפן.
function richWire(root) {
  // הכפתורים אינם לוקחים את הפוקוס — הבחירה שבשדה נשארת, והפקודה חלה עליה
  root.addEventListener('pointerdown', function (e) { if (e.target.closest && e.target.closest('.rich-cmd')) e.preventDefault(); });
  root.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.rich-cmd');
    if (!b) return;
    var el = b.dataset.richFor ? document.getElementById(b.dataset.richFor) : b.parentNode.parentNode.querySelector('[data-rich]');
    if (!el) return;
    if (document.activeElement !== el) el.focus();
    document.execCommand(b.getAttribute('data-rich-cmd'));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    richBarState();
  });
  root.addEventListener('selectionchange', richBarState);
  root.addEventListener('paste', function (e) {
    var el = e.target.closest && e.target.closest('[data-rich]');
    if (!el) return;
    e.preventDefault();
    var t = (e.clipboardData || window.clipboardData).getData('text/plain');
    document.execCommand('insertText', false, t);
  });
  root.addEventListener('keydown', function (e) {
    var el = e.target.closest && e.target.closest('[data-rich]');
    if (!el) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) { e.preventDefault(); richEnter(el); }
    var k = (e.ctrlKey || e.metaKey) && !e.altKey ? e.code : '';
    if (k === 'KeyB' || k === 'KeyU') { e.preventDefault(); document.execCommand(k === 'KeyB' ? 'bold' : 'underline'); el.dispatchEvent(new Event('input', { bubbles: true })); richBarState(); }
  });
}
richWire(document);

// השדה מתנהג כמו textarea: value קורא את הערך לשמירה וכותב ערך שמור, ויציאה ממנו אחרי שינוי — change.
// כך כל מקום שקורא .value או מאזין ל-change — כמו שהוא. ל-div אין value משלו, ורק שדה data-rich מקבל אותו.
Object.defineProperty(HTMLDivElement.prototype, 'value', {
  configurable: true,
  get: function () { return this.hasAttribute('data-rich') ? richRead(this) : undefined; },
  set: function (v) { if (this.hasAttribute('data-rich')) this.innerHTML = richShow(v); }
});
var _was = new WeakMap();
document.addEventListener('focusin', function (e) { var el = e.target; if (el && el.hasAttribute && el.hasAttribute('data-rich')) _was.set(el, el.innerHTML); });
document.addEventListener('focusout', function (e) {
  var el = e.target;
  if (!el || !el.hasAttribute || !el.hasAttribute('data-rich') || _was.get(el) === el.innerHTML) return;
  el.dispatchEvent(new Event('change', { bubbles: true }));
});

export { isRich, richHTML, richPlain, richRead, richShow };

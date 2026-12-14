// app/screens/notes.js — פתקים: לוח פתקים בצבעים, בסדר שנגרר
import { richHTML, richRead, richShow } from '../../core/rich.js';
import { pendTag } from '../../core/sync.js';
import { dragDef, dragOrder, esc } from '../../core/ui.js';
import { NOTE_COLORS } from '../constants.js';
import { state } from '../state.js';
import { icon } from '../icons.js';
import { $, emptyBox, gSortNotes, insert, nextSort, pendRowKey, update, val } from '../domain.js';

function viewNotes() {
  var list = gSortNotes(state.notes);
  var h = '<section class="card"><h2>פתקים<span class="cnt">' + list.length + '</span></h2>';
  if (!list.length) return h + emptyBox('notes', 'אין עדיין פתקים') + '</section>';
  h += '<div class="notes">' + list.map(function (n) {
    return '<article class="note-card nc-' + esc(n.color || NOTE_COLORS[0]) + '" data-drag="note" data-id="' + esc(n.client_id) + '">' +
      '<span class="grip" data-grip aria-hidden="true">⣿</span>' +
      '<button class="note-open" data-act="note-edit" data-id="' + esc(n.client_id) + '">' +
        '<b>' + esc(n.title || 'ללא כותרת') + pendTag(pendRowKey('gr_notes', n.client_id)) + '</b>' +
        '<span class="note-body">' + richShow(n.body) + '</span></button>' +
    '</article>';
  }).join('') + '</div>';
  return h + '</section>';
}

// הסדר נכתב לכל הפתקים מה-DOM הסופי — שני פתקים באותו sort הם סדר שאיש לא הכריע.
dragDef('note', function (list) {
  var ids = dragOrder(list, 'note', 'data-id');
  ids.forEach(function (id, i) {
    var n = null;
    for (var j = 0; j < state.notes.length; j++) if (state.notes[j].client_id === id) n = state.notes[j];
    if (n && +n.sort !== i + 1) update('gr_notes', id, { sort: i + 1 });
  });
});

// הפתק נפתח על כל המסך, בצבע שלו — כמו בגוגל קיפ: כותרת, טקסט חופשי וצבע. הסגירה שומרת אם משהו השתנה;
// פתק חדש ריק אינו נשמר. כותרת אינה חובה — פתק בלי כותרת מוצג «ללא כותרת».
var _nf = null;
function formNote(n) {
  closeNoteFull(false);
  var cur = n ? n.color || NOTE_COLORS[0] : NOTE_COLORS[0];
  _nf = { id: n ? n.client_id : null, title: n ? n.title || '' : '', body: n ? n.body || '' : '', color: cur };
  var el = document.createElement('div');
  el.id = 'note-full';
  el.className = 'note-full nc-' + cur;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', n ? 'עריכת פתק' : 'פתק חדש');
  // כמו בגוגל קיפ: הכותרת והטקסט, ובתחתית סרגל אחד — עיצוב (B · U) · צבע · מחיקה · «סגירה»; לחיצה על עיצוב או צבע פותחת את השורה שלו מעל הסרגל
  el.innerHTML = '<div class="nf-in">' +
    '<input class="nf-title" id="n-title" placeholder="כותרת" aria-label="כותרת" value="' + esc(_nf.title) + '">' +
    richHTML('n-body', _nf.body, { cls: 'nf-body', ph: 'פתק…', label: 'טקסט', bar: false }) +
    '<div class="nf-foot">' +
      '<div class="nf-pop" data-pop="fmt" hidden>' +
        '<button type="button" tabindex="-1" class="rich-cmd nf-fmt" data-rich-cmd="bold" data-rich-for="n-body" title="הדגשה (Ctrl+B)"><b>B</b></button>' +
        '<button type="button" tabindex="-1" class="rich-cmd nf-fmt" data-rich-cmd="underline" data-rich-for="n-body" title="קו תחתון (Ctrl+U)"><u>U</u></button></div>' +
      '<div class="nf-pop swatches nf-colors" data-pop="pal" role="radiogroup" aria-label="צבע" hidden>' + NOTE_COLORS.map(function (c) {
        return '<label class="sw nc-' + c + '"><input type="radio" name="n-color" data-chg="note-color" value="' + c + '"' + (c === cur ? ' checked' : '') + ' aria-label="' + c + '"></label>';
      }).join('') + '</div>' +
      '<div class="nf-tools">' +
        '<button type="button" class="nf-ic" data-nf-pop="fmt" aria-label="עיצוב טקסט" title="עיצוב טקסט">' + icon('textfmt') + '</button>' +
        '<button type="button" class="nf-ic" data-nf-pop="pal" aria-label="צבע" title="צבע">' + icon('palette') + '</button>' +
        (n ? '<button type="button" class="nf-ic nf-del" data-act="note-del" data-id="' + esc(n.client_id) + '" aria-label="מחיקה" title="מחיקה">' + icon('trash') + '</button>' : '') +
        '<span class="nf-grow"></span>' +
        '<button type="button" class="nf-close" data-act="note-close">סגירה</button>' +
      '</div></div>' +
  '</div>';
  // עיצוב וצבע — כל לחיצה פותחת את השורה שלה וסוגרת את האחרת; לחיצה שנייה סוגרת. הלחיצה אינה לוקחת את הפוקוס מהטקסט.
  el.addEventListener('pointerdown', function (e) { if (e.target.closest('[data-nf-pop]')) e.preventDefault(); });
  el.addEventListener('click', function (e) {
    var b = e.target.closest('[data-nf-pop]');
    if (!b) return;
    var k = b.getAttribute('data-nf-pop');
    el.querySelectorAll('.nf-pop').forEach(function (p) { p.hidden = p.getAttribute('data-pop') !== k || !p.hidden; });
    el.querySelectorAll('[data-nf-pop]').forEach(function (x) { x.classList.toggle('on', !el.querySelector('.nf-pop[data-pop="' + x.getAttribute('data-nf-pop') + '"]').hidden); });
  });
  document.body.appendChild(el);
  document.body.classList.add('locked');
  // «חזור» (של הטלפון ושל הדפדפן) — סוגר את הפתק ושומר, וחוזר ללוח הרשומות
  history.pushState({ nf: 1 }, '');
  var f = n ? $('#n-body') : $('#n-title');
  if (f) f.focus();
}

function noteColorPick(v) {
  var el = document.getElementById('note-full');
  if (el) el.className = 'note-full nc-' + v;
}

// save=false — סגירה בלי כתיבה (אחרי מחיקה, או לפני פתיחת פתק אחר).
function closeNoteFull(save) {
  var el = document.getElementById('note-full'), nf = _nf, row = null;
  if (el && nf && save) {
    var c = $('input[name="n-color"]:checked');
    row = { title: val('n-title'), body: richRead('n-body'), color: c ? c.value : nf.color };
  }
  if (el) el.remove();
  if (el && history.state && history.state.nf) history.back();
  _nf = null;
  document.body.classList.remove('locked');
  if (!row) return;
  if (nf.id) {
    if (row.title === nf.title && row.body === nf.body && row.color === nf.color) return;
    return update('gr_notes', nf.id, row);
  }
  if (!row.title && !row.body.trim()) return;
  return insert('gr_notes', Object.assign(row, { sort: nextSort(state.notes) }));
}

// «חזור» כשהפתק פתוח — כמו ✕: סוגר ושומר. הרשומה שבהיסטוריה כבר ירדה, ולכן הסגירה אינה חוזרת אחורה פעם נוספת.
window.addEventListener('popstate', function () {
  if (document.getElementById('note-full')) document.dispatchEvent(new CustomEvent('note-close'));
});

// Escape סוגר ושומר, כמו ✕ — רק כשאין חלון אישור פתוח מעליו.
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Escape' || !document.getElementById('note-full')) return;
  var a = document.getElementById('ask');
  if (a && a.classList.contains('open')) return;
  e.preventDefault();
  document.dispatchEvent(new CustomEvent('note-close'));
});

export { closeNoteFull, formNote, noteColorPick, viewNotes };

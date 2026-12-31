// app/screens/cards.js — כרטיסים ותשלומים: הרשימה, הכרטיס הפתוח, ההתחייבויות והתשלומים
import { richHTML, richShow } from '../../core/rich.js';
import { MSG_SAVED_LOCAL, dayToday, readNum } from '../../core/util.js';
import { newClientId, pendTag, runSave } from '../../core/sync.js';
import { amtSet, ask, cardWinHTML, comboDef, comboHTML, esc, methodPick as coreMethodPick, openModal, receiptHTML, toast } from '../../core/ui.js';
import { MSG_DELETE_ACT, MSG_DEL_PAY, MSG_DELETED, MSG_NO_PHONE, MSG_PHONE_IL, MSG_PHONE_NUM, MSG_PHONE_PRE } from '../constants.js';
import { LK_AFFIL, LK_AMBASSADOR, LK_PTYPE, LK_SECTION, METHOD_SO, isSoMethod, MSG_AMOUNT_POSITIVE, MSG_PICK_AMB, MSG_PICK_SEC,
         MSG_PLEDGE_NO_AMB, MSG_NEED_NAME, MSG_PICK_DATE, MSG_PICK_TYPE,
         TTL_DONOR_EDIT, TTL_DONOR_NEW, TTL_PLEDGE_EDIT, TTL_PLEDGE_NEW } from '../constants.js';
import { state } from '../state.js';
import { icon, sectionIcon } from '../icons.js';
import { contactBandHTML } from '../band.js';
import { bar } from '../../core/chart.js';
import { snapShare } from '../../core/snap.js';
import { STEP_ERR, stepsBad, stepsDay, stepsDress, stepsEdit, stepsFaces, stepsField, stepsFill, stepsName, stepsNote, stepsOpen, stepsSelect, stepsSug, stepsWhen, stepsWin } from '../../core/steps.js';
import { GREG_SHORT, datePairHTML, dpSet, hebFull } from '../../core/datepair.js';
import { shiftMonth, payIcon, payGridHTML, phoneDigits, phoneIntl, phoneJoin, phoneSplit, phoneTel, phoneWa } from '../domain.js';
import { $, checked, collectedForPledge, dmyDate, donorById, donorLeft, donorMatches, donorPaid,
         donorTotal, emptyBox, emptyHint, gSortPledges, gSortTxns, ils, initials, insert, leftForPledge,
         lookupLabels, monthAmount, nullable, pendRowKey, pledgeById, pledgeStatus, pledgesOfDonor, selectHTML,
         donorNextDate, dateById, datesByMonth, dateOthers, dateUnlink, gSortDonors, softDelete, monthKeyOf, monthLabel, statusClass, clearedTag, isSo, soMonths, soPaidMonths, txnMuted, txnPaid, txnSoLabel, txnWhen, txnsOfDonor, txnsOfPledge, update, val } from '../domain.js';

// ── הרשימה ──
// אריחים — שלושה בשורה במסך רחב, אחד בטלפון. הכרטיס הפתוח — בחלון משלו מעל הרשימה (cardWinHTML);
// כרטיס אחד פתוח בכל פעם.
// כרטיס כללי (`is_general`) — מגבית, פרויקט או «תורמים לא מזוהים» — תמיד בנפרד, בתחתית הרשימה.
// במיון לפי שגריר — כותרת לכל שגריר.
// הרשימה — מעליה «כרטיסים» ומספר הכרטיסים שבסינון, כמו «הלוואות» במסך ההלוואות; והאריחים בכרטיס מתחתיה
function cardRowsHTML() {
  var list = donorMatches(state.cards.q, state.cards.aff, state.cards.sort, state.cards.pf);
  return '<div class="ln-list-h"><h2>כרטיסים<span class="cnt">' + list.length + '</span></h2></div>' +
    '<section class="card">' + cardTilesHTML(list) + '</section>';
}
function cardTilesHTML(list) {
  var c = state.cards;
  if (c.open && !list.some(function (d) { return d.client_id === c.open; })) c.open = null;
  if (!list.length) return emptyBox('cards', state.donors.length ? 'אין כרטיס התואם את החיפוש או הסינון' : 'אין עדיין כרטיסים');
  var people = list.filter(function (d) { return !d.is_general; }), general = list.filter(function (d) { return d.is_general; });
  // קבוצה — רשת משלה, כדי שהאריחים לא יעברו בין כותרות בזמן שהכרטיס הפתוח נפרש.
  var groups = [];
  people.forEach(function (d) {
    var t = c.sort === 'amb' ? (d.ambassador || 'ללא שגריר') : c.sort === 'date' ? ((donorNextDate(d) || {}).month || '') : '';
    if (!groups.length || groups[groups.length - 1].title !== t) groups.push({ title: t, items: [] });
    groups[groups.length - 1].items.push(d);
  });
  if (general.length) groups.push({ title: 'כרטיסים כלליים', items: general, cls: ' general' });
  return groups.map(function (g) {
    return (g.title ? '<div class="list-sub' + (g.cls || '') + '">' + esc(g.title) + '</div>' : '') +
      '<div class="ctiles">' + g.items.map(cardTileHTML).join('') + '</div>';
  }).join('') + cardWin();
}

// החלון של הכרטיס הפתוח — רכיב הליבה (cardWinHTML): הרקע, ✕ ו-Escape סוגרים ב-card-close.
function cardWin() {
  var d = state.cards.open && donorById(state.cards.open);
  return d ? cardWinHTML({ label: d.name, close: 'card-close', body: cardOpenHTML(d) }) : '';
}

// גוון הסמל לפי השגריר — אותו שגריר, אותו גוון, בכל הרשימה.
var AV_TONES = 5;
function avTone(s) {
  var h = 0, t = String(s || '');
  for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) % 997;
  return t ? 'tone-' + (h % AV_TONES) : 'tone-none';
}

// במיון לפי תאריכים — התאריך הקרוב באריח: הסוג והיום העברי, ו«היום» · «מחר» כשהוא קרוב
function ctDateHTML(d) {
  var n = donorNextDate(d);
  if (!n) return '';
  var t = dayToday(), when = n.iso === t ? 'היום' : n.iso === dayToday(1) ? 'מחר' : '';
  return '<span class="ct-date' + (when ? ' soon' : '') + '">' + icon('calendar') + '<span>' + esc(n.label) + ' · ' + esc(n.heb) + '</span>' +
    (when ? '<b>' + when + '</b>' : '') + '</span>';
}
function cardTileHTML(d) {
  var c = state.cards, open = d.client_id === c.open;
  var left = donorLeft(d.client_id), total = donorTotal(d.client_id), paid = Math.max(0, total - left);
  var pct = total > 0 ? Math.round(paid / total * 1000) / 10 : 0;
  var tile = '<button class="ctile' + (d.is_general ? ' general' : '') + (d.starred ? ' star' : '') + (open ? ' open' : '') + '"' +
      ' data-act="card-toggle" data-id="' + esc(d.client_id) + '" aria-expanded="' + open + '">' +
    '<span class="ct-hd"><span class="ct-av ' + (d.is_general ? 'tone-gen' : avTone(d.ambassador)) + '"><b class="lc">' + esc(initials(d.name)) + '</b></span>' +
      '<span class="ct-name"><b>' + (d.starred ? '<span class="star-ic" aria-label="מסומן">' + icon('star') + '</span> ' : '') + esc(d.name) +
        pendTag(pendRowKey('gr_donors', d.client_id)) + '</b>' +
        '<small>' + esc(d.ambassador || d.role || '—') + '</small></span></span>' +
    (c.sort === 'date' ? ctDateHTML(d) : '') +
    '<span class="ct-amt"><small>' + (left > 0 ? 'יתרה' : total > 0 ? 'שולם במלואו' : 'אין התחייבות') + '</small>' +
      '<b>' + (total > 0 ? ils(left) : '—') + '</b></span>' +
    (total > 0 ? bar(pct) +
      '<span class="ct-ft"><span>נגבה ' + ils(paid) + ' מתוך ' + ils(total) + '</span>' +
        '<span>' + pledgesOfDonor(d.client_id).length + ' התחייבויות</span></span>' : '') +
  '</button>';
  return tile;
}

// סינון לפי ההתחייבויות — בורר אחד בשתי רמות: סעיף או סוג. ערך שכבר נרשם ואינו ברשימה נשאר.
function pledgeFilterHTML(v) {
  function grp(label, short, pre, list, field) {
    var opts = list.slice();
    state.pledges.forEach(function (p) { if (p[field] && opts.indexOf(p[field]) < 0) opts.push(p[field]); });
    return '<optgroup label="' + esc(label) + '">' + opts.map(function (o) {
      return '<option value="' + esc(pre + o) + '"' + (pre + o === v ? ' selected' : '') + '>' + esc(short + ' · ' + o) + '</option>';
    }).join('') + '</optgroup>';
  }
  return '<select class="inp" id="cards-pf" aria-label="סינון לפי קטגוריה או סוג" data-chg="cards-pf">' +
    '<option value="">קטגוריה או סוג</option>' +
    grp('קטגוריות', 'קטגוריה', 's:', lookupLabels(LK_SECTION), 'section') +
    grp('סוגי התחייבויות', 'סוג', 't:', lookupLabels(LK_PTYPE), 'pledge_type') + '</select>';
}

// ── סיכום הכרטיסים — עיגולים כמו במסך ההלוואות: התחייבו · נגבה · נותר לגבות · תשלומים · VIP (בכוכב), בכל הכרטיסים ──
function cKShort(v) { var a = Math.abs(v); return a >= 1e6 ? (Math.round(v / 1e5) / 10) + 'M' : a >= 1000 ? Math.round(v / 1000) + 'K' : String(Math.round(v)); }
function cardsSumHTML() {
  var ds = state.donors, tot = 0, paid = 0, left = 0, vip = 0;
  ds.forEach(function (d) {
    tot += donorTotal(d.client_id); paid += donorPaid(d.client_id); left += donorLeft(d.client_id);
    if (d.starred) vip++;
  });
  var nTx = state.txns.length;
  return '<div class="ln-dots cs-dots">' + [
    { t: 'התחייבויות', v: cKShort(tot), title: ils(tot), tone: '' },
    { t: 'גבייה', v: cKShort(paid), title: ils(paid), tone: 'ok' },
    { t: 'יתרה', v: cKShort(left), title: ils(left), tone: 'bad' },
    { t: 'תשלומים', v: String(nTx), title: nTx + ' תשלומים', tone: '' },
    { t: 'VIP', v: String(vip), title: vip + ' כרטיסים בכוכב', tone: 'vip' }
  ].map(function (o) {
    return '<div class="ln-dot ' + o.tone + '" title="' + esc(o.t + ' ' + o.title) + '"><span class="ln-dot-c"><b class="nc">' + esc(o.v) + '</b></span>' +
      '<span class="ln-dot-t">' + esc(o.t) + '</span>' + '</div>';
  }).join('') + '</div>';
}

function viewCards() {
  var c = state.cards, affs = lookupLabels(LK_AFFIL);
  return '<section class="card list-tools">' +
      '<label class="search-box"><input aria-label="חיפוש כרטיס" class="inp search" id="cards-q" data-inp="cards-q" placeholder="חיפוש כרטיס" value="' + esc(c.q) + '">' +
        '<span class="search-ic">' + icon('search') + '</span></label>' +
      '<div class="tools-row">' +
        selectHTML('cards-aff', affs, c.aff, 'אפשרויות סינון', 'cards-aff') +
        pledgeFilterHTML(c.pf) +
        '<div class="seg" role="group" aria-label="מיון">' +
          [['abc', 'שם'], ['sum', 'סכום'], ['amb', 'שגריר'], ['date', 'תאריכים']].map(function (o) {
            return '<button class="' + (c.sort === o[0] ? 'on' : '') + '" data-act="cards-sort" data-v="' + o[0] + '">' + o[1] + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      cardsSumHTML() +
    '</section>' +
    '<div id="cards-list">' + cardRowsHTML() + '</div>';
}

// ── הכרטיס הפתוח ──
// פס בצבע הזהות — סמל · שם · שגריר ופרטי הקשר · התחייב · נגבה · נותר · עריכה · כוכב · ✕;
// ומתחתיו ההתחייבויות, ו«＋ תשלום» ו«＋ התחייבות» לצדן. לחיצה על התחייבות פורשת את תשלומיה.
function cardOpenHTML(d) {
  var id = esc(d.client_id);
  var pl = gSortPledges(pledgesOfDonor(d.client_id));
  var chips = [d.ambassador ? 'שגריר: ' + d.ambassador : '', d.role].concat(d.affiliations || []).filter(Boolean);
  var h = '<div class="copen cw-card">' +
    // הפס — «כרטיס איש קשר» (app/band.js): לחיצה על העיגול פותחת את השגריר, התפקיד והשייכויות;
    // חיוג ו-וואטסאפ — המספר עצמו בטופס הכרטיס בלבד, ובלי מספר הלחיצה אומרת שאין
    contactBandHTML({ av: '<b class="lc">' + esc(initials(d.name)) + '</b>', avAct: chips.length ? 'card-who' : '', star: { on: d.starred, id: d.client_id }, name: d.name,
      more: chips.length ? '<div class="cp-chips">' + chips.map(function (c) { return '<span>' + esc(c) + '</span>'; }).join('') + '</div>' : '',
      acts: [{ ic: 'call', l: 'חיוג', act: 'card-call', id: d.client_id }, { ic: 'whatsapp', l: 'וואטסאפ', act: 'card-wa', id: d.client_id },
             { ic: 'share', l: 'שיתוף', act: 'card-share', id: d.client_id }, { ic: 'edit', l: 'עריכה', act: 'donor-edit', id: d.client_id }],
      close: { act: 'card-close' },
      sum: donorSum(d) }) +
    '<div class="cp-bar"><h4>התחייבויות<span class="cnt">' + pl.length + '</span></h4>' +
      '<button class="btn soft sm" data-act="pay-new" data-donor="' + id + '">' + icon('plus') + 'תשלום</button>' +
      '<button class="btn sm" data-act="pledge-new" data-donor="' + id + '">' + icon('plus') + 'התחייבות</button>' +
    '</div><div class="cp-body">' +
    (pl.length ? pledgeGroupsHTML(pl) : emptyHint('אין עדיין התחייבויות. תרומה ששולמה מיד — התחייבות חדשה עם «הוספת תשלום מיידי»')) +
    '</div>' + timelineHTML(d) + '<div class="cp-pair">' + cardInfoHTML(d) + cardNoteHTML(d) + '</div>';
  return h + '</div>';
}

// ── ציר התשלומים ──
// כל תשלומי הכרטיס, מכל ההתחייבויות, לפי הזמן — החדש למעלה: כותרת לכל שנה ולכל חודש, וסכומם; הו״ק — שורה בכל חודש שנסלק,
// ועד שנסלק הראשון — בחודש שבו נרשמה; ותשלומי החודש — «קבלה» של הליבה (receiptHTML), כמו תשלומי ההתחייבות:
// התאריך בצד · ההתחייבות, ומתחתיה אייקון האמצעי ושמו · הסכום בקצה; «לפני המעבר» בסוף.
// סגור בכל פתיחת כרטיס (`cards.tlOpen`).
var HEB_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
// השורות בציר — m החודש, v מה שנספר בו
function tlRows(tx) {
  var out = [];
  tx.forEach(function (t) {
    var paid = isSo(t) ? soPaidMonths(t) : [];
    if (paid.length) paid.forEach(function (m) { out.push({ t: t, m: m, v: monthAmount(t, m) }); });
    else out.push({ t: t, m: t.txn_month || '', v: isSo(t) ? 0 : +t.amount || 0 });
  });
  return out.map(function (x, i) { return [x, i]; }).sort(function (a, b) { return a[0].m === b[0].m ? a[1] - b[1] : a[0].m < b[0].m ? 1 : -1; }).map(function (p) { return p[0]; });
}
function tlRowsHTML(rows) {
  return '<div class="rc-list pl-pays">' + receiptHTML(rows.map(function (x) {
    var t = x.t, p = pledgeById(t.pledge_client_id) || {}, own = (t.txn_month || '') === x.m;
    return { date: own ? t.txn_date || t.txn_month : x.m, dateText: own ? txnWhen(t) : monthLabel(x.m), n: x.v || t.amount,
      who: esc([p.pledge_type || '—', p.detail].filter(Boolean).join(' · ')) + pendTag(pendRowKey('gr_txns', t.client_id)),
      ico: icon(payIcon(t.method)), method: t.method || '—',
      sub: [txnSoLabel(t), t.note].filter(Boolean).map(esc).join(' · '),
      tag: clearedTag(t) + (t.not_initiated ? '<span class="rc-tag">לא בתכנית הגיוס</span>' : ''),
      muted: txnMuted(t), act: 'pay-edit', id: t.client_id };
  })) + '</div>';
}
function timelineBodyHTML(tx) {
  var rows = tlRows(tx), pre = rows.filter(function (x) { return !x.m; }), h = '', year = '', month = '';
  var total = function (k) { return ils(rows.reduce(function (s, x) { return s + (x.m.indexOf(k) === 0 && x.m ? x.v : 0); }, 0)); };
  rows.forEach(function (x) {
    if (!x.m || x.m === month) return;
    if (x.m.slice(0, 4) !== year) {
      year = x.m.slice(0, 4);
      h += '<div class="tl-year"><span>' + year + '</span><span class="tl-sum">' + total(year) + '</span></div>';
    }
    month = x.m;
    h += '<div class="tl-month"><div class="tl-mh"><span>' + HEB_MONTHS[+month.slice(5) - 1] + '</span><span class="tl-sum">' + total(month) + '</span></div>' +
      tlRowsHTML(rows.filter(function (y) { return y.m === month; })) + '</div>';
  });
  if (pre.length) h += '<div class="tl-year muted"><span>לפני המעבר לאפליקציה</span><span class="tl-sum">' +
    ils(pre.reduce(function (s, x) { return s + x.v; }, 0)) + '</span></div><div class="tl-month">' + tlRowsHTML(pre) + '</div>';
  return h;
}
function timelineHTML(d) {
  var tx = gSortTxns(txnsOfDonor(d.client_id));
  if (!tx.length) return '';
  var on = !!state.cards.tlOpen;
  return '<button class="tl-toggle" data-act="card-tl" aria-expanded="' + on + '">ציר תשלומים<span class="cnt">' + tx.length + '</span>' +
    '<span class="chev">' + icon(on ? 'up' : 'down') + '</span></button>' +
    (on ? '<div class="tl">' + timelineBodyHTML(tx) + '</div>' : '');
}

// ── ההערה — מתחת לציר התשלומים, לקריאה ולעריכה במקום; נשמרת ביציאה מהשדה (`cardNoteSave`) ──
// ── הפרטים — לצד ההערות, במסגרת מקבילה: טלפון · תפקיד · שגריר · יום הולדת · תאריכים נוספים · שייכויות; העריכה — בטופס הכרטיס ──
function phoneShow(ph) { var x = phoneSplit(ph); return phoneIntl(x) ? '+' + x.pre + ' ' + x.num : x.pre + '-' + x.num; }
function cardInfoHTML(d) {
  var rows = [];
  if (d.phone && phoneDigits(d.phone)) rows.push(['טלפון', '<a href="' + esc(phoneTel(d.phone)) + '" dir="ltr">' + esc(phoneShow(d.phone)) + '</a>']);
  if (d.role) rows.push(['תפקיד', esc(d.role)]);
  if (d.ambassador) rows.push(['שגריר', esc(d.ambassador)]);
  if (d.birth_date) rows.push(['יום הולדת', esc(hebFull(d.birth_date)) + ' <small>' + esc(dmyDate(d.birth_date)) + '</small>']);
  datesByMonth(d.client_id).forEach(function (x) {
    var others = dateOthers(x, d.client_id);
    rows.push([dateKindLabel(x.kind) + (x.label ? ' — ' + x.label : ''), esc(hebFull(x.ddate)) + ' <small>' + esc(dmyDate(x.ddate)) + '</small>' +
      (x.show && x.show !== x.label ? '<br><small>מוצג במסך: ' + esc(x.show) + '</small>' : '') +
      // תאריך של כמה כרטיסים — לחיצה על השם עוברת לכרטיס שלו
      (others.length ? '<div class="dx-with">משותף עם' + others.map(function (o) { return '<button class="dx-c" data-act="card-go" data-id="' + esc(o.client_id) + '">' + esc(o.name) + '</button>'; }).join('') + '</div>' : '')]);
  });
  if (Array.isArray(d.affiliations) && d.affiliations.length) rows.push(['שייכויות', d.affiliations.map(esc).join(' · ')]);
  return '<div class="cp-info"><span>פרטים</span>' + (rows.length
    ? '<dl>' + rows.map(function (x) { return '<dt>' + esc(x[0]) + '</dt><dd>' + x[1] + '</dd>'; }).join('') + '</dl>'
    : emptyHint('אין עדיין פרטים — מוסיפים ב«עריכה»')) + '</div>';
}
function cardNoteHTML(d) {
  return '<label class="cp-notes"><span>הערות</span>' + richHTML('', d.notes, { cls: 'inp', ph: 'הערות על הכרטיס…', attrs: 'data-inp="card-note" data-id="' + esc(d.client_id) + '"' }) + '</label>';
}
function cardNoteSave(el) {
  var d = donorById(el.dataset.id), v = el.value.trim();
  if (!d || v === (d.notes || '')) return null;
  return update('gr_donors', d.client_id, { notes: v || null });
}

// ── ייצוא הכרטיס ──
// כמו הכרטיס הפתוח: אותו פס («כרטיס איש קשר», בלי ✕ ובלי פעולות) ואותו סיכום · וכל ההתחייבויות, כל אחת עם תשלומיה — פרושות, בלי כפתורים.
function cardShare(id) {
  var d = donorById(id);
  if (!d) return;
  // התמונה נשלחת לתורם — בלי השגריר ובלי השייכויות, שהם פנימיים.
  var chips = [d.role, d.phone].filter(Boolean);
  var pl = gSortPledges(pledgesOfDonor(d.client_id));
  var h = contactBandHTML({ av: '<b class="lc">' + esc(initials(d.name)) + '</b>', name: d.name,
      sub: chips.map(function (c) { return '<span>' + esc(c) + '</span>'; }).join('') + (d.notes ? '<em class="cb-note">' + richShow(d.notes) + '</em>' : ''),
      sum: donorSum(d, true) }) +
    '<div class="cp-bar"><h4>התחייבויות<span class="cnt">' + pl.length + '</span></h4></div>' +
    '<div class="cp-body">' + pledgeGroupsHTML(pl, true) + '</div>';
  snapShare('<div class="copen snap-card">' + h + '</div>', 'כרטיס ' + d.name);
}
// הסיכום שבפס — אחד לכרטיס ולתמונה; בתמונה, שנשלחת לתורם — «נתרם», והיתרה בשחור מודגש ולא באדום
function donorSum(d, img) {
  var left = donorLeft(d.client_id);
  return [['התחייבויות', ils(donorTotal(d.client_id))], [img ? 'נתרם' : 'גבייה', ils(donorPaid(d.client_id))],
          ['יתרה', ils(left), 'left' + (left > 0 ? (img ? ' plain' : ' bad') : ' ok')]];
}

// ההתחייבויות בשני חלקים — הפתוחות למעלה, ומתחת לכותרת «הסתיימו» אלה שנגבו במלואן («בוצע»); כך גם בתמונה.
function pledgeGroupsHTML(pl, img) {
  var open = pl.filter(function (p) { return pledgeStatus(p) !== 'בוצע'; }), done = pl.filter(function (p) { return pledgeStatus(p) === 'בוצע'; });
  var rows = function (list) { return list.map(function (p) { return pledgeRowHTML(p, img); }).join(''); };
  return (open.length ? rows(open) : (done.length ? emptyHint('אין התחייבויות פתוחות') : '')) +
    (done.length ? '<div class="pl-sub">הסתיימו<span class="cnt">' + done.length + '</span></div>' + rows(done) : '');
}

// תשלומי ההתחייבות — «קבלה» של הליבה (receiptHTML), כמו תשלומי החודש בדשבורד: התאריך בצד · האמצעי, ומתחתיו ההערה והתגיות ·
// והסכום בקצה (בהו״ק — מה שנסלק ממנה), ואייקון האמצעי לפני שמו; שטרם נסלק — תגית והסכום אפור. בתמונה — בלי לחיצה.
function paysHTML(tx, img) {
  return '<div class="rc-list pl-pays">' + receiptHTML(tx.map(function (t) {
    var tags = clearedTag(t) + (t.not_initiated ? '<span class="rc-tag">לא בתכנית הגיוס</span>' : '');
    return { date: t.txn_date || t.txn_month, dateText: txnWhen(t), n: txnPaid(t) || t.amount,
      who: icon(payIcon(t.method)) + esc(t.method || '—') + pendTag(pendRowKey('gr_txns', t.client_id)),
      sub: [txnSoLabel(t), t.note].filter(Boolean).map(esc).join(' · '), tag: tags, muted: txnMuted(t),
      act: img ? '' : 'pay-edit', id: t.client_id };
  })) + '</div>';
}

// התחייבות — הפירוט הוא העיקר: גדול ומודגש; מעליו הסעיף והסוג בתגיות, והסטטוס בצד השני ·
// מתחתיו פס נגבה מתוך הסכום, והנותר בולט · לחיצה פורשת את התשלומים, תחת כותרת «תשלומים».
// בתמונה, שנשלחת לתורם — «נתרם … מתוך …», והיתרה בשחור מודגש ולא באדום.
function pledgeRowHTML(p, img) {
  var st = pledgeStatus(p), id = esc(p.client_id), open = img || state.cards.plOpen === p.client_id;
  var tx = gSortTxns(txnsOfPledge(p.client_id)), amt = +p.amount || 0, got = collectedForPledge(p.client_id), left = leftForPledge(p);
  var pct = amt > 0 ? Math.min(100, Math.round(got / amt * 100)) : 0;
  var tags = [p.section, p.pledge_type].filter(Boolean);
  var r = '<div class="pl' + (open ? ' open' : '') + (st === 'בוצע' ? ' done' : '') + '">' +
    '<button class="pl-hd" data-act="pledge-toggle" data-id="' + id + '" aria-expanded="' + open + '">' +
      '<span class="pl-top">' + tags.map(function (t) { return '<span class="pl-chip">' + esc(t) + '</span>'; }).join('') +
        pendTag(pendRowKey('gr_pledges', p.client_id)) +
        '<span class="badge ' + statusClass(st) + '">' + esc(st) + '</span>' +
        (img ? '' : '<span class="pl-chev" aria-hidden="true">' + icon(open ? 'up' : 'down') + '</span>') + '</span>' +
      '<span class="pl-title">' + esc(p.detail || p.pledge_type || p.section || '—') + '</span>' +
      (amt > 0
        ? '<span class="pl-prog"><span class="btrack' + (st === 'בוצע' ? ' ok' : '') + '"><i style="--bar-w:' + pct + '%"></i></span></span>' +
          '<span class="pl-nums"><small>' + (img ? 'נתרם ' : 'נגבה ') + ils(got) + ' מתוך ' + ils(amt) + '</small>' +
            (left > 0 ? '<span class="pl-left' + (img ? ' plain' : '') + '"><small>' + (img ? 'יתרה' : 'נותר') + '</small><b>' + ils(left) + '</b></span>' : '<span class="pl-left ok"><b>שולם במלואו</b></span>') + '</span>'
        : '<span class="pl-nums"><small>ללא סכום · ' + (img ? 'נתרם ' : 'נגבה ') + ils(got) + '</small></span>') +
    '</button>';
  if (open) {
    r += '<div class="pl-body"><div class="pl-pays-h">תשלומים<span class="cnt">' + tx.length + '</span></div>' +
      (tx.length ? paysHTML(tx, img) : emptyHint('אין עדיין תשלומים להתחייבות')) +
      (img ? '' : '<div class="btnrow pl-acts"><button class="btn ghost xs" data-act="pledge-edit" data-id="' + id + '">' + icon('edit') + 'עריכת ההתחייבות</button></div>') +
    '</div>';
  }
  return r + '</div>';
}

// ── פרטי הכרטיס ──
// השייכויות — בטופס הכרטיס, ונשמרות עם השמירה. ערך שכבר נרשם ואינו ברשימה נשאר.
function affChipsHTML(d) {
  var mine = d ? d.affiliations || [] : [], all = lookupLabels(LK_AFFIL).slice();
  mine.forEach(function (a) { if (all.indexOf(a) < 0) all.push(a); });
  return '<div class="fld"><span>שייכויות</span><div class="chips">' + all.map(function (a) {
    var on = mine.indexOf(a) >= 0;
    return '<label class="chip' + (on ? ' on' : '') + '"><input type="checkbox" class="d-aff" data-chg="aff-pick" value="' + esc(a) + '"' + (on ? ' checked' : '') + '>' + esc(a) + '</label>';
  }).join('') + (all.length ? '' : '<span class="hint">אין עדיין שייכויות ברשימה — מוסיפים בהגדרות</span>') + '</div></div>';
}
function affRead() {
  return Array.prototype.map.call(document.querySelectorAll('.d-aff:checked'), function (x) { return x.value; });
}
// ── תאריכים — יום ההולדת ותאריכים נוספים (`gr_dates`: ימי הולדת של בני משפחה, יארצייט, יום נישואין, אחר); ההתראות — בעברי, מחר ובבוקר היום ──
// תאריך של כמה כרטיסים (זוג, אחים) — רשומה אחת: נרשם פעם אחת, מופיע בכולם, ושינוי בו חל בכולם. הטופס עורך עותק, והכתיבה — בשמירת הכרטיס.
var DATE_KINDS = [['family', 'יום הולדת — בן משפחה'], ['yahrzeit', 'יארצייט'], ['wed', 'יום נישואין'], ['other', 'אחר']];
function dateKindLabel(k) { for (var i = 0; i < DATE_KINDS.length; i++) if (DATE_KINDS[i][0] === k) return DATE_KINDS[i][1]; return 'אחר'; }
// _dates — התאריכים של הכרטיס שבטופס (also — הכרטיסים האחרים) · _dxAlso — הכרטיסים שבשדות ההוספה · _dxEdit — השורה שנערכת בהם · _dxOff — מה שהוסר
var _dates = [], _dxAlso = [], _dxEdit = -1, _dxOff = [], _dxOwner = '';
function dxChips(ids, rm) {
  return ids.map(function (id) {
    var d = donorById(id); if (!d) return '';
    return rm ? '<button type="button" class="dx-c" data-act="dx-also-rm" data-id="' + esc(id) + '" aria-label="הסרה — ' + esc(d.name) + '">' + esc(d.name) + icon('close') + '</button>'
              : '<span class="dx-c">' + esc(d.name) + '</span>';
  }).join('');
}
function datesListHTML() {
  if (!_dates.length) return '';
  return '<ul class="dx-list">' + _dates.map(function (x, i) {
    var b = function (act, ic, lab) { return '<button type="button" class="btn ghost sm ic" data-act="' + act + '" data-i="' + i + '" aria-label="' + lab + '" title="' + lab + '">' + icon(ic) + '</button>'; };
    return '<li' + (i === _dxEdit ? ' class="on"' : '') + '><div class="dx-t"><span class="dx-k">' + esc(dateKindLabel(x.kind)) + '</span><span class="dx-l">' + esc(x.label || '') + '</span>' +
      '<span class="dx-d">' + esc(hebFull(x.ddate)) + '</span>' + b('dx-edit', 'edit', 'עריכת התאריך') + b('dx-del', 'close', 'הסרה') + '</div>' +
      (x.show && x.show !== x.label ? '<span class="dx-s">' + icon('screen') + esc(x.show) + '</span>' : '') +
      (x.also.length ? '<span class="dx-with">משותף עם' + dxChips(x.also) + '</span>' : '') +
      // תאריך משותף — ההסרה שואלת מאיפה
      (x.off ? '<span class="dx-off"><button type="button" class="btn ghost sm" data-act="dx-off" data-i="' + i + '" data-id="me">מהכרטיס הזה בלבד</button>' +
        '<button type="button" class="btn danger sm" data-act="dx-off" data-i="' + i + '" data-id="all">מחיקה מכל הכרטיסים</button></span>' : '') + '</li>';
  }).join('') + '</ul>';
}
function datesRedraw() {
  var el = $('#dx-wrap'); if (el) el.innerHTML = datesListHTML();
  var n = $('#dx-n'); if (n) n.textContent = _dates.length;
  var a = $('#dx-also-l'); if (a) a.innerHTML = dxChips(_dxAlso, true);
  dxShowAuto();
  var b = $('#dx-add-b'); if (b) b.innerHTML = _dxEdit >= 0 ? icon('save') + 'עדכון' : icon('plus') + 'הוספה';
}
// «מופיע גם בכרטיסים» — חיפוש כרטיס, וכל בחירה נוספת לרשימה והשדה מתרוקן
comboDef('donor-dates', { max: 30, focusOpen: false,
  items: function () {
    return gSortDonors(state.donors, 'abc').filter(function (d) { return !d.is_general && d.client_id !== _dxOwner && _dxAlso.indexOf(d.client_id) < 0; })
      .map(function (d) { return { value: d.client_id, label: d.name, sub: d.phone || '', find: [d.name, d.phone || ''].join('\n') }; });
  },
  pick: function (it, root) {
    if (!it) return;
    _dxAlso.push(it.value);
    root.querySelector('[data-combo-q]').value = '';
    datesRedraw();
  } });
function datesToggle(btn) {
  var b = btn.parentNode.querySelector('.dx-body'), on = b.hidden;
  b.hidden = !on;
  btn.setAttribute('aria-expanded', on);
  btn.querySelector('.chev').innerHTML = icon(on ? 'up' : 'down');
}
function dxFill(x) {
  var k = $('#dx-kind'); if (k) k.value = dateKindLabel(x ? x.kind : DATE_KINDS[0][0]);
  [['dx-label', 'label'], ['dx-show', 'show']].forEach(function (p) { var l = $('#' + p[0]); if (l) l.value = x ? x[p[1]] || '' : ''; });
  dpSet('dx', x ? x.ddate : '');
  dxShowMode(!!(x && x.show && x.show !== x.label));
  _dxAlso = x ? x.also.slice() : [];
}
// השם לתצוגה במסך — מתמלא מהשם שבשדה «שם», וביום נישואין בלי שם — משמות הכרטיסים, והעיפרון פותח שדה לטקסט חופשי; שדה שרוקן חוזר לשם הרגיל
function dxShowMode(free) {
  var w = $('#dx-show-w'); if (!w) return;
  w.classList.toggle('free', free);
  if (!free) $('#dx-show').value = '';
  dxShowAuto();
}
function dxShowAuto() {
  var a = $('#dx-show-a'), w = $('#dx-show-w'); if (!a) return;
  var t = val('dx-label');
  if (!t && val('dx-kind') === dateKindLabel('wed')) t = [val('d-name')].concat(_dxAlso.map(function (id) { return (donorById(id) || {}).name; })).filter(Boolean).join(' ו');
  a.textContent = t;
  w.hidden = !t && !w.classList.contains('free');
}
function dxShowFree() {
  var free = !$('#dx-show-w').classList.contains('free');
  dxShowMode(free);
  if (free) { var i = $('#dx-show'); i.value = $('#dx-show-a').textContent; i.focus(); }
}
function datesAdd() {
  var iso = val('dx-date'), kl = val('dx-kind'), kind = 'other';
  // הסוג נשמר במזהה ולא בתווית — השם שבבורר יכול להשתנות
  DATE_KINDS.forEach(function (k) { if (k[1] === kl) kind = k[0]; });
  if (!iso) { toast(MSG_PICK_DATE, null, 'warn'); return false; }
  var x = { kind: kind, label: val('dx-label'), show: val('dx-show') === val('dx-label') ? '' : val('dx-show'), ddate: iso, also: _dxAlso.slice() };
  if (_dxEdit >= 0) { x.client_id = _dates[_dxEdit].client_id; _dates[_dxEdit] = x; }
  else _dates.push(x);
  _dxEdit = -1;
  dxFill(null);
  datesRedraw();
  return true;
}
function datesEdit(i) {
  _dxEdit = _dxEdit === +i ? -1 : +i;
  dxFill(_dxEdit >= 0 ? _dates[_dxEdit] : null);
  datesRedraw();
  if (_dxEdit >= 0) $('.dx-add').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function datesDel(i) {
  var x = _dates[+i];
  if (x.client_id && x.also.length) { x.off = !x.off; datesRedraw(); } else datesOff(i, 'all');
}
function datesOff(i, how) {
  var x = _dates.splice(+i, 1)[0];
  if (x.client_id) _dxOff.push({ id: x.client_id, all: how === 'all' });
  if (_dxEdit === +i) { _dxEdit = -1; dxFill(null); } else if (_dxEdit > +i) _dxEdit--;
  datesRedraw();
}
function datesAlsoRm(id) { _dxAlso = _dxAlso.filter(function (x) { return x !== id; }); datesRedraw(); }
// הכתיבה — עם שמירת הכרטיס: רק תאריך שהשתנה, וכל תאריך פעם אחת
function saveDates(id) {
  _dxOff.forEach(function (o) {
    var x = dateById(o.id);
    if (x) { if (o.all) softDelete('gr_dates', o.id); else dateUnlink(x, id); }
  });
  _dates.forEach(function (x) {
    var row = { kind: x.kind, label: nullable(x.label), show: nullable(x.show), ddate: x.ddate, donor_ids: [id].concat(x.also) };
    var cur = x.client_id && dateById(x.client_id);
    if (!cur) { insert('gr_dates', row); return; }
    var same = ['kind', 'label', 'show', 'ddate'].every(function (k) { return (cur[k] || null) === (row[k] || null); }) &&
      row.donor_ids.slice().sort().join() === (cur.donor_ids || []).slice().sort().join();
    if (!same) update('gr_dates', x.client_id, row);
  });
}

function formDonor(d) {
  var amb = lookupLabels(LK_AMBASSADOR);
  _dxOwner = d ? d.client_id : ''; _dxAlso = []; _dxEdit = -1; _dxOff = [];
  _dates = d ? datesByMonth(d.client_id).map(function (x) {
    return { client_id: x.client_id, kind: x.kind, label: x.label || '', show: x.show || '', ddate: String(x.ddate).slice(0, 10), also: dateOthers(x, d.client_id).map(function (o) { return o.client_id; }) };
  }) : [];
  openModal(d ? TTL_DONOR_EDIT : TTL_DONOR_NEW,
    '<label class="fld"><span>שם *</span><input class="inp" id="d-name" value="' + esc(d ? d.name : '') + '"></label>' +
    '<label class="fld"><span>שגריר</span>' + selectHTML('d-amb', amb, d ? d.ambassador : '', '— ללא —') + '</label>' +
    '<div class="f2 f2-tight dp-pair">' + datePairHTML('d-birth', d && d.birth_date ? d.birth_date : '', { empty: true, clear: true, start: '1980-01-01',
      labels: ['יום הולדת — לועזי', 'יום הולדת — עברי'] }) + '</div>' +
    '<div class="f2 f2-tight">' +
      phoneFieldHTML(d ? d.phone : '') +
      '<label class="fld"><span>תפקיד</span><input class="inp" id="d-role" value="' + esc(d ? d.role || '' : '') + '"></label>' +
    '</div>' +
    '<label class="fld"><span>הערות</span>' + richHTML('d-notes', d ? d.notes : '', { cls: 'inp' }) + '</label>' +
    // תאריכים נוספים — סגור בפתיחה, ולחיצה על הכותרת פותחת
    '<div class="fld dx"><button type="button" class="dx-toggle" data-act="dx-toggle" aria-expanded="false">תאריכים נוספים<span class="cnt" id="dx-n">' + _dates.length + '</span>' +
      '<span class="chev">' + icon('down') + '</span></button><div class="dx-body" hidden><div id="dx-wrap">' + datesListHTML() + '</div>' +
      '<div class="dx-add"><div class="f2">' +
        '<label class="fld"><span>סוג</span>' + selectHTML('dx-kind', DATE_KINDS.map(function (k) { return k[1]; }), DATE_KINDS[0][1], '') + '</label>' +
        '<label class="fld"><span>שם</span><input class="inp" id="dx-label" data-inp="dx-label"></label>' +
      '</div><div class="dx-show" id="dx-show-w" hidden>' + icon('screen') + '<span>מוצג במסך: <b id="dx-show-a"></b></span>' +
        '<input class="inp" id="dx-show" aria-label="שם לתצוגה במסך" placeholder="שם לתצוגה במסך">' +
        '<button type="button" class="btn ghost sm ic" data-act="dx-show" aria-label="שם אחר למסך" title="שם אחר למסך">' + icon('edit') + '</button></div>' +
      '<div class="f2 f2-tight dp-pair">' + datePairHTML('dx', '', { empty: true, start: '1980-01-01' }) + '</div>' +
      '<div class="fld"><span>מופיע גם בכרטיסים</span>' + comboHTML('donor-dates', { id: 'dx-also', label: 'מופיע גם בכרטיסים', placeholder: 'חיפוש כרטיס…' }) +
        '<div class="dx-with" id="dx-also-l"></div></div>' +
      '<button type="button" class="btn dx-go" data-act="dx-add" id="dx-add-b">' + icon('plus') + 'הוספה</button></div></div></div>' +
    affChipsHTML(d) +
    '<label class="star-pick"><input type="checkbox" id="d-star"' + (d && d.starred ? ' checked' : '') + '>' + icon('star') + '<span>VIP</span></label>' +
    '<label class="fld chk"><input type="checkbox" id="d-general"' + (d && d.is_general ? ' checked' : '') + '><span>כרטיס כללי — מגבית, פרויקט וכדומה; מוצג בנפרד בתחתית הרשימה</span></label>',
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    (d ? '<button class="btn danger" data-act="donor-del" data-id="' + esc(d.client_id) + '">מחיקה</button>' : '') +
    '<button class="btn" data-act="donor-save" data-id="' + esc(d ? d.client_id : '') + '" data-ksave>' + icon('save') + 'שמירה</button>');
  var n = $('#d-name'); if (n && !d) n.focus();
}

// ── הטלפון — שדה אחד: הקידומת (תוספת צרה) והמספר, ספרות בלבד, משמאל לימין; קידומת בלי 0 — קידומת מדינה ──
function phoneFieldHTML(ph) {
  var x = phoneSplit(ph);
  return '<div class="fld"><span>טלפון</span><div class="ph-pair" dir="ltr">' +
    '<input class="inp ph-pre" id="d-ph-pre" inputmode="numeric" maxlength="4" aria-label="קידומת" placeholder="קידומת" value="' + esc(x.pre) + '">' +
    '<input class="inp ph-num" id="d-ph-num" inputmode="numeric" aria-label="מספר" value="' + esc(x.num) + '"></div></div>';
}
// הבדיקה — רק בשמירה: קידומת ומספר שניהם או אף אחד, ובמספר ישראלי — 9 או 10 ספרות
function phoneRead() {
  var pre = phoneDigits(val('d-ph-pre')), num = phoneDigits(val('d-ph-num'));
  if (!pre && !num) return { phone: null };
  if (!pre) return { err: MSG_PHONE_PRE };
  if (!num) return { err: MSG_PHONE_NUM };
  if (!phoneIntl({ pre: pre }) && !/^\d{9,10}$/.test(pre + num)) return { err: MSG_PHONE_IL };
  return { phone: phoneJoin(pre, num) };
}
// חיוג ו-וואטסאפ מהפס — בלי מספר: טוסט
function cardDial(id, kind) {
  var d = donorById(id), ph = d && d.phone;
  if (!ph || !phoneDigits(ph)) { toast(MSG_NO_PHONE, null, 'warn'); return; }
  var a = document.createElement('a');
  a.href = kind === 'wa' ? phoneWa(ph) : phoneTel(ph);
  if (kind === 'wa') { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  document.body.appendChild(a); a.click(); a.remove();
}

function saveDonor(id) {
  var name = val('d-name');
  if (!name) { toast(MSG_NEED_NAME, null, 'warn'); return; }
  var ph = phoneRead();
  if (ph.err) { toast(ph.err, null, 'warn'); return; }
  var row = { name: name, ambassador: nullable(val('d-amb')), birth_date: nullable(val('d-birth-date')),
              role: nullable(val('d-role')), phone: ph.phone, notes: nullable(val('d-notes')),
              is_general: checked('d-general'), starred: checked('d-star'), affiliations: affRead() };
  // תאריך שמולא ולא נלחץ עליו «הוספה» — נשמר עם הכרטיס
  if (val('dx-date')) datesAdd();
  if (id) return update('gr_donors', id, row).then(function (d) { saveDates(id); return d; });
  return insert('gr_donors', row).then(function (d) {
    saveDates(d.client_id);
    state.cards.open = d.client_id;
    return d;
  });
}

// ── התחייבות ──
// השגריר חובה — נלקח מהכרטיס וניתן לשינוי; תרומה חד-פעמית — התחייבות ותשלום מלא באותה שמירה.
// pay — נפתח מהוספת תשלום: אחרי השמירה ממשיכים לתשלום על ההתחייבות החדשה
function formPledge(p, donorId) {
  var d = donorById(p ? p.donor_client_id : donorId);
  if (!d) return;
  // הטופס צפוף: סעיף · סוג · שגריר בשורה אחת, פירוט (רוב השורה) וסכום צר בשורה; בלי שדה הערה — הפירוט הוא המקום.
  var body = '<div class="f3">' +
      '<label class="fld"><span>קטגוריה *</span>' + selectHTML('p-section', lookupLabels(LK_SECTION), p ? p.section : '', 'קטגוריה') + '</label>' +
      '<label class="fld"><span>סוג *</span>' + selectHTML('p-type', lookupLabels(LK_PTYPE), p ? p.pledge_type : '', 'סוג') + '</label>' +
      '<label class="fld"><span>שגריר *</span>' + selectHTML('p-amb', lookupLabels(LK_AMBASSADOR), p ? p.ambassador : (d.ambassador || ''), '— ללא —') + '</label>' +
    '</div>' +
    '<div class="f2-main">' +
      '<label class="fld"><span>פירוט</span><input class="inp" id="p-detail" value="' + esc(p ? p.detail || '' : '') + '"></label>' +
      '<label class="fld"><span>סכום</span><input class="inp" data-amt id="p-amount" inputmode="decimal" value="' + esc(p && +p.amount ? p.amount : '') + '"></label>' +
    '</div>';
  openModal((p ? TTL_PLEDGE_EDIT : TTL_PLEDGE_NEW) + d.name, body,
    '<button class="btn ghost" data-act="modal-close">ביטול</button>' +
    (p ? '<button class="btn danger" data-act="pledge-del" data-id="' + esc(p.client_id) + '">מחיקה</button>' : '') +
    '<button class="btn" data-act="pledge-save" data-id="' + esc(p ? p.client_id : '') + '" data-donor="' + esc(d.client_id) + '" data-ksave>' + icon('save') + 'שמירה</button>');
}

function savePledge(id, donorId) {
  var type = val('p-type'), amount = readNum($('#p-amount'), 0);
  // הקטגוריה חובה — ממנה הדשבורד והתכנית משייכים את התשלומים
  if (!val('p-section')) { toast(MSG_PICK_SEC, null, 'warn'); return; }
  if (!type) { toast(MSG_PICK_TYPE, null, 'warn'); return; }
  // הסכום רשות — יש מי שמתחייב בלי סכום; ריק נשמר 0.
  if (amount < 0) { toast(MSG_AMOUNT_POSITIVE, null, 'warn'); return; }
  if (!val('p-amb')) { toast(MSG_PICK_AMB, null, 'warn'); return; }
  var row = { section: nullable(val('p-section')), pledge_type: type, detail: nullable(val('p-detail')),
              ambassador: nullable(val('p-amb')), amount: amount };
  if (id) return update('gr_pledges', id, row);
  return insert('gr_pledges', Object.assign({}, row, { donor_client_id: donorId }));
}

// «תשלום לא יזום» — תיבת סימון בטופס התשלום, כבויה כברירה: כל תשלום נספר בדשבורד, ורק מה שסומן אינו נספר.
function noInitHTML(px, on) {
  return '<label class="fld chk"><input type="checkbox" id="' + px + '-noinit"' + (on ? ' checked' : '') + '><span>תשלום לא בתכנית הגיוס — לא להציג בדשבורד</span></label>';
}

// ── הסליקה ──
// בתשלום רגיל — תיבה אחת; בהו״ק — תיבה לכל חודש של ההוראה, וכל חודש מסומן כשהכסף נכנס: רק הוא נספר.
function clearedHTML(px, on) {
  return '<label class="fld chk" id="' + px + '-cleared-box"><input type="checkbox" id="' + px + '-cleared"' + (on ? ' checked' : '') + '><span>סליקה בפועל</span></label>';
}
// data-on — מה שסומן, גם כשהרשימה מצוירת מחדש באמצע הקלדת הפעימות.
function soClrHTML(px, t) {
  return '<div class="fld so-clr" id="' + px + '-so-clr" data-on="' + esc(((t && t.cleared_months) || []).join(',')) + '" hidden></div>';
}
function soFormMonths(px) {
  var d = val(px + '-date'), n = readNum($('#' + px + '-so-n'), 0);
  if (!d) return [];
  if (checked(px + '-so-free')) n = 0;
  else if (!(n >= 2 && n <= 120)) return [];
  return soMonths({ txn_month: monthKeyOf(d), installments: n, method: METHOD_SO });
}
function soClrDraw(px) {
  var box = $('#' + px + '-so-clr'), one = $('#' + px + '-cleared-box');
  if (!box) return;
  var so = isSoMethod(val(px + '-method')), ms = so ? soFormMonths(px) : [], on = box.dataset.on.split(','), year = '', pt = so && checked('t-so-uneq') && !checked('t-so-free') ? soParts() : [];
  if (one) one.hidden = so;
  box.hidden = !ms.length;
  box.innerHTML = '<span>נסלק</span>' + ms.map(function (m) {
    var y = m.slice(0, 4), h = y === year ? '' : (year ? '</div>' : '') + '<small class="so-y">' + y + '</small><div class="chips">', c = on.indexOf(m) >= 0;
    year = y;
    return h + '<label class="chip' + (c ? ' on' : '') + '"><input type="checkbox" data-chg="so-clr" data-px="' + px + '" value="' + m + '"' + (c ? ' checked' : '') + '>' + '<span>' + HEB_MONTHS[+m.slice(5) - 1] + (pt[ms.indexOf(m)] ? '<small>' + ils(pt[ms.indexOf(m)]) + '</small>' : '') + '</span></label>';
  }).join('') + (ms.length ? '</div>' : '') +
    (ms.length && year !== ms[0].slice(0, 4) ? '<span class="hint">בדשבורד — עד סוף ' + ms[0].slice(0, 4) + '; בכרטיס — כל חודש שסומן</span>' : '');
}
function soClrPick(el) {
  var box = $('#' + el.dataset.px + '-so-clr'), on = box.dataset.on.split(',').filter(function (m) { return m && m !== el.value; });
  if (el.checked) on.push(el.value);
  box.dataset.on = on.sort().join(',');
  el.closest('.chip').classList.toggle('on', el.checked);
}
// הסימון לשמירה — בהו״ק החודשים שסומנו, ו-cleared כשכולם; בתשלום רגיל — התיבה.
function readCleared(px, month, method, n) {
  if (!isSoMethod(method)) return { cleared: checked(px + '-cleared'), cleared_months: [] };
  var on = $('#' + px + '-so-clr').dataset.on.split(','), t = { txn_month: month, installments: n, method: method, cleared_months: on }, p = soPaidMonths(t);
  return { cleared: p.length === soMonths(t).length, cleared_months: p };
}

// אמצעי התשלום — הרשת של הליבה (payGridHTML); הערך בשדה הנסתר <px>-method, והקוראים נשארים val().
// בחירה — בליבה; ומה שתלוי באמצעי כאן: הו״ק פותח פעימות.
function methodPick(el) {
  var h = coreMethodPick(el);
  if (!h) return;
  soToggle(h.value);
  soClrDraw(h.id.split('-')[0]);
}

// ── תאריך ──
// חובה, וברירת המחדל — היום; החודש נגזר ממנו.
function whenHTML(px, t) {
  var iso = t ? t.txn_date || '' : dayToday();
  return stepsWhen(px + '-date', iso, 'data-chg="when-date" data-px="' + px + '"');
}

// ── תשלום ──
// הו״ק — פעימות וסכום לפעימה, והסכום הכולל נגזר מהם ונעול לעריכה ישירה.
// «הפעימות אינן שוות» — במקום הסכום לפעימה, שדה לכל פעימה ובו החודש שלה (`parts`), והסכום הכולל הוא סכומן.
function soHTML(t, open) {
  var has = !!t && +t.installments > 1, uneq = has && !!t.parts, free = open && !!t && !has;
  return '<div class="' + (open ? '' : 'hidden') + '" id="t-so"><div id="t-so-lim"' + (free ? ' hidden' : '') + '><div class="f2 f2-tight">' +
    '<label class="fld"><span>פעימות *</span><input class="inp" id="t-so-n" inputmode="numeric" data-inp="pay-so" value="' +
      (has ? esc(t.installments) : '') + '"></label>' +
    '<label class="fld" id="t-so-per"' + (uneq ? ' hidden' : '') + '><span>סכום לפעימה *</span><input class="inp" id="t-so-amt" inputmode="decimal" data-amt data-inp="pay-so" value="' +
      (has && !uneq ? esc(monthAmount(t)) : '') + '"></label>' +
  '</div>' + uneqHTML('t', uneq) + '<div class="so-parts" id="t-so-parts" data-v="' + esc(JSON.stringify(uneq ? t.parts : [])) + '" hidden></div></div>' + freeHTML('t', free) + '</div>';
}
// הפעימות שהוקלדו — נשמרות גם כשהשדות מצוירים מחדש (מספר הפעימות או התאריך השתנו)
function soParts() { var b = $('#t-so-parts'); return b ? JSON.parse(b.dataset.v) : []; }
function soPartsDraw() {
  var b = $('#t-so-parts'), n = readNum($('#t-so-n'), 0), d = val('t-date') || dayToday(), v = soParts();
  if (!b) return;
  var on = checked('t-so-uneq') && n >= 2 && n <= 120 && n === Math.floor(n);
  b.hidden = !on;
  if (!on) { b.innerHTML = ''; return; }
  b.innerHTML = Array.from({ length: n }, function (x, i) {
    var m = shiftMonth(monthKeyOf(d), i);
    return '<label class="fld"><span>' + (i + 1) + ' · ' + GREG_SHORT[+m.slice(5) - 1] + ' ' + m.slice(2, 4) + '</span><input class="inp" id="t-so-p' + i + '" data-n="' + i + '" data-inp="so-part" data-amt inputmode="decimal" value="' + esc(v[i] || '') + '"></label>';
  }).join('');
  stepsDress(b);
}
function soPartSet(el) {
  var v = soParts();
  v[+el.dataset.n] = readNum(el, 0) || 0;
  $('#t-so-parts').dataset.v = JSON.stringify(Array.from(v, function (x) { return x || 0; }));
  soSync();
}

// «ללא הגבלה» — הו״ק בלי מספר פעימות: הסכום הוא הפעימה החודשית, והתשלום נשמר בלי פעימות (`installments` ריק).
function freeHTML(px, on) {
  return '<label class="fld chk"><input type="checkbox" id="' + px + '-so-free" data-chg="so-free" data-px="' + px + '"' + (on ? ' checked' : '') +
    '><span>ללא הגבלה</span></label>';
}
function soFreeToggle(px) {
  var on = checked(px + '-so-free'), lim = $('#' + px + '-so-lim');
  if (lim) lim.hidden = on;
  var a = $('#t-amount'); if (a) a.readOnly = !on; if (!on) soSync();
  soClrDraw(px);
}

function uneqHTML(px, on) {
  return '<label class="fld chk"><input type="checkbox" id="' + px + '-so-uneq" data-chg="so-uneq" data-px="' + px + '"' + (on ? ' checked' : '') +
    '><span>הפעימות אינן שוות</span></label>';
}

// הסכום הכולל בטופס — פעימות × סכום לפעימה, ובפעימות שאינן שוות — סכומן; בכל הקלדה.
function soSync() {
  if (checked('t-so-free')) return;
  var n = readNum($('#t-so-n'), 0), per = readNum($('#t-so-amt'), 0), a = $('#t-amount');
  if (!a) return;
  if (checked('t-so-uneq')) amtSet(a, Math.round(soParts().slice(0, n).reduce(function (x, y) { return x + y; }, 0) * 100) / 100 || '');
  else if (n > 0 && per > 0) amtSet(a, Math.round(n * per * 100) / 100);
}

function soToggle(method) {
  var on = isSoMethod(method), box = $('#t-so'), a = $('#t-amount');
  if (box) box.classList.toggle('hidden', !on);
  if (a) a.readOnly = on && !checked('t-so-free');
  if (on) { soSync(); soPartsDraw(); }
}

// מתג «הפעימות אינן שוות» — הסכום שכבר הוקלד לפעימה ממלא את כולן, ומתקנים את השונות.
function soUneqToggle() {
  var on = checked('t-so-uneq'), n = readNum($('#t-so-n'), 0), per = readNum($('#t-so-amt'), 0);
  $('#t-so-per').hidden = on;
  if (on && per > 0 && n <= 120 && !soParts().length) $('#t-so-parts').dataset.v = JSON.stringify(Array.from({ length: n }, function () { return per; }));
  soPartsDraw(); soSync();
}

// השורה מהשדות שבטופס (t-*), בהוספה ובעריכה כאחד; null — משהו חסר או שגוי, וההודעה כבר מוצגת
function payRow() {
  var method = nullable(val('t-method')), n = null, parts = null, amount, ok = true;
  var bad = function (msg, id) { stepsBad(msg, id); ok = false; };
  if (isSoMethod(method) && !checked('t-so-free')) {
    n = readNum($('#t-so-n'), 0);
    if (!(n >= 2 && n === Math.floor(n))) bad(STEP_ERR.min(2), 't-so-n');
    else if (checked('t-so-uneq')) {
      parts = soParts().slice(0, n);
      for (var i = 0; i < Math.min(n, 120); i++) if (!(parts[i] > 0)) bad(STEP_ERR.amt, 't-so-p' + i);
      amount = Math.round(parts.reduce(function (x, y) { return x + y; }, 0) * 100) / 100;
    }
    if (!checked('t-so-uneq')) {
      var per = readNum($('#t-so-amt'), 0);
      if (!(per > 0)) bad(STEP_ERR.amt, 't-so-amt');
      amount = Math.round(n * per * 100) / 100;
    }
  } else {
    amount = readNum($('#t-amount'), 0);
    if (!(amount > 0)) bad(STEP_ERR.amt, 't-amount');
  }
  var when = { txn_date: val('t-date'), txn_month: monthKeyOf(val('t-date')) };
  if (!when.txn_date) bad(STEP_ERR.fld('תאריך'), 't-date');
  if (!ok) return null;
  var row = { txn_month: when.txn_month, txn_date: when.txn_date, amount: amount, method: method, installments: n, parts: parts,
              note: nullable(val('t-note')), not_initiated: checked('t-noinit') };
  return Object.assign(row, readCleared('t', when.txn_month, method, n));
}

// ── תשלום חדש — בשלבים, כמו בבנק (core/steps.js): לאיזו התחייבות ⟵ איך שולם ⟵ פרטי התשלום ⟵ אישור ──
// d: donor · pledge (הנבחרת) · fixed (נפתח מהתחייבות — בלי שלב הבחירה) · np (התחייבות חדשה, נשמרת עם התשלום) · method · t (השדות כשורת תשלום, כדי שחזרה לעמוד תמלא אותם)
function payPledgeName(p) { return p.detail || p.pledge_type || p.section || '—'; }
function payPledge(d) { return d.np || pledgeById(d.pledge); }
var PAY_NEW = '__new', PAY_FACES = 4;
// ההתחייבויות של הכרטיס — הפתוחות ראשונות; בעיגולים, ובהצעות שמתחת לשדה
function payPledges(donor) {
  var l = gSortPledges(pledgesOfDonor(donor)), open = l.filter(function (p) { return leftForPledge(p) > 0; });
  return open.concat(l.filter(function (p) { return open.indexOf(p) < 0; }));
}
function payPledgeSug(donor) {
  return payPledges(donor).map(function (p) {
    var left = leftForPledge(p);
    return { id: p.client_id, name: payPledgeName(p), sub: [p.pledge_type !== payPledgeName(p) && p.pledge_type, left > 0 ? 'נותר ' + ils(left) : p.amount > 0 ? 'שולם במלואו' : ''].filter(Boolean).join(' · ') };
  });
}
var ST_PLEDGE = {
  title: 'לאיזו התחייבות?',
  html: function (d) {
    return stepsFaces(payPledges(d.donor).slice(0, PAY_FACES).map(function (p) { return { id: p.client_id, name: payPledgeName(p), ico: icon(sectionIcon(p.section)) }; }).concat({ id: PAY_NEW, name: 'התחייבות חדשה', ico: icon('plus') })) +
      stepsName('ההתחייבות', 't-pledge', d.pledge && !d.np ? payPledgeName(pledgeById(d.pledge)) : '');
  },
  wire: function (el, d) { $('#t-pledge').dataset.id = d.np ? '' : d.pledge; stepsSug('t-pledge', function () { return payPledgeSug(d.donor); }); },
  // התחייבות חדשה — ישר לעמוד שלה; והקיימת ממלאת את השדה
  pick: function (d, id) {
    if (id === PAY_NEW) { payPledgeNew(d); return; }
    stepsFill('t-pledge', payPledgeName(pledgeById(id)), id); return false;
  },
  // שם שהוקלד במלואו ולא נבחר — נחשב כשהוא של התחייבות אחת
  read: function (d) {
    var i = $('#t-pledge'), v = i.value.trim(), l = payPledgeSug(d.donor).filter(function (x) { return x.name === v; }), id = i.dataset.id || (l.length === 1 ? l[0].id : '');
    if (!v && d.np) return;
    if (id !== d.pledge || d.np) { d.np = null; d.pledge = id; if (id && d.t && !isSoMethod(d.t.method)) d.t.amount = leftForPledge(pledgeById(id)) || ''; }
  },
  check: function (d) {
    if (!d.pledge) { stepsBad(STEP_ERR.fld('ההתחייבות'), 't-pledge'); return false; }
    if (!payPledge(d).ambassador) { stepsBad(MSG_PLEDGE_NO_AMB, 't-pledge'); return false; }
    return true;
  },
  chip: function (d) { return d.np ? '' : payPledgeName(payPledge(d)); },
  sum: function (d) { return d.np ? [] : [['התחייבות', payPledgeName(payPledge(d))]]; }
};
// התחייבות חדשה מתוך הרישום — עמוד בין הבחירה לאמצעי: שלושה שדות בחירה, כמו בחירת בנק, פירוט וסכום. המזהה נקבע כאן, וניסיון שמירה חוזר אינו יוצר שנייה
function payPledgeNew(d) {
  if (!d.np) d.np = { client_id: newClientId(), donor_client_id: d.donor, section: '', pledge_type: '', detail: '', ambassador: (donorById(d.donor) || {}).ambassador || '', amount: 0 };
  d.pledge = d.np.client_id;
}
var ST_NEW = {
  title: 'פרטי ההתחייבות', to: 'לפרטי ההתחייבות',
  html: function (d) {
    var p = d.np;
    return stepsSelect('קטגוריה', 'n-section', p.section) + stepsSelect('סוג', 'n-type', p.pledge_type) + stepsSelect('שגריר', 'n-amb', p.ambassador) +
      stepsField('פירוט', '<input id="n-detail" type="text" autocomplete="off" placeholder=" " value="' + esc(p.detail) + '">') +
      stepsField('סכום ההתחייבות', '<input id="n-amount" data-amt type="text" inputmode="decimal" autocomplete="off" value="' + esc(p.amount || '') + '">', 'אפשר להשאיר בלי סכום');
  },
  wire: function () {
    var list = function (kind) { return function () { return lookupLabels(kind); }; };
    stepsWin('n-section', 'איזו קטגוריה?', list(LK_SECTION), function (l) { return icon(sectionIcon(l)); }, NEED_NEW.section);
    stepsWin('n-type', 'איזה סוג?', list(LK_PTYPE), function () { return icon('tag'); }, NEED_NEW.type);
    stepsWin('n-amb', 'איזה שגריר?', list(LK_AMBASSADOR), function (l) { return esc(initials(l)); }, NEED_NEW.amb);
  },
  read: function (d) { Object.assign(d.np, { section: val('n-section'), pledge_type: val('n-type'), ambassador: val('n-amb'), detail: val('n-detail'), amount: readNum($('#n-amount'), 0) || 0 }); },
  check: function (d) {
    var p = d.np, ok = !!(p.section && p.pledge_type && p.ambassador);
    if (!p.section) stepsBad(STEP_ERR.fld('קטגוריה'), 'n-section');
    if (!p.pledge_type) stepsBad(STEP_ERR.fld('סוג'), 'n-type');
    if (!p.ambassador) stepsBad(STEP_ERR.fld('שגריר'), 'n-amb');
    if (ok && !(d.t && d.t.amount)) d.t = null; // הסכום לתשלום — מהסכום של ההתחייבות
    return ok;
  },
  chip: function (d) { return payPledgeName(d.np); },
  sum: function (d) { var p = d.np; return [['התחייבות חדשה', [payPledgeName(p), p.amount ? ils(p.amount) : 'ללא סכום'].join(' · ')], ['קטגוריה', p.section], ['סוג', p.pledge_type], ['שגריר', p.ambassador]]; }
};
var NEED_NEW = { section: STEP_ERR.pick('קטגוריה להתחייבות'), type: STEP_ERR.pick('סוג להתחייבות'), amb: STEP_ERR.pick('שגריר להתחייבות') };
var ST_HOW = {
  title: 'איך שולם?', to: 'לאמצעי התשלום',
  html: function (d) {
    return '<input type="hidden" id="t-method" value="' + esc(d.method) + '">' +
      payGridHTML('t-method', d.method);
  },
  read: function (d) { d.method = val('t-method'); },
  chip: function (d) { return d.method; },
  sum: function (d) { return [['אמצעי תשלום', d.method || '—']]; }
};
var ST_PAY = {
  title: 'פרטי התשלום', to: 'לבחירת סכום',
  html: function (d) {
    var so = isSoMethod(d.method), t = d.t, p = payPledge(d), left = leftForPledge(p);
    // הוראת קבע שהוחלפה באמצעי אחר, או להפך — הפעימות אינן עוברות
    if (t && isSoMethod(t.method) !== so) t = d.t = Object.assign({}, t, { method: d.method, installments: null, parts: null, free: false });
    var lock = so && !(t && t.free);
    return (d.id ? '' : '<input type="hidden" id="t-method" value="' + esc(d.method) + '">') + soHTML(so && t && !t.free && !(+t.installments > 1) ? null : t, so) +
      stepsField(so ? 'כמה בסך הכל?' : 'כמה שולם?', '<input id="t-amount" data-amt type="text" inputmode="decimal" autocomplete="off" value="' + esc(t ? t.amount : so ? '' : left || '') + '"' + (lock ? ' readonly' : '') + '>',
        left > 0 ? 'נותר בהתחייבות ' + ils(left) : '') +
      whenHTML('t', t) +
      stepsNote('t-note', t && t.note) +
      soClrHTML('t', t) + clearedHTML('t', !!(t && t.cleared)) + noInitHTML('t', !!(t && t.not_initiated));
  },
  wire: function () { soPartsDraw(); soClrDraw('t'); },
  // מה שהוקלד נשמר גם כשעוד חסר משהו — חזרה לעמוד ממלאת אותו; השורה שנשמרת במסד — מ-payRow בלבד
  read: function (d) {
    d.method = val('t-method');
    var so = isSoMethod(d.method), free = so && checked('t-so-free'), uneq = so && !free && checked('t-so-uneq');
    d.t = { method: d.method, amount: readNum($('#t-amount'), 0) || '', installments: so && !free ? readNum($('#t-so-n'), 0) || null : null, free: free,
            parts: uneq ? soParts() : null, txn_date: val('t-date'), note: val('t-note'),
            cleared: checked('t-cleared'), not_initiated: checked('t-noinit'), cleared_months: $('#t-so-clr').dataset.on.split(',').filter(Boolean) };
  },
  check: function (d) { d.row = payRow(); return !!d.row; },
  chip: function (d) { return d.row ? ils(d.row.amount) : ''; },
  sum: function (d) {
    var r = d.row, so = isSoMethod(r.method);
    return [['כמה', ils(r.amount)]].concat(so ? [['פעימות', txnSoLabel(r)]] : [], [['מתי', r.txn_date ? stepsDay(r.txn_date) : monthLabel(r.txn_month)]], r.note ? [['הערה', r.note]] : [],
      so ? [['נסלק', (r.cleared_months || []).map(monthLabel).join(' · ') || 'עוד לא']] : [['סליקה בפועל', r.cleared ? 'כן' : 'עוד לא']], r.not_initiated ? [['בדשבורד', 'לא מוצג — לא בתכנית הגיוס']] : []);
  }
};
var PAY = {
  title: 'הוספת תשלום', okLab: 'מאשר תשלום', againLab: 'תשלום נוסף',
  who: function (d) { return ['כרטיס', (donorById(d.donor) || {}).name || '']; },
  steps: function (d) { return (d.fixed ? [] : pledgesOfDonor(d.donor).length ? [ST_PLEDGE] : []).concat(d.np ? [ST_NEW] : [], [ST_HOW, ST_PAY]); },
  save: function (d) {
    var ok = false;
    return runSave(function () {
      var np = d.np && Object.assign({}, d.np, { section: nullable(d.np.section), detail: nullable(d.np.detail) });
      return (np ? insert('gr_pledges', np) : Promise.resolve()).then(function () {
        return insert('gr_txns', Object.assign({}, d.row, { donor_client_id: d.donor, pledge_client_id: d.pledge }));
      }).then(function (r) { ok = true; return r; });
    }, '').then(function () { return ok; });
  },
  done: function (d) { return { t: navigator.onLine ? 'התשלום נשמר' : MSG_SAVED_LOCAL, big: ils(d.row.amount), sub: [(donorById(d.donor) || {}).name, d.row.method].filter(Boolean).join(' · ') }; },
  again: function (d) { return { donor: d.donor, pledge: d.fixed ? d.pledge : '', fixed: d.fixed, method: '', t: null }; }
};
// עריכה — אותם שני עמודים, האמצעי מתחת לפרטים, באותה כותרת ובעמוד אחד
function formPay(t) {
  var p = pledgeById(t.pledge_client_id);
  if (!p) return;
  stepsEdit({
    title: 'עריכת תשלום', page: 'פרטי התשלום', parts: [ST_PAY, ST_HOW],
    chips: function () { return [(donorById(p.donor_client_id) || {}).name, payPledgeName(p)]; },
    save: function (d) {
      var ok = false;
      // כל תשלום נושא שגריר — דרך ההתחייבות שלו.
      if (!p.ambassador) { toast(MSG_PLEDGE_NO_AMB, null, 'warn'); return Promise.resolve(false); }
      return runSave(function () { return update('gr_txns', t.client_id, d.row).then(function (r) { ok = true; return r; }); }, 'התשלום נשמר').then(function () { return ok; });
    },
    del: function () {
      return ask(MSG_DELETE_ACT, MSG_DEL_PAY, MSG_DELETE_ACT, null, null, true).then(function (yes) {
        return yes ? runSave(function () { return softDelete('gr_txns', t.client_id); }, MSG_DELETED).then(function () { return true; }) : false;
      });
    }
  }, { id: t.client_id, donor: p.donor_client_id, pledge: p.client_id, method: t.method || '', t: Object.assign({ free: isSoMethod(t.method) && !(+t.installments > 1) }, t) });
}
function payNew(donorId, pledgeId) {
  var p = pledgeId ? pledgeById(pledgeId) : null;
  if (pledgeId && !p) return;
  if (p && !p.ambassador) { toast(MSG_PLEDGE_NO_AMB, null, 'warn'); return; }
  var d = { donor: p ? p.donor_client_id : donorId, pledge: p ? p.client_id : '', fixed: !!p, method: '', t: null };
  if (!p && !pledgesOfDonor(donorId).length) payPledgeNew(d); // כרטיס בלי התחייבויות — נפתח בהתחייבות חדשה
  stepsOpen(PAY, d);
}

export { cardDial, cardNoteSave, datesAdd, datesAlsoRm, datesDel, datesEdit, datesOff, datesToggle, dxShowAuto, dxShowFree, cardRowsHTML, cardShare, formDonor, methodPick, payNew, formPay, formPledge, saveDonor, savePledge, soPartSet, soPartsDraw, soClrDraw, soClrPick, soFreeToggle, soSync, soUneqToggle, viewCards };


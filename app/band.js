// app/band.js — פס «כרטיס איש קשר»: אחד לכל הכרטיסים (תורם · הלוואה · איש בשטרות), בטלפון ובמחשב
// ✕ בפינה · העיגול (ועליו תג הכוכב, כשיש) · השם · שורה קטנה מתחתיו · פרטים שנפתחים מהעיגול ·
// פעולות אחידות עם תווית · והסיכום ברצועה לבנה מתחת לפס.
import { esc } from '../core/ui.js';
import { icon } from './icons.js';

// o: { av, avAct, star:{on,id}, name, sub (HTML), more (HTML, נפתח מהעיגול), acts:[{ic,l,act,id,href,blank}],
//      close:{act, attrs} (בלעדיו — בלי ✕, כמו בתמונה), sum:[[תווית, ערך, cls]], id }
function contactBandHTML(o) {
  return '<div class="cp-band cw-band cb"' + (o.id ? ' id="' + o.id + '"' : '') + '>' + contactBandInner(o) + '</div>';
}

function contactBandInner(o) {
  var av = o.avAct
    ? '<button class="cp-av" data-act="' + o.avAct + '" aria-expanded="false" aria-label="פרטים" title="פרטים">' + o.av + '</button>'
    : '<span class="cp-av">' + o.av + '</span>';
  var star = o.star ? '<button class="cb-badge' + (o.star.on ? ' on' : '') + '" data-act="card-star" data-id="' + esc(o.star.id) +
    '" aria-pressed="' + !!o.star.on + '" aria-label="כוכב">' + icon('star') + '</button>' : '';
  var acts = o.acts || [], sum = o.sum || [];
  return (o.close ? '<button class="cb-x" data-act="' + o.close.act + '"' + (o.close.attrs || '') + ' aria-label="סגירה">' + icon('close') + '</button>' : '') +
    '<div class="cb-avw">' + av + star + '</div>' +
    '<h3 class="cb-name">' + esc(o.name) + '</h3>' +
    (o.sub ? '<div class="cb-sub">' + o.sub + '</div>' : '') +
    (o.more ? '<div class="cp-more" hidden>' + o.more + '</div>' : '') +
    (acts.length ? '<div class="cb-acts" style="--n:' + acts.length + '">' + acts.map(function (a) {
      var inner = icon(a.ic) + '<span>' + esc(a.l) + '</span>';
      return a.href
        ? '<a class="cb-act" href="' + esc(a.href) + '"' + (a.blank ? ' target="_blank" rel="noopener noreferrer"' : '') + ' aria-label="' + esc(a.l) + '">' + inner + '</a>'
        : '<button class="cb-act" data-act="' + a.act + '"' + (a.id ? ' data-id="' + esc(a.id) + '"' : '') + ' aria-label="' + esc(a.l) + '">' + inner + '</button>';
    }).join('') + '</div>' : '') +
    (sum.length ? '<div class="cb-sum" style="--n:' + sum.length + '">' + sum.map(function (s) {
      return '<span' + (s[2] ? ' class="' + s[2] + '"' : '') + '><small>' + esc(s[0]) + '</small><b>' + s[1] + '</b></span>';
    }).join('') + '</div>' : '');
}

export { contactBandHTML, contactBandInner };

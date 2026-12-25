// app/state.js — המצב המשותף בין המודולים

// מצב שמודולים שונים כותבים — אובייקט אחד, כי קישור מיובא אינו ניתן להשמה.
const S = {
  sb: null,
  _pulling: false,
  _lastPullOk: 0,
  _gSeenTs: 0,
  _lastSeenOk: 0,
  _gPullLogged: false,
  lastViewKey: ''
};

// ── מצב האפליקציה ──
// state הוא תצוגה ולא מקור אמת — applyMirrorToState היא הדרך היחידה למלא את הנתונים בו.
// אין לכתוב ישירות ל-state.donors — כתיבה כזו אינה מגיעה לדיסק ואינה נדחפת, ונעלמת בסנכרון הבא.
// החודשים של היום מותקנים בעלייה — מקורם בתחום, והקובץ הזה אינו מייבא ממנו.
var state = {
  screen: 'dash',
  month: '',
  // תשלומי החודש בלוח — שלושה אחרונים, או כולם אחרי «הצג את כל»; מתאפס בכל מעבר חודש.
  dashPayAll: false,
  planMonth: '',
  planOpen: {},
  donors: [], pledges: [], txns: [], plan: [], tasks: [],
  journal: [],
  notes: [],
  dates: [],
  // מסך התצוגה — השורות (הקדשות והתערבויות), היום המוצג במסך הניהול, וחלון ההגדרות פתוח או סגור
  scrRows: [], scrDay: '', scrCfg: false,
  // כרטיסים ותשלומים — בכל כניסה למסך: בלי סינון, ממוין לפי א״ב, ובלי כרטיס פתוח.
  cards: { q: '', aff: '', pf: '', sort: 'abc', open: null, plOpen: null, tlOpen: false },
  // יומן העבודה — היום המוצג (ISO), והארכיון פתוח או סגור.
  jDay: '', jArc: false, jWho: '',
  // משימות — האחראי שנבחר, והרשימה שנפתחה (שלב), או null לשלושת הכרטיסים.
  tasks_ui: { who: '', q: '', extra: '' }
};

// ── מה שמסך צריך מ-main ──
// main רושם כאן בעלייה — מודול שמייבא מ-main סוגר מעגל, והרישום הוא הכיוון האחד.
// synced — המשיכה הראשונה הסתיימה (הצליחה או נכשלה) · calm — ממתינה לסוף התנועה שבדשבורד
const shell = { render: null, synced: false, calm: function () { return Promise.resolve(); } };

export { S, shell, state };

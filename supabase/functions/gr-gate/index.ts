// gr-gate — שער מסך התצוגה («יש קונה עולמו»): דף התצוגה (dapim/screen) קורא רק דרכו, במפתח השירות, ורק עם הקוד שבקישור.
// הקוד נבדק בכל בקשה מול `screen_code` שבהגדרות. השער מחזיר את היום כולו — ולא את הכרטיסים: רק מה שמוצג במסך.
// החישוב כמו במסך הניהול שבאפליקציה (app/screens/screen.js): ימי ההולדת שבכרטיסים והתאריכים הנוספים (`gr_dates`) לפי התאריך העברי,
// ותאריך של כמה כרטיסים — פעם אחת — כולם מושהים כברירת מחדל, ונכנסים רק כשמשוחררים ליום שלהם (kind 'ev', hidden: false — עם השעות);
// וההקדשות הידניות של היום (kind 'ded'); תאריך בכרטיס בלי «שם לתצוגה במסך» — מוקפא; ו«לזכות השותפים» — כרטיסי VIP ששוחררו למסך (screen_on).
import { createClient } from "jsr:@supabase/supabase-js@2";

const ORIGINS = ["https://ygtotlrl-lab.github.io"];
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const KINDS = ["family", "yahrzeit", "wed", "other"];
const DEFAULT = {
  layout: "port", turn: 0, secs: 10, title: "הפעילות במרכז החסד", sub: "מוקדשת היום, {תאריך},", board: "לזכות השותפים היקרים",
  texts: { birth: "מזל טוב ליום הולדתו", family: "מזל טוב ליום ההולדת", yahrzeit: "לעילוי נשמת", other: "לזכות", wed: "מזל טוב ליום הנישואין" } as Record<string, string>,
};

function cors(req: Request) {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function out(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });
}

// קריאה שנכשלה נזרקת — תקלה זמנית (500) ולא «אין הגדרה»: אחרת תקלה רגעית במסד פוסלת קישור תקף
async function setting(key: string) {
  const { data, error } = await sb.from("gr_settings").select("value").eq("key", key).maybeSingle();
  if (error) throw error;
  try { return data ? JSON.parse(String(data.value)) : null; } catch { return null; }
}
async function all(table: string, cols: string) {
  const rows: Record<string, any>[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select(cols).eq("deleted", false).order("client_id").range(from, from + 999);
    if (error) throw error;
    rows.push(...(data as Record<string, any>[]));
    if (!data || data.length < 1000) return rows;
  }
}

// ── התאריך העברי — כמו hebNext שבליבה: אדר ⟵ אדר ב׳ בשנה מעוברת, אדר א׳/ב׳ ⟵ אדר בשנה רגילה, ול׳ בחודש חסר — כ״ט ──
const HEB = new Intl.DateTimeFormat("en-u-ca-hebrew", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
function heb(iso: string) {
  const p = HEB.formatToParts(new Date(iso.slice(0, 10) + "T12:00:00Z"));
  const g = (t: string) => (p.find((x) => x.type === t) || { value: "" }).value;
  return { day: Number(g("day")), month: g("month"), year: Number(g("year")) };
}
function leap(y: number) { return ((7 * y + 1) % 19) < 7; }
function isoAdd(iso: string, n: number) { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function onDay(src: string | null, day: string) {
  if (!src) return false;
  const e = heb(src), t = heb(day);
  let m = e.month;
  if (leap(t.year) && m === "Adar") m = "Adar II";
  if (!leap(t.year) && (m === "Adar I" || m === "Adar II")) m = "Adar";
  if (m !== t.month) return false;
  if (e.day === t.day) return true;
  // ל׳ שאינו קיים השנה — יום ההולדת בכ״ט
  return e.day === 30 && t.day === 29 && heb(isoAdd(day, 1)).day !== 30;
}
function jlmDay() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date()); }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  if (req.method !== "POST") return out(req, { error: "method" }, 405);
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { return out(req, { error: "bad" }, 400); }
  const code = typeof b.code === "string" && b.code.length >= 16 && b.code.length <= 64 ? b.code : "";
  try {
    const own = await setting("screen_code");
    if (!code || !own || code !== own) return out(req, { error: "code" }, 403);

    const day = jlmDay();
    const c = (await setting("screen_cfg")) || {};
    const cfg = {
      layout: c.layout === "land" ? "land" : "port",
      turn: [-90, 90].includes(Number(c.turn)) ? Number(c.turn) : 0,
      title: c.title != null ? String(c.title) : DEFAULT.title,
      sub: c.sub != null ? String(c.sub) : DEFAULT.sub,
      secs: Math.min(60, Math.max(4, Number(c.secs) || DEFAULT.secs)),
      board: c.board != null ? String(c.board) : DEFAULT.board,
      texts: { ...DEFAULT.texts, ...(c.texts || {}) },
    };
    const donors = await all("gr_donors", "client_id,name,birth_date,starred,is_general,screen_on");
    const dates = await all("gr_dates", "client_id,kind,label,show,ddate,donor_ids");
    const rows = await all("gr_screen", "client_id,kind,sday,all_day,t_from,t_to,head,body,donor_client_id,ev_key,hidden");
    const live: Record<string, boolean> = {}, person: Record<string, boolean> = {}, nm: Record<string, string> = {};
    for (const d of donors) { live[d.client_id] = true; person[d.client_id] = !d.is_general; nm[d.client_id] = d.name; }
    const ev: Record<string, any> = {};
    for (const r of rows) if (r.kind === "ev" && r.sday === day) ev[r.ev_key] = r;

    const slides: Record<string, unknown>[] = [];
    // אירוע מהכרטיסים — רק כשמשוחרר (שורת ev בלי hidden); הקדשה — אלא אם הושהתה
    const push = (kind: string, head: string, name: string, r: any, auto = true) => {
      if (auto ? !r || r.hidden : r && r.hidden) return;
      slides.push({ kind, head, name, all_day: !r || r.all_day, from: r ? r.t_from : null, to: r ? r.t_to : null });
    };
    for (const d of donors) {
      if (d.is_general) continue;
      if (onDay(d.birth_date, day)) push("birth", cfg.texts.birth, d.name, ev[d.client_id + "|b"]);
    }
    for (const x of dates) {
      // השם — «שם לתצוגה במסך», ובלעדיו השם שבתאריך, וביום נישואין שמות הכרטיסים (כמו dateShow באפליקציה); בלי שום שם — מוקפא
      const name = String(x.show || "").trim() || String(x.label || "").trim() ||
        (x.kind === "wed" ? (x.donor_ids || []).map((id: string) => nm[id]).filter(Boolean).join(" ו") : "");
      if (x.ddate > day || !onDay(x.ddate, day) || !name || !(x.donor_ids || []).some((id: string) => person[id])) continue;
      const k = KINDS.includes(x.kind) ? x.kind : "other";
      push(k, cfg.texts[k], name, ev["d|" + x.client_id]);
    }
    for (const r of rows) {
      if (r.kind !== "ded" || (r.donor_client_id && !live[r.donor_client_id])) continue;
      if (r.sday !== day) continue;
      push("ded", r.head, r.body, r, false);
    }
    slides.sort((a: any, b: any) => (a.all_day ? "" : a.from) < (b.all_day ? "" : b.from) ? -1 : 1);
    const vip = donors.filter((d) => d.starred && d.screen_on && !d.is_general).map((d) => d.name).sort((a, b) => a.localeCompare(b, "he"));
    return out(req, { day, cfg, slides, vip });
  } catch (e) {
    console.error("[gr-gate]", e);
    return out(req, { error: "server" }, 500);
  }
});

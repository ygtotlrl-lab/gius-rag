// supabase/functions/sh-usage/index.ts — דוח השימוש בכל האפליקציות (Supabase Edge Function): קובץ משותף, זהה בשלושת הפרויקטים; לקריאה בלבד
// המסך ביומן קורא לפרויקט של היומן (HOME): הוא מאמת את הסשן ואת המשתמש מול ya_users, מביא את הדוח מהמסד שלו ומשני הפרויקטים האחרים, ומחזיר תשובה אחת.
// בין הפרויקטים אין סוד ואין מפתח, והסשן של המשתמש אינו יוצא מהפרויקט של היומן: HOME חותם כרטיס קצר־מועד לפרויקט אחד, והפרויקט שקיבל אותו שואל את HOME אם הוא תקף.
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const db = createClient(URL_, KEY, { auth: { persistSession: false } });

const HOME = 'https://esnnvjlhsjunfvrqgsaz.supabase.co';
const FN = '/functions/v1/sh-usage';
// הפרויקטים האחרים, האזור של המסד שלהם והאפליקציות שבהם — שמות האפליקציות החסרות כשפרויקט אינו עונה
const OTHERS = [
  { url: 'https://zrftjkghhjhqzopvdzou.supabase.co', region: 'eu-central-1', apps: ['gius', 'ha-kupa', 'shiurim'] },
  { url: 'https://bwlsogunthyqwklzkrrd.supabase.co', region: 'eu-west-2', apps: ['gius-rag'] },
];
const HOME_REGION = 'eu-central-1', HOME_APPS = ['hanhala-ruchanit', 'schar-limud', 'yoman-avoda'];
// תחילת המדידה — 16.12.2026 בחצות, שעון ישראל; השעות — מספר השעות מ-1970
const START = Date.UTC(2026, 11, 15, 22) / 3600000;
const MAX_HOURS = 10 * 366 * 24, NODE_MS = 9000, TICKET_MS = 5 * 60000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => (x + 0x100).toString(16).slice(1)).join('');
function out(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function must(q: PromiseLike<any>): Promise<any> {
  const r = await q;
  if (r.error) throw r.error;
  return r;
}
async function sign(s: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode('sh-usage|' + s)));
}
async function post(url: string, region: string, body: unknown) {
  const r = await fetch(url + FN + '?forceFunctionRegion=' + region, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(NODE_MS),
  });
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return await r.json();
}

// ── הכרטיס: <כתובת הפרויקט>|<תפוגה>|<חתימה> ──
async function ticketFor(url: string) {
  const s = url + '|' + (Date.now() + TICKET_MS);
  return s + '|' + (await sign(s));
}
async function ticketOk(t: unknown, aud: unknown) {
  const p = String(t || '').split('|');
  return p.length === 3 && p[0] === aud && Number(p[1]) > Date.now() && same(p[2], await sign(p[0] + '|' + p[1]));
}

// מנהל פעיל של היומן — מהסשן; הדשבורד פתוח למנהלים בלבד, כמו הכפתור שבמסך
async function yoman(req: Request) {
  const t = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!t) return false;
  const r = await db.auth.getUser(t);
  if (r.error && (!r.error.status || r.error.status >= 500)) throw r.error;
  const e = r.data && r.data.user && r.data.user.email;
  if (!e) return false;
  const u = await must(db.from('ya_users').select('active,role').eq('login', String(e).toLowerCase()).maybeSingle());
  return !!u.data && u.data.active === true && u.data.role === 'admin';
}

function rangeOf(b: Record<string, any>) {
  const now = Math.floor(Date.now() / 3600000);
  if (!Number.isInteger(b.from) || !Number.isInteger(b.to)) return null;
  const to = Math.min(b.to, now + 1), from = Math.max(b.from, START);
  if (to <= from || to - from > MAX_HOURS) return null;
  return { from, to };
}
async function local(r: { from: number; to: number }) {
  const q = await must(db.rpc('sh_usage_report', { p_from: new Date(r.from * 3600000).toISOString(), p_to: new Date(r.to * 3600000).toISOString() }));
  return q.data;
}

async function handle(req: Request) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return out({ error: 'method' }, 405);
  let b: Record<string, any>;
  try { b = await req.json(); } catch { return out({ error: 'bad' }, 400); }

  if (URL_ !== HOME) {
    if (typeof b.ticket !== 'string' || b.ticket.length > 300) return out({ error: 'auth' }, 401);
    const c = await post(HOME, HOME_REGION, { check: b.ticket, aud: URL_ });
    if (!c || c.ok !== true) return out({ error: 'auth' }, 403);
    const r = rangeOf(b);
    return r ? out(await local(r)) : out({ error: 'range' }, 400);
  }

  if (b.check !== undefined) return out({ ok: await ticketOk(b.check, b.aud) });
  if (!(await yoman(req))) return out({ error: 'auth' }, 403);
  const r = rangeOf(b);
  if (!r) return out({ error: 'range' }, 400);
  const [people, ...parts] = await Promise.all([
    must(db.from('ya_usage_people').select('hid,name')),
    ...[{ url: '', region: '', apps: HOME_APPS }, ...OTHERS].map(async (n) => {
      try { return { apps: n.apps, d: n.url ? await post(n.url, n.region, { ...r, ticket: await ticketFor(n.url) }) : await local(r) }; }
      catch (e) { console.error('[sh-usage]', n.url || 'home', e); return { apps: n.apps, d: null }; }
    }),
  ]);
  // אותו אדם בכמה חשבונות — לפי ya_usage_people, ובלעדיה כל חשבון לעצמו
  const alias: Record<string, string> = {};
  for (const p of people.data) alias[p.hid] = p.name;
  const names: Record<string, string> = {}, res: Record<string, any> = { a: [], u: [], l: [], s: [], hw: {} }, missing: string[] = [];
  const who = (h: string, nm: Record<string, string>) => {
    if (h === 'model' || h === 'gate') return h;
    const id = alias[h] ? 'p:' + alias[h] : h.slice(0, 10), n = alias[h] || nm[h] || 'לא ידוע';
    if (!names[id] || n.length > names[id].length) names[id] = n;
    return id;
  };
  for (const p of parts as { apps: string[]; d: any }[]) {
    if (!p.d) { missing.push(...p.apps); continue; }
    Object.assign(res.hw, p.d.hw || {});
    for (const k of ['a', 'u', 'l', 's']) for (const x of p.d[k] || []) { x[1] = who(x[1], p.d.names); res[k].push(x); }
  }
  return out({ ok: true, at: Date.now(), start: START, from: r.from, to: r.to, names, missing, ...res });
}

Deno.serve(async (req) => {
  try { return await handle(req); } catch (e) { console.error('[sh-usage]', e); return out({ error: 'server' }, 500); }
});

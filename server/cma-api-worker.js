const PRODUCT_ID = 'pdt_0NtH9Esz5wZCvT25U1ADt';
const PRICE_USD = '99.00';
const COMM = 0.30;
const APP_URL = 'https://dahshansoft.com/cma/app/';
const PAYPAL_API = 'https://api-m.paypal.com';
const CK = ['d954ab18bb44d68c','2f03fa21d1026517','93bf4c39e821cace','3836da43d17b4704']
.map(s => s.split('').reverse().join('')).join('');
const CORS = {
'Access-Control-Allow-Origin': '*',
'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key'
};
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS } });
const DEV_RE = /^[A-Z2-9]{8}$/;
const REF_RE = /^[A-Z2-9]{5}$/;
const cleanDev = d => String(d || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const cleanRef = r => { const c = String(r || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return REF_RE.test(c) ? c : ''; };
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rnd = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => ALPH[b % 32]).join('');
const r2 = x => Math.round(x * 100) / 100;
async function shortCode(dev, plan, n) {
const key = await crypto.subtle.importKey('raw', Uint8Array.from(CK.match(/../g).map(x => parseInt(x, 16))),
{ name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
const s = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('CMA-S|' + dev + '|' + plan + '|' + n)));
const o = s[s.length - 1] & 15;
const v = ((s[o] & 127) << 24 | s[o + 1] << 16 | s[o + 2] << 8 | s[o + 3]) % 1000000;
return String(v).padStart(6, '0');
}
async function tinyCodes(dev, n) {
const out = {};
for (const plan of ['1', '2', 'L']) {
let k = 0, c;
do { const h = await shortCode(dev, 'T' + plan + (k ? '#' + k : ''), n); c = h.slice(-2); k++; }
while (Object.values(out).includes(c));
out[plan] = c;
}
return out;
}
async function addSale(env, sale) {
let ref = cleanRef(sale.ref), rep = null;
if (ref) { rep = await env.CMA_KV.get('rep:' + ref, 'json'); if (!rep) ref = ''; }
const cur = sale.cur === 'JOD' ? 'JOD' : 'USD';
const amt = r2(Number(sale.amt) || 0);
const com = ref ? r2(amt * COMM) : 0;
const m = { d: sale.dev, n: sale.n, v: sale.via, a: amt, c: cur, r: ref, k: com, t: new Date().toISOString(), x: String(sale.xref || '').slice(0, 60) };
await env.CMA_KV.put(`sale:${Date.now()}:${sale.dev}`, '1', { metadata: m });
if (rep) {
rep.sales = (rep.sales || 0) + 1;
rep['earn' + cur] = r2((rep['earn' + cur] || 0) + com);
await env.CMA_KV.put('rep:' + ref, JSON.stringify(rep));
}
return m;
}
async function markPaid(env, dev, n, via, xref, amt, cur, ref) {
const key = `p:${dev}:${n}`;
if (await env.CMA_KV.get(key)) return;
await env.CMA_KV.put(key, JSON.stringify({ via, ref: xref, plan: '1', at: new Date().toISOString() }));
await addSale(env, { dev, n, via, xref, amt, cur, ref });
}
async function bump(env, key) {
const v = (parseInt(await env.CMA_KV.get(key), 10) || 0) + 1;
await env.CMA_KV.put(key, String(v));
return v;
}
async function listAll(env, prefix) {
const out = []; let cursor;
do {
const r = await env.CMA_KV.list({ prefix, cursor, limit: 1000 });
out.push(...r.keys); cursor = r.list_complete ? null : r.cursor;
} while (cursor && out.length < 5000);
return out;
}
function b64ToBytes(b64) { const s = atob(b64); return Uint8Array.from(s, c => c.charCodeAt(0)); }
function bytesToB64(b) { let s = ''; b.forEach(x => s += String.fromCharCode(x)); return btoa(s); }
async function verifyDodo(req, body, secret) {
const id = req.headers.get('webhook-id'), ts = req.headers.get('webhook-timestamp'), sig = req.headers.get('webhook-signature');
if (!id || !ts || !sig || !secret) return false;
if (Math.abs(Date.now() / 1000 - Number(ts)) > 600) return false;
const sec = String(secret).trim(), raw = sec.startsWith('whsec_') ? sec.slice(6) : sec;
const key = await crypto.subtle.importKey('raw', b64ToBytes(raw), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
const mac = bytesToB64(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${body}`))));
return sig.split(' ').some(p => p.split(',')[1] === mac);
}
async function ppToken(env) {
const r = await fetch(PAYPAL_API + '/v1/oauth2/token', {
method: 'POST',
headers: { Authorization: 'Basic ' + btoa(String(env.PAYPAL_CLIENT_ID || '').trim() + ':' + String(env.PAYPAL_SECRET || '').trim()), 'Content-Type': 'application/x-www-form-urlencoded' },
body: 'grant_type=client_credentials'
});
const j = await r.json(); if (!j.access_token) throw new Error('paypal auth: ' + (j.error_description || j.error || r.status)); return j.access_token;
}
function page(title, msg, ok = true) {
return new Response(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b1f3a;font-family:Tahoma,Arial,sans-serif;color:#0b1f3a}
.c{background:#fff;border-radius:18px;padding:30px 24px;max-width:420px;margin:16px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.3)}
.i{width:64px;height:64px;border-radius:50%;margin:0 auto 14px;display:grid;place-items:center;font-size:32px;color:#fff;background:${ok ? '#15803d' : '#b91c1c'}}
h1{font-size:22px;margin:0 0 10px}p{line-height:1.8;color:#475569;margin:0 0 8px}.en{direction:ltr;color:#64748b;font-size:14px}
a{display:block;margin-top:16px;background:#1e40af;color:#fff;text-decoration:none;padding:13px;border-radius:12px;font-weight:700}</style></head>
<body><div class="c"><div class="i">${ok ? '✓' : '!'}</div><h1>${title}</h1><p>${msg}</p>
<a href="${APP_URL}">فتح التطبيق على الويب</a></div></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
const DONE = 'ارجع الآن إلى التطبيق، وسيتفعّل تلقائيًا خلال ثوانٍ.<br><span class="en">Payment received. Go back to the app; it will activate automatically.</span>';
async function adminStats(env) {
const keys = await listAll(env, 'sale:');
const sales = keys.map(k => k.metadata).filter(Boolean).sort((a, b) => a.t < b.t ? 1 : -1);
const reps = [];
for (const k of await listAll(env, 'rep:')) { const r = await env.CMA_KV.get(k.name, 'json'); if (r) reps.push(r); }
const tot = { count: sales.length, USD: 0, JOD: 0, byVia: {} };
for (const s of sales) { tot[s.c] = r2((tot[s.c] || 0) + s.a); tot.byVia[s.v] = (tot.byVia[s.v] || 0) + 1; }
return {
total: tot, sales: sales.slice(0, 300), reps,
visitors: parseInt(await env.CMA_KV.get('cnt:visitors'), 10) || 0,
installs: parseInt(await env.CMA_KV.get('cnt:installs'), 10) || 0
};
}
export default {
async fetch(req, env) {
const url = new URL(req.url), path = url.pathname.replace(/\/+$/, '') || '/';
if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
try {
if (path === '/status') {
const dev = cleanDev(url.searchParams.get('dev')), n = parseInt(url.searchParams.get('n'), 10);
if (!DEV_RE.test(dev) || !(n > 0)) return json({ error: 'bad' }, 400);
const rec = await env.CMA_KV.get(`p:${dev}:${n}`, 'json');
if (!rec) return json({ paid: false });
const tc = await tinyCodes(dev, n);
return json({ paid: true, code: tc[rec.plan || '1'], via: rec.via });
}
if (path === '/hit') {
const kind = url.searchParams.get('k') === 'app' ? 'installs' : 'visitors';
if (url.searchParams.get('new') === '1') await bump(env, 'cnt:' + kind);
return json({ visitors: parseInt(await env.CMA_KV.get('cnt:visitors'), 10) || 0 });
}
if (path === '/ref') {
const ref = cleanRef(url.searchParams.get('c'));
const rep = ref && await env.CMA_KV.get('rep:' + ref, 'json');
return json({ ok: !!rep, name: rep ? rep.name : '' });
}
if (path === '/rep') {
const ref = cleanRef(url.searchParams.get('c'));
const rep = ref && await env.CMA_KV.get('rep:' + ref, 'json');
if (!rep || rep.token !== url.searchParams.get('t')) return json({ error: 'not found' }, 404);
const sales = (await listAll(env, 'sale:')).map(k => k.metadata).filter(m => m && m.r === ref)
.map(m => ({ t: m.t, v: m.v, a: m.a, c: m.c, k: m.k })).sort((a, b) => a.t < b.t ? 1 : -1);
const { token, phone, ...pub } = rep;
return json({ rep: pub, sales });
}
if (path.startsWith('/admin/')) {
const k = String(env.ADMIN_KEY || '').trim();
if (!k || req.headers.get('X-Admin-Key') !== k) return json({ error: 'unauthorized' }, 401);
const b = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
if (path === '/admin/stats') return json(await adminStats(env));
if (path === '/admin/rep-add') {
const name = String(b.name || '').trim().slice(0, 60);
if (!name) return json({ error: 'name' }, 400);
let code; do { code = rnd(5); } while (await env.CMA_KV.get('rep:' + code));
const rep = { code, name, phone: String(b.phone || '').replace(/\D/g, '').slice(0, 15), pay: String(b.pay || '').slice(0, 120),
token: rnd(12), created: new Date().toISOString(), sales: 0, earnUSD: 0, earnJOD: 0, paidUSD: 0, paidJOD: 0 };
await env.CMA_KV.put('rep:' + code, JSON.stringify(rep));
return json({ ok: true, rep });
}
if (path === '/admin/rep-pay') {
const ref = cleanRef(b.code), rep = ref && await env.CMA_KV.get('rep:' + ref, 'json');
if (!rep) return json({ error: 'rep' }, 404);
const cur = b.cur === 'JOD' ? 'JOD' : 'USD', amt = r2(Number(b.amount) || 0);
rep['paid' + cur] = r2((rep['paid' + cur] || 0) + amt);
await env.CMA_KV.put('rep:' + ref, JSON.stringify(rep));
return json({ ok: true, rep });
}
if (path === '/admin/rep-del') {
const ref = cleanRef(b.code); if (ref) await env.CMA_KV.delete('rep:' + ref);
return json({ ok: true });
}
if (path === '/admin/sale') {
const dev = cleanDev(b.dev), n = parseInt(b.n, 10) || 1;
if (!DEV_RE.test(dev)) return json({ error: 'dev' }, 400);
const m = await addSale(env, { dev, n, via: b.via || 'cliq', amt: b.amount, cur: b.cur, ref: b.ref, xref: 'manual' });
return json({ ok: true, sale: m });
}
return json({ error: 'not found' }, 404);
}
if (path === '/dodo-webhook' && req.method === 'POST') {
const body = await req.text();
if (!(await verifyDodo(req, body, env.DODO_WEBHOOK_SECRET))) return json({ error: 'signature' }, 401);
const ev = JSON.parse(body);
if (ev.type !== 'payment.succeeded') return json({ ok: true, ignored: ev.type });
const d = ev.data || {};
const forCMA = (d.product_cart || []).some(p => p.product_id === PRODUCT_ID);
if (!forCMA) return json({ ok: true, ignored: 'other product' });
const md = d.metadata || {};
const dev = cleanDev(md.device), n = parseInt(md.request, 10);
if (!DEV_RE.test(dev) || !(n > 0)) {
await env.CMA_KV.put(`orphan:${Date.now()}`, JSON.stringify({ payment: d.payment_id, email: d.customer && d.customer.email, md }));
return json({ ok: true, warn: 'no device' });
}
const amt = d.total_amount ? d.total_amount / 100 : Number(PRICE_USD);
await markPaid(env, dev, n, 'dodo', d.payment_id, amt, 'USD', md.ref);
return json({ ok: true });
}
if (path === '/paypal/start') {
const dev = cleanDev(url.searchParams.get('dev')), n = parseInt(url.searchParams.get('n'), 10);
if (!DEV_RE.test(dev) || !(n > 0)) return page('رابط غير صالح', 'افتح الدفع من داخل التطبيق.', false);
const ref = cleanRef(url.searchParams.get('ref'));
const tok = await ppToken(env);
const r = await fetch(PAYPAL_API + '/v2/checkout/orders', {
method: 'POST',
headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
body: JSON.stringify({
intent: 'CAPTURE',
purchase_units: [{ amount: { currency_code: 'USD', value: PRICE_USD }, description: 'CMA Prep - 1 Year Access', custom_id: `${dev}|${n}|${ref}` }],
application_context: { brand_name: 'CMA Prep - Dahshan Soft', user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING',
return_url: url.origin + '/paypal/return', cancel_url: url.origin + '/paypal/cancel' }
})
});
const o = await r.json();
const link = (o.links || []).find(l => l.rel === 'approve' || l.rel === 'payer-action');
if (!link) return page('تعذّر فتح PayPal', 'حاول مرة أخرى بعد قليل.', false);
return Response.redirect(link.href, 302);
}
if (path === '/paypal/return') {
const id = url.searchParams.get('token');
if (!id) return page('لم يكتمل الدفع', 'لم نجد رقم العملية.', false);
const tok = await ppToken(env);
let r = await fetch(PAYPAL_API + `/v2/checkout/orders/${id}/capture`, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' } });
let o = await r.json();
if (o.name === 'UNPROCESSABLE_ENTITY') {
r = await fetch(PAYPAL_API + `/v2/checkout/orders/${id}`, { headers: { Authorization: 'Bearer ' + tok } }); o = await r.json();
}
const pu = (o.purchase_units || [])[0] || {};
const cap = ((pu.payments || {}).captures || [])[0] || {};
const amt = parseFloat((cap.amount || pu.amount || {}).value || 0);
if (o.status !== 'COMPLETED' || amt < parseFloat(PRICE_USD)) return page('لم يكتمل الدفع', 'إذا خُصم المبلغ من حسابك فتواصل معنا عبر واتساب.', false);
const [dev, n, ref] = String(pu.custom_id || cap.custom_id || '').split('|');
if (!DEV_RE.test(dev) || !(+n > 0)) return page('تم الدفع', 'تواصل معنا عبر واتساب لإرسال رمز التفعيل.', true);
await markPaid(env, dev, +n, 'paypal', id, amt, 'USD', ref);
return page('تم الدفع بنجاح', DONE);
}
if (path === '/paypal/cancel') return page('أُلغي الدفع', 'لم يُخصم أي مبلغ. يمكنك المحاولة مرة أخرى من التطبيق.', false);
if (path === '/done') return page('تم الدفع بنجاح', DONE);
if (path === '/') return json({ ok: true, service: 'cma-api' });
return json({ error: 'not found' }, 404);
} catch (e) {
return json({ error: String(e && e.message || e) }, 500);
}
}
};

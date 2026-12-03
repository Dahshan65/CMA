/* =========================================================
   cma-api — التفعيل التلقائي لتطبيق «CMA بالعربي»
   Dahshan Soft — Cloudflare Worker
   ---------------------------------------------------------
   المتغيرات المطلوبة (Settings → Variables):
     KV binding:   CMA_KV               (KV namespace)
     Secret:       DODO_WEBHOOK_SECRET  (من Dodo → Developer → Webhooks)
     Secret:       PAYPAL_CLIENT_ID     (من developer.paypal.com → Apps → Live)
     Secret:       PAYPAL_SECRET
   ========================================================= */

const PRODUCT_ID = 'pdt_0NtH9Esz5wZCvT25U1ADt';   // منتج CMA في Dodo
const PRICE_USD  = '99.00';
const APP_URL    = 'https://dahshansoft.com/cma/app/';
const PAYPAL_API = 'https://api-m.paypal.com';

/* نفس مفتاح التطبيق لتوليد رمز التفعيل */
const CK = ['d954ab18bb44d68c','2f03fa21d1026517','93bf4c39e821cace','3836da43d17b4704']
  .map(s => s.split('').reverse().join('')).join('');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS } });
const DEV_RE = /^[A-Z2-9]{8}$/;
const cleanDev = d => String(d || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/* ---------- رمز التفعيل (مطابق للتطبيق) ---------- */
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

async function markPaid(env, dev, n, via, ref) {
  const key = `p:${dev}:${n}`;
  const rec = { via, ref, plan: '1', at: new Date().toISOString() };
  await env.CMA_KV.put(key, JSON.stringify(rec));
  await env.CMA_KV.put(`log:${Date.now()}:${dev}`, JSON.stringify({ dev, n, ...rec }), { expirationTtl: 60 * 60 * 24 * 400 });
}

/* ---------- Dodo: التحقق من توقيع الـ webhook (Standard Webhooks) ---------- */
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

/* ---------- PayPal ---------- */
async function ppToken(env) {
  const r = await fetch(PAYPAL_API + '/v1/oauth2/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(String(env.PAYPAL_CLIENT_ID || '').trim() + ':' + String(env.PAYPAL_SECRET || '').trim()), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials'
  });
  const j = await r.json(); if (!j.access_token) throw new Error('paypal auth: ' + (j.error_description || j.error || r.status)); return j.access_token;
}

/* ---------- صفحة نتيجة بسيطة ---------- */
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

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname.replace(/\/+$/, '') || '/';
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });

    try {
      /* حالة الدفع: يسأل عنها التطبيق كل بضع ثوانٍ */
      if (path === '/status') {
        const dev = cleanDev(url.searchParams.get('dev')), n = parseInt(url.searchParams.get('n'), 10);
        if (!DEV_RE.test(dev) || !(n > 0)) return json({ error: 'bad' }, 400);
        const rec = await env.CMA_KV.get(`p:${dev}:${n}`, 'json');
        if (!rec) return json({ paid: false });
        const tc = await tinyCodes(dev, n);
        return json({ paid: true, code: tc[rec.plan || '1'], via: rec.via });
      }

      /* Dodo → إشعار الدفع */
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
        await markPaid(env, dev, n, 'dodo', d.payment_id);
        return json({ ok: true });
      }

      /* PayPal: بدء الدفع ← تحويل إلى صفحة PayPal */
      if (path === '/paypal/start') {
        const dev = cleanDev(url.searchParams.get('dev')), n = parseInt(url.searchParams.get('n'), 10);
        if (!DEV_RE.test(dev) || !(n > 0)) return page('رابط غير صالح', 'افتح الدفع من داخل التطبيق.', false);
        const tok = await ppToken(env);
        const r = await fetch(PAYPAL_API + '/v2/checkout/orders', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            intent: 'CAPTURE',
            purchase_units: [{ amount: { currency_code: 'USD', value: PRICE_USD }, description: 'CMA Prep - 1 Year Access', custom_id: `${dev}|${n}` }],
            application_context: { brand_name: 'CMA Prep - Dahshan Soft', user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING',
              return_url: url.origin + '/paypal/return', cancel_url: url.origin + '/paypal/cancel' }
          })
        });
        const o = await r.json();
        const link = (o.links || []).find(l => l.rel === 'approve' || l.rel === 'payer-action');
        if (!link) return page('تعذّر فتح PayPal', 'حاول مرة أخرى بعد قليل.', false);
        return Response.redirect(link.href, 302);
      }

      /* PayPal: الرجوع بعد الموافقة ← تحصيل المبلغ وتسجيل التفعيل */
      if (path === '/paypal/return') {
        const id = url.searchParams.get('token');
        if (!id) return page('لم يكتمل الدفع', 'لم نجد رقم العملية.', false);
        const tok = await ppToken(env);
        let r = await fetch(PAYPAL_API + `/v2/checkout/orders/${id}/capture`, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' } });
        let o = await r.json();
        if (o.name === 'UNPROCESSABLE_ENTITY') { // ربما حُصّل مسبقًا
          r = await fetch(PAYPAL_API + `/v2/checkout/orders/${id}`, { headers: { Authorization: 'Bearer ' + tok } }); o = await r.json();
        }
        const pu = (o.purchase_units || [])[0] || {};
        const cap = ((pu.payments || {}).captures || [])[0] || {};
        const amt = parseFloat((cap.amount || pu.amount || {}).value || 0);
        if (o.status !== 'COMPLETED' || amt < parseFloat(PRICE_USD)) return page('لم يكتمل الدفع', 'إذا خُصم المبلغ من حسابك فتواصل معنا عبر واتساب.', false);
        const [dev, n] = String(pu.custom_id || cap.custom_id || '').split('|');
        if (!DEV_RE.test(dev) || !(+n > 0)) return page('تم الدفع', 'تواصل معنا عبر واتساب لإرسال رمز التفعيل.', true);
        await markPaid(env, dev, +n, 'paypal', id);
        return page('تم الدفع بنجاح', 'ارجع الآن إلى التطبيق، وسيتفعّل تلقائيًا خلال ثوانٍ.<br><span class="en">Payment received. Go back to the app; it will activate automatically.</span>');
      }
      if (path === '/paypal/cancel') return page('أُلغي الدفع', 'لم يُخصم أي مبلغ. يمكنك المحاولة مرة أخرى من التطبيق.', false);

      /* بعد الدفع بالبطاقة في Dodo */
      if (path === '/done') return page('تم الدفع بنجاح', 'ارجع الآن إلى التطبيق، وسيتفعّل تلقائيًا خلال ثوانٍ.<br><span class="en">Payment received. Go back to the app; it will activate automatically.</span>');

      if (path === '/') return json({ ok: true, service: 'cma-api' });
      return json({ error: 'not found' }, 404);
    } catch (e) {
      return json({ error: String(e && e.message || e) }, 500);
    }
  }
};

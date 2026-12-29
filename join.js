// דף הרשמה עצמית: מדביקים מפתח Gemini, והוא נבדק ומאושר אוטומטית
const crypto = require('crypto');
const env = process.env;
const secret = () => crypto.createHash('sha256').update('keys:' + env.ADMIN_PASSWORD).digest();

// המפתח נשמר מוצפן בקובץ המשתמשים בימות, ולא בגיטהב
function seal(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', secret(), iv);
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64');
}
function unseal(sealed) {
  if (!sealed || !env.ADMIN_PASSWORD) return '';
  try {
    const b = Buffer.from(sealed, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', secret(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch { return ''; }
}

const PAGE = `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>הצטרפות לקו</title>
<style>
:root{color-scheme:light dark;--bg:#eef2ff;--card:#fff;--text:#111827;--soft:#6b7280;--line:#e5e7eb;--main:#4f46e5;--safe:#047857;--safebg:#ecfdf5}
@media (prefers-color-scheme:dark){:root{--bg:#0f172a;--card:#1e293b;--text:#f1f5f9;--soft:#94a3b8;--line:#334155;--main:#6366f1;--safe:#6ee7b7;--safebg:#064e3b}}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,Arial,sans-serif;background:var(--bg);color:var(--text);line-height:1.5}
header{background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;text-align:center;padding:32px 16px 64px}
header h1{margin:0;font-size:28px}header p{margin:8px auto 0;max-width:380px}
.badge{display:inline-block;margin-top:14px;background:#047857;padding:6px 16px;border-radius:99px;font-weight:bold}
main{max-width:440px;margin:-40px auto 24px;padding:0 14px}
.card{background:var(--card);border-radius:16px;padding:20px;margin-bottom:14px;box-shadow:0 6px 24px rgba(0,0,0,.12)}
h2{font-size:19px;margin:0 0 12px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.item{border:1px solid var(--line);border-radius:12px;padding:12px;text-align:center;font-size:14px}.item b{display:block;font-size:26px}
.safe{background:var(--safebg);border:2px solid var(--safe)}.safe h2{color:var(--safe);margin-bottom:4px}.safe p{margin:0}
ol{margin:0;padding-inline-start:22px}li{margin:6px 0}
label{display:block;font-size:14px;color:var(--soft);margin:12px 0 4px}
input{width:100%;padding:13px;font-size:16px;border:1px solid var(--line);border-radius:10px;background:transparent;color:inherit}
input:focus,button:focus-visible,a:focus-visible{outline:3px solid var(--main);outline-offset:1px}
.agree{display:flex;gap:10px;align-items:flex-start}.agree input{width:20px;height:20px;flex:none}
button{width:100%;padding:14px;margin-top:14px;font-size:17px;font-weight:bold;border:0;border-radius:10px;background:var(--main);color:#fff;cursor:pointer}
button.ghost{background:none;color:var(--main);font-size:14px;padding:6px;margin-top:4px}button:disabled{opacity:.6}
.link{display:block;text-align:center;padding:13px;border:2px solid var(--main);border-radius:10px;color:inherit;text-decoration:none;font-weight:bold}
.small{display:block;text-align:center;margin-top:10px;font-size:14px;color:var(--soft)}
#msg{display:none;padding:12px;border-radius:10px;font-weight:bold;text-align:center;border:2px solid #dc2626}#msg.show{display:block}#msg.ok{border-color:var(--safe);background:var(--safebg)}
</style></head>
<body>
<header><h1>📞 הצטרפות לקו</h1><p>מדברים בקול עם עוזר חכם. מדביקים מפתח Gemini ומקבלים גישה.</p><span class="badge">🛡️ קו מסונן</span></header>
<main>
<section class="card"><h2>מה מקבלים?</h2><div class="grid">
<div class="item"><b>⏱️</b>10 דקות בכל יום</div><div class="item"><b>👋</b>פנייה אישית בשמכם</div>
<div class="item"><b>🎙️</b>בחירת קול וסגנון</div><div class="item"><b>🔎</b>חיפוש מידע והודעות</div></div></section>
<section class="card safe"><h2>🛡️ הקו מסונן</h2><p>הבוט מונחה לדבר בשפה נקייה וצנועה בלבד, גם בחיפוש באינטרנט.</p></section>
<section class="card"><h2>שלב 1: מוציאים מפתח</h2>
<a class="link" href="https://zygy-setup-html.vercel.app/" target="_blank" rel="noopener">🔑 להוצאת מפתח</a>
<a class="small" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">או ישירות באתר של Google</a></section>
<section class="card"><h2>שלב 2: מצטרפים</h2>
<label for="name">השם שלך</label><input id="name" maxlength="40" autocomplete="name">
<label for="phone">מספר הטלפון שממנו תתקשרו</label><input id="phone" inputmode="tel" dir="ltr" autocomplete="tel" placeholder="05XXXXXXXX">
<label for="key">מפתח API</label><input id="key" type="password" dir="ltr" autocomplete="off">
<button type="button" class="ghost" id="eye">הצגת המפתח</button>
<label class="agree"><input id="agree" type="checkbox"><span>אני מסכים שהמפתח יישמר מוצפן במערכת הקו וישמש לשיחות שלי. אפשר לבטל אותו בכל עת ב-Google AI Studio.</span></label>
<button type="button" id="go">בדיקה והצטרפות</button>
<p id="msg" role="status"></p></section>
<section class="card"><h2>כניסת מנהל</h2>
<label for="code">קוד מנהל</label><input id="code" type="password" dir="ltr" autocomplete="off">
<button type="button" id="list">הצגת כל מי שהוסיף מפתח</button>
<ol id="people"></ol></section>
</main>
<script>
const $ = id => document.getElementById(id);
const show = (text, ok) => { $('msg').textContent = text; $('msg').className = 'show' + (ok ? ' ok' : ''); };
$('eye').onclick = () => {
  const hidden = $('key').type === 'password';
  $('key').type = hidden ? 'text' : 'password';
  $('eye').textContent = hidden ? 'הסתרת המפתח' : 'הצגת המפתח';
};
$('go').onclick = async () => {
  if (!$('agree').checked) return show('יש לאשר את שמירת המפתח.');
  $('go').disabled = true; $('go').textContent = 'בודק...';
  try {
    const r = await fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: $('name').value, phone: $('phone').value, key: $('key').value.trim() }) });
    show((await r.json()).message, r.ok);
    if (r.ok) $('key').value = '';
  } catch { show('אין תקשורת, נסו שוב.'); }
  $('go').disabled = false; $('go').textContent = 'בדיקה והצטרפות';
};
$('list').onclick = async () => {
  const box = $('people'); box.textContent = 'טוען...';
  try {
    const r = await fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'list', code: $('code').value }) });
    const d = await r.json();
    box.textContent = '';
    if (!r.ok) { box.textContent = d.message; return; }
    if (!d.people.length) box.textContent = 'אין עדיין נרשמים.';
    for (const p of d.people) { const li = document.createElement('li'); li.textContent = p.name + ' · ' + p.phone + ' · ' + p.status + (p.joined ? ' · ' + p.joined : ''); box.append(li); }
  } catch { box.textContent = 'אין תקשורת, נסו שוב.'; }
};
</script></body></html>`;

module.exports = ({ store, log }) => {
  const tries = new Map();
  const tooMany = ip => {
    const now = Date.now(), list = (tries.get(ip) || []).filter(t => now - t < 3600000);
    list.push(now);
    tries.set(ip, list);
    return list.length > 8;
  };

  return async (req, res) => {
    const send = (code, body, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    const fail = (message, code = 400) => send(code, { message });
    if (!env.ADMIN_PASSWORD) return fail('ההרשמה אינה זמינה.', 503);
    if (req.method !== 'POST') return send(200, PAGE, 'text/html');
    try {
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return fail('בקשה לא תקינה.');
      if (tooMany(String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0])) return fail('יותר מדי ניסיונות, נסו בעוד שעה.', 429);
      let text = '';
      for await (const chunk of req) if ((text += chunk).length > 2000) return fail('בקשה גדולה מדי.');
      const d = JSON.parse(text);
      if (d.action === 'list') {
        const h = s => crypto.createHash('sha256').update(String(s)).digest();
        if (!crypto.timingSafeEqual(h(d.code || ''), h(env.ADMIN_CODE || env.ADMIN_PASSWORD))) return fail('קוד שגוי.', 403);
        const people = Object.entries(await store.load()).filter(([, u]) => u.key).map(([phone, u]) => ({
          phone, name: u.name || 'ללא שם', status: u.status === 'banned' || u.until > Date.now() ? 'חסום' : 'פעיל',
          joined: u.joined ? new Date(u.joined).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' }) : ''
        }));
        return send(200, { people });
      }
      const phone = String(d.phone || '').replace(/\D/g, '').replace(/^972/, '0');
      const name = String(d.name || '').replace(/[^\p{L}\p{M} '\-׳״]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
      const key = String(d.key || '').trim();
      if (!name) return fail('כתבו את שמכם.');
      if (!/^0\d{8,9}$/.test(phone)) return fail('מספר הטלפון לא תקין.');
      if (!/^[\w.\-]{20,200}$/.test(key)) return fail('זה לא נראה כמו מפתח API.');

      const check = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(15000) });
      if (!check.ok) return fail('המפתח לא עבר את הבדיקה. ודאו שהעתקתם את כולו.');

      const keyId = crypto.createHash('sha256').update(key).digest('hex');
      const all = await store.load(), u = all[phone];
      // חסום נשאר חסום, ומפתח קיים לא מוחלף דרך האתר
      if (u && (u.status === 'banned' || u.until > Date.now())) return fail('המספר הזה חסום בקו.', 403);
      if (u?.key) return fail('למספר הזה כבר רשום מפתח. להחלפה פנו למנהל.', 409);
      if (Object.values(all).some(x => x.keyId === keyId)) return fail('המפתח הזה כבר רשום למספר אחר.', 409);

      await store.update(phone, { name: u?.name || name, status: 'ok', until: 0, key: seal(key), keyId, joined: Date.now() });
      log('משתמש חדש או מפתח חדש מהאתר: ' + phone);
      send(200, { message: 'אושר! אפשר להתקשר לקו, 10 דקות בכל יום.' });
    } catch (e) {
      log('שגיאת הרשמה מהאתר: ' + e.message);
      fail('אירעה תקלה, נסו שוב מאוחר יותר.', 500);
    }
  };
};
module.exports.unseal = unseal;

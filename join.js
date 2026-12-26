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
<style>body{font-family:Arial,sans-serif;background:#f3f4f6;margin:0;padding:16px}main{max-width:420px;margin:auto;background:#fff;padding:20px;border-radius:12px}
input,button{width:100%;box-sizing:border-box;padding:12px;margin:6px 0;font-size:16px;border:1px solid #ccc;border-radius:8px}
input[type=checkbox]{width:auto}.box{background:#eff6ff;border-radius:8px;padding:4px 14px;margin:12px 0}.safe{background:#ecfdf5;border:2px solid #059669}li{margin:6px 0}button{background:#1d4ed8;color:#fff;border:0}#msg{font-weight:bold}a{color:#1d4ed8}</style></head>
<body><main>
<h1>הצטרפות לקו</h1>
<p>קו טלפוני שבו מדברים בקול עם עוזר חכם. מדביקים מפתח API של Gemini, ומקבלים גישה לקו.</p>
<div class="box safe"><p><strong>🛡️ הקו מסונן</strong><br>הבוט מונחה לדבר בשפה נקייה וצנועה בלבד, גם בחיפוש באינטרנט.</p></div>
<div class="box"><p><strong>מה מקבלים?</strong></p><ul>
<li>10 דקות שיחה בכל יום.</li>
<li>הבוט פונה אליכם בשמכם.</li>
<li>בחירת קול, סגנון ואורך התשובות.</li>
<li>חיפוש מידע עדכני ושליחת הודעות למשתמשי הקו.</li>
</ul></div>
<div class="box"><p><strong>איך מצטרפים?</strong></p><ol>
<li>מוציאים מפתח (הקישור בתחתית הדף).</li>
<li>ממלאים שם ומספר טלפון ומדביקים את המפתח.</li>
<li>אחרי האישור מתקשרים לקו.</li>
</ol></div>
<input id="name" placeholder="השם שלך" maxlength="40">
<input id="phone" placeholder="מספר הטלפון שממנו תתקשרו" inputmode="tel" dir="ltr">
<input id="key" type="password" placeholder="מפתח API" autocomplete="off" dir="ltr">
<label><input id="agree" type="checkbox"> אני מסכים שהמפתח יישמר מוצפן במערכת הקו וישמש לשיחות שלי. אפשר לבטל אותו בכל עת ב-Google AI Studio.</label>
<button id="go">בדיקה והצטרפות</button>
<p id="msg"></p>
<p>אין לכם מפתח?</p>
<p><a href="https://zygy-setup-html.vercel.app/" target="_blank" rel="noopener">להוצאת מפתח לחצו כאן</a></p>
<p><a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">או ישירות באתר של Google</a></p>
</main>
<script>
const $ = id => document.getElementById(id);
$('go').onclick = async () => {
  if (!$('agree').checked) return void ($('msg').textContent = 'יש לאשר את שמירת המפתח.');
  $('go').disabled = true; $('msg').textContent = 'בודק...';
  try {
    const r = await fetch('/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: $('name').value, phone: $('phone').value, key: $('key').value.trim() }) });
    $('msg').textContent = (await r.json()).message;
    if (r.ok) $('key').value = '';
  } catch { $('msg').textContent = 'אין תקשורת, נסו שוב.'; }
  $('go').disabled = false;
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

      await store.update(phone, { name: u?.name || name, status: 'ok', until: 0, key: seal(key), keyId });
      log('משתמש חדש או מפתח חדש מהאתר: ' + phone);
      send(200, { message: 'אושר! אפשר להתקשר לקו, 10 דקות בכל יום.' });
    } catch (e) {
      log('שגיאת הרשמה מהאתר: ' + e.message);
      fail('אירעה תקלה, נסו שוב מאוחר יותר.', 500);
    }
  };
};
module.exports.unseal = unseal;

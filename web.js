const crypto = require('crypto');
const env = process.env;
const MOODS = { 'רגיל': 'ידידותי וענייני', 'עצבני': 'עצבני וחסר סבלנות, רוטן ומתלונן, בלי קללות', 'שמח': 'שמח ונלהב', 'רגוע': 'רגוע ואיטי', 'ציני': 'ציני ועוקצני', 'מצחיק': 'מצחיק, בבדיחות נקיות', 'רשמי': 'רשמי ומנומס' };
const FIELDS = [['botName', 'שם הבוט'], ['greeting', 'משפט פתיחה'], ['mood', 'מצב רוח', Object.keys(MOODS)], ['instr', 'הנחיה לבוט', 'area'], ['info', 'מידע שהבוט צריך לדעת', 'area'], ['len', 'אורך תשובות', ['משפט אחד', 'עד שלושה משפטים', 'מפורט']], ['lang', 'שפה', ['עברית', 'אנגלית', 'יידיש']], ['voice', 'קול', ['Puck', 'Charon', 'Fenrir', 'Orus']], ['temperature', 'יצירתיות (0 עד 2)', 'number'], ['silenceMs', 'המתנה לפני תשובה (אלפיות שנייה)', 'number'], ['maxMinutes', 'אורך שיחה מרבי (דקות)', 'number'], ['dailyMinutes', 'דקות ביום לכל משתמש', 'number'], ['interrupt', 'אפשר לקטוע את הבוט', 'bool'], ['search', 'חיפוש באינטרנט', 'bool'], ['searchWord', 'חיפוש רק במילה אינטרנט', 'bool'], ['searchMax', 'חיפושים מרביים בשיחה', 'number'], ['searchTopics', 'נושאים מותרים לחיפוש'], ['callerId', 'מספר מוציא לצינתוק (מספר המערכת בימות)']];
const prompt = c => ['אתה בשיחת טלפון.', c.botName && 'שמך ' + c.botName + '.', c.mood && 'מצב הרוח שלך: ' + MOODS[c.mood] + '. הישאר בו מתחילת השיחה ועד סופה.', 'דבר בשפה נקייה וצנועה בלבד.', c.lang && 'שפה: ' + c.lang + '.', c.len && 'אורך תשובות: ' + c.len + '.', c.instr, c.info && 'מידע שאתה יודע: ' + c.info].filter(Boolean).join('\n');

const PAGE = `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ניהול הקו</title>
<style>:root{color-scheme:light dark;--bg:#f3f5f9;--card:#fff;--text:#1b2333;--muted:#667085;--line:#e1e5ee;--a:#4f46e5;--a2:#7c3aed;--soft:#eef0ff}
@media (prefers-color-scheme:dark){:root{--bg:#0f1420;--card:#181f2e;--text:#e8ebf4;--muted:#9aa4bb;--line:#2b3447;--a:#6366f1;--a2:#8b5cf6;--soft:#252c48}}
*{box-sizing:border-box}body{font-family:system-ui,'Segoe UI',Arial,sans-serif;background:var(--bg);color:var(--text);margin:0 auto;padding:1rem;line-height:1.6}
h1{font-size:1.5rem;color:#fff;background:linear-gradient(135deg,var(--a),var(--a2));padding:1.2rem 1.4rem;border-radius:16px;margin:0 0 1rem}
h2{font-size:1.15rem}label{display:block;margin-top:.8rem;font-weight:600;font-size:.95rem}
input,select,textarea{width:100%;padding:.65rem .8rem;font:inherit;background:var(--card);color:var(--text);border:1px solid var(--line);border-radius:10px}
input[type=checkbox]{width:1.1rem;height:1.1rem;margin-inline-end:.5rem;accent-color:var(--a);vertical-align:middle}
button{font:inherit;font-weight:600;cursor:pointer;border:0;border-radius:10px;padding:.6rem 1rem;background:var(--a);color:#fff}button:hover{filter:brightness(1.1)}button:disabled{opacity:.5}
:focus-visible{outline:3px solid #f59e0b}
body{max-width:52rem}textarea{min-height:6rem}
section{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:1rem 1.2rem;margin-bottom:1rem}section h2{margin:0 0 .6rem}
#msg:not(:empty){background:var(--soft);border-radius:10px;padding:.7rem 1rem}
.bar{display:flex;flex-wrap:wrap;gap:.4rem;margin:.6rem 0}.filters{display:grid;grid-template-columns:2fr 1fr;gap:.5rem}
#stats{color:var(--muted)}.u{border:1px solid var(--line);border-radius:12px;padding:.8rem;margin-top:.6rem}
.u button{background:var(--soft);color:var(--text);font-size:.85rem;padding:.35rem .7rem;margin:.4rem 0 0 .35rem}
.u small{color:var(--muted);display:block}.u div:first-child{font-weight:600}
#form{display:grid;grid-template-columns:repeat(auto-fit,minmax(15rem,1fr));gap:0 1rem;align-items:end}#save{width:100%;margin-top:1rem}
pre{white-space:pre-wrap;word-break:break-word;background:#0b1020;color:#cbd5e1;border-radius:10px;padding:.8rem;max-height:20rem;overflow:auto;direction:rtl;font-size:.8rem}</style>
<h1>ניהול הקו</h1><p id="msg" role="status"></p><section><h2>👥 משתמשים</h2><p id="stats"></p><div class="filters">
<input id="q" placeholder="חיפוש לפי שם או מספר"><select id="flt"><option value="">כולם</option><option value="pending">ממתינים</option><option value="ok">מאושרים</option><option value="banned">חסומים</option></select></div><div class="bar">
<button id="add">הוסף משתמש</button><button id="all">הודעה לכולם</button><button id="export">ייצוא לקובץ</button><button id="refresh">רענן</button></div><div id="users"></div></section><section><h2>⚙️ הגדרות הבוט</h2><div id="form"></div><button id="save">שמור הגדרות</button></section><section><h2>📋 יומן</h2><pre id="log"></pre></section>
<script>
const $ = id => document.getElementById(id);
const el = (tag, text) => { const e = document.createElement(tag); if (text) e.textContent = text; return e; };
const api = async body => {
  const r = await fetch('/api', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const d = await r.json();
  if (!r.ok) throw new Error(d.error);
  return d;
};
const fail = e => { $('msg').textContent = 'שגיאה: ' + e.message; };
const STATUS = { pending: 'ממתין לאישור', ok: 'מאושר', banned: 'חסום' };
let data = {};
const run = async body => { try { users((await api(body)).users); $('msg').textContent = 'בוצע.'; } catch (e) { fail(e); } };
function users(all) {
  data = all;
  const list = Object.entries(all), count = s => list.filter(([, u]) => u.status === s).length;
  $('stats').textContent = 'סך הכל ' + list.length + ', ממתינים ' + count('pending') + ', מאושרים ' + count('ok') + ', חסומים ' + count('banned');
  $('users').replaceChildren();
  for (const [phone, u] of list.filter(([p, u]) => (p + ' ' + (u.name || '')).includes($('q').value.trim()) && (!$('flt').value || u.status === $('flt').value))) {
    const row = el('div'); row.className = 'u';
    const banned = u.until > Date.now() ? ' (מורחק עד ' + new Date(u.until).toLocaleString('he-IL') + ')' : '';
    row.append(el('div', (u.name || '') + ' | ' + phone + ' | ' + (STATUS[u.status] || '') + banned + (u.reason ? ' | ' + u.reason : '')));
    row.append(el('small', 'צינתוק: ' + (u.tz ? 'כן' : 'לא') + ' | דקות שנוצלו: ' + Math.ceil((u.used || 0) / 60) + (u.day ? ' (' + u.day + ')' : '')));
    for (const m of u.msgs || []) row.append(el('div', 'ממתינה מאת ' + m.from + ': ' + m.text));
    const add = (text, action, ask) => {
      const b = el('button', text);
      b.onclick = async () => {
        const n = ask ? Number(prompt(ask)) : 0;
        if ((ask && !(n > 0)) || (action === 'delete' && !confirm('למחוק את ' + phone + '?'))) return;
        try { users((await api({ action, phone, n })).users); $('msg').textContent = 'נשמר.'; } catch (e) { fail(e); }
      };
      row.append(b);
    };
    add('אשר / בטל הרחקה', 'ok'); add('הרחק לזמן', 'temp', 'לכמה שעות?'); add('חסום לצמיתות', 'ban'); add('הוסף דקות להיום', 'minutes', 'כמה דקות?'); add('מחק', 'delete');
    const text = (label, action, q) => {
      const b = el('button', label);
      b.onclick = () => { const t = (prompt(q) || '').trim(); if (t) run({ action, phone, text: t }); };
      row.append(b);
    };
    text('שנה שם', 'rename', 'שם חדש:'); text('שלח הודעה', 'send', 'תוכן ההודעה:');
    add('צנתק', 'ring'); add('מחק הודעות', 'clear'); add('אפס דקות', 'reset');
    $('users').append(row);
  }
  if (!$('users').children.length) $('users').textContent = 'אין משתמשים להצגה.';
}
$('q').oninput = $('flt').onchange = () => users(data);
$('refresh').onclick = async () => { try { const d = await api(); users(d.users); $('log').textContent = d.logs; $('msg').textContent = d.error ? 'שגיאה: ' + d.error : ''; } catch (e) { fail(e); } };
$('add').onclick = () => {
  const phone = (prompt('מספר טלפון:') || '').replace(/\D/g, ''), text = phone && (prompt('שם:') || '').trim();
  if (text) run({ action: 'add', phone, text });
};
$('all').onclick = () => { const text = (prompt('הודעה לכל המאושרים:') || '').trim(); if (text) run({ action: 'broadcast', text }); };
$('export').onclick = () => {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = 'users.json';
  a.click();
};
api().then(d => {
  users(d.users); $('log').textContent = d.logs;
  if (d.error) fail(new Error(d.error));
  for (const [id, text, type] of d.fields) {
    const label = el('label'), input = el(type === 'area' ? 'textarea' : Array.isArray(type) ? 'select' : 'input');
    input.id = id;
    if (Array.isArray(type)) for (const v of type) input.add(new Option(v, v));
    if (type === 'number') { input.type = 'number'; input.step = 'any'; }
    if (type === 'bool') { input.type = 'checkbox'; input.checked = !!d.config[id]; label.append(input, text); }
    else { if (d.config[id] !== undefined) input.value = d.config[id]; label.append(text, input); }
    $('form').append(label);
  }
  $('save').onclick = async () => {
    const config = {};
    for (const [id, , type] of d.fields) config[id] = type === 'bool' ? $(id).checked : type === 'number' ? Number($(id).value) : $(id).value;
    try { await api({ action: 'config', config }); $('msg').textContent = 'ההגדרות נשמרו ויחולו מהשיחה הבאה.'; scrollTo(0, 0); } catch (e) { fail(e); }
  };
}).catch(fail);
</script>`;

module.exports = ({ store, CFG, logs, apply, log }) => {
  const defaults = { mood: 'רגיל', len: 'עד שלושה משפטים', lang: 'עברית', voice: 'Puck', temperature: 1, silenceMs: 0, maxMinutes: 5, dailyMinutes: 10, interrupt: true, search: false, searchWord: true, searchMax: 3 };
  const set = c => { Object.assign(CFG, c, { prompt: prompt(c) }); apply(); };
  const loadCfg = n => store.readConfig().then(c => c && set(c)).catch(e => { log('טעינת הגדרות נכשלה: ' + e.message); if (n < 5) setTimeout(loadCfg, 5000, n + 1).unref(); });
  loadCfg(1);
  const hash = v => crypto.createHash('sha256').update(v).digest();

  return async (req, res) => {
    const send = (code, body, type = 'application/json', extra) => { res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store', ...extra }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    if (!env.ADMIN_PASSWORD) return send(200, 'השרת פועל. לניהול הוסף ב-Render את המשתנה ADMIN_PASSWORD.', 'text/plain');
    let given = Buffer.from((req.headers.authorization || '').slice(6), 'base64').toString();
    if (!env.ADMIN_USER) given = given.replace(/^[^:]*:/, '');
    if (!crypto.timingSafeEqual(hash(given), hash(env.ADMIN_USER ? env.ADMIN_USER + ':' + env.ADMIN_PASSWORD : env.ADMIN_PASSWORD))) {
      return setTimeout(() => send(401, 'נדרשת סיסמה', 'text/plain', { 'WWW-Authenticate': 'Basic realm="admin", charset="UTF-8"' }), 800);
    }
    try {
      if (req.url === '/') return send(200, PAGE, 'text/html');
      if (req.url !== '/api') return send(404, { error: 'לא נמצא' });
      if (req.method !== 'POST') {
        let users = {}, error = '';
        try { users = await store.load(); } catch (e) { error = e.message; }
        return send(200, { users, error, config: { ...defaults, ...CFG }, fields: FIELDS, logs: logs.join('\n') });
      }
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(400, { error: 'בקשה לא תקינה' });
      let text = '';
      for await (const chunk of req) if ((text += chunk).length > 20000) throw new Error('גדול מדי');
      const { action, phone, n, config, text: msg } = JSON.parse(text);
      const body = String(msg || '').slice(0, 500);
      if (action === 'config') {
        const clean = {};
        for (const [id] of FIELDS) if (config[id] !== undefined) clean[id] = config[id];
        if (!MOODS[clean.mood]) clean.mood = 'רגיל';
        await store.writeConfig(clean);
        set(clean);
        return send(200, {});
      }
      const all = await store.load();
      if (action === 'add') {
        if (!/^0\d{8,9}$/.test(phone) || !body) throw new Error('מספר או שם לא תקינים');
        await store.update(phone, { name: body, status: 'ok', until: 0 });
        return send(200, { users: await store.load() });
      }
      if (action === 'broadcast') {
        for (const [p, u] of Object.entries(all)) if (u.status === 'ok' && body) await store.deliver(p, 'המנהל', body);
        return send(200, { users: await store.load() });
      }
      if (!all[phone]) throw new Error('משתמש לא נמצא');
      if (action === 'rename' && body) await store.update(phone, { name: body });
      if (action === 'send' && body) await store.deliver(phone, 'המנהל', body);
      if (action === 'ring') await store.tzintuk(phone);
      if (action === 'clear') await store.update(phone, { msgs: [] });
      if (action === 'reset') await store.update(phone, { used: 0, bonus: 0 });
      if (action === 'ok') await store.update(phone, { status: 'ok', until: 0 });
      if (action === 'ban') await store.update(phone, { status: 'banned', until: 0 });
      if (action === 'temp' && n > 0) await store.update(phone, { status: 'ok', until: Date.now() + n * 3600000 });
      if (action === 'minutes' && n > 0) await store.addMinutes(phone, n);
      if (action === 'delete') await store.remove(phone);
      send(200, { users: await store.load() });
    } catch (e) {
      send(500, { error: e.message });
    }
  };
};

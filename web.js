const crypto = require('crypto');
const env = process.env;
const MOODS = { 'רגיל': 'ידידותי וענייני', 'עצבני': 'עצבני וחסר סבלנות, רוטן ומתלונן, בלי קללות', 'שמח': 'שמח ונלהב', 'רגוע': 'רגוע ואיטי', 'ציני': 'ציני ועוקצני', 'מצחיק': 'מצחיק, בבדיחות נקיות', 'רשמי': 'רשמי ומנומס' };
const FIELDS = [['botName', 'שם הבוט'], ['greeting', 'משפט פתיחה'], ['mood', 'מצב רוח', Object.keys(MOODS)], ['instr', 'הנחיה לבוט', 'area'], ['info', 'מידע שהבוט צריך לדעת', 'area'], ['len', 'אורך תשובות', ['משפט אחד', 'עד שלושה משפטים', 'מפורט']], ['lang', 'שפה', ['עברית', 'אנגלית', 'יידיש']], ['voice', 'קול', ['Puck', 'Charon', 'Fenrir', 'Orus']], ['temperature', 'יצירתיות (0 עד 2)', 'number'], ['silenceMs', 'המתנה לפני תשובה (אלפיות שנייה)', 'number'], ['maxMinutes', 'אורך שיחה מרבי (דקות)', 'number'], ['dailyMinutes', 'דקות ביום לכל משתמש', 'number'], ['interrupt', 'אפשר לקטוע את הבוט', 'bool'], ['search', 'חיפוש באינטרנט', 'bool'], ['searchWord', 'חיפוש רק במילה אינטרנט', 'bool'], ['searchMax', 'חיפושים מרביים בשיחה', 'number'], ['searchTopics', 'נושאים מותרים לחיפוש']];
const prompt = c => ['אתה בשיחת טלפון.', c.botName && 'שמך ' + c.botName + '.', c.mood && 'מצב הרוח שלך: ' + MOODS[c.mood] + '. הישאר בו מתחילת השיחה ועד סופה.', 'דבר בשפה נקייה וצנועה בלבד.', c.lang && 'שפה: ' + c.lang + '.', c.len && 'אורך תשובות: ' + c.len + '.', c.instr, c.info && 'מידע שאתה יודע: ' + c.info].filter(Boolean).join('\n');

const PAGE = `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ניהול הקו</title>
<style>:root{color-scheme:light dark}body{font-family:Arial,sans-serif;max-width:44rem;margin:auto;padding:1rem}label{display:block;margin-top:.7rem}input,select,textarea{box-sizing:border-box;width:100%;padding:.5rem;font-size:1rem}input[type=checkbox]{width:auto;margin-inline-end:.5rem}button{margin:.2rem;padding:.5rem .8rem}.u{border-bottom:1px solid #8886;padding:.6rem 0}pre{white-space:pre-wrap}</style>
<h1>ניהול הקו</h1><p id="msg" role="status"></p><h2>משתמשים</h2><div id="users"></div><h2>הגדרות הבוט</h2><div id="form"></div><button id="save">שמור הגדרות</button><h2>יומן</h2><pre id="log"></pre>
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
function users(all) {
  $('users').replaceChildren();
  for (const [phone, u] of Object.entries(all)) {
    const row = el('div'); row.className = 'u';
    const banned = u.until > Date.now() ? ' (מורחק עד ' + new Date(u.until).toLocaleString('he-IL') + ')' : '';
    row.append(el('div', (u.name || '') + ' | ' + phone + ' | ' + (STATUS[u.status] || '') + banned + (u.reason ? ' | ' + u.reason : '')));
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
    $('users').append(row);
  }
  if (!Object.keys(all).length) $('users').textContent = 'אין עדיין משתמשים.';
}
api().then(d => {
  users(d.users); $('log').textContent = d.logs;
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
  store.readConfig().then(c => c && set(c)).catch(e => log('טעינת הגדרות נכשלה: ' + e.message));
  const hash = v => crypto.createHash('sha256').update(v).digest();

  return async (req, res) => {
    const send = (code, body, type = 'application/json', extra) => { res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store', ...extra }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    if (!env.ADMIN_PASSWORD) return send(200, 'השרת פועל. לניהול הוסף ב-Render את המשתנה ADMIN_PASSWORD.', 'text/plain');
    const given = Buffer.from((req.headers.authorization || '').slice(6), 'base64').toString().replace(/^[^:]*:/, '');
    if (!crypto.timingSafeEqual(hash(given), hash(env.ADMIN_PASSWORD))) {
      return setTimeout(() => send(401, 'נדרשת סיסמה', 'text/plain', { 'WWW-Authenticate': 'Basic realm="admin", charset="UTF-8"' }), 800);
    }
    try {
      if (req.url === '/') return send(200, PAGE, 'text/html');
      if (req.url !== '/api') return send(404, { error: 'לא נמצא' });
      if (req.method !== 'POST') return send(200, { users: await store.load(), config: { ...defaults, ...CFG }, fields: FIELDS, logs: logs.join('\n') });
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(400, { error: 'בקשה לא תקינה' });
      let text = '';
      for await (const chunk of req) if ((text += chunk).length > 20000) throw new Error('גדול מדי');
      const { action, phone, n, config } = JSON.parse(text);
      if (action === 'config') {
        const clean = {};
        for (const [id] of FIELDS) if (config[id] !== undefined) clean[id] = config[id];
        if (!MOODS[clean.mood]) clean.mood = 'רגיל';
        await store.writeConfig(clean);
        set(clean);
        return send(200, {});
      }
      if (!(await store.load())[phone]) throw new Error('משתמש לא נמצא');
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

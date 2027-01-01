const env = process.env;
const API = 'https://generativelanguage.googleapis.com/v1beta/';
const phoneOf = v => (String(v || '').match(/sip:\+?(\d+)@/) || [])[1]?.replace(/^972/, '0') || '';
const ADMIN = String(env.ADMIN_PHONE || '').replace(/\D/g, '');
const TZ_FOLDER = (env.TZ_FOLDER || '770').replace(/^\/|\/$/g, ''); // תיקיית שלוחות הצינתוק
const TERMS = 'ברוכים הבאים לקו. לפני הכניסה יש לאשר את התנאים הבאים. אני מתחייב לא לשאול דברים שאינם ראויים, ולא לדבר בלשון שאינה נקייה. אני מתחייב לא לנסות לעקוף את הסינון או את כללי הקו, בשום דרך. ידוע לי שהשיחות מוקלטות לצורכי בקרה. ידוע לי שהאחריות על השימוש בקו ויראת השמים בו מוטלות עליי בלבד, ולא על המפתח. ידוע לי שתשובות הבוט עלולות לטעות, ושאין לסמוך עליהן להלכה למעשה. לאישור הקש 1. ליציאה הקש 2.';
const VOICES = ['Puck', 'Charon', 'Fenrir', 'Orus'];
const MOODS = [['רגיל', 'ידידותי וענייני'], ['עצבני', 'עצבני וחסר סבלנות, רוטן ומתלונן, בלי קללות'], ['שמח', 'שמח ונלהב'], ['רגוע', 'רגוע ואיטי'], ['ציני', 'ציני ועוקצני'], ['רשמי', 'רשמי ומנומס']];
// שם לפנייה אישית: בלי תווים מיוחדים, ובלי הודעות כשל של התמלול
const cleanName = n => /^(לא נקלט|לא תומלל)/.test(n || '') ? '' : String(n || '').replace(/[^\p{L}\p{M} '\-׳״]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
// הגדרות בטקסט חופשי, שאפשר להכניס דרכן הנחיה לבוט: למנהל בלבד
const FREE_TEXT = ['instr', 'botName', 'greeting'];
// בלי מרכאות ולוכסנים בתוך ערכים, כדי שהקובץ לא יישבר אם ימות מסיר את תו ההגנה
const packUsers = all => JSON.stringify(all, (k, v) => typeof v === 'string' ? v.replace(/"/g, '״').replace(/\\/g, '/') : v);
// תיקון מרכאות לא מוגנות: בכל שגיאה מגינים על המרכאה שסגרה את הטקסט מוקדם מדי
function repairJson(text) {
  let t = text.replace(/[\x00-\x1f]+/g, ' ');
  for (let i = 0; i < 200; i++) {
    try { return JSON.parse(t); }
    catch (e) {
      const at = Number((e.message.match(/position (\d+)/) || [])[1]);
      const q = t.lastIndexOf('"', at - 1);
      if (!at || q < 0) break;
      t = t.slice(0, q) + '\\' + t.slice(q);
    }
  }
  return null;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = ({ KEYS, log, ulawEnc, alawEnc, startGemini, endCall, CFG = {} }) => {
  let keyNo = 0, models;
  async function gem(path, body) {
    let err = 'אין מפתח';
    for (let i = 0; i < KEYS.length; i++) {
      const key = KEYS[keyNo % KEYS.length];
      try {
        const r = await fetch(API + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30000) });
        const d = await r.json();
        if (r.ok) return d;
        err = d.error?.message || r.status;
      } catch (e) { err = e.message; }
      if (/api key not valid/i.test(err) && KEYS.length > 1 && KEYS.includes(key)) {
        KEYS.splice(KEYS.indexOf(key), 1);
        log('מפתח לא תקין הוצא מהרשימה (מסתיים ב-' + key.slice(-4) + '). כדאי להסיר אותו מ-GEMINI_API_KEY');
        i--;
        continue;
      }
      keyNo++;
      log(`מפתח נכשל, עובר לבא: ${err}`);
    }
    throw new Error(err);
  }
  const cache = new Map();
  async function tts(text) {
    if (cache.has(text)) return cache.get(text);
    models ||= (await gem('models?pageSize=1000')).models.map(m => m.name);
    // לכל מודל מכסה משלו: כשנגמרה בכל המפתחות, עוברים למודל ההקראה הבא
    const list = env.TTS_MODEL ? ['models/' + env.TTS_MODEL] : models.filter(n => /tts/.test(n)).sort((a, b) => /flash/.test(b) - /flash/.test(a) || b.localeCompare(a));
    const body = { contents: [{ parts: [{ text }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Charon' } } } } };
    let d, fail = new Error('אין מודל הקראה');
    for (const model of list) {
      try { d = await gem(model + ':generateContent', body); break; } catch (e) { fail = e; }
    }
    if (!d) throw fail;
    const pcm = Buffer.from(d.candidates[0].content.parts[0].inlineData.data, 'base64');
    cache.set(text, pcm);
    return pcm;
  }
  async function transcribe(samples) {
    const wav = Buffer.alloc(44 + samples.length * 2);
    wav.write('RIFF'); wav.writeUInt32LE(36 + samples.length * 2, 4); wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(samples.length * 2, 40);
    samples.forEach((v, i) => wav.writeInt16LE(v, 44 + i * 2));
    return transcribeWav(wav);
  }
  async function transcribeWav(wav) {
    const body = { contents: [{ parts: [{ text: 'תמלל בדיוק את ההקלטה. החזר רק את התמלול.' }, { inlineData: { mimeType: 'audio/wav', data: wav.toString('base64') } }] }] };
    // כשהמודל עמוס או לא עונה, עוברים לבא בתור
    const list = [...new Set([env.SEARCH_MODEL || 'gemini-flash-latest', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'])];
    let d, fail;
    for (const model of list) {
      try { d = await gem('models/' + model + ':generateContent', body); break; } catch (e) { fail = e; log('התמלול נכשל במודל ' + model); }
    }
    if (!d) throw fail;
    return (d.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
  }

  // המשתמשים נשמרים בקובץ בימות, כי הדיסק של Render נמחק
  // מפתח API קודם; אם הוא נדחה ויש מספר וסיסמה, משתמשים בהם
  const KEY = (env.YEMOT_TOKEN || '').trim();
  const PASS = env.YEMOT_USER && env.YEMOT_PASSWORD ? env.YEMOT_USER.trim() + ':' + env.YEMOT_PASSWORD.trim() : '';
  // תקלת רשת רגעית (fetch failed): מנסים שוב
  const net = async (url, opt) => {
    for (let i = 1; ; i++) {
      try { return await fetch(url, opt()); }
      catch (e) { if (i >= 3) throw e; await new Promise(r => setTimeout(r, i * 2000)); }
    }
  };
  const yemot = async (cmd, p) => {
    const send = async token => (await net('https://www.call2all.co.il/ym/api/' + cmd, () => ({ method: 'POST', body: new URLSearchParams({ token, what: 'ivr2:/botusers.txt', ...p }), signal: AbortSignal.timeout(30000) }))).json();
    const r = await send(KEY || PASS);
    return KEY && PASS && /token is invalid/i.test(r.message || '') ? send(PASS) : r;
  };
  const load = async () => {
    const r = await yemot('GetTextFile');
    if (r.responseStatus !== 'OK' && !/not exist|not found|לא קיים/i.test(r.message || '')) throw new Error('ימות: ' + r.message);
    if (!r.contents) return {};
    try { return JSON.parse(r.contents); }
    catch (e) {
      const fixed = repairJson(r.contents);
      // מגבים את הקובץ הפגום לפני שמשהו נכתב עליו
      const backup = await yemot('UploadTextFile', { what: 'ivr2:/botusers-bad.txt', contents: r.contents });
      const at = Number((e.message.match(/position (\d+)/) || [])[1]) || 0;
      log('קובץ המשתמשים פגום ליד: ' + r.contents.slice(Math.max(0, at - 30), at + 20));
      if (!fixed || backup.responseStatus !== 'OK') throw new Error('קובץ המשתמשים פגום ולא תוקן אוטומטית');
      const saved = await yemot('UploadTextFile', { contents: packUsers(fixed) });
      log(saved.responseStatus === 'OK' ? 'קובץ המשתמשים תוקן, גיבוי ב-botusers-bad.txt' : 'שמירת התיקון נכשלה');
      return fixed;
    }
  };
  let queue = Promise.resolve();
  const update = (phone, data) => (queue = queue.catch(() => {}).then(async () => {
    const all = await load();
    all[phone] = { ...all[phone], ...(typeof data === 'function' ? data(all[phone] || {}) : data) };
    const r = await yemot('UploadTextFile', { contents: packUsers(all) });
    if (r.responseStatus !== 'OK') throw new Error('שמירה בימות נכשלה: ' + r.message);
  }));

  const alive = c => { if (c.dead) throw new Error('נותק'); };
  const sessions = new Map(), ready = new Map();
  // שיחות ימות שעברו לבוט, ושיחות שהבוט ניתק
  const handed = new Map(), ended = new Set();
  async function say(c, text) {
    if (c.web) return void c.msgs.push(text);
    alive(c);
    const pcm = await tts(text);
    c.out.length = 0;
    for (let i = 0; i + 6 <= pcm.length; i += 6) c.out.push((c.pt === 8 ? alawEnc : ulawEnc)(Math.round((pcm.readInt16LE(i) + pcm.readInt16LE(i + 2) + pcm.readInt16LE(i + 4)) / 3)));
    while (c.out.length && !c.keys.length) { await sleep(50); alive(c); }
    c.out.length = 0;
  }
  // שיחה בתפריט של ימות: שולחים פקודה ומחכים לבקשה הבאה עם התשובה
  function turn(c, prompt, max) {
    const name = 'v' + ++c.n, text = msg(...c.msgs.splice(0), prompt);
    const answer = new Promise(r => (c.next = q => r(q.getAll(name).pop() || '')));
    c.reply(max ? `read=${text}=${name},no,${max},1,${max > 1 ? 4 : 10},No,no,no` : `read=${text}=${name},no,record,/botjoin,${c.id}-${name},no,no,no,1,30`);
    return answer;
  }
  async function key(c, prompt, max = 1) {
    if (c.web) return turn(c, prompt, max);
    c.keys.length = 0;
    for (let tries = 0; tries < 3; tries++) {
      await say(c, prompt);
      for (let t = 0; t < 120; t++) { if (c.keys.length) return c.keys.shift(); await sleep(50); alive(c); }
    }
    throw new Error('אין הקשה');
  }
  async function number(c, prompt) {
    if (c.web) return Number(await turn(c, prompt, 4)) || 0;
    let n = '', k = await key(c, prompt);
    while (k !== '#' && n.length < 4) {
      n += k;
      for (let t = 0; t < 100 && !c.keys.length; t++) { await sleep(50); alive(c); }
      k = c.keys.shift() || '#';
    }
    return Number(n) || 0;
  }
  async function ask(c, prompt) {
    for (let tries = 0; c.web && tries < 3; tries++) {
      const text = await heard(await turn(c, prompt, 0));
      if (text && await key(c, `נקלט ${text} לאישור הקש 1 להקלטה מחדש הקש 2`) === '1') return text;
    }
    if (c.web) throw new Error('לא נקלט');
    for (let tries = 0; tries < 3; tries++) {
      await say(c, prompt);
      c.keys.length = 0;
      const rec = c.rec = [];
      let quiet = 0, heard = false;
      for (let t = 0; t < 100 && !c.keys.length && !(heard && quiet > 20); t++) {
        const from = rec.length;
        await sleep(100); alive(c);
        const loud = rec.slice(from).some(v => Math.abs(v) > 900);
        heard ||= loud; quiet = loud ? 0 : quiet + 1;
      }
      c.rec = null;
      const text = heard ? await transcribe(rec) : '';
      if (text && await key(c, `נקלט: ${text}. לאישור הקש 1, להקלטה מחדש הקש 2.`) === '1') return text;
    }
    throw new Error('לא נקלט');
  }

  async function tzintuk(phone) {
    const r = await yemot('RunTzintuk', { phones: 'tzl:' + phone, ...(CFG.callerId && { callerId: CFG.callerId }) });
    if (r.responseStatus !== 'OK') throw new Error('צינתוק נכשל: ' + (r.message || r.responseStatus));
  }
  async function deliver(phone, from, text, ring = true) {
    await update(phone, u => ({ msgs: [...(u.msgs || []), { from, text }].slice(-10) }));
    if (ring) await tzintuk(phone).catch(e => log(e.message));
  }
  const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const day = u => (u.day === today() ? { used: u.used || 0, bonus: u.bonus || 0 } : { used: 0, bonus: 0 });
  const left = u => (CFG.dailyMinutes || 10) * 60 + day(u).bonus - day(u).used;

  // המכסה מתאפסת בחצות לפי שעון ישראל
  const resetText = () => {
    const [, m, d] = today().split('-').map(Number), next = new Date(Date.UTC(+today().slice(0, 4), m - 1, d + 1));
    return `המכסה תתאפס בחצות, בתאריך ${next.getUTCDate()} לחודש ${next.getUTCMonth() + 1}`;
  };
  // באמצע שיחה: הבוט מודיע שנגמר הזמן ואז מנתקים
  function quotaEnd(c) {
    if (!c.ready || c.ws?.readyState !== 1) return endCall(c, 'נגמרה המכסה היומית', true);
    c.mute = true; // שהמתקשר לא יקטע את ההודעה
    c.out.length = 0;
    c.ws.send(JSON.stringify({ realtimeInput: { text: `אמור עכשיו למתקשר בדיוק את המשפט הזה ושום דבר נוסף: נגמר לך הזמן להיום. ${resetText()}. שלום.` } }));
    c.quota = setTimeout(() => endCall(c, 'נגמרה המכסה היומית', true), 10000);
  }

  // שינוי הגדרות בדיבור, באמצע השיחה
  async function change(c, setting, value) {
    const yes = { 'פעיל': true, 'כבוי': false };
    const options = {
      voice: Object.fromEntries(VOICES.map((v, i) => [String(i + 1), v])),
      mood: Object.fromEntries(MOODS),
      lang: { 'עברית': 'עברית', 'אנגלית': 'אנגלית', 'יידיש': 'יידיש' },
      len: { 'קצרה מאוד': 'משפט אחד', 'קצרה': 'עד שלושה משפטים', 'מפורטת': 'מפורט' },
      search: yes, interrupt: yes,
      temperature: { 'נמוכה': 0.3, 'רגילה': 1, 'גבוהה': 1.6 },
      silenceMs: { 'קצרה': 300, 'רגילה': 0, 'ארוכה': 1500 }
    };
    let v;
    if (setting === 'tz') return 'להרשמה לצינתוק או להסרה יש להקיש 5 בתפריט הראשי של הקו.';
    if (FREE_TEXT.includes(setting) && !c.boss) return 'ההגדרה הזאת זמינה רק למנהל הקו.';
    if (FREE_TEXT.includes(setting)) v = value.slice(0, 300);
    else {
      const list = options[setting];
      if (!list) return 'אין הגדרה כזאת.';
      if (!Object.hasOwn(list, value)) return 'ערך לא מתאים. האפשרויות: ' + Object.keys(list).join(', ');
      v = list[value];
    }
    if (setting === 'voice' || setting === 'mood') {
      c[setting] = v;
      await update(c.phone, { [setting]: v });
    } else {
      c.pref = { ...c.pref, [setting]: v };
      await update(c.phone, { pref: c.pref });
    }
    // משפט הפתיחה חל רק מהשיחה הבאה
    if (setting === 'greeting') return 'נשמר, יחול מהשיחה הבאה.';
    c.reload = true;
    return 'נשמר.';
  }

  // כלים לשליחת הודעה דרך Gemini
  async function message(c, f) {
    const args = f.args || {};
    if (f.name === 'change_setting') return change(c, String(args.setting), String(args.value ?? '').trim());
    if (f.name === 'request_name_change') {
      const newName = cleanName(args.name);
      if (!newName) return 'השם לא ברור. בקש מהמתקשר לומר אותו שוב.';
      await update(c.phone, { newName });
      if (ADMIN && ADMIN !== c.phone) await deliver(ADMIN, c.userName || c.phone, 'בקשה לשינוי שם ל' + newName + ', ממתינה לאישור בתפריט הניהול.');
      return 'הבקשה נשלחה למנהל. השם ישתנה רק אחרי אישורו.';
    }
    if (f.name === 'read_messages') {
      const msgs = (await load())[c.phone]?.msgs || [];
      if (msgs.length) await update(c.phone, x => ({ msgs: (x.msgs || []).slice(msgs.length), old: [...(x.old || []), ...msgs].slice(-50) }));
      return msgs.length ? msgs : 'אין הודעות.';
    }
    if (f.name === 'read_old_messages') return (await load())[c.phone]?.old?.slice(-10) || 'אין הודעות ששמעת.';
    const all = await load();
    const users = Object.entries(all).filter(([p, u]) => u.status === 'ok' && u.name && p !== c.phone);
    if (ADMIN && ADMIN !== c.phone && !users.some(([p]) => p === ADMIN)) users.push([ADMIN, { name: 'המנהל' }]);
    c.ids ||= [];
    const id = p => (c.ids.includes(p) ? c.ids.indexOf(p) : c.ids.push(p) - 1) + 1;
    if (f.name === 'find_user') {
      const words = String(args.name || '').split(/\s+/).filter(Boolean);
      return users.filter(([, u]) => words.some(w => u.name.includes(w))).slice(0, 5).map(([p, u]) => ({ id: id(p), name: u.name }));
    }
    if (f.name === 'prepare_message') {
      const to = users.find(([p]) => p === c.ids[args.id - 1]);
      if (!to || !args.text) return 'משתמש או הודעה חסרים.';
      c.draft = { to: to[0], text: String(args.text).slice(0, 500) };
      c.answer = '';
      return 'הקרא למתקשר את שם הנמען ואת ההודעה המלאה: "' + c.draft.text + '". אחר כך שאל: לשלוח ולצנתק אליו, לשלוח בלי צינתוק, או לבטל? רק אחרי שענה הפעל send_message, עם ring לפי תשובתו.';
    }
    // "לא לצנתק" הוא ויתור על הצינתוק בלבד, ולא ביטול ההודעה
    const refusal = (c.answer || '').replace(/(לא|אל|בלי)\s+(צריך\s+)?(ל?צנתק|צינתוק)/g, '');
    if (!c.draft || !c.answer.trim() || /(^|\s)(לא|אל|בטל)(\s|$|[.,!])/.test(refusal)) return 'לא נשלח. המתקשר עדיין לא אישר. שאל אותו שוב.';
    const { to, text } = c.draft;
    c.draft = null;
    const from = all[c.phone]?.name || 'המנהל';
    const ring = args.ring !== false && !/(לא|אל|בלי)\s+(צריך\s+)?(ל?צנתק|צינתוק)/.test(c.answer);
    await deliver(to, from, text, ring);
    return ring ? 'ההודעה נשלחה, עם צינתוק לנמען.' : 'ההודעה נשלחה בלי צינתוק.';
  }

  const MENU = 'לשיחה עם הבוט הקש 1. לבחירת קול 2. לבחירת מצב רוח 3. לשמיעת הודעות 4. להגדרת צינתוק 5. לבחירת שפה 6. לאורך התשובות 7. לחיפוש באינטרנט 8. לקטיעת הבוט 9. ליצירתיות 10. לזמן המתנה 11. להנחיה אישית 12. לשם הבוט 13. למשפט פתיחה 14.';
  // מספרים 10 עד 14: אחרי 1 מחכים רגע לספרה שנייה
  async function choice(c, prompt) {
    if (c.web) return key(c, prompt, 2);
    let k = await key(c, prompt);
    if (k !== '1') return k;
    for (let t = 0; t < 40 && !c.keys.length; t++) { await sleep(50); alive(c); }
    const next = c.keys.shift();
    return next && next !== '#' ? k + next : k;
  }

  async function settings(c, u, k) {
    const save = async (k, v) => { u.pref = { ...u.pref, [k]: v }; await update(c.phone, { pref: u.pref }); await say(c, 'נשמר.'); };
    const pick = async (k, prompt, values) => {
      const v = values[await key(c, prompt) - 1];
      if (v !== undefined) await save(k, v);
    };
    if (k === '1') await pick('lang', 'לעברית הקש 1. לאנגלית 2. ליידיש 3.', ['עברית', 'אנגלית', 'יידיש']);
    if (k === '2') await pick('len', 'לתשובה קצרה מאוד הקש 1. לקצרה 2. למפורטת 3.', ['משפט אחד', 'עד שלושה משפטים', 'מפורט']);
    if (k === '3') await pick('search', 'להפעלה הקש 1. לכיבוי 2.', [true, false]);
    if (k === '4') await pick('interrupt', 'כדי לאפשר לקטוע את הבוט הקש 1. כדי לחסום 2.', [true, false]);
    if (k === '5') await pick('temperature', 'ליצירתיות נמוכה הקש 1. לרגילה 2. לגבוהה 3.', [0.3, 1, 1.6]);
    if (k === '6') await pick('silenceMs', 'להמתנה קצרה הקש 1. לרגילה 2. לארוכה 3.', [300, 0, 1500]);
    const spoken = { 7: ['instr', 'אמור את ההנחיה לבוט'], 8: ['botName', 'אמור את שם הבוט'], 9: ['greeting', 'אמור את משפט הפתיחה'] }[k];
    if (spoken && !c.boss) await say(c, 'האפשרות זמינה רק למנהל הקו.');
    else if (spoken) await save(spoken[0], await ask(c, spoken[1] + ', ובסיום הקש סולמית.'));
  }

  const spell = p => p.split('').join(' ');
  const statusOf = u => u.status === 'pending' ? 'ממתין לאישור' : u.status !== 'ok' ? 'חסום' : u.until > Date.now() ? 'מורחק זמנית' : 'מאושר';
  // הקשת מספר טלפון (הניהול זמין רק מתפריט ימות)
  const askPhone = async (c, prompt) => String(await turn(c, prompt, 10)).replace(/\D/g, '').replace(/^972/, '0');

  async function upload(path, wav) {
    const send = async token => {
      const form = new FormData();
      form.append('token', token);
      form.append('path', path);
      form.append('convertAudio', '1');
      form.append('file', new Blob([wav], { type: 'audio/wav' }), path.split('/').pop());
      return (await net('https://www.call2all.co.il/ym/api/UploadFile', () => ({ method: 'POST', body: form, signal: AbortSignal.timeout(120000) }))).json();
    };
    let r = await send(KEY || PASS);
    if (KEY && PASS && /token is invalid/i.test(r.message || '')) r = await send(PASS);
    if (r.responseStatus !== 'OK') throw new Error(r.message || r.responseStatus);
  }

  // שמירת הקלטת השיחה בימות ורישום אצל המשתמש
  async function saveCall(phone, chunks) {
    const pcm = Buffer.concat(chunks), head = Buffer.alloc(44);
    if (pcm.length < 16000) return;
    head.write('RIFF'); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8);
    head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(8000, 24);
    head.writeUInt32LE(16000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
    const time = Date.now(), name = String(time);
    await upload(`ivr2:/botrec/${phone}/${name}.wav`, Buffer.concat([head, pcm]));
    await update(phone, u => ({ recs: [...(u.recs || []), { f: name, t: time }] }));
    log('הקלטת השיחה נשמרה בימות');
  }

  // שירים שהושמעו: השמע נשמר בימות, והרשימה אצל המשתמש
  async function saveSong(phone, { id, title, pcm }) {
    if (!phone) return;
    const head = Buffer.alloc(44);
    head.write('RIFF'); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8);
    head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(8000, 24);
    head.writeUInt32LE(16000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
    await upload(`ivr2:/botsongs/${id}.wav`, Buffer.concat([head, pcm]));
    await update(phone, u => ({ songs: [...(u.songs || []).filter(s => s.id !== id), { id, title: String(title).slice(0, 80) }].slice(-30) }));
    log('השיר נשמר ברשימה');
  }

  // בשיחת SIP ישירה מורידים את הקובץ מימות ומשמיעים אותו
  async function playSaved(c, id) {
    const r = await fetch('https://www.call2all.co.il/ym/api/DownloadFile?' + new URLSearchParams({ token: KEY || PASS, path: `ivr2:/botsongs/${id}.wav` }), { signal: AbortSignal.timeout(60000) });
    const wav = Buffer.from(await r.arrayBuffer());
    if (wav.toString('ascii', 0, 4) !== 'RIFF') throw new Error('הורדת השיר מימות נכשלה');
    const start = wav.indexOf('data') + 8, data = Buffer.alloc((wav.length - start) >> 1);
    for (let i = 0; i < data.length; i++) data[i] = (c.pt === 8 ? alawEnc : ulawEnc)(wav.readInt16LE(start + i * 2));
    c.keys.length = 0;
    c.song = { data, pos: 0 };
    while (c.song && !c.keys.length) { await sleep(100); alive(c); }
    c.song = null;
  }

  async function mySongs(c) {
    const list = [...((await load())[c.phone]?.songs || [])].reverse();
    if (!list.length) return say(c, 'עדיין אין שירים ברשימה.');
    for (let n = 0; n < list.length;) {
      const name = `שיר ${n + 1} מתוך ${list.length}, ${list[n].title}`;
      if (c.web) c.msgs.push(name, `f-/botsongs/${list[n].id}`);
      else { await say(c, name); await playSaved(c, list[n].id); }
      const a = await key(c, 'להשמעה חוזרת הקש 1, לשיר הבא 2, ליציאה 3.');
      if (a === '3') return;
      if (a !== '1') n++;
    }
    await say(c, 'אין עוד שירים.');
  }

  async function listen(c, phone) {
    const u = (await load())[phone];
    const recs = [...(u?.recs || [])].reverse();
    if (!recs.length) return say(c, 'אין שיחות מוקלטות.');
    for (let n = 0; n < recs.length;) {
      const when = new Date(recs[n].t).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
      c.msgs.push(`שיחה ${n + 1} מתוך ${recs.length}, ${when.replace(/[.:]/g, ' ')}`, `f-/botrec/${phone}/${recs[n].f}`);
      const a = await key(c, 'להשמעה חוזרת הקש 1, לשיחה הבאה 2, ליציאה 3.');
      if (a === '3') return;
      if (a !== '1') n++;
    }
    await say(c, 'אין עוד שיחות.');
  }

  async function byNumber(c) {
    const phone = await askPhone(c, 'הקש מספר טלפון ובסיום סולמית.');
    if (phone.length < 9) return say(c, 'מספר לא תקין.');
    const u = (await load())[phone];
    const who = u ? `${u.name || 'ללא שם'}, ${statusOf(u)}` : 'מספר שאינו רשום';
    const a = await key(c, `${who}. לאישור הקש 1, להרחקה זמנית 2, לצמיתות 3, להוספת דקות להיום 4, ליציאה 5.`);
    if (a === '1') await update(phone, { status: 'ok', until: 0 });
    else if (a === '2') {
      const hours = await number(c, 'הקש מספר שעות ובסיום סולמית.');
      if (!hours) return;
      await update(phone, { status: 'ok', until: Date.now() + hours * 3600000 });
    } else if (a === '3') await update(phone, { status: 'banned', until: 0 });
    else if (a === '4') {
      const min = await number(c, 'הקש מספר דקות ובסיום סולמית.');
      if (!min) return;
      await update(phone, x => ({ day: today(), used: day(x).used, bonus: day(x).bonus + min * 60 }));
    } else return;
    await say(c, 'נשמר.');
  }

  async function calls(c) {
    const phone = await askPhone(c, 'הקש מספר טלפון ובסיום סולמית. לבחירה מרשימה הקש 0 וסולמית.');
    if (phone !== '0') return listen(c, phone);
    for (const [p, u] of Object.entries(await load()).filter(([, u]) => u.recs?.length)) {
      const a = await key(c, `${u.name || 'ללא שם'}, מספר ${spell(p)}. להאזנה הקש 1, למשתמש הבא 2, ליציאה 3.`);
      if (a === '3') return;
      if (a === '1') await listen(c, p);
    }
    await say(c, 'אין עוד רשומות.');
  }

  async function admin(c) {
    const k = await key(c, 'ניהול. לבקשות הצטרפות הקש 1. לניהול משתמשים הקש 2. לבקשות שינוי שם הקש 3. לשמיעת שמות המשתתפים הקש 4. לאישור או הרחקה לפי מספר הקש 5. להאזנה לשיחות הקש 6.');
    if (k === '4') {
      const all = Object.entries(await load());
      for (const [phone, u] of all) c.msgs.push(`${u.name || 'ללא שם'}, מספר ${spell(phone)}, ${statusOf(u)}.`);
      return say(c, all.length ? 'סוף הרשימה.' : 'אין עוד רשומות.');
    }
    if (k === '5') return byNumber(c);
    if (k === '6') return calls(c);
    if (k === '3') {
      for (const [phone, u] of Object.entries(await load()).filter(([, u]) => u.newName)) {
        const a = await key(c, `${u.name}, מבקש לשנות את השם ל${u.newName}. לאישור הקש 1, לדחייה הקש 2, לדילוג הקש 3.`);
        if (a === '1') await update(phone, { name: u.newName, newName: '' });
        if (a === '2') await update(phone, { newName: '' });
      }
      return say(c, 'אין עוד רשומות.');
    }
    if (k !== '1' && k !== '2') return;
    const list = Object.entries(await load()).filter(([, u]) => k === '1' ? u.status === 'pending' : u.status !== 'pending');
    for (const [phone, u] of list) {
      const who = `${u.name}, מספר ${phone.split('').join(' ')}`;
      if (k === '1') {
        const a = await key(c, `בקשה מאת ${who}. הסיבה: ${u.reason}. לאישור הקש 1, לדחייה הקש 2, לדילוג הקש 3.`);
        if (a === '1' || a === '2') await update(phone, { status: a === '1' ? 'ok' : 'banned', until: 0 });
      } else {
        const a = await key(c, `${who}. להרחקה זמנית הקש 1, לצמיתות 2, לביטול הרחקה 3, למשתמש הבא 4, להוספת דקות להיום 5.`);
        if (a === '5') {
          const min = await number(c, 'הקש מספר דקות ובסיום סולמית.');
          if (min) await update(phone, x => ({ day: today(), used: day(x).used, bonus: day(x).bonus + min * 60 }));
        }
        if (a === '1') {
          const hours = await number(c, 'הקש מספר שעות ובסיום סולמית.');
          if (hours) await update(phone, { status: 'ok', until: Date.now() + hours * 3600000 });
        }
        if (a === '2') await update(phone, { status: 'banned', until: 0 });
        if (a === '3') await update(phone, { status: 'ok', until: 0 });
      }
    }
    await say(c, 'אין עוד רשומות.');
  }

  async function talk(c, u, boss) {
    const phone = c.phone;
    if (!boss) {
      const now = (await load())[phone] || {};
      if (left(now) <= 0) return say(c, `נגמרו הדקות שלך להיום. שלום. ${resetText()}`);
      const start = Date.now();
      c.quota = setTimeout(() => quotaEnd(c), left(now) * 1000);
      c.tape = [];
      c.inQ = [];
      c.onEnd = () => {
        update(phone, x => ({ day: today(), used: day(x).used + Math.ceil((Date.now() - start) / 1000), bonus: day(x).bonus })).catch(e => log('שמירת זמן נכשלה: ' + e.message));
        saveCall(phone, c.tape).catch(e => log('שמירת ההקלטה נכשלה: ' + e.message));
      };
    }
    c.voice = u.voice;
    c.mood = u.mood;
    c.boss = boss;
    c.pref = { ...u.pref };
    // הנחיות שנשמרו בעבר אצל משתמש רגיל לא מופעלות
    if (!boss) for (const k of FREE_TEXT) delete c.pref[k];
    c.userName = cleanName(u.name);
    c.userKey = require('./join').unseal(u.key); // מפתח אישי מהאתר
    c.message = f => message(c, f);
    const apiId = handed.get(phone);
    handed.delete(phone);
    if (apiId) c.onBotEnd = () => {
      ended.add(apiId);
      setTimeout(() => ended.delete(apiId), 5 * 60000).unref();
    };
    return startGemini(c);
  }

  // שלוחת צינתוקים אישית בימות: ימות מבקשת את האישור, והמאזין נרשם או מוסר בעצמו
  async function toTzintuk(c, phone) {
    const path = `${TZ_FOLDER}/${phone}`;
    const r = await yemot('UpdateExtension', { path: 'ivr2:/' + path, type: 'tzintuk', list_tzintuk: phone, tzintuk_end: '/' + c.ext });
    if (r.responseStatus !== 'OK') { log('יצירת שלוחת צינתוק נכשלה: ' + r.message); return false; }
    c.go = 'go_to_folder=/' + path;
    return true;
  }

  async function run(c) {
    const phone = phoneOf(c.caller), boss = !!ADMIN && phone === ADMIN;
    log('מתקשר: ' + (phone || c.caller));
    let u = (await load())[phone];
    if (!phone) return say(c, 'לא זוהה מספר. שלום.');
    if (!boss) {
      if (!u) {
        const name = await ask(c, 'שלום. הקו נעול למשתמשים חדשים. כדי לבקש להצטרף, אמור את שמך הפרטי ושם המשפחה, ובסיום הקש סולמית.');
        const reason = await ask(c, 'אמור למה אתה רוצה להצטרף לקו, ובסיום הקש סולמית.');
        await update(phone, { name, reason, status: 'pending' });
        return say(c, 'הבקשה נשלחה לאישור המנהל. שלום.');
      }
      if (u.status === 'pending') return say(c, 'בקשתך עדיין ממתינה לאישור. שלום.');
      if (u.status !== 'ok' || u.until > Date.now()) return say(c, 'הגישה שלך לקו חסומה. שלום.');
    }
    u ||= {};
    c.phone = phone;
    c.boss = boss;
    // אישור חד פעמי של תנאי הקו, לפני כל שימוש. המנהל פטור
    if (!boss && !u.agreed) {
      if (await key(c, TERMS) !== '1') return say(c, 'התנאים לא אושרו. שלום.');
      u.agreed = Date.now();
      await update(phone, { agreed: u.agreed });
    }
    // מי שבחר לדבר בתפריט של ימות עובר ישר לבוט
    if (!c.web && Date.now() - (ready.get(phone) || 0) < 60000) { ready.delete(phone); return talk(c, u, boss); }
    if (boss && u.status !== 'ok') await update(phone, { status: 'ok', name: u.name || 'המנהל' });
    // בכניסה הראשונה לקו מפנים לאישור הצינתוק של ימות, ובסיומו חוזרים לתפריט
    if (c.web && !u.tzAsked && await toTzintuk(c, phone)) return update(phone, { tzAsked: true });
    let welcome = (cleanName(u.name) ? `שלום ${cleanName(u.name)}. ` : '') + 'ברוכים הבאים לקו. ';
    for (;;) {
      const count = u.msgs?.length || 0;
      const k = await choice(c, welcome + (count ? `יש לך ${count} הודעות חדשות. ` : '') + MENU + ' לשירים ששמעת הקש 15.' + (boss && c.web ? ' לניהול הקש 0.' : ''));
      welcome = '';
      if (k === '1') {
        if (!c.web) return talk(c, u, boss);
        if (!boss && left((await load())[phone] || {}) <= 0) return say(c, `נגמרו הדקות שלך להיום. ${resetText()}`);
        ready.set(phone, Date.now());
        handed.set(phone, c.id);
        c.go = 'go_to_folder=/' + c.ext;
        return;
      }
      if (k === '2') {
        const v = VOICES[await key(c, VOICES.map((_, i) => `לקול מספר ${i + 1} הקש ${i + 1}.`).join(' ')) - 1];
        if (v) { u.voice = v; await update(phone, { voice: v }); await say(c, 'נשמר.'); }
      }
      if (k === '3') {
        const m = MOODS[await key(c, MOODS.map(([n], i) => `ל${n} הקש ${i + 1}.`).join(' ')) - 1];
        if (m) { u.mood = m[1]; await update(phone, { mood: m[1] }); await say(c, 'נשמר.'); }
      }
      if (k === '4') {
        const me = (await load())[phone] || {}, msgs = me.msgs || [];
        for (const m of msgs) await say(c, `הודעה מאת ${m.from}: ${m.text}`);
        if (msgs.length) await update(phone, x => ({ msgs: (x.msgs || []).slice(msgs.length), old: [...(x.old || []), ...msgs].slice(-50) }));
        else await say(c, 'אין הודעות חדשות.');
        const old = [...(me.old || [])].reverse();
        if (old.length && await key(c, 'להשמעת הודעות ששמעת הקש 1, ליציאה 2.') === '1') {
          for (const m of old) {
            await say(c, `הודעה מאת ${m.from}: ${m.text}`);
            if (await key(c, 'להמשך הקש 1, ליציאה 2.') !== '1') break;
          }
        }
        u.msgs = [];
      }
      if (k === '5') {
        if (!c.web) await say(c, 'להרשמה לצינתוק היכנסו דרך התפריט של ימות.');
        else {
          if (await toTzintuk(c, phone)) return;
          await say(c, 'אירעה תקלה');
        }
      }
      if (k === '15') await mySongs(c);
      if (Number(k) >= 6 && Number(k) <= 14) await settings(c, u, String(k - 5));
      // ניהול רק דרך התפריט של ימות: בחיוג SIP ישיר אפשר לזייף את מספר המתקשר
      if (k === '0' && boss && c.web) await admin(c);
    }
  }

  const store = {
    load, update, deliver, tzintuk, saveSong,
    addMinutes: (phone, n) => update(phone, x => ({ day: today(), used: day(x).used, bonus: day(x).bonus + n * 60 })),
    remove: phone => (queue = queue.catch(() => {}).then(async () => {
      const all = await load();
      delete all[phone];
      const r = await yemot('UploadTextFile', { contents: packUsers(all) });
      if (r.responseStatus !== 'OK') throw new Error('מחיקה נכשלה: ' + r.message);
    })),
    readConfig: async () => {
      const r = await yemot('GetTextFile', { what: 'ivr2:/botconfig.txt' });
      return r.contents ? JSON.parse(r.contents) : null;
    },
    writeConfig: async c => {
      const r = await yemot('UploadTextFile', { what: 'ivr2:/botconfig.txt', contents: JSON.stringify(c) });
      if (r.responseStatus !== 'OK') throw new Error('שמירה בימות נכשלה: ' + r.message);
    }
  };

  // הרשמה דרך מודול API של ימות: ימות מקליטה, Gemini מתמלל
  const say2 = t => 't-' + t.replace(/[.\-,=&"']/g, ' ');
  const record = (name, prompt, id) => `read=${msg(prompt)}=${name},no,record,/botjoin,${id}-${name},no,no,no,1,30`;
  async function heard(path) {
    const what = 'ivr2:' + (path.startsWith('/') ? path : '/' + path) + (/\.wav$/i.test(path) ? '' : '.wav');
    const download = async token => {
      const r = await fetch('https://www.call2all.co.il/ym/api/DownloadFile?' + new URLSearchParams({ token, path: what }), { signal: AbortSignal.timeout(20000) });
      const data = Buffer.from(await r.arrayBuffer());
      return { ok: r.ok && data.toString('ascii', 0, 4) === 'RIFF', data };
    };
    let file = await download(KEY || PASS);
    // אם ה-token נדחה מנסים עם מספר וסיסמה, כמו בשאר הפניות לימות
    if (!file.ok && KEY && PASS && /token is invalid/i.test(file.data.toString())) file = await download(PASS);
    if (!file.ok) throw new Error('הורדת ההקלטה נכשלה (' + what + '): ' + file.data.toString().slice(0, 150));
    log(`ההקלטה ירדה מימות (${file.data.length} בתים), שולח ל-Gemini לתמלול`);
    const text = await transcribeWav(file.data);
    log(text ? 'התמלול התקבל' : 'Gemini החזיר תמלול ריק');
    return text;
  }
  function menu(q, phone, ext) {
    const id = String(q.get('ApiCallId') || phone).replace(/\W/g, '');
    let c = sessions.get(id);
    return new Promise(reply => {
      if (c?.next) { c.reply = reply; return c.next(q); }
      c = { web: true, id, ext, n: 0, msgs: [], keys: [], caller: `sip:${phone}@yemot`, reply };
      sessions.set(id, c);
      setTimeout(() => sessions.delete(id), 30 * 60000).unref();
      const end = () => {
        sessions.delete(id);
        c.reply(c.go || (c.msgs.length ? `id_list_message=${msg(...c.msgs)}&` : '') + 'go_to_folder=hangup');
      };
      run(c).then(end, e => { log('שגיאת תפריט: ' + e.message); c.msgs = ['אירעה תקלה']; end(); });
    });
  }
  async function join(q, ext) {
    const phone = String(q.get('ApiPhone') || '').replace(/\D/g, '').replace(/^972/, '0');
    const bye = t => `id_list_message=${msg(t)}&go_to_folder=hangup`;
    if (q.get('hangup') === 'yes') return 'ok';
    // הבוט ניתק: כשימות חוזר אלינו מנתקים את השיחה במקום להשמיע תפריט
    if (ended.delete(String(q.get('ApiCallId') || phone).replace(/\W/g, ''))) return 'go_to_folder=hangup';
    if (!phone) return bye('לא זוהה מספר');
    const u = (await load())[phone];
    if ((ADMIN && phone === ADMIN) || (u?.status === 'ok' && !(u.until > Date.now()))) return menu(q, phone, ext);
    if (u?.status === 'pending') return bye('בקשתך עדיין ממתינה לאישור');
    if (u) return bye('הגישה שלך לקו חסומה');
    const id = String(q.get('ApiCallId') || phone).replace(/\W/g, '');
    const name = q.getAll('name').pop(), reason = q.getAll('reason').pop();
    if (!name) return record('name', 'ברוכים הבאים הקו נעול למשתמשים חדשים אמרו שם פרטי ושם משפחה ובסיום הקישו סולמית', id);
    if (!reason) return record('reason', 'אמרו למה אתם רוצים להצטרף ובסיום הקישו סולמית', id);
    const text = p => heard(p).then(t => t || 'לא נקלט').catch(e => (log(e.message), 'לא תומלל, ההקלטה בימות: ' + p));
    await update(phone, { name: await text(name), reason: await text(reason), status: 'pending' });
    return bye('הבקשה נשלחה לאישור המנהל');
  }

  // משפטים קבועים: Gemini מקריא כל אחד פעם אחת, וההקלטה נשמרת בימות
  const STATIC = [TERMS, VOICES.map((_, i) => `לקול מספר ${i + 1} הקש ${i + 1}.`).join(' '), MOODS.map(([n], i) => `ל${n} הקש ${i + 1}.`).join(' '), MENU,
    ...["לשיחה עם הבוט הקש 1. לבחירת קול 2. לבחירת מצב רוח 3. לשמיעת הודעות 4. להגדרת צינתוק 5. לבחירת שפה 6. לאורך התשובות 7. לחיפוש באינטרנט 8. לקטיעת הבוט 9. ליצירתיות 10. לזמן המתנה 11. להנחיה אישית 12. לשם הבוט 13. למשפט פתיחה 14.", "שלום. הקו נעול למשתמשים חדשים. כדי לבקש להצטרף, אמור את שמך הפרטי ושם המשפחה, ובסיום הקש סולמית.", "ברוכים הבאים הקו נעול למשתמשים חדשים אמרו שם פרטי ושם משפחה ובסיום הקישו סולמית", "id_list_message=t-אירעה תקלה נסו שוב מאוחר יותר&go_to_folder=hangup", "לקבל צינתוק כשמגיעה לך הודעה? לאישור הקש 1, לסירוב הקש 2.", "ניהול. לבקשות הצטרפות הקש 1. לניהול משתמשים הקש 2. לבקשות שינוי שם הקש 3. לשמיעת שמות המשתתפים הקש 4. לאישור או הרחקה לפי מספר הקש 5. להאזנה לשיחות הקש 6.", "אמור למה אתה רוצה להצטרף לקו, ובסיום הקש סולמית.", "אמרו למה אתם רוצים להצטרף ובסיום הקישו סולמית", "כדי לאפשר לקטוע את הבוט הקש 1. כדי לחסום 2.", "לתשובה קצרה מאוד הקש 1. לקצרה 2. למפורטת 3.", "ליצירתיות נמוכה הקש 1. לרגילה 2. לגבוהה 3.", "להמתנה קצרה הקש 1. לרגילה 2. לארוכה 3.", "לעברית הקש 1. לאנגלית 2. ליידיש 3.", "בקשתך עדיין ממתינה לאישור. שלום.", "הבקשה נשלחה לאישור המנהל. שלום.", "נגמרו הדקות שלך להיום. שלום.", "הקש מספר שעות ובסיום סולמית.", "הקש מספר דקות ובסיום סולמית.", "הגישה שלך לקו חסומה. שלום.", "בקשתך עדיין ממתינה לאישור", "הבקשה נשלחה לאישור המנהל", "להפעלה הקש 1. לכיבוי 2.", "נגמרו הדקות שלך להיום", ", ובסיום הקש סולמית.", "אמור את ההנחיה לבוט", "אמור את משפט הפתיחה", "לא זוהה מספר. שלום.", "הגישה שלך לקו חסומה", "ברוכים הבאים לקו. ", "אמור את שם הבוט", "אין עוד רשומות.", " לניהול הקש 0.", "לא זוהה מספר", "אין הודעות.", "אירעה תקלה", "אין הקשה"]].sort((a, b) => b.length - a.length);
  const fileOf = t => String(parseInt(require('crypto').createHash('md5').update(t).digest('hex').slice(0, 12), 16));
  const voiced = new Set();
  // מפרק משפט לחלקים: הקלטה אם קיימת, אחרת הקראה של ימות
  function sound(text) {
    if (/^f-\/bot(rec|songs)\//.test(text)) return [text]; // הקלטת שיחה או שיר שמור
    const found = STATIC.find(x => text.includes(x));
    if (!found) return text.trim() ? [say2(text.trim())] : [];
    const i = text.indexOf(found), name = fileOf(found);
    return [...sound(text.slice(0, i)), voiced.has(name) ? 'f-/botvoice/' + name : say2(found), ...sound(text.slice(i + found.length))];
  }
  const msg = (...texts) => texts.flatMap(sound).join('.');
  async function prepare() {
    const what = 'ivr2:/botvoice.txt';
    const r = await yemot('GetTextFile', { what });
    const saved = r.contents ? JSON.parse(r.contents) : [];
    if (Array.isArray(saved)) for (const n of saved) voiced.add(n);
    for (const t of STATIC) {
      const name = fileOf(t);
      if (voiced.has(name)) continue;
      const pcm = await tts(t), head = Buffer.alloc(44);
      head.write('RIFF'); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8);
      head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(24000, 24);
      head.writeUInt32LE(48000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
      const form = new FormData();
      form.append('token', KEY || PASS);
      form.append('path', `ivr2:/botvoice/${name}.wav`);
      form.append('convertAudio', '1');
      form.append('file', new Blob([head, pcm], { type: 'audio/wav' }), name + '.wav');
      const up = await (await fetch('https://www.call2all.co.il/ym/api/UploadFile', { method: 'POST', body: form })).json();
      if (up.responseStatus !== 'OK') throw new Error('העלאת הקלטה נכשלה: ' + up.message);
      voiced.add(name);
      await yemot('UploadTextFile', { what, contents: JSON.stringify([...voiced]) });
      log(`הוקלט משפט ${voiced.size} מתוך ${STATIC.length}`);
    }
  }
  // כשהמכסה היומית נגמרת ממשיכים מאוחר יותר
  const later = () => prepare().catch(e => { log('ההקלטות ימשיכו בהמשך: ' + e.message.split('\n')[0]); setTimeout(later, 3 * 3600000).unref(); });
  if (KEY || PASS) later();

  const handle = async c => {
    try {
      await run(c);
      if (!c.ws) endCall(c, 'סוף תפריט', true);
    } catch (e) {
      if (c.dead) return;
      log('שגיאת תפריט: ' + e.message);
      endCall(c, 'תפריט', true);
    }
  };
  handle.store = store;
  handle.api = async (req, res) => {
    let body = '';
    for await (const d of req) { body += d; if (body.length > 1e5) return req.destroy(); }
    const q = new URLSearchParams((req.url.split('?')[1] || '') + '&' + body);
    let out;
    const secret = require('crypto').createHash('sha256').update(env.ADMIN_PASSWORD || '').digest('hex');
    if (!env.ADMIN_PASSWORD || q.get('key') !== secret) out = 'id_list_message=t-שגיאת הרשאה&go_to_folder=hangup';
    else try { out = await join(q, String(q.get('sipext') || '9').replace(/[^\d/]/g, '')); }
    catch (e) { log('שגיאת הרשמה: ' + e.message); out = 'id_list_message=t-אירעה תקלה נסו שוב מאוחר יותר&go_to_folder=hangup'; }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(out);
  };
  return handle;
};

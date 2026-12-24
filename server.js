// בדיקה: האם שרת ב-Render מצליח להירשם לחשבון SIP של ימות המשיח ב-UDP
const dgram = require('dgram');
const http = require('http');
const crypto = require('crypto');

const SERVER = (process.env.SIP_SERVER || '').trim();
const PORT = Number(process.env.SIP_PORT || 5060);
const USER = (process.env.SIP_USERNAME || '').trim();
const PASS = process.env.SIP_PASSWORD || '';

const logs = [];
function log(msg) {
  const line = new Date().toISOString() + ' ' + msg;
  console.log(line);
  logs.push(line);
  if (logs.length > 200) logs.shift();
}

const md5 = s => crypto.createHash('md5').update(s).digest('hex');
const rnd = () => crypto.randomBytes(8).toString('hex');

const sock = dgram.createSocket('udp4');
const callId = rnd() + '@test';
const fromTag = rnd();
let cseq = 0;
let publicHost = '0.0.0.0';
let publicPort = 5060;
let challenge = null;
let lastReply = 0;
let authTries = 0;

function send(text) {
  sock.send(Buffer.from(text), PORT, SERVER, err => {
    if (err) log('שגיאת שליחה: ' + err.message);
  });
}

function authLine() {
  const uri = 'sip:' + SERVER;
  const get = k => (challenge.value.match(new RegExp(k + '="?([^",]+)"?', 'i')) || [])[1];
  const realm = get('realm');
  const nonce = get('nonce');
  const opaque = get('opaque');
  const qop = get('qop');
  const ha1 = md5(`${USER}:${realm}:${PASS}`);
  const ha2 = md5(`REGISTER:${uri}`);
  const cnonce = rnd();
  const response = qop
    ? md5(`${ha1}:${nonce}:00000001:${cnonce}:auth:${ha2}`)
    : md5(`${ha1}:${nonce}:${ha2}`);
  let line = `${challenge.header}: Digest username="${USER}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${response}", algorithm=MD5`;
  if (qop) line += `, qop=auth, nc=00000001, cnonce="${cnonce}"`;
  if (opaque) line += `, opaque="${opaque}"`;
  return line;
}

function register() {
  cseq++;
  const lines = [
    `REGISTER sip:${SERVER} SIP/2.0`,
    `Via: SIP/2.0/UDP ${publicHost}:${publicPort};branch=z9hG4bK${rnd()};rport`,
    'Max-Forwards: 70',
    `From: <sip:${USER}@${SERVER}>;tag=${fromTag}`,
    `To: <sip:${USER}@${SERVER}>`,
    `Call-ID: ${callId}`,
    `CSeq: ${cseq} REGISTER`,
    `Contact: <sip:${USER}@${publicHost}:${publicPort}>`,
    'Expires: 120',
    'User-Agent: zygy-sip-test'
  ];
  if (challenge) lines.push(authLine());
  lines.push('Content-Length: 0', '', '');
  send(lines.join('\r\n'));
}

function reply(msg, status) {
  const copy = msg.split('\r\n\r\n')[0].split('\r\n')
    .filter(l => /^(via|v|from|f|to|t|call-id|i|cseq)\s*:/i.test(l))
    .map(l => (/^(to|t)\s*:/i.test(l) && !/;tag=/i.test(l)) ? l + ';tag=' + fromTag : l);
  send([`SIP/2.0 ${status}`, ...copy, 'Content-Length: 0', '', ''].join('\r\n'));
}

sock.on('message', buf => {
  const msg = buf.toString();
  if (!msg.trim()) return;
  const first = msg.split('\r\n')[0];
  lastReply = Date.now();

  if (first.startsWith('INVITE')) {
    log('★ הגיעה שיחה נכנסת מימות! ★');
    reply(msg, '486 Busy Here');
    return;
  }
  if (first.startsWith('OPTIONS') || first.startsWith('NOTIFY')) {
    reply(msg, '200 OK');
    return;
  }
  if (!first.startsWith('SIP/2.0') || !/CSeq:\s*\d+\s+REGISTER/i.test(msg)) return;

  const received = (msg.match(/received=([\d.]+)/i) || [])[1];
  const rport = (msg.match(/rport=(\d+)/i) || [])[1];
  if (received) publicHost = received;
  if (rport) publicPort = Number(rport);
  log('תשובה מימות: ' + first);

  const code = Number(first.split(' ')[1]);
  if (code === 401 || code === 407) {
    const m = msg.match(/^(WWW|Proxy)-Authenticate:\s*(.+)$/im);
    if (!m) return log('אין פרטי אימות בתשובה');
    if (++authTries > 2) return log('האימות נכשל. בדוק שם משתמש וסיסמה.');
    challenge = {
      header: m[1].toLowerCase() === 'proxy' ? 'Proxy-Authorization' : 'Authorization',
      value: m[2]
    };
    register();
  } else if (code === 200) {
    authTries = 0;
    log('✅ נרשם בהצלחה. עכשיו תתקשר לשלוחה.');
  }
});

sock.on('error', err => log('שגיאת UDP: ' + err.message));

http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(logs.join('\n') || 'אין עדיין לוגים');
}).listen(process.env.PORT || 3000);

if (!SERVER || !USER || !PASS) {
  log('חסרים משתני סביבה: SIP_SERVER, SIP_USERNAME, SIP_PASSWORD');
} else {
  sock.bind(0, () => {
    log(`שולח הרשמה אל ${SERVER}:${PORT}`);
    register();
    setTimeout(() => {
      if (!lastReply) log('❌ לא התקבלה שום תשובה. ייתכן ש-UDP חסום או שכתובת השרת שגויה.');
    }, 10000);
    setInterval(() => { authTries = 0; register(); }, 60000);
    setInterval(() => send('\r\n\r\n'), 20000);
  });
}

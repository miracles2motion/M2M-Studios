import crypto from 'node:crypto';
import tls from 'node:tls';

/**
 * Zero-dependency Studio Neural TTS Synthesizer (Edge Read-Aloud v2 `Sec-MS-GEC` v2 + Weilnet Neural fallback).
 * Supports 16 curated Studio Voices (US, UK, AU, NG) with native SSML `<prosody pitch rate volume>`
 * and requires ZERO server/user API keys.
 */

const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const SEC_MS_GEC_VERSION = '2-143.0.3650.75';
const WIN_EPOCH = 11644473600;
const U32 = 0xffffffffn;

export const STUDIO_VOICE_SERVER_MAP = {
  onyx: { edgeVoice: 'en-US-ChristopherNeural', weilnetVoice: 'en_male_narration', naturalHz: -3, lang: 'en-US' },
  ryan: { edgeVoice: 'en-GB-RyanNeural', weilnetVoice: 'en_uk_001', naturalHz: -2, lang: 'en-GB' },
  fable: { edgeVoice: 'en-GB-ThomasNeural', weilnetVoice: 'en_uk_003', naturalHz: 0, lang: 'en-GB' },
  echo: { edgeVoice: 'en-US-EricNeural', weilnetVoice: 'en_male_cody', naturalHz: -2, lang: 'en-US' },
  brian: { edgeVoice: 'en-US-AndrewMultilingualNeural', weilnetVoice: 'en_us_006', naturalHz: 0, lang: 'en-US' },
  nova: { edgeVoice: 'en-US-AvaMultilingualNeural', weilnetVoice: 'en_us_001', naturalHz: 0, lang: 'en-US' },
  ash: { edgeVoice: 'en-US-GuyNeural', weilnetVoice: 'en_us_009', naturalHz: 0, lang: 'en-US' },
  alloy: { edgeVoice: 'en-US-BrianMultilingualNeural', weilnetVoice: 'en_us_007', naturalHz: 0, lang: 'en-US' },
  sage: { edgeVoice: 'en-US-JennyNeural', weilnetVoice: 'en_female_samc', naturalHz: 0, lang: 'en-US' },
  emma: { edgeVoice: 'en-US-EmmaMultilingualNeural', weilnetVoice: 'en_us_002', naturalHz: 0, lang: 'en-US' },
  sonia: { edgeVoice: 'en-GB-SoniaNeural', weilnetVoice: 'en_au_001', naturalHz: 0, lang: 'en-GB' },
  shimmer: { edgeVoice: 'en-US-MichelleNeural', weilnetVoice: 'en_female_emotional', naturalHz: 0, lang: 'en-US' },
  coral: { edgeVoice: 'en-US-AriaNeural', weilnetVoice: 'en_us_001', naturalHz: 2, lang: 'en-US' },
  aria: { edgeVoice: 'en-US-AnaNeural', weilnetVoice: 'en_us_002', naturalHz: 0, lang: 'en-US' },
  william: { edgeVoice: 'en-AU-WilliamMultilingualNeural', weilnetVoice: 'en_au_002', naturalHz: 0, lang: 'en-AU' },
  ezinne: { edgeVoice: 'en-NG-EzinneNeural', weilnetVoice: 'en_female_samc', naturalHz: 0, lang: 'en-NG' },
};

const SHA256_INITIAL = [
  0x6a09e667n, 0xbb67ae85n, 0x3c6ef372n, 0xa54ff53an,
  0x510e527fn, 0x9b05688cn, 0x1f83d9abn, 0x5be0cd19n,
];
const SHA256_STATE = [
  0xfd9fbea2n, 0x91243ce7n, 0xbe499094n, 0xcd2e1e0an,
  0x6c006f49n, 0x04bd35abn, 0xfeb0a7e4n, 0x03effbd2n,
];
const SHA256_SCHEDULE = [
  0xeb24bf9en, 0x1558691fn, 0xa0c09ee2n, 0x0cfa32ban, 0xa622ee8cn, 0xd1dd9491n, 0xc0dd25a0n,
  0xf9e70ab6n, 0xf0c31573n, 0x7058ce4en, 0x7188e606n, 0x00e5ab33n, 0xd258b060n, 0x72766564n,
];
const SHA256_RC = [
  0x428a2f98n, 0x71374491n, 0xb5c0fbcfn, 0xe9b5dba5n, 0x3956c25bn, 0x59f111f1n, 0x923f82a4n, 0xab1c5ed5n,
  0xd807aa98n, 0x12835b01n, 0x243185ben, 0x550c7dc3n, 0x72be5d74n, 0x80deb1fen, 0x9bdc06a7n, 0xc19bf174n,
  0xe49b69c1n, 0xefbe4786n, 0x0fc19dc6n, 0x240ca1ccn, 0x2de92c6fn, 0x4a7484aan, 0x5cb0a9dcn, 0x76f988dan,
  0x983e5152n, 0xa831c66dn, 0xb00327c8n, 0xbf597fc7n, 0xc6e00bf3n, 0xd5a79147n, 0x06ca6351n, 0x14292967n,
  0x27b70a85n, 0x2e1b2138n, 0x4d2c6dfcn, 0x53380d13n, 0x650a7354n, 0x766a0abbn, 0x81c2c92en, 0x92722c85n,
  0xa2bfe8a1n, 0xa81a664bn, 0xc24b8b70n, 0xc76c51a3n, 0xd192e819n, 0xd6990624n, 0xf40e3585n, 0x106aa070n,
  0x19a4c116n, 0x1e376c08n, 0x2748774cn, 0x34b0bcb5n, 0x391c0cb3n, 0x4ed8aa4an, 0x5b9cca4fn, 0x682e6ff3n,
  0x748f82een, 0x78a5636fn, 0x84c87814n, 0x8cc70208n, 0x90befffan, 0xa4506cebn, 0xbef9a3f7n, 0xc67178f2n,
];
const SHA256_ADJUSTMENT = 0xc9dc06a7n;
const SHA256_BC = [...SHA256_RC.slice(0, 14), SHA256_ADJUSTMENT, ...SHA256_RC.slice(15)];
const CS64_COEFF = [
  [0xe82e91b1n, 0xb32700d0n], [0x44de24c6n, 0x88dff51dn],
  [0x3beb65bcn, 0x29514038n], [0xc89c5933n, 0xb328cbdfn],
  [0x8d1ec211n, 0xd405b4d5n], [0x314ef5d5n, 0x26e55f3cn],
  [0xe92491b1n, 0x607801c6n], [0xf0a5b9d5n, 0x82b2c1fbn],
  [0x06064cf3n, 0xfa51a3dan], [0xda79fa60n, 0x207cc464n],
  [0xbed20560n, 0x3c3c74f3n], [0x89f9c9f8n, 0xd2d14b61n],
  [0x35fa38c6n, 0xbb04a2c1n], [0xcb49e3c6n, 0xc5626167n],
];

const rol16 = (v) => {
  v &= U32;
  return ((v << 16n) | (v >> 16n)) & U32;
};
const rotr = (v, n) => {
  v &= U32;
  return ((v >> BigInt(n)) | (v << BigInt(32 - n))) & U32;
};
const sigma0 = (v) => (rotr(v, 7) ^ rotr(v, 18) ^ ((v & U32) >> 3n)) & U32;
const sigma1 = (v) => (rotr(v, 17) ^ rotr(v, 19) ^ ((v & U32) >> 10n)) & U32;

function sha256Rounds(state, words, firstRound = 0) {
  let [a, b, c, d, e, f, g, h] = state;
  const constants = firstRound === 14 ? SHA256_BC : SHA256_RC;
  for (let i = firstRound; i < 64; i++) {
    const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
    const ch = (e & f) ^ ((~e & U32) & g);
    const t1 = (h + S1 + ch + constants[i] + words[i]) & U32;
    const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const t2 = (S0 + maj) & U32;
    h = g;
    g = f;
    f = e;
    e = (d + t1) & U32;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) & U32;
  }
  return [a, b, c, d, e, f, g, h];
}

function expandSchedule(words, firstWord = 16) {
  for (let i = firstWord; i < 64; i++) {
    words.push((sigma1(words[i - 2]) + words[i - 7] + sigma0(words[i - 15]) + words[i - 16]) & U32);
  }
}

function sha256Digest(buf) {
  const words0 = new Array(14).fill(0n);
  words0.push(BigInt((buf[0] << 16) | (buf[1] << 8) | buf[2]));
  words0.push(BigInt(buf.readUInt32BE(3)));
  for (let i = 16; i < 30; i++) {
    let val = SHA256_SCHEDULE[i - 16];
    if (i - 2 >= 14) val += i === 16 ? (sigma1(words0[i - 2]) ^ 0x000b92c0n) : sigma1(words0[i - 2]);
    if (i - 7 >= 14) val += words0[i - 7];
    if (i - 15 >= 14) val += i === 29 ? (sigma0(words0[i - 15]) ^ 0x059c0b80n) : sigma0(words0[i - 15]);
    words0.push(val & U32);
  }
  words0.push(
    (sigma1(words0[28]) + words0[23] + sigma0(words0[15]) + words0[14] + SHA256_ADJUSTMENT - SHA256_RC[14]) & U32
  );
  expandSchedule(words0, 31);
  const w0 = sha256Rounds(SHA256_STATE, words0, 14);
  let state = SHA256_INITIAL.map((x, idx) => (x + w0[idx]) & U32);

  const rest = buf.subarray(7);
  const totalLen = 57 + buf.length;
  const padZeroLen = (((55 - totalLen) % 64) + 64) % 64;
  const lenBuf = Buffer.alloc(8);
  lenBuf.writeBigUInt64BE(BigInt(totalLen) * 8n);
  const padded = Buffer.concat([rest, Buffer.from([0x80]), Buffer.alloc(padZeroLen), lenBuf]);

  for (let off = 0; off < padded.length; off += 64) {
    const w = [];
    for (let k = 0; k < 16; k++) w.push(BigInt(padded.readUInt32BE(off + k * 4)));
    expandSchedule(w, 16);
    const wk = sha256Rounds(state, w, 0);
    state = state.map((x, idx) => (x + wk[idx]) & U32);
  }
  const out = Buffer.alloc(32);
  state.forEach((v, idx) => out.writeUInt32BE(Number(v), idx * 4));
  return out;
}

function cs64Digest(data, digest) {
  const keyA = BigInt(digest.readUInt32LE(0)) | 1n;
  const keyB = BigInt(digest.readUInt32LE(4)) | 1n;
  const f0 = (keyA * 0x82893933n) & U32;
  const f1 = (keyB * 0x82893933n) & U32;
  const terms = CS64_COEFF.map(([c], idx) => (c * (idx % 2 === 0 ? f0 : f1)) & U32);
  const offsets = CS64_COEFF.map(([, o]) => o);

  const prefixed = Buffer.concat([Buffer.from([0]), data]);
  const rem = (4 - (prefixed.length % 4)) % 4;
  const p4 = Buffer.concat([prefixed, Buffer.alloc(rem)]);
  const words = [];
  for (let i = 0; i < p4.length; i += 4) words.push(BigInt(p4.readUInt32LE(i)));
  if (words.length % 2 === 1) words.push(0n);

  words.forEach((word, idx) => {
    let term = word * (idx % 2 === 0 ? keyA : keyB);
    let offset = rol16(word) * (idx % 2 === 0 ? 0xef0569fbn : 0xc31713dbn);
    if (idx === 0) {
      term += 0xf2f90b1an * f0;
      offset += 0x0b1a0000n;
    }
    terms.push(term & U32);
    offsets.push(offset & U32);
  });

  let swapAcc = 0n;
  let swapLast = 0n;
  let state = 0n;
  let acc = 0n;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i];
    const y = terms[i + 1];
    let t = rol16((offsets[i] + x) & U32);
    let q = (t * 0x76f50f34n) & U32;
    swapAcc += (rol16(q) * 0xc3efea97n + q) & U32;
    t = rol16((offsets[i + 1] + y) & U32);
    q = (t * 0x1881ce3cn) & U32;
    swapLast = (rol16(q) * 0x35bd1ec9n + q) & U32;
    swapAcc = (swapAcc + swapLast) & U32;

    state = (state * keyA + x) & U32;
    state = (rol16(state) * 0xcf98b111n) & U32;
    state = (rol16(state) * 0x87085b9fn) & U32;
    state = (rol16(state) * 0x12ceb96dn) & U32;
    state = (rol16(state) * 0x257e1d83n) & U32;
    acc += state;
    t = (state * keyB + y) & U32;
    t = (rol16(t) * 0xa27416f5n) & U32;
    t = (rol16(t) * 0xd38396ffn) & U32;
    state = (rol16((rol16(t) * 0x7c932b89n) & U32) * 0xbfa49f69n) & U32;
    acc = (acc + state) & U32;
  }
  const out = Buffer.alloc(8);
  out.writeUInt32LE(Number((swapLast ^ state) & U32), 0);
  out.writeUInt32LE(Number((swapAcc ^ acc) & U32), 4);
  return out;
}

export function generateSecMsGecV2(unixSec = Date.now() / 1000) {
  let ticks = Math.floor(unixSec + WIN_EPOCH);
  ticks -= ticks % 300;
  const data = Buffer.from(`${BigInt(ticks) * 10000000n}${TRUSTED_CLIENT_TOKEN}`, 'ascii');
  const digest = sha256Digest(data);
  const cs64 = cs64Digest(data, digest);
  return `${cs64.toString('hex').toUpperCase()}-${digest.toString('hex').toUpperCase()}`;
}

function edgeDateToString() {
  const d = new Date();
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = (n) => String(n).padStart(2, '0');
  return `${days[d.getUTCDay()]} ${months[d.getUTCMonth()]} ${pad(d.getUTCDate())} ${d.getUTCFullYear()} ${pad(
    d.getUTCHours()
  )}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} GMT+0000 (Coordinated Universal Time)`;
}

function encodeClientWsFrame(opcode, payloadBuf) {
  const mask = crypto.randomBytes(4);
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, 0x80 | len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  const masked = Buffer.alloc(len);
  for (let i = 0; i < len; i++) masked[i] = payloadBuf[i] ^ mask[i & 3];
  return Buffer.concat([header, mask, masked]);
}

function resolveServerVoiceSpec(voiceInput) {
  const key = String(voiceInput || 'onyx').trim().toLowerCase();
  if (STUDIO_VOICE_SERVER_MAP[key]) {
    return STUDIO_VOICE_SERVER_MAP[key];
  }
  // Direct Edge Neural ShortName support (e.g., "en-US-AvaMultilingualNeural")
  if (/^[a-z]{2}-[A-Z]{2}-[A-Za-z0-9]+Neural$/i.test(String(voiceInput || '').trim())) {
    const clean = String(voiceInput).trim();
    return {
      edgeVoice: clean,
      weilnetVoice: 'en_us_006',
      naturalHz: 0,
      lang: clean.slice(0, 5),
    };
  }
  return STUDIO_VOICE_SERVER_MAP.onyx;
}

function formatServerProsody({ rate = 1.0, pitch = 0, style = 'natural', naturalHz = 0 }) {
  const clampedRate = Math.max(0.65, Math.min(1.45, Number(rate) || 1.0));
  const styleRate =
    style === 'energetic' ? 0.04 : style === 'cinematic' || style === 'documentary' ? -0.03 : style === 'calm' ? -0.02 : 0;
  const effRate = Math.max(0.65, Math.min(1.45, clampedRate + styleRate));
  const ratePct = Math.round((effRate - 1.0) * 100);
  const rateStr = `${ratePct >= 0 ? '+' : ''}${ratePct}%`;

  const clampedPitch = Math.max(-6, Math.min(6, Number(pitch) || 0));
  const styleHz = style === 'cinematic' ? -3 : style === 'energetic' ? 2 : 0;
  const pitchHz = Math.round(clampedPitch * 3.5 + naturalHz + styleHz);
  const pitchStr = `${pitchHz >= 0 ? '+' : ''}${pitchHz}Hz`;

  return { rateStr, pitchStr };
}

/**
 * Shapes plain narration copy so neural prosody models pause naturally to breathe
 * at em-dashes, colons, parenthetical pivots, and long conjunction clauses instead
 * of rushing through a sentence in one breathless monotone run.
 */
export function shapeScriptForNaturalBreathing(rawText, style = 'natural') {
  let s = String(rawText || '')
    .replace(/[*~]/g, ' ')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';

  // Convert em-dashes, double hyphens, and spaced hyphens into a natural rhetorical pause
  const dashReplacement = style === 'cinematic' || style === 'documentary' ? '... ' : ', ';
  s = s.replace(/\s*(?:—|–|--)\s*/g, dashReplacement);
  s = s.replace(/\s+-\s+/g, dashReplacement);

  // Give colons and semicolons a slight dramatic beat for neural prosody
  if (style === 'cinematic' || style === 'documentary' || style === 'calm') {
    s = s.replace(/:\s+/g, '... ');
  }

  // If a long sentence (> 11 words) has zero commas/periods/pauses, insert a light comma
  // before natural pivot conjunctions so the narrator takes a human micro-breath
  const wordCount = s.split(/\s+/).length;
  if (wordCount >= 11 && !/[,;:.!?…]/.test(s.slice(0, -1))) {
    s = s.replace(
      /\b(\w+\s+\w+\s+\w+\s+\w+)\s+(while|without|before|instead|because|across|leaving|turning)\b/i,
      '$1, $2'
    );
  }

  // Ensure terminal punctuation so the neural model lands its final cadence cleanly instead of clipping high
  if (!/[.!?…]$/.test(s)) {
    s = `${s}.`;
  }

  return s.replace(/\s+/g, ' ').trim();
}

export function synthesizeEdgeNeuralMp3({
  text,
  voice = 'onyx',
  rate = 1.0,
  pitch = 0,
  style = 'natural',
  timeoutMs = 11000,
}) {
  const cleanText = shapeScriptForNaturalBreathing(text, style);

  if (!cleanText) {
    return Promise.reject(new Error('empty_tts_text'));
  }

  const spec = resolveServerVoiceSpec(voice);
  const { rateStr, pitchStr } = formatServerProsody({
    rate,
    pitch,
    style,
    naturalHz: spec.naturalHz,
  });

  return new Promise((resolve, reject) => {
    let settled = false;
    const connId = crypto.randomUUID().replace(/-/g, '');
    const gec = generateSecMsGecV2();
    const wsKey = crypto.randomBytes(16).toString('base64');
    const muid = crypto.randomBytes(16).toString('hex').toUpperCase();
    const path = `/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&ConnectionId=${connId}&Sec-MS-GEC=${gec}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}`;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      sock.destroy();
      reject(new Error('edge_neural_timeout'));
    }, timeoutMs);

    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        sock.destroy();
      } catch {
        // ignore
      }
      if (err) reject(err);
      else resolve(val);
    };

    const sock = tls.connect(
      {
        host: 'speech.platform.bing.com',
        port: 443,
        servername: 'speech.platform.bing.com',
        ALPNProtocols: ['http/1.1'],
      },
      () => {
        sock.write(
          [
            `GET ${path} HTTP/1.1`,
            'Host: speech.platform.bing.com',
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Key: ${wsKey}`,
            'Sec-WebSocket-Version: 13',
            'Pragma: no-cache',
            'Cache-Control: no-cache',
            'Origin: chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
            'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
            'Accept-Language: en-US,en;q=0.9',
            `Cookie: muid=${muid};`,
            '',
            '',
          ].join('\r\n')
        );
      }
    );

    let upgraded = false;
    let buf = Buffer.alloc(0);
    const audioChunks = [];

    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const headLine = buf.subarray(0, idx).toString('utf8').split('\r\n')[0] || '';
        if (!headLine.startsWith('HTTP/1.1 101')) {
          return finish(new Error(`edge_ws_rejected:${headLine}`), null);
        }
        upgraded = true;
        buf = buf.subarray(idx + 4);

        const ts = edgeDateToString();
        const cfg = [
          `X-Timestamp:${ts}`,
          'Content-Type:application/json; charset=utf-8',
          'Path:speech.config',
          '',
          '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"true","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n',
        ].join('\r\n');
        sock.write(encodeClientWsFrame(0x1, Buffer.from(cfg, 'utf8')));

        const escaped = cleanText
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
        const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${spec.lang}'><voice name='${spec.edgeVoice}'><prosody pitch='${pitchStr}' rate='${rateStr}' volume='+0%'>${escaped}</prosody></voice></speak>`;
        const reqId = crypto.randomUUID().replace(/-/g, '');
        const msg = [
          `X-RequestId:${reqId}`,
          'Content-Type:application/ssml+xml',
          `X-Timestamp:${ts}Z`,
          'Path:ssml',
          '',
          ssml,
        ].join('\r\n');
        sock.write(encodeClientWsFrame(0x1, Buffer.from(msg, 'utf8')));
      }

      while (buf.length >= 2) {
        const opcode = buf[0] & 0x0f;
        const masked = (buf[1] & 0x80) !== 0;
        let payloadLen = buf[1] & 0x7f;
        let offset = 2;
        if (payloadLen === 126) {
          if (buf.length < 4) return;
          payloadLen = buf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (buf.length < 10) return;
          payloadLen = Number(buf.readBigUInt64BE(2));
          offset = 10;
        }
        const maskLen = masked ? 4 : 0;
        if (buf.length < offset + maskLen + payloadLen) return;
        let payload = buf.subarray(offset + maskLen, offset + maskLen + payloadLen);
        if (masked) {
          const m = buf.subarray(offset, offset + 4);
          payload = Buffer.from(payload);
          for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3];
        }
        buf = buf.subarray(offset + maskLen + payloadLen);

        if (opcode === 0x2 && payload.length >= 2) {
          const hLen = payload.readUInt16BE(0);
          if (payload.length > 2 + hLen) {
            const hdr = payload.subarray(2, 2 + hLen).toString('utf8');
            if (hdr.includes('Path:audio')) {
              audioChunks.push(payload.subarray(2 + hLen));
            }
          }
        } else if (opcode === 0x1) {
          const txt = payload.toString('utf8');
          if (txt.includes('Path:turn.end')) {
            const full = Buffer.concat(audioChunks);
            if (full.length === 0) {
              return finish(new Error('edge_empty_audio'), null);
            }
            const cbrDurationSec = Number(((full.length * 8) / 48000).toFixed(2));
            return finish(null, {
              buffer: full,
              mimeType: 'audio/mpeg',
              durationSec: cbrDurationSec,
              engineUsed: 'edge-neural',
              voiceResolved: spec.edgeVoice,
              prosodyBaked: true,
            });
          }
        } else if (opcode === 0x8) {
          const full = Buffer.concat(audioChunks);
          if (full.length > 0) {
            return finish(null, {
              buffer: full,
              mimeType: 'audio/mpeg',
              durationSec: Number(((full.length * 8) / 48000).toFixed(2)),
              engineUsed: 'edge-neural',
              voiceResolved: spec.edgeVoice,
              prosodyBaked: true,
            });
          }
          return finish(new Error('edge_ws_closed_before_audio'), null);
        } else if (opcode === 0x9) {
          // Reply pong to server ping
          sock.write(encodeClientWsFrame(0x0a, payload));
        }
      }
    });

    sock.on('error', (err) => finish(err, null));
    sock.on('close', () => {
      const full = Buffer.concat(audioChunks);
      if (full.length > 0) {
        finish(null, {
          buffer: full,
          mimeType: 'audio/mpeg',
          durationSec: Number(((full.length * 8) / 48000).toFixed(2)),
          engineUsed: 'edge-neural',
          voiceResolved: spec.edgeVoice,
          prosodyBaked: true,
        });
      } else {
        finish(new Error('edge_socket_closed'), null);
      }
    });
  });
}

function splitTextForWeilnet(text, maxBytes = 250) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const chunks = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (Buffer.byteLength(next, 'utf8') <= maxBytes) {
      cur = next;
    } else {
      if (cur) chunks.push(cur);
      cur = w;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

export async function synthesizeWeilnetFallbackMp3({ text, voice = 'onyx' }) {
  const spec = resolveServerVoiceSpec(voice);
  const cleanText = String(text || '')
    .replace(/[*~/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const chunks = splitTextForWeilnet(cleanText, 250);
  const buffers = [];

  for (const chunk of chunks) {
    const res = await fetch('https://tiktok-tts.weilnet.workers.dev/api/generation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: chunk, voice: spec.weilnetVoice }),
    });
    if (!res.ok) {
      throw new Error(`weilnet_http_${res.status}`);
    }
    const json = await res.json();
    if (!json?.success || !json?.data) {
      throw new Error(json?.error || 'weilnet_empty');
    }
    buffers.push(Buffer.from(json.data, 'base64'));
  }

  const full = Buffer.concat(buffers);
  return {
    buffer: full,
    mimeType: 'audio/mpeg',
    engineUsed: 'weilnet-neural',
    voiceResolved: spec.weilnetVoice,
    prosodyBaked: false,
  };
}

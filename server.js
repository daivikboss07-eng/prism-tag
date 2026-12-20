/* Pulse Wars AR — Zero-Dependency Local Wi-Fi / Hotspot Multiplayer Server
 * Runs on PC (Windows/Mac/Linux) OR directly on an Android phone in Termux!
 *   Usage: node server.js
 *
 * Optional HTTPS (required by iOS Safari / Android Chrome for camera + GPS on non-localhost):
 *   Place cert.pem and key.pem next to server.js (e.g. from mkcert or openssl) and it auto-enables HTTPS!
 */
'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const ROOT = __dirname;
const PORT = parseInt(process.env.PORT || '8080', 10);
const TLS_CERT = path.join(ROOT, 'cert.pem');
const TLS_KEY = path.join(ROOT, 'key.pem');
const HAS_TLS = fs.existsSync(TLS_CERT) && fs.existsSync(TLS_KEY);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// -------------------- Minimal RFC 6455 WebSocket --------------------
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const rooms = new Map(); // roomCode -> Set<Client>

function wsEncode(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81; // FIN + text
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function parseWsFrames(buf) {
  const messages = [];
  let offset = 0;
  while (offset + 2 <= buf.length) {
    const opcode = buf[offset] & 0x0f;
    const masked = (buf[offset + 1] & 0x80) !== 0;
    let len = buf[offset + 1] & 0x7f;
    let pos = offset + 2;
    if (len === 126) {
      if (pos + 2 > buf.length) break;
      len = buf.readUInt16BE(pos); pos += 2;
    } else if (len === 127) {
      if (pos + 8 > buf.length) break;
      len = Number(buf.readBigUInt64BE(pos)); pos += 8;
    }
    const maskBytes = masked ? 4 : 0;
    if (pos + maskBytes + len > buf.length) break;
    let mask = null;
    if (masked) { mask = buf.subarray(pos, pos + 4); pos += 4; }
    const payload = Buffer.from(buf.subarray(pos, pos + len));
    if (masked) {
      for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
    }
    offset = pos + len;
    messages.push({ opcode, data: payload });
  }
  return { messages, remaining: buf.subarray(offset) };
}

function sendJson(client, obj) {
  if (client.closed) return;
  try {
    client.socket.write(wsEncode(JSON.stringify(obj)));
  } catch {
    cleanupClient(client);
  }
}

function broadcastRoom(roomCode, obj, excludeId = null) {
  const set = rooms.get(roomCode);
  if (!set) return;
  const frame = wsEncode(JSON.stringify(obj));
  for (const c of set) {
    if (c.closed || (excludeId && c.id === excludeId)) continue;
    try { c.socket.write(frame); } catch { cleanupClient(c); }
  }
}

function cleanupClient(client) {
  if (client.closed) return;
  client.closed = true;
  if (client.room && rooms.has(client.room)) {
    const set = rooms.get(client.room);
    set.delete(client);
    broadcastRoom(client.room, { type: 'peer_left', id: client.id });
    if (set.size === 0) rooms.delete(client.room);
  }
  try { client.socket.destroy(); } catch {}
}

function handleUpgrade(req, socket) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );

  const client = {
    id: crypto.randomBytes(4).toString('hex'),
    room: null,
    isHost: false,
    socket,
    buf: Buffer.alloc(0),
    closed: false
  };
  sendJson(client, { type: 'welcome', id: client.id });

  socket.on('data', chunk => {
    client.buf = Buffer.concat([client.buf, chunk]);
    const { messages, remaining } = parseWsFrames(client.buf);
    client.buf = remaining;

    for (const m of messages) {
      if (m.opcode === 0x8) { cleanupClient(client); return; } // close
      if (m.opcode === 0x9) { // ping -> pong
        try { socket.write(Buffer.from([0x8a, 0x00])); } catch {}
        continue;
      }
      if (m.opcode !== 0x1) continue;
      let msg;
      try { msg = JSON.parse(m.data.toString('utf8')); } catch { continue; }
      handleMessage(client, msg);
    }
  });
  socket.on('close', () => cleanupClient(client));
  socket.on('error', () => cleanupClient(client));
}

function handleMessage(client, msg) {
  if (msg.type === 'create_room') {
    const code = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) ||
      crypto.randomBytes(2).toString('hex').toUpperCase();
    if (client.room && rooms.has(client.room)) rooms.get(client.room).delete(client);
    const set = new Set([client]);
    rooms.set(code, set);
    client.room = code;
    client.isHost = true;
    sendJson(client, { type: 'room_created', room: code, id: client.id });
    console.log(`[ROOM ${code}] Created by ${client.id}`);
    return;
  }

  if (msg.type === 'join_room') {
    const code = String(msg.room || '').toUpperCase().trim();
    const set = rooms.get(code);
    if (!set) {
      sendJson(client, { type: 'error', message: `Room "${code}" not found on this server.` });
      return;
    }
    if (client.room && rooms.has(client.room)) rooms.get(client.room).delete(client);
    set.add(client);
    client.room = code;
    client.isHost = false;
    sendJson(client, { type: 'room_joined', room: code, id: client.id, count: set.size });
    broadcastRoom(code, { type: 'peer_joined', id: client.id }, client.id);
    console.log(`[ROOM ${code}] Player ${client.id} joined (${set.size} connected)`);
    return;
  }

  if (msg.type === 'relay' && client.room) {
    // Forward payload to specific peer or entire room
    if (msg.to) {
      const set = rooms.get(client.room);
      if (set) {
        for (const c of set) {
          if (c.id === msg.to) sendJson(c, { type: 'relay', from: client.id, payload: msg.payload });
        }
      }
    } else {
      broadcastRoom(client.room, { type: 'relay', from: client.id, payload: msg.payload }, client.id);
    }
  }
}

// -------------------- HTTP / Static File Server --------------------
function handleRequest(req, res) {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, mode: 'local_ws', rooms: rooms.size, https: HAS_TLS }));
    return;
  }

  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const safePath = path.normalize(path.join(ROOT, rel));
  if (!safePath.startsWith(ROOT)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.readFile(safePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(data);
  });
}

const server = HAS_TLS
  ? https.createServer({ cert: fs.readFileSync(TLS_CERT), key: fs.readFileSync(TLS_KEY) }, handleRequest)
  : http.createServer(handleRequest);

server.on('upgrade', handleUpgrade);

function getLanIps() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    for (const addr of ifs[name] || []) {
      if (addr.family === 'IPv4' && !addr.internal && !addr.address.startsWith('169.254.')) {
        out.push({ name, ip: addr.address });
      }
    }
  }
  return out;
}

server.listen(PORT, '0.0.0.0', () => {
  const proto = HAS_TLS ? 'https' : 'http';
  console.log('\n=====================================================');
  console.log('  PULSE WARS AR — Real-World Multiplayer Server');
  console.log('=====================================================');
  console.log(`  Local:   ${proto}://127.0.0.1:${PORT}`);
  for (const n of getLanIps()) {
    console.log(`  Wi-Fi/Hotspot (${n.name}): ${proto}://${n.ip}:${PORT}`);
  }
  if (!HAS_TLS) {
    console.log('\n  NOTE: Running HTTP (no cert.pem/key.pem found).');
    console.log('  For phone camera & GPS over Wi-Fi/hotspot, generate a quick cert:');
    console.log('    openssl req -x509 -newkey rsa:2048 -keyout key.pem -out cert.pem -days 365 -nodes -subj "/CN=pulsewars.local"');
    console.log('  Then restart: node server.js');
  }
  console.log('=====================================================\n');
});

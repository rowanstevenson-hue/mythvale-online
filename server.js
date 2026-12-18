/*
  MYTHVALE ONLINE SERVER — PASS 01
  --------------------------------
  This server hosts the existing single-file HTML client and provides shared
  player presence and room chat over WebSockets. It is an online co-op foundation,
  not yet a full authoritative MMORPG server: enemy health, quest progression,
  items, trading and combat remain local in this pass.

  Run locally:
    npm install
    npm start
  Then open http://localhost:2567 in two browser windows and join the same room.
*/
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT || 2567);
const CLIENT_FILE = path.join(__dirname, 'public', 'index.html');
const MAX_ROOM_PLAYERS = 24;
const MAX_MESSAGE_BYTES = 4096;
const rooms = new Map();

function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, `http://${req.headers.host || 'localhost'}`).pathname;
  if (pathname === '/health') {
    let players = 0;
    for (const room of rooms.values()) players += room.size;
    return json(res, 200, { ok: true, service: 'mythvale-online', rooms: rooms.size, players });
  }
  if (pathname === '/favicon.ico') {
    res.writeHead(204); return res.end();
  }
  if (pathname !== '/' && pathname !== '/index.html') {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Not found');
  }
  fs.readFile(CLIENT_FILE, (err, data) => {
    if (err) return json(res, 500, { ok: false, error: 'Game client file is missing.' });
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff'
    });
    res.end(data);
  });
});

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: false });

server.on('upgrade', (req, socket, head) => {
  const pathname = new URL(req.url, `http://${req.headers.host || 'localhost'}`).pathname;
  if (pathname !== '/ws') { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
});

function cleanText(value, max = 24) {
  return String(value ?? '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, max);
}
function cleanRoom(value) {
  const room = String(value ?? 'havenfall').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
  return room || 'havenfall';
}
function finite(value, fallback = 0, min = -1200, max = 1200) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}
function safeColor(value, fallback) {
  return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? value : fallback;
}
function cleanCharacter(value, fallbackName) {
  const c = value && typeof value === 'object' ? value : {};
  const races = new Set(['Sylvan', 'Stonekin', 'Emberborn', 'Tidekin']);
  const classes = new Set(['Warden', 'Arcanist', 'Reaver']);
  const builds = new Set(['Lean', 'Athletic', 'Broad']);
  const appearances = [0, 1, 2, 3];
  return {
    name: cleanText(c.name || fallbackName, 18) || 'Wanderer',
    race: races.has(c.race) ? c.race : 'Sylvan',
    klass: classes.has(c.klass) ? c.klass : 'Warden',
    color: safeColor(c.color, '#4e8c72'),
    hairColor: safeColor(c.hairColor, '#493426'),
    appearance: appearances.includes(Number(c.appearance)) ? Number(c.appearance) : 1,
    build: builds.has(c.build) ? c.build : 'Athletic',
    beard: ['none', 'stubble', 'full'].includes(c.beard) ? c.beard : 'none',
    level: Math.round(finite(c.level, 1, 1, 100))
  };
}
function safePlayerSnapshot(data, previous) {
  const character = cleanCharacter(data.character, previous?.name || 'Wanderer');
  return {
    id: previous?.id,
    name: character.name,
    character,
    x: finite(data.x, previous?.x || 0),
    z: finite(data.z, previous?.z || 9),
    heading: finite(data.heading, previous?.heading || 0, -1000, 1000),
    moving: finite(data.moving, 0, 0, 1),
    gaitPhase: finite(data.gaitPhase, 0, -100000, 100000),
    mounted: !!data.mounted,
    interior: cleanText(data.interior, 24).replace(/[^a-zA-Z0-9_-]/g, ''),
    level: Math.round(finite(data.level, character.level, 1, 100)),
    hp: finite(data.hp, 100, 0, 100000),
    maxHp: finite(data.maxHp, 100, 1, 100000),
    lastSeen: Date.now()
  };
}
function roomFor(code) {
  let room = rooms.get(code);
  if (!room) { room = new Map(); rooms.set(code, room); }
  return room;
}
function send(ws, payload) {
  if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 128 * 1024) {
    ws.send(JSON.stringify(payload));
  }
}
function publicPlayer(player) {
  return {
    id: player.id, name: player.name, character: player.character,
    x: player.x, z: player.z, heading: player.heading, moving: player.moving,
    gaitPhase: player.gaitPhase, mounted: player.mounted, interior: player.interior,
    level: player.level, hp: player.hp, maxHp: player.maxHp
  };
}
function broadcast(room, payload, exceptId = null) {
  for (const player of room.values()) {
    if (player.id !== exceptId) send(player.socket, payload);
  }
}

wss.on('connection', ws => {
  ws.isAlive = true;
  ws.roomCode = null;
  ws.playerId = null;
  ws.lastChatAt = 0;
  ws.lastMoveAt = 0;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('error', err => console.warn('WebSocket error:', err.message));

  const helloTimeout = setTimeout(() => {
    if (!ws.playerId) ws.close(4001, 'Send hello first');
  }, 8000);

  ws.on('message', raw => {
    let message;
    try { message = JSON.parse(raw.toString()); }
    catch { send(ws, { type: 'error', message: 'Invalid message format.' }); return; }
    if (!message || typeof message.type !== 'string') return;

    if (message.type === 'hello') {
      if (ws.playerId) return;
      const roomCode = cleanRoom(message.room);
      const room = roomFor(roomCode);
      if (room.size >= MAX_ROOM_PLAYERS) {
        send(ws, { type: 'error', message: 'That world is full. Try another room code.' });
        ws.close(4002, 'Room full'); return;
      }
      clearTimeout(helloTimeout);
      ws.roomCode = roomCode;
      ws.playerId = randomUUID();
      const character = cleanCharacter(message.character, message.name);
      const initial = safePlayerSnapshot({ ...message, character }, null);
      const player = { ...initial, id: ws.playerId, socket: ws };
      room.set(ws.playerId, player);
      send(ws, { type: 'welcome', id: ws.playerId, room: roomCode,
        players: [...room.values()].filter(p => p.id !== ws.playerId).map(publicPlayer) });
      broadcast(room, { type: 'join', player: publicPlayer(player) }, ws.playerId);
      console.log(`${player.name} joined room ${roomCode} (${room.size} players)`);
      return;
    }

    if (!ws.playerId || !ws.roomCode) return;
    const room = rooms.get(ws.roomCode);
    const player = room?.get(ws.playerId);
    if (!room || !player) return;

    if (message.type === 'move') {
      const now = Date.now();
      if (now - ws.lastMoveAt < 25) return; // Ignore excessive update spam.
      ws.lastMoveAt = now;
      const next = safePlayerSnapshot(message, player);
      // Client-side world transitions legitimately change coordinate spaces.
      // For this first pass we accept bounded positions; combat/state authority is
      // intentionally deferred to a later server-side simulation milestone.
      Object.assign(player, next, { id: ws.playerId, socket: ws });
      return;
    }

    if (message.type === 'chat') {
      const now = Date.now();
      if (now - ws.lastChatAt < 500) return;
      ws.lastChatAt = now;
      const text = cleanText(message.text, 160);
      if (!text) return;
      broadcast(room, { type: 'chat', room: ws.roomCode, id: ws.playerId, name: player.name, text });
    }
  });

  ws.on('close', () => {
    clearTimeout(helloTimeout);
    if (!ws.playerId || !ws.roomCode) return;
    const room = rooms.get(ws.roomCode);
    const player = room?.get(ws.playerId);
    if (room && player) {
      room.delete(ws.playerId);
      broadcast(room, { type: 'leave', id: ws.playerId, name: player.name });
      if (room.size === 0) rooms.delete(ws.roomCode);
      console.log(`${player.name} left room ${ws.roomCode}`);
    }
  });
});

// Publish snapshots at 10 Hz. Clients interpolate between these compact updates.
const snapshotTimer = setInterval(() => {
  for (const [code, room] of rooms) {
    const allPlayers = [...room.values()].map(publicPlayer);
    for (const peer of room.values()) {
      send(peer.socket, { type: 'snapshot', players: allPlayers.filter(p => p.id !== peer.id), serverTime: Date.now() });
    }
  }
}, 100);

// Keep connections alive and allow clients to reconnect after interruptions.
const heartbeatTimer = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 25000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Mythvale online server listening on port ${PORT}`);
  console.log(`Local game URL: http://localhost:${PORT}`);
  console.log(`Health check:   http://localhost:${PORT}/health`);
});

function shutdown() {
  clearInterval(snapshotTimer); clearInterval(heartbeatTimer);
  for (const ws of wss.clients) ws.close(1001, 'Server shutting down');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

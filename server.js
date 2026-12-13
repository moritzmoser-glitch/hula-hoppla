// Hula Hoppla – kleiner Insel-Server.
// Liefert das Spiel (index.html) aus und verbindet alle Spieler über WebSocket.
// Jeder Spieler schickt nur seinen eigenen Zustand ("presence"), der Server
// reicht ihn an alle anderen weiter. Mehr braucht es nicht: Tänze laufen bei
// allen gleich, weil der Takt an der Uhrzeit hängt.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 24;           // mehr passen nicht gut auf die Insel
const MAX_MSG = 8 * 1024;         // Bytes pro Nachricht
const MAX_PER_SEC = 40;           // Nachrichten pro Sekunde und Spieler

const page = fs.readFileSync(path.join(__dirname, 'index.html'));

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/' || url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(page);
  }
  if (url === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (url === '/gesund') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok ' + players.size); }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Nicht gefunden');
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG });
const players = new Map(); // id -> { ws, presence }
let nextId = 1;

const send = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
const others = (id, obj) => { const s = JSON.stringify(obj); for (const [pid, p] of players) if (pid !== id && p.ws.readyState === 1) p.ws.send(s); };

wss.on('connection', (ws) => {
  if (players.size >= MAX_PLAYERS) { send(ws, { t: 'voll' }); ws.close(); return; }
  const id = 'p' + (nextId++).toString(36) + Math.random().toString(36).slice(2, 6);
  const me = { ws, presence: {}, count: 0, sec: 0, alive: true };
  players.set(id, me);
  // Neuer Spieler bekommt alle anderen
  const all = {}; for (const [pid, p] of players) if (pid !== id) all[pid] = p.presence;
  send(ws, { t: 'hallo', id, alle: all });
  others(id, { t: 'neu', id });

  ws.on('pong', () => { me.alive = true; });
  ws.on('message', (buf) => {
    const now = Math.floor(Date.now() / 1000);
    if (now !== me.sec) { me.sec = now; me.count = 0; }
    if (++me.count > MAX_PER_SEC) return; // zu viel, verwerfen
    let msg; try { msg = JSON.parse(buf); } catch { return; }
    if (!msg || typeof msg !== 'object' || !msg.p || typeof msg.p !== 'object' || Array.isArray(msg.p)) return;
    // Felder zusammenführen (null löscht ein Feld)
    for (const k of Object.keys(msg.p).slice(0, 32)) { if (msg.p[k] === null) delete me.presence[k]; else me.presence[k] = msg.p[k]; }
    if (JSON.stringify(me.presence).length > MAX_MSG) { me.presence = {}; return; }
    others(id, { t: 'p', id, p: msg.p });
  });
  ws.on('close', () => { players.delete(id); others(id, { t: 'weg', id }); });
  ws.on('error', () => {});
});

// Abgebrochene Verbindungen aufräumen
setInterval(() => {
  for (const [id, p] of players) {
    if (!p.alive) { p.ws.terminate(); players.delete(id); others(id, { t: 'weg', id }); continue; }
    p.alive = false; p.ws.ping();
  }
}, 20000);

server.listen(PORT, () => console.log('Hula Hoppla läuft auf Port ' + PORT));

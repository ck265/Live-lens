const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const PUBLIC_DIR = path.join(__dirname, "public");
const rooms = new Map();
const mime = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml"
};

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, `http://${req.headers.host || "localhost"}`).pathname;
  if (pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ ok: true, service: "LIVE LENS signaling server" }));
  }
  let requested = pathname === "/" ? "/index.html" : decodeURIComponent(pathname);
  const filePath = path.resolve(PUBLIC_DIR, "." + requested);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== path.join(PUBLIC_DIR, "index.html")) {
    res.writeHead(403); return res.end("Forbidden");
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "content-type": mime[path.extname(filePath)] || "application/octet-stream",
      "cache-control": "no-store" });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, maxPayload: 1024 * 1024 });

function send(ws, data) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(data));
}
function leave(ws) {
  if (!ws.room) return;
  const members = rooms.get(ws.room);
  if (members) {
    members.delete(ws);
    for (const member of members) send(member, { type: "peer-left", peerId: ws.id });
    if (!members.size) rooms.delete(ws.room);
  }
  ws.room = null;
}
wss.on("connection", ws => {
  ws.id = crypto.randomUUID();
  ws.on("message", raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || typeof msg.type !== "string") return;

    if (msg.type === "join") {
      const room = String(msg.room || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
      const role = msg.role === "camera" ? "camera" : "viewer";
      if (room.length < 4) return send(ws, { type: "error", message: "Enter a room code with at least 4 characters." });
      leave(ws);
      let members = rooms.get(room);
      if (!members) { members = new Set(); rooms.set(room, members); }
      if (members.size >= 6) return send(ws, { type: "error", message: "This room is full (maximum 6 devices)." });
      ws.room = room; ws.role = role;
      const peers = [...members].map(p => ({ id: p.id, role: p.role }));
      members.add(ws);
      send(ws, { type: "joined", room, selfId: ws.id, peers });
      for (const peer of members) {
        if (peer !== ws) send(peer, { type: "peer-joined", peer: { id: ws.id, role } });
      }
      return;
    }

    if (["offer", "answer", "ice"].includes(msg.type) && ws.room) {
      const target = [...(rooms.get(ws.room) || [])].find(p => p.id === msg.to);
      if (target) send(target, { type: msg.type, from: ws.id, data: msg.data });
    }
    if (msg.type === "leave") leave(ws);
  });
  ws.on("close", () => leave(ws));
  ws.on("error", () => leave(ws));
});

server.listen(PORT, HOST, () => {
  console.log(`LIVE LENS signaling server running at http://${HOST}:${PORT}`);
  console.log("For phone camera access, use HTTPS in production or localhost during development.");
});
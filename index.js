"use strict";
// GoatBot Page Bot : serveur webhook Messenger + chargeur de commandes GoatBot

const fs = require("fs");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { Readable } = require("stream");

// --- .env minimal (sans dépendance) ---
try {
  for (const line of fs.readFileSync(path.join(__dirname, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith("#") && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
} catch (e) { /* pas de .env : on utilise les variables d'environnement */ }

// --- Environnement global façon GoatBot ---
const config = JSON.parse(fs.readFileSync(path.join(__dirname, "config.json"), "utf8"));
global.GoatBot = {
  config,
  commands: new Map(),   // nom ou alias -> commande
  onReply: new Map(),    // messageID du bot -> données pour onReply
  cooldowns: new Map(),
  pageID: process.env.PAGE_ID || null
};
global.client = { cache: {}, dirConfig: __dirname };
global.utils = {
  log: {
    info: (...a) => console.log("[INFO]", ...a),
    warn: (...a) => console.warn("[WARN]", ...a),
    err: (...a) => console.error("[ERR]", ...a)
  },
  randomString: (n = 8) => crypto.randomBytes(n).toString("hex").slice(0, n),
  async getStreamFromURL(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Téléchargement impossible (HTTP ${res.status})`);
    const stream = Readable.from(Buffer.from(await res.arrayBuffer()));
    stream.path = path.basename(new URL(url).pathname) || "fichier";
    return stream;
  }
};

// --- Chargement des commandes (scripts/cmds, comme GoatBot) ---
function loadCommands() {
  const dir = path.join(__dirname, "scripts", "cmds");
  const files = fs.readdirSync(dir).filter(f => f.endsWith(".js"));
  let ok = 0;
  for (const f of files) {
    try {
      const cmd = require(path.join(dir, f));
      if (!cmd.config || !cmd.config.name || (!cmd.onStart && !cmd.onChat)) throw new Error("config.name et onStart/onChat requis");
      const names = [cmd.config.name, ...(cmd.config.aliases || [])].map(n => String(n).toLowerCase());
      for (const n of names) global.GoatBot.commands.set(n, cmd);
      if (typeof cmd.onLoad === "function") cmd.onLoad({});
      ok++;
    } catch (e) {
      global.utils.log.err(`Commande ${f} ignorée :`, e.message);
    }
  }
  global.utils.log.info(`${ok}/${files.length} commandes chargées`);
}
loadCommands();

const { handleWebhook } = require("./core/handler");

// --- Serveur HTTP ---
function verifySignature(raw, header) {
  const secret = process.env.APP_SECRET;
  if (!secret) return true;
  if (!header) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(raw).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(header);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");

  if (req.method === "GET" && url.pathname === "/webhook") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" &&
      url.searchParams.get("hub.verify_token") === (process.env.VERIFY_TOKEN || "mini_bot_verify");
    res.writeHead(ok ? 200 : 403);
    return res.end(ok ? url.searchParams.get("hub.challenge") : "Forbidden");
  }

  if (req.method === "POST" && url.pathname === "/webhook") {
    const chunks = [];
    req.on("data", c => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      if (!verifySignature(raw, req.headers["x-hub-signature-256"])) { res.writeHead(403); return res.end("Bad signature"); }
      res.writeHead(200); res.end("EVENT_RECEIVED"); // répondre vite, traiter ensuite
      let payload;
      try { payload = JSON.parse(raw.toString("utf8")); } catch (e) { return; }
      handleWebhook(payload).catch(e => console.error(e));
    });
    return;
  }

  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(`${config.botName} (page bot GoatBot) en ligne ✅`);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  global.utils.log.info(`${config.botName} écoute sur le port ${PORT} (webhook : /webhook)${process.env.DRY_RUN === "1" ? " [MODE SIMULATION]" : ""}`);
});

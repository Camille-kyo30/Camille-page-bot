"use strict";
// GoatBot Page Bot : serveur webhook Messenger + chargeur de commandes GoatBot

const fs = require("fs");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { Readable } = require("stream");

// Charge les variables locales depuis .env sans écraser celles de l'environnement.
try {
  const envPath = path.join(__dirname, ".env");
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!match || line.trim().startsWith("#")) continue;
      if (process.env[match[1]] === undefined) process.env[match[1]] = match[2];
    }
  }
} catch (error) {
  console.error("Chargement du fichier .env impossible:", error.message);
}

let config;
try {
  config = JSON.parse(fs.readFileSync(path.join(__dirname, "config.json"), "utf8"));
} catch (error) {
  console.error("Impossible de lire config.json:", error.message);
  process.exit(1);
}

const isDryRun = process.env.DRY_RUN === "1";
const appSecret = process.env.APP_SECRET;
const verifyToken = process.env.VERIFY_TOKEN;

if (!isDryRun && !appSecret) {
  console.error("APP_SECRET est obligatoire hors mode simulation.");
  process.exit(1);
}

if (!isDryRun && !verifyToken) {
  console.error("VERIFY_TOKEN est obligatoire hors mode simulation.");
  process.exit(1);
}

if (!isDryRun && !process.env.PAGE_ACCESS_TOKEN) {
  console.error("PAGE_ACCESS_TOKEN est obligatoire hors mode simulation.");
  process.exit(1);
}

global.GoatBot = {
  config,
  commands: new Map(),
  onReply: new Map(),
  cooldowns: new Map(),
  pageID: process.env.PAGE_ID || null
};
global.client = { cache: {}, dirConfig: __dirname };
global.utils = {
  log: {
    info: (...args) => console.log("[INFO]", ...args),
    warn: (...args) => console.warn("[WARN]", ...args),
    err: (...args) => console.error("[ERR]", ...args)
  },
  randomString: (length = 8) => crypto.randomBytes(length).toString("hex").slice(0, length),
  async getStreamFromURL(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Téléchargement impossible (HTTP ${response.status})`);
    const stream = Readable.from(Buffer.from(await response.arrayBuffer()));
    stream.path = path.basename(new URL(url).pathname) || "fichier";
    return stream;
  }
};

// Chargement des commandes depuis le dossier réel du dépôt.
function loadCommands() {
  const dir = path.join(__dirname, "script", "cmd");

  if (!fs.existsSync(dir)) {
    global.utils.log.err(`Dossier de commandes introuvable: ${dir}`);
    return;
  }

  const files = fs.readdirSync(dir).filter((file) => file.endsWith(".js"));
  let loaded = 0;

  for (const file of files) {
    try {
      const commandPath = path.join(dir, file);
      delete require.cache[require.resolve(commandPath)];
      const command = require(commandPath);

      if (!command.config?.name || (!command.onStart && !command.onChat)) {
        throw new Error("config.name et onStart/onChat requis");
      }

      const names = [command.config.name, ...(command.config.aliases || [])]
        .map((name) => String(name).trim().toLowerCase())
        .filter(Boolean);

      for (const name of names) {
        if (global.GoatBot.commands.has(name)) {
          throw new Error(`Nom ou alias dupliqué: ${name}`);
        }
        global.GoatBot.commands.set(name, command);
      }

      if (typeof command.onLoad === "function") command.onLoad({});
      loaded++;
    } catch (error) {
      global.utils.log.err(`Commande ${file} ignorée:`, error.message);
    }
  }

  global.utils.log.info(`${loaded}/${files.length} commandes chargées depuis script/cmd`);
}
loadCommands();

const { handleWebhook } = require("./Core/handler");

function verifySignature(rawBody, signatureHeader) {
  if (isDryRun) return true;
  if (!appSecret) return false;
  if (!signatureHeader?.startsWith("sha256=")) return false;

  const expected = `sha256=${crypto
    .createHmac("sha256", appSecret)
    .update(rawBody)
    .digest("hex")}`;

  const actualBuffer = Buffer.from(signatureHeader);
  const expectedBuffer = Buffer.from(expected);

  return actualBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  if (req.method === "GET" && url.pathname === "/webhook") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");

    if (isDryRun && !verifyToken) {
      res.writeHead(503);
      return res.end("Webhook non configuré");
    }

    const valid = mode === "subscribe" &&
      typeof verifyToken === "string" &&
      crypto.timingSafeEqual(Buffer.from(token || ""), Buffer.from(verifyToken));

    if (!valid || !challenge) {
      res.writeHead(403);
      return res.end("Forbidden");
    }

    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end(challenge);
  }

  if (req.method === "POST" && url.pathname === "/webhook") {
    let size = 0;
    const chunks = [];

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("aborted", () => {
      if (!res.headersSent) res.writeHead(400).end("Request aborted");
    });

    req.on("end", () => {
      if (size > 1024 * 1024) {
        if (!res.headersSent) res.writeHead(413).end("Payload too large");
        return;
      }

      const raw = Buffer.concat(chunks);

      if (!verifySignature(raw, req.headers["x-hub-signature-256"])) {
        res.writeHead(403);
        return res.end("Bad signature");
      }

      let payload;
      try {
        payload = JSON.parse(raw.toString("utf8"));
      } catch (_) {
        res.writeHead(400);
        return res.end("Invalid JSON");
      }

      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("EVENT_RECEIVED");

      Promise.resolve(handleWebhook(payload)).catch((error) => {
        console.error("Erreur du webhook:", error);
      });
    });

    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
});

server.on("clientError", (socket) => socket.destroy());

const PORT = Number(process.env.PORT) || 3000;
server.listen(PORT, () => {
  global.utils.log.info(
    `${config.botName || "Bot"} écoute sur le port ${PORT}` +
    `${isDryRun ? " [MODE SIMULATION]" : ""}`
  );
});

"use strict";

// Appels à l'API Graph / Messenger Platform (sans dépendance, fetch natif de Node 18+)

const path = require("path");

const MAX_LEN = 1900;
const REQUEST_TIMEOUT_MS = 15000;
const MAX_ATTACHMENT_SIZE = 25 * 1024 * 1024;

let dryCounter = 0;
const nameCache = new Map();

function getConfig() {
  return global.GoatBot?.config || {};
}

const base = () => {
  const version = getConfig().graphVersion || "v21.0";
  const safeVersion = String(version).replace(/[^a-zA-Z0-9_.-]/g, "");
  return `https://graph.facebook.com/${safeVersion}`;
};

const token = () => process.env.PAGE_ACCESS_TOKEN || "";
const isDry = () => process.env.DRY_RUN === "1";

function normalizePsid(psid) {
  const value = String(psid == null ? "" : psid).trim();
  if (!value) throw new TypeError("L'identifiant PSID ne peut pas être vide");
  return value;
}

function splitText(text) {
  const out = [];
  let rest = String(text == null ? "" : text);
  if (!rest) return out;

  while (rest.length > MAX_LEN) {
    let cut = rest.lastIndexOf("\n", MAX_LEN);
    if (cut < MAX_LEN / 2) cut = rest.lastIndexOf(" ", MAX_LEN);
    if (cut < MAX_LEN / 2) cut = MAX_LEN;

    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\s/, "");
  }

  if (rest.length) out.push(rest);
  return out;
}

async function fetchJson(url, options = {}) {
  if (typeof fetch !== "function") {
    throw new Error("fetch n'est pas disponible: utilisez Node.js 18 ou supérieur");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    let json = {};

    try {
      json = await response.json();
    } catch (_) {
      // La réponse peut être vide ou ne pas être du JSON.
    }

    if (!response.ok || json.error) {
      const message = json.error?.message || `HTTP ${response.status}`;
      const code = json.error?.code ? ` (${json.error.code})` : "";
      throw new Error(`Graph API: ${message}${code}`);
    }

    return json;
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error(`Graph API: délai dépassé après ${REQUEST_TIMEOUT_MS / 1000}s`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function call(endpoint, body, form) {
  if (isDry()) {
    const isAction = !!body.sender_action;
    const id = isAction ? "dry_action" : `dry_${++dryCounter}`;
    const shown = form
      ? "[envoi de fichier]"
      : JSON.stringify(body.message || body.sender_action || {});

    console.log(`[DRY] ${id} -> ${body.recipient?.id || "inconnu"}: ${shown}`);

    return {
      recipient_id: body.recipient?.id,
      message_id: id
    };
  }

  if (!token()) {
    throw new Error("PAGE_ACCESS_TOKEN n'est pas configuré");
  }

  const url = `${base()}${endpoint}`;

  if (form) {
    return fetchJson(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token()}` },
      body: form
    });
  }

  return fetchJson(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token()}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
}

async function streamToBuffer(stream) {
  if (Buffer.isBuffer(stream)) return stream;

  if (typeof stream?.arrayBuffer === "function") {
    const buffer = Buffer.from(await stream.arrayBuffer());
    if (buffer.length > MAX_ATTACHMENT_SIZE) {
      throw new Error("Pièce jointe trop volumineuse");
    }
    return buffer;
  }

  const chunks = [];
  let size = 0;

  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;

    if (size > MAX_ATTACHMENT_SIZE) {
      throw new Error("Pièce jointe trop volumineuse");
    }

    chunks.push(buffer);
  }

  return Buffer.concat(chunks);
}

function sniffType(buffer, name) {
  if (buffer.length >= 8) {
    const hex = buffer.subarray(0, 8).toString("hex");

    if (hex.startsWith("89504e47")) return "image";
    if (hex.startsWith("ffd8") || hex.startsWith("47494638")) return "image";

    if (
      buffer.subarray(0, 4).toString() === "RIFF" &&
      buffer.subarray(8, 12).toString() === "WEBP"
    ) return "image";

    if (buffer.subarray(4, 8).toString() === "ftyp") return "video";

    if (
      hex.startsWith("494433") ||
      hex.startsWith("fffb") ||
      hex.startsWith("4f676753")
    ) return "audio";
  }

  const ext = path.extname(name || "").toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext)) return "image";
  if ([".mp4", ".mov", ".webm", ".mkv"].includes(ext)) return "video";
  if ([".mp3", ".m4a", ".wav", ".ogg", ".aac"].includes(ext)) return "audio";
  return "file";
}

async function sendText(psid, text) {
  psid = normalizePsid(psid);

  const parts = splitText(text);
  if (parts.length === 0) return null;

  let last;
  for (const part of parts) {
    last = await call("/me/messages", {
      recipient: { id: psid },
      messaging_type: "RESPONSE",
      message: { text: part }
    });
  }

  return last;
}

async function sendAttachment(psid, attachment) {
  psid = normalizePsid(psid);

  if (typeof attachment === "string" && /^https?:\/\//i.test(attachment)) {
    let attachmentUrl;

    try {
      attachmentUrl = new URL(attachment);
      if (!["http:", "https:"].includes(attachmentUrl.protocol)) {
        throw new Error("Protocole invalide");
      }
    } catch (_) {
      throw new TypeError("URL de pièce jointe invalide");
    }

    const type = sniffType(Buffer.alloc(0), attachmentUrl.pathname);

    return call("/me/messages", {
      recipient: { id: psid },
      messaging_type: "RESPONSE",
      message: {
        attachment: {
          type,
          payload: { url: attachmentUrl.href, is_reusable: true }
        }
      }
    });
  }

  if (attachment == null) {
    throw new TypeError("Pièce jointe invalide");
  }

  const buffer = await streamToBuffer(attachment);
  const name = attachment?.path
    ? path.basename(String(attachment.path))
    : "fichier";
  const type = sniffType(buffer, name);

  if (isDry()) {
    return call("/me/messages", {
      recipient: { id: psid },
      message: `${type} ${name} (${buffer.length} o)`
    }, true);
  }

  if (typeof FormData !== "function" || typeof Blob !== "function") {
    throw new Error("Le téléversement nécessite Node.js 18 ou supérieur");
  }

  const form = new FormData();
  form.append("recipient", JSON.stringify({ id: psid }));
  form.append("messaging_type", "RESPONSE");
  form.append("message", JSON.stringify({
    attachment: {
      type,
      payload: { is_reusable: true }
    }
  }));
  form.append("filedata", new Blob([buffer]), name);

  return call("/me/messages", { recipient: { id: psid } }, form);
}

async function send(psid, form) {
  psid = normalizePsid(psid);

  if (typeof form === "string" || typeof form === "number") {
    form = { body: String(form) };
  }

  form = form && typeof form === "object" ? form : {};
  let last = null;

  if (form.body != null && String(form.body).length > 0) {
    last = await sendText(psid, form.body);
  }

  const attachments = form.attachment
    ? (Array.isArray(form.attachment) ? form.attachment : [form.attachment])
    : [];

  for (const attachment of attachments) {
    last = await sendAttachment(psid, attachment);
  }

  return last || {};
}

async function sendAction(psid, action) {
  psid = normalizePsid(psid);

  if (!["mark_seen", "typing_on", "typing_off"].includes(action)) {
    throw new TypeError("Action Messenger invalide");
  }

  await call("/me/messages", {
    recipient: { id: psid },
    sender_action: action
  });
}

async function getUserName(psid) {
  psid = normalizePsid(psid);
  if (nameCache.has(psid)) return nameCache.get(psid);

  let name = "Ami(e)";

  if (!isDry() && token()) {
    try {
      const params = new URLSearchParams({ fields: "first_name,last_name" });

      const json = await fetchJson(
        `${base()}/${encodeURIComponent(psid)}?${params}`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${token()}` }
        }
      );

      if (json.first_name) name = json.first_name;
    } catch (_) {
      // Conserve la valeur par défaut sans bloquer le bot.
    }
  }

  nameCache.set(psid, name);
  return name;
}

module.exports = { send, sendAction, getUserName };

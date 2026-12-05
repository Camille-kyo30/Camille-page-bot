"use strict";
// Appels à l'API Graph / Messenger Platform (sans dépendance, fetch natif de Node 18+)

const path = require("path");

const base = () => `https://graph.facebook.com/${global.GoatBot.config.graphVersion || "v21.0"}`;
const token = () => process.env.PAGE_ACCESS_TOKEN || "";
const isDry = () => process.env.DRY_RUN === "1";
const MAX_LEN = 1900; // limite Messenger : 2000 caractères par message

let dryCounter = 0;
const nameCache = new Map();

async function call(endpoint, body, form) {
  if (isDry()) {
    const isAction = !!body.sender_action;
    const id = isAction ? "dry_action" : `dry_${++dryCounter}`;
    const shown = form ? "[envoi de fichier]" : JSON.stringify(body.message || body.sender_action);
    console.log(`[DRY] ${id} -> ${body.recipient && body.recipient.id}: ${shown}`);
    return { recipient_id: body.recipient && body.recipient.id, message_id: id };
  }
  const url = `${base()}${endpoint}?access_token=${encodeURIComponent(token())}`;
  const res = await fetch(url, form
    ? { method: "POST", body: form }
    : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const msg = (json.error && json.error.message) || `HTTP ${res.status}`;
    throw new Error(`Graph API: ${msg}`);
  }
  return json;
}

function splitText(text) {
  const out = [];
  let rest = String(text);
  while (rest.length > MAX_LEN) {
    let cut = rest.lastIndexOf("\n", MAX_LEN);
    if (cut < MAX_LEN / 2) cut = MAX_LEN;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, "");
  }
  if (rest.length) out.push(rest);
  return out;
}

async function streamToBuffer(s) {
  if (Buffer.isBuffer(s)) return s;
  const chunks = [];
  for await (const c of s) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}

function sniffType(buf, name) {
  if (buf.length > 4) {
    const h = buf.subarray(0, 4).toString("hex");
    if (h === "89504e47" || h.startsWith("ffd8") || h === "47494638") return "image";
    if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return "image";
    if (buf.subarray(4, 8).toString() === "ftyp") return "video";
    if (buf.subarray(0, 3).toString() === "ID3" || h.startsWith("fffb")) return "audio";
    if (h === "4f676753") return "audio";
  }
  const ext = path.extname(name || "").toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext)) return "image";
  if ([".mp4", ".mov", ".webm", ".mkv"].includes(ext)) return "video";
  if ([".mp3", ".m4a", ".wav", ".ogg", ".aac"].includes(ext)) return "audio";
  return "file";
}

async function sendText(psid, text) {
  let last;
  for (const part of splitText(text)) {
    last = await call("/me/messages", {
      recipient: { id: psid },
      messaging_type: "RESPONSE",
      message: { text: part }
    });
  }
  return last;
}

async function sendAttachment(psid, att) {
  // URL directe
  if (typeof att === "string" && /^https?:\/\//i.test(att)) {
    const type = sniffType(Buffer.alloc(0), new URL(att).pathname);
    return call("/me/messages", {
      recipient: { id: psid },
      messaging_type: "RESPONSE",
      message: { attachment: { type, payload: { url: att, is_reusable: true } } }
    });
  }
  // Flux (fs.createReadStream, getStreamFromURL...) ou Buffer
  const buf = await streamToBuffer(att);
  const name = (att && att.path && path.basename(String(att.path))) || "fichier";
  const type = sniffType(buf, name);
  if (isDry()) return call("/me/messages", { recipient: { id: psid }, message: `${type} ${name} (${buf.length} o)` }, true);
  const form = new FormData();
  form.append("recipient", JSON.stringify({ id: psid }));
  form.append("messaging_type", "RESPONSE");
  form.append("message", JSON.stringify({ attachment: { type, payload: { is_reusable: true } } }));
  form.append("filedata", new Blob([buf]), name);
  return call("/me/messages", { recipient: { id: psid } }, form);
}

// form : string ou { body, attachment }
async function send(psid, form) {
  if (typeof form === "string" || typeof form === "number") form = { body: String(form) };
  form = form || {};
  let last = null;
  if (form.body) last = await sendText(psid, form.body);
  const atts = form.attachment ? (Array.isArray(form.attachment) ? form.attachment : [form.attachment]) : [];
  for (const a of atts) last = await sendAttachment(psid, a);
  return last || {};
}

async function sendAction(psid, action) {
  try {
    await call("/me/messages", { recipient: { id: psid }, sender_action: action });
  } catch (e) { /* non bloquant */ }
}

async function getUserName(psid) {
  if (nameCache.has(psid)) return nameCache.get(psid);
  let name = "Ami(e)";
  if (!isDry() && token()) {
    try {
      const res = await fetch(`${base()}/${psid}?fields=first_name,last_name&access_token=${encodeURIComponent(token())}`);
      const j = await res.json();
      if (j.first_name) name = j.first_name;
    } catch (e) { /* garde la valeur par défaut */ }
  }
  nameCache.set(psid, name);
  return name;
}

module.exports = { send, sendAction, getUserName };

"use strict";
// Transforme les événements du webhook Messenger en appels de commandes GoatBot

const graph = require("./graph");
const { usersData, threadsData } = require("./data");

const seen = new Set();
function alreadySeen(mid) {
  if (!mid) return false;
  if (seen.has(mid)) return true;
  seen.add(mid);
  if (seen.size > 2000) seen.delete(seen.values().next().value);
  return false;
}

function isAdmin(id) {
  const fromEnv = (process.env.ADMIN_IDS || "").split(",").map(s => s.trim()).filter(Boolean);
  const all = [...(global.GoatBot.config.adminBot || []), ...fromEnv].map(String);
  return all.includes(String(id));
}

function makeGetLang(cmd) {
  const langs = cmd.langs || {};
  const lang = global.GoatBot.config.language || "fr";
  return (key, ...args) => {
    let t = (langs[lang] || langs.en || langs.fr || {})[key] || key;
    args.forEach((a, i) => { t = t.split("%" + (i + 1)).join(String(a)); });
    return t;
  };
}

function buildMessage(event) {
  const send = async (form, cb) => {
    try {
      const r = await graph.send(event.threadID, form);
      const info = { messageID: r.message_id, threadID: event.threadID, senderID: global.GoatBot.pageID };
      if (cb) cb(null, info);
      return info;
    } catch (e) {
      console.error("Envoi impossible :", e.message);
      if (cb) { cb(e); return null; }
      throw e;
    }
  };
  return {
    send,
    reply: send, // Messenger ne permet pas de citer : reply = send
    unsend: async () => {},   // non supporté par la Send API
    reaction: async () => {}, // non supporté par la Send API
    err: (e) => send(`❌ Erreur : ${e && e.message ? e.message : e}`),
    SyntaxError: (cmd) => send(`⚠️ Utilisation incorrecte. Tape ${global.GoatBot.config.prefix}help ${cmd ? cmd.config.name : ""}`)
  };
}

function buildApi() {
  return {
    sendMessage: async (form, threadID, cb) => {
      try {
        const r = await graph.send(String(threadID), form);
        const info = { messageID: r.message_id, threadID };
        if (cb) cb(null, info);
        return info;
      } catch (e) { if (cb) cb(e); else throw e; }
    },
    getCurrentUserID: () => global.GoatBot.pageID,
    getUserInfo: async (ids) => {
      const out = {};
      for (const id of [].concat(ids)) { const name = await usersData.getName(id); out[id] = { name, firstName: name }; }
      return out;
    },
    markAsReadAll: async () => {},
    setMessageReaction: async () => {},
    unsendMessage: async () => {}
  };
}

function buildContext(event, cmd) {
  return {
    api: buildApi(),
    event,
    message: buildMessage(event),
    usersData,
    threadsData,
    getLang: makeGetLang(cmd),
    commandName: cmd.config.name,
    prefix: global.GoatBot.config.prefix,
    role: isAdmin(event.senderID) ? 2 : 0,
    args: [],
    envCommands: {},
    globalData: { get: async () => null, set: async () => {} }
  };
}

function buildEvent(item, pageID) {
  const m = item.message || {};
  let body = m.text || "";
  if (m.quick_reply && m.quick_reply.payload) body = m.quick_reply.payload;
  if (item.postback) body = item.postback.payload || item.postback.title || "";
  const replyTo = m.reply_to && m.reply_to.mid;
  return {
    type: replyTo ? "message_reply" : "message",
    senderID: String(item.sender.id),
    threadID: String(item.sender.id),
    messageID: m.mid || (item.postback && item.postback.mid) || `pb_${Date.now()}`,
    body,
    attachments: (m.attachments || []).map(a => ({ type: a.type, url: a.payload && a.payload.url })),
    mentions: {},
    isGroup: false,
    timestamp: item.timestamp,
    messageReply: replyTo ? { messageID: replyTo, senderID: pageID, body: "", attachments: [] } : undefined
  };
}

async function handleItem(item, pageID) {
  if (!item.sender || (!item.message && !item.postback)) return;
  if (item.message && item.message.is_echo) return;
  const event = buildEvent(item, pageID);
  if (alreadySeen(event.messageID)) return;

  const G = global.GoatBot;
  graph.sendAction(event.threadID, "mark_seen");
  graph.sendAction(event.threadID, "typing_on");

  const guard = async (cmd, fn, label) => {
    try { await fn(); }
    catch (e) {
      console.error(`Erreur dans ${cmd.config.name} (${label}) :`, e);
      try { await graph.send(event.threadID, `❌ Erreur dans la commande ${cmd.config.name} : ${e.message}`); } catch (_) {}
    }
  };

  // 1) onChat : appelé pour chaque message
  for (const cmd of new Set(G.commands.values())) {
    if (typeof cmd.onChat === "function") {
      const ctx = buildContext(event, cmd);
      ctx.args = event.body.trim().split(/\s+/).filter(Boolean);
      await guard(cmd, () => cmd.onChat(ctx), "onChat");
    }
  }

  // 2) onReply : l'utilisateur a répondu à un message du bot
  if (event.messageReply && G.onReply.has(event.messageReply.messageID)) {
    const data = G.onReply.get(event.messageReply.messageID);
    const cmd = G.commands.get(data.commandName);
    if (cmd && typeof cmd.onReply === "function") {
      const ctx = buildContext(event, cmd);
      ctx.args = event.body.trim().split(/\s+/).filter(Boolean);
      ctx.Reply = data;
      await guard(cmd, () => cmd.onReply(ctx), "onReply");
      return;
    }
  }

  // 3) Commande avec préfixe
  const prefix = G.config.prefix || "";
  const text = event.body.trim();
  if (!text || !text.startsWith(prefix)) return;
  const parts = text.slice(prefix.length).trim().split(/\s+/);
  const name = (parts.shift() || "").toLowerCase();
  if (!name) return;
  const cmd = G.commands.get(name);
  if (!cmd || typeof cmd.onStart !== "function") {
    if (prefix && G.config.unknownCommandMessage !== false) {
      await graph.send(event.threadID, `❓ Commande « ${name} » introuvable. Tape ${prefix}help pour voir la liste.`);
    }
    return;
  }

  const ctx = buildContext(event, cmd);
  ctx.args = parts;

  const needRole = cmd.config.role || 0;
  if (ctx.role < needRole) {
    await graph.send(event.threadID, "⛔ Cette commande est réservée aux admins du bot.");
    return;
  }

  const cdKey = `${cmd.config.name}:${event.senderID}`;
  const wait = (cmd.config.countDown != null ? cmd.config.countDown : 1) * 1000;
  const last = G.cooldowns.get(cdKey) || 0;
  if (Date.now() - last < wait) {
    await graph.send(event.threadID, `⏳ Patiente ${Math.ceil((wait - (Date.now() - last)) / 1000)} s avant de réutiliser cette commande.`);
    return;
  }
  G.cooldowns.set(cdKey, Date.now());

  await guard(cmd, () => cmd.onStart(ctx), "onStart");
}

async function handleWebhook(payload) {
  if (!payload || payload.object !== "page") return;
  for (const entry of payload.entry || []) {
    global.GoatBot.pageID = entry.id;
    for (const item of entry.messaging || []) {
      try { await handleItem(item, entry.id); }
      catch (e) { console.error("Erreur de traitement :", e); }
    }
  }
}

module.exports = { handleWebhook };

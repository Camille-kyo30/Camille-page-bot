"use strict";

// Transforme les événements du webhook Messenger en appels de commandes GoatBot

const graph = require("./graph");
const { usersData, threadsData } = require("./data");

const seen = new Set();

function alreadySeen(messageID) {
  if (!messageID) return false;
  if (seen.has(messageID)) return true;

  seen.add(messageID);
  if (seen.size > 2000) {
    const oldest = seen.values().next().value;
    seen.delete(oldest);
  }

  return false;
}

function isAdmin(id) {
  const fromEnv = (process.env.ADMIN_IDS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const configured = global.GoatBot?.config?.adminBot || [];
  const all = [...configured, ...fromEnv].map(String);
  return all.includes(String(id));
}

function makeGetLang(cmd) {
  const langs = cmd.langs || {};
  const lang = global.GoatBot?.config?.language || "fr";

  return (key, ...args) => {
    const translations = langs[lang] || langs.en || langs.fr || {};
    let text = translations[key] || key;

    args.forEach((value, index) => {
      text = text.split(`%${index + 1}`).join(String(value));
    });

    return text;
  };
}

function getGoatBot() {
  if (!global.GoatBot) {
    throw new Error("global.GoatBot n'est pas initialisé");
  }

  global.GoatBot.config ||= {};
  global.GoatBot.commands ||= new Map();
  global.GoatBot.onReply ||= new Map();
  global.GoatBot.cooldowns ||= new Map();
  global.GoatBot.pageID ||= null;

  return global.GoatBot;
}

function buildMessage(event) {
  const send = async (form, callback) => {
    try {
      const result = await graph.send(event.threadID, form);
      const info = {
        messageID: result.message_id,
        threadID: event.threadID,
        senderID: getGoatBot().pageID
      };

      if (typeof callback === "function") callback(null, info);
      return info;
    } catch (error) {
      console.error("Envoi impossible :", error.message);

      if (typeof callback === "function") {
        callback(error);
        return null;
      }

      throw error;
    }
  };

  const G = getGoatBot();

  return {
    send,
    reply: send,
    unsend: async () => {},
    reaction: async () => {},
    err: (error) => send(`❌ Erreur : ${error?.message || String(error)}`),
    SyntaxError: (cmd) => send(
      `⚠️ Utilisation incorrecte. Tape ${G.config.prefix || ""}help ${cmd?.config?.name || ""}`
    )
  };
}

function buildApi() {
  const G = getGoatBot();

  return {
    sendMessage: async (form, threadID, callback) => {
      try {
        const result = await graph.send(String(threadID), form);
        const info = {
          messageID: result.message_id,
          threadID: String(threadID)
        };

        if (typeof callback === "function") callback(null, info);
        return info;
      } catch (error) {
        if (typeof callback === "function") {
          callback(error);
          return null;
        }
        throw error;
      }
    },

    getCurrentUserID: () => G.pageID,

    getUserInfo: async (ids) => {
      const out = {};
      for (const id of [].concat(ids)) {
        const name = await usersData.getName(id);
        out[id] = { name, firstName: name };
      }
      return out;
    },

    markAsReadAll: async () => {},
    setMessageReaction: async () => {},
    unsendMessage: async () => {}
  };
}

function buildContext(event, cmd) {
  const G = getGoatBot();

  return {
    api: buildApi(),
    event,
    message: buildMessage(event),
    usersData,
    threadsData,
    getLang: makeGetLang(cmd),
    commandName: cmd.config?.name || "",
    prefix: G.config.prefix || "",
    role: isAdmin(event.senderID) ? 2 : 0,
    args: [],
    envCommands: {},
    globalData: {
      get: async () => null,
      set: async () => true
    }
  };
}

function buildEvent(item, pageID) {
  if (!item?.sender?.id) return null;

  const message = item.message || {};
  let body = message.text || "";

  if (message.quick_reply?.payload) {
    body = message.quick_reply.payload;
  }

  if (item.postback) {
    body = item.postback.payload || item.postback.title || "";
  }

  const replyTo = message.reply_to?.mid;
  const messageID =
    message.mid ||
    item.postback?.mid ||
    `pb_${item.timestamp || Date.now()}_${item.sender.id}`;

  return {
    type: replyTo ? "message_reply" : "message",
    senderID: String(item.sender.id),
    threadID: String(item.sender.id),
    messageID,
    body,
    attachments: (message.attachments || []).map((attachment) => ({
      type: attachment.type,
      url: attachment.payload?.url
    })),
    mentions: message.mentions || {},
    isGroup: false,
    timestamp: item.timestamp,
    messageReply: replyTo
      ? {
          messageID: replyTo,
          senderID: String(pageID),
          body: "",
          attachments: []
        }
      : undefined
  };
}

async function runGuard(command, callback, label, event) {
  try {
    await callback();
  } catch (error) {
    const commandName = command?.config?.name || "commande";
    console.error(`Erreur dans ${commandName} (${label}) :`, error);

    try {
      await graph.send(
        event.threadID,
        `❌ Erreur dans la commande ${commandName} : ${error.message}`
      );
    } catch (_) {
      // Ne pas masquer l'erreur initiale si l'envoi échoue aussi.
    }
  }
}

async function handleItem(item, pageID) {
  if (!item?.sender || (!item.message && !item.postback)) return;
  if (item.message?.is_echo) return;

  const event = buildEvent(item, pageID);
  if (!event || alreadySeen(event.messageID)) return;

  const G = getGoatBot();

  void graph.sendAction(event.threadID, "mark_seen").catch(() => {});
  void graph.sendAction(event.threadID, "typing_on").catch(() => {});

  // 1) onChat : appelé pour chaque message entrant.
  for (const command of new Set(G.commands.values())) {
    if (typeof command.onChat === "function") {
      const context = buildContext(event, command);
      context.args = event.body
        .trim()
        .split(/\s+/)
        .filter(Boolean);

      await runGuard(command, () => command.onChat(context), "onChat", event);
    }
  }

  // 2) onReply : l'utilisateur répond à un message enregistré par le bot.
  if (
    event.messageReply &&
    G.onReply.has(event.messageReply.messageID)
  ) {
    const replyData = G.onReply.get(event.messageReply.messageID);
    const command = G.commands.get(replyData.commandName);

    if (command && typeof command.onReply === "function") {
      const context = buildContext(event, command);
      context.args = event.body
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      context.Reply = replyData;

      await runGuard(command, () => command.onReply(context), "onReply", event);
      return;
    }
  }

  // 3) Commande avec préfixe.
  const prefix = G.config.prefix || "";
  const text = event.body.trim();

  if (!prefix || !text.startsWith(prefix)) return;

  const parts = text.slice(prefix.length).trim().split(/\s+/).filter(Boolean);
  const name = (parts.shift() || "").toLowerCase();
  if (!name) return;

  const command = G.commands.get(name);

  if (!command || typeof command.onStart !== "function") {
    if (G.config.unknownCommandMessage !== false) {
      await graph.send(
        event.threadID,
        `❓ Commande « ${name} » introuvable. Tape ${prefix}help pour voir la liste.`
      );
    }
    return;
  }

  const context = buildContext(event, command);
  context.args = parts;

  const requiredRole = command.config?.role || 0;
  if (context.role < requiredRole) {
    await graph.send(
      event.threadID,
      "⛔ Cette commande est réservée aux admins du bot."
    );
    return;
  }

  const cooldownKey = `${command.config?.name || name}:${event.senderID}`;
  const configuredDelay = command.config?.countDown;
  const cooldownMs = (
    configuredDelay != null ? configuredDelay : 1
  ) * 1000;
  const lastExecution = G.cooldowns.get(cooldownKey) || 0;
  const elapsed = Date.now() - lastExecution;

  if (elapsed < cooldownMs) {
    const remaining = Math.ceil((cooldownMs - elapsed) / 1000);
    await graph.send(
      event.threadID,
      `⏳ Patiente ${remaining} s avant de réutiliser cette commande.`
    );
    return;
  }

  G.cooldowns.set(cooldownKey, Date.now());

  await runGuard(
    command,
    () => command.onStart(context),
    "onStart",
    event
  );
}

async function handleWebhook(payload) {
  if (!payload || payload.object !== "page") {
    return { accepted: false, reason: "invalid_object" };
  }

  let processed = 0;

  for (const entry of payload.entry || []) {
    const G = getGoatBot();
    G.pageID = entry.id || G.pageID;

    for (const item of entry.messaging || []) {
      try {
        await handleItem(item, entry.id);
        processed++;
      } catch (error) {
        console.error("Erreur de traitement du webhook:", error);
      }
    }
  }

  return { accepted: true, processed };
}

module.exports = {
  handleWebhook,
  handleItem,
  buildEvent
};

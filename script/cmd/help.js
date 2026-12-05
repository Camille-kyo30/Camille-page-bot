module.exports = {
  config: {
    name: "help",
    aliases: ["aide", "menu"],
    version: "1.0",
    author: "camille uchiha",
    countDown: 3,
    role: 0,
    description: { fr: "Affiche la liste des commandes ou le détail d'une commande", en: "Show commands list" },
    category: "info",
    guide: { fr: "{pn} [nom de la commande]" }
  },

  langs: {
    fr: {
      title: "🎀 Mini bot 🎀",
      hello: "Coucou %1 ! Voici mes commandes :",
      detail: "📖 %1\n• Description : %2\n• Alias : %3\n• Rôle : %4\n• Délai : %5 s\n• Utilisation : %6",
      notFound: "❓ Commande « %1 » introuvable."
    }
  },

  onStart: async function ({ message, args, usersData, event, getLang, prefix }) {
    const text = (v) => (v && typeof v === "object" ? v.fr || v.en || "" : v || "");
    const cmds = [...new Set(global.GoatBot.commands.values())].filter(c => c.onStart);

    if (args[0]) {
      const c = global.GoatBot.commands.get(args[0].toLowerCase());
      if (!c) return message.reply(getLang("notFound", args[0]));
      const guide = text(c.config.guide).replace(/{pn}/g, prefix + c.config.name) || prefix + c.config.name;
      return message.reply(getLang(
        "detail", c.config.name, text(c.config.description) || "—",
        (c.config.aliases || []).join(", ") || "aucun",
        c.config.role >= 2 ? "admin" : "tout le monde",
        c.config.countDown != null ? c.config.countDown : 1, guide
      ));
    }

    const name = await usersData.getName(event.senderID);
    const byCat = {};
    for (const c of cmds) (byCat[c.config.category || "autres"] = byCat[c.config.category || "autres"] || []).push(c.config.name);
    let out = `${getLang("title")}\n${getLang("hello", name)}\n`;
    for (const [cat, names] of Object.entries(byCat)) out += `\n📂 ${cat}\n${names.sort().map(n => `• ${prefix}${n}`).join("\n")}\n`;
    out += `\n💡 ${prefix}help <commande> pour le détail`;
    return message.reply(out);
  }
};

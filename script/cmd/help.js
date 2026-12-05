module.exports = {
  config: {
    name: "help",
    aliases: ["aide", "menu"],
    version: "1.1",
    author: "Camille Kyo",
    countDown: 3,
    role: 0,
    description: {
      fr: "Affiche la liste des commandes ou les détails d'une commande",
      en: "Show the command list or details for a command"
    },
    category: "info",
    guide: { fr: "{pn} [nom de la commande]" }
  },

  langs: {
    fr: {
      title: "🤖 Mini bot",
      hello: "Coucou %1 ! Voici mes commandes :",
      detail: "🧩 %1\n➤ Description : %2\n➤ Alias : %3\n➤ Rôle : %4\n➤ Délai : %5 s\n➤ Utilisation : %6",
      notFound: "❌ Commande « %1 » introuvable."
    }
  },

  onStart: async function ({ message, args, usersData, event, getLang, prefix }) {
    const text = (value) => {
      if (typeof value === "string") return value;
      if (value && typeof value === "object") return value.fr || value.en || "";
      return "";
    };

    if (!global.GoatBot?.commands) {
      return message.reply("Erreur : le gestionnaire de commandes est indisponible.");
    }

    const commandMap = global.GoatBot.commands;
    const commands = [...new Set(commandMap.values())].filter((command) => {
      return command?.onStart && typeof command.onStart === "function";
    });

    const requestedName = args[0]?.trim().toLowerCase();

    if (requestedName) {
      const command = commandMap.get(requestedName);

      if (!command) {
        return message.reply(getLang("notFound", requestedName));
      }

      const guide = text(command.config?.guide)?.replace(/{pn}/g, prefix + command.config.name);
      const aliases = (command.config?.aliases || []).join(", ") || "aucun";
      const role = command.config?.role >= 2 ? "admin" : "tout le monde";
      const countDown = command.config?.countDown != null ? command.config.countDown : 1;

      return message.reply(getLang(
        "detail",
        text(command.config?.name) || "Commande",
        text(command.config?.description) || "—",
        aliases,
        role,
        countDown,
        guide || prefix + (command.config?.name || requestedName)
      ));
    }

    const senderId = event?.senderID;
    const name = senderId && usersData?.getName
      ? await usersData.getName(senderId)
      : "";

    const byCategory = {};
    for (const command of commands) {
      const category = text(command.config?.category) || "autres";
      const commandName = command.config?.name;
      if (!commandName) continue;

      if (!byCategory[category]) byCategory[category] = [];
      byCategory[category].push(commandName);
    }

    let output = `${getLang("title")}\n${getLang("hello", name || "Utilisateur")}\n`;

    for (const [category, names] of Object.entries(byCategory)) {
      output += `\n🧩 ${category}\n${names.sort().map((name) => `  ${prefix}${name}`).join("\n")}\n`;
    }

    output += `\n🧷 ${prefix}help <commande> pour les détails`;
    return message.reply(output);
  }
};

module.exports = {
  config: {
    name: "salut",
    aliases: ["slt", "hello", "coucou", "bonjour", "bonsoir"],
    version: "1.1",
    author: "Camille Kyo",
    countDown: 3,
    role: 0,
    description: {
      fr: "Le bot te salue par ton prénom",
      en: "The bot greets you by name"
    },
    category: "fun",
    guide: { fr: "{pn}", en: "{pn}" }
  },

  langs: {
    fr: {
      greeting: "🎀 Mini bot 🎀\nSalut %1 ! Comment vas-tu aujourd'hui ? 💕",
      fallbackName: "ami"
    },
    en: {
      greeting: "🎀 Mini bot 🎀\nHello %1! How are you today? 💕",
      fallbackName: "friend"
    }
  },

  onStart: async function ({ message, event, usersData, getLang }) {
    try {
      const senderID = event?.senderID;
      let name = getLang("fallbackName");

      if (senderID && usersData?.getName) {
        const retrievedName = await usersData.getName(senderID);

        if (typeof retrievedName === "string" && retrievedName.trim()) {
          name = retrievedName.trim();
        }
      }

      return message.reply(getLang("greeting", name));
    } catch (error) {
      console.error("Erreur dans la commande salut:", error);
      return message.reply(getLang("greeting", getLang("fallbackName")));
    }
  }
};

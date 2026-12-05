module.exports = {
  config: {
    name: "salut",
    aliases: ["slt", "hello", "coucou"],
    version: "1.0",
    author: "camille uchiha",
    countDown: 3,
    role: 0,
    description: { fr: "Le bot te salue par ton prénom" },
    category: "fun",
    guide: { fr: "{pn}" }
  },

  onStart: async function ({ message, event, usersData }) {
    const name = await usersData.getName(event.senderID);
    return message.reply(`🎀 Mini bot 🎀\nSalut ${name} ! Comment vas-tu aujourd'hui ? 💕`);
  }
};

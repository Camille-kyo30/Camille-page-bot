// Exemple de commande avec onReply : fonctionne en répondant (reply) au message du bot dans Messenger
module.exports = {
  config: {
    name: "quiz",
    version: "1.0",
    author: "camille uchha",
    countDown: 5,
    role: 0,
    description: { fr: "Petit quiz de calcul (réponds au message du bot)" },
    category: "fun",
    guide: { fr: "{pn}" }
  },

  onStart: async function ({ message, event, commandName }) {
    const a = 2 + Math.floor(Math.random() * 20);
    const b = 2 + Math.floor(Math.random() * 20);
    const info = await message.reply(`🧠 Combien font ${a} + ${b} ?\n(Réponds à CE message)`);
    global.GoatBot.onReply.set(info.messageID, {
      commandName,
      author: event.senderID,
      answer: a + b
    });
  },

  onReply: async function ({ message, event, Reply, usersData }) {
    if (event.senderID !== Reply.author) return;
    const name = await usersData.getName(event.senderID);
    global.GoatBot.onReply.delete(event.messageReply.messageID);
    if (parseInt(event.body, 10) === Reply.answer) return message.reply(`🎉 Bravo ${name} ! C'est ${Reply.answer}.`);
    return message.reply(`😅 Raté ${name}... la bonne réponse était ${Reply.answer}.`);
  }
};

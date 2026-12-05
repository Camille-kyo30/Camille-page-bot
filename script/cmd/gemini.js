const { callGeminiAPI } = require('../utils/callGeminiAPI');

const MAX_MESSAGE_LENGTH = 2000;

module.exports = {
  name: 'gemini',
  description: 'Ask a question to the Gemini AI',
  author: 'Camille uchiha',

  async execute(senderId, args, pageAccessToken, sendMessage) {
    const prompt = Array.isArray(args) ? args.join(' ').trim() : '';

    if (!prompt) {
      return sendMessage(
        senderId,
        { text: 'Please provide a question after the /gemini command.' },
        pageAccessToken
      );
    }

    try {
      await sendMessage(
        senderId,
        { text: 'Please wait, I am processing your request...' },
        pageAccessToken
      );

      const response = await callGeminiAPI(prompt);
      const text = typeof response === 'string' ? response.trim() : '';

      if (!text) {
        throw new Error('Gemini API returned an empty response');
      }

      const messages = splitMessageIntoChunks(text, MAX_MESSAGE_LENGTH);

      for (const message of messages) {
        await sendMessage(
          senderId,
          { text: message },
          pageAccessToken
        );
      }
    } catch (error) {
      console.error('Error calling Gemini API:', error);
      await sendMessage(
        senderId,
        { text: 'Sorry, there was an error processing your request. Please try again later.' },
        pageAccessToken
      );
    }
  }
};

function splitMessageIntoChunks(message, chunkSize) {
  const chunks = [];

  for (let start = 0; start < message.length; start += chunkSize) {
    let end = Math.min(start + chunkSize, message.length);

    if (end < message.length) {
      const lastSpace = message.lastIndexOf(' ', end);
      if (lastSpace > start) {
        end = lastSpace;
      }
    }

    chunks.push(message.slice(start, end).trim());

    // Skip the whitespace where the chunk ended on a word boundary.
    if (message[end] === ' ') {
      start = end;
    }
  }

  return chunks.filter(Boolean);
}

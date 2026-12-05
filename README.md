# GoatBot Page Bot 🎀

Fork de GoatBot qui tourne comme **page bot Facebook** (Messenger Platform).
Les commandes GoatBot (`config`, `onStart`, `onChat`, `onReply`, `langs`) fonctionnent telles quelles.
Le moteur n'a aucune dépendance ; `axios` et `fs-extra` sont installés seulement pour tes commandes.

## Installation

1. `npm install`
2. Copie `.env.example` en `.env` et remplis `PAGE_ACCESS_TOKEN`, `VERIFY_TOKEN`, `APP_SECRET`, `ADMIN_IDS`.
3. `npm start` (ou `npm run dry` pour tester sans Facebook).
4. Le serveur doit être accessible en HTTPS (Render, Railway, VPS + domaine, ou `ngrok http 3000` pour tester).

## Configuration côté Meta

1. Sur developers.facebook.com, crée une app de type **Business** et ajoute le produit **Messenger**.
2. Dans *Paramètres API de Messenger*, lie ta Page et génère le **jeton d'accès de la Page** (`PAGE_ACCESS_TOKEN`).
3. Configure le webhook : URL `https://TON-DOMAINE/webhook`, jeton de vérification = ton `VERIFY_TOKEN`.
4. Abonne la Page aux champs : `messages`, `messaging_postbacks`.
5. Tant que l'app est en mode développement, seuls les admins/testeurs de l'app peuvent écrire au bot. Pour le public : passe l'app en mode Live (avec la permission `pages_messaging`).

## Ajouter tes commandes GoatBot

Copie tes fichiers dans `scripts/cmds/`. Ils sont chargés au démarrage.

Compatible : `message.reply/send`, `api.sendMessage`, `event.senderID/threadID/body/attachments/messageReply`, `usersData` (get/set/getName/addMoney/subtractMoney/getAll), `threadsData`, `getLang`, `global.GoatBot.onReply`, `global.utils.getStreamFromURL`, pièces jointes (image, vidéo, audio, fichier) par flux ou URL.

Différences dues à Messenger :
- Pas de groupes : `threadID` = identifiant de l'utilisateur (PSID).
- `message.unsend` et `message.reaction` ne font rien (non supportés par l'API).
- `onReply` fonctionne quand l'utilisateur utilise « Répondre » sur le message du bot.
- `onEvent`, `onReaction` et les commandes réservées aux groupes ne sont pas gérés.
- Les messages sont découpés à 1900 caractères (limite Messenger de 2000).
- Hors fenêtre de 24 h après le dernier message de l'utilisateur, Facebook refuse l'envoi.

## Réglages (`config.json`)

- `prefix` : préfixe des commandes (`","` par défaut ; `""` pour répondre sans préfixe)
- `adminBot` : liste de PSID admins (en plus de `ADMIN_IDS`)
- `language` : langue des `langs` des commandes
- `unknownCommandMessage` : répondre quand la commande n'existe pas

## Trouver ton PSID admin

Envoie un message au bot avec `DRY_RUN=1` : l'identifiant apparaît dans la console, ou ajoute une commande qui renvoie `event.senderID`.

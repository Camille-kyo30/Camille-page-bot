# GoatBot Page Bot 🎀

Fork de GoatBot qui fonctionne comme **bot Messenger relié à une Page Facebook**. Le bot ne se connecte pas à un compte Facebook avec un identifiant et un mot de passe : Meta lui envoie les messages reçus par la Page via un webhook HTTPS, puis le bot répond avec l'API Messenger et un jeton d'accès de Page.

Les commandes GoatBot (`config`, `onStart`, `onChat`, `onReply`, `langs`) sont prises en charge. Le moteur n'a pas de dépendance externe ; `axios` et `fs-extra` sont disponibles pour les commandes.

## Comment la connexion fonctionne

1. Une personne envoie un message à ta **Page Facebook**.
2. Meta transmet l'événement à l'adresse HTTPS `/webhook` de ce bot.
3. Le bot traite le message et répond via l'API Messenger, en utilisant `PAGE_ACCESS_TOKEN`.

Il faut donc une Page Facebook, une application Meta avec Messenger configuré, et un serveur Node.js accessible publiquement en HTTPS. Le bot ne peut pas recevoir les messages tant que le webhook n'est pas vérifié et que la Page n'est pas abonnée aux événements.

## 1. Installer le bot

Prérequis : Node.js 18 ou plus récent et npm.

```bash
# Récupère le dépôt, puis entre dans son dossier
 git clone https://github.com/Camille-kyo30/Camille-page-bot.git
cd Camille-page-bot
npm install
```

Crée un fichier `.env` à la racine en copiant `.env.example`, puis renseigne les valeurs. Ne publie jamais `.env` et ne partage pas tes jetons ou secrets.

```dotenv
PORT=3000
PAGE_ID=
PAGE_ACCESS_TOKEN=COLLE_ICI_LE_JETON_D_ACCES_DE_LA_PAGE
VERIFY_TOKEN=choisis_une_longue_valeur_secrete
APP_SECRET=COLLE_ICI_LE_SECRET_DE_L_APPLICATION_META
ADMIN_IDS=
DRY_RUN=0
```

- `PAGE_ACCESS_TOKEN` : jeton d'accès de la Page, créé dans les paramètres Messenger de l'application Meta.
- `VERIFY_TOKEN` : chaîne secrète que **tu choisis**. Elle doit être identique dans `.env` et dans la configuration du webhook Meta. Ce n'est pas le jeton d'accès.
- `APP_SECRET` : secret de l'application, disponible dans ses paramètres généraux Meta. Il sert à vérifier les notifications reçues.
- `PAGE_ID` : identifiant numérique de la Page ; recommandé pour filtrer les événements de la Page attendue.
- `ADMIN_IDS` : PSID des administrateurs, séparés par des virgules. Le PSID est l'identifiant d'une personne vu par cette Page, pas son nom d'utilisateur Facebook.
- `DRY_RUN=0` : mode normal. Mets `DRY_RUN=1` pour une simulation sans envoi à Facebook.

## 2. Créer et configurer l'application Meta

1. Va sur [Meta for Developers](https://developers.facebook.com/) et crée une application de type **Business**.
2. Ajoute/configure le produit **Messenger** et sélectionne la Page Facebook que tu veux relier.
3. Dans les paramètres de l'API Messenger, génère le **jeton d'accès de cette Page** et copie-le dans `PAGE_ACCESS_TOKEN`.
4. Récupère l'**App Secret** dans les paramètres généraux de l'application et copie-le dans `APP_SECRET`.
5. Dans les réglages du webhook Messenger, saisis l'URL de rappel de ton serveur :
   `https://TON-DOMAINE/webhook`
6. Saisis comme jeton de vérification exactement la même valeur que `VERIFY_TOKEN` dans `.env`, puis valide la configuration. Meta envoie une demande de vérification ; le serveur doit être démarré et accessible à cette adresse.
7. Abonne la Page aux champs `messages` et `messaging_postbacks` (et confirme l'abonnement de la Page si Meta le demande).

Le serveur doit être en ligne, accessible depuis Internet et utiliser HTTPS. En local, tu peux créer un tunnel temporaire avec `ngrok http 3000`, puis mettre l'URL HTTPS fournie par ngrok suivie de `/webhook` dans Meta. L'URL du tunnel peut changer au redémarrage.

## 3. Démarrer et vérifier la connexion

Démarre le bot depuis le dossier du projet :

```bash
npm start
```

Le terminal doit indiquer que le bot écoute sur le port configuré (3000 par défaut). Garde le processus actif : si le serveur s'arrête, le bot ne recevra plus de messages.

Dans Meta, utilise **Vérifier et enregistrer** pour le webhook. Une fois la vérification réussie, envoie un message à la Page depuis un compte autorisé. Le bot devrait recevoir l'événement et répondre. Vérifie les journaux du serveur si la vérification ou la réponse échoue.

Pour lancer une simulation sans envoyer de message à Facebook, utilise `npm run dry` ou définis `DRY_RUN=1`. Ce mode sert aux essais locaux ; il ne remplace pas la configuration du webhook Meta pour recevoir les vrais messages.

## Héberger le bot en continu

Pour que le bot reste disponible, déploie-le sur un hébergeur qui prend en charge Node.js (par exemple Render, Railway ou un VPS), avec une adresse HTTPS publique. Configure les variables du fichier `.env` dans les **variables d'environnement/secrets** de l'hébergeur, puis lance `npm start`. Mets ensuite dans Meta l'URL publique de l'hébergeur, terminée par `/webhook`.

Ne mets pas les secrets dans le code ou dans un dépôt public. Si un jeton ou un secret est exposé, révoque-le ou régénère-le dans Meta.

## Mode développement et accès public

En mode développement, l'application ne peut généralement échanger qu'avec les administrateurs, développeurs et testeurs autorisés de l'application. Pour permettre au public d'écrire au bot, configure les accès et autorisations nécessaires dans Meta, notamment `pages_messaging`, puis soumets l'application à la revue si Meta l'exige et passe-la en mode **Live**. Les exigences de Meta peuvent varier selon l'application et les comptes concernés.

Messenger impose aussi une fenêtre de messagerie : en règle générale, les réponses automatiques sont limitées aux 24 heures suivant le dernier message de la personne. Respecte les règles et politiques de Meta.

## Ajouter tes commandes GoatBot

Place les fichiers `.js` de commandes dans `script/cmd/` (ce chemin est sensible aux majuscules/minuscules). Les commandes présentes dans ce dossier sont chargées au démarrage.

Compatibilité : `message.reply/send`, `api.sendMessage`, `event.senderID/threadID/body/attachments/messageReply`, `usersData` (`get/set/getName/addMoney/subtractMoney/getAll`), `threadsData` et `getLang`.

Différences liées à Messenger :
- Il n'y a pas de groupes : `threadID` correspond à l'identifiant de la personne (PSID).
- `message.unsend` et `message.reaction` ne sont pas pris en charge par l'API.
- `onReply` fonctionne lorsque la personne répond à un message du bot.
- `onEvent`, `onReaction` et les commandes réservées aux groupes ne sont pas gérés.
- Les longs messages sont découpés en segments de 1900 caractères.

## Réglages (`config.json`)

- `prefix` : préfixe des commandes (`,` par défaut ; `""` pour répondre sans préfixe).
- `adminBot` : liste de PSID admins, en complément de `ADMIN_IDS`.
- `language` : langue utilisée par les `langs` des commandes.
- `unknownCommandMessage` : réponse envoyée quand la commande n'existe pas.

## Trouver le PSID d'un administrateur

Envoie un message à la Page pendant que le bot tourne et consulte les journaux du serveur, ou ajoute temporairement une commande qui renvoie `event.senderID`. Ajoute ensuite ce PSID à `ADMIN_IDS` (ou à `adminBot` dans `config.json`).

"use strict";

const fs = require("fs");
const path = require("path");
const graph = require("./graph");

const DATA_DIR = path.join(__dirname, "..", "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const THREADS_FILE = path.join(DATA_DIR, "threads.json");

let usersDb = {};
let threadsDb = {};
let usersTimer = null;
let threadsTimer = null;

function clone(value) {
  return typeof structuredClone === "function"
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value));
}

function loadJson(filePath, fallback = {}) {
  try {
    if (!fs.existsSync(filePath)) return fallback;

    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : fallback;
  } catch (error) {
    console.error(`Impossible de lire ${filePath} :`, error.message);
    return fallback;
  }
}

usersDb = loadJson(USERS_FILE);
threadsDb = loadJson(THREADS_FILE);

function saveJson(filePath, getData, timerName) {
  if (timerName === "users") clearTimeout(usersTimer);
  else clearTimeout(threadsTimer);

  const timer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });

      const temporaryFile = `${filePath}.tmp`;
      fs.writeFileSync(temporaryFile, JSON.stringify(getData(), null, 2), "utf8");
      fs.renameSync(temporaryFile, filePath);
    } catch (error) {
      console.error(`Sauvegarde impossible pour ${filePath} :`, error.message);
    }
  }, 300);

  if (timerName === "users") usersTimer = timer;
  else threadsTimer = timer;
}

function saveUsers() {
  saveJson(USERS_FILE, () => usersDb, "users");
}

function saveThreads() {
  saveJson(THREADS_FILE, () => threadsDb, "threads");
}

function normalizeId(id) {
  if (id === null || id === undefined || String(id).trim() === "") {
    throw new TypeError("L’identifiant ne peut pas être vide");
  }

  return String(id);
}

function isSafeKey(key) {
  return key !== "__proto__" && key !== "prototype" && key !== "constructor";
}

function getPath(object, propertyPath) {
  if (!propertyPath) return clone(object);

  return String(propertyPath)
    .split(".")
    .filter(Boolean)
    .reduce((current, key) => {
      if (current == null || typeof current !== "object" || !isSafeKey(key)) {
        return undefined;
      }

      return current[key];
    }, object);
}

function setPath(object, propertyPath, value) {
  const keys = String(propertyPath).split(".").filter(Boolean);

  if (keys.length === 0) {
    throw new TypeError("Le chemin ne peut pas être vide");
  }

  if (keys.some((key) => !isSafeKey(key))) {
    throw new Error("Chemin de propriété dangereux");
  }

  const lastKey = keys.pop();
  let current = object;

  for (const key of keys) {
    if (
      typeof current[key] !== "object" ||
      current[key] === null ||
      Array.isArray(current[key])
    ) {
      current[key] = {};
    }

    current = current[key];
  }

  current[lastKey] = value;
  return object;
}

async function ensureUser(id) {
  id = normalizeId(id);

  if (!usersDb[id]) {
    let name = "Utilisateur inconnu";

    try {
      name = await graph.getUserName(id) || name;
    } catch (error) {
      console.error(`Impossible de récupérer le nom de l’utilisateur ${id} :`, error.message);
    }

    usersDb[id] = {
      userID: id,
      name,
      money: 0,
      exp: 0,
      data: {}
    };

    saveUsers();
  }

  return usersDb[id];
}

function normalizeAmount(amount) {
  const number = Number(amount);

  if (!Number.isFinite(number)) {
    throw new TypeError("Le montant doit être un nombre valide");
  }

  return number;
}

const usersData = {
  async get(id, propertyPath) {
    const user = await ensureUser(id);

    return propertyPath
      ? getPath(user, propertyPath)
      : clone(user);
  },

  async set(id, value, propertyPath) {
    const user = await ensureUser(id);

    if (propertyPath) {
      setPath(user, propertyPath, value);
    } else {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new TypeError("La valeur doit être un objet");
      }

      for (const [key, item] of Object.entries(value)) {
        if (isSafeKey(key)) user[key] = item;
      }
    }

    saveUsers();
    return clone(user);
  },

  async getName(id) {
    return (await ensureUser(id)).name;
  },

  async addMoney(id, amount) {
    const user = await ensureUser(id);
    user.money = normalizeAmount(user.money || 0) + normalizeAmount(amount);
    saveUsers();
    return user.money;
  },

  async subtractMoney(id, amount) {
    const user = await ensureUser(id);
    user.money = normalizeAmount(user.money || 0) - normalizeAmount(amount);
    saveUsers();
    return user.money;
  },

  async getAll() {
    return clone(Object.values(usersDb));
  }
};

const threadsData = {
  async get(id, propertyPath) {
    id = normalizeId(id);

    if (!threadsDb[id]) {
      threadsDb[id] = {
        threadID: id,
        threadName: "Messenger",
        members: [],
        adminIDs: [],
        isGroup: false,
        data: {},
        settings: {}
      };

      saveThreads();
    }

    return propertyPath
      ? getPath(threadsDb[id], propertyPath)
      : clone(threadsDb[id]);
  },

  async set(id, value, propertyPath) {
    const thread = await this.get(id);

    if (propertyPath) {
      setPath(thread, propertyPath, value);
    } else {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new TypeError("La valeur doit être un objet");
      }

      for (const [key, item] of Object.entries(value)) {
        if (isSafeKey(key)) thread[key] = item;
      }
    }

    saveThreads();
    return clone(thread);
  },

  async getAll() {
    return clone(Object.values(threadsDb));
  }
};

function saveNow() {
  try {
    clearTimeout(usersTimer);
    clearTimeout(threadsTimer);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(USERS_FILE, JSON.stringify(usersDb, null, 2), "utf8");
    fs.writeFileSync(THREADS_FILE, JSON.stringify(threadsDb, null, 2), "utf8");
  } catch (error) {
    console.error("Sauvegarde finale impossible :", error.message);
  }
}

process.on("beforeExit", saveNow);
process.on("SIGINT", () => {
  saveNow();
  process.exit(0);
});
process.on("SIGTERM", () => {
  saveNow();
  process.exit(0);
});

module.exports = { usersData, threadsData };

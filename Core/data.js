"use strict";
// usersData / threadsData compatibles GoatBot, sauvegardés en JSON (data/users.json)

const fs = require("fs");
const path = require("path");
const graph = require("./graph");

const FILE = path.join(__dirname, "..", "data", "users.json");
let db = {};
try { db = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) { db = {}; }

let timer = null;
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      fs.writeFileSync(FILE + ".tmp", JSON.stringify(db));
      fs.renameSync(FILE + ".tmp", FILE);
    } catch (e) { console.error("Sauvegarde impossible :", e.message); }
  }, 300);
}

function getPath(obj, p) {
  return String(p).split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setPath(obj, p, v) {
  const keys = String(p).split(".");
  const last = keys.pop();
  let o = obj;
  for (const k of keys) { if (typeof o[k] !== "object" || o[k] === null) o[k] = {}; o = o[k]; }
  o[last] = v;
}

async function ensure(id) {
  id = String(id);
  if (!db[id]) {
    db[id] = { userID: id, name: await graph.getUserName(id), money: 0, exp: 0, data: {} };
    save();
  }
  return db[id];
}

const usersData = {
  async get(id, p) {
    const u = await ensure(id);
    return p ? getPath(structuredClone(u), p) : structuredClone(u);
  },
  async set(id, value, p) {
    const u = await ensure(id);
    if (p) setPath(u, p, value); else Object.assign(u, value);
    save();
    return structuredClone(u);
  },
  async getName(id) { return (await ensure(id)).name; },
  async addMoney(id, n) { const u = await ensure(id); u.money = (u.money || 0) + Number(n); save(); return u.money; },
  async subtractMoney(id, n) { const u = await ensure(id); u.money = (u.money || 0) - Number(n); save(); return u.money; },
  async getAll() { return Object.values(structuredClone(db)); }
};

// Messenger = conversations 1-à-1 : un « thread » minimal par utilisateur
const threads = {};
const threadsData = {
  async get(id, p) {
    id = String(id);
    if (!threads[id]) threads[id] = { threadID: id, threadName: "Messenger", members: [], adminIDs: [], isGroup: false, data: {}, settings: {} };
    return p ? getPath(threads[id], p) : threads[id];
  },
  async set(id, value, p) {
    const t = await this.get(id);
    if (p) setPath(t, p, value); else Object.assign(t, value);
    return t;
  },
  async getAll() { return Object.values(threads); }
};

module.exports = { usersData, threadsData };

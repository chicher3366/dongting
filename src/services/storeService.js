const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');

const STORE_FILE = path.join(config.dataDir, 'store.json');

function ensureStore() {
  if (!fs.existsSync(config.dataDir)) {
    fs.mkdirSync(config.dataDir, { recursive: true });
  }
  if (!fs.existsSync(STORE_FILE)) {
    const initial = { users: {}, analyses: {}, playlists: {}, orders: {} };
    fs.writeFileSync(STORE_FILE, JSON.stringify(initial, null, 2), 'utf8');
  }
}

function readStore() {
  ensureStore();
  try {
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      users: parsed.users || {},
      analyses: parsed.analyses || {},
      playlists: parsed.playlists || {},
      orders: parsed.orders || {},
    };
  } catch (_err) {
    return { users: {}, analyses: {}, playlists: {}, orders: {} };
  }
}

function writeStore(data) {
  ensureStore();
  const tempFile = `${STORE_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tempFile, STORE_FILE);
}

function generateId(prefix = 'dt') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function upsertUser(openid, patch = {}) {
  const store = readStore();
  const existing = store.users[openid] || { openid, createdAt: new Date().toISOString() };
  const updated = { ...existing, ...patch, openid, updatedAt: new Date().toISOString() };
  store.users[openid] = updated;
  writeStore(store);
  return updated;
}

function saveAnalysis(openid, payload) {
  const store = readStore();
  const id = generateId('an');
  const record = { id, openid, createdAt: new Date().toISOString(), ...payload };
  store.analyses[id] = record;
  writeStore(store);
  return record;
}

function getAnalysis(analysisId) {
  const store = readStore();
  return store.analyses[analysisId] || null;
}

function getLatestAnalysisByUser(openid) {
  const store = readStore();
  const list = Object.values(store.analyses)
    .filter((item) => item.openid === openid)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return list[0] || null;
}

function savePlaylist(openid, payload) {
  const store = readStore();
  const id = generateId('pl');
  const record = { id, openid, createdAt: new Date().toISOString(), ...payload };
  store.playlists[id] = record;
  writeStore(store);
  return record;
}

function getPlaylist(playlistId) {
  const store = readStore();
  return store.playlists[playlistId] || null;
}

function listPlaylistsByUser(openid) {
  const store = readStore();
  return Object.values(store.playlists)
    .filter((item) => item.openid === openid)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function createOrder(orderData) {
  const store = readStore();
  const orderNo = `DT${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const order = {
    orderNo,
    status: 'PENDING',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...orderData,
  };
  store.orders[orderNo] = order;
  writeStore(store);
  return order;
}

function getOrder(orderNo) {
  const store = readStore();
  return store.orders[orderNo] || null;
}

function updateOrder(orderNo, patch) {
  const store = readStore();
  if (!store.orders[orderNo]) return null;
  store.orders[orderNo] = {
    ...store.orders[orderNo],
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  writeStore(store);
  return store.orders[orderNo];
}

function findPaidOrder(openid, playlistId, platform) {
  const store = readStore();
  return (
    Object.values(store.orders).find(
      (o) =>
        o.openid === openid &&
        o.playlistId === playlistId &&
        o.platform === platform &&
        o.status === 'PAID'
    ) || null
  );
}

function listOrdersByUser(openid) {
  const store = readStore();
  return Object.values(store.orders)
    .filter((item) => item.openid === openid)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

module.exports = {
  upsertUser,
  saveAnalysis,
  getAnalysis,
  getLatestAnalysisByUser,
  savePlaylist,
  getPlaylist,
  listPlaylistsByUser,
  createOrder,
  getOrder,
  updateOrder,
  findPaidOrder,
  listOrdersByUser,
};

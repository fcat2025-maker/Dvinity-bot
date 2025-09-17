require('dotenv').config();
const { Telegraf } = require('telegraf');
const fetch = require('node-fetch');
const Database = require('better-sqlite3');
const express = require('express');

const app = express();
app.get('/', (req, res) => res.send('Dvinity Alerts Bot is running.'));
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('HTTP status server listening on port', PORT));

const bot = new Telegraf(process.env.BOT_TOKEN);
const db = new Database('./subs.db');

const POLL_INTERVAL_MS = Number(process.env.POLL_INTERVAL_MS || 15000);
const FEED_URL = process.env.EVENT_FEED_URL;
const BROADCAST_CHAT_ID = process.env.BROADCAST_CHAT_ID || null;
const TEST_MODE = /^true$/i.test(String(process.env.TEST_MODE || "false"));

// ---- DB setup ----
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  chat_id TEXT PRIMARY KEY,
  topics TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
`);
const getMeta = db.prepare('SELECT value FROM meta WHERE key = ?');
const setMeta = db.prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');

function getUser(chat_id) {
  const row = db.prepare('SELECT chat_id, topics FROM users WHERE chat_id = ?').get(String(chat_id));
  if (!row) return null;
  return { chat_id: row.chat_id, topics: JSON.parse(row.topics) };
}
function upsertUser(chat_id, topics) {
  db.prepare(`
    INSERT INTO users(chat_id, topics) VALUES(?, ?)
    ON CONFLICT(chat_id) DO UPDATE SET topics=excluded.topics
  `).run(String(chat_id), JSON.stringify(topics));
}
function allSubscribersFor(topic) {
  const rows = db.prepare('SELECT chat_id, topics FROM users').all();
  return rows
    .map(r => ({ chat_id: r.chat_id, topics: JSON.parse(r.topics) }))
    .filter(u => u.topics.includes(topic) || u.topics.includes('all'))
    .map(u => u.chat_id);
}

// ---- Helpers ----
const VALID_TOPICS = ['buys', 'pools', 'new', 'all'];
function normalizeTopic(t) {
  return (t || '').toLowerCase().trim();
}
function humanTopic(t) {
  return t === 'pools' ? 'prize pool changes' : t === 'new' ? 'new lotteries' : t;
}

function formatEventMessage(ev) {
  const ts = ev.ts ? new Date(ev.ts).toISOString().replace('T',' ').replace('Z',' UTC') : '';
  if (ev.type === 'buy') {
    return `🛒 New buy\n• Token: ${ev.token}\n• Amount: ${ev.amount}\n• Buyer: ${ev.buyer}\n• Lottery: #${ev.lottery_id}\n• ${ts}${ev.tx ? `\n• Tx: ${ev.tx}` : ''}`;
  }
  if (ev.type === 'pool_change') {
    return `💰 Prize pool update\n• Token: ${ev.token}\n• Lottery: #${ev.lottery_id}\n• New pool: ${ev.prize_pool}\n• ${ts}`;
  }
  if (ev.type === 'new_lottery') {
    return `🆕 New lottery created\n• Token: ${ev.token}\n• Lottery: #${ev.lottery_id}\n• Initial pool: ${ev.prize_pool}\n• ${ts}`;
  }
  return `ℹ️ Event: ${JSON.stringify(ev)}`;
}

function mapTypeToTopic(type) {
  if (type === 'buy') return 'buys';
  if (type === 'pool_change') return 'pools';
  if (type === 'new_lottery') return 'new';
  return null;
}

// ---- Bot commands ----
bot.start(async (ctx) => {
  const chat_id = String(ctx.chat.id);
  if (!getUser(chat_id)) upsertUser(chat_id, []);
  await ctx.reply(
    `Welcome to Dvinity Alerts!\n\nSubscribe with:\n` +
    `• /subscribe buys – buy notifications\n` +
    `• /subscribe pools – prize pool changes\n` +
    `• /subscribe new – new lotteries\n` +
    `• /subscribe all – everything\n\n` +
    `Unsubscribe with /unsubscribe [topic].\nCheck status with /status.`
  );
});

bot.command('status', async (ctx) => {
  const u = getUser(String(ctx.chat.id));
  const topics = u ? u.topics : [];
  await ctx.reply(topics.length ? `You’re subscribed to: ${topics.join(', ')}` : `You’re not subscribed yet. Use /subscribe [topic].`);
});

bot.command('subscribe', async (ctx) => {
  const parts = (ctx.message.text || '').split(/\s+/).slice(1);
  const topic = normalizeTopic(parts[0]);
  if (!VALID_TOPICS.includes(topic)) {
    return ctx.reply(`Choose one of: ${VALID_TOPICS.join(', ')}`);
  }
  const chat_id = String(ctx.chat.id);
  const u = getUser(chat_id) || { chat_id, topics: [] };
  const set = new Set(u.topics);
  if (topic === 'all') {
    upsertUser(chat_id, ['all']);
  } else {
    set.delete('all');
    set.add(topic);
    upsertUser(chat_id, [...set]);
  }
  await ctx.reply(`Subscribed to ${humanTopic(topic)}.`);
});

bot.command('unsubscribe', async (ctx) => {
  const parts = (ctx.message.text || '').split(/\s+/).slice(1);
  const topic = normalizeTopic(parts[0]);
  const chat_id = String(ctx.chat.id);
  const u = getUser(chat_id);
  if (!u) return ctx.reply('You have no subscriptions.');
  if (!topic) {
    upsertUser(chat_id, []);
    return ctx.reply('Unsubscribed from all topics.');
  }
  if (!VALID_TOPICS.includes(topic)) {
    return ctx.reply(`Choose one of: ${VALID_TOPICS.join(', ')}`);
  }
  const set = new Set(u.topics);
  set.delete(topic);
  if (topic === 'all') VALID_TOPICS.forEach(t => set.delete(t));
  upsertUser(chat_id, [...set]);
  await ctx.reply(`Unsubscribed from ${humanTopic(topic)}.`);
});

// ---- Polling / Events ----
async function fetchEventsSince(lastId) {
  if (TEST_MODE) {
    // Generate some fake events so you can see messages coming in.
    const lastNum = lastId ? Number(lastId.replace('test_', '')) : 0;
    const nextNum = lastNum + 1;
    const now = Date.now();
    const types = ['buy', 'pool_change', 'new_lottery'];
    const type = types[nextNum % types.length];
    const ev = {
      id: `test_${nextNum}`,
      type,
      token: ['$CLOWN', '$BOB', '$DVINITY', '$FUNNAI'][nextNum % 4],
      amount: String(100 + (nextNum % 50) * 10),
      buyer: `aaaaa...${(1000 + nextNum)}`,
      lottery_id: 10 + (nextNum % 5),
      prize_pool: String(1000 + nextNum * 3),
      tx: null,
      ts: now
    };
    return [ev];
  }

  if (!FEED_URL) return [];
  const url = lastId ? `${FEED_URL}?since_id=${encodeURIComponent(lastId)}` : FEED_URL;
  const res = await fetch(url, { timeout: 10000 });
  if (!res.ok) throw new Error(`Feed error ${res.status}`);
  const data = await res.json();
  data.sort((a, b) => (a.id > b.id ? 1 : -1));
  return data;
}

async function broadcast(ev) {
  const topic = mapTypeToTopic(ev.type);
  if (!topic) return;

  const text = formatEventMessage(ev);

  // 1) Broadcast to a channel/group (optional)
  if (BROADCAST_CHAT_ID) {
    try { await bot.telegram.sendMessage(BROADCAST_CHAT_ID, text, { disable_web_page_preview: true }); } catch (err) { console.error('Broadcast error:', err.message); }
  }
  // 2) Send to subscribers
  const subs = allSubscribersFor(topic);
  await Promise.allSettled(
    subs.map(cid => bot.telegram.sendMessage(cid, text, { disable_web_page_preview: true }))
  );
}

let timer = null;
async function tick() {
  try {
    const lastRow = getMeta.get('last_event_id');
    const lastId = lastRow ? lastRow.value : null;
    const events = await fetchEventsSince(lastId);
    for (const ev of events) {
      await broadcast(ev);
      setMeta.run('last_event_id', String(ev.id));
      // Add a tiny delay in TEST_MODE to make messages readable
      if (TEST_MODE) { await new Promise(r => setTimeout(r, 500)); }
    }
  } catch (e) {
    console.error('Poll error:', e.message);
  } finally {
    timer = setTimeout(tick, POLL_INTERVAL_MS);
  }
}

// ---- Launch ----
bot.launch().then(() => {
  console.log('Bot started.');
  if (!FEED_URL && !TEST_MODE) {
    console.warn('WARNING: EVENT_FEED_URL not set and TEST_MODE is false. The bot will run but won’t deliver alerts.');
  } else if (TEST_MODE) {
    console.log('TEST_MODE enabled: generating fake events so you can see alerts.');
  }
  tick();
});

process.once('SIGINT', () => { clearTimeout(timer); bot.stop('SIGINT'); db.close(); });
process.once('SIGTERM', () => { clearTimeout(timer); bot.stop('SIGTERM'); db.close(); });

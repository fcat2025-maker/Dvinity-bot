# Dvinity Lottery Alerts Bot (No‑code Friendly)

This bot sends Telegram alerts for:
- 🛒 Buys
- 💰 Prize pool changes
- 🆕 New lottery creations

It supports **user subscriptions** (`/subscribe`, `/unsubscribe`, `/status`) and optional **channel broadcasts**.

---

## Quick Start (No Coding)

### 0) Make a bot on Telegram
1. Open Telegram and start chat with **@BotFather**
2. Send `/newbot`, follow prompts, and copy the **HTTP API token** shown (looks like `123456:ABC...`)

### 1) Host it (easy path: Replit)
1. Go to **replit.com** → Create Repl → **Node.js**
2. Upload these files (`index.js`, `package.json`, `.env.example`) or drag in the provided ZIP and extract
3. In Replit, open **Secrets** (lock icon) and add:
   - `BOT_TOKEN` = your token from BotFather
   - `TEST_MODE` = `true` (lets you test without any backend)
   - (Optional) `BROADCAST_CHAT_ID` if you want to post into a channel
4. Click **Run** — console should say `Bot started.` and `TEST_MODE enabled...`

### 2) Talk to your bot
- In Telegram, find your bot by its username and send `/start`
- Subscribe to everything: `/subscribe all`
- You’ll start receiving **fake test events** every few seconds (`buy`, `pool_change`, `new_lottery`)

> ✅ This proves the bot, hosting, and subscriptions work — no backend required.

---

## Connect to Real Data (later)

When you have an events API:
1. In Secrets, set `EVENT_FEED_URL` to your JSON endpoint returning a list like:
```json
[
  {"id":"e123","type":"buy","token":"$CLOWN","amount":"1250","buyer":"aaaa...bbb","lottery_id":42,"ts":1694870100000},
  {"id":"e124","type":"pool_change","token":"$BOB","prize_pool":"12345","lottery_id":7,"ts":1694870200000},
  {"id":"e125","type":"new_lottery","token":"$DVINITY","lottery_id":99,"prize_pool":"500","ts":1694870300000}
]
```
2. Set `TEST_MODE` to `false`
3. Click **Run** (or restart)

The bot remembers the last delivered event ID to avoid duplicates.

---

## Commands users can use

- `/start` — onboarding
- `/subscribe buys|pools|new|all`
- `/unsubscribe [topic]` — no topic = remove all
- `/status` — see your subscriptions

---

## Optional: Channel Broadcasts

If you want the bot to post alerts into a public channel:
1. Create a **Telegram Channel**
2. Add your bot as **Admin** (post permissions)
3. Get the channel’s **numeric ID** (looks like `-100...`)
4. Put that ID in `BROADCAST_CHAT_ID` secret

Users can still subscribe privately too.

---

## Deploy elsewhere

Works on any Node.js host:
- Render, Railway, Fly.io, Cloud Run, a small VPS, etc.
- `npm install` then `npm start`
- The bot uses **long polling** (no public HTTPS needed)

---

## Files

- `index.js` — bot logic + tiny HTTP server for status
- `package.json` — dependencies and start script
- `.env.example` — sample environment variables

---

## Troubleshooting

- **Nothing happens?** Ensure `BOT_TOKEN` is correct and you sent `/start` to the bot.
- **No test events?** Set `TEST_MODE=true` in secrets, restart, and ensure the console says `TEST_MODE enabled`.
- **Channel broadcast fails?** Confirm the bot is an **admin** of the channel and `BROADCAST_CHAT_ID` is set to the correct numeric ID.

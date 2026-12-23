# BotApiDocs

A Telegram bot for searching the **Telegram Bot API** documentation in **direct messages (PM)** and **inline mode**, built on [Telegram Serverless](https://core.telegram.org/bots/serverless) and [Rich Messages](https://core.telegram.org/bots/api#rich-html-style).

## Features

- **Inline Search (`@BotApiDocsBot <query>`)**
  - Searches methods and types by name, description, and parameters.
  - Infinite scroll pagination (`next_offset`) when browsing all entries on an empty query or when results exceed 50 matches.
  - Sends Rich HTML documentation cards with collapsible parameter/field tables (`<details>` + `<table bordered striped compact>`) and action buttons (`Open Docs`, `Copy`, `Inline`).
- **Direct PM Search**
  - Send any method name, type name, or keyword directly in a private chat.
  - Exact or single matches return the full documentation card immediately; multiple matches return a paginated table with interactive buttons to open any entry.
- **Commands**
  - `/start` — Welcome guide, quick usage table, and search tips.
  - `/ping` — Live latency, uptime, indexed docs count, Bot API spec version, and last sync time (`<tg-time>`) with a `Refresh` button.
- **Auto-Synced Spec**
  - Fetches the Bot API JSON spec (`PaulSonOfLars/telegram-bot-api-spec`) into SQLite (`api_entries`) on demand and every 6 hours via a scheduled task (`0 */6 * * *` UTC).

## Project Structure

```text
tgcloud/
├─ schema.js                    # SQLite schema (api_entries table & indexes)
├─ handlers/
│  ├─ message.js                # /start, /ping, and direct PM search
│  ├─ inline_query.js           # Inline search & scroll pagination
│  └─ callback_query.js         # Pagination, doc card selection, ping refresh
├─ lib/
│  ├─ docs.js                   # Spec sync, SQLite search, KV metadata
│  └─ rich.js                   # Rich HTML builders (tables, details, buttons)
└─ tasks/
   └─ syncDocs.js               # Background/scheduled spec sync task
tgcloud.jsonc                   # Scheduled task configuration
```

## Setup & Deployment

### Prerequisites

- Node.js 18+
- A bot created with `@BotFather` with:
  - **Serverless** enabled (`@BotFather` → your bot → **Serverless**)
  - **Inline Mode** enabled (`@BotFather` → your bot → **Bot Settings** → **Inline Mode**)

### Deploy

```bash
# 1. Install CLI dependency
npm install

# 2. Link your bot using the Serverless CLI token (app<id>:<secret>)
npx tgcloud login

# 3. Deploy modules and schedules
npx tgcloud push

# 4. Apply the SQLite schema
npx tgcloud migrate

# 5. Seed the Bot API docs immediately
npx tgcloud run tasks/syncDocs '{}'
```

### Useful Commands

```bash
npx tgcloud status     # Compare local files vs. deployed state
npx tgcloud webhook    # Verify webhook sync
npx tgcloud tasks      # View queued tasks and scheduled runs
```

## License

See [LICENSE](LICENSE).

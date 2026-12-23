import { api, cache } from 'sdk';
import { ensureDocsLoaded, getApiMeta, getDocsCount, getOrInitStartedAt, searchDocs } from '../lib/docs.js';
import {
  buildNoResultsHtml,
  buildPingHtml,
  buildRichDocHtml,
  buildSearchResultsHtml,
  buildStartHtml,
} from '../lib/rich.js';

async function getBotUsername() {
  const cached = await cache.get('bot_username');
  if (cached) return cached;
  const me = await api.getMe();
  if (me?.username) {
    await cache.set('bot_username', me.username, { ttl: 86400 });
  }
  return me?.username || '';
}

function parseCommand(text) {
  if (!text || !text.startsWith('/')) return null;
  const [rawCmd, ...rest] = text.trim().split(/\s+/);
  const cmd = rawCmd.slice(1).split('@')[0].toLowerCase();
  return { cmd, args: rest.join(' ').trim() };
}

async function handleStart(message, args) {
  // Support deep-link `/start doc_sendRichMessage` or `/start <query>` if passed
  if (args) {
    const cleanArg = args.startsWith('doc_') ? args.slice(4) : args;
    const results = await searchDocs(cleanArg, 20);
    if (results.length > 0 && results[0].name.toLowerCase() === cleanArg.toLowerCase()) {
      await api.sendRichMessage({
        chat_id: message.chat.id,
        reply_parameters: { message_id: message.message_id },
        rich_message: { html: buildRichDocHtml(results[0]) },
      });
      return;
    }
  }

  await ensureDocsLoaded();
  const [botUsername, meta] = await Promise.all([getBotUsername(), getApiMeta()]);

  await api.sendRichMessage({
    chat_id: message.chat.id,
    reply_parameters: { message_id: message.message_id },
    rich_message: { html: buildStartHtml(botUsername, meta) },
  });
}

async function handlePing(message) {
  const handlerStart = Date.now();
  const sent = await api.sendRichMessage({
    chat_id: message.chat.id,
    reply_parameters: { message_id: message.message_id },
    rich_message: { html: '<p>⏳ <b>Pinging Telegram Bot API…</b></p>' },
  });
  const apiLatencyMs = Date.now() - handlerStart;

  const [entryCount, meta, startedAt] = await Promise.all([
    getDocsCount(),
    getApiMeta(),
    getOrInitStartedAt(),
  ]);
  const latencyMs = Date.now() - handlerStart;
  const nowSec = Math.floor(Date.now() / 1000);

  await api.editMessageText({
    chat_id: message.chat.id,
    message_id: sent.message_id,
    rich_message: {
      html: buildPingHtml({
        latencyMs,
        apiLatencyMs,
        entryCount,
        meta,
        uptimeSeconds: nowSec - startedAt,
        checkedAtUnix: nowSec,
      }),
    },
  });
}

async function handleDirectSearch(message, query) {
  const results = await searchDocs(query, 30);

  if (results.length === 0) {
    await api.sendRichMessage({
      chat_id: message.chat.id,
      reply_parameters: { message_id: message.message_id },
      rich_message: { html: buildNoResultsHtml(query) },
    });
    return;
  }

  // Exact match or single result -> show full Rich HTML documentation card immediately
  const isExact = results[0].name.toLowerCase() === query.toLowerCase();
  if (results.length === 1 || isExact) {
    await api.sendRichMessage({
      chat_id: message.chat.id,
      reply_parameters: { message_id: message.message_id },
      rich_message: { html: buildRichDocHtml(results[0]) },
    });
    return;
  }

  await api.sendRichMessage({
    chat_id: message.chat.id,
    reply_parameters: { message_id: message.message_id },
    rich_message: { html: buildSearchResultsHtml(query, results, 0) },
  });
}

export default async function (message) {
  const text = (message?.text || '').trim();
  if (!text) return;

  const parsed = parseCommand(text);
  if (parsed) {
    if (parsed.cmd === 'start') {
      await handleStart(message, parsed.args);
      return;
    }
    if (parsed.cmd === 'ping') {
      await handlePing(message);
      return;
    }
    // Unknown command in private chat -> treat as search if in PM, otherwise ignore
    if (message.chat?.type !== 'private') return;
    await handleDirectSearch(message, text.slice(1));
    return;
  }

  // Direct Message (PM) search
  if (message.chat?.type === 'private') {
    await handleDirectSearch(message, text);
  }
}

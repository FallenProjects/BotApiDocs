import { api, BotApiError } from 'sdk';
import { getApiMeta, getDocById, getDocsCount, getOrInitStartedAt, searchDocs } from '../lib/docs.js';
import {
  buildNoResultsHtml,
  buildPingHtml,
  buildRichDocHtml,
  buildSearchResultsHtml,
} from '../lib/rich.js';

async function editRichTarget(callbackQuery, html) {
  const params = callbackQuery.inline_message_id
    ? { inline_message_id: callbackQuery.inline_message_id, rich_message: { html } }
    : {
        chat_id: callbackQuery.message.chat.id,
        message_id: callbackQuery.message.message_id,
        rich_message: { html },
      };

  try {
    await api.editMessageText(params);
  } catch (err) {
    if (err instanceof BotApiError && err.code === 400 && /not modified/i.test(err.description)) {
      return;
    }
    throw err;
  }
}

export default async function (callbackQuery) {
  const data = callbackQuery?.data || '';

  if (data === 'ping:refresh') {
    const start = Date.now();
    const [entryCount, meta, startedAt] = await Promise.all([
      getDocsCount(),
      getApiMeta(),
      getOrInitStartedAt(),
    ]);
    const latencyMs = Date.now() - start;
    const nowSec = Math.floor(Date.now() / 1000);

    await editRichTarget(
      callbackQuery,
      buildPingHtml({
        latencyMs,
        apiLatencyMs: latencyMs,
        entryCount,
        meta,
        uptimeSeconds: nowSec - startedAt,
        checkedAtUnix: nowSec,
      })
    );
    await api.answerCallbackQuery({
      callback_query_id: callbackQuery.id,
      text: 'Refreshed!',
    });
    return;
  }

  if (data.startsWith('d:')) {
    const id = Number(data.slice(2));
    const entry = Number.isFinite(id) ? await getDocById(id) : null;
    if (!entry) {
      await api.answerCallbackQuery({
        callback_query_id: callbackQuery.id,
        text: 'Entry not found. Try searching again.',
        show_alert: true,
      });
      return;
    }

    await editRichTarget(callbackQuery, buildRichDocHtml(entry));
    await api.answerCallbackQuery({ callback_query_id: callbackQuery.id });
    return;
  }

  if (data.startsWith('s:')) {
    const firstColon = data.indexOf(':', 2);
    if (firstColon !== -1) {
      const page = Number(data.slice(2, firstColon)) || 0;
      const query = data.slice(firstColon + 1);
      const results = await searchDocs(query, 30);

      await editRichTarget(
        callbackQuery,
        results.length > 0 ? buildSearchResultsHtml(query, results, page) : buildNoResultsHtml(query)
      );
    }
    await api.answerCallbackQuery({ callback_query_id: callbackQuery.id });
    return;
  }

  if (data.startsWith('ex:')) {
    const query = data.slice(3);
    const results = await searchDocs(query, 10);
    if (results.length > 0) {
      await editRichTarget(callbackQuery, buildRichDocHtml(results[0]));
    } else {
      await editRichTarget(callbackQuery, buildNoResultsHtml(query));
    }
    await api.answerCallbackQuery({ callback_query_id: callbackQuery.id });
    return;
  }

  await api.answerCallbackQuery({ callback_query_id: callbackQuery.id });
}

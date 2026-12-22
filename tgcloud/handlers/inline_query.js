import { api } from 'sdk';
import { listDocsPaginated, searchDocs } from '../lib/docs.js';
import { buildNoResultsHtml, buildRichDocHtml, stripToPlain } from '../lib/rich.js';

const PAGE_SIZE = 50;

function toInlineArticle(entry) {
  const kindLabel = entry.kind === 'method' ? 'Method' : 'Type';
  const descPreview = stripToPlain(entry.description.join(' '), 110);

  return {
    type: 'article',
    id: entry.key.slice(0, 64),
    title: `${entry.kind === 'method' ? '📘' : '🧩'} ${entry.name}`,
    description: `${kindLabel} • ${descPreview || 'View Bot API documentation'}`,
    url: entry.href,
    input_message_content: {
      rich_message: {
        html: buildRichDocHtml(entry),
      },
    },
  };
}

export default async function (inlineQuery) {
  const raw = (inlineQuery?.query || '').trim();
  const offset = Math.max(0, Number.parseInt(inlineQuery?.offset || '0', 10) || 0);

  if (!raw) {
    const page = await listDocsPaginated(offset, PAGE_SIZE);
    const nextOffset = page.length === PAGE_SIZE ? String(offset + PAGE_SIZE) : '';

    await api.answerInlineQuery({
      inline_query_id: inlineQuery.id,
      results: page.map(toInlineArticle),
      next_offset: nextOffset,
      is_personal: true,
      cache_time: 60,
      button: {
        text: 'Type a method or type name to search…',
        start_parameter: 'start',
      },
    });
    return;
  }

  // Fetch enough ranked results to slice the requested offset page
  const allMatches = await searchDocs(raw, offset + PAGE_SIZE + 1);
  const page = allMatches.slice(offset, offset + PAGE_SIZE);
  const nextOffset = allMatches.length > offset + PAGE_SIZE ? String(offset + PAGE_SIZE) : '';

  if (offset === 0 && page.length === 0) {
    await api.answerInlineQuery({
      inline_query_id: inlineQuery.id,
      results: [
        {
          type: 'article',
          id: 'no_results',
          title: '🤷 No Results Found',
          description: `No Bot API method or type matched "${raw}"`,
          input_message_content: {
            rich_message: {
              html: buildNoResultsHtml(raw),
            },
          },
        },
      ],
      is_personal: true,
      cache_time: 10,
    });
    return;
  }

  await api.answerInlineQuery({
    inline_query_id: inlineQuery.id,
    results: page.map(toInlineArticle),
    next_offset: nextOffset,
    is_personal: true,
    cache_time: 60,
  });
}

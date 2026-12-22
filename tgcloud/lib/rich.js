const MAX_RICH_CHARS = 30000;
const MAX_TABLE_FIELDS = 40;
const BASE_DOCS_URL = 'https://core.telegram.org/bots/api';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Normalizes Bot API spec description strings into safe Telegram Rich HTML inline markup.
 * Preserves <b>, <strong>, <i>, <em>, <u>, <s>, <code>, and <a href="..."> while escaping stray tags/chars.
 */
export function formatBotApiInline(raw) {
  const input = String(raw ?? '').trim();
  if (!input) return '';

  const tokens = [];
  const tagRe = /<\/?(b|strong|i|em|u|s|code)\s*>|<a\s+href="([^"]+)"[^>]*>|<\/a>/gi;
  let lastIdx = 0;
  let match;

  while ((match = tagRe.exec(input)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({ type: 'text', value: escapeHtml(input.slice(lastIdx, match.index)) });
    }
    const full = match[0];
    if (full.toLowerCase().startsWith('<a ')) {
      let href = match[2];
      if (href.startsWith('#')) {
        href = `${BASE_DOCS_URL}${href}`;
      } else if (href.startsWith('/')) {
        href = `https://core.telegram.org${href}`;
      }
      tokens.push({ type: 'tag', value: `<a href="${escapeHtml(href)}">` });
    } else if (full.toLowerCase() === '</a>') {
      tokens.push({ type: 'tag', value: '</a>' });
    } else {
      const tagName = match[1].toLowerCase();
      const isClose = full.startsWith('</');
      tokens.push({ type: 'tag', value: isClose ? `</${tagName}>` : `<${tagName}>` });
    }
    lastIdx = tagRe.lastIndex;
  }

  if (lastIdx < input.length) {
    tokens.push({ type: 'text', value: escapeHtml(input.slice(lastIdx)) });
  }

  return tokens.map((t) => t.value).join('');
}

export function stripToPlain(raw, maxLen = 120) {
  const plain = String(raw ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen - 1)}…`;
}

/**
 * Builds a Rich HTML message for a Bot API Method or Type.
 */
export function buildRichDocHtml(entry) {
  const badge = entry.kind === 'method' ? '📘 Method' : '🧩 Type';
  const parts = [];

  parts.push(`<h2>${badge}: <code>${escapeHtml(entry.name)}</code></h2>`);

  if (entry.description.length > 0) {
    const descHtml = entry.description.map((line) => formatBotApiInline(line)).join(' ');
    parts.push(`<p>${descHtml}</p>`);
  }

  if (entry.kind === 'method' && Array.isArray(entry.returns) && entry.returns.length > 0) {
    const retStr = entry.returns.map((r) => `<code>${escapeHtml(r)}</code>`).join(' or ');
    parts.push(`<p><b>Returns:</b> ${retStr}</p>`);
  }

  if (entry.fields.length > 0) {
    const totalFields = entry.fields.length;
    const shownFields = entry.fields.slice(0, MAX_TABLE_FIELDS);

    const rowsHtml = shownFields
      .map((field) => {
        const typeStr = (field.types || []).map((t) => `<code>${escapeHtml(t)}</code>`).join(', ');
        const reqBadge = field.required ? '<b>Yes</b>' : '<i>Opt</i>';
        const desc = formatBotApiInline(field.description || '');
        return `<tr><td><code>${escapeHtml(field.name)}</code></td><td>${typeStr}</td><td align="center">${reqBadge}</td><td>${desc}</td></tr>`;
      })
      .join('');

    const summaryLabel =
      entry.kind === 'method' ? `Parameters (${totalFields})` : `Fields (${totalFields})`;

    parts.push(
      `<details><summary><b>${summaryLabel}</b></summary>` +
        `<table bordered striped compact>` +
        `<tr><th>Name</th><th>Type</th><th>Req</th><th>Description</th></tr>` +
        rowsHtml +
        `</table>` +
        (totalFields > MAX_TABLE_FIELDS
          ? `<p><i>Showing first ${MAX_TABLE_FIELDS} of ${totalFields} fields. Open official docs for the full list.</i></p>`
          : '') +
        `</details>`
    );
  }

  parts.push(`<footer>Telegram Bot API • ${escapeHtml(entry.href)}</footer>`);

  parts.push(
    `<tg-button-row align="left">` +
      `<tg-button type="url" style="primary" url="${escapeHtml(entry.href)}">📖 Open Docs</tg-button>` +
      `<tg-button type="copy_text" text="${escapeHtml(entry.name)}">📋 Copy</tg-button>` +
      `<tg-button type="switch_inline_query_current_chat" style="success" query="${escapeHtml(entry.name)}">🔍 Inline</tg-button>` +
      `</tg-button-row>`
  );

  let html = parts.join('\n');
  if (html.length > MAX_RICH_CHARS) {
    // Fallback compact version without table if description + fields exceed 30k chars
    html =
      `<h2>${badge}: <code>${escapeHtml(entry.name)}</code></h2>\n` +
      `<p>${entry.description.map((l) => formatBotApiInline(l)).join(' ').slice(0, 3500)}</p>\n` +
      `<blockquote>This entry has ${entry.fields.length} fields and exceeded the inline message size budget. Open the official docs below to view every field.</blockquote>\n` +
      `<tg-button-row align="left">` +
      `<tg-button type="url" style="primary" url="${escapeHtml(entry.href)}">📖 Open Official Docs</tg-button>` +
      `<tg-button type="copy_text" text="${escapeHtml(entry.name)}">📋 Copy</tg-button>` +
      `</tg-button-row>`;
  }

  return html;
}

/**
 * Builds a Rich HTML search results list with interactive callback buttons & pagination.
 */
export function buildSearchResultsHtml(query, results, page = 0, pageSize = 6) {
  const total = results.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const start = safePage * pageSize;
  const slice = results.slice(start, start + pageSize);

  const rowsHtml = slice
    .map((entry, idx) => {
      const num = start + idx + 1;
      const kindIcon = entry.kind === 'method' ? '📘 Method' : '🧩 Type';
      const summary = escapeHtml(stripToPlain(entry.description.join(' '), 90));
      return `<tr><td align="center">${num}</td><td><code>${escapeHtml(entry.name)}</code></td><td>${kindIcon}</td><td>${summary}</td></tr>`;
    })
    .join('');

  const buttonRows = [];
  for (let i = 0; i < slice.length; i += 2) {
    const pair = slice.slice(i, i + 2);
    const btns = pair
      .map(
        (entry) =>
          `<tg-button type="callback_data" style="primary" data="d:${entry.id}">${
            entry.kind === 'method' ? '📘' : '🧩'
          } ${escapeHtml(entry.name)}</tg-button>`
      )
      .join('');
    buttonRows.push(`<tg-button-row>${btns}</tg-button-row>`);
  }

  if (totalPages > 1) {
    const qShort = query.slice(0, 48);
    const navBtns = [];
    if (safePage > 0) {
      navBtns.push(
        `<tg-button type="callback_data" data="s:${safePage - 1}:${escapeHtml(qShort)}">⬅️ Prev</tg-button>`
      );
    }
    navBtns.push(
      `<tg-button type="disabled">Page ${safePage + 1}/${totalPages}</tg-button>`
    );
    if (safePage < totalPages - 1) {
      navBtns.push(
        `<tg-button type="callback_data" data="s:${safePage + 1}:${escapeHtml(qShort)}">Next ➡️</tg-button>`
      );
    }
    buttonRows.push(`<tg-button-row align="center">${navBtns.join('')}</tg-button-row>`);
  }

  buttonRows.push(
    `<tg-button-row align="left">` +
      `<tg-button type="switch_inline_query_current_chat" style="success" query="${escapeHtml(query)}">🔍 Open in Inline Mode</tg-button>` +
      `</tg-button-row>`
  );

  return [
    `<h2>🔍 Results for “${escapeHtml(query)}”</h2>`,
    `<p>Found <b>${total}</b> matching ${total === 1 ? 'entry' : 'entries'}. Tap a button below to open its full documentation card.</p>`,
    `<table bordered striped compact><tr><th>#</th><th>Name</th><th>Kind</th><th>Summary</th></tr>${rowsHtml}</table>`,
    ...buttonRows,
  ].join('\n');
}

export function buildNoResultsHtml(query) {
  return [
    `<h2>🤷 No Results Found</h2>`,
    `<p>Couldn't find any Bot API method or type matching <code>${escapeHtml(query)}</code>.</p>`,
    `<blockquote>Try searching by partial name (e.g. <code>sendMessage</code>, <code>RichMessage</code>, <code>InlineQuery</code>) or a keyword like <code>sticker</code> or <code>webhook</code>.</blockquote>`,
    `<tg-button-row align="left">` +
      `<tg-button type="switch_inline_query_current_chat" style="primary" query="${escapeHtml(query)}">🔍 Try Inline Search</tg-button>` +
      `<tg-button type="url" url="${BASE_DOCS_URL}">📖 Official Docs</tg-button>` +
      `</tg-button-row>`,
  ].join('\n');
}

export function buildStartHtml(botUsername, meta) {
  const versionText = meta?.version
    ? `${escapeHtml(meta.version)} (${escapeHtml(meta.releaseDate)})`
    : 'Telegram Bot API';
  const countText = meta?.totalCount ? `<code>${meta.totalCount}</code> indexed entries` : 'Auto-synced spec';
  const handle = botUsername ? `@${escapeHtml(botUsername)}` : '@bot';

  return [
    `<h1>🤖 Telegram Bot API Docs</h1>`,
    `<p>Instantly search any <b>Telegram Bot API</b> method or type right here in PM or inline in any chat.</p>`,
    `<blockquote><b>${versionText}</b> • ${countText}</blockquote>`,
    `<table bordered striped compact>` +
      `<caption>Quick Guide</caption>` +
      `<tr><th>Mode</th><th>Usage</th><th>Description</th></tr>` +
      `<tr><td><b>Direct PM</b></td><td><code>sendRichMessage</code></td><td>Search any method, type, or keyword here</td></tr>` +
      `<tr><td><b>Inline Mode</b></td><td><code>${handle} query</code></td><td>Share doc cards in any chat or group</td></tr>` +
      `<tr><td><b>Commands</b></td><td><code>/start</code> · <code>/ping</code></td><td>Welcome guide &amp; bot status</td></tr>` +
      `</table>`,
    `<details><summary><b>💡 Search Tips</b></summary>` +
      `<ul>` +
      `<li>Type an exact name like <code>sendMessage</code> or <code>InputRichMessage</code> for an instant full card.</li>` +
      `<li>Type a keyword like <code>inline</code>, <code>table</code>, or <code>webhook</code> to browse matching methods &amp; types.</li>` +
      `</ul>` +
      `</details>`,
    `<tg-button-row align="left">` +
      `<tg-button type="switch_inline_query_current_chat" style="success" query="sendRichMessage">🔍 Try Inline Search</tg-button>` +
      `<tg-button type="url" url="${BASE_DOCS_URL}">📖 Official Bot API</tg-button>` +
      `</tg-button-row>`,
  ].join('\n');
}

export function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const secs = s % 60;

  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (secs > 0 || parts.length === 0) parts.push(`${secs}s`);
  return parts.join(' ');
}

export function buildPingHtml({ latencyMs, apiLatencyMs, entryCount, meta, uptimeSeconds, checkedAtUnix }) {
  const syncedCell = meta?.syncedAt
    ? `<tg-time unix="${meta.syncedAt}" format="wDT">Synced</tg-time>`
    : '<i>Not synced yet</i>';
  const checkedCell = `<tg-time unix="${checkedAtUnix}" format="wDT">Now</tg-time>`;

  return [
    `<h2>🏓 Pong!</h2>`,
    `<table bordered striped compact>` +
      `<caption>Bot Status</caption>` +
      `<tr><th>Metric</th><th>Value</th></tr>` +
      `<tr><td><b>Latency</b></td><td><code>${apiLatencyMs} ms</code></td></tr>` +
      `<tr><td><b>Uptime</b></td><td><code>${formatDuration(uptimeSeconds)}</code></td></tr>` +
      `<tr><td><b>Indexed Docs</b></td><td><code>${entryCount}</code></td></tr>` +
      `<tr><td><b>Bot API Spec</b></td><td><code>${escapeHtml(meta?.version || 'Pending')}</code></td></tr>` +
      `<tr><td><b>Last Synced</b></td><td>${syncedCell}</td></tr>` +
      `<tr><td><b>Checked At</b></td><td>${checkedCell}</td></tr>` +
      `</table>`,
    `<tg-button-row align="left">` +
      `<tg-button type="callback_data" style="primary" data="ping:refresh">🔄 Refresh</tg-button>` +
      `<tg-button type="switch_inline_query_current_chat" style="success" query="sendMessage">🔍 Search Inline</tg-button>` +
      `</tg-button-row>`,
  ].join('\n');
}

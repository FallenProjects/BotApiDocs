import { db, fetch, cache, kv } from 'sdk';
import { asc, eq, like, or } from 'sdk/db';
import { apiEntries } from '../schema.js';

export const API_SPEC_URL =
  'https://github.com/PaulSonOfLars/telegram-bot-api-spec/raw/main/api.json';

const META_KV_KEY = 'api_meta';
const READY_CACHE_KEY = 'docs_ready_v1';
const BATCH_SIZE = 40;

function stripHtmlTags(str) {
  return String(str ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildEntryRow(kind, name, item, nowSec) {
  const description = Array.isArray(item.description) ? item.description : [];
  const returns = Array.isArray(item.returns) ? item.returns : null;
  const fields = Array.isArray(item.fields) ? item.fields : [];

  const descPlain = stripHtmlTags(description.join(' '));
  const fieldsPlain = fields.map((f) => `${f.name} ${stripHtmlTags(f.description)}`).join(' ');
  const searchText = `${name} ${descPlain} ${fieldsPlain}`.toLowerCase().slice(0, 2000);

  return {
    key: `${kind}:${name}`,
    kind,
    name,
    nameLower: name.toLowerCase(),
    href: item.href || `https://core.telegram.org/bots/api#${name.toLowerCase()}`,
    descriptionJson: JSON.stringify(description),
    returnsJson: returns ? JSON.stringify(returns) : null,
    fieldsJson: JSON.stringify(fields),
    searchText,
    updatedAt: nowSec,
  };
}

function parseEntryRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    key: row.key,
    kind: row.kind,
    name: row.name,
    href: row.href,
    description: JSON.parse(row.descriptionJson || '[]'),
    returns: row.returnsJson ? JSON.parse(row.returnsJson) : null,
    fields: JSON.parse(row.fieldsJson || '[]'),
    updatedAt: row.updatedAt,
  };
}

/**
 * Fetches Telegram Bot API JSON spec and upserts all methods & types into SQLite.
 */
export async function syncApiDocs() {
  const res = await fetch(API_SPEC_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Bot API spec: ${res.status} ${res.statusText}`);
  }

  const spec = await res.json();
  const nowSec = Math.floor(Date.now() / 1000);

  const rows = [];
  for (const [name, method] of Object.entries(spec.methods || {})) {
    rows.push(buildEntryRow('method', method.name || name, method, nowSec));
  }
  for (const [name, typ] of Object.entries(spec.types || {})) {
    rows.push(buildEntryRow('type', typ.name || name, typ, nowSec));
  }

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const chunk = rows.slice(i, i + BATCH_SIZE);
    const params = {};
    const tuples = chunk.map((r, idx) => {
      const k = (col) => `:r${idx}_${col}`;
      params[k('key')] = r.key;
      params[k('kind')] = r.kind;
      params[k('name')] = r.name;
      params[k('nameLower')] = r.nameLower;
      params[k('href')] = r.href;
      params[k('desc')] = r.descriptionJson;
      params[k('ret')] = r.returnsJson;
      params[k('fields')] = r.fieldsJson;
      params[k('search')] = r.searchText;
      params[k('upd')] = r.updatedAt;
      return `(${k('key')}, ${k('kind')}, ${k('name')}, ${k('nameLower')}, ${k('href')}, ${k('desc')}, ${k('ret')}, ${k('fields')}, ${k('search')}, ${k('upd')})`;
    });
    await db.run(
      `INSERT INTO api_entries ("key", kind, name, name_lower, href, description_json, returns_json, fields_json, search_text, updated_at)
       VALUES ${tuples.join(', ')}
       ON CONFLICT("key") DO UPDATE SET
         kind = excluded.kind,
         name = excluded.name,
         name_lower = excluded.name_lower,
         href = excluded.href,
         description_json = excluded.description_json,
         returns_json = excluded.returns_json,
         fields_json = excluded.fields_json,
         search_text = excluded.search_text,
         updated_at = excluded.updated_at`,
      params
    );
  }

  const meta = {
    version: spec.version || 'Unknown',
    releaseDate: spec.release_date || 'Unknown',
    methodsCount: Object.keys(spec.methods || {}).length,
    typesCount: Object.keys(spec.types || {}).length,
    totalCount: rows.length,
    syncedAt: nowSec,
  };

  await kv.set(META_KV_KEY, meta);
  await cache.set(READY_CACHE_KEY, true, { ttl: 3600 });
  return meta;
}

/**
 * Ensures the SQLite database has Bot API docs populated.
 */
export async function ensureDocsLoaded() {
  const cachedReady = await cache.get(READY_CACHE_KEY);
  if (cachedReady === true) return;

  const total = await db.$count(apiEntries);
  if (total === 0) {
    await syncApiDocs();
  } else {
    await cache.set(READY_CACHE_KEY, true, { ttl: 3600 });
  }
}

export async function getApiMeta() {
  return await kv.get(META_KV_KEY);
}

export async function getOrInitStartedAt() {
  const existing = await kv.get('bot_started_at');
  if (typeof existing === 'number') return existing;
  const nowSec = Math.floor(Date.now() / 1000);
  await kv.add('bot_started_at', nowSec);
  return (await kv.get('bot_started_at')) ?? nowSec;
}

export async function getDocsCount() {
  return await db.$count(apiEntries);
}

export async function getDocByKey(key) {
  await ensureDocsLoaded();
  const rows = await db.select().from(apiEntries).where(eq(apiEntries.key, key)).limit(1).all();
  return parseEntryRow(rows[0]);
}

export async function getDocById(id) {
  await ensureDocsLoaded();
  const rows = await db.select().from(apiEntries).where(eq(apiEntries.id, id)).limit(1).all();
  return parseEntryRow(rows[0]);
}

function scoreEntry(row, q) {
  if (row.nameLower === q) return 0;
  if (row.nameLower.startsWith(q)) return 1;
  if (row.nameLower.includes(q)) return 2;
  return 3;
}

/**
 * Searches Bot API methods and types by name first, then description/fields.
 */
export async function searchDocs(rawQuery, limit = 50) {
  await ensureDocsLoaded();

  const q = String(rawQuery || '').trim();
  if (!q) return [];

  const lower = q.toLowerCase();
  const pattern = `%${lower}%`;

  const rows = await db
    .select()
    .from(apiEntries)
    .where(or(like(apiEntries.nameLower, pattern), like(apiEntries.searchText, pattern)))
    .limit(Math.max(limit * 2, 80))
    .all();

  rows.sort((a, b) => {
    const diff = scoreEntry(a, lower) - scoreEntry(b, lower);
    if (diff !== 0) return diff;
    return a.name.length - b.name.length;
  });

  return rows.slice(0, limit).map(parseEntryRow);
}

export async function listDocsPaginated(offset = 0, limit = 50) {
  await ensureDocsLoaded();
  const rows = await db
    .select()
    .from(apiEntries)
    .orderBy(asc(apiEntries.kind), asc(apiEntries.nameLower))
    .limit(limit)
    .offset(offset)
    .all();
  return rows.map(parseEntryRow);
}

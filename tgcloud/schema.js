import { table, integer, text, index } from 'sdk/db';

// Telegram Bot API documentation entries (methods and types) synced from api.json
export const apiEntries = table(
  'api_entries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    key: text('key').notNull().unique(),
    kind: text('kind').notNull(), // 'method' | 'type'
    name: text('name').notNull(),
    nameLower: text('name_lower').notNull(),
    href: text('href').notNull(),
    descriptionJson: text('description_json').notNull(),
    returnsJson: text('returns_json'),
    fieldsJson: text('fields_json').notNull(),
    searchText: text('search_text').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => ({
    idxNameLower: index('idx_api_entries_name_lower').on(t.nameLower),
    idxKind: index('idx_api_entries_kind').on(t.kind),
  })
);

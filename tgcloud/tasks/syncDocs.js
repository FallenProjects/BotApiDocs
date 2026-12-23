import { syncApiDocs } from '../lib/docs.js';

export default async function (input, ctx) {
  const meta = await syncApiDocs();
  console.log('Synced Bot API docs:', JSON.stringify(meta));
}

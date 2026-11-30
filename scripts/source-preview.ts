// Fetches a candidate source once and prints what Madar would store, without
// writing anything to the database. Use it to judge feed quality before
// registering a source.
//   pnpm source:preview rss https://example.com/rss.xml
//   pnpm source:preview x SomeOutlet        (needs ENABLE_X_INGESTION=true and X_BEARER_TOKEN; billed by X)
import type { SourceForCollection } from '@madar/contracts';
import { collectFeed, X_API_HOST, xProfileUrl } from '../packages/ingestion/src/index.js';
import { config } from './config.js';

const [kind, target] = process.argv.slice(2);
if ((kind !== 'rss' && kind !== 'x') || !target) {
  console.error('Usage: pnpm source:preview rss <feed-url> | x <handle>');
  process.exit(2);
}
const env = config();
const base = {
  id: 'preview',
  name: 'preview',
  enabled: true,
  rightsStatus: 'approved',
  contentPolicy: 'excerpt',
  etag: null,
  lastModified: null,
} as const;
let source: SourceForCollection;
if (kind === 'rss') {
  const url = new URL(target);
  source = { ...base, kind: 'rss', feedUrl: url.toString(), allowedHosts: [url.hostname] };
} else {
  const handle = target.replace(/^@/, '');
  source = {
    ...base,
    kind: 'x',
    feedUrl: xProfileUrl(handle),
    allowedHosts: [X_API_HOST],
    xUsername: handle,
  };
}
try {
  const result = await collectFeed(source, {
    // A preview is an explicit, one-off operator action, so it does not depend on
    // ENABLE_NETWORK_INGESTION. X stays behind its own cost flag.
    networkEnabled: true,
    xEnabled: env.ENABLE_X_INGESTION,
    xBearerToken: env.X_BEARER_TOKEN,
  });
  console.log(`${result.articles.length} items`);
  for (const a of result.articles.slice(0, 15))
    console.log(`- ${a.publishedAt ?? 'no date'} | ${a.title}\n  ${a.canonicalUrl}`);
  const missingDates = result.articles.filter((a) => !a.publishedAt).length;
  const withExcerpt = result.articles.filter((a) => a.excerpt).length;
  console.log(
    `dates missing: ${missingDates}, items with excerpt: ${withExcerpt}${result.xState ? `, x user id: ${result.xState.userId}` : ''}`,
  );
} catch (error) {
  const code = (error as { code?: string }).code ?? 'unknown';
  console.error(`Preview failed: ${code}`);
  process.exitCode = 1;
}

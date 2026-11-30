import { EventEmitter } from 'node:events';
import type { SourceForCollection } from '@madar/contracts';
import { describe, expect, it } from 'vitest';
import { collectFeed, normalizeXPosts } from '../src/index.js';

const xSource = (overrides: Partial<SourceForCollection> = {}): SourceForCollection => ({
  id: 'x1',
  name: 'Outlet on X',
  kind: 'x',
  feedUrl: 'https://x.com/Outlet',
  allowedHosts: ['api.x.com'],
  enabled: true,
  rightsStatus: 'approved',
  contentPolicy: 'excerpt',
  etag: null,
  lastModified: null,
  xUsername: 'Outlet',
  xUserId: null,
  xSinceId: null,
  ...overrides,
});

/** Fake https.request that answers by path and records every call. */
function fakeX(routes: Record<string, { status?: number; body: unknown }>) {
  const calls: Array<{ path: string; headers: Record<string, string>; hostname: string }> = [];
  const request = ((...args: unknown[]) => {
    const opts = args[0] as { path: string; headers: Record<string, string>; hostname: string };
    const callback = args[1] as (res: EventEmitter & Record<string, unknown>) => void;
    calls.push({ path: opts.path, headers: opts.headers, hostname: opts.hostname });
    const route = Object.entries(routes).find(([prefix]) => opts.path.startsWith(prefix))?.[1];
    const fake = {
      on() {
        return fake;
      },
      end() {
        const res = new EventEmitter() as EventEmitter & Record<string, unknown>;
        res.statusCode = route?.status ?? (route ? 200 : 404);
        res.headers = {};
        res.resume = () => {};
        res.destroy = () => {};
        callback(res);
        if (res.statusCode === 200) {
          res.emit('data', Buffer.from(JSON.stringify(route?.body ?? {})));
          res.emit('end');
        }
      },
    };
    return fake;
  }) as never;
  return { request, calls };
}
const publicLookup = (async () => [{ address: '104.244.42.1', family: 4 }]) as never;

describe('normalizeXPosts', () => {
  it('builds canonical post URLs, strips t.co links, decodes entities and truncates long titles', () => {
    const long = `${'خبر '.repeat(80)}https://t.co/AbC123`;
    const [short, longPost] = normalizeXPosts(
      [
        {
          id: '1850000000000000001',
          text: 'عاجل: افتتاح المشروع &amp; التشغيل https://t.co/xyz',
          created_at: '2026-11-30T05:00:00.000Z',
        },
        { id: '1850000000000000002', text: long },
      ],
      'Outlet',
      'excerpt',
    );
    expect(short).toMatchObject({
      externalId: '1850000000000000001',
      canonicalUrl: 'https://x.com/Outlet/status/1850000000000000001',
      title: 'عاجل: افتتاح المشروع & التشغيل',
      excerpt: null,
      publishedAt: '2026-11-30T05:00:00.000Z',
    });
    expect(longPost.title.length).toBeLessThanOrEqual(200);
    expect(longPost.title.endsWith('…')).toBe(true);
    expect(longPost.excerpt?.length).toBeLessThanOrEqual(600);
    expect(longPost.excerpt).not.toContain('t.co');
    expect(normalizeXPosts([{ id: '1', text: 'x' }], 'Outlet', 'metadata_only')[0].excerpt).toBe(
      null,
    );
  });

  it('drops malformed posts and link-only posts', () => {
    expect(
      normalizeXPosts(
        [
          { id: 'not-a-number', text: 'hello' },
          { id: '2', text: 'https://t.co/onlylink' },
          null as never,
        ],
        'Outlet',
        'excerpt',
      ),
    ).toEqual([]);
  });
});

describe('collectFeed for X sources', () => {
  it('stays off unless network, the X flag and a token are all present, without any request', async () => {
    const { request, calls } = fakeX({});
    await expect(collectFeed(xSource(), { networkEnabled: false, request })).rejects.toMatchObject({
      code: 'network_disabled',
    });
    await expect(collectFeed(xSource(), { networkEnabled: true, request })).rejects.toMatchObject({
      code: 'x_disabled',
    });
    await expect(
      collectFeed(xSource(), { networkEnabled: true, xEnabled: true, request }),
    ).rejects.toMatchObject({ code: 'x_token_missing' });
    await expect(
      collectFeed(xSource({ rightsStatus: 'pending' }), {
        networkEnabled: true,
        xEnabled: true,
        xBearerToken: 'test-token-value-000000',
        request,
      }),
    ).rejects.toMatchObject({ code: 'rights_not_approved' });
    expect(calls).toHaveLength(0);
  });

  it('resolves the account once, reads a small first page, and returns state for incremental reads', async () => {
    const { request, calls } = fakeX({
      '/2/users/by/username/Outlet': { body: { data: { id: '42', username: 'Outlet' } } },
      '/2/users/42/tweets': {
        body: {
          data: [{ id: '100', text: 'الخبر الأول', created_at: '2026-11-30T05:00:00Z' }],
          meta: { newest_id: '100', result_count: 1 },
        },
      },
    });
    const result = await collectFeed(xSource(), {
      networkEnabled: true,
      xEnabled: true,
      xBearerToken: 'test-token-value-000000',
      lookup: publicLookup,
      request,
    });
    expect(result.articles).toHaveLength(1);
    expect(result.xState).toEqual({ userId: '42', sinceId: '100', truncated: false });
    expect(calls.map((c) => c.path.split('?')[0])).toEqual([
      '/2/users/by/username/Outlet',
      '/2/users/42/tweets',
    ]);
    const timeline = new URLSearchParams(calls[1].path.split('?')[1]);
    expect(timeline.get('max_results')).toBe('10');
    expect(timeline.get('exclude')).toBe('replies,retweets');
    expect(timeline.has('since_id')).toBe(false);
    expect(calls[1].headers.Authorization).toBe('Bearer test-token-value-000000');
    expect(calls[1].headers.Host).toBe('api.x.com');
    expect(calls[1].hostname).toBe('104.244.42.1');
  });

  it('uses since_id on later reads and keeps the cursor when nothing is new', async () => {
    const { request, calls } = fakeX({
      '/2/users/42/tweets': { body: { meta: { result_count: 0 } } },
    });
    const result = await collectFeed(xSource({ xUserId: '42', xSinceId: '100' }), {
      networkEnabled: true,
      xEnabled: true,
      xBearerToken: 'test-token-value-000000',
      lookup: publicLookup,
      request,
    });
    expect(calls).toHaveLength(1);
    const params = new URLSearchParams(calls[0].path.split('?')[1]);
    expect(params.get('since_id')).toBe('100');
    expect(params.get('max_results')).toBe('100');
    expect(result).toMatchObject({
      articles: [],
      notModified: true,
      xState: { userId: '42', sinceId: '100', truncated: false },
    });
  });

  it('follows pagination on incremental reads so a backlog is not skipped, and flags the cap', async () => {
    const pages: string[] = [];
    const request = ((...args: unknown[]) => {
      const opts = args[0] as { path: string };
      const callback = args[1] as (res: EventEmitter & Record<string, unknown>) => void;
      pages.push(opts.path);
      const n = pages.length;
      const fake = {
        on() {
          return fake;
        },
        end() {
          const res = new EventEmitter() as EventEmitter & Record<string, unknown>;
          res.statusCode = 200;
          res.headers = {};
          res.resume = () => {};
          res.destroy = () => {};
          callback(res);
          const body = {
            data: [{ id: String(10_000 - n), text: `منشور ${n}` }],
            meta: { newest_id: String(10_000 - n), next_token: `t${n}` },
          };
          res.emit('data', Buffer.from(JSON.stringify(body)));
          res.emit('end');
        },
      };
      return fake;
    }) as never;
    const result = await collectFeed(xSource({ xUserId: '42', xSinceId: '100' }), {
      networkEnabled: true,
      xEnabled: true,
      xBearerToken: 'test-token-value-000000',
      lookup: publicLookup,
      request,
    });
    expect(pages).toHaveLength(10);
    expect(new URLSearchParams(pages[1].split('?')[1]).get('pagination_token')).toBe('t1');
    expect(new URLSearchParams(pages[1].split('?')[1]).get('since_id')).toBe('100');
    expect(result.articles).toHaveLength(10);
    // The cursor advances to the newest post from the first page only.
    expect(result.xState).toEqual({ userId: '42', sinceId: '9999', truncated: true });
  });

  it('maps X errors to stable codes', async () => {
    const opts = {
      networkEnabled: true,
      xEnabled: true,
      xBearerToken: 'test-token-value-000000',
      lookup: publicLookup,
    };
    await expect(
      collectFeed(xSource(), {
        ...opts,
        request: fakeX({ '/2/users/by/username/Outlet': { body: { errors: [{}] } } }).request,
      }),
    ).rejects.toMatchObject({ code: 'x_user_not_found' });
    await expect(
      collectFeed(xSource({ xUserId: '42' }), {
        ...opts,
        request: fakeX({ '/2/users/42/tweets': { status: 429, body: {} } }).request,
      }),
    ).rejects.toMatchObject({ code: 'rate_limited' });
    await expect(
      collectFeed(xSource({ xUserId: '42' }), {
        ...opts,
        request: fakeX({ '/2/users/42/tweets': { status: 401, body: {} } }).request,
      }),
    ).rejects.toMatchObject({ code: 'unauthorized' });
    await expect(
      collectFeed(xSource({ xUsername: 'bad handle!' }), {
        ...opts,
        request: fakeX({}).request,
      }),
    ).rejects.toMatchObject({ code: 'invalid_source' });
  });

  it('refuses an X API host that resolves to a private address', async () => {
    await expect(
      collectFeed(xSource({ xUserId: '42' }), {
        networkEnabled: true,
        xEnabled: true,
        xBearerToken: 'test-token-value-000000',
        lookup: (async () => [{ address: '10.0.0.5', family: 4 }]) as never,
        request: fakeX({}).request,
      }),
    ).rejects.toMatchObject({ code: 'unsafe_dns' });
  });
});

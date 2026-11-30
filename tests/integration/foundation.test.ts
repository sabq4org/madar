import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { type CollectJob, QUEUES } from '@madar/contracts';
import { createPool, DEMO_SOURCE_ID, migrate, recordCollection, seedDemo } from '@madar/db';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { buildApp } from '../../apps/api/src/app.js';
import { processSource } from '../../apps/worker/src/processor.js';
import { parseFeed } from '../../packages/ingestion/src/index.js';
import { enqueueSource, startQueue } from '../../scripts/queue.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/^\/madar_test_[a-z0-9_]+$/.test(new URL(url).pathname))
  throw new Error('Use pnpm test:integration to create an isolated database.');
const pool = createPool(url);
const key = 'integration-test-only-key-32-characters';
const options = { networkEnabled: false, production: false };
const xml = await readFile(resolve('fixtures/demo-feed.xml'), 'utf8');
const app = await buildApp({ pool, adminKey: key, enqueue: async () => 'test-job' });
beforeAll(async () => {
  await migrate(pool, resolve('packages/db/migrations'));
  await app.ready();
});
beforeEach(async () => {
  await pool.query('TRUNCATE sources,stories CASCADE');
  await seedDemo(pool);
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('foundation against real PostgreSQL', () => {
  test('migration re-run is safe and readiness checks schema', async () => {
    await migrate(pool, resolve('packages/db/migrations'));
    expect(
      (await pool.query('SELECT count(*)::int AS count FROM schema_migrations')).rows[0].count,
    ).toBe(4);
    expect((await app.inject('/health/ready')).statusCode).toBe(200);
    const latest = (
      await pool.query("DELETE FROM schema_migrations WHERE name='004_x_sources.sql' RETURNING *")
    ).rows[0];
    try {
      expect((await app.inject('/health/ready')).statusCode).toBe(503);
    } finally {
      await pool.query(
        'INSERT INTO schema_migrations(name,checksum,applied_at) VALUES ($1,$2,$3)',
        [latest.name, latest.checksum, latest.applied_at],
      );
    }
    const live = await app.inject('/health/live');
    expect(live.json().service).toBe('madar-api');
  });
  test('recollection is idempotent and changed content preserves prior revisions', async () => {
    expect(await processSource(pool, DEMO_SOURCE_ID, { ...options, fixtureXml: xml })).toEqual({
      inserted: 2,
      updated: 0,
    });
    expect(await processSource(pool, DEMO_SOURCE_ID, { ...options, fixtureXml: xml })).toEqual({
      inserted: 0,
      updated: 0,
    });
    const changed = xml.replace('تحديد موعد تشغيل خط المطار', 'تعديل موعد تشغيل خط المطار');
    expect(await processSource(pool, DEMO_SOURCE_ID, { ...options, fixtureXml: changed })).toEqual({
      inserted: 0,
      updated: 1,
    });
    expect(await processSource(pool, DEMO_SOURCE_ID, { ...options, fixtureXml: xml })).toEqual({
      inserted: 0,
      updated: 1,
    });
    expect((await pool.query('SELECT count(*)::int AS count FROM articles')).rows[0].count).toBe(2);
    const list = (await app.inject('/v1/articles')).json();
    expect(list.data).toHaveLength(2);
    const edited = list.data.find((a: { revisionCount: number }) => a.revisionCount === 3);
    expect(edited.isDemo).toBe(true);
    const detail = (await app.inject(`/v1/articles/${edited.id}`)).json();
    expect(detail.revisions).toHaveLength(3);
  });
  test('concurrent duplicate processing still stores each item exactly once', async () => {
    await Promise.all([
      processSource(pool, DEMO_SOURCE_ID, { ...options, fixtureXml: xml }),
      processSource(pool, DEMO_SOURCE_ID, { ...options, fixtureXml: xml }),
    ]);
    expect(
      (await pool.query('SELECT count(*)::int AS count FROM article_revisions')).rows[0].count,
    ).toBe(2);
  });
  test('cursor returns all items with identical timestamps without duplicates', async () => {
    await processSource(pool, DEMO_SOURCE_ID, { ...options, fixtureXml: xml });
    const first = (await app.inject('/v1/articles?limit=1')).json();
    expect(first.nextCursor).toBeTruthy();
    const second = (await app.inject(`/v1/articles?limit=1&before=${first.nextCursor}`)).json();
    expect(second.data).toHaveLength(1);
    expect(second.data[0].id).not.toBe(first.data[0].id);
    expect(second.nextCursor).toBeNull();
    expect((await app.inject('/v1/articles?before=broken')).statusCode).toBe(400);
    expect((await app.inject('/v1/articles?limit=999')).statusCode).toBe(400);
  });
  test('admin writes require auth; default source cannot collect; conflicting source is409', async () => {
    const payload = {
      name: 'مصدر اختبار',
      homepageUrl: 'https://news.example.com',
      feedUrl: 'https://news.example.com/rss',
      allowedHosts: ['news.example.com'],
    };
    expect(
      (await app.inject({ method: 'POST', url: '/v1/admin/sources', payload })).statusCode,
    ).toBe(401);
    const headers = { authorization: `Bearer ${key}` };
    const saved = await app.inject({ method: 'POST', url: '/v1/admin/sources', headers, payload });
    expect(saved.statusCode).toBe(201);
    const sourceId = saved.json().data.id;
    expect(
      (await app.inject({ method: 'POST', url: `/v1/admin/sources/${sourceId}/collect`, headers }))
        .statusCode,
    ).toBe(409);
    expect(
      (await app.inject({ method: 'POST', url: '/v1/admin/sources', headers, payload })).statusCode,
    ).toBe(409);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/admin/sources',
          headers,
          payload: { ...payload, feedUrl: 'http://127.0.0.1' },
        })
      ).statusCode,
    ).toBe(400);
  });
  test('failed/unapproved collection records failure and never publishes items', async () => {
    await pool.query("UPDATE sources SET rights_status='blocked' WHERE id=$1", [DEMO_SOURCE_ID]);
    await expect(
      processSource(pool, DEMO_SOURCE_ID, { ...options, fixtureXml: xml }),
    ).rejects.toThrow();
    expect((await pool.query('SELECT count(*)::int AS count FROM articles')).rows[0].count).toBe(0);
    expect((await pool.query('SELECT status FROM fetch_runs')).rows[0].status).toBe('failed');
    await pool.query("UPDATE sources SET rights_status='approved' WHERE id=$1", [DEMO_SOURCE_ID]);
    await expect(
      processSource(pool, DEMO_SOURCE_ID, { ...options, production: true, fixtureXml: xml }),
    ).rejects.toThrow('FIXTURE_DISABLED_IN_PRODUCTION');
  });
  test('rights revocation hides materials and metadata policy hides stored excerpts', async () => {
    await processSource(pool, DEMO_SOURCE_ID, { ...options, fixtureXml: xml });
    const headers = { authorization: `Bearer ${key}` };
    const id = (await app.inject('/v1/articles')).json().data[0].id;
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/v1/admin/sources/${DEMO_SOURCE_ID}`,
          headers,
          payload: { contentPolicy: 'metadata_only' },
        })
      ).statusCode,
    ).toBe(200);
    const detail = (await app.inject(`/v1/articles/${id}`)).json();
    expect(detail.data.excerpt).toBeNull();
    expect(detail.revisions[0].excerpt).toBeNull();
    await app.inject({
      method: 'PATCH',
      url: `/v1/admin/sources/${DEMO_SOURCE_ID}`,
      headers,
      payload: { rightsStatus: 'blocked' },
    });
    expect((await app.inject('/v1/articles')).json().data).toEqual([]);
    expect((await app.inject(`/v1/articles/${id}`)).statusCode).toBe(404);
  });
  test('production reads never expose synthetic fixtures', async () => {
    await processSource(pool, DEMO_SOURCE_ID, { ...options, fixtureXml: xml });
    const production = await buildApp({
      pool,
      adminKey: key,
      enqueue: async () => null,
      production: true,
    });
    try {
      expect((await production.inject('/v1/articles')).json().data).toEqual([]);
      expect((await production.inject('/v1/sources')).json().data).toEqual([]);
    } finally {
      await production.close();
    }
  });
  test('content policy changed during fetch is enforced before storage', async () => {
    const staleResult = {
      articles: parseFeed(xml, 'excerpt'),
      etag: null,
      lastModified: null,
      notModified: false,
    };
    await pool.query("UPDATE sources SET content_policy='metadata_only' WHERE id=$1", [
      DEMO_SOURCE_ID,
    ]);
    await recordCollection(pool, DEMO_SOURCE_ID, staleResult, new Date());
    expect(
      (await pool.query('SELECT excerpt FROM articles')).rows.every((r) => r.excerpt === null),
    ).toBe(true);
    expect(
      (await pool.query('SELECT excerpt FROM article_revisions')).rows.every(
        (r) => r.excerpt === null,
      ),
    ).toBe(true);
    expect(await processSource(pool, DEMO_SOURCE_ID, { ...options, fixtureXml: xml })).toEqual({
      inserted: 0,
      updated: 0,
    });
  });
  test('persistent queue suppresses duplicate jobs and delivers through processor', async () => {
    const boss = await startQueue(url);
    try {
      const id = await enqueueSource(boss, DEMO_SOURCE_ID);
      expect(id).toBeTruthy();
      expect(await enqueueSource(boss, DEMO_SOURCE_ID)).toBeNull();
      await boss.work<CollectJob>(QUEUES.collect, { pollingIntervalSeconds: 0.5 }, async (jobs) => {
        for (const job of jobs)
          await processSource(pool, job.data.sourceId, { ...options, fixtureXml: xml });
      });
      await vi.waitFor(
        async () => {
          expect(
            (await pool.query('SELECT count(*)::int AS count FROM articles')).rows[0].count,
          ).toBe(2);
        },
        { timeout: 10000, interval: 100 },
      );
      await vi.waitFor(
        async () => {
          expect((await boss.getJobById(QUEUES.collect, id ?? ''))?.state).toBe('completed');
        },
        { timeout: 10000, interval: 100 },
      );
    } finally {
      await boss.stop({ graceful: true });
    }
  });
  test('queue failure reaches dead letter after retries are exhausted', async () => {
    const boss = await startQueue(url);
    try {
      const id = await boss.send(QUEUES.collect, { sourceId: DEMO_SOURCE_ID }, { retryLimit: 0 });
      await boss.work(QUEUES.collect, { pollingIntervalSeconds: 0.5 }, async () => {
        throw new Error('INTENTIONAL_TEST_FAILURE');
      });
      await vi.waitFor(
        async () => {
          expect((await boss.getJobById(QUEUES.collect, id ?? ''))?.state).toBe('failed');
        },
        { timeout: 10000, interval: 100 },
      );
      const dead = await boss.fetch(QUEUES.dead);
      expect(dead.length).toBe(1);
    } finally {
      await boss.stop({ graceful: true });
    }
  });
  test('X sources: validated registration, incremental collection, source filter and cost gates', async () => {
    const headers = { authorization: `Bearer ${key}` };
    const xPayload = {
      kind: 'x',
      name: 'وسيلة على إكس',
      xUsername: '@Outlet_News',
      rightsStatus: 'approved',
      rightsBasis: 'Owner approved display of official account posts for test',
      enabled: true,
    };
    const created = await app.inject({
      method: 'POST',
      url: '/v1/admin/sources',
      headers,
      payload: xPayload,
    });
    expect(created.statusCode).toBe(201);
    const sourceId = created.json().data.id as string;
    const row = (
      await pool.query(
        'SELECT kind,feed_url,allowed_hosts,x_username,poll_interval_seconds FROM sources WHERE id=$1',
        [sourceId],
      )
    ).rows[0];
    expect(row).toEqual({
      kind: 'x',
      feed_url: 'https://x.com/outlet_news',
      allowed_hosts: ['api.x.com'],
      x_username: 'Outlet_News',
      poll_interval_seconds: 900,
    });
    // Same handle in different case is a duplicate; a too-fast poll and a bad handle are rejected.
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/admin/sources',
          headers,
          payload: { ...xPayload, xUsername: 'outlet_news' },
        })
      ).statusCode,
    ).toBe(409);
    for (const bad of [{ pollIntervalSeconds: 60 }, { xUsername: 'has space' }]) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/v1/admin/sources',
            headers,
            payload: { ...xPayload, xUsername: 'Other', ...bad },
          })
        ).statusCode,
      ).toBe(400);
    }
    // API refuses to queue X collection until both flags are on.
    expect(
      (await app.inject({ method: 'POST', url: `/v1/admin/sources/${sourceId}/collect`, headers }))
        .statusCode,
    ).toBe(409);
    const xApp = await buildApp({
      pool,
      adminKey: key,
      enqueue: async () => 'job',
      networkEnabled: true,
      xEnabled: false,
    });
    try {
      const refused = await xApp.inject({
        method: 'POST',
        url: `/v1/admin/sources/${sourceId}/collect`,
        headers,
      });
      expect(refused.json().error).toBe('X_INGESTION_DISABLED');
    } finally {
      await xApp.close();
    }

    const paths: string[] = [];
    let timelineBody: unknown = {
      data: [
        { id: '200', text: 'الخبر الثاني', created_at: '2026-11-30T05:10:00Z' },
        { id: '100', text: 'الخبر الأول', created_at: '2026-11-30T05:00:00Z' },
      ],
      meta: { newest_id: '200', result_count: 2 },
    };
    const request = ((...args: unknown[]) => {
      const opts = args[0] as { path: string };
      const callback = args[1] as (res: EventEmitter & Record<string, unknown>) => void;
      paths.push(opts.path);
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
          const body = opts.path.startsWith('/2/users/by/username/')
            ? { data: { id: '42' } }
            : timelineBody;
          res.emit('data', Buffer.from(JSON.stringify(body)));
          res.emit('end');
        },
      };
      return fake;
    }) as never;
    const xOptions = {
      ...options,
      networkEnabled: true,
      xEnabled: true,
      xBearerToken: 'test-token-value-000000',
      lookup: (async () => [{ address: '104.244.42.1', family: 4 }]) as never,
      request,
    };
    expect(await processSource(pool, sourceId, xOptions)).toEqual({ inserted: 2, updated: 0 });
    expect(
      (await pool.query('SELECT x_user_id,x_since_id FROM sources WHERE id=$1', [sourceId]))
        .rows[0],
    ).toEqual({ x_user_id: '42', x_since_id: '200' });
    timelineBody = { meta: { result_count: 0 } };
    expect(await processSource(pool, sourceId, xOptions)).toEqual({ inserted: 0, updated: 0 });
    // Second run skips the account lookup and asks only for posts newer than the stored cursor.
    expect(paths.filter((p) => p.startsWith('/2/users/by/'))).toHaveLength(1);
    expect(new URLSearchParams(paths.at(-1)?.split('?')[1]).get('since_id')).toBe('200');
    expect(
      (await pool.query('SELECT x_since_id FROM sources WHERE id=$1', [sourceId])).rows[0]
        .x_since_id,
    ).toBe('200');

    await processSource(pool, DEMO_SOURCE_ID, { ...options, fixtureXml: xml });
    expect((await app.inject('/v1/articles')).json().data).toHaveLength(4);
    const filtered = (await app.inject(`/v1/articles?source=${sourceId}`)).json();
    expect(filtered.data).toHaveLength(2);
    expect(filtered.data[0]).toMatchObject({
      sourceKind: 'x',
      canonicalUrl: 'https://x.com/Outlet_News/status/200',
      title: 'الخبر الثاني',
    });
    const page = (await app.inject(`/v1/articles?source=${sourceId}&limit=1`)).json();
    const next = (
      await app.inject(`/v1/articles?source=${sourceId}&limit=1&before=${page.nextCursor}`)
    ).json();
    expect(next.data.map((a: { title: string }) => a.title)).toEqual(['الخبر الأول']);
    expect((await app.inject('/v1/articles?source=not-a-uuid')).statusCode).toBe(400);

    const listed = (await app.inject('/v1/sources')).json().data;
    expect(listed.find((s: { id: string }) => s.id === sourceId).xUsername).toBe('Outlet_News');
    expect((await app.inject('/v1/admin/sources')).statusCode).toBe(401);
    const status = (await app.inject({ url: '/v1/admin/sources', headers })).json().data;
    expect(status.find((s: { id: string }) => s.id === sourceId)).toMatchObject({
      articleCount: 2,
      lastErrorCode: null,
    });
    // Database constraint: an X row must carry a handle, other kinds must not.
    await expect(
      pool.query(
        "INSERT INTO sources(name,kind,homepage_url,feed_url,allowed_hosts) VALUES ('x','x','https://x.com/a','https://x.com/a',ARRAY['api.x.com'])",
      ),
    ).rejects.toThrow();
  });
  test('declarative import upserts by feed URL and keeps collection state', async () => {
    const { saveSource } = await import('@madar/db');
    const { sourceInputSchema } = await import('../../apps/api/src/sources.js');
    const input = sourceInputSchema.parse({
      name: 'وسيلة RSS',
      homepageUrl: 'https://news.example.com',
      feedUrl: 'https://news.example.com/rss',
      allowedHosts: ['news.example.com'],
    });
    const first = await saveSource(pool, input, true);
    expect(first.created).toBe(true);
    await pool.query("UPDATE sources SET etag='kept' WHERE id=$1", [first.id]);
    const second = await saveSource(
      pool,
      sourceInputSchema.parse({
        name: 'وسيلة RSS (محدّث)',
        homepageUrl: 'https://news.example.com',
        feedUrl: 'https://news.example.com/rss',
        allowedHosts: ['news.example.com'],
        enabled: true,
        rightsStatus: 'approved',
        rightsBasis: 'Publisher agreement reference recorded for test',
      }),
      true,
    );
    expect(second).toEqual({ id: first.id, created: false });
    expect(
      (
        await pool.query('SELECT name,enabled,rights_status,etag FROM sources WHERE id=$1', [
          first.id,
        ])
      ).rows[0],
    ).toEqual({ name: 'وسيلة RSS (محدّث)', enabled: true, rights_status: 'approved', etag: 'kept' });
    expect(() =>
      sourceInputSchema.parse({ kind: 'x', name: 'n', xUsername: 'ok', rightsStatus: 'approved' }),
    ).toThrow();
    // X handles differ only in case: the import updates the same row and keeps its cursor.
    const x1 = await saveSource(
      pool,
      sourceInputSchema.parse({ kind: 'x', name: 'حساب', xUsername: 'Outlet_News' }),
      true,
    );
    await pool.query("UPDATE sources SET x_since_id='500' WHERE id=$1", [x1.id]);
    const x2 = await saveSource(
      pool,
      sourceInputSchema.parse({ kind: 'x', name: 'حساب محدّث', xUsername: '@outlet_news' }),
      true,
    );
    expect(x2).toEqual({ id: x1.id, created: false });
    expect(
      (await pool.query('SELECT x_username,x_since_id FROM sources WHERE id=$1', [x1.id])).rows[0],
    ).toEqual({ x_username: 'outlet_news', x_since_id: '500' });
  });
});

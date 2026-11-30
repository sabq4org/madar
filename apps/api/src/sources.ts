import type { SourceInput } from '@madar/db';
import { z } from 'zod';

export const httpsUrl = z
  .string()
  .url()
  .max(2048)
  .refine((value) => {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password && (!u.port || u.port === '443');
  }, 'Use HTTPS without credentials or custom port');

const common = {
  name: z.string().trim().min(1).max(160),
  enabled: z.boolean().default(false),
  rightsStatus: z.enum(['pending', 'approved', 'blocked']).default('pending'),
  rightsBasis: z.string().trim().min(20).max(2000).optional(),
  contentPolicy: z.enum(['metadata_only', 'excerpt']).default('metadata_only'),
};

const rssSource = z
  .object({
    ...common,
    kind: z.literal('rss').optional(),
    homepageUrl: httpsUrl,
    feedUrl: httpsUrl,
    allowedHosts: z
      .array(
        z
          .string()
          .regex(/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i)
          .max(253),
      )
      .min(1)
      .max(10),
    pollIntervalSeconds: z.number().int().min(60).max(86400).default(300),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.allowedHosts.map((h) => h.toLowerCase()).includes(new URL(value.feedUrl).hostname))
      ctx.addIssue({
        code: 'custom',
        message: 'Feed host must appear in allowedHosts',
        path: ['allowedHosts'],
      });
  });

const xSource = z
  .object({
    ...common,
    kind: z.literal('x'),
    xUsername: z
      .string()
      .trim()
      .transform((v) => v.replace(/^@/, ''))
      .pipe(z.string().regex(/^[A-Za-z0-9_]{1,15}$/)),
    homepageUrl: httpsUrl.optional(),
    // X bills every post read; polling faster than every 5 minutes is not allowed.
    pollIntervalSeconds: z.number().int().min(300).max(86400).default(900),
  })
  .strict();

/** Validates an admin/import source definition (RSS by default, or `kind: "x"`). */
export const sourceInputSchema = z
  .union([xSource, rssSource])
  .superRefine((value, ctx) => {
    if (value.rightsStatus === 'approved' && !value.rightsBasis)
      ctx.addIssue({
        code: 'custom',
        message: 'Approved sources require a recorded rights basis',
        path: ['rightsBasis'],
      });
  })
  .transform((value): SourceInput => {
    const shared = {
      name: value.name,
      enabled: value.enabled,
      rightsStatus: value.rightsStatus,
      rightsBasis: value.rightsBasis ?? null,
      contentPolicy: value.contentPolicy,
      pollIntervalSeconds: value.pollIntervalSeconds,
    };
    if (value.kind === 'x') {
      // X handles are case-insensitive, so the identity URL is lowercased; the
      // display handle keeps the casing the editor typed.
      const profile = `https://x.com/${value.xUsername}`;
      return {
        ...shared,
        kind: 'x',
        homepageUrl: value.homepageUrl ?? profile,
        feedUrl: profile.toLowerCase(),
        allowedHosts: ['api.x.com'],
        xUsername: value.xUsername,
      };
    }
    return {
      ...shared,
      kind: 'rss',
      homepageUrl: value.homepageUrl,
      feedUrl: value.feedUrl,
      allowedHosts: value.allowedHosts,
      xUsername: null,
    };
  });

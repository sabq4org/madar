export type SourceKind = 'rss' | 'fixture' | 'x';
export type RightsStatus = 'pending' | 'approved' | 'blocked';
export type ContentPolicy = 'metadata_only' | 'excerpt';

export interface SourceForCollection {
  id: string;
  name: string;
  kind: SourceKind;
  feedUrl: string;
  allowedHosts: string[];
  enabled: boolean;
  rightsStatus: RightsStatus;
  contentPolicy: ContentPolicy;
  etag: string | null;
  lastModified: string | null;
  /** X sources only: handle without @, resolved numeric id, newest collected post id. */
  xUsername?: string | null;
  xUserId?: string | null;
  xSinceId?: string | null;
}

export interface NormalizedArticle {
  externalId: string | null;
  canonicalUrl: string;
  title: string;
  excerpt: string | null;
  publishedAt: string | null;
  contentHash: string;
}

export interface CollectionResult {
  articles: NormalizedArticle[];
  etag: string | null;
  lastModified: string | null;
  notModified: boolean;
  /** X sources only: resolved account id and newest seen post id for the next incremental read. */
  xState?: {
    userId: string;
    sinceId: string | null;
    /** True when the backlog exceeded the per-run page cap; older unread posts were skipped. */
    truncated?: boolean;
  };
}

export interface SourceDto {
  id: string;
  name: string;
  homepageUrl: string;
  kind: SourceKind;
  enabled: boolean;
  rightsStatus: RightsStatus;
  xUsername: string | null;
}

/** Admin-only operational view of a source. */
export interface SourceStatusDto extends SourceDto {
  contentPolicy: ContentPolicy;
  pollIntervalSeconds: number;
  lastSuccessAt: string | null;
  lastErrorCode: string | null;
  nextFetchAt: string;
  articleCount: number;
}

export interface ArticleDto {
  id: string;
  sourceId: string;
  sourceName: string;
  sourceKind: SourceKind;
  canonicalUrl: string;
  title: string;
  excerpt: string | null;
  publishedAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  revisionCount: number;
  isDemo: boolean;
}

export interface ArticleListResponse {
  data: ArticleDto[];
  nextCursor: string | null;
}
export interface SourceListResponse {
  data: SourceDto[];
}
export interface ArticleDetailResponse {
  data: ArticleDto;
  revisions: { id: string; title: string; excerpt: string | null; observedAt: string }[];
}

export const QUEUES = { collect: 'collect-source', dead: 'collect-source-dead' } as const;
export interface CollectJob {
  sourceId: string;
}

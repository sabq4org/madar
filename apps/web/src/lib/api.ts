import type {
  ArticleDetailResponse,
  ArticleListResponse,
  SourceListResponse,
} from '@madar/contracts';

const base = (process.env.API_INTERNAL_URL || 'http://127.0.0.1:4100').replace(/\/$/, '');
async function get<T>(path: string): Promise<{ data: T | null; error: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(`${base}${path}`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (response.status === 404) return { data: null, error: false };
    if (!response.ok) return { data: null, error: true };
    return { data: (await response.json()) as T, error: false };
  } catch {
    return { data: null, error: true };
  } finally {
    clearTimeout(timer);
  }
}
export const articles = (sourceId?: string) =>
  get<ArticleListResponse>(
    `/v1/articles?limit=30${sourceId ? `&source=${encodeURIComponent(sourceId)}` : ''}`,
  );
export const sources = () => get<SourceListResponse>('/v1/sources');
export const article = (id: string) =>
  get<ArticleDetailResponse>(`/v1/articles/${encodeURIComponent(id)}`);

export const kindLabel: Record<string, string> = { rss: 'RSS', x: 'إكس', fixture: 'تجريبي' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const validSourceId = (value: unknown): string | undefined =>
  typeof value === 'string' && UUID.test(value) ? value : undefined;

export function externalHref(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

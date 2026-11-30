import type { ArticleDto } from '@madar/contracts';
import Link from 'next/link';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';
import { articles, kindLabel, sources, validSourceId } from '@/lib/api';
import { ago, clock, dayLabel } from '@/lib/format';

export const dynamic = 'force-dynamic';

const when = (a: ArticleDto) => a.publishedAt ?? a.firstSeenAt;

function SourceTag({ item }: { item: ArticleDto }) {
  return (
    <span className="source-tag">
      {item.sourceName}
      {item.sourceKind !== 'fixture' && (
        <span className="kind-tag">{kindLabel[item.sourceKind] ?? item.sourceKind}</span>
      )}
      {item.isDemo && <span className="demo-tag">تجريبي</span>}
    </span>
  );
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sourceId = validSourceId((await searchParams).source);
  const [result, sourceList] = await Promise.all([articles(sourceId), sources()]);
  const activeSources = (sourceList.data?.data ?? []).filter(
    (s) => s.enabled && s.rightsStatus === 'approved',
  );
  const items = result.data?.data ?? [];
  const [lead, ...rest] = items;
  const now = new Date();
  const groups: { label: string; items: ArticleDto[] }[] = [];
  for (const item of rest) {
    const label = dayLabel(when(item), now);
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  const activeName = activeSources.find((s) => s.id === sourceId)?.name;

  return (
    <>
      <SiteHeader current="news" />
      <main className="page">
        <section className="hero" aria-labelledby="hero-title">
          <div>
            <p className="eyebrow">
              <span className="live-dot" aria-hidden="true" />
              رصد مباشر · يتجدد كل 5 دقائق
            </p>
            <h1 id="hero-title">{activeName ? `آخر أخبار ${activeName}` : 'آخر الأخبار'}</h1>
            <p className="hero-sub">
              أخبار تُرصد من مصادرها المعتمدة، وكل خبر يعيدك إلى مصدره الأصلي.
            </p>
          </div>
          {lead && (
            <dl className="hero-stats">
              <div>
                <dt>آخر رصد</dt>
                <dd>{ago(lead.firstSeenAt, now)}</dd>
              </div>
              <div>
                <dt>المصادر</dt>
                <dd>{activeSources.length || '—'}</dd>
              </div>
            </dl>
          )}
        </section>

        {activeSources.length > 1 && (
          <nav aria-label="تصفية حسب المصدر" className="filters">
            <Link aria-current={sourceId ? undefined : 'page'} className="chip" href="/">
              كل المصادر
            </Link>
            {activeSources.map((s) => (
              <Link
                aria-current={sourceId === s.id ? 'page' : undefined}
                className="chip"
                href={`/?source=${encodeURIComponent(s.id)}`}
                key={s.id}
              >
                {s.name}
              </Link>
            ))}
          </nav>
        )}

        {result.error ? (
          <div className="state" role="status">
            <strong>تعذّر الاتصال بخدمة الأخبار</strong>
            <span>أعد تحميل الصفحة بعد قليل.</span>
          </div>
        ) : !lead ? (
          <div className="state" role="status">
            <strong>لا توجد أخبار بعد</strong>
            <span>ستظهر هنا الأخبار فور رصدها من المصادر المفعّلة.</span>
          </div>
        ) : (
          <>
            <article className="lead">
              <div className="lead-meta">
                <span className="badge">الأحدث</span>
                <SourceTag item={lead} />
                <time dateTime={when(lead)}>{ago(when(lead), now)}</time>
              </div>
              <h2>
                <Link href={`/articles/${encodeURIComponent(lead.id)}`}>{lead.title}</Link>
              </h2>
              {lead.excerpt && <p className="lead-excerpt">{lead.excerpt}</p>}
            </article>

            {groups.map((group) => (
              <section className="day" key={group.label} aria-label={group.label}>
                <h2 className="day-title">
                  <span>{group.label}</span>
                </h2>
                <ol className="stream">
                  {group.items.map((item) => (
                    <li className="row" key={item.id}>
                      <time className="row-time" dateTime={when(item)}>
                        {clock(when(item))}
                      </time>
                      <div className="row-body">
                        <h3>
                          <Link href={`/articles/${encodeURIComponent(item.id)}`}>
                            {item.title}
                          </Link>
                        </h3>
                        {item.excerpt && <p className="row-excerpt">{item.excerpt}</p>}
                        <SourceTag item={item} />
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </>
        )}
      </main>
      <SiteFooter />
    </>
  );
}

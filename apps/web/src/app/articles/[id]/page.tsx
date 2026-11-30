import Link from 'next/link';
import { ExternalLink } from '@/components/external-link';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';
import { article, kindLabel } from '@/lib/api';
import { ago, fullDate } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function ArticlePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await article(id);
  const item = result.data?.data;
  const revisions = result.data?.revisions ?? [];
  const now = new Date();

  return (
    <>
      <SiteHeader />
      <main className="page page-narrow">
        <Link className="back" href="/">
          <span aria-hidden="true">→</span> العودة إلى آخر الأخبار
        </Link>

        {result.error ? (
          <div className="state" role="status">
            <strong>تعذّر تحميل الخبر</strong>
            <span>حاول مجددًا بعد قليل.</span>
          </div>
        ) : !item ? (
          <div className="state" role="status">
            <strong>الخبر غير موجود</strong>
            <span>قد يكون أزيل أو لم يعد المعرّف متاحًا.</span>
          </div>
        ) : (
          <article className="story">
            <div className="lead-meta">
              <span className="source-tag">
                {item.sourceName}
                {item.sourceKind !== 'fixture' && (
                  <span className="kind-tag">{kindLabel[item.sourceKind] ?? item.sourceKind}</span>
                )}
                {item.isDemo && <span className="demo-tag">تجريبي</span>}
              </span>
              <time dateTime={item.publishedAt ?? item.firstSeenAt}>
                {ago(item.publishedAt ?? item.firstSeenAt, now)}
              </time>
            </div>
            <h1 className="story-title">{item.title}</h1>
            {item.excerpt && <p className="story-excerpt">{item.excerpt}</p>}

            <div className="story-cta">
              {item.isDemo ? (
                <span className="muted">رابط المصدر غير متاح للمادة التجريبية.</span>
              ) : (
                <ExternalLink href={item.canonicalUrl}>
                  اقرأ الخبر كاملًا في {item.sourceName}
                </ExternalLink>
              )}
            </div>

            <dl className="facts">
              <div>
                <dt>نُشر في المصدر</dt>
                <dd>{fullDate(item.publishedAt)}</dd>
              </div>
              <div>
                <dt>أول رصد في مدار</dt>
                <dd>{fullDate(item.firstSeenAt)}</dd>
              </div>
              <div>
                <dt>آخر رصد</dt>
                <dd>{fullDate(item.lastSeenAt)}</dd>
              </div>
            </dl>

            <section className="timeline-section" aria-labelledby="revisions-title">
              <h2 className="day-title" id="revisions-title">
                <span>سجل النسخ</span>
              </h2>
              {revisions.length ? (
                <ol className="timeline">
                  {revisions.map((rev, index) => (
                    <li key={rev.id}>
                      <span className="timeline-dot" aria-hidden="true" />
                      <div>
                        <p className="timeline-when">
                          {index === 0 ? 'أحدث نسخة' : `نسخة ${revisions.length - index}`} ·{' '}
                          {fullDate(rev.observedAt)}
                        </p>
                        <h3>{rev.title}</h3>
                        {rev.excerpt && <p className="row-excerpt">{rev.excerpt}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="muted">لا تتوفر نسخ مسجلة لهذا الخبر.</p>
              )}
            </section>
          </article>
        )}
      </main>
      <SiteFooter />
    </>
  );
}

import Link from 'next/link';
import { ExternalLink } from '@/components/external-link';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';
import { kindLabel, sources } from '@/lib/api';

export const dynamic = 'force-dynamic';

const rights: Record<string, { label: string; tone: string }> = {
  approved: { label: 'معتمد للجمع', tone: 'ok' },
  pending: { label: 'قيد المراجعة', tone: 'wait' },
  blocked: { label: 'موقوف', tone: 'off' },
};

export default async function SourcesPage() {
  const result = await sources();
  const list = result.data?.data ?? [];
  const active = list.filter((s) => s.enabled && s.rightsStatus === 'approved').length;

  return (
    <>
      <SiteHeader current="sources" />
      <main className="page">
        <section className="hero" aria-labelledby="sources-title">
          <div>
            <p className="eyebrow">سجل المصادر</p>
            <h1 id="sources-title">المصادر</h1>
            <p className="hero-sub">
              كل مصدر هنا مسجّل بأساس حقوق واضح. نرصد من المعتمد فقط، ونعيد القارئ إلى الأصل.
            </p>
          </div>
          {list.length > 0 && (
            <dl className="hero-stats">
              <div>
                <dt>نشطة</dt>
                <dd>{active}</dd>
              </div>
              <div>
                <dt>المسجّلة</dt>
                <dd>{list.length}</dd>
              </div>
            </dl>
          )}
        </section>

        {result.error ? (
          <div className="state" role="status">
            <strong>تعذّر الاتصال بخدمة المصادر</strong>
            <span>أعد تحميل الصفحة بعد قليل.</span>
          </div>
        ) : list.length === 0 ? (
          <div className="state" role="status">
            <strong>لا توجد مصادر متاحة</strong>
            <span>لم تُرجع الخدمة أي مصادر حتى الآن.</span>
          </div>
        ) : (
          <ul className="source-grid">
            {list.map((source) => {
              const r = rights[source.rightsStatus] ?? { label: 'غير محددة', tone: 'off' };
              const live = source.enabled && source.rightsStatus === 'approved';
              return (
                <li className="source-card" key={source.id}>
                  <div className="source-card-head">
                    <span className="source-initial" aria-hidden="true">
                      {source.name.trim().charAt(0)}
                    </span>
                    <div>
                      <h2>{source.name}</h2>
                      <div className="source-badges">
                        {source.kind !== 'fixture' && (
                          <span className="kind-tag">{kindLabel[source.kind] ?? source.kind}</span>
                        )}
                        <span className={`pill pill-${r.tone}`}>{r.label}</span>
                        <span className={live ? 'pill pill-live' : 'pill pill-off'}>
                          {live && <span className="live-dot" aria-hidden="true" />}
                          {source.enabled ? 'مفعّل' : 'غير مفعّل'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="source-links">
                    {live && (
                      <Link className="button" href={`/?source=${encodeURIComponent(source.id)}`}>
                        أخبار المصدر
                      </Link>
                    )}
                    {source.kind === 'fixture' ? (
                      <span className="demo-tag">مصدر تجريبي</span>
                    ) : (
                      <ExternalLink href={source.homepageUrl}>الموقع الرسمي</ExternalLink>
                    )}
                    {source.kind === 'x' && source.xUsername && (
                      <ExternalLink href={`https://x.com/${source.xUsername}`}>
                        @{source.xUsername}
                      </ExternalLink>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>
      <SiteFooter>حالة المصدر تصف إعداد الخدمة، ولا تثبت صحة المواد المنشورة.</SiteFooter>
    </>
  );
}

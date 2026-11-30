import Link from 'next/link';
import type { ReactNode } from 'react';

type Section = 'news' | 'sources';

export function SiteHeader({ current }: { current?: Section }) {
  return (
    <header className="masthead">
      <div className="masthead-inner">
        <Link aria-label="مدار، الصفحة الرئيسية" className="wordmark" href="/">
          مـــدار
        </Link>
        <nav aria-label="الأقسام" className="primary-nav">
          <Link aria-current={current === 'news' ? 'page' : undefined} href="/">
            آخر الأخبار
          </Link>
          <Link aria-current={current === 'sources' ? 'page' : undefined} href="/sources">
            المصادر
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter({ children }: { children?: ReactNode }) {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <span className="footer-mark">مـــدار</span>
        <p>
          {children ?? 'مدار يعرض الأخبار كما ترد من مصادرها، والرصد لا يعني التحقق من صحة الخبر.'}
        </p>
      </div>
    </footer>
  );
}

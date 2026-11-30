const TZ = 'Asia/Riyadh';
const LOCALE = 'ar-SA-u-ca-gregory-nu-latn';

function valid(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.valueOf()) ? null : d;
}

/** "8:09 ص" in Riyadh time. */
export function clock(value: string | null | undefined): string {
  const d = valid(value);
  return d ? new Intl.DateTimeFormat(LOCALE, { timeStyle: 'short', timeZone: TZ }).format(d) : '—';
}

/** "30 نوفمبر 2026، 8:09 ص" in Riyadh time. */
export function fullDate(value: string | null | undefined): string {
  const d = valid(value);
  return d
    ? new Intl.DateTimeFormat(LOCALE, {
        dateStyle: 'long',
        timeStyle: 'short',
        timeZone: TZ,
      }).format(d)
    : 'غير متاح';
}

const dayKey = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, dateStyle: 'short' }).format(d);

/** Sortable Riyadh calendar day ("2026-11-30"), or "" when the date is missing. */
export function riyadhDay(value: string | null | undefined): string {
  const d = valid(value);
  return d ? dayKey(d) : '';
}

/** Day heading for grouping: اليوم / أمس / weekday + date. */
export function dayLabel(value: string | null | undefined, now = new Date()): string {
  const d = valid(value);
  if (!d) return 'دون تاريخ';
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000));
  const key = dayKey(d);
  if (key === today) return 'اليوم';
  if (key === yesterday) return 'أمس';
  return new Intl.DateTimeFormat(LOCALE, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: TZ,
  }).format(d);
}

/** "منذ 5 دقائق" style relative time, falling back to the clock after a day. */
export function ago(value: string | null | undefined, now = new Date()): string {
  const d = valid(value);
  if (!d) return '';
  const minutes = Math.max(0, Math.round((now.getTime() - d.getTime()) / 60_000));
  if (minutes < 1) return 'الآن';
  if (minutes === 1) return 'منذ دقيقة';
  if (minutes === 2) return 'منذ دقيقتين';
  if (minutes <= 10) return `منذ ${minutes} دقائق`;
  if (minutes < 60) return `منذ ${minutes} دقيقة`;
  const hours = Math.round(minutes / 60);
  if (hours === 1) return 'منذ ساعة';
  if (hours === 2) return 'منذ ساعتين';
  if (hours <= 10) return `منذ ${hours} ساعات`;
  if (hours < 24) return `منذ ${hours} ساعة`;
  return fullDate(value);
}

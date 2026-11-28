const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Replaces the year of a `YYYY-MM-DD` date keeping month/day (Feb 29 becomes Feb 28
 * on non-leap years). Falls back to `YYYY-12-31` when the current date is not ISO.
 */
export function replaceYear(date: string | undefined, year: number): string {
  const y = String(Math.trunc(year)).padStart(4, '0');
  const m = ISO_DATE.exec(date ?? '');
  if (!m) return `${y}-12-31`;
  let day = m[3];
  if (m[2] === '02' && day === '29' && !isLeapYear(year)) day = '28';
  return `${y}-${m[2]}-${day}`;
}

/** Year of a `YYYY-MM-DD` date, or null when not ISO. */
export function yearOf(date: string | undefined): number | null {
  const m = ISO_DATE.exec(date ?? '');
  return m ? Number(m[1]) : null;
}

/** Formatting helpers. Timestamps are stored in UTC and shown in the user's zone. */

export function fmtClock(t: number): string {
  const s = Math.max(0, Math.floor(t));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const mm = String(m).padStart(2, '0');
  const sss = String(ss).padStart(2, '0');
  return h ? `${h}:${mm}:${sss}` : `${mm}:${sss}`;
}

export function fmtRunClock(t: number): string {
  return `T+${fmtClock(t)}`;
}

/** Building an Intl formatter is slow and these run hundreds of times per update, so each one is made once. */
function cached<T>(make: (key: string) => T): (key: string) => T {
  const all = new Map<string, T>();
  return (key) => {
    let f = all.get(key);
    if (!f) all.set(key, (f = make(key)));
    return f;
  };
}
const TIME = { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false } as const;
const timeFormat = cached((timeZone) => new Intl.DateTimeFormat('en-GB', { timeZone, ...TIME }));
const dateTimeFormat = cached((timeZone) => new Intl.DateTimeFormat('en-GB', { timeZone, ...TIME, day: '2-digit', month: 'short' }));
const dateFormat = cached((timeZone) => new Intl.DateTimeFormat('en-GB', { timeZone, day: '2-digit', month: 'short', year: 'numeric' }));
const numFormat = cached((d) => new Intl.NumberFormat('en-GB', { minimumFractionDigits: Number(d), maximumFractionDigits: Number(d) }));

export function fmtTime(iso: string, tz: string, withDate = false): string {
  try {
    return (withDate ? dateTimeFormat : timeFormat)(tz).format(new Date(iso));
  } catch {
    return iso.slice(11, 19);
  }
}

export function fmtDate(iso: string, tz: string): string {
  try {
    return dateFormat(tz).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export function fmtNum(v: number, decimals = 0): string {
  if (!Number.isFinite(v)) return '–';
  return numFormat(String(decimals)).format(v);
}

export function pct(v: number, decimals = 0): string {
  return `${fmtNum(v, decimals)}%`;
}

export function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function humanState(s: string): string {
  return s.toLowerCase().replace(/_/g, ' ');
}

/** Builds a CSV string, quoting every cell. */
export function toCsv(rows: (string | number | boolean | undefined | null)[][]): string {
  return rows
    .map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n');
}

export function downloadText(name: string, text: string, type = 'text/csv') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

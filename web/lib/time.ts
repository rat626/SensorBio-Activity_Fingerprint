// Contract times are ISO 8601 with a Central offset, for example 2026-12-05T14:00:00-06:00.
// The day and hour are read straight from the string so every browser shows Central time.

export const dayOf = (t: string) => t.slice(0, 10);
export const hourOf = (t: string) => Number(t.slice(11, 13));
export const minuteOf = (t: string) => Number(t.slice(14, 16));

export function hourLabel(h: number, short = false): string {
  const hh = ((h % 24) + 24) % 24;
  const suffix = hh < 12 ? "AM" : "PM";
  const twelve = hh % 12 === 0 ? 12 : hh % 12;
  return short ? `${twelve}${suffix[0].toLowerCase()}` : `${twelve}:00 ${suffix}`;
}

export function clockLabel(t: string): string {
  const h = hourOf(t);
  const m = minuteOf(t);
  const suffix = h < 12 ? "AM" : "PM";
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return `${twelve}:${String(m).padStart(2, "0")} ${suffix}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "2026-12-05" becomes "Sat, Dec 5". */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[wd]}, ${MONTHS[m - 1]} ${d}`;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function minutesLabel(min: number): string {
  const h = Math.floor(min / 60) % 24;
  const m = Math.round(min % 60);
  const suffix = h < 12 ? "AM" : "PM";
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return `${twelve}:${String(m).padStart(2, "0")} ${suffix}`;
}

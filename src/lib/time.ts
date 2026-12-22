/** 某时刻在指定时区的日期，格式 YYYY-MM-DD。 */
export function localDate(tz: string, at = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: tz, dateStyle: "short" }).format(at);
}

/** 指定时区里某一天 0 点对应的时刻。 */
export function startOfLocalDay(tz: string, date: string): Date {
  const guess = new Date(`${date}T00:00:00Z`);
  const shown = new Intl.DateTimeFormat("sv-SE", {
    timeZone: tz,
    dateStyle: "short",
    timeStyle: "medium",
  }).format(guess);
  const offset = new Date(`${shown.replace(" ", "T")}Z`).getTime() - guess.getTime();
  return new Date(guess.getTime() - offset);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 从 a 到 b 相差的天数（日期字符串）。 */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** 1（周一）～ 7（周日）。 */
export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
}

/** Date helpers that work in the site's time zone, wherever the server runs. */

function partsInTz(d: Date, timeZone: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute };
}

/** "2027-01-15T19:00" typed in the site's time zone → the real instant. */
export function fromLocalInput(value: string, timeZone: string): Date {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) throw new Error("That date and time doesn't look right.");
  const [, y, mo, d, h, mi] = m.map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const p = partsInTz(new Date(guess), timeZone);
  const offset = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) - guess;
  return new Date(guess - offset);
}

/** The instant → "2027-01-15T19:00" in the site's time zone, for <input type="datetime-local">. */
export function toLocalInput(d: Date, timeZone: string): string {
  const p = partsInTz(d, timeZone);
  const z = (n: number) => String(n).padStart(2, "0");
  return `${p.y}-${z(p.mo)}-${z(p.d)}T${z(p.h)}:${z(p.mi)}`;
}

/** Today's date in the site's time zone as YYYY-MM-DD. */
export function todayKey(timeZone: string, now = new Date()) {
  return toLocalInput(now, timeZone).slice(0, 10);
}

/** "5 min ago", "yesterday", … */
export function ago(d: Date) {
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

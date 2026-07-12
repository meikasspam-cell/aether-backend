// Recurrence helpers — mirrors the logic in the frontend so the server can
// independently work out "does this event occur on date X" for reminders,
// pay calculations, and calendar push/pull windows.

function fmtYMD(d) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"), day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function parseYMD(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}
function daysBetween(ymd1, ymd2) {
  return Math.round((parseYMD(ymd2) - parseYMD(ymd1)) / 86400000);
}
function monthDiffYMD(ymd1, ymd2) {
  const a = parseYMD(ymd1), b = parseYMD(ymd2);
  return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
}

function isOccurrenceOnDate(ev, dateStr) {
  if (dateStr < ev.date) return false;
  const rec = ev.recurrence || { freq: "none" };
  if (!rec.freq || rec.freq === "none") return ev.date === dateStr;
  if (rec.until && dateStr > rec.until) return false;
  const diff = daysBetween(ev.date, dateStr);
  switch (rec.freq) {
    case "daily":
      return diff >= 0 && (!rec.count || diff < rec.count);
    case "weekly":
      return diff % 7 === 0 && (!rec.count || diff / 7 < rec.count);
    case "biweekly":
      return diff % 14 === 0 && (!rec.count || diff / 14 < rec.count);
    case "monthly": {
      const start = parseYMD(ev.date), cur = parseYMD(dateStr);
      if (cur.getDate() !== start.getDate()) return false;
      const md = monthDiffYMD(ev.date, dateStr);
      return md >= 0 && (!rec.count || md < rec.count);
    }
    default:
      return ev.date === dateStr;
  }
}

function occurrencesInRange(ev, startYMD, endYMD) {
  const out = [];
  let cur = ev.date > startYMD ? parseYMD(ev.date) : parseYMD(startYMD);
  const end = parseYMD(endYMD);
  let guard = 0;
  while (cur <= end && guard < 3000) {
    const ds = fmtYMD(cur);
    if (isOccurrenceOnDate(ev, ds)) out.push(ds);
    cur = addDays(cur, 1);
    guard++;
  }
  return out;
}

module.exports = { fmtYMD, parseYMD, addDays, daysBetween, monthDiffYMD, isOccurrenceOnDate, occurrencesInRange };

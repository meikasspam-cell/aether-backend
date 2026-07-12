// Shared ICS (iCalendar) generate/parse helpers, used for:
//  - the live /api/calendar.ics subscription feed (Apple Calendar / Outlook
//    can "subscribe" to this URL and will poll it for updates automatically —
//    this is the realistic way to get automatic Apple Calendar sync, since
//    Apple has no public OAuth calendar API for third-party apps)
//  - importing rostering apps' published .ics feeds

function icsEscape(s) {
  return String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}
function toIcsDateTime(dateStr, timeStr) {
  const ymd = dateStr.replace(/-/g, "");
  if (!timeStr) return ymd;
  const hm = timeStr.replace(":", "") + "00";
  return ymd + "T" + hm;
}

function generateIcs(events, categoriesById, businessName) {
  let out = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//${icsEscape(businessName)}//Aether Calendar//EN\r\nCALSCALE:GREGORIAN\r\n`;
  const stamp = new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  events.forEach(ev => {
    out += "BEGIN:VEVENT\r\n";
    out += "UID:" + ev.id + "@aether\r\n";
    out += "DTSTAMP:" + stamp + "\r\n";
    if (ev.allDay) {
      out += "DTSTART;VALUE=DATE:" + ev.date.replace(/-/g, "") + "\r\n";
    } else {
      out += "DTSTART:" + toIcsDateTime(ev.date, ev.startTime) + "\r\n";
      out += "DTEND:" + toIcsDateTime(ev.date, ev.endTime) + "\r\n";
    }
    const rec = ev.recurrence || { freq: "none" };
    if (rec.freq && rec.freq !== "none") {
      const freqMap = { daily: "DAILY", weekly: "WEEKLY", biweekly: "WEEKLY", monthly: "MONTHLY" };
      let rrule = "FREQ=" + freqMap[rec.freq];
      if (rec.freq === "biweekly") rrule += ";INTERVAL=2";
      if (rec.until) rrule += ";UNTIL=" + rec.until.replace(/-/g, "") + "T000000Z";
      if (rec.count) rrule += ";COUNT=" + rec.count;
      out += "RRULE:" + rrule + "\r\n";
    }
    out += "SUMMARY:" + icsEscape(ev.title) + "\r\n";
    if (ev.notes) out += "DESCRIPTION:" + icsEscape(ev.notes) + "\r\n";
    const cat = categoriesById[ev.categoryId];
    if (cat) out += "CATEGORIES:" + icsEscape(cat.name) + "\r\n";
    out += "END:VEVENT\r\n";
  });
  out += "END:VCALENDAR\r\n";
  return out;
}

function unfoldIcs(text) {
  return text.replace(/\r\n/g, "\n").split("\n").reduce((lines, line) => {
    if ((line.startsWith(" ") || line.startsWith("\t")) && lines.length) {
      lines[lines.length - 1] += line.slice(1);
    } else {
      lines.push(line);
    }
    return lines;
  }, []);
}

function parseIcsDate(val) {
  const clean = val.replace("Z", "");
  const y = clean.slice(0, 4), mo = clean.slice(4, 6), d = clean.slice(6, 8);
  const date = `${y}-${mo}-${d}`;
  let time = "";
  if (clean.length > 8) {
    const h = clean.slice(9, 11), mi = clean.slice(11, 13);
    time = `${h}:${mi}`;
  }
  return { date, time };
}

function parseIcs(text) {
  const lines = unfoldIcs(text);
  const events = [];
  let cur = null;
  lines.forEach(line => {
    if (line.startsWith("BEGIN:VEVENT")) { cur = {}; }
    else if (line.startsWith("END:VEVENT")) { if (cur) events.push(cur); cur = null; }
    else if (cur) {
      const idx = line.indexOf(":");
      if (idx === -1) return;
      let key = line.slice(0, idx).split(";")[0];
      const value = line.slice(idx + 1);
      if (key === "UID") cur.uid = value;
      else if (key === "SUMMARY") cur.title = value.replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\n/g, "\n");
      else if (key === "DTSTART") { const p = parseIcsDate(value); cur.date = p.date; cur.startTime = p.time; cur.allDay = !p.time; }
      else if (key === "DTEND") { const p = parseIcsDate(value); cur.endTime = p.time; }
      else if (key === "DESCRIPTION") cur.notes = value.replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\n/g, "\n");
      else if (key === "RRULE") {
        const parts = {};
        value.split(";").forEach(p => { const [k, v] = p.split("="); parts[k] = v; });
        let freq = "none";
        if (parts.FREQ === "DAILY") freq = "daily";
        else if (parts.FREQ === "WEEKLY") freq = parts.INTERVAL === "2" ? "biweekly" : "weekly";
        else if (parts.FREQ === "MONTHLY") freq = "monthly";
        cur.recFreq = freq;
        if (parts.UNTIL) cur.recUntil = parseIcsDate(parts.UNTIL).date;
        if (parts.COUNT) cur.recCount = parseInt(parts.COUNT, 10);
      }
    }
  });
  return events;
}

module.exports = { generateIcs, parseIcs };

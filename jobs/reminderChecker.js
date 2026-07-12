// Runs every minute: finds shifts/events whose reminder trigger time has
// arrived and sends a real SMS (via Twilio) and/or logs a browser-notification
// due message. Browser notifications still require the Aether tab to be open
// to actually pop up — true background push would need a service worker +
// Web Push subscriptions, which isn't set up in this version.
const pool = require("../db/pool");
const { occurrencesInRange } = require("../utils/dates");
const { sendSms } = require("../integrations/sms");
const { logActivity } = require("../utils/logActivity");

async function run() {
  const now = new Date();
  const soon = new Date(now.getTime() + 2 * 86400000);
  const fmtYMD = d => d.toISOString().slice(0, 10);

  const settings = await pool.query("SELECT sms_to_number FROM settings WHERE id=1");
  const toNumber = settings.rows[0].sms_to_number;

  const events = await pool.query("SELECT * FROM events WHERE (reminder->>'enabled')::boolean = true AND all_day = false");

  for (const row of events.rows) {
    const ev = {
      id: row.id,
      title: row.title,
      date: row.date instanceof Date ? row.date.toISOString().slice(0, 10) : row.date,
      recurrence: row.recurrence
    };
    const reminder = row.reminder;
    const occurrences = occurrencesInRange(ev, fmtYMD(now), fmtYMD(soon));

    for (const ds of occurrences) {
      const key = `${row.id}_${ds}`;
      const already = await pool.query("SELECT 1 FROM fired_reminders WHERE key=$1", [key]);
      if (already.rows[0]) continue;

      const [h, m] = (row.start_time || "00:00").split(":").map(Number);
      const startDT = new Date(`${ds}T00:00:00`);
      startDT.setHours(h, m, 0, 0);
      const triggerTime = new Date(startDT.getTime() - reminder.minutesBefore * 60000);

      if (now >= triggerTime && now < startDT) {
        const timeLabel = startDT.toLocaleString();
        if (reminder.browser) {
          await logActivity(`Reminder due for "${row.title}" (${timeLabel}) — shows as a browser notification while Aether is open.`);
        }
        if (reminder.sms) {
          await sendSms(toNumber, `Aether reminder: "${row.title}" starts ${timeLabel}.`);
        }
        await pool.query("INSERT INTO fired_reminders (key) VALUES ($1) ON CONFLICT DO NOTHING", [key]);
      }
    }
  }
}

module.exports = { run };

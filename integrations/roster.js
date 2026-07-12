// Generic rostering-app sync: most rostering tools (Deputy, When I Work,
// Humanity, RosterElf, etc.) can publish a read-only .ics feed URL of your
// shifts. Paste that URL in Settings and this polls it periodically so new
// shifts appear in Aether automatically — no per-app API integration needed.
const axios = require("axios");
const pool = require("../db/pool");
const { parseIcs } = require("../utils/ics");
const { logActivity } = require("../utils/logActivity");

async function setFeedUrl(url) {
  await pool.query("UPDATE roster_feed SET ics_url=$1 WHERE id=1", [url || null]);
}

async function getFeedUrl() {
  const r = await pool.query("SELECT ics_url, last_synced FROM roster_feed WHERE id=1");
  return r.rows[0];
}

async function pollNow() {
  const feed = await getFeedUrl();
  if (!feed || !feed.ics_url) return { skipped: true };

  let text;
  try {
    const res = await axios.get(feed.ics_url, { timeout: 15000 });
    text = res.data;
  } catch (e) {
    await logActivity(`Roster feed fetch failed: ${e.message}`);
    return { error: e.message };
  }

  const parsed = parseIcs(typeof text === "string" ? text : String(text));
  let created = 0, updated = 0;

  // Default new shifts to the first known rate + a "Shift" category so they're
  // immediately usable in the earnings calculator; the user can fine-tune per shift.
  const rateRow = await pool.query("SELECT id FROM rates ORDER BY name LIMIT 1");
  const defaultRateId = rateRow.rows[0] ? rateRow.rows[0].id : null;
  let catRow = await pool.query("SELECT id FROM categories WHERE lower(name)='shift' LIMIT 1");
  if (!catRow.rows[0]) {
    catRow = await pool.query("INSERT INTO categories (name, color) VALUES ('Shift', '#C1694F') RETURNING id");
  }
  const shiftCategoryId = catRow.rows[0].id;

  for (const ev of parsed) {
    if (!ev.uid || !ev.title || !ev.date) continue;
    const existing = await pool.query("SELECT id FROM events WHERE external_ids->>'roster' = $1", [ev.uid]);
    const recurrence = { freq: ev.recFreq || "none", until: ev.recUntil || null, count: ev.recCount || null };
    if (existing.rows[0]) {
      await pool.query(
        `UPDATE events SET title=$1, date=$2, all_day=$3, start_time=$4, end_time=$5, notes=$6, recurrence=$7, updated_at=now()
         WHERE id=$8`,
        [ev.title, ev.date, !!ev.allDay, ev.startTime || "", ev.endTime || "", ev.notes || "", recurrence, existing.rows[0].id]
      );
      updated++;
    } else {
      await pool.query(
        `INSERT INTO events (title, category_id, importance, date, all_day, start_time, end_time, is_shift, rate_id, break_minutes, notes, recurrence, reminder, origin, external_ids)
         VALUES ($1,$2,'medium',$3,$4,$5,$6,true,$7,0,$8,$9,'{"enabled":false,"minutesBefore":60,"browser":true,"sms":false}','roster',$10)`,
        [ev.title, shiftCategoryId, ev.date, !!ev.allDay, ev.startTime || "", ev.endTime || "", defaultRateId, (ev.notes || "") + " (from roster feed)", recurrence, { roster: ev.uid }]
      );
      created++;
    }
  }

  await pool.query("UPDATE roster_feed SET last_synced=now() WHERE id=1");
  if (created || updated) await logActivity(`Roster feed synced: ${created} new shift(s), ${updated} updated.`);
  return { created, updated };
}

module.exports = { setFeedUrl, getFeedUrl, pollNow };

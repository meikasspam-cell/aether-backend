// Runs every 15 minutes: pulls events FROM connected Microsoft/Google
// calendars INTO Aether, so things you (or colleagues) add directly in
// Outlook/Teams or Google Calendar show up here too.
//
// Known limitation (documented, not silently hidden): this only pulls new
// events created externally. If you edit or delete, in Outlook/Google, an
// event that Aether originally pushed there, that change won't flow back
// automatically in this version — edit it in Aether instead when possible.
const pool = require("../db/pool");
const microsoft = require("../integrations/microsoft");
const google = require("../integrations/google");
const { logActivity } = require("../utils/logActivity");

async function upsert(provider, items) {
  if (!items.length) return { created: 0, updated: 0 };
  let catRow = await pool.query("SELECT id FROM categories WHERE lower(name)='imported' LIMIT 1");
  if (!catRow.rows[0]) {
    catRow = await pool.query("INSERT INTO categories (name, color) VALUES ('Imported', '#8A8377') RETURNING id");
  }
  const categoryId = catRow.rows[0].id;

  let created = 0, updated = 0;
  for (const it of items) {
    if (!it.date || !it.title) continue;
    const existing = await pool.query(`SELECT id FROM events WHERE external_ids->>'${provider}' = $1`, [it.externalId]);
    if (existing.rows[0]) {
      await pool.query(
        "UPDATE events SET title=$1, date=$2, all_day=$3, start_time=$4, end_time=$5, notes=$6, updated_at=now() WHERE id=$7",
        [it.title, it.date, it.allDay, it.startTime || "", it.endTime || "", it.notes || "", existing.rows[0].id]
      );
      updated++;
    } else {
      await pool.query(
        `INSERT INTO events (title, category_id, importance, date, all_day, start_time, end_time, is_shift, notes, origin, external_ids)
         VALUES ($1,$2,'medium',$3,$4,$5,$6,false,$7,$8,$9)`,
        [it.title, categoryId, it.date, it.allDay, it.startTime || "", it.endTime || "", it.notes || "", provider, { [provider]: it.externalId }]
      );
      created++;
    }
  }
  return { created, updated };
}

async function run() {
  const now = new Date();
  const start = new Date(now.getTime() - 7 * 86400000).toISOString();
  const end = new Date(now.getTime() + 90 * 86400000).toISOString();

  if (await microsoft.isConnected().catch(() => false)) {
    try {
      const items = await microsoft.pullEvents(start, end);
      const { created, updated } = await upsert("microsoft", items);
      if (created || updated) await logActivity(`Pulled from Outlook/Teams: ${created} new, ${updated} updated.`);
    } catch (e) {
      console.error("[calendarPull:microsoft]", e.message);
      await logActivity(`Outlook/Teams pull failed: ${e.message}`);
    }
  }
  if (await google.isConnected().catch(() => false)) {
    try {
      const items = await google.pullEvents(start, end);
      const { created, updated } = await upsert("google", items);
      if (created || updated) await logActivity(`Pulled from Google Calendar: ${created} new, ${updated} updated.`);
    } catch (e) {
      console.error("[calendarPull:google]", e.message);
      await logActivity(`Google Calendar pull failed: ${e.message}`);
    }
  }
}

module.exports = { run };

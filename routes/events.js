const express = require("express");
const pool = require("../db/pool");
const microsoft = require("../integrations/microsoft");
const google = require("../integrations/google");
const { logActivity } = require("../utils/logActivity");
const router = express.Router();

function rowToEvent(r) {
  return {
    id: r.id,
    title: r.title,
    categoryId: r.category_id,
    importance: r.importance,
    date: r.date instanceof Date ? r.date.toISOString().slice(0, 10) : r.date,
    allDay: r.all_day,
    startTime: r.start_time || "",
    endTime: r.end_time || "",
    isShift: r.is_shift,
    rateId: r.rate_id,
    breakMinutes: r.break_minutes,
    notes: r.notes || "",
    recurrence: r.recurrence,
    reminder: r.reminder,
    origin: r.origin,
    externalIds: r.external_ids
  };
}

// Best-effort push to any connected calendars. Failures are logged, never
// block the local save — Aether always works even if a provider is down.
async function pushToConnectedCalendars(eventRow) {
  const ev = rowToEvent(eventRow);
  if (ev.origin !== "aether") return; // don't re-push events that came FROM a calendar sync — avoids sync loops
  const externalIds = Object.assign({}, ev.externalIds);
  let changed = false;

  if (await microsoft.isConnected().catch(() => false)) {
    try {
      const id = await microsoft.pushEvent(ev, null, externalIds.microsoft);
      externalIds.microsoft = id;
      changed = true;
    } catch (e) {
      await logActivity(`Microsoft calendar push failed for "${ev.title}": ${e.message}`);
    }
  }
  if (await google.isConnected().catch(() => false)) {
    try {
      const id = await google.pushEvent(ev, externalIds.google);
      externalIds.google = id;
      changed = true;
    } catch (e) {
      await logActivity(`Google Calendar push failed for "${ev.title}": ${e.message}`);
    }
  }
  if (changed) {
    await pool.query("UPDATE events SET external_ids=$1 WHERE id=$2", [externalIds, ev.id]);
  }
}

async function deleteFromConnectedCalendars(eventRow) {
  const ev = rowToEvent(eventRow);
  if (ev.origin !== "aether") return;
  const ext = ev.externalIds || {};
  if (ext.microsoft && await microsoft.isConnected().catch(() => false)) {
    microsoft.deleteEvent(ext.microsoft).catch(e => logActivity(`Microsoft delete failed: ${e.message}`));
  }
  if (ext.google && await google.isConnected().catch(() => false)) {
    google.deleteEvent(ext.google).catch(e => logActivity(`Google delete failed: ${e.message}`));
  }
}

router.post("/", async (req, res) => {
  const b = req.body || {};
  if (!b.title || !b.date) return res.status(400).json({ error: "title and date are required" });
  try {
    const r = await pool.query(
      `INSERT INTO events (title, category_id, importance, date, all_day, start_time, end_time, is_shift, rate_id, break_minutes, notes, recurrence, reminder)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [b.title, b.categoryId || null, b.importance || "medium", b.date, !!b.allDay, b.startTime || "", b.endTime || "",
       !!b.isShift, b.rateId || null, b.breakMinutes || 0, b.notes || "",
       b.recurrence || { freq: "none" }, b.reminder || { enabled: false }]
    );
    const row = r.rows[0];
    pushToConnectedCalendars(row); // fire-and-forget
    await logActivity(`Created event "${b.title}".`);
    res.json(rowToEvent(row));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Failed to create event" });
  }
});

router.put("/:id", async (req, res) => {
  const b = req.body || {};
  try {
    const r = await pool.query(
      `UPDATE events SET title=$1, category_id=$2, importance=$3, date=$4, all_day=$5, start_time=$6, end_time=$7,
              is_shift=$8, rate_id=$9, break_minutes=$10, notes=$11, recurrence=$12, reminder=$13, updated_at=now()
       WHERE id=$14 RETURNING *`,
      [b.title, b.categoryId || null, b.importance || "medium", b.date, !!b.allDay, b.startTime || "", b.endTime || "",
       !!b.isShift, b.rateId || null, b.breakMinutes || 0, b.notes || "",
       b.recurrence || { freq: "none" }, b.reminder || { enabled: false }, req.params.id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: "Not found" });
    pushToConnectedCalendars(r.rows[0]);
    await logActivity(`Updated event "${b.title}".`);
    res.json(rowToEvent(r.rows[0]));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Failed to update event" });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const existing = await pool.query("SELECT * FROM events WHERE id=$1", [req.params.id]);
    if (!existing.rows[0]) return res.status(404).json({ error: "Not found" });
    await deleteFromConnectedCalendars(existing.rows[0]);
    await pool.query("DELETE FROM events WHERE id=$1", [req.params.id]);
    await logActivity(`Deleted event "${existing.rows[0].title}".`);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Failed to delete event" });
  }
});

module.exports = router;

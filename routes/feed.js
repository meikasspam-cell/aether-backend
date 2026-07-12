// Public (unauthenticated but secret-keyed) live .ics subscription feed.
// Apple Calendar, Outlook, and Google Calendar can all "subscribe" to a URL
// like this and will poll it periodically (Apple typically every few hours)
// to auto-pull new/changed events — this is the realistic way to get
// automatic Apple Calendar updates, since Apple has no public OAuth calendar
// API for third-party apps the way Microsoft/Google do.
const express = require("express");
const crypto = require("crypto");
const pool = require("../db/pool");
const { generateIcs } = require("../utils/ics");
const router = express.Router();

function feedKey() {
  return crypto.createHmac("sha256", process.env.JWT_SECRET).update("aether-calendar-feed").digest("hex").slice(0, 32);
}

router.get("/calendar.ics", async (req, res) => {
  if (req.query.key !== feedKey()) return res.status(403).send("Invalid or missing feed key");
  try {
    const [events, categories, settings] = await Promise.all([
      pool.query("SELECT * FROM events"),
      pool.query("SELECT id, name, color FROM categories"),
      pool.query("SELECT business_name FROM settings WHERE id=1")
    ]);
    const categoriesById = {};
    categories.rows.forEach(c => { categoriesById[c.id] = c; });
    const mapped = events.rows.map(r => ({
      id: r.id,
      title: r.title,
      categoryId: r.category_id,
      date: r.date instanceof Date ? r.date.toISOString().slice(0, 10) : r.date,
      allDay: r.all_day,
      startTime: r.start_time,
      endTime: r.end_time,
      notes: r.notes,
      recurrence: r.recurrence
    }));
    const ics = generateIcs(mapped, categoriesById, settings.rows[0].business_name);
    res.set("Content-Type", "text/calendar; charset=utf-8");
    res.send(ics);
  } catch (e) {
    console.error(e);
    res.status(500).send("Failed to generate calendar feed");
  }
});

module.exports = { router, feedKey };

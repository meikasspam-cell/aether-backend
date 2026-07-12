const express = require("express");
const pool = require("../db/pool");
const { feedKey } = require("./feed");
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
    origin: r.origin
  };
}

// Aggregate GET — the frontend loads everything it needs in one call.
router.get("/state", async (req, res) => {
  try {
    const [settings, rates, categories, events, integrations, roster] = await Promise.all([
      pool.query("SELECT * FROM settings WHERE id=1"),
      pool.query("SELECT id, name, amount FROM rates ORDER BY name"),
      pool.query("SELECT id, name, color FROM categories ORDER BY name"),
      pool.query("SELECT * FROM events ORDER BY date"),
      pool.query("SELECT provider, connected, account_label, last_synced FROM integrations"),
      pool.query("SELECT ics_url, last_synced FROM roster_feed WHERE id=1")
    ]);

    const integrationsObj = {};
    ["microsoft", "google", "xero"].forEach(p => { integrationsObj[p] = { connected: false, accountLabel: null }; });
    integrations.rows.forEach(row => {
      integrationsObj[row.provider] = {
        connected: row.connected,
        accountLabel: row.account_label,
        lastSynced: row.last_synced
      };
    });

    res.json({
      businessName: settings.rows[0].business_name,
      taxPercent: Number(settings.rows[0].tax_percent),
      smsToNumber: settings.rows[0].sms_to_number || "",
      rates: rates.rows.map(r => ({ id: r.id, name: r.name, amount: Number(r.amount) })),
      categories: categories.rows,
      events: events.rows.map(rowToEvent),
      integrations: integrationsObj,
      roster: { icsUrl: roster.rows[0].ics_url || "", lastSynced: roster.rows[0].last_synced },
      calendarFeedUrl: `${process.env.APP_URL}/feed/calendar.ics?key=${feedKey()}`
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Failed to load state" });
  }
});

router.put("/settings", async (req, res) => {
  const { businessName, taxPercent, smsToNumber } = req.body || {};
  try {
    await pool.query(
      `UPDATE settings SET business_name = COALESCE($1, business_name),
                            tax_percent = COALESCE($2, tax_percent),
                            sms_to_number = COALESCE($3, sms_to_number)
       WHERE id = 1`,
      [businessName, taxPercent, smsToNumber]
    );
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Failed to update settings" });
  }
});

module.exports = router;

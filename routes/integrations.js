const express = require("express");
const jwt = require("jsonwebtoken");
const pool = require("../db/pool");
const microsoft = require("../integrations/microsoft");
const google = require("../integrations/google");
const xero = require("../integrations/xero");
const roster = require("../integrations/roster");
const { occurrencesInRange } = require("../utils/dates");
const { requireAuth } = require("../middleware/auth");
const router = express.Router();

// Routes that the frontend triggers itself (button clicks / fetches) require
// a valid session. OAuth *callback* routes are hit by Microsoft/Google/Xero's
// own redirect and can't carry our session token — those are protected
// instead by the signed one-time "state" value verified in checkState().

// Self-verifying OAuth "state" param (no server-side session storage needed):
// a short-lived signed token proving this redirect was initiated by us.
function makeState() {
  return jwt.sign({ purpose: "oauth-state" }, process.env.JWT_SECRET, { expiresIn: "10m" });
}
function checkState(state) {
  jwt.verify(state, process.env.JWT_SECRET); // throws if invalid/expired
}

/* ---------------- Microsoft ---------------- */
router.get("/microsoft/login", requireAuth, async (req, res) => {
  try {
    const url = await microsoft.getAuthUrl(makeState());
    res.redirect(url);
  } catch (e) {
    res.status(500).send("Could not start Microsoft sign-in: " + e.message);
  }
});
router.get("/microsoft/callback", async (req, res) => {
  try {
    checkState(req.query.state);
    await microsoft.handleCallback(req.query.code);
    res.redirect("/?connected=microsoft");
  } catch (e) {
    res.status(500).send("Microsoft connection failed: " + e.message);
  }
});
router.post("/microsoft/disconnect", requireAuth, async (req, res) => {
  await microsoft.disconnect();
  res.json({ ok: true });
});

/* ---------------- Google ---------------- */
router.get("/google/login", requireAuth, (req, res) => {
  res.redirect(google.getAuthUrl(makeState()));
});
router.get("/google/callback", async (req, res) => {
  try {
    checkState(req.query.state);
    await google.handleCallback(req.query.code);
    res.redirect("/?connected=google");
  } catch (e) {
    res.status(500).send("Google connection failed: " + e.message);
  }
});
router.post("/google/disconnect", requireAuth, async (req, res) => {
  await google.disconnect();
  res.json({ ok: true });
});

/* ---------------- Xero ---------------- */
router.get("/xero/login", requireAuth, async (req, res) => {
  try {
    res.redirect(await xero.getAuthUrl());
  } catch (e) {
    res.status(500).send("Could not start Xero sign-in: " + e.message);
  }
});
router.get("/xero/callback", async (req, res) => {
  try {
    await xero.handleCallback(`${process.env.APP_URL}${req.originalUrl}`);
    res.redirect("/?connected=xero");
  } catch (e) {
    res.status(500).send("Xero connection failed: " + e.message);
  }
});
router.post("/xero/disconnect", requireAuth, async (req, res) => {
  await xero.disconnect();
  res.json({ ok: true });
});
router.post("/xero/push-earnings", requireAuth, async (req, res) => {
  try {
    const { start, end } = req.body || {};
    if (!start || !end) return res.status(400).json({ error: "start and end (YYYY-MM-DD) are required" });

    const settings = await pool.query("SELECT tax_percent FROM settings WHERE id=1");
    const taxPercent = Number(settings.rows[0].tax_percent);
    const events = await pool.query("SELECT * FROM events WHERE is_shift = true");
    const rates = await pool.query("SELECT id, amount FROM rates");
    const rateMap = {}; rates.rows.forEach(r => rateMap[r.id] = Number(r.amount));

    let totalHours = 0, totalGross = 0;
    events.rows.forEach(ev => {
      const evForRecur = { date: ev.date instanceof Date ? ev.date.toISOString().slice(0, 10) : ev.date, recurrence: ev.recurrence };
      occurrencesInRange(evForRecur, start, end).forEach(() => {
        let hrs = 0;
        if (!ev.all_day && ev.start_time && ev.end_time) {
          const [sh, sm] = ev.start_time.split(":").map(Number);
          const [eh, em] = ev.end_time.split(":").map(Number);
          hrs = (eh + em / 60) - (sh + sm / 60);
          if (hrs < 0) hrs += 24;
          hrs -= (ev.break_minutes || 0) / 60;
        }
        totalHours += Math.max(hrs, 0);
        totalGross += Math.max(hrs, 0) * (rateMap[ev.rate_id] || 0);
      });
    });
    const totalTax = totalGross * (taxPercent / 100);
    const totalNet = totalGross - totalTax;

    const result = await xero.pushEarningsSummary({ start, end, totalHours, totalGross, totalTax, totalNet });
    res.json({ ok: true, totalHours, totalGross, totalTax, totalNet, xero: result });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Failed to push to Xero: " + e.message });
  }
});

/* ---------------- Rostering .ics feed ---------------- */
router.get("/roster", requireAuth, async (req, res) => {
  res.json(await roster.getFeedUrl());
});
router.post("/roster", requireAuth, async (req, res) => {
  const { icsUrl } = req.body || {};
  await roster.setFeedUrl(icsUrl);
  const result = await roster.pollNow();
  res.json({ ok: true, ...result });
});
router.delete("/roster", requireAuth, async (req, res) => {
  await roster.setFeedUrl(null);
  res.json({ ok: true });
});
router.post("/roster/sync-now", requireAuth, async (req, res) => {
  res.json(await roster.pollNow());
});

module.exports = router;

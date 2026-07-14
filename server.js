require("dotenv").config();
const express = require("express");
const cors = require("cors");
const cron = require("node-cron");
const path = require("path");

const { requireAuth } = require("./middleware/auth");

const authRoutes = require("./routes/auth");
const stateRoutes = require("./routes/state");
const ratesRoutes = require("./routes/rates");
const categoriesRoutes = require("./routes/categories");
const eventsRoutes = require("./routes/events");
const logRoutes = require("./routes/log");
const integrationsRoutes = require("./routes/integrations");
const { router: feedRoutes } = require("./routes/feed");

const app = express();
app.use(cors());
app.use(express.json());

// Public routes
app.use("/api/auth", authRoutes);
app.use("/feed", feedRoutes); // secret-keyed .ics subscription feed — see routes/feed.js

// /api/integrations/* mixes auth-required routes (Connect buttons, disconnect,
// roster feed, Xero push) with OAuth *callback* routes that can't carry our
// session token — each route inside routes/integrations.js applies requireAuth
// individually where it's needed, so it's mounted here without a blanket gate.
app.use("/api/integrations", integrationsRoutes);

// Everything else under /api requires a valid session
app.use("/api/state", requireAuth, stateRoutes);
app.use("/api/rates", requireAuth, ratesRoutes);
app.use("/api/categories", requireAuth, categoriesRoutes);
app.use("/api/events", requireAuth, eventsRoutes);
app.use("/api/log", requireAuth, logRoutes);

// Static frontend
app.use(express.static(path.join(__dirname, "public")));
app.get("*", (req, res) => {
  if (req.path.startsWith("/api/") || req.path.startsWith("/feed/")) return res.status(404).json({ error: "Not found" });
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const PORT = process.env.PORT || 3000;
const fs = require("fs");
const pool = require("./db/pool");
const { seedDefaults } = require("./utils/seed");

// Render's free plan has no Shell/SSH access, so `npm run migrate` isn't
// reachable there. Instead, apply the schema automatically on every boot —
// db/schema.sql is entirely IF-NOT-EXISTS/ON-CONFLICT-safe, so running it
// repeatedly is harmless. (npm run migrate still works too, for anyone
// deploying somewhere that does have shell access.)
async function ensureSchema() {
  const sql = fs.readFileSync(path.join(__dirname, "db", "schema.sql"), "utf8");
  await pool.query(sql);
  console.log("[schema] Verified/applied db/schema.sql.");
}

ensureSchema()
  .catch(e => console.error("[schema] Failed to apply schema — check DATABASE_URL is set correctly:", e.message))
  .then(() => seedDefaults())
  .catch(e => console.error("[seed] failed:", e.message))
  .finally(() => {
    app.listen(PORT, () => {
      console.log(`Aether backend listening on port ${PORT}`);
    });
  });

// ---------------- Scheduled jobs ----------------
// Reminders (SMS + due-notification logging): every minute
cron.schedule("* * * * *", () => require("./jobs/reminderChecker").run().catch(e => console.error("[cron:reminders]", e.message)));
// Rostering .ics feed poll: every 15 minutes
cron.schedule("*/15 * * * *", () => require("./jobs/rosterPoller").run().catch(e => console.error("[cron:roster]", e.message)));
// Pull from connected Microsoft/Google calendars: every 15 minutes
cron.schedule("*/15 * * * *", () => require("./jobs/calendarPull").run().catch(e => console.error("[cron:calendarPull]", e.message)));rr

// Inserts sensible defaults on first run (default categories + rates + the
// integrations table rows), so a freshly deployed Aether isn't totally blank.
// Safe to run on every boot — it only inserts when nothing exists yet.
const pool = require("../db/pool");

async function seedDefaults() {
  const cat = await pool.query("SELECT COUNT(*) FROM categories");
  if (Number(cat.rows[0].count) === 0) {
    await pool.query(
      `INSERT INTO categories (name, color) VALUES
       ('Shift', '#C1694F'), ('Appointment', '#6E8AA3'), ('Task', '#8A9A5B'), ('Personal', '#C9A227')`
    );
    console.log("[seed] Inserted default categories.");
  }

  const rates = await pool.query("SELECT COUNT(*) FROM rates");
  if (Number(rates.rows[0].count) === 0) {
    await pool.query(`INSERT INTO rates (name, amount) VALUES ('Standard', 28.00), ('Weekend', 34.00)`);
    console.log("[seed] Inserted default rates.");
  }

  for (const provider of ["microsoft", "google", "xero"]) {
    await pool.query(
      "INSERT INTO integrations (provider, connected) VALUES ($1, false) ON CONFLICT (provider) DO NOTHING",
      [provider]
    );
  }
}

module.exports = { seedDefaults };

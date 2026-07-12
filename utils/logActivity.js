const pool = require("../db/pool");

async function logActivity(message) {
  try {
    await pool.query("INSERT INTO activity_log (message) VALUES ($1)", [message]);
  } catch (e) {
    console.error("[activity_log] failed to write:", e.message);
  }
}

module.exports = { logActivity };

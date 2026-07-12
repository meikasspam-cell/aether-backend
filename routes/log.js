const express = require("express");
const pool = require("../db/pool");
const router = express.Router();

router.get("/", async (req, res) => {
  const r = await pool.query("SELECT id, message, created_at FROM activity_log ORDER BY created_at DESC LIMIT 300");
  res.json(r.rows);
});

router.delete("/", async (req, res) => {
  await pool.query("DELETE FROM activity_log");
  res.json({ ok: true });
});

module.exports = router;

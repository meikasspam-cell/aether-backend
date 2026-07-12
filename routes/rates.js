const express = require("express");
const pool = require("../db/pool");
const router = express.Router();

router.post("/", async (req, res) => {
  const { name, amount } = req.body || {};
  if (!name || isNaN(parseFloat(amount))) return res.status(400).json({ error: "name and amount are required" });
  const r = await pool.query("INSERT INTO rates (name, amount) VALUES ($1,$2) RETURNING id, name, amount", [name, amount]);
  res.json(r.rows[0]);
});

router.put("/:id", async (req, res) => {
  const { name, amount } = req.body || {};
  const r = await pool.query(
    "UPDATE rates SET name=COALESCE($1,name), amount=COALESCE($2,amount) WHERE id=$3 RETURNING id, name, amount",
    [name, amount, req.params.id]
  );
  if (!r.rows[0]) return res.status(404).json({ error: "Not found" });
  res.json(r.rows[0]);
});

router.delete("/:id", async (req, res) => {
  await pool.query("DELETE FROM rates WHERE id=$1", [req.params.id]);
  res.json({ ok: true });
});

module.exports = router;

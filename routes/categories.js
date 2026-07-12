const express = require("express");
const pool = require("../db/pool");
const router = express.Router();

router.post("/", async (req, res) => {
  const { name, color } = req.body || {};
  if (!name || !color) return res.status(400).json({ error: "name and color are required" });
  const r = await pool.query("INSERT INTO categories (name, color) VALUES ($1,$2) RETURNING id, name, color", [name, color]);
  res.json(r.rows[0]);
});

router.put("/:id", async (req, res) => {
  const { name, color } = req.body || {};
  const r = await pool.query(
    "UPDATE categories SET name=COALESCE($1,name), color=COALESCE($2,color) WHERE id=$3 RETURNING id, name, color",
    [name, color, req.params.id]
  );
  if (!r.rows[0]) return res.status(404).json({ error: "Not found" });
  res.json(r.rows[0]);
});

router.delete("/:id", async (req, res) => {
  await pool.query("DELETE FROM categories WHERE id=$1", [req.params.id]);
  res.json({ ok: true });
});

module.exports = router;

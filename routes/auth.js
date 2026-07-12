const express = require("express");
const jwt = require("jsonwebtoken");
const router = express.Router();

router.post("/login", (req, res) => {
  const { password } = req.body || {};
  if (!process.env.ADMIN_PASSWORD) {
    return res.status(500).json({ error: "Server misconfigured: ADMIN_PASSWORD is not set." });
  }
  if (password !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Incorrect password" });
  }
  const token = jwt.sign({ sub: "admin" }, process.env.JWT_SECRET, { expiresIn: "30d" });
  res.json({ token });
});

module.exports = router;

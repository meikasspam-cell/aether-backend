const jwt = require("jsonwebtoken");

// Aether is single-tenant (one business, one admin password) so auth is
// intentionally simple: a JWT proves you knew ADMIN_PASSWORD at login time.
// Accepts the token either as a normal Authorization header (fetch/XHR calls)
// or as a ?token= query param (needed for plain-navigation routes like the
// OAuth "Connect" redirects, which can't attach custom headers).
function getToken(req) {
  const header = req.headers.authorization;
  if (header && header.startsWith("Bearer ")) return header.slice(7);
  if (req.query && req.query.token) return req.query.token;
  return null;
}

function requireAuth(req, res, next) {
  const token = getToken(req);
  if (!token) return res.status(401).json({ error: "Missing auth token" });
  try {
    req.auth = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch (e) {
    return res.status(401).json({ error: "Invalid or expired session — please log in again" });
  }
}

module.exports = { requireAuth, getToken };

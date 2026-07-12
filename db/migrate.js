// One-off migration runner: applies db/schema.sql to DATABASE_URL.
// Usage: npm run migrate
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const pool = require("./pool");

async function main() {
  const sql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  console.log("Applying schema.sql ...");
  await pool.query(sql);
  console.log("Done. Tables are ready.");
  await pool.end();
}

main().catch(err => {
  console.error("Migration failed:", err);
  process.exit(1);
});

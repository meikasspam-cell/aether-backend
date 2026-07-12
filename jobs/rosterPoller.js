const roster = require("../integrations/roster");

async function run() {
  try {
    await roster.pollNow();
  } catch (e) {
    console.error("[rosterPoller]", e.message);
  }
}

module.exports = { run };

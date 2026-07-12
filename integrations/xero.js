// Xero accounting integration (used since Hnry has no public developer API).
// Pushes a period's earnings as a Manual Journal. Account codes are guesses
// at common defaults (477 Wages, 090 Business Bank Account) — check
// README-DEPLOY.md, you will almost certainly need to change these to match
// your own chart of accounts in XERO_WAGES_ACCOUNT_CODE / XERO_BANK_ACCOUNT_CODE.
const { XeroClient } = require("xero-node");
const pool = require("../db/pool");
const { encrypt, decrypt } = require("../db/crypto");
const { logActivity } = require("../utils/logActivity");

const SCOPES = "openid profile email accounting.transactions accounting.contacts offline_access";

function redirectUri() {
  return `${process.env.APP_URL}/api/integrations/xero/callback`;
}

function buildXero() {
  return new XeroClient({
    clientId: process.env.XERO_CLIENT_ID,
    clientSecret: process.env.XERO_CLIENT_SECRET,
    redirectUris: [redirectUri()],
    scopes: SCOPES.split(" ")
  });
}

async function getAuthUrl() {
  const xero = buildXero();
  await xero.initialize();
  return xero.buildConsentUrl();
}

async function handleCallback(callbackUrl) {
  const xero = buildXero();
  await xero.initialize();
  const tokenSet = await xero.apiCallback(callbackUrl);
  await xero.updateTenants(false);
  const tenant = xero.tenants[0];
  if (!tenant) throw new Error("No Xero organisation authorised — approve access to at least one org.");

  await pool.query(
    `INSERT INTO integrations (provider, connected, account_label, extra)
     VALUES ('xero', true, $1, $2)
     ON CONFLICT (provider) DO UPDATE SET connected=true, account_label=$1, extra=$2`,
    [tenant.tenantName, { tokenSetEnc: encrypt(JSON.stringify(tokenSet)), tenantId: tenant.tenantId }]
  );
  await logActivity(`Connected Xero organisation "${tenant.tenantName}".`);
  return tenant.tenantName;
}

async function getClient() {
  const r = await pool.query("SELECT extra FROM integrations WHERE provider='xero' AND connected=true");
  if (!r.rows[0]) throw new Error("Xero not connected");
  const extra = r.rows[0].extra;
  const xero = buildXero();
  await xero.initialize();
  const tokenSet = JSON.parse(decrypt(extra.tokenSetEnc));
  await xero.setTokenSet(tokenSet);
  if (xero.readTokenSet().expired()) {
    const refreshed = await xero.refreshToken();
    await pool.query(
      "UPDATE integrations SET extra = jsonb_set(extra, '{tokenSetEnc}', to_jsonb($1::text)) WHERE provider='xero'",
      [encrypt(JSON.stringify(refreshed))]
    );
  }
  return { xero, tenantId: extra.tenantId };
}

async function isConnected() {
  const r = await pool.query("SELECT connected FROM integrations WHERE provider='xero'");
  return !!(r.rows[0] && r.rows[0].connected);
}

async function disconnect() {
  await pool.query("UPDATE integrations SET connected=false, extra='{}' WHERE provider='xero'");
  await logActivity("Disconnected Xero.");
}

async function pushEarningsSummary({ start, end, totalHours, totalGross, totalTax, totalNet }) {
  const { xero, tenantId } = await getClient();
  const wagesCode = process.env.XERO_WAGES_ACCOUNT_CODE || "477";
  const bankCode = process.env.XERO_BANK_ACCOUNT_CODE || "090";

  const manualJournal = {
    narration: `Aether earnings ${start} to ${end} (${totalHours.toFixed(2)} hrs)`,
    date: end,
    journalLines: [
      { lineAmount: Number(totalGross.toFixed(2)), accountCode: wagesCode, description: `Gross earnings ${start} – ${end}` },
      { lineAmount: -Number(totalGross.toFixed(2)), accountCode: bankCode, description: `Offset — verify against actual bank deposit` }
    ]
  };

  const res = await xero.accountingApi.createManualJournals(tenantId, { manualJournals: [manualJournal] });
  await logActivity(`Pushed earnings summary to Xero for ${start} to ${end}: $${totalGross.toFixed(2)} gross, $${totalNet.toFixed(2)} net.`);
  return res.body;
}

module.exports = { getAuthUrl, handleCallback, isConnected, disconnect, pushEarningsSummary };

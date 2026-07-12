// Microsoft Teams / Outlook calendar integration via Microsoft Graph.
// Teams itself doesn't have a separate "calendar" — it shows whatever is in
// the signed-in user's Outlook calendar, so syncing to Outlook via Graph is
// exactly what makes shifts/events show up inside Teams too.
const msal = require("@azure/msal-node");
const axios = require("axios");
const pool = require("../db/pool");
const { encrypt, decrypt } = require("../db/crypto");
const { logActivity } = require("../utils/logActivity");

const SCOPES = ["User.Read", "Calendars.ReadWrite"];
const GRAPH = "https://graph.microsoft.com/v1.0";

function redirectUri() {
  return `${process.env.APP_URL}/api/integrations/microsoft/callback`;
}

function buildCca() {
  return new msal.ConfidentialClientApplication({
    auth: {
      clientId: process.env.MS_CLIENT_ID,
      authority: `https://login.microsoftonline.com/${process.env.MS_TENANT_ID || "common"}`,
      clientSecret: process.env.MS_CLIENT_SECRET
    }
  });
}

async function loadCacheInto(cca) {
  const r = await pool.query("SELECT extra FROM integrations WHERE provider='microsoft'");
  const extra = r.rows[0] && r.rows[0].extra ? r.rows[0].extra : {};
  if (extra.msalCacheEnc) {
    try { cca.getTokenCache().deserialize(decrypt(extra.msalCacheEnc)); } catch (e) { console.error("[microsoft] cache deserialize failed", e.message); }
  }
  return extra;
}

async function persistCache(cca, extraPatch) {
  const serialized = cca.getTokenCache().serialize();
  const r = await pool.query("SELECT extra FROM integrations WHERE provider='microsoft'");
  const extra = (r.rows[0] && r.rows[0].extra) || {};
  const newExtra = Object.assign({}, extra, extraPatch, { msalCacheEnc: encrypt(serialized) });
  await pool.query(
    `INSERT INTO integrations (provider, connected, account_label, extra)
     VALUES ('microsoft', true, $1, $2)
     ON CONFLICT (provider) DO UPDATE SET connected=true, account_label=COALESCE($1, integrations.account_label), extra=$2`,
    [newExtra.accountLabel || null, newExtra]
  );
}

function getAuthUrl(state) {
  const cca = buildCca();
  return cca.getAuthCodeUrl({
    scopes: SCOPES,
    redirectUri: redirectUri(),
    state
  });
}

async function handleCallback(code) {
  const cca = buildCca();
  const result = await cca.acquireTokenByCode({
    code,
    scopes: SCOPES,
    redirectUri: redirectUri()
  });
  await persistCache(cca, { accountLabel: result.account.username, account: result.account });
  await logActivity(`Connected Microsoft account (${result.account.username}) — Outlook/Teams calendar sync enabled.`);
  return result.account.username;
}

async function getAccessToken() {
  const cca = buildCca();
  const extra = await loadCacheInto(cca);
  if (!extra.account) throw new Error("Microsoft not connected");
  const result = await cca.acquireTokenSilent({ account: extra.account, scopes: SCOPES });
  await persistCache(cca, {});
  return result.accessToken;
}

async function isConnected() {
  const r = await pool.query("SELECT connected FROM integrations WHERE provider='microsoft'");
  return !!(r.rows[0] && r.rows[0].connected);
}

async function disconnect() {
  await pool.query("UPDATE integrations SET connected=false, extra='{}' WHERE provider='microsoft'");
  await logActivity("Disconnected Microsoft Teams/Outlook.");
}

function toGraphEvent(ev, categoryName) {
  const tz = "UTC"; // stored as floating local time, treated as UTC for simplicity — see README limitations
  const body = {
    subject: ev.title,
    body: { contentType: "text", content: ev.notes || "" },
    categories: categoryName ? [categoryName] : []
  };
  if (ev.allDay) {
    body.isAllDay = true;
    body.start = { dateTime: `${ev.date}T00:00:00`, timeZone: tz };
    body.end = { dateTime: `${ev.date}T23:59:00`, timeZone: tz };
  } else {
    body.start = { dateTime: `${ev.date}T${ev.startTime}:00`, timeZone: tz };
    body.end = { dateTime: `${ev.date}T${ev.endTime}:00`, timeZone: tz };
  }
  return body;
}

// Create or update the linked Outlook event for an Aether event. Returns the Graph event id.
async function pushEvent(ev, categoryName, existingExternalId) {
  const token = await getAccessToken();
  const headers = { Authorization: `Bearer ${token}` };
  const body = toGraphEvent(ev, categoryName);
  if (existingExternalId) {
    await axios.patch(`${GRAPH}/me/events/${existingExternalId}`, body, { headers });
    return existingExternalId;
  }
  const res = await axios.post(`${GRAPH}/me/events`, body, { headers });
  return res.data.id;
}

async function deleteEvent(externalId) {
  if (!externalId) return;
  const token = await getAccessToken();
  try {
    await axios.delete(`${GRAPH}/me/events/${externalId}`, { headers: { Authorization: `Bearer ${token}` } });
  } catch (e) {
    if (!e.response || e.response.status !== 404) throw e;
  }
}

// Pull events changed within a rolling window, for the periodic sync job.
async function pullEvents(startISO, endISO) {
  const token = await getAccessToken();
  const res = await axios.get(`${GRAPH}/me/calendarview`, {
    headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.timezone="UTC"' },
    params: { startDateTime: startISO, endDateTime: endISO, $top: 250 }
  });
  return (res.data.value || []).map(e => ({
    externalId: e.id,
    title: e.subject || "(untitled)",
    notes: (e.bodyPreview || "").slice(0, 2000),
    allDay: !!e.isAllDay,
    date: (e.start.dateTime || "").slice(0, 10),
    startTime: e.isAllDay ? "" : (e.start.dateTime || "").slice(11, 16),
    endTime: e.isAllDay ? "" : (e.end.dateTime || "").slice(11, 16)
  }));
}

module.exports = { getAuthUrl, handleCallback, isConnected, disconnect, pushEvent, deleteEvent, pullEvents };

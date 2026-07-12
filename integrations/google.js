// Google Calendar integration via googleapis OAuth2.
const { google } = require("googleapis");
const pool = require("../db/pool");
const { encrypt, decrypt } = require("../db/crypto");
const { logActivity } = require("../utils/logActivity");

const SCOPES = ["https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/userinfo.email"];

function redirectUri() {
  return `${process.env.APP_URL}/api/integrations/google/callback`;
}

function buildClient() {
  return new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, redirectUri());
}

function getAuthUrl(state) {
  const client = buildClient();
  return client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent", // ensures we actually get a refresh_token back
    scope: SCOPES,
    state
  });
}

async function handleCallback(code) {
  const client = buildClient();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);
  const oauth2 = google.oauth2({ auth: client, version: "v2" });
  const { data } = await oauth2.userinfo.get();

  await pool.query(
    `INSERT INTO integrations (provider, connected, account_label, refresh_token, access_token, expires_at)
     VALUES ('google', true, $1, $2, $3, to_timestamp($4/1000.0))
     ON CONFLICT (provider) DO UPDATE SET connected=true, account_label=$1, refresh_token=COALESCE($2, integrations.refresh_token), access_token=$3, expires_at=to_timestamp($4/1000.0)`,
    [data.email, encrypt(tokens.refresh_token), encrypt(tokens.access_token), tokens.expiry_date || Date.now() + 3600000]
  );
  await logActivity(`Connected Google account (${data.email}) — Google Calendar sync enabled.`);
  return data.email;
}

async function getClient() {
  const r = await pool.query("SELECT refresh_token, access_token, expires_at FROM integrations WHERE provider='google' AND connected=true");
  if (!r.rows[0]) throw new Error("Google not connected");
  const client = buildClient();
  client.setCredentials({
    refresh_token: decrypt(r.rows[0].refresh_token),
    access_token: decrypt(r.rows[0].access_token),
    expiry_date: new Date(r.rows[0].expires_at).getTime()
  });
  client.on("tokens", async (tokens) => {
    if (tokens.access_token) {
      await pool.query(
        "UPDATE integrations SET access_token=$1, expires_at=to_timestamp($2/1000.0) WHERE provider='google'",
        [encrypt(tokens.access_token), tokens.expiry_date || Date.now() + 3600000]
      );
    }
  });
  return client;
}

async function isConnected() {
  const r = await pool.query("SELECT connected FROM integrations WHERE provider='google'");
  return !!(r.rows[0] && r.rows[0].connected);
}

async function disconnect() {
  await pool.query("UPDATE integrations SET connected=false, refresh_token=NULL, access_token=NULL WHERE provider='google'");
  await logActivity("Disconnected Google Calendar.");
}

function toGoogleEvent(ev) {
  const body = { summary: ev.title, description: ev.notes || "" };
  if (ev.allDay) {
    body.start = { date: ev.date };
    body.end = { date: ev.date };
  } else {
    body.start = { dateTime: `${ev.date}T${ev.startTime}:00`, timeZone: "UTC" };
    body.end = { dateTime: `${ev.date}T${ev.endTime}:00`, timeZone: "UTC" };
  }
  return body;
}

async function pushEvent(ev, existingExternalId) {
  const client = await getClient();
  const calendar = google.calendar({ version: "v3", auth: client });
  const body = toGoogleEvent(ev);
  if (existingExternalId) {
    const res = await calendar.events.update({ calendarId: "primary", eventId: existingExternalId, requestBody: body });
    return res.data.id;
  }
  const res = await calendar.events.insert({ calendarId: "primary", requestBody: body });
  return res.data.id;
}

async function deleteEvent(externalId) {
  if (!externalId) return;
  const client = await getClient();
  const calendar = google.calendar({ version: "v3", auth: client });
  try {
    await calendar.events.delete({ calendarId: "primary", eventId: externalId });
  } catch (e) {
    if (!e.response || e.response.status !== 410 && e.response.status !== 404) throw e;
  }
}

async function pullEvents(startISO, endISO) {
  const client = await getClient();
  const calendar = google.calendar({ version: "v3", auth: client });
  const res = await calendar.events.list({
    calendarId: "primary", timeMin: startISO, timeMax: endISO, singleEvents: true, maxResults: 250
  });
  return (res.data.items || []).map(e => {
    const allDay = !!(e.start && e.start.date);
    return {
      externalId: e.id,
      title: e.summary || "(untitled)",
      notes: (e.description || "").slice(0, 2000),
      allDay,
      date: allDay ? e.start.date : (e.start.dateTime || "").slice(0, 10),
      startTime: allDay ? "" : (e.start.dateTime || "").slice(11, 16),
      endTime: allDay ? "" : (e.end.dateTime || "").slice(11, 16)
    };
  });
}

module.exports = { getAuthUrl, handleCallback, isConnected, disconnect, pushEvent, deleteEvent, pullEvents };

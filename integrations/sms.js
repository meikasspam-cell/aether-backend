// Twilio SMS sending. Credentials live only in server environment variables —
// never sent to or stored by the browser.
const { logActivity } = require("../utils/logActivity");

function isConfigured() {
  return !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER);
}

async function sendSms(to, body) {
  if (!isConfigured()) {
    await logActivity(`SMS not sent (Twilio not configured on the server) — would have said: "${body}"`);
    return { sent: false, reason: "not_configured" };
  }
  if (!to) {
    await logActivity(`SMS not sent — no destination number set in Settings.`);
    return { sent: false, reason: "no_recipient" };
  }
  const twilio = require("twilio")(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
  try {
    await twilio.messages.create({ to, from: process.env.TWILIO_FROM_NUMBER, body });
    await logActivity(`SMS sent to ${to}: "${body}"`);
    return { sent: true };
  } catch (e) {
    await logActivity(`SMS send failed to ${to}: ${e.message}`);
    return { sent: false, reason: e.message };
  }
}

module.exports = { sendSms, isConfigured };

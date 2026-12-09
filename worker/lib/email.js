// Sends notifications to the business (ESTIMATE_TO can list several addresses).
// Uses Resend's HTTP API. If Peak already uses another email service, swap it in here.
import { env } from "../db.js";

function escapeHtml(s = "") {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

async function sendToBusiness({ subject, heading, rows, replyTo }) {
  if (!env.RESEND_API_KEY) {
    console.log(`RESEND_API_KEY not set, skipping email: ${subject}`);
    return;
  }

  const to = env.ESTIMATE_TO.split(",").map((s) => s.trim()).filter(Boolean);
  const table = rows
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0"><b>${k}</b></td><td>${escapeHtml(v || "—")}</td></tr>`)
    .join("");

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.ESTIMATE_FROM,
      to,
      reply_to: replyTo || undefined,
      subject,
      html: `<h2>${escapeHtml(heading)}</h2><table>${table}</table>`,
    }),
  });

  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
}

export function sendEstimateEmail(est) {
  return sendToBusiness({
    subject: `New estimate request #${est.id}: ${est.service} — ${est.name}`,
    heading: "New estimate request",
    replyTo: est.email,
    rows: [
      ["Name", est.name],
      ["Phone", est.phone],
      ["Email", est.email],
      ["Address", est.address],
      ["Service", est.service],
      ["Details", est.message],
    ],
  });
}

export function sendBookingEmail(appt) {
  return sendToBusiness({
    subject: `New booking #${appt.id}: ${appt.date} ${appt.start_time}–${appt.end_time} — ${appt.name}`,
    heading: "New online booking",
    replyTo: appt.email,
    rows: [
      ["When", `${appt.date}, ${appt.start_time}–${appt.end_time} (arrival window)`],
      ["Name", appt.name],
      ["Phone", appt.phone],
      ["Email", appt.email],
      ["Address", appt.address],
      ["Service", appt.service],
      ["Notes", appt.notes],
    ],
  });
}

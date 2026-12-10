// Email notifications through Resend's HTTP API.
// - Business emails go to ESTIMATE_TO (comma-separated list).
// - Customer emails go to the address they entered (only if they gave one).
// If RESEND_API_KEY isn't set, emails are skipped and logged instead.
import { env } from "../db.js";

function escapeHtml(s = "") {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// "2026-12-14", "10:00", "12:00" -> "Monday, December 14, 10:00 AM – 12:00 PM"
export function formatWhen(date, start, end) {
  const [y, m, d] = date.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    timeZone: "UTC", weekday: "long", month: "long", day: "numeric",
  });
  const t = (hhmm) => {
    const [h, min] = hhmm.split(":").map(Number);
    return `${((h + 11) % 12) + 1}:${String(min).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
  };
  return end ? `${day}, ${t(start)} – ${t(end)}` : `${day}, ${t(start)}`;
}

// Branded wrapper for every email: logo, red accent line, white card, footer.
// Email apps ignore most CSS, so this uses tables and inline styles on purpose.
function layout(innerHtml) {
  const site = env.SITE_URL || "https://cardonaplumbingco.com";
  const name = escapeHtml(env.BUSINESS_NAME || "Cardona Plumbing LLC");
  const phone = env.BUSINESS_PHONE || "719-433-9666";
  const tel = "+1" + phone.replace(/\D/g, "");
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f5f7fa;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f7fa;padding:24px 12px;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:10px;border-top:4px solid #c8202f;font-family:Arial,Helvetica,sans-serif;color:#1b2433;font-size:16px;line-height:1.55;">
      <tr><td align="center" style="padding:24px 24px 8px;">
        <a href="${site}"><img src="${site}/email-logo.jpg" width="220" alt="${name}" style="display:block;width:220px;max-width:100%;height:auto;border:0;"></a>
      </td></tr>
      <tr><td style="padding:8px 28px 24px;">${innerHtml}</td></tr>
      <tr><td style="padding:16px 28px;background:#0b1f47;border-radius:0 0 10px 10px;color:#dfe6f0;font-size:13px;text-align:center;">
        <b style="color:#ffffff;">${name}</b> &middot; Locally Owned &amp; Operated<br>
        <a href="tel:${tel}" style="color:#ffffff;">${escapeHtml(phone)}</a> &middot;
        <a href="${site}" style="color:#ffffff;">${site.replace(/^https?:\/\//, "")}</a>
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;
}

async function send({ to, subject, html, replyTo }) {
  html = layout(html);
  if (!env.RESEND_API_KEY) {
    console.log(`RESEND_API_KEY not set, skipping email: ${subject}`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.ESTIMATE_FROM, to, reply_to: replyTo || undefined, subject, html }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
}

function businessAddresses() {
  return env.ESTIMATE_TO.split(",").map((s) => s.trim()).filter(Boolean);
}

function table(rows) {
  return `<table>${rows
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0"><b>${k}</b></td><td>${escapeHtml(v || "—")}</td></tr>`)
    .join("")}</table>`;
}

// ---------- To the business ----------

export function sendEstimateEmail(est) {
  return send({
    to: businessAddresses(),
    replyTo: est.email,
    subject: `New estimate request #${est.id}: ${est.service} — ${est.name}`,
    html: `<h2>New estimate request</h2>${table([
      ["Name", est.name],
      ["Phone", est.phone],
      ["Email", est.email],
      ["Address", est.address],
      ["Service", est.service],
      ["Details", est.message],
      ["Photos", est.photoCount ? `${est.photoCount} attached (see Admin → Estimate requests)` : "None"],
    ])}`,
  });
}

export function sendBookingEmail(appt) {
  return send({
    to: businessAddresses(),
    replyTo: appt.email,
    subject: `Booking request #${appt.id} needs confirming: ${appt.date} ${appt.start_time} — ${appt.name}`,
    html: `<h2>New booking request (pending)</h2>
      <p>Confirm it or suggest other times in the admin dashboard.</p>
      ${table([
        ["When", formatWhen(appt.date, appt.start_time, appt.end_time)],
        ["Name", appt.name],
        ["Phone", appt.phone],
        ["Email", appt.email],
        ["Address", appt.address],
        ["Service", appt.service],
        ["Notes", appt.notes],
      ])}`,
  });
}

export function sendRescheduledEmail(appt) {
  return send({
    to: businessAddresses(),
    replyTo: appt.email,
    subject: `Booking #${appt.id} confirmed for a new time: ${appt.date} ${appt.start_time} — ${appt.name}`,
    html: `<h2>Customer picked a new time</h2>
      <p>The booking is now confirmed.</p>
      ${table([
        ["When", formatWhen(appt.date, appt.start_time, appt.end_time)],
        ["Name", appt.name],
        ["Phone", appt.phone],
        ["Address", appt.address],
        ["Service", appt.service],
      ])}`,
  });
}

// ---------- To the customer ----------

export function sendCustomerConfirmed(appt, businessName, businessPhone) {
  if (!appt.email) return;
  return send({
    to: [appt.email],
    replyTo: businessAddresses()[0],
    subject: `Your appointment with ${businessName} is confirmed`,
    html: `<p>Hi ${escapeHtml(appt.name.split(" ")[0])},</p>
      <p>Your ${escapeHtml(appt.service.toLowerCase())} appointment is confirmed for
      <b>${escapeHtml(formatWhen(appt.date, appt.start_time, appt.end_time))}</b> (arrival window).</p>
      <p>Need to change it? Call or text ${escapeHtml(businessPhone)}.</p>
      <p>— ${escapeHtml(businessName)}</p>`,
  });
}

export function sendCustomerRescheduled(appt, businessName, businessPhone) {
  if (!appt.email) return;
  return send({
    to: [appt.email],
    replyTo: businessAddresses()[0],
    subject: `Your appointment with ${businessName} has a new time`,
    html: `<p>Hi ${escapeHtml(appt.name.split(" ")[0])},</p>
      <p>Your ${escapeHtml(appt.service.toLowerCase())} appointment has been moved to
      <b>${escapeHtml(formatWhen(appt.date, appt.start_time, appt.end_time))}</b> (arrival window).</p>
      <p>If that doesn't work for you, call or text ${escapeHtml(businessPhone)} and we'll find another time.</p>
      <p>— ${escapeHtml(businessName)}</p>`,
  });
}

export function sendCustomerOptions(appt, link, options, businessName, businessPhone) {
  if (!appt.email) return;
  const list = options
    .map((o) => `<li>${escapeHtml(formatWhen(o.date, o.start_time, o.end_time))}</li>`)
    .join("");
  return send({
    to: [appt.email],
    replyTo: businessAddresses()[0],
    subject: `${businessName}: please pick a new time for your appointment`,
    html: `<p>Hi ${escapeHtml(appt.name.split(" ")[0])},</p>
      <p>Thanks for booking with us. The time you picked doesn't work on our end, but these do:</p>
      <ul>${list}</ul>
      <p style="margin:20px 0;"><a href="${escapeHtml(link)}" style="background:#c8202f;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:8px;display:inline-block;">Pick a new time</a></p>
      <p>Tap the button and choose the one that works for you, and you're confirmed.</p>
      <p>None of them work? Call or text ${escapeHtml(businessPhone)}.</p>
      <p>— ${escapeHtml(businessName)}</p>`,
  });
}

// ---------- Quotes ----------

function dollars(cents) {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function sendQuoteToCustomer(q, link, businessName, businessPhone) {
  if (!q.email) return;
  return send({
    to: [q.email],
    replyTo: businessAddresses()[0],
    subject: `Your quote from ${businessName}${q.title ? `: ${q.title}` : ""}`,
    html: `<p>Hi ${escapeHtml(q.name.split(" ")[0])},</p>
      <p>Thanks for the opportunity. Here's your quote${q.title ? ` for <b>${escapeHtml(q.title.toLowerCase())}</b>` : ""}:</p>
      <p style="font-size:18px"><b>Total: ${dollars(q.total_cents)}</b>${
        q.deposit_required ? `<br>50% deposit to schedule: ${dollars(Math.round(q.total_cents / 2))}` : ""
      }</p>
      <p style="margin:20px 0;"><a href="${escapeHtml(link)}" style="background:#c8202f;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:8px;display:inline-block;">View &amp; approve your quote</a></p>
      <p>Questions? Call or text ${escapeHtml(businessPhone)}.</p>
      <p>— ${escapeHtml(businessName)}</p>`,
  });
}

export function sendQuoteResponseToBusiness(q, response) {
  const approved = response === "approved";
  return send({
    to: businessAddresses(),
    replyTo: q.email,
    subject: `Quote #${q.id} ${approved ? "APPROVED" : "declined"}: ${q.name}${q.title ? ` (${q.title})` : ""}`,
    html: `<h2>Quote #${q.id} was ${approved ? "approved" : "declined"}</h2>
      ${approved ? `<p>${q.deposit_required ? "Collect the 50% deposit and get it on the schedule." : "No deposit needed. Get it on the schedule."}</p>` : ""}
      ${table([
        ["Customer", q.name],
        ["Phone", q.phone],
        ["Email", q.email],
        ["Address", q.address],
        ["Job", q.title],
        ["Total", dollars(q.total_cents)],
        ["Deposit", q.deposit_required ? `${dollars(Math.round(q.total_cents / 2))} (50%)` : "Not required"],
        approved ? ["Approved by", q.approved_name] : ["Reason", q.decline_reason],
      ])}`,
  });
}

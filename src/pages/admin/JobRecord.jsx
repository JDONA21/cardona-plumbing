// Shown on completed appointments: what was done, what it cost, warranty, and payment.
// This is what the Warranty tab searches.
import { useState } from "react";
import { formatMoney, dollarsToCents, centsToInput } from "../../lib/money.js";
import { formatDate } from "../../lib/format.js";
import { PAYMENT_LABELS } from "../../lib/payment.js";

// Warranty shortcuts, counted from the job date
const PRESETS = [
  { label: "30 days", days: 30 },
  { label: "90 days", days: 90 },
  { label: "6 months", months: 6 },
  { label: "1 year", months: 12 },
  { label: "2 years", months: 24 },
];

function addToDate(ymd, { days = 0, months = 0 }) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + months, d + days)).toISOString().slice(0, 10);
}

export default function JobRecord({ appt, onSaved }) {
  const [work, setWork] = useState(appt.work_summary || "");
  const [total, setTotal] = useState(centsToInput(appt.job_total_cents));
  const [warranty, setWarranty] = useState(appt.warranty_until || "");
  const [payment, setPayment] = useState(appt.payment_status || "unpaid");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    const cents = total.trim() ? dollarsToCents(total) : null;
    if (Number.isNaN(cents)) return setError("Check the amount charged.");
    setBusy(true);
    setError("");
    setMsg("");
    const res = await fetch(`/api/admin/appointments/${appt.id}/job`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ work_summary: work, job_total_cents: cents, warranty_until: warranty, payment_status: payment }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error || "Couldn't save.");
    setMsg("Saved ✓");
    onSaved?.(data);
  }

  return (
    <div className="job-record">
      <p className="job-record-title"><b>Job record</b> <span className="small">(kept for warranty lookups)</span></p>
      <label className="field">
        <span>Work done</span>
        <textarea rows="2" value={work} onChange={(e) => setWork(e.target.value)} placeholder="e.g. Replaced 50 gal gas water heater, new shutoff valve" />
      </label>
      <div className="job-record-grid">
        <label className="field">
          <span>Amount charged</span>
          <div className="money-input"><span>$</span><input inputMode="decimal" placeholder="0.00" value={total} onChange={(e) => setTotal(e.target.value)} /></div>
        </label>
        <label className="field">
          <span>Payment</span>
          <select value={payment} onChange={(e) => setPayment(e.target.value)}>
            {Object.entries(PAYMENT_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Warranty until</span>
          <input type="date" value={warranty} onChange={(e) => setWarranty(e.target.value)} />
        </label>
      </div>
      <div className="warranty-presets">
        {PRESETS.map((p) => (
          <button key={p.label} type="button" className="btn-small" onClick={() => setWarranty(addToDate(appt.date, p))}>{p.label}</button>
        ))}
        <button type="button" className="btn-small" onClick={() => setWarranty("")}>No warranty</button>
        <span className="small">
          {warranty ? `Covered through ${formatDate(warranty).long}` : "No warranty set"}
          {total && !Number.isNaN(dollarsToCents(total)) ? ` · ${formatMoney(dollarsToCents(total))}` : ""}
        </span>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="hero-actions">
        <button className="btn btn-navy" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save job record"}</button>
        {msg && <span className="ok">{msg}</span>}
      </div>
    </div>
  );
}

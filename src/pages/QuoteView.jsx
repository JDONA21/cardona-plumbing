// What the customer sees when they open their quote link. Printable, with Approve / Decline.
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { business } from "../config.js";
import { formatMoney } from "../lib/money.js";
import QuoteDocument, { formatDay } from "../components/QuoteDocument.jsx";

export default function QuoteView() {
  const { token } = useParams();
  const [q, setQ] = useState(null);
  const [error, setError] = useState("");
  const [mode, setMode] = useState(null); // "approve" | "decline"
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    fetch(`/api/quotes/${token}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || "Something went wrong.");
        setQ(body);
      })
      .catch((e) => setError(e.message));
  }, [token]);

  async function respond(action) {
    setBusy(true);
    setFormError("");
    const res = await fetch(`/api/quotes/${token}/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action === "approve" ? { name } : { reason }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setFormError(body.error || "Something went wrong.");
    setQ(body);
    setMode(null);
  }

  const callUs = <a href={business.phoneHref}>{business.phone}</a>;

  if (error) {
    return (
      <section className="section container narrow">
        <h1>Quote not found</h1>
        <p>{error} Please call or text {callUs}.</p>
      </section>
    );
  }
  if (!q) return <section className="section container narrow"><p>Loading…</p></section>;

  return (
    <section className="section container quote-page">
      <QuoteDocument q={q}>
        {q.status === "approved" && (
          <p className="notice">Approved by {q.approved_name} on {formatDay(q.responded_at)}. Thank you! We'll be in touch to {q.deposit_required ? "collect the deposit and " : ""}schedule the work.</p>
        )}
        {q.status === "declined" && (
          <p className="notice">You declined this quote on {formatDay(q.responded_at)}. If anything changes, call or text {callUs}.</p>
        )}
      </QuoteDocument>

      {q.status === "sent" && (
        <div className="quote-actions no-print">
          {!mode && (
            <div className="hero-actions">
              <button className="btn btn-red" onClick={() => setMode("approve")}>Approve quote</button>
              <button className="btn-small" onClick={() => setMode("decline")}>Decline</button>
              <button className="btn-small" onClick={() => window.print()}>Print / Save PDF</button>
            </div>
          )}

          {mode === "approve" && (
            <div className="card">
              <h3>Approve this quote</h3>
              <p>
                By typing your name, you approve the work and price above. We'll contact you to
                {q.deposit_required ? ` collect the ${formatMoney(q.deposit_cents)} deposit and` : ""} schedule the job.
              </p>
              <label className="field">
                <span>Your full name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
              </label>
              {formError && <p className="error">{formError}</p>}
              <div className="hero-actions">
                <button className="btn btn-red" disabled={busy} onClick={() => respond("approve")}>{busy ? "Approving…" : "Approve"}</button>
                <button className="btn-small" onClick={() => setMode(null)}>Cancel</button>
              </div>
            </div>
          )}

          {mode === "decline" && (
            <div className="card">
              <h3>Decline this quote</h3>
              <label className="field">
                <span>Anything we should know? (optional)</span>
                <textarea rows="3" value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
              {formError && <p className="error">{formError}</p>}
              <div className="hero-actions">
                <button className="btn btn-navy" disabled={busy} onClick={() => respond("decline")}>{busy ? "Sending…" : "Decline quote"}</button>
                <button className="btn-small" onClick={() => setMode(null)}>Cancel</button>
              </div>
            </div>
          )}

          <p className="small">Questions about this quote? Call or text {callUs}.</p>
        </div>
      )}

      {q.status !== "sent" && (
        <div className="hero-actions no-print">
          <button className="btn-small" onClick={() => window.print()}>Print / Save PDF</button>
        </div>
      )}
    </section>
  );
}

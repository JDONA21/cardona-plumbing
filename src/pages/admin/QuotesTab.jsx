// Admin quote builder: list of quotes + an editor with line items and live totals.
import { useCallback, useEffect, useState } from "react";
import { business } from "../../config.js";
import { formatMoney, dollarsToCents, centsToInput, quoteTotals } from "../../lib/money.js";
import QuoteDocument from "../../components/QuoteDocument.jsx";
import { PAYMENT_LABELS } from "../../lib/payment.js";

const STATUS_LABELS = { draft: "Draft", sent: "Sent", approved: "Approved", declined: "Declined" };

function quoteLink(token) {
  return `${window.location.origin}/quote/${token}`;
}

export default function QuotesTab({ prefill, onPrefillUsed, onScheduleJob }) {
  const [list, setList] = useState([]);
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState(null); // quote object, or {} for new
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/quotes${filter ? `?status=${filter}` : ""}`);
    if (!res.ok) return setError("Couldn't load quotes.");
    setError("");
    setList(await res.json());
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  // "Create quote" from an estimate request opens a new quote with their details filled in
  useEffect(() => {
    if (prefill) {
      setEditing({
        estimate_id: prefill.id,
        name: prefill.name,
        phone: prefill.phone,
        email: prefill.email,
        address: prefill.address,
        title: prefill.service,
        items: [],
      });
      onPrefillUsed?.();
    }
  }, [prefill, onPrefillUsed]);

  async function open(id) {
    const res = await fetch(`/api/admin/quotes/${id}`);
    if (res.ok) setEditing(await res.json());
  }

  if (editing) {
    return (
      <QuoteEditor
        initial={editing}
        onScheduleJob={onScheduleJob}
        onClose={() => {
          setEditing(null);
          load();
        }}
      />
    );
  }

  return (
    <div>
      <div className="admin-filters">
        <button className="btn btn-red" onClick={() => setEditing({ items: [] })}>+ New quote</button>
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All quotes</option>
          {Object.entries(STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>

      {error && <p className="error">{error}</p>}
      {!error && list.length === 0 && (
        <p>No quotes yet. Start one with <b>+ New quote</b>, or use <b>Create quote</b> on an estimate request.</p>
      )}

      <div className="admin-list">
        {list.map((q) => (
          <button key={q.id} className="card quote-row" onClick={() => open(q.id)}>
            <span className={`pill pill-q-${q.status}`}>{STATUS_LABELS[q.status]}</span>
            <span className="quote-row-main">
              <b>#{q.id} · {q.name}</b>
              {q.title && <span className="small"> · {q.title}</span>}
            </span>
            {q.payment_status && q.payment_status !== "unpaid" && (
              <span className={`pill pill-pay-${q.payment_status}`}>{PAYMENT_LABELS[q.payment_status]}</span>
            )}
            <b>{formatMoney(q.total_cents)}</b>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- Editor ----------

function lastTaxPercent() {
  try {
    return localStorage.getItem("lastTaxPercent") ?? "0";
  } catch {
    return "0";
  }
}

const blankLine = () => ({ description: "", qty: "1", price: "", taxable: false });

function toEditorLines(items) {
  return items.length
    ? items.map((it) => ({ description: it.description, qty: String(it.qty), price: centsToInput(it.unit_cents), taxable: !!it.taxable }))
    : [blankLine()];
}

function QuoteEditor({ initial, onClose, onScheduleJob }) {
  const [quote, setQuote] = useState(initial);
  const [form, setForm] = useState({
    name: initial.name || "",
    phone: initial.phone || "",
    email: initial.email || "",
    address: initial.address || "",
    title: initial.title || "",
    notes: initial.notes || "",
    taxPercent: initial.id ? String((initial.tax_rate_bp || 0) / 100) : lastTaxPercent(),
  });
  const [lines, setLines] = useState(toEditorLines(initial.items || []));
  const [deposit, setDeposit] = useState(initial.id ? !!initial.deposit_required : false);
  const [depositTouched, setDepositTouched] = useState(!!initial.id); // once set by hand, stop auto-switching
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false); // showing the customer preview before sending

  const locked = quote.status === "approved" || quote.status === "declined";
  const items = lines.map((l) => ({
    description: l.description,
    qty: Number(l.qty),
    unit_cents: dollarsToCents(l.price || "0"),
    taxable: l.taxable,
  }));
  const taxRateBp = Math.round((Number(form.taxPercent) || 0) * 100);
  const safeItems = items.map((it) => ({ ...it, unit_cents: Number.isNaN(it.unit_cents) ? 0 : it.unit_cents }));
  const totals = quoteTotals(safeItems, taxRateBp);
  const thresholdCents = (business.depositThreshold ?? 1000) * 100;
  const autoDeposit = totals.total >= thresholdCents;

  // New quotes: check the deposit box automatically once the total reaches the threshold
  useEffect(() => {
    if (!depositTouched) setDeposit(autoDeposit);
  }, [autoDeposit, depositTouched]);

  function setField(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }
  function setLine(i, key, value) {
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, [key]: value } : l)));
  }
  function moveLine(i, dir) {
    setLines((ls) => {
      const j = i + dir;
      if (j < 0 || j >= ls.length) return ls;
      const copy = [...ls];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  }

  async function save() {
    setBusy(true);
    setError("");
    setMsg("");
    try { localStorage.setItem("lastTaxPercent", form.taxPercent); } catch { /* storage not available */ }
    const body = {
      ...form,
      estimate_id: quote.estimate_id ?? undefined,
      tax_rate_bp: taxRateBp,
      deposit_required: deposit,
      items: items.filter((it) => it.description || it.unit_cents),
    };
    const res = await fetch(quote.id ? `/api/admin/quotes/${quote.id}` : "/api/admin/quotes", {
      method: quote.id ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error || "Couldn't save.");
      return null;
    }
    setQuote(data);
    setMsg("Saved ✓");
    return data;
  }

  // Step 1: save, then show exactly what the customer will see
  async function review() {
    const saved = await save();
    if (!saved) return;
    if (saved.items.length === 0) return setError("Add at least one line item before sending.");
    setMsg("");
    setReviewing(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Step 2: after reviewing, actually send it
  async function send() {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/admin/quotes/${quote.id}/send`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error || "Couldn't send.");
    setQuote(data);
    setReviewing(false);
    setMsg(data.emailed ? "Sent ✓ Emailed to the customer. You can also text them the link below." : "Ready ✓ Text or copy the link below to send it.");
  }

  async function remove() {
    const what = quote.status === "draft" ? "this draft" : `quote #${quote.id}`;
    const extra = quote.status === "sent" ? " The customer's link will stop working." : "";
    if (!window.confirm(`Delete ${what}?${extra} This can't be undone.`)) return;
    const res = await fetch(`/api/admin/quotes/${quote.id}`, { method: "DELETE" });
    if (res.ok) return onClose();
    const data = await res.json().catch(() => ({}));
    setError(data.error || "Couldn't delete it.");
  }

  async function setPayment(payment_status) {
    setError("");
    const res = await fetch(`/api/admin/quotes/${quote.id}/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payment_status }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data.error || "Couldn't update payment.");
    setQuote(data);
    setMsg(`Marked ${PAYMENT_LABELS[payment_status].toLowerCase()} ✓`);
  }

  const link = quote.view_token ? quoteLink(quote.view_token) : null;

  if (reviewing) {
    return (
      <ReviewQuote
        quote={quote}
        busy={busy}
        error={error}
        onBack={() => {
          setReviewing(false);
          setError("");
        }}
        onSend={send}
      />
    );
  }
  const smsText = link
    ? `Hi ${form.name.split(" ")[0]}, here's your quote from ${business.name}${form.title ? ` for ${form.title.toLowerCase()}` : ""}: ${link}`
    : "";

  return (
    <div className="quote-editor">
      <div className="quote-editor-head">
        <button className="btn-small" onClick={onClose}>← All quotes</button>
        <h2>{quote.id ? `Quote #${quote.id}` : "New quote"}</h2>
        {quote.status && <span className={`pill pill-q-${quote.status}`}>{STATUS_LABELS[quote.status]}</span>}
        {quote.payment_status && quote.payment_status !== "unpaid" && (
          <span className={`pill pill-pay-${quote.payment_status}`}>{PAYMENT_LABELS[quote.payment_status]}</span>
        )}
      </div>

      {locked && (
        <p className="notice">
          {quote.status === "approved"
            ? `Approved by ${quote.approved_name} on ${new Date(quote.responded_at + "Z").toLocaleDateString()}. ${
                quote.deposit_required ? `Collect the 50% deposit (${formatMoney(Math.round(quote.total_cents / 2))}) and schedule the job.` : "No deposit needed. Schedule the job."
              }`
            : `Declined${quote.decline_reason ? `: "${quote.decline_reason}"` : "."}`}
        </p>
      )}

      <fieldset disabled={locked} className="quote-fieldset">
        <div className="card">
          <h3>Customer</h3>
          <div className="settings-grid">
            <label className="field"><span>Name *</span><input name="name" value={form.name} onChange={setField} /></label>
            <label className="field"><span>Phone</span><input name="phone" value={form.phone} onChange={setField} /></label>
            <label className="field"><span>Email</span><input name="email" type="email" value={form.email} onChange={setField} /></label>
            <label className="field"><span>Job address</span><input name="address" value={form.address} onChange={setField} /></label>
          </div>
          <label className="field"><span>Job title (shown to customer)</span>
            <input name="title" value={form.title} onChange={setField} placeholder="e.g. Water heater replacement" />
          </label>
        </div>

        <div className="card">
          <h3>Line items</h3>
          <div className="lines">
            <div className="line line-head">
              <span>Description</span><span>Qty</span><span>Unit price</span><span>Tax</span><span className="right">Amount</span><span />
            </div>
            {lines.map((l, i) => (
              <div className="line" key={i}>
                <input
                  aria-label="Description"
                  placeholder="e.g. 50 gal gas water heater"
                  value={l.description}
                  onChange={(e) => setLine(i, "description", e.target.value)}
                />
                <input aria-label="Quantity" inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, "qty", e.target.value)} />
                <div className="money-input">
                  <span>$</span>
                  <input aria-label="Unit price" inputMode="decimal" placeholder="0.00" value={l.price} onChange={(e) => setLine(i, "price", e.target.value)} />
                </div>
                <input aria-label="Taxable" type="checkbox" checked={l.taxable} onChange={(e) => setLine(i, "taxable", e.target.checked)} />
                <span className="right">{formatMoney(totals.line(safeItems[i]))}</span>
                <span className="line-tools">
                  <button type="button" className="icon-btn" title="Move up" onClick={() => moveLine(i, -1)}>↑</button>
                  <button type="button" className="icon-btn" title="Move down" onClick={() => moveLine(i, 1)}>↓</button>
                  <button type="button" className="icon-btn" title="Remove" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, idx) => idx !== i) : [blankLine()]))}>✕</button>
                </span>
              </div>
            ))}
          </div>
          <button type="button" className="btn-small" onClick={() => setLines((ls) => [...ls, blankLine()])}>+ Add line</button>

          <div className="totals">
            <div><span>Subtotal</span><b>{formatMoney(totals.subtotal)}</b></div>
            <div>
              <span>
                Tax{" "}
                <input className="tax-input" name="taxPercent" inputMode="decimal" value={form.taxPercent} onChange={setField} aria-label="Tax percent" />%
                <small> on checked lines</small>
              </span>
              <b>{formatMoney(totals.tax)}</b>
            </div>
            <div className="grand"><span>Total</span><b>{formatMoney(totals.total)}</b></div>
            <label className="deposit-toggle">
              <span>
                <input
                  type="checkbox"
                  checked={deposit}
                  onChange={(e) => {
                    setDeposit(e.target.checked);
                    setDepositTouched(true);
                  }}
                />{" "}
                Require 50% deposit
                <small> {depositTouched ? "(set by you)" : `(auto: on at ${formatMoney(thresholdCents)}+)`}</small>
              </span>
              <b>{deposit ? formatMoney(totals.deposit) : "—"}</b>
            </label>
          </div>
        </div>

        <div className="card">
          <label className="field"><span>Notes for the customer (optional)</span>
            <textarea name="notes" rows="3" value={form.notes} onChange={setField} placeholder="e.g. Includes haul-away of the old unit. Price good for 30 days." />
          </label>
        </div>
      </fieldset>

      {error && <p className="error">{error}</p>}
      {msg && <p className="ok">{msg}</p>}

      {locked && (
        <div className="hero-actions">
          {quote.status === "approved" && onScheduleJob && (
            <button
              className="btn btn-red"
              onClick={() =>
                onScheduleJob({
                  name: quote.name,
                  phone: quote.phone,
                  email: quote.email,
                  address: quote.address,
                  service: quote.title || "",
                  notes: `Quote #${quote.id} approved, ${formatMoney(quote.total_cents)}${
                    quote.deposit_required ? `, 50% deposit ${formatMoney(Math.round(quote.total_cents / 2))}` : ""
                  }`,
                })
              }
            >
              Schedule this job
            </button>
          )}
          <button
            className="btn btn-navy"
            onClick={() => {
              setQuote({ estimate_id: quote.estimate_id });
              setMsg("Copied into a new draft. Make your changes and save.");
            }}
          >
            Duplicate as new quote
          </button>
        </div>
      )}

      {!locked && (
        <div className="hero-actions">
          <button className="btn btn-navy" disabled={busy} onClick={save}>Save draft</button>
          <button className="btn btn-red" disabled={busy} onClick={review}>
            {quote.status === "sent" ? "Review & re-send" : "Review & send"}
          </button>
          {quote.id && <button className="btn-danger" onClick={remove}>{quote.status === "draft" ? "Delete draft" : "Delete quote"}</button>}
        </div>
      )}
      {quote.status === "declined" && (
        <div className="danger-row">
          <button className="btn-danger" onClick={remove}>Delete quote</button>
        </div>
      )}

      {(quote.status === "sent" || quote.status === "approved") && (
        <div className="card payment-card">
          <p><b>Payment</b></p>
          <div className="pay-options">
            {Object.entries(PAYMENT_LABELS)
              .filter(([v]) => v !== "deposit_paid" || quote.deposit_required)
              .map(([v, l]) => (
                <button
                  key={v}
                  type="button"
                  className={`pay-option ${quote.payment_status === v ? `on pay-${v}` : ""}`}
                  onClick={() => quote.payment_status !== v && setPayment(v)}
                >
                  {l}
                  {v === "deposit_paid" && <small> {formatMoney(Math.round(quote.total_cents / 2))}</small>}
                  {v === "paid" && <small> {formatMoney(quote.total_cents)}</small>}
                </button>
              ))}
          </div>
          <p className="small">
            {quote.paid_at
              ? `Paid in full ${new Date(quote.paid_at.replace(" ", "T") + "Z").toLocaleDateString()}.`
              : quote.deposit_paid_at
              ? `Deposit paid ${new Date(quote.deposit_paid_at.replace(" ", "T") + "Z").toLocaleDateString()}.`
              : "Mark it when the customer pays. They'll see a Paid badge on their quote."}
          </p>
        </div>
      )}

      {link && (
        <div className="suggest">
          <p><b>Customer link</b></p>
          <p className="small">They can view, print, and approve the quote here. {quote.status === "sent" ? "Edits you save show up on it right away." : ""}</p>
          <div className="hero-actions">
            {form.phone && <a className="btn btn-red phone-only" href={`sms:${form.phone}?&body=${encodeURIComponent(smsText)}`}>Text link to customer</a>}
            <button className="btn-small" onClick={() => navigator.clipboard?.writeText(link).then(() => setMsg("Link copied ✓"), () => window.prompt("Copy this link:", link))}>Copy link</button>
            <a className="btn-small" href={link} target="_blank" rel="noreferrer">Open customer view</a>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Review before sending ----------

function ReviewQuote({ quote, busy, error, onBack, onSend }) {
  // Things worth a second look before it goes out
  const warnings = [];
  if (!quote.email && !quote.phone) warnings.push("No email or phone number, so there's no way to send this. Add one first.");
  if (!quote.title) warnings.push("No job title. The customer will just see \"Quote\".");
  if (quote.total_cents === 0) warnings.push("The total is $0.00.");
  quote.items.filter((it) => it.unit_cents === 0).forEach((it) => warnings.push(`"${it.description}" has a $0.00 price.`));
  if (quote.tax_rate_bp > 0 && !quote.items.some((it) => it.taxable)) warnings.push("A tax rate is set, but no lines are checked for tax.");
  if (quote.tax_rate_bp === 0 && quote.items.some((it) => it.taxable)) warnings.push("Some lines are checked for tax, but the tax rate is 0%.");
  const threshold = (business.depositThreshold ?? 1000) * 100;
  if (!quote.deposit_required && quote.total_cents >= threshold) warnings.push(`No deposit, even though the total is over ${formatMoney(threshold)}.`);

  const preview = {
    ...quote,
    number: quote.id,
    sent_at: null, // shows today's date, like it will when sent
    deposit_required: !!quote.deposit_required,
    deposit_cents: quote.deposit_required ? Math.round(quote.total_cents / 2) : 0,
  };
  const cantSend = !quote.email && !quote.phone;

  return (
    <div className="quote-editor">
      <div className="quote-editor-head">
        <button className="btn-small" onClick={onBack}>← Back to editing</button>
        <h2>Review before sending</h2>
      </div>

      <div className="card review-to">
        <p><b>Sending to {quote.name}</b></p>
        <ul>
          {quote.email
            ? <li>Email: {quote.email} (sent automatically)</li>
            : <li>No email on file, so it won't be emailed</li>}
          {quote.phone && <li>Phone: {quote.phone} (you can text them the link after sending)</li>}
        </ul>
      </div>

      {warnings.length > 0 && (
        <div className="review-warnings">
          <p><b>Double-check:</b></p>
          <ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      <p className="small">This is exactly what the customer will see:</p>
      <div className="review-preview">
        <QuoteDocument q={preview} />
      </div>

      {error && <p className="error">{error}</p>}
      <div className="hero-actions">
        <button className="btn btn-red" disabled={busy || cantSend} onClick={onSend}>
          {busy ? "Sending…" : quote.status === "sent" ? "Re-send" : "Send"}
        </button>
        <button className="btn-small" onClick={onBack}>Back to editing</button>
      </div>
    </div>
  );
}

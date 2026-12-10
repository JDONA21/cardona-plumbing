// The quote itself (logo, customer, line items, totals). Used by the customer's quote page
// AND the admin "Review & send" preview, so what Izaak reviews is exactly what the customer sees.
import { business } from "../config.js";
import { formatMoney } from "../lib/money.js";
import { PAYMENT_LABELS } from "../lib/payment.js";
import "../pages/Quote.css";

export function formatDay(sqlDate) {
  const d = sqlDate ? new Date(sqlDate.replace(" ", "T") + "Z") : new Date();
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

export default function QuoteDocument({ q, children }) {
  return (
    <div className="quote-doc">
      <header className="quote-top">
        <div>
          <img src="/logo.png" alt={business.name} className="quote-logo" />
        </div>
        <div className="quote-meta">
          <h1>{q.number ? `Quote #${q.number}` : "Quote"}</h1>
          <p>{formatDay(q.sent_at)}</p>
          <p>{business.name}<br />{business.phone}</p>
        </div>
      </header>

      {q.payment_status && q.payment_status !== "unpaid" && (
        <div className={`paid-badge paid-${q.payment_status}`}>
          <b>{PAYMENT_LABELS[q.payment_status]}</b>
          <span>
            {q.payment_status === "paid"
              ? `${formatMoney(q.total_cents)} received${q.paid_at ? ` ${formatDay(q.paid_at)}` : ""}. Thank you!`
              : `${formatMoney(q.deposit_cents)} deposit received${q.deposit_paid_at ? ` ${formatDay(q.deposit_paid_at)}` : ""}. Balance due: ${formatMoney(q.total_cents - q.deposit_cents)}`}
          </span>
        </div>
      )}

      <div className="quote-for">
        <p className="small">Prepared for</p>
        <p><b>{q.name}</b>{q.address && <><br />{q.address}</>}</p>
        {q.title && <p className="quote-title">{q.title}</p>}
      </div>

      <table className="quote-table">
        <thead>
          <tr><th>Description</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Amount</th></tr>
        </thead>
        <tbody>
          {q.items.map((it, i) => (
            <tr key={i}>
              <td>{it.description}{it.taxable ? <span className="taxmark"> *</span> : null}</td>
              <td className="num">{it.qty}</td>
              <td className="num">{formatMoney(it.unit_cents)}</td>
              <td className="num">{formatMoney(Math.round(it.qty * it.unit_cents))}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="quote-totals">
        <div><span>Subtotal</span><span>{formatMoney(q.subtotal_cents)}</span></div>
        {q.tax_cents > 0 && <div><span>Tax ({q.tax_rate_bp / 100}%) on items marked *</span><span>{formatMoney(q.tax_cents)}</span></div>}
        <div className="grand"><span>Total</span><span>{formatMoney(q.total_cents)}</span></div>
        {q.deposit_required && (
          <div className="deposit"><span>50% deposit to schedule</span><span>{formatMoney(q.deposit_cents)}</span></div>
        )}
      </div>

      {q.notes && <div className="quote-notes"><p className="small">Notes</p><p>{q.notes}</p></div>}

      {q.deposit_required && (
        <p className="small quote-fine">A 50% deposit is due before this work is scheduled.</p>
      )}

      {children}
    </div>
  );
}

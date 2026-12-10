// Look up past (completed) jobs to see if a customer is still under warranty.
import { useEffect, useState } from "react";
import { formatDate, formatWindow } from "../../lib/format.js";
import { formatMoney } from "../../lib/money.js";
import { PAYMENT_LABELS } from "../../lib/payment.js";

function daysBetween(a, b) {
  const t = (s) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((t(b) - t(a)) / 86400000);
}

export default function WarrantyTab() {
  const [q, setQ] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const t = setTimeout(async () => {
      const res = await fetch(`/api/admin/warranty?q=${encodeURIComponent(q)}`);
      if (!res.ok) return setError("Couldn't load jobs.");
      setError("");
      setData(await res.json());
    }, 250); // wait until they stop typing
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div>
      <div className="admin-filters">
        <input
          type="search"
          name="warranty-search"
          autoComplete="off"
          aria-label="Search completed jobs"
          placeholder="Search by name, phone, email, address, or work done"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
        />
      </div>
      <p className="small">Shows completed jobs. Mark an appointment <b>Completed</b> and fill in its job record to add it here.</p>

      {error && <p className="error">{error}</p>}
      {data && data.jobs.length === 0 && <p>{q ? "No completed jobs match that search." : "No completed jobs yet."}</p>}

      <div className="admin-list">
        {data?.jobs.map((j) => {
          const left = j.warranty_until ? daysBetween(data.today, j.warranty_until) : null;
          const status = left === null ? "none" : left >= 0 ? "active" : "expired";
          return (
            <div key={j.id} className={`card warranty-card w-${status}`}>
              <div className="appt-top">
                <b>{j.name}</b>
                <span className={`pill pill-w-${status}`}>
                  {status === "active" && `Under warranty until ${formatDate(j.warranty_until).month} ${formatDate(j.warranty_until).day}, ${j.warranty_until.slice(0, 4)}`}
                  {status === "expired" && `Warranty expired ${formatDate(j.warranty_until).month} ${formatDate(j.warranty_until).day}, ${j.warranty_until.slice(0, 4)}`}
                  {status === "none" && "No warranty"}
                </span>
              </div>
              <p>
                {formatDate(j.date).long}, {j.date.slice(0, 4)} · {formatWindow(j.start_time, j.end_time)} · {j.service}
              </p>
              {j.work_summary && <p className="message">{j.work_summary}</p>}
              <p>
                {j.phone && <a href={`tel:${j.phone}`}>{j.phone}</a>}
                {j.email && <> · <a href={`mailto:${j.email}`}>{j.email}</a></>}
                {j.address && <> · {j.address}</>}
              </p>
              <p className="small">
                {j.job_total_cents != null ? `${formatMoney(j.job_total_cents)} · ` : ""}
                <span className={`pill pill-pay-${j.payment_status}`}>{PAYMENT_LABELS[j.payment_status] || "Unpaid"}</span>
                {status === "active" && left <= 30 && <b className="w-soon"> · {left === 0 ? "Ends today" : `${left} day${left === 1 ? "" : "s"} left`}</b>}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

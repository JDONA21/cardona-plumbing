import { useCallback, useEffect, useState } from "react";
import { formatDate, formatWindow } from "../../lib/format.js";

const STATUSES = ["booked", "confirmed", "completed", "cancelled", "no_show"];

function todayLocal() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Denver" });
}

function shift(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export default function AppointmentsTab() {
  const [from, setFrom] = useState(todayLocal());
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [hideCancelled, setHideCancelled] = useState(true);
  const to = shift(from, 13);

  const load = useCallback(async () => {
    setError("");
    const res = await fetch(`/api/admin/appointments?from=${from}&to=${to}`);
    if (!res.ok) return setError(res.status === 401 || res.status === 403 ? "You don't have access." : "Couldn't load appointments.");
    setRows(await res.json());
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  async function save(id, changes) {
    const res = await fetch(`/api/admin/appointments/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(changes),
    });
    if (res.ok) {
      const updated = await res.json();
      setRows((rs) => rs.map((r) => (r.id === id ? updated : r)));
    }
  }

  const visible = rows.filter((r) => !(hideCancelled && r.status === "cancelled"));
  const byDate = visible.reduce((acc, r) => {
    (acc[r.date] ??= []).push(r);
    return acc;
  }, {});

  return (
    <div>
      <div className="admin-filters">
        <button className="btn-small" onClick={() => setFrom(shift(from, -14))}>← Earlier</button>
        <span className="range">{formatDate(from).month} {formatDate(from).day} – {formatDate(to).month} {formatDate(to).day}</span>
        <button className="btn-small" onClick={() => setFrom(shift(from, 14))}>Later →</button>
        <button className="btn-small" onClick={() => setFrom(todayLocal())}>Today</button>
        <label className="check">
          <input type="checkbox" checked={hideCancelled} onChange={(e) => setHideCancelled(e.target.checked)} /> Hide cancelled
        </label>
      </div>

      {error && <p className="error">{error}</p>}
      {!error && visible.length === 0 && <p>No appointments in this range.</p>}

      {Object.entries(byDate).map(([date, appts]) => (
        <div key={date} className="appt-day">
          <h3>{formatDate(date).long}</h3>
          <div className="admin-list">
            {appts.map((a) => (
              <div className="card appt" key={a.id}>
                <div className="appt-top">
                  <b>{formatWindow(a.start_time, a.end_time)}</b>
                  <span className={`pill pill-${a.status}`}>{a.status.replace("_", " ")}</span>
                </div>
                <p><b>{a.name}</b> · {a.service}</p>
                <p>
                  <a href={`tel:${a.phone}`}>{a.phone}</a>
                  {a.email && <> · <a href={`mailto:${a.email}`}>{a.email}</a></>}
                </p>
                <p><a href={`https://maps.google.com/?q=${encodeURIComponent(a.address)}`} target="_blank" rel="noreferrer">{a.address}</a></p>
                {a.notes && <p className="message">{a.notes}</p>}
                <div className="appt-actions">
                  <select value={a.status} onChange={(e) => save(a.id, { status: e.target.value })}>
                    {STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
                  </select>
                  <textarea
                    rows="2"
                    placeholder="Admin notes"
                    defaultValue={a.admin_notes || ""}
                    onBlur={(e) => e.target.value !== (a.admin_notes || "") && save(a.id, { admin_notes: e.target.value })}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

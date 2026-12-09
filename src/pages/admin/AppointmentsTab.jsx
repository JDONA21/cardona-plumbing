import { useCallback, useEffect, useState } from "react";
import { business } from "../../config.js";
import { formatDate, formatWindow } from "../../lib/format.js";

const STATUSES = ["booked", "confirmed", "completed", "cancelled", "no_show"];
// What admins see for each status ("booked" = waiting for you to confirm)
const LABELS = { booked: "Pending", confirmed: "Confirmed", completed: "Completed", cancelled: "Cancelled", no_show: "No show" };

function todayLocal() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Denver" });
}

function shift(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function chooseLink(token) {
  return `${window.location.origin}/choose/${token}`;
}

export default function AppointmentsTab() {
  const [from, setFrom] = useState(todayLocal());
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [hideCancelled, setHideCancelled] = useState(true);
  const [suggesting, setSuggesting] = useState(null); // appointment id with the picker open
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

  function replaceRow(updated) {
    setRows((rs) => rs.map((r) => (r.id === updated.id ? updated : r)));
  }

  async function save(id, changes) {
    const res = await fetch(`/api/admin/appointments/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(changes),
    });
    if (res.ok) replaceRow(await res.json());
  }

  const visible = rows.filter((r) => !(hideCancelled && r.status === "cancelled"));
  const pending = rows.filter((r) => r.status === "booked" && !r.proposed_slots).length;
  const byDate = visible.reduce((acc, r) => {
    (acc[r.date] ??= []).push(r);
    return acc;
  }, {});

  return (
    <div>
      {pending > 0 && (
        <p className="notice">
          {pending} booking{pending > 1 ? "s" : ""} waiting for you to confirm.
        </p>
      )}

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
            {appts.map((a) => {
              const proposed = a.proposed_slots ? JSON.parse(a.proposed_slots) : null;
              const isPending = a.status === "booked" && !proposed;
              const waiting = a.status === "booked" && proposed;

              return (
                <div className={`card appt ${isPending ? "appt-pending" : ""}`} key={a.id}>
                  <div className="appt-top">
                    <b className={waiting ? "struck" : ""}>{formatWindow(a.start_time, a.end_time)}</b>
                    <span className={`pill pill-${waiting ? "waiting" : a.status}`}>
                      {waiting ? "Waiting on customer" : LABELS[a.status]}
                    </span>
                  </div>
                  <p><b>{a.name}</b> · {a.service}</p>
                  <p>
                    <a href={`tel:${a.phone}`}>{a.phone}</a>
                    {a.email && <> · <a href={`mailto:${a.email}`}>{a.email}</a></>}
                  </p>
                  <p><a href={`https://maps.google.com/?q=${encodeURIComponent(a.address)}`} target="_blank" rel="noreferrer">{a.address}</a></p>
                  {a.notes && <p className="message">{a.notes}</p>}

                  {isPending && suggesting !== a.id && (
                    <div className="hero-actions appt-decide">
                      <button className="btn btn-red" onClick={() => save(a.id, { status: "confirmed" })}>Confirm this time</button>
                      <button className="btn btn-navy" onClick={() => setSuggesting(a.id)}>Suggest other times</button>
                    </div>
                  )}

                  {isPending && suggesting === a.id && (
                    <SuggestTimes
                      appt={a}
                      onCancel={() => setSuggesting(null)}
                      onDone={(updated) => {
                        replaceRow(updated);
                        setSuggesting(null);
                      }}
                    />
                  )}

                  {waiting && <WaitingOnCustomer appt={a} proposed={proposed} />}

                  <div className="appt-actions">
                    <select value={a.status} onChange={(e) => save(a.id, { status: e.target.value })}>
                      {STATUSES.map((s) => <option key={s} value={s}>{LABELS[s]}</option>)}
                    </select>
                    <textarea
                      rows="2"
                      placeholder="Admin notes"
                      defaultValue={a.admin_notes || ""}
                      onBlur={(e) => e.target.value !== (a.admin_notes || "") && save(a.id, { admin_notes: e.target.value })}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// Pick up to 3 open slots to offer the customer
function SuggestTimes({ appt, onCancel, onDone }) {
  const [days, setDays] = useState([]);
  const [picks, setPicks] = useState([]);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    fetch("/api/schedule/availability?days=14")
      .then((r) => r.json())
      .then((d) => setDays(d.filter((day) => day.slots.some((s) => s.available))));
  }, []);

  function toggle(date, slot) {
    const key = `${date} ${slot.start}`;
    setPicks((ps) =>
      ps.some((p) => p.key === key)
        ? ps.filter((p) => p.key !== key)
        : ps.length < 3 ? [...ps, { key, date, start_time: slot.start }] : ps
    );
  }

  async function send() {
    setSending(true);
    setError("");
    const res = await fetch(`/api/admin/appointments/${appt.id}/propose`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slots: picks.map(({ date, start_time }) => ({ date, start_time })) }),
    });
    const body = await res.json().catch(() => ({}));
    setSending(false);
    if (!res.ok) return setError(body.error || "Couldn't save.");
    onDone(body);
  }

  return (
    <div className="suggest">
      <p><b>Pick up to 3 times to offer {appt.name.split(" ")[0]}</b> ({picks.length}/3)</p>
      {days.length === 0 && <p className="small">Loading open times…</p>}
      {days.map((d) => (
        <div key={d.date} className="suggest-day">
          <span className="suggest-date">{formatDate(d.date).weekday} {formatDate(d.date).month} {formatDate(d.date).day}</span>
          <div className="suggest-slots">
            {d.slots.filter((s) => s.available).map((s) => {
              const on = picks.some((p) => p.key === `${d.date} ${s.start}`);
              return (
                <button key={s.start} type="button" className={`btn-small ${on ? "picked" : ""}`} onClick={() => toggle(d.date, s)}>
                  {formatWindow(s.start, s.end)}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {error && <p className="error">{error}</p>}
      <div className="hero-actions">
        <button className="btn btn-red" disabled={picks.length === 0 || sending} onClick={send}>
          {sending ? "Saving…" : `Offer ${picks.length || ""} time${picks.length === 1 ? "" : "s"}`}
        </button>
        <button className="btn-small" onClick={onCancel}>Cancel</button>
      </div>
      <p className="small">This frees up {formatWindow(appt.start_time, appt.end_time)} for other customers.</p>
    </div>
  );
}

// After offering times: show them, plus ways to send the link
function WaitingOnCustomer({ appt, proposed }) {
  const [copied, setCopied] = useState(false);
  const link = chooseLink(appt.choice_token);
  const text = `Hi ${appt.name.split(" ")[0]}, it's ${business.name}. That time doesn't work on our end. Pick a new time here and you're confirmed: ${link}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this link:", link);
    }
  }

  return (
    <div className="suggest">
      <p><b>Offered times:</b></p>
      <ul className="offered">
        {proposed.map((p) => (
          <li key={`${p.date} ${p.start_time}`}>{formatDate(p.date).long}, {formatWindow(p.start_time, p.end_time)}</li>
        ))}
      </ul>
      <p className="small">
        Send the customer this link to pick a time. When they pick, it's confirmed automatically.
        {appt.email && " (They'll also get it by email once email notifications are set up.)"}
      </p>
      <div className="hero-actions">
        <a className="btn btn-red" href={`sms:${appt.phone}?&body=${encodeURIComponent(text)}`}>Text link to customer</a>
        <button className="btn-small" onClick={copy}>{copied ? "Copied ✓" : "Copy link"}</button>
      </div>
    </div>
  );
}

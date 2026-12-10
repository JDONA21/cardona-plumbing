import { useCallback, useEffect, useState } from "react";
import { business, services } from "../../config.js";
import { formatDate, formatWindow } from "../../lib/format.js";
import ScheduleWeek from "./ScheduleWeek.jsx";
import JobRecord from "./JobRecord.jsx";
import { PAYMENT_LABELS } from "../../lib/payment.js";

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

export default function AppointmentsTab({ prefill, onPrefillUsed }) {
  const [from, setFrom] = useState(todayLocal());
  const [creating, setCreating] = useState(null); // null = closed, {} = blank form, or prefilled details
  const [flash, setFlash] = useState("");
  const [view, setView] = useState("week"); // "week" calendar or "list"
  const [refreshKey, setRefreshKey] = useState(0); // bump to reload the calendar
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

  // "Schedule this job" on an approved quote opens the form with the customer filled in
  useEffect(() => {
    if (prefill) {
      setCreating(prefill);
      onPrefillUsed?.();
    }
  }, [prefill, onPrefillUsed]);

  async function removeAppt(a) {
    if (!window.confirm(`Delete ${a.name}'s appointment on ${formatDate(a.date).long}? This can't be undone.`)) return;
    const res = await fetch(`/api/admin/appointments/${a.id}`, { method: "DELETE" });
    if (res.ok) {
      setRows((rs) => rs.filter((r) => r.id !== a.id));
      setRefreshKey((k) => k + 1);
    } else {
      const data = await res.json().catch(() => ({}));
      window.alert(data.error || "Couldn't delete it.");
    }
  }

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

      {flash && <p className="ok">{flash}</p>}

      {creating ? (
        <NewAppointment
          initial={creating}
          onCancel={() => setCreating(null)}
          onCreated={(appt) => {
            setCreating(null);
            setFlash(`Booked ${appt.name} for ${formatDate(appt.date).long}, ${formatWindow(appt.start_time, appt.end_time)}${appt.emailed ? " and emailed them a confirmation" : ""}.`);
            // Jump the list to show the new appointment, and refresh the calendar
            if (appt.date < from || appt.date > to) setFrom(appt.date);
            else load();
            setRefreshKey((k) => k + 1);
          }}
        />
      ) : (
        <div className="hero-actions new-appt-bar">
          <button className="btn btn-red" onClick={() => { setFlash(""); setCreating({}); }}>+ New appointment</button>
          <div className="view-toggle" role="tablist" aria-label="View">
            <button className={view === "week" ? "on" : ""} onClick={() => setView("week")}>Week</button>
            <button className={view === "list" ? "on" : ""} onClick={() => setView("list")}>List</button>
          </div>
        </div>
      )}

      {/* Stays mounted while booking, so it remembers which week you were on */}
      {view === "week" && (
        <div hidden={!!creating}>
        <ScheduleWeek
          refreshKey={refreshKey}
          onBookAt={(at) => {
            setFlash("");
            setCreating(at);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          onOpenInList={(date) => {
            setFrom(date);
            setView("list");
          }}
        />
        </div>
      )}

      {view === "list" && (
      <>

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
                    <span>
                      {a.status === "completed" && a.payment_status !== "unpaid" && (
                        <span className={`pill pill-pay-${a.payment_status}`}>{PAYMENT_LABELS[a.payment_status]}</span>
                      )}{" "}
                      <span className={`pill pill-${waiting ? "waiting" : a.status}`}>
                        {waiting ? "Waiting on customer" : LABELS[a.status]}
                      </span>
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

                  {a.status === "completed" && <JobRecord appt={a} onSaved={replaceRow} />}

                  {a.status !== "completed" && (
                    <div className="danger-row">
                      <button className="btn-danger" onClick={() => removeAppt(a)}>Delete appointment</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      </>
      )}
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
        <a className="btn btn-red phone-only" href={`sms:${appt.phone}?&body=${encodeURIComponent(text)}`}>Text link to customer</a>
        <button className="btn-small" onClick={copy}>{copied ? "Copied ✓" : "Copy link"}</button>
      </div>
    </div>
  );
}

// ---------- New appointment (admin) ----------

function NewAppointment({ initial, onCancel, onCreated }) {
  const [date, setDate] = useState(initial.date || todayLocal());
  const [day, setDay] = useState(null);
  const [slot, setSlot] = useState(null); // { start, end }
  const [custom, setCustom] = useState(false);
  const [customStart, setCustomStart] = useState("08:00");
  const [customEnd, setCustomEnd] = useState("10:00");
  const [form, setForm] = useState({
    name: initial.name || "",
    phone: initial.phone || "",
    email: initial.email || "",
    address: initial.address || "",
    service: initial.service || "",
    notes: initial.notes || "",
  });
  const [status, setStatus] = useState("confirmed");
  const [notify, setNotify] = useState(true);
  const [error, setError] = useState("");
  const [full, setFull] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSlot(null);
    setFull(false);
    setDay(null);
    fetch(`/api/admin/schedule/day?date=${date}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        setDay(d);
        // Coming from a click on the calendar: pick that time for them
        if (d && initial.start_time && date === initial.date) {
          const match = d.slots.find((s) => s.start === initial.start_time);
          if (match) setSlot(match);
        }
      });
  }, [date, initial.date, initial.start_time]);

  function setField(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  async function submit(allowOverbook = false) {
    const start = custom ? customStart : slot?.start;
    const end = custom ? customEnd : slot?.end;
    if (!start) return setError("Pick a time.");
    setBusy(true);
    setError("");
    const res = await fetch("/api/admin/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, date, start_time: start, end_time: end, status, notify, allow_overbook: allowOverbook }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.status === 409 && data.full) {
      setFull(true);
      return setError("That slot is already full.");
    }
    if (!res.ok) return setError(data.error || "Couldn't save.");
    onCreated(data);
  }

  const knownService = services.some((s) => s.name === form.service);

  return (
    <div className="card new-appt">
      <h3>New appointment</h3>

      <div className="new-appt-grid">
        <div>
          <label className="field">
            <span>Date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>

          {day?.blocked && <p className="review-warnings small">This day is blocked{day.blocked.reason ? ` (${day.blocked.reason})` : ""}. You can still book it.</p>}
          {day && !day.open && !day.blocked && <p className="review-warnings small">You're normally closed this day. You can still book it.</p>}
          {date < todayLocal() && <p className="review-warnings small">This date is in the past.</p>}

          <p className="field-label">Time</p>
          {!day && <p className="small">Loading…</p>}
          {day && !custom && (
            <div className="suggest-slots">
              {day.slots.map((s) => {
                const isFull = s.taken >= day.capacity;
                return (
                  <button
                    key={s.start}
                    type="button"
                    className={`btn-small ${slot?.start === s.start ? "picked" : ""} ${isFull ? "slot-full" : ""}`}
                    onClick={() => { setSlot(s); setFull(false); setError(""); }}
                  >
                    {formatWindow(s.start, s.end)}
                    <small> · {isFull ? "full" : `${s.taken}/${day.capacity}`}</small>
                  </button>
                );
              })}
            </div>
          )}
          {custom && (
            <div className="custom-time">
              <input type="time" value={customStart} onChange={(e) => setCustomStart(e.target.value)} aria-label="Start time" />
              <span>to</span>
              <input type="time" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} aria-label="End time" />
            </div>
          )}
          <label className="check custom-toggle">
            <input type="checkbox" checked={custom} onChange={(e) => { setCustom(e.target.checked); setFull(false); setError(""); }} />
            Custom time
          </label>
        </div>

        <div className="new-appt-fields">
          <label className="field"><span>Customer name *</span><input name="name" value={form.name} onChange={setField} /></label>
          <label className="field"><span>Phone</span><input name="phone" type="tel" value={form.phone} onChange={setField} /></label>
          <label className="field"><span>Email</span><input name="email" type="email" value={form.email} onChange={setField} /></label>
          <label className="field"><span>Service address *</span><input name="address" value={form.address} onChange={setField} /></label>
          <label className="field">
            <span>Service *</span>
            <select
              value={knownService || !form.service ? form.service : "__other"}
              onChange={(e) => setForm({ ...form, service: e.target.value === "__other" ? " " : e.target.value })}
            >
              <option value="">Choose one…</option>
              {services.map((s) => <option key={s.name}>{s.name}</option>)}
              <option value="__other">Other…</option>
            </select>
          </label>
          {!knownService && form.service !== "" && (
            <label className="field"><span>Describe the service</span>
              <input name="service" value={form.service.trimStart()} onChange={setField} placeholder="e.g. Water heater replacement" />
            </label>
          )}
          <label className="field"><span>Notes</span><textarea name="notes" rows="2" value={form.notes} onChange={setField} /></label>
        </div>
      </div>

      <div className="new-appt-options">
        <label className="check"><input type="radio" checked={status === "confirmed"} onChange={() => setStatus("confirmed")} /> Confirmed</label>
        <label className="check"><input type="radio" checked={status === "booked"} onChange={() => setStatus("booked")} /> Pending (confirm later)</label>
        {status === "confirmed" && form.email && (
          <label className="check"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Email the customer a confirmation</label>
        )}
      </div>

      {error && <p className="error">{error}</p>}
      <div className="hero-actions">
        {full ? (
          <>
            <button className="btn btn-red" disabled={busy} onClick={() => submit(true)}>Double-book anyway</button>
            <button className="btn-small" onClick={() => { setFull(false); setError(""); setSlot(null); }}>Pick another time</button>
          </>
        ) : (
          <button className="btn btn-red" disabled={busy} onClick={() => submit(false)}>{busy ? "Saving…" : "Book appointment"}</button>
        )}
        <button className="btn-small" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

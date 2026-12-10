// Week calendar for the Appointments tab: days across, arrival windows down.
// Click an empty spot to book it, click a booking to see details.
import { useCallback, useEffect, useMemo, useState } from "react";
import { formatDate, formatTime, formatWindow } from "../../lib/format.js";
import JobRecord from "./JobRecord.jsx";

const LABELS = { booked: "Pending", confirmed: "Confirmed", completed: "Completed", cancelled: "Cancelled", no_show: "No show" };
const STATUSES = ["booked", "confirmed", "completed", "cancelled", "no_show"];

function todayLocal() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Denver" });
}
function shift(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function weekdayOf(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
// Monday of the week that contains `ymd`
function mondayOf(ymd) {
  const wd = weekdayOf(ymd);
  return shift(ymd, wd === 0 ? -6 : 1 - wd);
}
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toHHMM = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export default function ScheduleWeek({ refreshKey, onBookAt, onOpenInList }) {
  const [weekStart, setWeekStart] = useState(mondayOf(todayLocal()));
  const [config, setConfig] = useState(null); // { settings, hours }
  const [blocked, setBlocked] = useState([]);
  const [appts, setAppts] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [error, setError] = useState("");
  const [dragId, setDragId] = useState(null); // booking being dragged
  const [dropTarget, setDropTarget] = useState(null); // "date|start" under the pointer
  const [toast, setToast] = useState(null); // { text, appt, previous, full?, target? }
  const [moving, setMoving] = useState(false); // "Move…" picker open in the details card

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => shift(weekStart, i)), [weekStart]);
  const weekEnd = days[6];
  const today = todayLocal();

  useEffect(() => {
    Promise.all([
      fetch("/api/admin/schedule/settings").then((r) => r.json()),
      fetch("/api/admin/schedule/blocked").then((r) => r.json()),
    ])
      .then(([s, b]) => {
        setConfig(s);
        setBlocked(b);
      })
      .catch(() => setError("Couldn't load your hours."));
  }, [refreshKey]);

  const loadAppts = useCallback(async () => {
    const res = await fetch(`/api/admin/appointments?from=${weekStart}&to=${weekEnd}`);
    if (!res.ok) return setError("Couldn't load appointments.");
    setError("");
    setAppts(await res.json());
  }, [weekStart, weekEnd]);

  useEffect(() => {
    loadAppts();
  }, [loadAppts, refreshKey]);

  async function save(id, changes) {
    const res = await fetch(`/api/admin/appointments/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(changes),
    });
    if (res.ok) {
      const updated = await res.json();
      setAppts((list) => list.map((a) => (a.id === id ? updated : a)));
    }
  }

  // Move a booking to a new day/time (drag-and-drop or the Move… button)
  async function moveTo(appt, target, allowOverbook = false) {
    if (appt.date === target.date && appt.start_time === target.start_time) return;
    const res = await fetch(`/api/admin/appointments/${appt.id}/move`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...target, allow_overbook: allowOverbook }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 409 && data.full) {
      return setToast({ text: `${formatDate(target.date).weekday} ${formatWindow(target.start_time, target.end_time)} is already full.`, appt, full: true, target });
    }
    if (!res.ok) return setToast({ text: data.error || "Couldn't move it.", appt });
    const { previous, ...updated } = data;
    setAppts((list) => {
      const inWeek = updated.date >= weekStart && updated.date <= weekEnd;
      const rest = list.filter((a) => a.id !== updated.id);
      return inWeek ? [...rest, updated] : rest;
    });
    setToast({
      text: `Moved ${updated.name} to ${formatDate(updated.date).weekday} ${formatDate(updated.date).month} ${formatDate(updated.date).day}, ${formatWindow(updated.start_time, updated.end_time)}.`,
      appt: updated,
      previous,
    });
  }

  async function removeAppt(a) {
    if (!window.confirm(`Delete ${a.name}'s appointment on ${formatDate(a.date).long}? This can't be undone.`)) return;
    const res = await fetch(`/api/admin/appointments/${a.id}`, { method: "DELETE" });
    if (res.ok) {
      setAppts((list) => list.filter((x) => x.id !== a.id));
      setSelectedId(null);
      setToast({ text: `Deleted ${a.name}'s appointment.` });
    } else {
      const data = await res.json().catch(() => ({}));
      setToast({ text: data.error || "Couldn't delete it." });
    }
  }

  async function undo() {
    const { appt, previous } = toast;
    setToast(null);
    await moveTo(appt, previous, true);
    setToast(null);
  }

  async function emailCustomer() {
    const res = await fetch(`/api/admin/appointments/${toast.appt.id}/notify-change`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setToast({ text: res.ok ? `Emailed ${toast.appt.name} their new time ✓` : data.error || "Couldn't send the email." });
  }

  // Rows = every arrival window any open day has (e.g. 8–10, 10–12, 12–2, 2–4)
  const rows = useMemo(() => {
    if (!config) return [];
    const len = config.settings.slot_minutes;
    const starts = new Set();
    for (const h of config.hours.filter((x) => x.enabled)) {
      for (let t = toMin(h.start_time); t + len <= toMin(h.end_time); t += len) starts.add(t);
    }
    if (starts.size === 0) for (let t = 8 * 60; t + len <= 17 * 60; t += len) starts.add(t); // nothing open: show 8–5
    return [...starts].sort((a, b) => a - b).map((t) => ({ start: toHHMM(t), end: toHHMM(t + len) }));
  }, [config]);

  const blockedMap = useMemo(() => Object.fromEntries(blocked.map((b) => [b.date, b.reason || "Blocked"])), [blocked]);
  const visible = appts.filter((a) => a.status !== "cancelled");

  // Put each booking in the row whose window contains its start time; anything else goes in "Other times"
  function cellAppts(date, row) {
    return visible.filter((a) => a.date === date && toMin(a.start_time) >= toMin(row.start) && toMin(a.start_time) < toMin(row.end));
  }
  const others = visible.filter((a) => !rows.some((r) => toMin(a.start_time) >= toMin(r.start) && toMin(a.start_time) < toMin(r.end)));

  const selected = appts.find((a) => a.id === selectedId);
  const capacity = config?.settings.capacity ?? 1;
  const pendingThisWeek = visible.filter((a) => a.status === "booked" && !a.proposed_slots).length;

  function chip(a) {
    const waiting = a.status === "booked" && a.proposed_slots;
    const custom = !rows.some((r) => r.start === a.start_time);
    return (
      <button
        key={a.id}
        type="button"
        draggable={a.date >= today}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", String(a.id));
          setDragId(a.id);
        }}
        onDragEnd={() => {
          setDragId(null);
          setDropTarget(null);
        }}
        className={`cal-chip cal-${waiting ? "waiting" : a.status} ${selectedId === a.id ? "cal-selected" : ""} ${dragId === a.id ? "cal-dragging" : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          setSelectedId(a.id === selectedId ? null : a.id);
          setMoving(false);
        }}
        title={`${a.name} · ${a.service}`}
      >
        {custom && <span className="cal-time">{formatTime(a.start_time)}</span>}
        <b>{a.name}{a.status === "completed" && a.payment_status === "paid" ? " · Paid" : ""}</b>
        <span>{a.service}</span>
      </button>
    );
  }

  if (!config) return <p>{error || "Loading schedule…"}</p>;

  return (
    <div className="cal">
      <div className="admin-filters">
        <button className="btn-small" onClick={() => setWeekStart(shift(weekStart, -7))}>← Prev week</button>
        <span className="range">
          {formatDate(weekStart).month} {formatDate(weekStart).day} – {formatDate(weekEnd).month} {formatDate(weekEnd).day}
        </span>
        <button className="btn-small" onClick={() => setWeekStart(shift(weekStart, 7))}>Next week →</button>
        <button className="btn-small" onClick={() => setWeekStart(mondayOf(today))}>This week</button>
        {pendingThisWeek > 0 && <span className="pill pill-booked">{pendingThisWeek} pending</span>}
      </div>
      {error && <p className="error">{error}</p>}

      {toast && (
        <div className="cal-toast" role="status">
          <span>{toast.text}</span>
          {toast.full && (
            <button className="btn-small" onClick={() => { const t = toast; setToast(null); moveTo(t.appt, t.target, true); }}>Double-book anyway</button>
          )}
          {toast.previous && <button className="btn-small" onClick={undo}>Undo</button>}
          {toast.previous && toast.appt.email && (
            <button className="btn-small" onClick={emailCustomer}>Email customer about the change</button>
          )}
          <button className="icon-btn" title="Dismiss" onClick={() => setToast(null)}>✕</button>
        </div>
      )}

      <div className="cal-scroll">
        <div className="cal-grid" style={{ gridTemplateColumns: `76px repeat(7, minmax(120px, 1fr))` }}>
          {/* Header row */}
          <div className="cal-corner" />
          {days.map((d) => {
            const f = formatDate(d);
            const closed = !config.hours[weekdayOf(d)]?.enabled;
            return (
              <div key={d} className={`cal-head ${d === today ? "cal-today" : ""}`}>
                <span>{f.weekday}</span> <b>{f.day}</b>
                {blockedMap[d] ? <small className="cal-note">{blockedMap[d]}</small> : closed ? <small className="cal-note">Closed</small> : null}
              </div>
            );
          })}

          {/* One row per arrival window */}
          {rows.map((row) => (
            <Row key={row.start} label={formatWindow(row.start, row.end)}>
              {days.map((d) => {
                const list = cellAppts(d, row);
                const closed = !config.hours[weekdayOf(d)]?.enabled;
                const off = closed || !!blockedMap[d];
                const past = d < today;
                const full = list.filter((a) => !(a.status === "booked" && a.proposed_slots)).length >= capacity;
                return (
                  <div
                    key={d}
                    className={`cal-cell ${off ? "cal-off" : ""} ${past ? "cal-past" : ""} ${d === today ? "cal-today-col" : ""} ${
                      dropTarget === `${d}|${row.start}` ? "cal-drop" : ""
                    }`}
                    onClick={() => !past && onBookAt({ date: d, start_time: row.start })}
                    onDragOver={(e) => {
                      if (past || dragId == null) return;
                      e.preventDefault(); // allows dropping here
                      e.dataTransfer.dropEffect = "move";
                      if (dropTarget !== `${d}|${row.start}`) setDropTarget(`${d}|${row.start}`);
                    }}
                    onDragLeave={() => setDropTarget((t) => (t === `${d}|${row.start}` ? null : t))}
                    onDrop={(e) => {
                      e.preventDefault();
                      const moving = appts.find((a) => a.id === Number(e.dataTransfer.getData("text/plain")));
                      setDragId(null);
                      setDropTarget(null);
                      if (moving && !past) moveTo(moving, { date: d, start_time: row.start, end_time: row.end });
                    }}
                    title={past ? "" : `Book ${formatDate(d).weekday} ${formatWindow(row.start, row.end)}`}
                  >
                    {list.map(chip)}
                    {!past && (
                      <span className={`cal-add ${list.length ? "cal-add-small" : ""}`}>
                        {full ? "+ double-book" : "+ Book"}
                      </span>
                    )}
                  </div>
                );
              })}
            </Row>
          ))}

          {others.length > 0 && (
            <Row label="Other times">
              {days.map((d) => (
                <div key={d} className="cal-cell cal-other">
                  {others.filter((a) => a.date === d).map(chip)}
                </div>
              ))}
            </Row>
          )}
        </div>
      </div>

      <div className="cal-legend small">
        <span><i className="cal-dot cal-booked" /> Pending</span>
        <span><i className="cal-dot cal-waiting" /> Waiting on customer</span>
        <span><i className="cal-dot cal-confirmed" /> Confirmed</span>
        <span><i className="cal-dot cal-completed" /> Completed</span>
        <span>Click an empty spot to book it. Drag a booking to move it.</span>
      </div>

      {selected && (
        <div className="card cal-detail">
          <div className="appt-top">
            <b>
              {formatDate(selected.date).long}, {formatWindow(selected.start_time, selected.end_time)}
            </b>
            <button className="icon-btn" title="Close" onClick={() => setSelectedId(null)}>✕</button>
          </div>
          <p><b>{selected.name}</b> · {selected.service}</p>
          <p>
            {selected.phone && <a href={`tel:${selected.phone}`}>{selected.phone}</a>}
            {selected.email && <> · <a href={`mailto:${selected.email}`}>{selected.email}</a></>}
          </p>
          <p>
            <a href={`https://maps.google.com/?q=${encodeURIComponent(selected.address)}`} target="_blank" rel="noreferrer">{selected.address}</a>
          </p>
          {selected.notes && <p className="message">{selected.notes}</p>}
          {selected.status === "booked" && selected.proposed_slots && (
            <p className="small">You offered other times. Waiting for the customer to pick one.</p>
          )}
          <div className="hero-actions">
            {selected.status === "booked" && !selected.proposed_slots && (
              <button className="btn btn-red" onClick={() => save(selected.id, { status: "confirmed" })}>Confirm</button>
            )}
            <select value={selected.status} onChange={(e) => save(selected.id, { status: e.target.value })} aria-label="Status">
              {STATUSES.map((s) => <option key={s} value={s}>{LABELS[s]}</option>)}
            </select>
            {selected.date >= today && <button className="btn-small" onClick={() => setMoving(!moving)}>{moving ? "Cancel move" : "Move…"}</button>}
            <button className="btn-small" onClick={() => onOpenInList(selected.date)}>More options in list</button>
          </div>
          {moving && (
            <MovePicker
              appt={selected}
              onPick={(target) => {
                setMoving(false);
                moveTo(selected, target);
              }}
            />
          )}

          {selected.status === "completed" && (
            <JobRecord
              key={selected.id}
              appt={selected}
              onSaved={(updated) => setAppts((list) => list.map((a) => (a.id === updated.id ? updated : a)))}
            />
          )}
          {selected.status !== "completed" && (
            <div className="danger-row">
              <button className="btn-danger" onClick={() => removeAppt(selected)}>Delete appointment</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Row({ label, children }) {
  return (
    <>
      <div className="cal-rowhead">{label}</div>
      {children}
    </>
  );
}

// Pick a new day + time (the phone-friendly way to move a booking)
function MovePicker({ appt, onPick }) {
  const [date, setDate] = useState(appt.date);
  const [day, setDay] = useState(null);

  useEffect(() => {
    setDay(null);
    fetch(`/api/admin/schedule/day?date=${date}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(setDay);
  }, [date]);

  return (
    <div className="suggest">
      <label className="field">
        <span>Move to</span>
        <input type="date" value={date} min={todayLocal()} onChange={(e) => setDate(e.target.value)} />
      </label>
      {day?.blocked && <p className="small">This day is blocked{day.blocked.reason ? ` (${day.blocked.reason})` : ""}.</p>}
      {day && !day.open && !day.blocked && <p className="small">You're normally closed this day.</p>}
      {!day ? (
        <p className="small">Loading…</p>
      ) : (
        <div className="suggest-slots">
          {day.slots.map((s) => {
            const current = date === appt.date && s.start === appt.start_time;
            const full = s.taken >= day.capacity && !current;
            return (
              <button
                key={s.start}
                type="button"
                disabled={current}
                className={`btn-small ${full ? "slot-full" : ""}`}
                onClick={() => onPick({ date, start_time: s.start, end_time: s.end })}
              >
                {formatWindow(s.start, s.end)}
                <small> · {current ? "current" : full ? "full" : "open"}</small>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

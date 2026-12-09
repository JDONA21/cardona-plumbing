import { useEffect, useState } from "react";
import { WEEKDAYS, formatDate, formatTime } from "../../lib/format.js";

export default function AvailabilityTab() {
  const [settings, setSettings] = useState(null);
  const [hours, setHours] = useState([]);
  const [blocked, setBlocked] = useState([]);
  const [newBlock, setNewBlock] = useState({ date: "", reason: "" });
  const [msg, setMsg] = useState("");

  async function load() {
    const [s, b] = await Promise.all([
      fetch("/api/admin/schedule/settings").then((r) => r.json()),
      fetch("/api/admin/schedule/blocked").then((r) => r.json()),
    ]);
    setSettings(s.settings);
    setHours(s.hours);
    setBlocked(b);
  }

  useEffect(() => {
    load();
  }, []);

  if (!settings) return <p>Loading…</p>;

  function setHour(weekday, key, value) {
    setHours((hs) => hs.map((h) => (h.weekday === weekday ? { ...h, [key]: value } : h)));
  }

  async function saveSettings() {
    setMsg("");
    const res = await fetch("/api/admin/schedule/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings, hours }),
    });
    const data = await res.json();
    if (!res.ok) return setMsg(data.error || "Couldn't save");
    setSettings(data.settings);
    setHours(data.hours);
    setMsg("Saved ✓");
  }

  async function addBlock(e) {
    e.preventDefault();
    if (!newBlock.date) return;
    await fetch("/api/admin/schedule/blocked", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newBlock),
    });
    setNewBlock({ date: "", reason: "" });
    load();
  }

  async function removeBlock(date) {
    await fetch(`/api/admin/schedule/blocked/${date}`, { method: "DELETE" });
    load();
  }

  const num = (key) => (e) => setSettings({ ...settings, [key]: Number(e.target.value) });

  // Preview of today's slot times for a weekday
  function preview(h) {
    if (!h.enabled) return "Closed";
    const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    const out = [];
    for (let t = toMin(h.start_time); t + settings.slot_minutes <= toMin(h.end_time); t += settings.slot_minutes) {
      out.push(formatTime(`${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`));
    }
    return out.length ? `${out.length} slots: ${out.join(", ")}` : "No slots fit";
  }

  return (
    <div className="availability">
      <div className="card">
        <h3>Booking rules</h3>
        <div className="settings-grid">
          <label className="field">
            <span>Arrival window length</span>
            <select value={settings.slot_minutes} onChange={num("slot_minutes")}>
              {[30, 60, 90, 120, 180, 240].map((m) => (
                <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} hr`}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Jobs per slot</span>
            <input type="number" min="1" max="20" value={settings.capacity} onChange={num("capacity")} />
          </label>
          <label className="field">
            <span>Book up to (days ahead)</span>
            <input type="number" min="1" max="365" value={settings.booking_window_days} onChange={num("booking_window_days")} />
          </label>
          <label className="field">
            <span>Minimum notice (hours)</span>
            <input type="number" min="0" max="168" value={settings.min_notice_hours} onChange={num("min_notice_hours")} />
          </label>
        </div>
      </div>

      <div className="card">
        <h3>Weekly hours</h3>
        {hours.map((h) => (
          <div className="hours-row" key={h.weekday}>
            <label className="check">
              <input type="checkbox" checked={!!h.enabled} onChange={(e) => setHour(h.weekday, "enabled", e.target.checked ? 1 : 0)} />
              {WEEKDAYS[h.weekday]}
            </label>
            <input type="time" value={h.start_time} disabled={!h.enabled} onChange={(e) => setHour(h.weekday, "start_time", e.target.value)} />
            <span>to</span>
            <input type="time" value={h.end_time} disabled={!h.enabled} onChange={(e) => setHour(h.weekday, "end_time", e.target.value)} />
            <small className="small">{preview(h)}</small>
          </div>
        ))}
        <div className="save-row">
          <button className="btn btn-red" onClick={saveSettings}>Save rules &amp; hours</button>
          {msg && <span className={msg.startsWith("Saved") ? "ok" : "error"}>{msg}</span>}
        </div>
      </div>

      <div className="card">
        <h3>Days off / blocked dates</h3>
        <form className="block-form" onSubmit={addBlock}>
          <input type="date" value={newBlock.date} onChange={(e) => setNewBlock({ ...newBlock, date: e.target.value })} required />
          <input placeholder="Reason (optional)" value={newBlock.reason} onChange={(e) => setNewBlock({ ...newBlock, reason: e.target.value })} />
          <button className="btn-small">Block day</button>
        </form>
        {blocked.length === 0 && <p className="small">No upcoming blocked days.</p>}
        <ul className="blocked-list">
          {blocked.map((b) => (
            <li key={b.date}>
              <span><b>{formatDate(b.date).long}</b>{b.reason && ` — ${b.reason}`}</span>
              <button className="btn-small" onClick={() => removeBlock(b.date)}>Unblock</button>
            </li>
          ))}
        </ul>
        <p className="small">Blocking a day stops new online bookings. Existing appointments that day stay on the Appointments tab.</p>
      </div>
    </div>
  );
}

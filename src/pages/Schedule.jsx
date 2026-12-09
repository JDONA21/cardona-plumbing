import { useEffect, useState } from "react";
import { business, services } from "../config.js";
import { formatDate, formatWindow } from "../lib/format.js";
import "./Schedule.css";

const emptyForm = { name: "", phone: "", email: "", address: "", service: "", notes: "", company: "" };

export default function Schedule() {
  const [days, setDays] = useState([]);
  const [loading, setLoading] = useState(true);
  const [date, setDate] = useState(null);
  const [slot, setSlot] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState("idle"); // idle | sending | done
  const [message, setMessage] = useState("");
  const [booked, setBooked] = useState(null);

  async function loadAvailability() {
    setLoading(true);
    const res = await fetch("/api/schedule/availability?days=21");
    const data = res.ok ? await res.json() : [];
    setDays(data);
    setLoading(false);
    // Default to the first day with an open slot
    setDate((current) => current ?? data.find((d) => d.slots.some((s) => s.available))?.date ?? null);
  }

  useEffect(() => {
    loadAvailability();
  }, []);

  const selectedDay = days.find((d) => d.date === date);

  function update(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  async function submit(e) {
    e.preventDefault();
    if (!slot) return setErrors({ slot: "Pick a time slot" });
    setStatus("sending");
    setErrors({});
    setMessage("");
    try {
      const res = await fetch("/api/schedule/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, date, start_time: slot.start }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 400) {
        setErrors(data.errors || {});
      } else if (res.status === 409) {
        setMessage(data.error);
        setSlot(null);
        await loadAvailability();
      } else if (res.ok) {
        setBooked(data);
        setStatus("done");
        return;
      } else {
        setMessage(`Something went wrong. Please call ${business.phone}.`);
      }
    } catch {
      setMessage(`Something went wrong. Please call ${business.phone}.`);
    }
    setStatus("idle");
  }

  if (status === "done" && booked) {
    return (
      <section className="section container narrow">
        <h1>Request received!</h1>
        <p className="lead-dark">
          You requested {formatDate(booked.date).long}, arrival between {formatWindow(booked.start_time, booked.end_time)}.
        </p>
        <p className="notice">We're holding this time for you. We'll confirm shortly, or send you a few other times if it doesn't work on our end.</p>
        <p>Questions? Call or text <a href={business.phoneHref}>{business.phone}</a>.</p>
      </section>
    );
  }

  return (
    <section className="section container">
      <h1>Book a service visit</h1>
      <p>Pick a day and arrival window. For emergencies, call <a href={business.phoneHref}>{business.phone}</a> now.</p>

      {loading && <p>Loading available times…</p>}
      {!loading && !days.some((d) => d.slots.some((s) => s.available)) && (
        <p>No online slots open right now. Please call <a href={business.phoneHref}>{business.phone}</a>.</p>
      )}

      {!loading && (
        <div className="day-strip" role="listbox" aria-label="Choose a day">
          {days.map((d) => {
            const f = formatDate(d.date);
            const open = d.slots.filter((s) => s.available).length;
            return (
              <button
                key={d.date}
                type="button"
                className={`day ${d.date === date ? "selected" : ""}`}
                disabled={open === 0}
                onClick={() => { setDate(d.date); setSlot(null); }}
              >
                <span className="day-wd">{f.weekday}</span>
                <span className="day-num">{f.day}</span>
                <span className="day-mo">{f.month}</span>
              </button>
            );
          })}
        </div>
      )}

      {selectedDay && (
        <>
          <h2 className="slots-heading">{formatDate(selectedDay.date).long}</h2>
          <div className="slot-grid">
            {selectedDay.slots.map((s) => (
              <button
                key={s.start}
                type="button"
                className={`slot ${slot?.start === s.start ? "selected" : ""}`}
                disabled={!s.available}
                onClick={() => setSlot(s)}
              >
                {formatWindow(s.start, s.end)}
                {!s.available && <small> · taken</small>}
              </button>
            ))}
          </div>
          <p className="small">Times are arrival windows, Mountain Time. We'll confirm your time after you book.</p>
        </>
      )}

      {message && <p className="error">{message}</p>}

      {slot && (
        <form className="form narrow" onSubmit={submit} noValidate>
          <h2>Your details</h2>
          <p className="small">
            {formatDate(date).long}, {formatWindow(slot.start, slot.end)}
          </p>
          <Field label="Name *" error={errors.name}>
            <input name="name" value={form.name} onChange={update} autoComplete="name" />
          </Field>
          <Field label="Phone *" error={errors.phone}>
            <input name="phone" type="tel" value={form.phone} onChange={update} autoComplete="tel" />
          </Field>
          <Field label="Email" error={errors.email}>
            <input name="email" type="email" value={form.email} onChange={update} autoComplete="email" />
          </Field>
          <Field label="Service address *" error={errors.address}>
            <input name="address" value={form.address} onChange={update} autoComplete="street-address" />
          </Field>
          <Field label="Service *" error={errors.service}>
            <select name="service" value={form.service} onChange={update}>
              <option value="">Choose one…</option>
              {services.map((s) => <option key={s.name}>{s.name}</option>)}
              <option>Other</option>
            </select>
          </Field>
          <Field label="What's going on?">
            <textarea name="notes" rows="4" value={form.notes} onChange={update} />
          </Field>
          <input className="hp" name="company" value={form.company} onChange={update} tabIndex="-1" autoComplete="off" aria-hidden="true" />
          {errors.slot && <p className="error">{errors.slot}</p>}
          <button className="btn btn-red" disabled={status === "sending"}>
            {status === "sending" ? "Sending…" : "Request this time"}
          </button>
        </form>
      )}
    </section>
  );
}

function Field({ label, error, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {error && <small className="error">{error}</small>}
    </label>
  );
}

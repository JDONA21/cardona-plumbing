// Customer opens this from the link we text or email when their first time didn't work.
// They tap one of the suggested times and the booking is confirmed.
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { business } from "../config.js";
import { formatDate, formatWindow } from "../lib/format.js";
import "./Schedule.css";

export default function ChooseTime() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(null);

  async function load() {
    setError("");
    const res = await fetch(`/api/schedule/choose/${token}`);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return setError(body.error || "Something went wrong.");
    setData(body);
  }

  useEffect(() => {
    load();
  }, [token]);

  async function confirm() {
    if (!picked) return;
    setSending(true);
    setError("");
    const res = await fetch(`/api/schedule/choose/${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: picked.date, start_time: picked.start_time }),
    });
    const body = await res.json().catch(() => ({}));
    setSending(false);
    if (res.ok) return setDone(body);
    setError(body.error || "Something went wrong.");
    setPicked(null);
    load(); // refresh which times are still open
  }

  const callUs = <a href={business.phoneHref}>{business.phone}</a>;

  // Just confirmed, or already confirmed earlier
  const confirmed = done || (data?.done && data.status === "confirmed" ? data : null);
  if (confirmed) {
    return (
      <section className="section container narrow">
        <h1>You're confirmed!</h1>
        <p className="lead-dark">
          {formatDate(confirmed.date).long}, arrival between {formatWindow(confirmed.start_time, confirmed.end_time)}.
        </p>
        <p>Need to change it? Call or text {callUs}.</p>
      </section>
    );
  }

  return (
    <section className="section container narrow">
      <h1>Pick a new time</h1>

      {!data && !error && <p>Loading…</p>}
      {error && <p className="error">{error}</p>}

      {data?.done && data.status !== "confirmed" && (
        <p>This booking was already updated. Please call or text {callUs} with any questions.</p>
      )}

      {data && !data.done && (
        <>
          <p>
            Hi {data.firstName}, the time you picked for your {data.service.toLowerCase()} visit doesn't work on our end.
            These times are open. Tap the one that works best:
          </p>

          <div className="slot-grid choose-grid">
            {data.options.map((o) => (
              <button
                key={`${o.date} ${o.start_time}`}
                type="button"
                className={`slot ${picked?.date === o.date && picked?.start_time === o.start_time ? "selected" : ""}`}
                disabled={!o.available}
                onClick={() => setPicked(o)}
              >
                {formatDate(o.date).long}
                <br />
                {formatWindow(o.start_time, o.end_time)}
                {!o.available && <small> · taken</small>}
              </button>
            ))}
          </div>

          <div className="hero-actions">
            <button className="btn btn-red" disabled={!picked || sending} onClick={confirm}>
              {sending ? "Confirming…" : "Confirm this time"}
            </button>
          </div>
          <p className="small">None of these work? Call or text {callUs} and we'll find a time.</p>
        </>
      )}
    </section>
  );
}

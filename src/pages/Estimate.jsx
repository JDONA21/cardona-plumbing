import { useCallback, useState } from "react";
import { business, services } from "../config.js";
import PhotoPicker from "../components/PhotoPicker.jsx";

const empty = { name: "", phone: "", email: "", address: "", service: "", message: "", company: "" };

export default function Estimate() {
  const [form, setForm] = useState(empty);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState("idle"); // idle | sending | sent | error
  const [photos, setPhotos] = useState({ keys: [], uploading: false });
  const [pickerKey, setPickerKey] = useState(0); // bump to reset the photo picker
  const onPhotosChange = useCallback((p) => setPhotos(p), []);

  function update(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  async function submit(e) {
    e.preventDefault();
    setStatus("sending");
    setErrors({});
    try {
      const res = await fetch("/api/estimates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, photos: photos.keys }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 400) {
        setErrors(data.errors || {});
        setStatus("idle");
        return;
      }
      if (!res.ok) throw new Error();
      setStatus("sent");
      setForm(empty);
      setPickerKey((k) => k + 1);
    } catch {
      setStatus("error");
    }
  }

  if (status === "sent") {
    return (
      <section className="section container narrow">
        <h1>Thanks! We got your request.</h1>
        <p>We'll reach out soon. For anything urgent, call <a href={business.phoneHref}>{business.phone}</a>.</p>
        <p className="notice">{business.depositPolicy}</p>
      </section>
    );
  }

  return (
    <section className="section container narrow">
      <h1>Request a free estimate</h1>
      <p>Tell us what's going on. For emergencies, call <a href={business.phoneHref}>{business.phone}</a>.</p>
      <p className="notice">{business.depositPolicy}</p>

      <form className="form" onSubmit={submit} noValidate>
        <Field label="Name *" error={errors.name}>
          <input name="name" value={form.name} onChange={update} autoComplete="name" required />
        </Field>
        <Field label="Phone *" error={errors.phone}>
          <input name="phone" type="tel" value={form.phone} onChange={update} autoComplete="tel" required />
        </Field>
        <Field label="Email" error={errors.email}>
          <input name="email" type="email" value={form.email} onChange={update} autoComplete="email" />
        </Field>
        <Field label="Address">
          <input name="address" value={form.address} onChange={update} autoComplete="street-address" />
        </Field>
        <Field label="Service *" error={errors.service}>
          <select name="service" value={form.service} onChange={update} required>
            <option value="">Choose one…</option>
            {services.map((s) => <option key={s.name}>{s.name}</option>)}
            <option>Other</option>
          </select>
        </Field>
        <Field label="Details">
          <textarea name="message" rows="5" value={form.message} onChange={update} placeholder="What's happening, and when works for you?" />
        </Field>

        <PhotoPicker key={pickerKey} onChange={onPhotosChange} />

        {/* Honeypot for bots — hidden from people */}
        <input className="hp" name="company" value={form.company} onChange={update} tabIndex="-1" autoComplete="off" aria-hidden="true" />

        {status === "error" && <p className="error">Something went wrong. Please call {business.phone}.</p>}
        <button className="btn btn-red" disabled={status === "sending" || photos.uploading}>
          {photos.uploading ? "Uploading photos…" : status === "sending" ? "Sending…" : "Send request"}
        </button>
      </form>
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

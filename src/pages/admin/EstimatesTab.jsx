import { useEffect, useState, useCallback } from "react";

const STATUSES = ["new", "contacted", "quoted", "won", "lost"];

export default function EstimatesTab({ onCreateQuote }) {
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState("");
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState(null);

  const load = useCallback(async () => {
    setError("");
    const params = new URLSearchParams();
    if (filter) params.set("status", filter);
    if (q) params.set("q", q);
    const res = await fetch(`/api/admin/estimates?${params}`);
    if (!res.ok) {
      setError(res.status === 401 || res.status === 403 ? "You don't have access." : "Couldn't load estimates.");
      return;
    }
    setRows(await res.json());
  }, [filter, q]);

  useEffect(() => {
    load();
  }, [load]);

  async function remove(r) {
    if (!window.confirm(`Delete ${r.name}'s estimate request${r.photos?.length ? " and its photos" : ""}? This can't be undone.`)) return;
    const res = await fetch(`/api/admin/estimates/${r.id}`, { method: "DELETE" });
    if (res.ok) {
      setRows((rs) => rs.filter((x) => x.id !== r.id));
      setOpen(null);
    } else {
      const data = await res.json().catch(() => ({}));
      window.alert(data.error || "Couldn't delete it.");
    }
  }

  async function save(id, changes) {
    const res = await fetch(`/api/admin/estimates/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(changes),
    });
    if (res.ok) {
      const updated = await res.json();
      setRows((rs) => rs.map((r) => (r.id === id ? updated : r)));
    }
  }

  return (
    <div>
      <div className="admin-filters">
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <input placeholder="Search name, phone, email, address" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {error && <p className="error">{error}</p>}
      {!error && rows.length === 0 && <p>No estimate requests yet.</p>}

      <div className="admin-list">
        {rows.map((r) => (
          <div className="card admin-row" key={r.id}>
            <button className="row-summary" onClick={() => setOpen(open === r.id ? null : r.id)}>
              <span className={`pill pill-${r.status}`}>{r.status}</span>
              <b>{r.name}</b>
              <span>{r.service}</span>
              {r.photos?.length > 0 && <span className="small">📷 {r.photos.length}</span>}
              <span className="small">{new Date(r.created_at + "Z").toLocaleString()}</span>
            </button>

            {open === r.id && (
              <div className="row-detail">
                <p><a href={`tel:${r.phone}`}>{r.phone}</a>{r.email && <> · <a href={`mailto:${r.email}`}>{r.email}</a></>}</p>
                {r.address && <p>{r.address}</p>}
                {r.message && <p className="message">{r.message}</p>}
                {r.photos?.length > 0 && (
                  <div className="admin-photos">
                    {r.photos.map((key) => {
                      const src = `/api/admin/photo?key=${encodeURIComponent(key)}`;
                      return (
                        <a key={key} href={src} target="_blank" rel="noreferrer" title="Open full size">
                          <img src={src} alt="Customer photo" loading="lazy" />
                        </a>
                      );
                    })}
                  </div>
                )}
                {onCreateQuote && (
                  <div className="hero-actions">
                    <button className="btn btn-red" onClick={() => onCreateQuote(r)}>Create quote</button>
                  </div>
                )}
                {r.status !== "won" && (
                  <div className="danger-row">
                    <button className="btn-danger" onClick={() => remove(r)}>Delete request{r.photos?.length ? " and photos" : ""}</button>
                  </div>
                )}
                <label className="field">
                  <span>Status</span>
                  <select value={r.status} onChange={(e) => save(r.id, { status: e.target.value })}>
                    {STATUSES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>Notes (admins only)</span>
                  <textarea
                    rows="3"
                    defaultValue={r.admin_notes || ""}
                    onBlur={(e) => e.target.value !== (r.admin_notes || "") && save(r.id, { admin_notes: e.target.value })}
                  />
                </label>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

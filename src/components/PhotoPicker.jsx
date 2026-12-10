// "Add photos" for the estimate form. Each photo is shrunk and uploaded right away,
// so submitting the form is quick. Reports the uploaded keys back to the form.
import { useEffect, useRef, useState } from "react";
import { shrinkPhoto } from "../lib/shrinkPhoto.js";
import "./PhotoPicker.css";

export const MAX_PHOTOS = 5;

export default function PhotoPicker({ onChange }) {
  const [photos, setPhotos] = useState([]); // { id, preview, status: "uploading" | "done" | "error", key, error }
  const inputRef = useRef(null);

  // Tell the form which photos are uploaded, and whether any are still going
  useEffect(() => {
    onChange({
      keys: photos.filter((p) => p.status === "done").map((p) => p.key),
      uploading: photos.some((p) => p.status === "uploading"),
    });
  }, [photos, onChange]);

  // Free the preview images when the component goes away
  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  function update(id, changes) {
    setPhotos((ps) => ps.map((p) => (p.id === id ? { ...p, ...changes } : p)));
  }

  async function upload(id, file) {
    try {
      const body = await shrinkPhoto(file);
      const res = await fetch("/api/uploads/photo", {
        method: "POST",
        headers: { "Content-Type": body.type || "application/octet-stream" },
        body,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Upload failed");
      update(id, { status: "done", key: data.key });
    } catch (err) {
      update(id, { status: "error", error: err.message || "Upload failed" });
    }
  }

  function pick(e) {
    const room = MAX_PHOTOS - photos.length;
    const files = Array.from(e.target.files || []).slice(0, room);
    e.target.value = ""; // let them pick the same file again later
    const added = files.map((file) => ({
      id: crypto.randomUUID(),
      preview: URL.createObjectURL(file),
      status: "uploading",
    }));
    setPhotos((ps) => [...ps, ...added]);
    added.forEach((p, i) => upload(p.id, files[i]));
  }

  function remove(id) {
    setPhotos((ps) => {
      const p = ps.find((x) => x.id === id);
      if (p) URL.revokeObjectURL(p.preview);
      return ps.filter((x) => x.id !== id);
    });
  }

  return (
    <div className="field">
      <span>Photos (optional)</span>
      <small className="small">Snap the leak, the drain, or the label on your water heater. Up to {MAX_PHOTOS} photos.</small>

      {photos.length > 0 && (
        <div className="photo-grid">
          {photos.map((p) => (
            <div key={p.id} className={`photo-tile ${p.status}`}>
              <img src={p.preview} alt="" />
              {p.status === "uploading" && <span className="photo-badge">Uploading…</span>}
              {p.status === "error" && <span className="photo-badge error-badge" title={p.error}>Didn't upload</span>}
              <button type="button" className="photo-remove" aria-label="Remove photo" onClick={() => remove(p.id)}>×</button>
            </div>
          ))}
        </div>
      )}

      {photos.some((p) => p.status === "error") && (
        <small className="error">{photos.find((p) => p.status === "error").error.replace(/\.$/, "")}. Remove it and try another photo.</small>
      )}

      {photos.length < MAX_PHOTOS && (
        <div>
          <button type="button" className="btn-small photo-add" onClick={() => inputRef.current?.click()}>
            📷 {photos.length ? "Add more photos" : "Add photos"}
          </button>
          <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={pick} />
        </div>
      )}
    </div>
  );
}

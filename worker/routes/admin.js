import { Router } from "express";
import { db, env } from "../db.js";
import { PHOTO_KEY_RE } from "./uploads.js";

const router = Router();
const STATUSES = ["new", "contacted", "quoted", "won", "lost"];

// GET /api/admin/me — who is logged in
router.get("/me", (req, res) => {
  res.json({ email: req.adminEmail });
});

// GET /api/admin/estimates?status=new&q=smith
router.get("/estimates", async (req, res, next) => {
  try {
    const { status, q } = req.query;
    const where = [];
    const params = [];

    if (status && STATUSES.includes(status)) {
      where.push("status = ?");
      params.push(status);
    }
    if (q) {
      where.push("(name LIKE ? OR phone LIKE ? OR email LIKE ? OR address LIKE ?)");
      const like = `%${String(q).slice(0, 100)}%`;
      params.push(like, like, like, like);
    }

    const sql = `SELECT * FROM estimates
                 ${where.length ? "WHERE " + where.join(" AND ") : ""}
                 ORDER BY created_at DESC LIMIT 200`;
    const { results } = await db().prepare(sql).bind(...params).all();

    // Attach each request's photo keys
    if (results.length) {
      const ids = results.map((r) => r.id);
      const photos = await db()
        .prepare(`SELECT estimate_id, r2_key FROM estimate_photos WHERE estimate_id IN (${ids.map(() => "?").join(", ")}) ORDER BY id`)
        .bind(...ids)
        .all();
      const byEstimate = {};
      for (const p of photos.results) (byEstimate[p.estimate_id] ??= []).push(p.r2_key);
      results.forEach((r) => (r.photos = byEstimate[r.id] ?? []));
    }
    res.json(results);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/estimates/:id — update status and/or notes
router.patch("/estimates/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "Bad id" });

    const { status, admin_notes } = req.body ?? {};
    if (status !== undefined && !STATUSES.includes(status)) {
      return res.status(400).json({ error: "Bad status" });
    }

    const row = await db()
      .prepare(
        `UPDATE estimates
         SET status = COALESCE(?, status),
             admin_notes = COALESCE(?, admin_notes),
             updated_at = datetime('now')
         WHERE id = ? RETURNING *`
      )
      .bind(status ?? null, typeof admin_notes === "string" ? admin_notes.slice(0, 4000) : null, id)
      .first();

    if (!row) return res.status(404).json({ error: "Not found" });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/photo?key=estimates/...  (admins only: sends the photo from R2)
router.get("/photo", async (req, res, next) => {
  try {
    const key = String(req.query.key ?? "");
    if (!PHOTO_KEY_RE.test(key) || !env.PHOTOS) return res.status(404).end();
    const obj = await env.PHOTOS.get(key);
    if (!obj) return res.status(404).end();
    res.set("Content-Type", obj.httpMetadata?.contentType || "application/octet-stream");
    res.set("Cache-Control", "private, max-age=86400");
    res.send(Buffer.from(await obj.arrayBuffer()));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/estimates/:id  (not Won ones; also deletes its photos)
router.delete("/estimates/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const est = await db().prepare("SELECT status FROM estimates WHERE id = ?").bind(id).first();
    if (!est) return res.status(404).json({ error: "Not found" });
    if (est.status === "won") return res.status(400).json({ error: "Won requests are kept with the job's records." });

    const { results: photos } = await db().prepare("SELECT r2_key FROM estimate_photos WHERE estimate_id = ?").bind(id).all();
    if (photos.length && env.PHOTOS) await env.PHOTOS.delete(photos.map((p) => p.r2_key));

    await db().batch([
      db().prepare("DELETE FROM estimate_photos WHERE estimate_id = ?").bind(id),
      db().prepare("UPDATE quotes SET estimate_id = NULL WHERE estimate_id = ?").bind(id), // keep any quotes, just unlink
      db().prepare("DELETE FROM estimates WHERE id = ?").bind(id),
    ]);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;

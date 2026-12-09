import { Router } from "express";
import { db } from "../db.js";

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

export default router;

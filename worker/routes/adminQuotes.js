// Admin quote builder API (mounted under /api/admin, so requireAdmin already ran)
import { Router } from "express";
import { db, env } from "../db.js";
import { cleanItems, computeTotals } from "../lib/quoteMath.js";
import { sendQuoteToCustomer } from "../lib/email.js";

const router = Router();

function clean(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function parseQuote(row) {
  if (!row) return row;
  return { ...row, items: JSON.parse(row.items || "[]") };
}

// Validate the editor's form. Returns { fields } or { error }.
function readForm(body) {
  try {
    const items = cleanItems(body?.items ?? []);
    const taxRateBp = Math.round(Number(body?.tax_rate_bp ?? 0));
    if (!Number.isInteger(taxRateBp) || taxRateBp < 0 || taxRateBp > 2500) throw "Tax rate must be between 0% and 25%";
    const name = clean(body?.name, 100);
    if (!name) throw "Customer name is required";
    const email = clean(body?.email, 200);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw "Check the customer's email";
    return {
      fields: {
        name,
        phone: clean(body?.phone, 30),
        email,
        address: clean(body?.address, 200),
        title: clean(body?.title, 150),
        notes: clean(body?.notes, 3000),
        items,
        tax_rate_bp: taxRateBp,
        deposit_required: body?.deposit_required ? 1 : 0,
        ...computeTotals(items, taxRateBp),
      },
    };
  } catch (msg) {
    if (typeof msg === "string") return { error: msg };
    throw msg;
  }
}

// GET /api/admin/quotes?status=draft
router.get("/quotes", async (req, res, next) => {
  try {
    const { status } = req.query;
    const valid = ["draft", "sent", "approved", "declined"].includes(status);
    const { results } = await db()
      .prepare(
        `SELECT id, estimate_id, name, title, status, payment_status, total_cents, sent_at, responded_at, created_at, updated_at
         FROM quotes ${valid ? "WHERE status = ?" : ""}
         ORDER BY created_at DESC LIMIT 200`
      )
      .bind(...(valid ? [status] : []))
      .all();
    res.json(results);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/quotes/:id
router.get("/quotes/:id", async (req, res, next) => {
  try {
    const row = await db().prepare("SELECT * FROM quotes WHERE id = ?").bind(Number(req.params.id)).first();
    if (!row) return res.status(404).json({ error: "Not found" });
    res.json(parseQuote(row));
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/quotes: create a draft
router.post("/quotes", async (req, res, next) => {
  try {
    const { fields, error } = readForm(req.body);
    if (error) return res.status(400).json({ error });
    const estimateId = Number.isInteger(req.body?.estimate_id) ? req.body.estimate_id : null;

    const row = await db()
      .prepare(
        `INSERT INTO quotes (estimate_id, name, phone, email, address, title, notes, items, tax_rate_bp,
                             subtotal_cents, tax_cents, total_cents, deposit_required)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`
      )
      .bind(
        estimateId, fields.name, fields.phone, fields.email, fields.address, fields.title, fields.notes,
        JSON.stringify(fields.items), fields.tax_rate_bp, fields.subtotal_cents, fields.tax_cents, fields.total_cents,
        fields.deposit_required
      )
      .first();
    res.status(201).json(parseQuote(row));
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/quotes/:id: save changes (not allowed once the customer has answered)
router.put("/quotes/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const current = await db().prepare("SELECT status FROM quotes WHERE id = ?").bind(id).first();
    if (!current) return res.status(404).json({ error: "Not found" });
    if (current.status === "approved" || current.status === "declined") {
      return res.status(400).json({ error: "The customer already responded to this quote. Duplicate it to make changes." });
    }

    const { fields, error } = readForm(req.body);
    if (error) return res.status(400).json({ error });

    const row = await db()
      .prepare(
        `UPDATE quotes SET name = ?, phone = ?, email = ?, address = ?, title = ?, notes = ?, items = ?, tax_rate_bp = ?,
                subtotal_cents = ?, tax_cents = ?, total_cents = ?, deposit_required = ?, updated_at = datetime('now')
         WHERE id = ? RETURNING *`
      )
      .bind(
        fields.name, fields.phone, fields.email, fields.address, fields.title, fields.notes, JSON.stringify(fields.items),
        fields.tax_rate_bp, fields.subtotal_cents, fields.tax_cents, fields.total_cents, fields.deposit_required, id
      )
      .first();
    res.json(parseQuote(row));
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/quotes/:id/send: give it a customer link, mark sent, email if possible
router.post("/quotes/:id/send", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const quote = parseQuote(await db().prepare("SELECT * FROM quotes WHERE id = ?").bind(id).first());
    if (!quote) return res.status(404).json({ error: "Not found" });
    if (quote.status === "approved" || quote.status === "declined") {
      return res.status(400).json({ error: "The customer already responded to this quote." });
    }
    if (quote.items.length === 0) return res.status(400).json({ error: "Add at least one line item before sending." });

    const token = quote.view_token ?? crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
    const row = parseQuote(
      await db()
        .prepare(
          `UPDATE quotes SET status = 'sent', view_token = ?, sent_at = datetime('now'), updated_at = datetime('now')
           WHERE id = ? RETURNING *`
        )
        .bind(token, id)
        .first()
    );

    // Move the original estimate request along, if this quote came from one
    if (row.estimate_id) {
      await db()
        .prepare("UPDATE estimates SET status = 'quoted', updated_at = datetime('now') WHERE id = ? AND status IN ('new', 'contacted')")
        .bind(row.estimate_id)
        .run();
    }

    const link = `${env.SITE_URL || `https://${req.get("host")}`}/quote/${token}`;
    let emailed = false;
    if (row.email && env.RESEND_API_KEY) {
      try {
        await sendQuoteToCustomer(row, link, env.BUSINESS_NAME, env.BUSINESS_PHONE);
        emailed = true;
      } catch (emailErr) {
        console.error("Quote email failed:", emailErr);
      }
    }

    res.json({ ...row, link, emailed });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/quotes/:id  (approved quotes are kept: they're the record of the job and payment)
router.delete("/quotes/:id", async (req, res, next) => {
  try {
    const result = await db()
      .prepare("DELETE FROM quotes WHERE id = ? AND status != 'approved'")
      .bind(Number(req.params.id))
      .run();
    if (!result.meta.changes) return res.status(400).json({ error: "Approved quotes are kept for your records and can't be deleted." });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/quotes/:id/payment  { payment_status: "unpaid" | "deposit_paid" | "paid" }
router.post("/quotes/:id/payment", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const status = req.body?.payment_status;
    if (!["unpaid", "deposit_paid", "paid"].includes(status)) return res.status(400).json({ error: "Bad payment status" });

    const quote = await db().prepare("SELECT status, deposit_required FROM quotes WHERE id = ?").bind(id).first();
    if (!quote) return res.status(404).json({ error: "Not found" });
    if (quote.status === "draft") return res.status(400).json({ error: "Send the quote before marking it paid." });
    if (status === "deposit_paid" && !quote.deposit_required) return res.status(400).json({ error: "This quote doesn't have a deposit." });

    const row = await db()
      .prepare(
        `UPDATE quotes
         SET payment_status = ?1,
             deposit_paid_at = CASE WHEN ?1 IN ('deposit_paid', 'paid') THEN COALESCE(deposit_paid_at, CASE WHEN deposit_required THEN datetime('now') END) ELSE NULL END,
             paid_at = CASE WHEN ?1 = 'paid' THEN COALESCE(paid_at, datetime('now')) ELSE NULL END,
             updated_at = datetime('now')
         WHERE id = ?2 RETURNING *`
      )
      .bind(status, id)
      .first();
    res.json(parseQuote(row));
  } catch (err) {
    next(err);
  }
});

export default router;

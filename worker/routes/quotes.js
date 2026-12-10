// Public quote page API: the customer opens their link, then approves or declines.
import { Router } from "express";
import { db } from "../db.js";
import { sendQuoteResponseToBusiness } from "../lib/email.js";

const router = Router();

async function findByToken(token) {
  if (typeof token !== "string" || token.length < 20) return null;
  const row = await db().prepare("SELECT * FROM quotes WHERE view_token = ?").bind(token).first();
  return row ? { ...row, items: JSON.parse(row.items || "[]") } : null;
}

// Only what the customer should see
function publicView(q) {
  return {
    number: q.id,
    name: q.name,
    address: q.address,
    title: q.title,
    items: q.items,
    notes: q.notes,
    tax_rate_bp: q.tax_rate_bp,
    subtotal_cents: q.subtotal_cents,
    tax_cents: q.tax_cents,
    total_cents: q.total_cents,
    deposit_required: !!q.deposit_required,
    deposit_cents: q.deposit_required ? Math.round(q.total_cents / 2) : 0,
    status: q.status,
    sent_at: q.sent_at,
    responded_at: q.responded_at,
    approved_name: q.approved_name,
    payment_status: q.payment_status,
    deposit_paid_at: q.deposit_paid_at,
    paid_at: q.paid_at,
  };
}

// GET /api/quotes/:token
router.get("/:token", async (req, res, next) => {
  try {
    const q = await findByToken(req.params.token);
    if (!q || q.status === "draft") return res.status(404).json({ error: "This quote link isn't valid." });
    res.json(publicView(q));
  } catch (err) {
    next(err);
  }
});

// POST /api/quotes/:token/approve  { name }
router.post("/:token/approve", async (req, res, next) => {
  try {
    const q = await findByToken(req.params.token);
    if (!q || q.status === "draft") return res.status(404).json({ error: "This quote link isn't valid." });

    const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 100) : "";
    if (name.length < 2) return res.status(400).json({ error: "Type your full name to approve." });

    // Only a quote that's still waiting can be approved (one statement, so a double-click can't approve twice)
    const row = await db()
      .prepare(
        `UPDATE quotes SET status = 'approved', approved_name = ?, responded_at = datetime('now'), updated_at = datetime('now')
         WHERE id = ? AND status = 'sent' RETURNING *`
      )
      .bind(name, q.id)
      .first();
    if (!row) return res.status(409).json({ error: "This quote was already answered." });

    if (row.estimate_id) {
      await db().prepare("UPDATE estimates SET status = 'won', updated_at = datetime('now') WHERE id = ?").bind(row.estimate_id).run();
    }

    try {
      await sendQuoteResponseToBusiness({ ...row, items: q.items }, "approved");
    } catch (emailErr) {
      console.error("Quote approval email failed:", emailErr);
    }

    res.json(publicView({ ...row, items: q.items }));
  } catch (err) {
    next(err);
  }
});

// POST /api/quotes/:token/decline  { reason? }
router.post("/:token/decline", async (req, res, next) => {
  try {
    const q = await findByToken(req.params.token);
    if (!q || q.status === "draft") return res.status(404).json({ error: "This quote link isn't valid." });

    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 1000) : "";
    const row = await db()
      .prepare(
        `UPDATE quotes SET status = 'declined', decline_reason = ?, responded_at = datetime('now'), updated_at = datetime('now')
         WHERE id = ? AND status = 'sent' RETURNING *`
      )
      .bind(reason || null, q.id)
      .first();
    if (!row) return res.status(409).json({ error: "This quote was already answered." });

    try {
      await sendQuoteResponseToBusiness({ ...row, items: q.items }, "declined");
    } catch (emailErr) {
      console.error("Quote decline email failed:", emailErr);
    }

    res.json(publicView({ ...row, items: q.items }));
  } catch (err) {
    next(err);
  }
});

export default router;

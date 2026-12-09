// Admin scheduling API (mounted under /api/admin, so requireAdmin already ran)
import { Router } from "express";
import { db, env } from "../db.js";
import { loadScheduleConfig, getAvailability } from "../lib/slots.js";
import { sendCustomerConfirmed, sendCustomerOptions } from "../lib/email.js";
import { DATE_RE, TIME_RE, toMinutes, nowLocal, addDays } from "../lib/time.js";

const router = Router();
const APPT_STATUSES = ["booked", "confirmed", "completed", "cancelled", "no_show"];

// ---------- Settings + weekly hours ----------

// GET /api/admin/schedule/settings
router.get("/schedule/settings", async (req, res, next) => {
  try {
    res.json(await loadScheduleConfig());
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/schedule/settings  { settings: {...}, hours: [{weekday, enabled, start_time, end_time}] }
router.put("/schedule/settings", async (req, res, next) => {
  try {
    const s = req.body?.settings ?? {};
    const hours = Array.isArray(req.body?.hours) ? req.body.hours : [];

    const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
    if (!int(s.slot_minutes, 15, 480) || !int(s.capacity, 1, 20) ||
        !int(s.booking_window_days, 1, 365) || !int(s.min_notice_hours, 0, 168)) {
      return res.status(400).json({ error: "Settings out of range" });
    }
    for (const h of hours) {
      if (!int(h.weekday, 0, 6) || !TIME_RE.test(h.start_time) || !TIME_RE.test(h.end_time) ||
          toMinutes(h.end_time) <= toMinutes(h.start_time)) {
        return res.status(400).json({ error: "Check the open/close times (close must be after open)" });
      }
    }

    // D1 batch = all statements succeed or none do
    await db().batch([
      db()
        .prepare(`UPDATE schedule_settings SET slot_minutes = ?, capacity = ?, booking_window_days = ?, min_notice_hours = ? WHERE id = 1`)
        .bind(s.slot_minutes, s.capacity, s.booking_window_days, s.min_notice_hours),
      ...hours.map((h) =>
        db()
          .prepare(`UPDATE weekly_hours SET enabled = ?, start_time = ?, end_time = ? WHERE weekday = ?`)
          .bind(h.enabled ? 1 : 0, h.start_time, h.end_time, h.weekday)
      ),
    ]);

    res.json(await loadScheduleConfig());
  } catch (err) {
    next(err);
  }
});

// ---------- Blocked dates ----------

router.get("/schedule/blocked", async (req, res, next) => {
  try {
    const { results } = await db()
      .prepare("SELECT * FROM blocked_dates WHERE date >= ? ORDER BY date")
      .bind(nowLocal().date)
      .all();
    res.json(results);
  } catch (err) {
    next(err);
  }
});

router.post("/schedule/blocked", async (req, res, next) => {
  try {
    const date = req.body?.date;
    const reason = typeof req.body?.reason === "string" ? req.body.reason.slice(0, 200) : null;
    if (!DATE_RE.test(date ?? "")) return res.status(400).json({ error: "Bad date" });
    await db()
      .prepare("INSERT INTO blocked_dates (date, reason) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET reason = excluded.reason")
      .bind(date, reason)
      .run();
    res.status(201).json({ date, reason });
  } catch (err) {
    next(err);
  }
});

router.delete("/schedule/blocked/:date", async (req, res, next) => {
  try {
    await db().prepare("DELETE FROM blocked_dates WHERE date = ?").bind(req.params.date).run();
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// ---------- Appointments ----------

// GET /api/admin/appointments?from=YYYY-MM-DD&to=YYYY-MM-DD  (defaults: today + 14 days)
router.get("/appointments", async (req, res, next) => {
  try {
    const today = nowLocal().date;
    const from = DATE_RE.test(req.query.from ?? "") ? req.query.from : today;
    const to = DATE_RE.test(req.query.to ?? "") ? req.query.to : addDays(from, 14);
    const { results } = await db()
      .prepare("SELECT * FROM appointments WHERE date BETWEEN ? AND ? ORDER BY date, start_time")
      .bind(from, to)
      .all();
    res.json(results);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/appointments/:id  { status?, admin_notes? }
// Changing the status clears any suggested times (the admin has decided).
router.patch("/appointments/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "Bad id" });
    const { status, admin_notes } = req.body ?? {};
    if (status !== undefined && !APPT_STATUSES.includes(status)) {
      return res.status(400).json({ error: "Bad status" });
    }

    const before = await db().prepare("SELECT status FROM appointments WHERE id = ?").bind(id).first();
    if (!before) return res.status(404).json({ error: "Not found" });

    const row = await db()
      .prepare(
        `UPDATE appointments
         SET status = COALESCE(?1, status),
             admin_notes = COALESCE(?2, admin_notes),
             proposed_slots = CASE WHEN ?1 IS NULL THEN proposed_slots ELSE NULL END,
             confirmed_at = CASE WHEN ?1 = 'confirmed' AND confirmed_at IS NULL THEN datetime('now') ELSE confirmed_at END,
             updated_at = datetime('now')
         WHERE id = ?3 RETURNING *`
      )
      .bind(status ?? null, typeof admin_notes === "string" ? admin_notes.slice(0, 4000) : null, id)
      .first();

    // Let the customer know when their pending booking gets confirmed
    if (status === "confirmed" && before.status !== "confirmed") {
      try {
        await sendCustomerConfirmed(row, env.BUSINESS_NAME, env.BUSINESS_PHONE);
      } catch (emailErr) {
        console.error("Confirmation email failed:", emailErr);
      }
    }

    res.json(row);
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/appointments/:id/propose  { slots: [{ date, start_time }, ...] } (1 to 3)
// Releases the original time and gives the customer a link to pick one of these instead.
router.post("/appointments/:id/propose", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "Bad id" });

    const appt = await db().prepare("SELECT * FROM appointments WHERE id = ?").bind(id).first();
    if (!appt) return res.status(404).json({ error: "Not found" });
    if (appt.status !== "booked") {
      return res.status(400).json({ error: "You can only suggest times for pending bookings." });
    }

    const picks = Array.isArray(req.body?.slots) ? req.body.slots : [];
    if (picks.length < 1 || picks.length > 3) {
      return res.status(400).json({ error: "Pick 1 to 3 times." });
    }

    const options = [];
    for (const p of picks) {
      if (!DATE_RE.test(p?.date ?? "") || !TIME_RE.test(p?.start_time ?? "")) {
        return res.status(400).json({ error: "Bad time slot" });
      }
      const { days } = await getAvailability(p.date, 1);
      const slot = days[0].slots.find((s) => s.start === p.start_time);
      if (!slot?.available) {
        return res.status(409).json({ error: `${p.date} ${p.start_time} isn't open anymore. Pick another.` });
      }
      options.push({ date: p.date, start_time: slot.start, end_time: slot.end });
    }

    const token = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
    const row = await db()
      .prepare(
        `UPDATE appointments
         SET proposed_slots = ?, choice_token = ?, updated_at = datetime('now')
         WHERE id = ? RETURNING *`
      )
      .bind(JSON.stringify(options), token, id)
      .first();

    const siteUrl = env.SITE_URL || `https://${req.get("host")}`;
    const link = `${siteUrl}/choose/${token}`;

    let emailed = false;
    try {
      if (row.email) {
        await sendCustomerOptions(row, link, options, env.BUSINESS_NAME, env.BUSINESS_PHONE);
        emailed = Boolean(env.RESEND_API_KEY);
      }
    } catch (emailErr) {
      console.error("Options email failed:", emailErr);
    }

    res.json({ ...row, link, emailed });
  } catch (err) {
    next(err);
  }
});

export default router;

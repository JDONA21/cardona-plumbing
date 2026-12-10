// Admin scheduling API (mounted under /api/admin, so requireAdmin already ran)
import { Router } from "express";
import { db, env } from "../db.js";
import { loadScheduleConfig, getAvailability, slotsForHours, HOLDS_SLOT } from "../lib/slots.js";
import { sendCustomerConfirmed, sendCustomerOptions, sendCustomerRescheduled } from "../lib/email.js";
import { DATE_RE, TIME_RE, toMinutes, nowLocal, addDays, weekday } from "../lib/time.js";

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
             completed_at = CASE WHEN ?1 = 'completed' AND completed_at IS NULL THEN datetime('now') ELSE completed_at END,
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

// ---------- Admin-created appointments ----------
// Admins aren't held to the customer rules (minimum notice, booking window, blocked days),
// so this shows every slot from the weekly hours with how many jobs are already in it.

// GET /api/admin/schedule/day?date=YYYY-MM-DD
router.get("/schedule/day", async (req, res, next) => {
  try {
    const date = req.query.date;
    if (!DATE_RE.test(date ?? "")) return res.status(400).json({ error: "Bad date" });

    const { settings, hours } = await loadScheduleConfig();
    const [blocked, booked] = await Promise.all([
      db().prepare("SELECT reason FROM blocked_dates WHERE date = ?").bind(date).first(),
      db()
        .prepare(`SELECT start_time, COUNT(*) AS n FROM appointments WHERE date = ? AND ${HOLDS_SLOT} GROUP BY start_time`)
        .bind(date)
        .all(),
    ]);
    const taken = new Map(booked.results.map((r) => [r.start_time, r.n]));
    const dayHours = hours[weekday(date)];

    res.json({
      date,
      open: !!dayHours?.enabled,
      blocked: blocked ? { reason: blocked.reason } : null,
      capacity: settings.capacity,
      slots: slotsForHours({ ...dayHours, enabled: 1 }, settings.slot_minutes).map((s) => ({
        ...s,
        taken: taken.get(s.start) ?? 0,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/appointments
// { date, start_time, end_time, name, phone, email, address, service, notes, status, notify, allow_overbook }
router.post("/appointments", async (req, res, next) => {
  try {
    const b = req.body ?? {};
    const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const appt = {
      date: str(b.date, 10),
      start_time: str(b.start_time, 5),
      end_time: str(b.end_time, 5),
      name: str(b.name, 100),
      phone: str(b.phone, 30),
      email: str(b.email, 200),
      address: str(b.address, 200),
      service: str(b.service, 100),
      notes: str(b.notes, 2000),
      status: b.status === "booked" ? "booked" : "confirmed",
    };

    if (!DATE_RE.test(appt.date)) return res.status(400).json({ error: "Pick a date." });
    if (!TIME_RE.test(appt.start_time) || !TIME_RE.test(appt.end_time)) return res.status(400).json({ error: "Pick a time." });
    if (toMinutes(appt.end_time) <= toMinutes(appt.start_time)) return res.status(400).json({ error: "End time must be after start time." });
    if (!appt.name) return res.status(400).json({ error: "Customer name is required." });
    if (!appt.phone && !appt.email) return res.status(400).json({ error: "Add a phone number or email for the customer." });
    if (appt.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(appt.email)) return res.status(400).json({ error: "Check the customer's email." });
    if (!appt.address) return res.status(400).json({ error: "Service address is required." });
    if (!appt.service) return res.status(400).json({ error: "Pick a service." });

    // Full slot? Only book it if the admin said to double-book on purpose.
    const { settings } = await loadScheduleConfig();
    const { n } = await db()
      .prepare(`SELECT COUNT(*) AS n FROM appointments WHERE date = ? AND start_time = ? AND ${HOLDS_SLOT}`)
      .bind(appt.date, appt.start_time)
      .first();
    if (n >= settings.capacity && !b.allow_overbook) {
      return res.status(409).json({ error: "That slot is already full.", full: true });
    }

    const row = await db()
      .prepare(
        `INSERT INTO appointments (date, start_time, end_time, name, phone, email, address, service, notes, status, confirmed_at, admin_notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'confirmed' THEN datetime('now') END, ?)
         RETURNING *`
      )
      .bind(
        appt.date, appt.start_time, appt.end_time, appt.name, appt.phone, appt.email, appt.address, appt.service, appt.notes,
        appt.status, appt.status, `Added by ${req.adminEmail}`
      )
      .first();

    let emailed = false;
    if (b.notify && row.email && row.status === "confirmed" && env.RESEND_API_KEY) {
      try {
        await sendCustomerConfirmed(row, env.BUSINESS_NAME, env.BUSINESS_PHONE);
        emailed = true;
      } catch (emailErr) {
        console.error("Confirmation email failed:", emailErr);
      }
    }

    res.status(201).json({ ...row, emailed });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/appointments/:id/move  { date, start_time, end_time, allow_overbook }
// Used by drag-and-drop on the calendar and the "Move…" button. Doesn't email anyone by itself.
router.post("/appointments/:id/move", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { date, start_time, end_time, allow_overbook } = req.body ?? {};
    if (!Number.isInteger(id)) return res.status(400).json({ error: "Bad id" });
    if (!DATE_RE.test(date ?? "") || !TIME_RE.test(start_time ?? "") || !TIME_RE.test(end_time ?? "")) {
      return res.status(400).json({ error: "Pick a day and time." });
    }
    if (toMinutes(end_time) <= toMinutes(start_time)) return res.status(400).json({ error: "End time must be after start time." });

    const appt = await db().prepare("SELECT * FROM appointments WHERE id = ?").bind(id).first();
    if (!appt) return res.status(404).json({ error: "Not found" });
    if (appt.status === "cancelled") return res.status(400).json({ error: "This appointment is cancelled." });

    // Is the new spot full? (Don't count this appointment itself.)
    const { settings } = await loadScheduleConfig();
    const { n } = await db()
      .prepare(`SELECT COUNT(*) AS n FROM appointments WHERE date = ? AND start_time = ? AND id != ? AND ${HOLDS_SLOT}`)
      .bind(date, start_time, id)
      .first();
    if (n >= settings.capacity && !allow_overbook) {
      return res.status(409).json({ error: "That slot is already full.", full: true });
    }

    // Moving it means the admin picked the time, so any "pick a new time" offer is withdrawn
    const row = await db()
      .prepare(
        `UPDATE appointments
         SET date = ?, start_time = ?, end_time = ?, proposed_slots = NULL, updated_at = datetime('now')
         WHERE id = ? RETURNING *`
      )
      .bind(date, start_time, end_time, id)
      .first();

    res.json({ ...row, previous: { date: appt.date, start_time: appt.start_time, end_time: appt.end_time } });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/appointments/:id/notify-change: email the customer their new time
router.post("/appointments/:id/notify-change", async (req, res, next) => {
  try {
    const appt = await db().prepare("SELECT * FROM appointments WHERE id = ?").bind(Number(req.params.id)).first();
    if (!appt) return res.status(404).json({ error: "Not found" });
    if (!appt.email) return res.status(400).json({ error: "No email on file for this customer." });
    if (!env.RESEND_API_KEY) return res.status(503).json({ error: "Email isn't set up here." });
    await sendCustomerRescheduled(appt, env.BUSINESS_NAME, env.BUSINESS_PHONE);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ---------- Job records (warranty + payment) ----------

const PAYMENT_STATUSES = ["unpaid", "deposit_paid", "paid"];

// PUT /api/admin/appointments/:id/job  { work_summary, job_total_cents, warranty_until, payment_status }
router.put("/appointments/:id/job", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "Bad id" });
    const b = req.body ?? {};

    const work = typeof b.work_summary === "string" ? b.work_summary.trim().slice(0, 2000) : "";
    const total = b.job_total_cents === null || b.job_total_cents === "" || b.job_total_cents === undefined
      ? null
      : Math.round(Number(b.job_total_cents));
    if (total !== null && (!Number.isInteger(total) || total < 0 || total > 100_000_000)) {
      return res.status(400).json({ error: "Check the amount charged." });
    }
    const warranty = b.warranty_until ? String(b.warranty_until) : null;
    if (warranty && !DATE_RE.test(warranty)) return res.status(400).json({ error: "Check the warranty date." });
    const payment = b.payment_status ?? "unpaid";
    if (!PAYMENT_STATUSES.includes(payment)) return res.status(400).json({ error: "Pick a payment status." });

    const row = await db()
      .prepare(
        `UPDATE appointments
         SET work_summary = ?, job_total_cents = ?, warranty_until = ?, payment_status = ?, updated_at = datetime('now')
         WHERE id = ? RETURNING *`
      )
      .bind(work || null, total, warranty, payment, id)
      .first();
    if (!row) return res.status(404).json({ error: "Not found" });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/warranty?q=smith  (completed jobs, newest first)
router.get("/warranty", async (req, res, next) => {
  try {
    // Every word has to show up somewhere (name, phone, email, address, service, or work done),
    // so "jesus cardona jr" finds "Jesus Cardona" and "smith water heater" finds Smith's water heater job.
    // Tiny words like "jr" or "st" are skipped; phone numbers match with or without dashes.
    const words = String(req.query.q ?? "")
      .toLowerCase()
      .slice(0, 100)
      .split(/\s+/)
      .map((w) => w.replace(/[.,]/g, ""))
      .filter((w) => w.length >= 3 || /^\d+$/.test(w))
      .slice(0, 6);

    const PHONE_DIGITS = "REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(phone, '-', ''), ' ', ''), '(', ''), ')', ''), '.', '')";
    const where = [];
    const binds = [];
    for (const w of words) {
      const digits = w.replace(/\D/g, "");
      if (digits.length >= 3 && /^[\d()\-+]+$/.test(w)) {
        where.push(`${PHONE_DIGITS} LIKE ?`);
        binds.push(`%${digits}%`);
      } else {
        const like = `%${w}%`;
        where.push("(name LIKE ? OR email LIKE ? OR address LIKE ? OR service LIKE ? OR work_summary LIKE ?)");
        binds.push(like, like, like, like, like);
      }
    }

    const { results } = await db()
      .prepare(
        `SELECT id, date, start_time, end_time, name, phone, email, address, service, notes,
                work_summary, job_total_cents, warranty_until, payment_status, completed_at
         FROM appointments
         WHERE status = 'completed' ${where.map((c) => `AND ${c}`).join(" ")}
         ORDER BY date DESC, start_time DESC LIMIT 200`
      )
      .bind(...binds)
      .all();
    res.json({ today: nowLocal().date, jobs: results });
  } catch (err) {
    next(err);
  }
});


// DELETE /api/admin/appointments/:id  (completed jobs are kept for warranty records)
router.delete("/appointments/:id", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const appt = await db().prepare("SELECT status FROM appointments WHERE id = ?").bind(id).first();
    if (!appt) return res.status(404).json({ error: "Not found" });
    if (appt.status === "completed") {
      return res.status(400).json({ error: "Completed jobs are kept for warranty records and can't be deleted." });
    }
    await db().prepare("DELETE FROM appointments WHERE id = ?").bind(id).run();
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;

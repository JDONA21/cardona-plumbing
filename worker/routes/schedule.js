// Public booking API
import { Router } from "express";
import { db } from "../db.js";
import { getAvailability, HOLDS_SLOT } from "../lib/slots.js";
import { sendBookingEmail, sendRescheduledEmail } from "../lib/email.js";
import { nowLocal, DATE_RE, TIME_RE } from "../lib/time.js";
import { SERVICES } from "./estimates.js";

const router = Router();

function clean(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

// GET /api/schedule/availability?from=2026-12-14&days=14
router.get("/availability", async (req, res, next) => {
  try {
    const from = DATE_RE.test(req.query.from ?? "") ? req.query.from : nowLocal().date;
    const days = Math.min(Math.max(Number(req.query.days) || 14, 1), 31);
    const { days: result } = await getAvailability(from, days);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// POST /api/schedule/book
router.post("/book", async (req, res, next) => {
  try {
    if (req.body?.company) return res.status(201).json({ ok: true }); // honeypot

    const appt = {
      date: clean(req.body?.date, 10),
      start_time: clean(req.body?.start_time, 5),
      name: clean(req.body?.name, 100),
      phone: clean(req.body?.phone, 30),
      email: clean(req.body?.email, 200),
      address: clean(req.body?.address, 200),
      service: clean(req.body?.service, 50),
      notes: clean(req.body?.notes, 2000),
    };

    const errors = {};
    if (!DATE_RE.test(appt.date) || !TIME_RE.test(appt.start_time)) errors.slot = "Pick a time slot";
    if (!appt.name) errors.name = "Name is required";
    if (appt.phone.replace(/\D/g, "").length < 10) errors.phone = "Enter a valid phone number";
    if (appt.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(appt.email)) errors.email = "Enter a valid email";
    if (!appt.address) errors.address = "Service address is required";
    if (!SERVICES.includes(appt.service)) errors.service = "Pick a service";
    if (Object.keys(errors).length) return res.status(400).json({ errors });

    // Make sure the slot is real and still open (hours, blocked days, notice, window)
    const { settings, days } = await getAvailability(appt.date, 1);
    const slot = days[0].slots.find((s) => s.start === appt.start_time);
    if (!slot?.available) {
      return res.status(409).json({ error: "That time is no longer available. Please pick another slot." });
    }
    appt.end_time = slot.end;

    // Insert only if the slot is still under capacity. One SQL statement, so two people
    // clicking the same slot at the same moment can't both get it.
    const row = await db()
      .prepare(
        `INSERT INTO appointments (date, start_time, end_time, name, phone, email, address, service, notes)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
         WHERE (SELECT COUNT(*) FROM appointments
                WHERE date = ? AND start_time = ? AND ${HOLDS_SLOT}) < ?
           AND NOT EXISTS (SELECT 1 FROM blocked_dates WHERE date = ?)
         RETURNING id`
      )
      .bind(
        appt.date, appt.start_time, appt.end_time, appt.name, appt.phone, appt.email, appt.address, appt.service, appt.notes,
        appt.date, appt.start_time, settings.capacity, appt.date
      )
      .first();

    if (!row) {
      return res.status(409).json({ error: "That time is no longer available. Please pick another slot." });
    }

    try {
      await sendBookingEmail({ id: row.id, ...appt });
    } catch (emailErr) {
      console.error("Booking email failed:", emailErr);
    }

    res.status(201).json({ ok: true, id: row.id, date: appt.date, start_time: appt.start_time, end_time: appt.end_time });
  } catch (err) {
    next(err);
  }
});

// ---------- Customer picks one of the times the admin suggested ----------

async function findByToken(token) {
  if (typeof token !== "string" || token.length < 20) return null;
  return db().prepare("SELECT * FROM appointments WHERE choice_token = ?").bind(token).first();
}

// GET /api/schedule/choose/:token: the suggested times (only what the customer needs to see)
router.get("/choose/:token", async (req, res, next) => {
  try {
    const appt = await findByToken(req.params.token);
    if (!appt) return res.status(404).json({ error: "This link isn't valid anymore." });

    if (!appt.proposed_slots) {
      // Already picked (or the office changed it): show the current booking
      return res.json({
        status: appt.status,
        done: true,
        firstName: appt.name.split(" ")[0],
        service: appt.service,
        date: appt.date,
        start_time: appt.start_time,
        end_time: appt.end_time,
      });
    }

    const proposed = JSON.parse(appt.proposed_slots);
    const options = [];
    for (const p of proposed) {
      const { days } = await getAvailability(p.date, 1);
      const slot = days[0].slots.find((s) => s.start === p.start_time);
      options.push({ date: p.date, start_time: p.start_time, end_time: slot?.end ?? p.end_time, available: !!slot?.available });
    }

    res.json({ done: false, firstName: appt.name.split(" ")[0], service: appt.service, options });
  } catch (err) {
    next(err);
  }
});

// POST /api/schedule/choose/:token  { date, start_time }
router.post("/choose/:token", async (req, res, next) => {
  try {
    const appt = await findByToken(req.params.token);
    if (!appt) return res.status(404).json({ error: "This link isn't valid anymore." });
    if (!appt.proposed_slots) return res.status(409).json({ error: "This booking was already updated. Call us if you need to change it." });

    const { date, start_time } = req.body ?? {};
    const proposed = JSON.parse(appt.proposed_slots);
    if (!proposed.some((p) => p.date === date && p.start_time === start_time)) {
      return res.status(400).json({ error: "Please pick one of the times listed." });
    }

    const { settings, days } = await getAvailability(date, 1);
    const slot = days[0].slots.find((s) => s.start === start_time);
    if (!slot?.available) {
      return res.status(409).json({ error: "That time was just taken. Please pick another one or give us a call." });
    }

    // Move the booking and confirm it, but only if the slot still has room (one statement, no race)
    const row = await db()
      .prepare(
        `UPDATE appointments
         SET date = ?, start_time = ?, end_time = ?, status = 'confirmed',
             proposed_slots = NULL, confirmed_at = datetime('now'), updated_at = datetime('now')
         WHERE id = ?
           AND (SELECT COUNT(*) FROM appointments
                WHERE date = ? AND start_time = ? AND ${HOLDS_SLOT} AND id != ?) < ?
         RETURNING *`
      )
      .bind(date, start_time, slot.end, appt.id, date, start_time, appt.id, settings.capacity)
      .first();

    if (!row) {
      return res.status(409).json({ error: "That time was just taken. Please pick another one or give us a call." });
    }

    try {
      await sendRescheduledEmail(row);
    } catch (emailErr) {
      console.error("Reschedule email failed:", emailErr);
    }

    res.json({ ok: true, date: row.date, start_time: row.start_time, end_time: row.end_time });
  } catch (err) {
    next(err);
  }
});

export default router;

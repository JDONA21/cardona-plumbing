// Public booking API
import { Router } from "express";
import { db } from "../db.js";
import { getAvailability } from "../lib/slots.js";
import { sendBookingEmail } from "../lib/email.js";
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
                WHERE date = ? AND start_time = ? AND status != 'cancelled') < ?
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

export default router;

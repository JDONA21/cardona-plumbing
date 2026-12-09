import { Router } from "express";
import { db } from "../db.js";
import { sendEstimateEmail } from "../lib/email.js";

const router = Router();

export const SERVICES = [
  "Leak repair",
  "Drain cleaning",
  "Water heater",
  "Fixture install / repair",
  "Sewer line",
  "Emergency",
  "Other",
];

function clean(value, max) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

// POST /api/estimates  — public estimate request form
router.post("/", async (req, res, next) => {
  try {
    // Honeypot: real people never fill this hidden field, bots usually do.
    if (req.body?.company) return res.status(201).json({ ok: true });

    const estimate = {
      name: clean(req.body?.name, 100),
      phone: clean(req.body?.phone, 30),
      email: clean(req.body?.email, 200),
      address: clean(req.body?.address, 200),
      service: clean(req.body?.service, 50),
      message: clean(req.body?.message, 2000),
    };

    const errors = {};
    if (!estimate.name) errors.name = "Name is required";
    if (estimate.phone.replace(/\D/g, "").length < 10) errors.phone = "Enter a valid phone number";
    if (estimate.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(estimate.email)) errors.email = "Enter a valid email";
    if (!SERVICES.includes(estimate.service)) errors.service = "Pick a service";
    if (Object.keys(errors).length) return res.status(400).json({ errors });

    const result = await db()
      .prepare(
        `INSERT INTO estimates (name, phone, email, address, service, message)
         VALUES (?, ?, ?, ?, ?, ?) RETURNING id`
      )
      .bind(estimate.name, estimate.phone, estimate.email, estimate.address, estimate.service, estimate.message)
      .first();

    // Email failure shouldn't lose the request; it's already saved in D1.
    try {
      await sendEstimateEmail({ id: result.id, ...estimate });
    } catch (emailErr) {
      console.error("Estimate email failed:", emailErr);
    }

    res.status(201).json({ ok: true, id: result.id });
  } catch (err) {
    next(err);
  }
});

export default router;

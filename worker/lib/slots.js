// Works out which time slots are open, based on weekly hours, blocked dates,
// settings and existing appointments.
import { db } from "../db.js";
import { addDays, weekday, toMinutes, toHHMM, nowLocal, daysBetween } from "./time.js";

// SQL condition for "this appointment is holding its time slot".
// Cancelled bookings, and bookings where we've suggested other times, don't hold a slot.
export const HOLDS_SLOT = "status != 'cancelled' AND proposed_slots IS NULL";

export async function loadScheduleConfig() {
  const [settings, hours] = await Promise.all([
    db().prepare("SELECT * FROM schedule_settings WHERE id = 1").first(),
    db().prepare("SELECT * FROM weekly_hours ORDER BY weekday").all(),
  ]);
  return { settings, hours: hours.results };
}

// All slots a given weekday's hours produce, ignoring bookings: [{ start, end }]
export function slotsForHours(dayHours, slotMinutes) {
  if (!dayHours?.enabled) return [];
  const slots = [];
  const close = toMinutes(dayHours.end_time);
  for (let t = toMinutes(dayHours.start_time); t + slotMinutes <= close; t += slotMinutes) {
    slots.push({ start: toHHMM(t), end: toHHMM(t + slotMinutes) });
  }
  return slots;
}

// Availability for `days` days starting at `from`: [{ date, slots: [{ start, end, available }] }]
export async function getAvailability(from, days) {
  const { settings, hours } = await loadScheduleConfig();
  const now = nowLocal();
  const lastDay = addDays(now.date, settings.booking_window_days);
  const to = addDays(from, days - 1);

  const [blocked, booked] = await Promise.all([
    db().prepare("SELECT date FROM blocked_dates WHERE date BETWEEN ? AND ?").bind(from, to).all(),
    db()
      .prepare(
        `SELECT date, start_time, COUNT(*) AS n FROM appointments
         WHERE date BETWEEN ? AND ? AND ${HOLDS_SLOT}
         GROUP BY date, start_time`
      )
      .bind(from, to)
      .all(),
  ]);

  const blockedSet = new Set(blocked.results.map((r) => r.date));
  const bookedCount = new Map(booked.results.map((r) => [`${r.date} ${r.start_time}`, r.n]));
  const earliest = now.minutes + settings.min_notice_hours * 60;

  const result = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    let slots = [];

    const inWindow = daysBetween(now.date, date) >= 0 && date <= lastDay;
    if (inWindow && !blockedSet.has(date)) {
      slots = slotsForHours(hours[weekday(date)], settings.slot_minutes).map((s) => {
        const taken = bookedCount.get(`${date} ${s.start}`) ?? 0;
        // Minutes from now until the slot starts (handles notice that spills into tomorrow)
        const startsIn = daysBetween(now.date, date) * 1440 + toMinutes(s.start);
        const tooSoon = startsIn < earliest;
        return { ...s, available: taken < settings.capacity && !tooSoon };
      });
    }
    result.push({ date, slots });
  }
  return { settings, days: result };
}

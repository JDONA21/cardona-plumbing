// "14:00" -> "2:00 PM"
export function formatTime(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function formatWindow(start, end) {
  return `${formatTime(start)} – ${formatTime(end)}`;
}

// "2026-12-14" -> { weekday: "Mon", month: "Dec", day: 14, long: "Monday, December 14" }
export function formatDate(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const f = (opts) => dt.toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
  return {
    weekday: f({ weekday: "short" }),
    month: f({ month: "short" }),
    day: d,
    long: f({ weekday: "long", month: "long", day: "numeric" }),
  };
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// Money helpers. Amounts are kept in cents (whole numbers) everywhere.

// 145000 -> "$1,450.00"
export function formatMoney(cents) {
  return `$${((cents || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// "1,450.5" or "$1450.50" -> 145050. Returns NaN if it isn't a number.
export function dollarsToCents(text) {
  const n = Number(String(text).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

// 145050 -> "1450.50" (for putting back into an input)
export function centsToInput(cents) {
  return cents ? (cents / 100).toFixed(2) : "";
}

// Same math as the server (worker/lib/quoteMath.js), for the live preview
export function quoteTotals(items, taxRateBp) {
  const line = (it) => Math.round((Number(it.qty) || 0) * (it.unit_cents || 0));
  const subtotal = items.reduce((s, it) => s + line(it), 0);
  const taxable = items.filter((it) => it.taxable).reduce((s, it) => s + line(it), 0);
  const tax = Math.round((taxable * (taxRateBp || 0)) / 10000);
  const total = subtotal + tax;
  return { subtotal, tax, total, deposit: Math.round(total / 2), line };
}

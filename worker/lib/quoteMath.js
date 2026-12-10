// Quote totals, all in cents. The server always recalculates; it never trusts totals sent by the browser.

// Clean up line items from the editor. Throws a message string if something's wrong.
export function cleanItems(raw) {
  if (!Array.isArray(raw)) throw "Items must be a list";
  if (raw.length > 100) throw "Too many line items";
  return raw
    .map((it) => ({
      description: String(it?.description ?? "").trim().slice(0, 300),
      qty: Number(it?.qty),
      unit_cents: Math.round(Number(it?.unit_cents)),
      taxable: it?.taxable ? 1 : 0,
    }))
    .filter((it) => it.description || it.unit_cents)
    .map((it) => {
      if (!it.description) throw "Every line needs a description";
      if (!Number.isFinite(it.qty) || it.qty <= 0 || it.qty > 10000) throw `Check the quantity for "${it.description}"`;
      if (!Number.isInteger(it.unit_cents) || it.unit_cents < 0 || it.unit_cents > 100_000_000) throw `Check the price for "${it.description}"`;
      it.qty = Math.round(it.qty * 100) / 100; // up to 2 decimals (e.g. 1.5 hours)
      return it;
    });
}

export function lineTotal(it) {
  return Math.round(it.qty * it.unit_cents);
}

export function computeTotals(items, taxRateBp) {
  const subtotal = items.reduce((sum, it) => sum + lineTotal(it), 0);
  const taxableBase = items.filter((it) => it.taxable).reduce((sum, it) => sum + lineTotal(it), 0);
  const tax = Math.round((taxableBase * taxRateBp) / 10000);
  const total = subtotal + tax;
  return { subtotal_cents: subtotal, tax_cents: tax, total_cents: total, deposit_cents: Math.round(total / 2) };
}

# Cardona Plumbing LLC — website

React + Express + D1 (SQL) on Cloudflare Workers. Same Cloudflare account as Peak Garage Doors, but its own Worker, database, and Access app.

## Project layout

```
src/                 React frontend (Vite)
  config.js          Business info + services  <- edit this first
  pages/Home.jsx     Landing page
  pages/Estimate.jsx Estimate request form
  pages/Schedule.jsx Online booking: pick a day + time slot (/schedule)
  pages/Admin.jsx    Admin dashboard (/admin) with tabs:
    admin/AppointmentsTab.jsx  Upcoming bookings by day, change status, notes
    admin/EstimatesTab.jsx     Estimate requests
    admin/AvailabilityTab.jsx  Weekly hours, slot length, jobs per slot, days off
  lib/format.js      Date/time display helpers
worker/              Express backend (runs on Workers)
  index.js           App setup, routes, httpServerHandler export
  routes/estimates.js      POST /api/estimates (public)
  routes/schedule.js       GET /api/schedule/availability, POST /api/schedule/book (public)
  routes/admin.js          GET/PATCH /api/admin/estimates
  routes/adminSchedule.js  Settings, blocked dates, appointments (admins only)
  middleware/requireAdmin.js  Verifies the Cloudflare Access JWT
  lib/slots.js       Works out which slots are open
  lib/time.js        Mountain Time date helpers
  lib/email.js       Emails new estimates and bookings (Resend)
migrations/          SQL schema for D1
wrangler.jsonc       Cloudflare config
```

## How scheduling works

- Admins set weekly hours, arrival window length (default 2 hr), jobs per slot (default 1),
  how far ahead people can book (30 days) and minimum notice (2 hours) in **Admin → Availability**.
  Defaults are Mon–Fri 8am–5pm, which gives 8–10, 10–12, 12–2, 2–4.
- Slots come from those rules minus blocked days and existing bookings. Cancelled bookings free the slot.
- Booking uses one conditional SQL insert, so two people can't grab the last spot at the same time.
- All dates and times are Mountain Time, stored as plain `YYYY-MM-DD` / `HH:MM` text.
- Each new booking emails the same addresses as estimates.

## Run locally

```bash
npm install
cp .dev.vars.example .dev.vars      # DEV_ADMIN_BYPASS=true lets you open /admin locally
npm run db:migrate:local         # runs 0001 + 0002
npm run dev                         # http://localhost:5173
```

## First deploy

1. Create the database and paste the `database_id` it prints into `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create cardona-db
   npm run db:migrate:remote
   ```
2. Set the real emails in `wrangler.jsonc` → `vars.ESTIMATE_TO` (comma-separated) and `ESTIMATE_FROM`.
3. Deploy: `npm run deploy` (or connect the GitHub repo in Workers → Builds so pushes deploy automatically).
4. Add the cousin's domain to Cloudflare, then uncomment `routes` in `wrangler.jsonc` and redeploy.

## Lock down /admin (Cloudflare Access)

Uses the existing Zero Trust team (`peak-garage-doors`), with a **separate** app and policy.

1. Zero Trust → Access → Applications → Add → Self-hosted, name it "Cardona Admin".
2. Paths: `admin`, `admin/*`, `api/admin/*` on the cousin's domain (root + www).
3. New policy "Cardona Team": Allow, emails = cousin's admins only. One-time PIN login.
4. Copy the app's **AUD tag**, then: `npx wrangler secret put ACCESS_AUD`
5. Also protect the `*.workers.dev` URL (or turn it off in the Worker settings) so nobody can skip Access.

Never set `DEV_ADMIN_BYPASS` in production. The Express middleware rejects any admin request without a valid Access token, even if someone reaches the Worker directly.

## Email

`npx wrangler secret put RESEND_API_KEY`, then verify the sending domain in Resend. If Peak already sends email another way, swap it into `worker/lib/email.js`. Estimates are saved to the database first, so a failed email never loses a request.

## TODO with your cousin

- Confirm services, service area, hours, emergency availability (`src/config.js`, and `SERVICES` in `worker/routes/estimates.js`)
- Domain name
- Admin email addresses
- Photos, reviews, license/insurance info

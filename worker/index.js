// Express app running on Cloudflare Workers.
// Written like a normal Express server. The only Cloudflare-specific part
// is the httpServerHandler export at the bottom.
import express from "express";
import { httpServerHandler } from "cloudflare:node";

import estimatesRouter from "./routes/estimates.js";
import uploadsRouter from "./routes/uploads.js";
import adminRouter from "./routes/admin.js";
import scheduleRouter from "./routes/schedule.js";
import adminScheduleRouter from "./routes/adminSchedule.js";
import quotesRouter from "./routes/quotes.js";
import adminQuotesRouter from "./routes/adminQuotes.js";
import requireAdmin from "./middleware/requireAdmin.js";

const app = express();
app.use(express.json({ limit: "20kb" }));

app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

// Public
app.use("/api/estimates", estimatesRouter);
app.use("/api/uploads", uploadsRouter);
app.use("/api/schedule", scheduleRouter);
app.use("/api/quotes", quotesRouter);

// Admin only (Cloudflare Access in front + JWT check in requireAdmin)
app.use("/api/admin", requireAdmin, adminRouter, adminScheduleRouter, adminQuotesRouter);

app.use("/api", (req, res) => {
  res.status(404).json({ error: "Not found" });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Something went wrong" });
});

// Hand the Express app to Workers. We create the server without picking a port
// ourselves, so hot reload during `npm run dev` doesn't crash with "port in use".
export default httpServerHandler(app.listen());

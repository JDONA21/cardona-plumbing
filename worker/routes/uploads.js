// Public photo upload for the estimate form.
// The browser shrinks each photo first, then sends it here as raw image bytes.
// We check it really is an image, store it in R2, and hand back a key that the
// estimate form sends along when it's submitted.
import express, { Router } from "express";
import { db, env } from "../db.js";

const router = Router();

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024; // 8 MB (phone photos are shrunk well below this)
export const MAX_PHOTOS = 5;
export const PHOTO_KEY_RE = /^estimates\/\d{4}-\d{2}\/[a-f0-9]{32}\.(jpg|png|webp|heic)$/;

// Look at the first bytes of the file to see what it actually is (don't trust the file name)
function detectImageType(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: "jpg", type: "image/jpeg" };
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { ext: "png", type: "image/png" };
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return { ext: "webp", type: "image/webp" };
  if (buf.toString("ascii", 4, 8) === "ftyp" && /^(heic|heix|hevc|mif1|msf1)$/.test(buf.toString("ascii", 8, 12))) {
    return { ext: "heic", type: "image/heic" };
  }
  return null;
}

// POST /api/uploads/photo  (body = the image bytes)
router.post(
  "/photo",
  express.raw({ type: () => true, limit: MAX_PHOTO_BYTES }),
  async (req, res, next) => {
    try {
      if (!env.PHOTOS) return res.status(503).json({ error: "Photo uploads aren't set up yet." });

      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.length === 0) return res.status(400).json({ error: "No photo received." });

      const kind = detectImageType(buf);
      if (!kind) return res.status(400).json({ error: "That file isn't a photo. Please use a JPG, PNG, or HEIC image." });

      const month = new Date().toISOString().slice(0, 7);
      const key = `estimates/${month}/${crypto.randomUUID().replaceAll("-", "")}.${kind.ext}`;

      await env.PHOTOS.put(key, buf, { httpMetadata: { contentType: kind.type } });
      await db()
        .prepare("INSERT INTO estimate_photos (r2_key, content_type, size_bytes) VALUES (?, ?, ?)")
        .bind(key, kind.type, buf.length)
        .run();

      res.status(201).json({ key });
    } catch (err) {
      next(err);
    }
  }
);

// Too-big uploads land here with a clear message
router.use((err, req, res, next) => {
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ error: "That photo is too big (8 MB max)." });
  }
  next(err);
});

export default router;

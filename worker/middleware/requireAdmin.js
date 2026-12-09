// Second lock behind Cloudflare Access: verify the signed JWT that Access adds
// to every request it lets through. Requests that skip Access get rejected.
import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "../db.js";

let jwks;

export default async function requireAdmin(req, res, next) {
  try {
    if (env.DEV_ADMIN_BYPASS === "true") {
      req.adminEmail = "dev@localhost";
      return next();
    }

    // Fail closed: without the AUD tag we can't fully verify the token
    if (!env.ACCESS_AUD) {
      return res.status(503).json({ error: "Admin login not set up yet" });
    }

    const token = req.get("cf-access-jwt-assertion");
    if (!token) return res.status(401).json({ error: "Not signed in" });

    const issuer = `https://${env.ACCESS_TEAM_DOMAIN}`;
    jwks ??= createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));

    const { payload } = await jwtVerify(token, jwks, {
      issuer,
      audience: env.ACCESS_AUD,
    });

    req.adminEmail = payload.email;
    next();
  } catch (err) {
    console.error("Access check failed:", err.message);
    res.status(403).json({ error: "Forbidden" });
  }
}

// D1 database helper. `env` holds the bindings from wrangler.jsonc (DB, vars, secrets).
import { env } from "cloudflare:workers";

export function db() {
  return env.DB;
}

export { env };

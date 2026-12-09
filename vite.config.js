import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";

// `npm run dev` runs React and the Express worker together, with a local D1 database.
export default defineConfig({
  plugins: [react(), cloudflare()],
});

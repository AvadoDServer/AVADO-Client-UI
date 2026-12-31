import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

const repo = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The Validator Actions app's entry directory (its own index.html). */
export const ACTIONS_ROOT = repo("./src/apps/actions");
export const ACTIONS_OUT_DIR = repo("./dist-actions");

// The Validator Actions app: another SPA on the same design system, like the
// Rocket Pool app. Its own root (src/apps/actions/index.html) and output
// (dist-actions/), so the client app's `yarn build` → dist/ is untouched by it.
export default defineConfig({
  root: ACTIONS_ROOT,
  // Same as the client app: served at the web root of the package host.
  base: "/",
  // .env files and VITE_MOCK are read from the repo root, as for the client app.
  envDir: repo("."),
  // public/ holds the client app's dev client-config.json; this app has none.
  publicDir: false,
  // Tailwind reads tailwind.actions.config.ts through src/apps/actions/index.css.
  plugins: [react(), tailwindcss()],
  build: {
    outDir: ACTIONS_OUT_DIR,
    // outDir is outside root: Vite only empties it when asked.
    emptyOutDir: true,
    sourcemap: false,
  },
});

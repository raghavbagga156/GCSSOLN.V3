/**
 * Copy the Cesium runtime assets into `public/cesium` so the dev/build server
 * can serve them from `CESIUM_BASE_URL` (`/cesium/`).
 *
 * Replaces the original `rm -rf public/cesium && cp -R …` shell one-liner,
 * which only ran on POSIX shells. This `node:fs` version is cross-platform, so
 * `npm run dev` / `demo` / `build` work on Windows too.
 *
 * @license GPL-3.0-only
 */

import { cpSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const src = join(root, "node_modules", "cesium", "Build", "Cesium");
const dst = join(root, "public", "cesium");

if (!existsSync(src)) {
  console.error(`[cesium] source not found: ${src} — run npm install first`);
  process.exit(1);
}

rmSync(dst, { recursive: true, force: true });
cpSync(src, dst, { recursive: true });
console.log(`[cesium] copied Build/Cesium -> public/cesium`);

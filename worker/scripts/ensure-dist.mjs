// Wrangler refuses to start if the static assets folder is missing.
// The game client builds into ../dist (root `npm run build`); if that
// hasn't run yet, create an empty folder so the room server still runs.
import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../../dist/", import.meta.url));
if (!existsSync(dist)) {
  mkdirSync(dist, { recursive: true });
  console.log("worker: ../dist was missing, created an empty one (run the root build to serve the game)");
}

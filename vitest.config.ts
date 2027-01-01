import { defineConfig } from "vitest/config";

// The site and version that scripts/site.ts builds into the terminal tool.
const define = { __SITE__: '"http://localhost:5173"', __VERSION__: '"test"' };

export default defineConfig({ define, test: { environment: "node", include: ["tests/*.test.ts"] } });

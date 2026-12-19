import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      // vitest-pool-workers 0.23 + vitest 4 use the cloudflareTest() plugin
      // instead of the old `test.pool` / `poolOptions.workers` config.
      const migrations = await readD1Migrations(
        fileURLToPath(new URL("./migrations", import.meta.url)),
      );

      return {
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          // The workerd binary bundled with pool-workers 0.23 supports up to
          // 2026-08-22, while wrangler.jsonc targets 2026-12-01. Override for
          // tests only (wrangler.jsonc is left untouched for `npm run dev`).
          compatibilityDate: "2026-08-22",
          // Exposed to tests so they can apply migrations with
          // applyD1Migrations(env.DB, env.TEST_MIGRATIONS).
          bindings: { TEST_MIGRATIONS: migrations },
        },
      };
    }),
  ],
  test: {
    include: ["tests/**/*.test.js"],
  },
});

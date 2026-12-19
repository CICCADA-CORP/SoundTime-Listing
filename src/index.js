import { handleApi } from "./api.js";
import { runHealthChecks } from "./health.js";
import { API_HEADERS, json } from "./utils.js";

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);

    if (pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            ...API_HEADERS,
            "Access-Control-Allow-Methods": "GET,POST,DELETE",
            "Access-Control-Allow-Headers": "Content-Type,Authorization",
          },
        });
      }

      try {
        return await handleApi(request, env);
      } catch (error) {
        console.error("api error:", error);
        return json({ error: "internal server error" }, 500);
      }
    }

    return env.ASSETS.fetch(request);
  },

  async scheduled(event, env, ctx) {
    await runHealthChecks(env);
  },
};

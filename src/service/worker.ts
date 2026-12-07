import { createDependencies } from "./create-dependencies.js";
import type { Env } from "./env.js";
import { handleRequest } from "./router.js";

/** The Cloudflare Worker of the publishing service (ADR-0143 [P6]). */
export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env, createDependencies(env));
  },
};

import Fastify, { type FastifyInstance } from "fastify";
import type { FactoryRoutesOptions } from "./factory-routes.js";
import { registerFactoryRoutes } from "./factory-routes.js";

export function createApp(options: FactoryRoutesOptions): FastifyInstance {
  const app = Fastify({ logger: false });
  registerFactoryRoutes(app, options);
  return app;
}

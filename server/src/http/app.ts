import Fastify, { type FastifyInstance } from "fastify";
import type { FactoryRoutesOptions } from "./factory-routes.js";
import { registerFactoryRoutes } from "./factory-routes.js";
import { registerControlPlaneRoutes } from "./control-plane-routes.js";

export type AppOptions = FactoryRoutesOptions & Readonly<{
  /** Routes are absent unless the bootstrap has passed the local-only config gate. */
  exposeControlPlane?: boolean;
}>;

export function createApp(options: AppOptions): FastifyInstance {
  const app = Fastify({ logger: false });
  registerFactoryRoutes(app, options);
  if (options.exposeControlPlane === true) registerControlPlaneRoutes(app, options);
  return app;
}

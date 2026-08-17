import { z } from "zod";

const schema = z.object({
  FACTORY_MODE: z.literal("shadow").default("shadow"),
  FACTORY_CAPACITY: z.coerce.number().int().min(1).max(3).default(3),
  DATABASE_URL: z.string().url(),
  TEMPORAL_ADDRESS: z.string().min(1),
  LINEAR_TEAM_ID: z.string().min(1),
  LINEAR_API_KEY: z.string().min(1).optional(),
  HOST: z.string().min(1).default("127.0.0.1"),
  AGENTOS_LOCAL_READ_EXPOSURE: z.literal("unsafe_loopback_dev").optional(),
}).refine(
  value => value.AGENTOS_LOCAL_READ_EXPOSURE === undefined || value.HOST === "127.0.0.1",
  { path: ["HOST"], message: "AGENTOS_LOCAL_READ_EXPOSURE requires HOST=127.0.0.1" },
);

export type FactoryConfig = Readonly<{
  mode: "shadow";
  capacity: number;
  databaseUrl: string;
  temporalAddress: string;
  linearTeamId: string;
  linearApiKey?: string;
  host: string;
  /** Explicit, unauthenticated local contract-inspection gate; never a client activation. */
  exposeControlPlane: boolean;
}>;

export function loadConfig(env: NodeJS.ProcessEnv): FactoryConfig {
  const parsed = schema.parse(env);

  return Object.freeze({
    mode: parsed.FACTORY_MODE,
    capacity: parsed.FACTORY_CAPACITY,
    databaseUrl: parsed.DATABASE_URL,
    temporalAddress: parsed.TEMPORAL_ADDRESS,
    linearTeamId: parsed.LINEAR_TEAM_ID,
    host: parsed.HOST,
    exposeControlPlane: parsed.AGENTOS_LOCAL_READ_EXPOSURE === "unsafe_loopback_dev",
    ...(parsed.LINEAR_API_KEY === undefined
      ? {}
      : { linearApiKey: parsed.LINEAR_API_KEY }),
  });
}

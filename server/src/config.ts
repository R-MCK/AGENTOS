import { z } from "zod";

const schema = z.object({
  FACTORY_MODE: z.literal("shadow").default("shadow"),
  FACTORY_CAPACITY: z.coerce.number().int().min(1).max(3).default(3),
  DATABASE_URL: z.string().url(),
  TEMPORAL_ADDRESS: z.string().min(1),
  LINEAR_TEAM_ID: z.string().min(1),
  LINEAR_API_KEY: z.string().min(1).optional(),
});

export type FactoryConfig = Readonly<{
  mode: "shadow";
  capacity: number;
  databaseUrl: string;
  temporalAddress: string;
  linearTeamId: string;
  linearApiKey?: string;
}>;

export function loadConfig(env: NodeJS.ProcessEnv): FactoryConfig {
  const parsed = schema.parse(env);

  return Object.freeze({
    mode: parsed.FACTORY_MODE,
    capacity: parsed.FACTORY_CAPACITY,
    databaseUrl: parsed.DATABASE_URL,
    temporalAddress: parsed.TEMPORAL_ADDRESS,
    linearTeamId: parsed.LINEAR_TEAM_ID,
    ...(parsed.LINEAR_API_KEY === undefined
      ? {}
      : { linearApiKey: parsed.LINEAR_API_KEY }),
  });
}

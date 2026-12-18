import * as schema from "./schema";
import { drizzle as drizzleNeon, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { drizzle as drizzlePg } from "drizzle-orm/postgres-js";
import postgres from "postgres";

export type DB = NeonHttpDatabase<typeof schema>;
export { schema };

/** Neon URLs use Neon's HTTP driver (good for serverless). Any other Postgres URL, like a local one, uses a normal connection. */
export const isNeon = (url: string) => /\.neon\.tech|neon\.build/.test(url);

export function createDb(url = process.env.DATABASE_URL): DB {
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");
  if (isNeon(url)) return drizzleNeon(url, { schema });
  return drizzlePg(postgres(url, { max: 5, onnotice: () => {} }), { schema }) as unknown as DB;
}

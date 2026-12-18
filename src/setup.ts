/*
 * Database setup for build scripts (no Next.js needed). Run it before
 * `next build`, so a fresh database gets its tables, its first admins, and
 * your starter content on the first deploy.
 */
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { and, count, eq, gt, max } from "drizzle-orm";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import { drizzle as drizzlePg } from "drizzle-orm/postgres-js";
import { migrate as migrateNeon } from "drizzle-orm/neon-http/migrator";
import { migrate as migratePg } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import type { CmsConfig } from "./config";
import { rolesOf } from "./config";
import { createContent, type Actor, type Content } from "./content";
import { isNeon, schema as s, type DB } from "./db/client";

export type { Content, Actor, DB };
/** For raw SQL in a seed or import: `await db.execute(sql\`…\`)`. */
export { sql } from "drizzle-orm";

const MIGRATIONS = fileURLToPath(new URL("../drizzle", import.meta.url));
// Its own bookkeeping table, so it never mixes with a site's own Drizzle migrations.
const MIGRATIONS_TABLE = "__easy_cms_migrations";

export type SetupOptions = {
  /**
   * Runs once, while easy-cms has no content yet: add starter content, or copy
   * content over from a site's old tables (`db.execute(sql\`…\`)` works for that).
   * What it adds isn't written to Recent changes.
   */
  seed?: (content: Content, actor: Actor, db: DB) => Promise<void>;
  /**
   * People who can sign in, as "Name|email|role;Name|email|role". Defaults to
   * the ADMINS environment variable. Anyone listed who's missing is added on
   * every run, and listed people get their name and role from here.
   */
  admins?: string;
};

function open(url: string) {
  if (isNeon(url)) {
    const db = drizzleNeon(url, { schema: s });
    return { db, migrate: () => migrateNeon(db, { migrationsFolder: MIGRATIONS, migrationsTable: MIGRATIONS_TABLE }), close: async () => {} };
  }
  const client = postgres(url, { max: 1, onnotice: () => {} });
  const db = drizzlePg(client, { schema: s });
  return { db: db as unknown as DB, migrate: () => migratePg(db, { migrationsFolder: MIGRATIONS, migrationsTable: MIGRATIONS_TABLE }), close: () => client.end() };
}

/** Parses "Name|email|role;…". Role defaults to the config's first role. */
export function parseAdmins(list: string, config: CmsConfig) {
  const roles = rolesOf(config);
  const fallback = Object.keys(roles)[0];
  return list
    .split(/[;\n]/)
    .map((r) => r.split("|").map((x) => x.trim()))
    .filter((r) => r.length >= 2 && r[1].includes("@"))
    .map(([name, email, role]) => {
      if (role && !roles[role]) throw new Error(`ADMINS: "${role}" isn't one of the roles in your CMS config (${Object.keys(roles).join(", ")}).`);
      return { name, email: email.toLowerCase(), role: role || fallback };
    });
}

export async function setupDatabase(config: CmsConfig, options: SetupOptions = {}) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log("[easy-cms] No DATABASE_URL, so skipping database setup.");
    return;
  }
  const { db, migrate, close } = open(url);
  try {
    await migrate();
    console.log("[easy-cms] Database tables are up to date.");

    const admins = parseAdmins(options.admins ?? process.env.ADMINS ?? "", config);
    for (const a of admins) {
      await db
        .insert(s.user)
        .values({ id: randomUUID(), ...a, emailVerified: true })
        .onConflictDoUpdate({ target: s.user.email, set: { name: a.name, role: a.role } });
    }
    if (admins.length) console.log(`[easy-cms] ${admins.length} admin${admins.length === 1 ? "" : "s"} from ADMINS can sign in.`);

    if (options.seed) {
      const [{ n: entries }] = await db.select({ n: count() }).from(s.entry);
      const [{ n: singles }] = await db.select({ n: count() }).from(s.singletonTable);
      if (entries === 0 && singles === 0) {
        const actor: Actor = { name: "Setup", role: Object.keys(rolesOf(config))[0], via: "dashboard" };
        const [{ last }] = await db.select({ last: max(s.activityLog.id) }).from(s.activityLog);
        await options.seed(createContent(config, db), actor, db);
        await db.delete(s.activityLog).where(and(gt(s.activityLog.id, last ?? 0), eq(s.activityLog.actorName, "Setup")));
        console.log("[easy-cms] Added starter content.");
      }
    }
  } finally {
    await close();
  }
}

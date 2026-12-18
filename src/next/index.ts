import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidateTag } from "next/cache";
import { toNextJsHandler } from "better-auth/next-js";
import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { and, eq } from "drizzle-orm";
import type { CmsConfig, CollectionKeys, ContentConfig, DataOf, ItemOf, SingletonKeys } from "../config";
import { rolesOf } from "../config";
import { createDb, schema, type DB } from "../db/client";
import { createContent, type Content } from "../content";
import { createAuth, type Auth } from "../auth";
import { buildMcpServer } from "../mcp";
import { brandOf } from "../brand";
import { CMS_TAG, cachedGet, cachedList, cachedSingleton } from "./cache";
import { handleAction, type FormState } from "./actions";
import { AdminRoot, type AdminPageProps } from "./ui/admin";
import { ConfirmScreen, ConsentScreen, LoginScreen, type ScreenProps } from "./ui/auth-screens";

export { CMS_TAG };
export type { FormState };

export type Admin = { id: string; name: string; firstName: string; email: string; role: string; canManageUsers: boolean };

/** The server action every admin form posts to. Your site wraps it in a "use server" file (see the README). */
export type CmsAction = (prev: FormState, form: FormData) => Promise<FormState>;

/** What the admin UI and actions need. Not part of the public API. */
export type Internal = {
  config: CmsConfig;
  db: DB;
  auth: Auth;
  content: Content;
  mcpResource: string;
  brand: ReturnType<typeof brandOf>;
  getAdmin: () => Promise<Admin | null>;
  requireAdmin: () => Promise<Admin>;
};

declare global {
  var __easyCmsDb: DB | undefined;
}

/** The database connection opens on first use, so building without DATABASE_URL works. */
function lazyDb(): DB {
  let real: DB | undefined;
  return new Proxy({} as DB, {
    get(_t, prop) {
      real ??= globalThis.__easyCmsDb ??= createDb();
      const v = Reflect.get(real, prop, real);
      return typeof v === "function" ? v.bind(real) : v;
    },
  });
}

/**
 * Sets up the CMS for a Next.js site. Call it once, in src/cms.ts, and import
 * the result wherever you read content or mount the admin.
 */
export function createCms<const C extends Record<string, ContentConfig>>(config: CmsConfig<C>) {
  const db = lazyDb();
  const content = createContent(config as CmsConfig, db);
  globalThis.__easyCmsContent = content;
  const { auth, MCP_RESOURCE } = createAuth(config as CmsConfig, db);
  const roles = rolesOf(config as CmsConfig);
  const aiEnabled = config.ai?.enabled !== false;

  /** The signed-in admin, or null. Reads cookies, so call it inside <Suspense>. */
  async function getAdmin(): Promise<Admin | null> {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) return null;
    const u = session.user as typeof session.user & { role?: string };
    const role = u.role ?? Object.keys(roles)[0];
    return { id: u.id, name: u.name, firstName: u.name.split(" ")[0], email: u.email, role, canManageUsers: !!roles[role]?.manageUsers };
  }

  /** Use at the top of any custom admin page or action of your own. */
  async function requireAdmin(): Promise<Admin> {
    const admin = await getAdmin();
    if (!admin) redirect("/login");
    return admin;
  }

  const internal: Internal = { config: config as CmsConfig, db, auth, content, mcpResource: MCP_RESOURCE, brand: brandOf(config as CmsConfig), getAdmin, requireAdmin };

  /* ---------- Routes ---------- */

  const notFound = () => new Response("Not found", { status: 404 });

  // requireMcpAuth checks the access token; with none it answers 401 with a
  // pointer to the OAuth metadata so the assistant can start sign-in.
  const mcpPost = requireMcpAuth(
    auth,
    async (request, claims) => {
      const [person] = claims.sub
        ? await db.select({ id: schema.user.id, name: schema.user.name, role: schema.user.role }).from(schema.user).where(eq(schema.user.id, claims.sub))
        : [];
      if (!person) return Response.json({ error: "This person can no longer sign in to the site." }, { status: 403 });

      // Disconnecting in the dashboard deletes the consent, which cuts off access right away.
      const clientId = String(claims.azp ?? claims.client_id ?? "");
      const [consent] = await db
        .select({ id: schema.oauthConsent.id })
        .from(schema.oauthConsent)
        .where(and(eq(schema.oauthConsent.userId, person.id), eq(schema.oauthConsent.clientId, clientId)));
      if (!consent) return Response.json({ error: "This assistant was disconnected. Connect it again from the site's dashboard." }, { status: 403 });

      const actor = { name: person.name, role: person.role, via: "ai" as const };
      const handler = createMcpHandler(() => buildMcpServer(config as CmsConfig, content, actor, () => revalidateTag(CMS_TAG, { expire: 0 })));
      return handler.fetch(request);
    },
    { resource: MCP_RESOURCE },
  );

  const routes = {
    /** app/api/auth/[...all]/route.ts */
    auth: toNextJsHandler(auth),
    /** app/mcp/route.ts */
    mcp: { POST: (req: Request) => (aiEnabled ? mcpPost(req) : notFound()) },
    /** app/.well-known/[...path]/route.ts: OAuth discovery for AI assistants. */
    wellKnown: { GET: (req: Request) => (aiEnabled ? auth.handler(req) : notFound()) },
  };

  /* ---------- Pages ---------- */

  function Admin(props: AdminPageProps) {
    return AdminRoot({ ...props, cms: internal });
  }
  function Login(props: ScreenProps) {
    return LoginScreen({ ...props, cms: internal });
  }
  function Confirm(props: ScreenProps) {
    return ConfirmScreen({ ...props, cms: internal });
  }
  function Consent(props: ScreenProps) {
    return ConsentScreen({ ...props, cms: internal });
  }

  return {
    config,
    db,
    auth,
    /** Uncached reads and writes. Writes need an actor: { name, role, via }. */
    content,
    getAdmin,
    requireAdmin,

    /** Every item in a list, in display order. Cached until an admin saves. */
    list<K extends CollectionKeys<C>>(key: K): Promise<ItemOf<C[K]>[]> {
      return cachedList(key) as Promise<ItemOf<C[K]>[]>;
    },
    /** One item by id, or null. Cached until an admin saves. */
    get<K extends CollectionKeys<C>>(key: K, id: number): Promise<ItemOf<C[K]> | null> {
      return cachedGet(key, id) as Promise<ItemOf<C[K]> | null>;
    },
    /** A settings section. Cached until an admin saves. */
    getSingleton<K extends SingletonKeys<C>>(key: K): Promise<DataOf<C[K]>> {
      return cachedSingleton(key) as Promise<DataOf<C[K]>>;
    },

    routes,
    /** Pass to the "use server" wrapper your site exports (see the README). */
    handleAction: (prev: FormState, form: FormData) => handleAction(internal, prev, form),
    Admin,
    Login,
    Confirm,
    Consent,
  };
}

export type Cms = ReturnType<typeof createCms>;

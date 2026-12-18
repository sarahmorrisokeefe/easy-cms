import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { updateTag } from "next/cache";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { rolesOf } from "../config";
import { errorMessage, type Actor } from "../content";
import { fromForm, type Fields } from "../fields";
import { photoFromForm } from "../uploads";
import { AUTHORIZE_PREFIX, verifiedOAuthQuery } from "../oauth-flow";
import { schema as s } from "../db/client";
import { CMS_TAG } from "./cache";
import type { Internal } from "./index";

export type FormState = {
  ok?: boolean;
  error?: string;
  message?: string;
  /** After asking for a sign-in link: the address it went to. */
  sentTo?: string;
};

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/**
 * Every admin form posts here with a hidden `_op` field saying what it does.
 * Each operation checks who is signed in itself.
 */
export async function handleAction(cms: Internal, _prev: FormState, form: FormData): Promise<FormState> {
  const op = str(form, "_op");
  switch (op) {
    case "login":
      return requestLink(cms, form);
    case "logout":
      await cms.auth.api.signOut({ headers: await headers() });
      redirect("/login");
    case "consent":
      return decideConsent(cms, form);
  }

  const admin = await cms.requireAdmin();
  const actor: Actor = { name: admin.name, role: admin.role, via: "dashboard" };
  let message = "Saved. It's live on the site now.";
  try {
    switch (op) {
      case "save":
        message = await save(cms, actor, form);
        break;
      case "delete": {
        const key = str(form, "_key");
        await cms.content.remove(actor, key, Number(form.get("_id")));
        updateTag(CMS_TAG);
        redirect(`/admin/${key}?deleted=1`);
      }
      case "user.add":
        message = await addUser(cms, admin, form);
        break;
      case "user.remove":
        message = await removeUser(cms, admin, form);
        break;
      case "ai.disconnect":
        message = await disconnect(cms, admin, form);
        break;
      default:
        return { error: "Unknown action." };
    }
  } catch (err) {
    if (isRedirect(err)) throw err;
    return { error: errorMessage(err) };
  }
  updateTag(CMS_TAG);
  return { ok: true, message };
}

/** redirect() works by throwing; let it through. */
const isRedirect = (err: unknown) => typeof err === "object" && err !== null && "digest" in err && String((err as { digest: unknown }).digest).startsWith("NEXT_REDIRECT");

async function valuesFromForm(cms: Internal, key: string, fields: Fields, form: FormData, current: Record<string, unknown> | null) {
  const values: Record<string, unknown> = {};
  for (const [name, f] of Object.entries(fields)) {
    values[name] =
      f.kind === "image"
        ? await photoFromForm(form, name, key, (current?.[name] as string | null) ?? null)
        : fromForm(f, name, form, cms.config.timezone);
  }
  return values;
}

async function save(cms: Internal, actor: Actor, form: FormData): Promise<string> {
  const key = str(form, "_key");
  const c = cms.config.content[key];
  if (!c) throw new Error("That section doesn't exist.");

  if (c.kind === "singleton") {
    const current = await cms.content.getSingleton(key);
    await cms.content.setSingleton(actor, key, await valuesFromForm(cms, key, c.fields, form, current));
    return `${c.label} saved. It's live on the site now.`;
  }

  const id = Number(form.get("_id") || 0);
  const sortRaw = str(form, "_sort");
  const sort = sortRaw === "" ? undefined : Number(sortRaw);
  if (id) {
    const current = await cms.content.get(key, id);
    if (!current) throw new Error(`That ${c.singular} doesn't exist anymore.`);
    await cms.content.update(actor, key, id, await valuesFromForm(cms, key, c.fields, form, current), sort);
    return "Saved. It's live on the site now.";
  }
  await cms.content.create(actor, key, await valuesFromForm(cms, key, c.fields, form, null), sort);
  return `Added. It's live on the site now.`;
}

/* ---------- People ---------- */

async function addUser(cms: Internal, admin: { canManageUsers: boolean; name: string }, form: FormData) {
  if (!admin.canManageUsers) throw new Error("You can't add people.");
  const roles = rolesOf(cms.config);
  const parsed = z
    .object({
      name: z.string().trim().min(1, "Add their name.").max(80),
      email: z.email("That email address doesn't look right.").transform((e) => e.toLowerCase()),
      role: z.enum(Object.keys(roles) as [string, ...string[]]),
    })
    .parse({ name: str(form, "name"), email: str(form, "email"), role: str(form, "role") || Object.keys(roles)[0] });
  const [exists] = await cms.db.select({ id: s.user.id }).from(s.user).where(eq(s.user.email, parsed.email));
  if (exists) throw new Error("That person can already sign in.");
  await cms.db.insert(s.user).values({ id: randomUUID(), ...parsed, emailVerified: true });
  await cms.content.log({ name: admin.name, role: "", via: "dashboard" }, `gave ${parsed.name} access`);
  return `${parsed.name} can sign in now.`;
}

async function removeUser(cms: Internal, admin: { id: string; canManageUsers: boolean; name: string }, form: FormData) {
  if (!admin.canManageUsers) throw new Error("You can't remove people.");
  const userId = str(form, "_id");
  if (userId === admin.id) throw new Error("You can't remove yourself.");
  const [gone] = await cms.db.delete(s.user).where(eq(s.user.id, userId)).returning();
  if (gone) await cms.content.log({ name: admin.name, role: "", via: "dashboard" }, `removed ${gone.name}'s access`);
  return "Removed.";
}

/** Cuts off an AI assistant right away: the MCP route also checks for this consent on every call. */
async function disconnect(cms: Internal, admin: { id: string; canManageUsers: boolean; name: string }, form: FormData) {
  const [c] = await cms.db.select().from(s.oauthConsent).where(eq(s.oauthConsent.id, str(form, "_id")));
  if (!c?.userId) return "Already disconnected.";
  if (c.userId !== admin.id && !admin.canManageUsers) throw new Error("You can only disconnect your own assistants.");
  await cms.db.delete(s.oauthAccessToken).where(and(eq(s.oauthAccessToken.clientId, c.clientId), eq(s.oauthAccessToken.userId, c.userId)));
  await cms.db.delete(s.oauthRefreshToken).where(and(eq(s.oauthRefreshToken.clientId, c.clientId), eq(s.oauthRefreshToken.userId, c.userId)));
  await cms.db.delete(s.oauthConsent).where(eq(s.oauthConsent.id, c.id));
  await cms.content.log({ name: admin.name, role: "", via: "dashboard" }, "disconnected an AI assistant");
  return "Disconnected.";
}

/* ---------- Sign-in ---------- */

async function requestLink(cms: Internal, form: FormData): Promise<FormState> {
  const parsed = z.email().safeParse(str(form, "email").toLowerCase());
  if (!parsed.success) return { error: "That email address doesn't look right." };
  const email = parsed.data;
  // Only ever resume our own OAuth authorize step; anything else goes to the dashboard.
  const next = str(form, "next");
  const callbackURL = next.startsWith(AUTHORIZE_PREFIX) ? next : "/admin";

  // Only send to people on the admin list, but answer the same way either way.
  const [known] = await cms.db.select({ id: s.user.id }).from(s.user).where(eq(s.user.email, email));
  if (known) {
    try {
      await cms.auth.api.signInMagicLink({ body: { email, callbackURL, errorCallbackURL: "/login?error=link" }, headers: await headers() });
    } catch (err) {
      console.error("[sign-in]", err);
      return { error: "We couldn't send the email. Try again in a minute." };
    }
  } else {
    console.info(`[sign-in] ${email} is not on the admin list; no link sent.`);
  }
  return { ok: true, sentTo: email };
}

/** Approves or denies an AI assistant's request, then sends the browser back to it. */
async function decideConsent(cms: Internal, form: FormData): Promise<FormState> {
  const signed = await verifiedOAuthQuery(cms.auth, str(form, "oauth_query"));
  if (!signed) return { error: "That request expired. Start connecting again from your AI assistant." };
  const { url } = await cms.auth.api.oauth2Consent({
    body: { accept: str(form, "accept") === "yes", oauth_query: signed.toString() },
    headers: await headers(),
  });
  redirect(url);
}

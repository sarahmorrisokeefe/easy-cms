import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import type { Auth } from "./auth";

/*
 * When an AI assistant starts connecting, the auth server sends the person to
 * /login or /consent with a signed copy of the request in the query string.
 * These helpers check that signature and pull out what the pages need.
 */

type SearchParams = Record<string, string | string[] | undefined>;

const INTERNAL = new Set(["sig", "exp", "ba_iat", "ba_pl", "ba_param"]);

export const AUTHORIZE_PREFIX = "/api/auth/oauth2/authorize?";

/** The signed OAuth query from a page's search params, or null if it's missing or tampered with. */
export async function verifiedOAuthQuery(auth: Auth, searchParams: SearchParams | string): Promise<URLSearchParams | null> {
  const all = new URLSearchParams();
  if (typeof searchParams === "string") new URLSearchParams(searchParams).forEach((v, k) => all.append(k, v));
  else for (const [k, v] of Object.entries(searchParams)) for (const x of [v ?? []].flat()) all.append(k, x);
  if (!all.has("sig")) return null;

  // Keep only the signed parameters, the same way the auth client does.
  const names = new Set(all.getAll("ba_param"));
  const signed = new URLSearchParams();
  for (const [k, v] of all) if (k === "sig" || k === "ba_param" || names.has(k)) signed.append(k, v);

  const { secret } = await auth.$context;
  return (await verifyOAuthQueryParams(signed.toString(), secret)) ? signed : null;
}

/**
 * The authorize URL to come back to once the person has signed in. Sign-in
 * is an emailed link, which arrives as a fresh request, so the magic link's
 * callback brings the person back here.
 */
export function authorizeUrl(signed: URLSearchParams) {
  const q = new URLSearchParams();
  for (const [k, v] of signed) if (!INTERNAL.has(k)) q.append(k, v);
  return `${AUTHORIZE_PREFIX}${q}`;
}

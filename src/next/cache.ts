import { cacheLife, cacheTag } from "next/cache";
import type { Content } from "../content";

/** Every public read carries this tag; every save expires it, so the site updates right away. */
export const CMS_TAG = "easy-cms";

declare global {
  var __easyCmsContent: Content | undefined;
}

/*
 * Cached reads live at module level and find the content API through a global
 * that createCms sets, because a "use cache" function can only close over
 * values it can serialize, and a database connection isn't one.
 */
function content(): Content {
  const c = globalThis.__easyCmsContent;
  if (!c) throw new Error("easy-cms isn't set up yet. Call createCms(config) in your cms.ts and import it before reading content.");
  return c;
}

export async function cachedList(key: string) {
  "use cache";
  cacheTag(CMS_TAG);
  cacheLife("hours");
  return content().list(key);
}

export async function cachedGet(key: string, id: number) {
  "use cache";
  cacheTag(CMS_TAG);
  cacheLife("hours");
  return content().get(key, id);
}

export async function cachedSingleton(key: string) {
  "use cache";
  cacheTag(CMS_TAG);
  cacheLife("hours");
  return content().getSingleton(key);
}

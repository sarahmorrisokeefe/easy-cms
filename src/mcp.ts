import { z } from "zod";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import type { CmsConfig, CollectionConfig, SingletonConfig } from "./config";
import { aiInput, fromAi, toAi, type Fields } from "./fields";
import { errorMessage, type Actor, type Content } from "./content";
import { siteUrl } from "./auth";

const ok = (text: string, data?: unknown): CallToolResult => ({
  content: [{ type: "text", text: data === undefined ? text : `${text}\n\n${JSON.stringify(data, null, 2)}` }],
});
const fail = (err: unknown): CallToolResult => ({ isError: true, content: [{ type: "text", text: errorMessage(err) }] });

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const DELETE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

/** "booster meeting" → "booster_meeting", for tool names. */
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

/**
 * The tools an AI assistant gets once an admin connects it, built from the
 * site's config: for each list, list / save / delete; for each settings
 * section, get / update. Everything goes through the content API, so changes
 * are validated and show up in Recent changes as made with AI.
 */
export function buildMcpServer(config: CmsConfig, content: Content, actor: Actor, onChange: () => void) {
  const tz = config.timezone;
  const sections = Object.entries(config.content)
    .map(([k, c]) => `${c.label} (${c.kind === "collection" ? "a list" : "settings"})`)
    .join(", ");
  const site = siteUrl();
  const iconPath = config.ai?.icon ?? config.brand?.logo;
  const icon = iconPath ? new URL(iconPath, `${site}/`).toString() : null;
  const server = new McpServer(
    {
      name: slug(config.name) || "site",
      title: `${config.name} website`,
      version: "1.0.0",
      websiteUrl: site,
      // Assistants like ChatGPT show this next to the connector's name.
      ...(icon ? { icons: [{ src: icon, mimeType: mimeOf(icon) }] } : {}),
    },
    {
      instructions:
        `Edits the ${config.name} website: ${sections}. Times are local to ${tz}. ` +
        "Read before you edit so you have the right ids, and confirm with the person before deleting anything. " +
        (config.ai?.instructions ?? ""),
    },
  );

  /** Runs a change, refreshes the public site, and reports errors as tool errors. */
  const change = async (fn: () => Promise<CallToolResult>) => {
    try {
      const result = await fn();
      onChange();
      return result;
    } catch (err) {
      return fail(err);
    }
  };

  const out = (fields: Fields, item: Record<string, unknown>) => {
    const o: Record<string, unknown> = {};
    if ("id" in item) o.id = item.id;
    for (const [k, f] of Object.entries(fields)) o[k] = toAi(f, item[k], tz);
    if ("sort" in item) o.order = item.sort;
    return o;
  };

  const inputShape = (fields: Fields) => {
    const shape: Record<string, z.ZodType> = {};
    for (const [k, f] of Object.entries(fields)) {
      const s = aiInput(f, tz);
      if (s) shape[k] = s;
    }
    return shape;
  };
  const fromInput = (fields: Fields, v: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fields[k] ? fromAi(fields[k], x, tz) : x]));

  for (const [key, c] of Object.entries(config.content)) {
    if (c.kind === "collection") registerCollection(key, c);
    else registerSingleton(key, c);
  }

  function registerCollection(key: string, c: CollectionConfig) {
    const one = slug(c.singular);
    const manual = !c.orderBy || c.orderBy === "manual";
    const about = c.description ? ` ${c.description}` : "";
    const id = z.number().int().positive();
    const shape = inputShape(c.fields);

    server.registerTool(
      `list_${key}`,
      { title: `List ${c.label.toLowerCase()}`, description: `Lists every ${c.singular} with ids for editing.${about}`, annotations: READ },
      async () => {
        const items = await content.list(key);
        return ok(`${items.length} ${items.length === 1 ? c.singular : c.label.toLowerCase()}.`, items.map((i) => out(c.fields, i)));
      },
    );

    server.registerTool(
      `save_${one}`,
      {
        title: `Add or edit ${c.singular}`,
        description:
          `Adds ${c.singular} when you leave out id. With an id, changes that ${c.singular}: only send the fields that change, and send null to clear an optional field.` +
          (Object.values(c.fields).some((f) => f.kind === "image") ? " Photos are uploaded in the dashboard." : "") +
          about,
        inputSchema: z.object({
          id: id.optional(),
          ...z.object(shape).partial().shape,
          ...(manual ? { order: z.number().int().min(0).max(100000).optional().describe("Position in the list. Lower shows first.") } : {}),
        }),
        annotations: WRITE,
      },
      (args) =>
        change(async () => {
          const { id: itemId, order, ...rest } = args as { id?: number; order?: number } & Record<string, unknown>;
          const v = fromInput(c.fields, rest);
          if (itemId === undefined) {
            const item = await content.create(actor, key, v, order);
            return ok(`Added "${content.titleOf(c, item)}".`, out(c.fields, item));
          }
          const item = await content.patch(actor, key, itemId, v, order);
          return ok(`Updated "${content.titleOf(c, item)}".`, out(c.fields, item));
        }),
    );

    server.registerTool(
      `delete_${one}`,
      { title: `Delete ${c.singular}`, description: `Removes ${c.singular} for good.`, inputSchema: z.object({ id }), annotations: DELETE },
      ({ id: itemId }) =>
        change(async () => {
          const item = await content.remove(actor, key, itemId);
          return ok(`Deleted "${content.titleOf(c, item)}".`);
        }),
    );
  }

  function registerSingleton(key: string, c: SingletonConfig) {
    const about = c.description ? ` ${c.description}` : "";
    server.registerTool(
      `get_${key}`,
      { title: `Read ${c.label}`, description: `Shows the current ${c.label}.${about}`, annotations: READ },
      async () => ok(`${c.label}:`, out(c.fields, await content.getSingleton(key))),
    );
    server.registerTool(
      `update_${key}`,
      {
        title: `Update ${c.label}`,
        description: `Changes ${c.label}. Only send the fields that change; send null to clear an optional field.${about}`,
        inputSchema: z.object(inputShape(c.fields)).partial(),
        annotations: WRITE,
      },
      (args) =>
        change(async () => {
          const saved = await content.patchSingleton(actor, key, fromInput(c.fields, args as Record<string, unknown>));
          return ok(`Updated ${c.label}.`, out(c.fields, saved));
        }),
    );
  }

  server.registerTool(
    "recent_changes",
    { title: "Recent changes", description: "The last 20 changes anyone made to the site, newest first.", annotations: READ },
    async () => ok("Recent changes:", await content.recentActivity(20)),
  );

  return server;
}

const mimeOf = (url: string) =>
  ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", svg: "image/svg+xml", webp: "image/webp", ico: "image/x-icon" })[
    url.split("?")[0].split(".").pop()!.toLowerCase()
  ] ?? "image/png";

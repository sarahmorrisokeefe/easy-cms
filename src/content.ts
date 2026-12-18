import { and, asc, desc, eq, max } from "drizzle-orm";
import { ZodError } from "zod";
import type { CmsConfig, CollectionConfig, ContentConfig, SingletonConfig } from "./config";
import { rolesOf } from "./config";
import { decode, encode, objectValidator, type AnyField, type Fields } from "./fields";
import type { DB } from "./db/client";
import { schema as s } from "./db/client";
import { fromLocalInput, toLocalInput } from "./dates";

/** Who made a change, and where from. Shown in the dashboard's Recent changes. */
export type Actor = { name: string; role: string; via: "dashboard" | "ai" };

export type Item = Record<string, unknown> & { id: number; sort: number; updatedAt: Date; updatedBy: string | null };

/** A friendly message from a validation error. */
export function errorMessage(err: unknown): string {
  if (err instanceof ZodError) return err.issues[0]?.message ?? "Check the form and try again.";
  if (err instanceof Error) return err.message;
  return "Something went wrong.";
}

const article = (word: string) => (/^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`);

/**
 * Every content change goes through here, whether it comes from the dashboard
 * or an AI assistant. Callers check who is signed in first; this validates the
 * input, saves it, and writes the activity log.
 */
export function createContent(config: CmsConfig, db: DB) {
  function def(key: string): ContentConfig {
    const c = config.content[key];
    if (!c) throw new Error(`There's no "${key}" section.`);
    return c;
  }
  function collectionDef(key: string): CollectionConfig {
    const c = def(key);
    if (c.kind !== "collection") throw new Error(`"${key}" is not a list.`);
    return c;
  }
  function singletonDef(key: string): SingletonConfig {
    const c = def(key);
    if (c.kind !== "singleton") throw new Error(`"${key}" is not a single settings section.`);
    return c;
  }

  function decodeAll(fields: Fields, data: Record<string, unknown>) {
    return Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, decode(f, data[k])]));
  }
  function encodeAll(fields: Fields, values: Record<string, unknown>) {
    return Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, encode(f, values[k])]));
  }
  function toItem(c: CollectionConfig, row: typeof s.entry.$inferSelect): Item {
    return { ...decodeAll(c.fields, row.data), id: row.id, sort: row.sort, updatedAt: row.updatedAt, updatedBy: row.updatedBy };
  }

  /** The name an item goes by in lists and the activity log. */
  function titleOf(c: CollectionConfig, item: Record<string, unknown>): string {
    const key = c.titleField ?? Object.entries(c.fields).find(([, f]) => f.kind === "text")?.[0];
    const v = key ? item[key] : null;
    return typeof v === "string" && v ? v : `${c.singular} #${item.id ?? ""}`.trim();
  }

  async function log(actor: Actor, action: string) {
    await db.insert(s.activityLog).values({ actorName: actor.name, action, via: actor.via });
  }

  function assertCanEdit(actor: Actor, key: string) {
    const c = def(key);
    if (c.editableBy && !c.editableBy.includes(actor.role)) {
      throw new Error(`Only ${c.editableBy.map((r) => rolesOf(config)[r]?.label ?? r).join(" or ")} can change ${c.label}.`);
    }
  }

  /** Runs the collection's own cross-field check. */
  function check(c: CollectionConfig, values: Record<string, unknown>) {
    // Whole-day ranges run from midnight of the first day to 11:59 PM of the last,
    // whoever sent them (the form already does this; AI assistants may send any time).
    for (const [name, f] of Object.entries(c.fields as Fields)) {
      if (f.kind !== "datetime" || !f.allDayWhen || values[f.allDayWhen] !== true) continue;
      const end = !!f.sameDayAs;
      const v = (values[name] ?? (end ? values[f.sameDayAs!] : null)) as Date | null;
      if (v instanceof Date) values[name] = fromLocalInput(`${toLocalInput(v, config.timezone).slice(0, 10)}T${end ? "23:59" : "00:00"}`, config.timezone);
    }
    const problem = c.validate?.(values as never);
    if (problem) throw new Error(problem);
    return values;
  }

  const sortValue = (v: unknown): number | string => (v instanceof Date ? v.getTime() : typeof v === "number" ? v : String(v ?? ""));

  return {
    titleOf,
    errorMessage,

    canEdit(role: string, key: string) {
      const c = def(key);
      return !c.editableBy || c.editableBy.includes(role);
    },

    /** Every item in a list, in display order. */
    async list(key: string): Promise<Item[]> {
      const c = collectionDef(key);
      const rows = await db.select().from(s.entry).where(eq(s.entry.collection, key)).orderBy(asc(s.entry.sort), asc(s.entry.id));
      const items = rows.map((r) => toItem(c, r));
      if (c.orderBy && c.orderBy !== "manual") {
        const { field: f, direction = "asc" } = c.orderBy;
        const dir = direction === "desc" ? -1 : 1;
        items.sort((a, b) => {
          const x = sortValue(a[f]);
          const y = sortValue(b[f]);
          return x < y ? -dir : x > y ? dir : 0;
        });
      }
      return items;
    },

    async get(key: string, id: number): Promise<Item | null> {
      const c = collectionDef(key);
      const [row] = await db.select().from(s.entry).where(and(eq(s.entry.collection, key), eq(s.entry.id, id)));
      return row ? toItem(c, row) : null;
    },

    async create(actor: Actor, key: string, input: Record<string, unknown>, sort?: number): Promise<Item> {
      assertCanEdit(actor, key);
      const c = collectionDef(key);
      const values = check(c, objectValidator(c.fields).parse(input));
      if (sort === undefined) {
        const [{ top }] = await db.select({ top: max(s.entry.sort) }).from(s.entry).where(eq(s.entry.collection, key));
        sort = (top ?? 0) + 10;
      }
      const [row] = await db.insert(s.entry).values({ collection: key, data: encodeAll(c.fields, values), sort, updatedBy: actor.name }).returning();
      const item = toItem(c, row);
      await log(actor, `added ${article(c.singular)}: "${titleOf(c, item)}"`);
      return item;
    },

    /** Replaces an item's fields. Leave `sort` out to keep its place. */
    async update(actor: Actor, key: string, id: number, input: Record<string, unknown>, sort?: number): Promise<Item> {
      assertCanEdit(actor, key);
      const c = collectionDef(key);
      const values = check(c, objectValidator(c.fields).parse(input));
      const [row] = await db
        .update(s.entry)
        .set({ data: encodeAll(c.fields, values), updatedBy: actor.name, ...(sort === undefined ? {} : { sort }) })
        .where(and(eq(s.entry.collection, key), eq(s.entry.id, id)))
        .returning();
      if (!row) throw new Error(`That ${c.singular} doesn't exist anymore.`);
      const item = toItem(c, row);
      await log(actor, `edited ${article(c.singular)}: "${titleOf(c, item)}"`);
      return item;
    },

    /** Changes only the fields given. Used by AI assistants. */
    async patch(actor: Actor, key: string, id: number, changes: Record<string, unknown>, sort?: number): Promise<Item> {
      const current = await this.get(key, id);
      if (!current) throw new Error(`There's no ${collectionDef(key).singular} with id ${id}.`);
      const defined = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
      return this.update(actor, key, id, { ...current, ...defined }, sort);
    },

    async remove(actor: Actor, key: string, id: number): Promise<Item> {
      assertCanEdit(actor, key);
      const c = collectionDef(key);
      const [row] = await db.delete(s.entry).where(and(eq(s.entry.collection, key), eq(s.entry.id, id))).returning();
      if (!row) throw new Error(`That ${c.singular} doesn't exist anymore.`);
      const item = toItem(c, row);
      await log(actor, `deleted ${article(c.singular)}: "${titleOf(c, item)}"`);
      return item;
    },

    /** A settings section's values, with defaults for anything never saved. */
    async getSingleton(key: string): Promise<Record<string, unknown>> {
      const c = singletonDef(key);
      const [row] = await db.select().from(s.singletonTable).where(eq(s.singletonTable.key, key));
      return decodeAll(c.fields, row?.data ?? {});
    },

    async setSingleton(actor: Actor, key: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
      assertCanEdit(actor, key);
      const c = singletonDef(key);
      const values = objectValidator(c.fields).parse(input);
      const data = encodeAll(c.fields, values);
      await db
        .insert(s.singletonTable)
        .values({ key, data, updatedBy: actor.name })
        .onConflictDoUpdate({ target: s.singletonTable.key, set: { data, updatedBy: actor.name, updatedAt: new Date() } });
      await log(actor, `updated ${c.label}`);
      return decodeAll(c.fields, data);
    },

    async patchSingleton(actor: Actor, key: string, changes: Record<string, unknown>) {
      const current = await this.getSingleton(key);
      const defined = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
      return this.setSingleton(actor, key, { ...current, ...defined });
    },

    async recentActivity(limit = 10) {
      return db.select().from(s.activityLog).orderBy(desc(s.activityLog.createdAt)).limit(limit);
    },

    log,
  };
}

export type Content = ReturnType<typeof createContent>;
export type { AnyField };

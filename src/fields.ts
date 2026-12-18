import { z } from "zod";
import { fromLocalInput, toLocalInput } from "./dates";

/**
 * Field types. Each one knows how to validate a value, read it from an admin
 * form, describe it to an AI assistant, and store it as JSON.
 *
 * `T` is the value your site code gets back when it reads content.
 */

type Base = {
  /** Shown above the input in the admin. */
  label: string;
  /** Short note next to the label, like "optional" or "shown on the home page". */
  hint?: string;
  /** Example text inside an empty input. */
  placeholder?: string;
  /** Extra help for AI assistants about what goes here. Defaults to the hint. */
  ai?: string;
  /** Fields that share a `row` name sit side by side in the admin form. */
  row?: string;
};

export type FieldKind =
  | "text"
  | "email"
  | "url"
  | "number"
  | "boolean"
  | "select"
  | "multiSelect"
  | "date"
  | "datetime"
  | "image"
  | "links";

export type Link = { label: string; href: string };

export interface Field<T = unknown, R extends boolean = boolean> extends Base {
  kind: FieldKind;
  required: R;
  /** Phantom type, never set. */
  readonly __type?: T;
  // Per-kind options
  max?: number;
  min?: number;
  multiline?: boolean;
  integer?: boolean;
  options?: Record<string, string>;
  default?: unknown;
  /** datetime: separate date and time boxes. */
  split?: boolean;
  /** datetime: only a time box; the date comes from this other datetime field. */
  sameDayAs?: string;
  /** datetime with split: label for the date box. */
  dateLabel?: string;
  /**
   * datetime: name of a boolean field that turns this into whole days. When it's
   * on, only dates are asked: a split field becomes the first day (from midnight)
   * and a sameDayAs field becomes the last day (to 11:59 PM).
   */
  allDayWhen?: string;
  /** datetime with allDayWhen: label for the date box in whole-day mode, like "First day". */
  allDayLabel?: string;
}

export type AnyField = Field<any, boolean>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Fields = Record<string, AnyField>;

/** The value a field holds: `T` when required, `T | null` when not. */
export type ValueOf<F> = F extends Field<infer T, infer R> ? (R extends true ? T : T | null) : never;
export type Values<F extends Fields> = { [K in keyof F]: ValueOf<F[K]> };

type Req<R extends boolean | undefined> = R extends true ? true : false;
type Opts<R extends boolean | undefined> = Base & { required?: R };

const make = <T, R extends boolean | undefined>(kind: FieldKind, o: Opts<R> & Partial<Field>): Field<T, Req<R>> =>
  ({ ...o, kind, required: (o.required ?? false) as Req<R> }) as Field<T, Req<R>>;

function toOptions(options: readonly string[] | Record<string, string>): Record<string, string> {
  return Array.isArray(options) ? Object.fromEntries(options.map((o) => [o, o])) : (options as Record<string, string>);
}

export const field = {
  /** One line of text. Use `multiline: true` for a paragraph box. */
  text: <R extends boolean | undefined = false>(o: Opts<R> & { max?: number; multiline?: boolean; default?: string }) =>
    make<string, R>("text", { max: o.multiline ? 4000 : 200, ...o }),
  /** A paragraph box. Same as `text({ multiline: true })`. */
  textarea: <R extends boolean | undefined = false>(o: Opts<R> & { max?: number; default?: string }) =>
    make<string, R>("text", { max: 4000, ...o, multiline: true }),
  email: <R extends boolean | undefined = false>(o: Opts<R>) => make<string, R>("email", { max: 200, ...o }),
  /** A link: a path on the site like /calendar, or a full https:// address. */
  url: <R extends boolean | undefined = false>(o: Opts<R>) => make<string, R>("url", { max: 500, ...o }),
  number: <R extends boolean | undefined = false>(o: Opts<R> & { min?: number; max?: number; integer?: boolean; default?: number }) =>
    make<number, R>("number", o),
  /** A checkbox. Always has a value (false when unchecked). */
  boolean: (o: Base & { default?: boolean }) => make<boolean, true>("boolean", { ...o, required: true }),
  /** Pick one. Options are a list, or { value: "Label" }. */
  select: <const O extends readonly string[] | Record<string, string>, R extends boolean | undefined = false>(
    o: Opts<R> & { options: O; default?: OptionKey<O> },
  ) => make<OptionKey<O>, R>("select", { ...o, options: toOptions(o.options) }),
  /** Pick any number. Always a list (empty when nothing is picked). */
  multiSelect: <const O extends readonly string[] | Record<string, string>>(o: Base & { options: O; default?: OptionKey<O>[] }) =>
    make<OptionKey<O>[], true>("multiSelect", { ...o, required: true, options: toOptions(o.options) }),
  /** A calendar day, stored as "YYYY-MM-DD". */
  date: <R extends boolean | undefined = false>(o: Opts<R>) => make<string, R>("date", o),
  /**
   * A date and time, typed in the site's time zone and returned as a Date.
   * `split: true` shows separate date and time boxes. `sameDayAs: "startsAt"`
   * shows only a time box and takes the date from that field, so moving the
   * start date moves the end with it.
   */
  datetime: <R extends boolean | undefined = false>(
    o: Opts<R> & { split?: boolean; dateLabel?: string; sameDayAs?: string; allDayWhen?: string; allDayLabel?: string },
  ) =>
    make<Date, R>("datetime", o),
  /** A photo upload. Holds the photo's public URL. AI assistants can't upload photos. */
  image: <R extends boolean | undefined = false>(o: Opts<R>) => make<string, R>("image", o),
  /** A list of links, typed one per line as "Label | https://…". Always a list. */
  links: (o: Base & { max?: number }) => make<Link[], true>("links", { max: 20, ...o, required: true }),
};

type OptionKey<O> = O extends readonly (infer S)[] ? S : O extends Record<infer K, string> ? K : never;

/* ---------- Behavior per kind ---------- */

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
const isLink = (v: string) => v.startsWith("/") || v.startsWith("#") || /^https?:\/\//.test(v) || /^mailto:/.test(v) || /^tel:/.test(v);

/**
 * The zod schema that every write goes through, from the dashboard or an AI
 * assistant. Values here are already in their stored shape (datetimes are Dates).
 */
export function validator(f: AnyField): z.ZodType {
  const need = `Add ${f.kind === "image" ? "a photo" : lower(f.label)}.`;
  let s: z.ZodType<any, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  switch (f.kind) {
    case "text":
      s = z.string().trim().max(f.max ?? 200, `${f.label} can be up to ${f.max} characters.`);
      if (f.required) s = (s as z.ZodString).min(1, need);
      break;
    case "email":
      s = z.email(`${f.label} doesn't look like an email address.`).max(200);
      break;
    case "url":
      s = z.string().trim().max(f.max ?? 500).refine(isLink, `${f.label} should start with / or https://`);
      break;
    case "number": {
      let n = z.coerce.number({ message: `${f.label} has to be a number.` });
      if (f.integer) n = n.int(`${f.label} has to be a whole number.`);
      if (f.min !== undefined) n = n.min(f.min);
      if (f.max !== undefined) n = n.max(f.max);
      s = n;
      break;
    }
    case "boolean":
      return z.preprocess((v) => v ?? undefined, z.boolean().default((f.default as boolean) ?? false));
    case "select":
      s = z.enum(Object.keys(f.options!) as [string, ...string[]], { message: `Pick ${lower(f.label)}.` });
      break;
    case "multiSelect":
      return z.preprocess((v) => v ?? undefined, z.array(z.enum(Object.keys(f.options!) as [string, ...string[]])).default((f.default as string[]) ?? []));
    case "date":
      s = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${f.label} should be a date like 2027-03-12.`);
      break;
    case "datetime":
      s = z.date({ message: `${f.label} needs a date and time.` });
      break;
    case "image":
      s = z.string().max(1000);
      break;
    case "links":
      return z.preprocess(
        (v) => v ?? undefined,
        z
        .array(z.object({ label: z.string().trim().min(1).max(80), href: z.string().trim().max(500).refine(isLink, "Links should start with / or https://") }))
        .max(f.max ?? 20)
        .default([]),
      );
  }
  const blankToNull = z.any().transform(emptyToNull);
  if (f.required) return blankToNull.refine((v) => v !== null && v !== undefined, need).pipe(s);
  return blankToNull.pipe(s.nullish()).transform((v) => v ?? null);
}

/** Builds the validator for a whole set of fields. */
export function objectValidator(fields: Fields) {
  const schema = z.object(Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, validator(f)])));
  // Missing keys count as empty, so leaving out an optional field is fine.
  const blank = Object.fromEntries(Object.keys(fields).map((k) => [k, null]));
  return { parse: (input: Record<string, unknown>) => schema.parse({ ...blank, ...input }) as Record<string, unknown> };
}

/** Reads one field from an admin form. Image fields are handled by the caller (they need an upload). */
export function fromForm(f: AnyField, name: string, form: FormData, timezone: string): unknown {
  const raw = form.get(name);
  const str = typeof raw === "string" ? raw : "";
  switch (f.kind) {
    case "boolean":
      return raw === "on" || raw === "true";
    case "multiSelect":
      return form.getAll(name).map(String);
    case "number":
      return str.trim() === "" ? null : Number(str);
    case "datetime": {
      if (f.allDayWhen && (form.get(f.allDayWhen) === "on" || form.get(f.allDayWhen) === "true")) {
        const date = String(form.get(`${name}__date`) ?? "").slice(0, 10);
        return date ? fromLocalInput(`${date}T${f.sameDayAs ? "23:59" : "00:00"}`, timezone) : null;
      }
      if (f.sameDayAs) {
        const time = String(form.get(`${name}__time`) ?? "");
        const startDate = String(form.get(`${f.sameDayAs}__date`) ?? form.get(f.sameDayAs) ?? "").slice(0, 10);
        return time && startDate ? fromLocalInput(`${startDate}T${time}`, timezone) : null;
      }
      if (f.split) {
        const date = String(form.get(`${name}__date`) ?? "");
        const time = String(form.get(`${name}__time`) ?? "");
        if (!date) return null;
        if (!time) throw new Error(`Add a time for ${lower(f.label)}.`);
        return fromLocalInput(`${date}T${time}`, timezone);
      }
      return str ? fromLocalInput(str, timezone) : null;
    }
    case "links":
      return parseLinks(str);
    default:
      return str;
  }
}

/** "Label | https://…" per line → links. */
export function parseLinks(text: string): Link[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.lastIndexOf("|");
      return i === -1 ? { label: l, href: l } : { label: l.slice(0, i).trim(), href: l.slice(i + 1).trim() };
    });
}

/** The string an admin input starts with. */
export function toFormValue(f: AnyField, value: unknown, timezone: string): string {
  if (value === null || value === undefined) return f.default !== undefined && typeof f.default !== "object" ? String(f.default) : "";
  switch (f.kind) {
    case "datetime":
      return toLocalInput(value as Date, timezone);
    case "links":
      return (value as Link[]).map((l) => `${l.label} | ${l.href}`).join("\n");
    default:
      return String(value);
  }
}

/** Stored JSON → the value site code reads. */
export function decode(f: AnyField, raw: unknown): unknown {
  if (raw === undefined || raw === null) {
    if (f.kind === "multiSelect" || f.kind === "links") return (f.default as unknown[]) ?? [];
    if (f.kind === "boolean") return (f.default as boolean) ?? false;
    return f.default ?? null;
  }
  if (f.kind === "datetime") return new Date(raw as string);
  return raw;
}

/** Validated value → JSON for the database. */
export function encode(f: AnyField, value: unknown): unknown {
  if (f.kind === "datetime" && value instanceof Date) return value.toISOString();
  return value ?? null;
}

/* ---------- For AI assistants ---------- */

/** The input schema an AI assistant sees for one field. Datetimes are local "YYYY-MM-DDTHH:mm" strings. */
export function aiInput(f: AnyField, timezone: string): z.ZodType | null {
  const about = [f.ai ?? f.hint, f.placeholder && `For example: ${f.placeholder}`].filter(Boolean).join(". ");
  const d = (s: z.ZodType, extra?: string) => s.describe([f.label, about, extra].filter(Boolean).join(". "));
  switch (f.kind) {
    case "image":
      return null;
    case "text":
    case "email":
    case "url":
      return d(f.required ? z.string().min(1).max(f.max ?? 4000) : z.string().max(f.max ?? 4000).nullable());
    case "number":
      return d(f.required ? z.number() : z.number().nullable());
    case "boolean":
      return d(z.boolean());
    case "select": {
      const e = z.enum(Object.keys(f.options!) as [string, ...string[]]);
      return d(f.required ? e : e.nullable(), `One of: ${optionHelp(f)}`);
    }
    case "multiSelect":
      return d(z.array(z.enum(Object.keys(f.options!) as [string, ...string[]])), `Any of: ${optionHelp(f)}`);
    case "date":
      return d(f.required ? z.string().regex(/^\d{4}-\d{2}-\d{2}$/) : z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), "YYYY-MM-DD");
    case "datetime": {
      const t = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Use YYYY-MM-DDTHH:mm");
      const whole = f.allDayWhen ? `When ${f.allDayWhen} is true only the date counts (${f.sameDayAs ? "the last day" : "the first day"}); use T00:00` : "";
      return d(f.required ? t : t.nullable(), [`Local time in ${timezone} as YYYY-MM-DDTHH:mm`, whole].filter(Boolean).join(". "));
    }
    case "links":
      return d(z.array(z.object({ label: z.string(), href: z.string() })));
  }
}

/** Converts what an AI assistant sent into the stored shape. */
export function fromAi(f: AnyField, value: unknown, timezone: string): unknown {
  if (f.kind === "datetime" && typeof value === "string") return fromLocalInput(value, timezone);
  return value;
}

/** Converts a stored value into what an AI assistant reads. */
export function toAi(f: AnyField, value: unknown, timezone: string): unknown {
  if (f.kind === "datetime" && value instanceof Date) return toLocalInput(value, timezone);
  return value;
}

const optionHelp = (f: AnyField) =>
  Object.entries(f.options!)
    .map(([k, v]) => (k === v ? k : `${k} (${v})`))
    .join(", ");

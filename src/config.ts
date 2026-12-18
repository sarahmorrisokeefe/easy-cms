import type React from "react";
import type { Fields, Values } from "./fields";

export type Role = {
  /** Shown in the admin, like "Director". */
  label: string;
  /** Can add and remove the people who sign in, and see everyone's AI connections. */
  manageUsers?: boolean;
};

export type CollectionConfig<F extends Fields = Fields> = {
  kind: "collection";
  /** Plural name for the admin menu, like "Events". */
  label: string;
  /** One item, like "event". Used in buttons ("Add an event") and AI tool names. */
  singular: string;
  /** One line under the heading in the admin. Also tells AI assistants what this is. */
  description?: string;
  fields: F;
  /** Which field names an item in lists. Defaults to the first text field. */
  titleField?: keyof F & string;
  /** A second line in admin lists, like the date or role. */
  summary?(item: Values<F>): string | null | undefined;
  /**
   * How items are ordered. "manual" (the default) gives each item an Order
   * number in the admin. Or sort by a field, like { field: "startsAt" }.
   */
  orderBy?: "manual" | { field: keyof F & string; direction?: "asc" | "desc" };
  /** Roles that can edit this. Defaults to everyone who can sign in. */
  editableBy?: string[];
  /** Checks across fields, like "the end has to be after the start". Return a message to reject the save. */
  validate?(item: Values<F>): string | null | undefined;
  /** Items to tuck under a collapsed "Past" section in the admin, like events that are over. */
  archived?(item: Values<F>): boolean;
};

export type SingletonConfig<F extends Fields = Fields> = {
  kind: "singleton";
  label: string;
  description?: string;
  fields: F;
  editableBy?: string[];
};

export type ContentConfig = CollectionConfig<Fields> | SingletonConfig<Fields>;

export type CmsConfig<C extends Record<string, ContentConfig> = Record<string, ContentConfig>> = {
  /** The site's name, used in the admin, sign-in emails, and for AI assistants. */
  name: string;
  /** IANA time zone that dates are typed and shown in, like "America/New_York". */
  timezone: string;
  /** Everything an admin can edit, in menu order. Keys become URLs (/admin/events) and must be lowercase. */
  content: C;
  /** Roles people can have. The first one is the default. Defaults to a single "admin" role. */
  roles?: Record<string, Role>;
  brand?: {
    /** Path or URL of a square-ish logo, shown in the admin and sign-in emails. */
    logo?: string;
    /** Button and highlight color. */
    accent?: string;
    /** Text color on the accent. */
    accentText?: string;
    /** Sidebar and header color. */
    dark?: string;
  };
  /** Who sign-in emails come from, like "My Site <signin@auth.example.com>". Defaults to AUTH_EMAIL_FROM. */
  emailFrom?: string;
  ai?: {
    /** Turn off the AI assistant connector. On by default. */
    enabled?: boolean;
    /** Extra instructions for AI assistants about this site. */
    instructions?: string;
    /**
     * The picture AI assistants show next to this site, like "/icon.png". Use a
     * square PNG. Defaults to the brand logo.
     */
    icon?: string;
  };
  /** Shown on the sign-in page, like "Only directors and booster presidents can sign in." */
  signInNote?: string;
  /** Your own sign-in email (a React Email component), in place of the built-in one. */
  signInEmail?: (props: SignInEmailInput) => React.ReactElement;
};

export type SignInEmailInput = {
  url: string;
  siteUrl: string;
  firstName?: string;
  /** True when an AI assistant is being connected, not a plain sign-in. */
  connecting: boolean;
};

export function collection<const F extends Fields>(c: Omit<CollectionConfig<F>, "kind">): CollectionConfig<F> {
  return { ...c, kind: "collection" };
}

export function singleton<const F extends Fields>(c: Omit<SingletonConfig<F>, "kind">): SingletonConfig<F> {
  return { ...c, kind: "singleton" };
}

export function defineCms<const C extends Record<string, ContentConfig>>(config: CmsConfig<C>): CmsConfig<C> {
  for (const key of Object.keys(config.content)) {
    if (!/^[a-z][a-z0-9_]*$/.test(key)) throw new Error(`Content key "${key}" must be lowercase letters, numbers, and underscores.`);
    if (["settings", "ai"].includes(key)) throw new Error(`"${key}" is used by the admin itself. Pick another name.`);
  }
  return config;
}

export const DEFAULT_ROLES: Record<string, Role> = { admin: { label: "Admin", manageUsers: true } };

export const rolesOf = (c: CmsConfig) => c.roles ?? DEFAULT_ROLES;

/* ---------- Types for reading content ---------- */

export type EntryMeta = { id: number; sort: number; updatedAt: Date; updatedBy: string | null };

export type ItemOf<C> = C extends CollectionConfig<infer F> ? Values<F> & EntryMeta : never;
export type DataOf<C> = C extends SingletonConfig<infer F> ? Values<F> : never;

export type CollectionKeys<C extends Record<string, ContentConfig>> = { [K in keyof C]: C[K] extends { kind: "collection" } ? K : never }[keyof C] & string;
export type SingletonKeys<C extends Record<string, ContentConfig>> = { [K in keyof C]: C[K] extends { kind: "singleton" } ? K : never }[keyof C] & string;

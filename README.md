# easy-cms

A small, config-driven CMS for Next.js sites. You describe what's editable in one file, and you get:

- **An admin at `/admin`** with a form for every list and settings section, photo uploads, and a "Recent changes" log
- **Email sign-in links** (no passwords), only for people you've added, with roles
- **An AI assistant connector**: admins can connect ChatGPT or Claude over MCP and edit the site by chatting. Every change is validated and logged as made with AI
- **Cached public reads** that refresh the moment anyone saves

It grew out of the BRHS Music site and runs on Next.js 16 (Cache Components), Postgres via Drizzle, better-auth, and Resend.

![The events list in the admin](docs/admin-events.png)

## How it works

You write a `cms.config.ts`:

```ts
import { collection, defineCms, field, singleton } from "easy-cms";

export default defineCms({
  name: "Riverside Choir",
  timezone: "America/New_York",
  brand: { logo: "/logo.svg", accent: "#e0a526", accentText: "#1b1a17", dark: "#1f2a44" },
  roles: {
    director: { label: "Director", manageUsers: true },
    volunteer: { label: "Volunteer" },
  },
  content: {
    events: collection({
      label: "Events",
      singular: "event",
      orderBy: { field: "startsAt" },
      fields: {
        title: field.text({ label: "Event name", required: true }),
        startsAt: field.datetime({ label: "Starts", required: true, row: "when" }),
        endsAt: field.datetime({ label: "Ends", row: "when" }),
        groups: field.multiSelect({ label: "Which groups?", options: { youth: "Youth choir", adult: "Adult choir" } }),
        details: field.textarea({ label: "Details for families" }),
      },
    }),
    banner: singleton({
      label: "Banner",
      fields: {
        enabled: field.boolean({ label: "Show the banner" }),
        message: field.text({ label: "Message", max: 240 }),
      },
    }),
  },
});
```

and read it from your pages, fully typed:

```tsx
const [events, banner] = await Promise.all([cms.list("events"), cms.getSingleton("banner")]);
events[0].startsAt; // Date
banner.enabled; // boolean
```

Content is stored as JSON in a few shared tables, so adding or changing a field never needs a database migration. The package's own tables are created by `setupDatabase` (below).

A full working site is in [`examples/basic`](examples/basic).

## Add it to a site

### 1. Install

The repo is private, so install it from GitHub (your machine needs GitHub access to it):

```bash
pnpm add github:sarahmorrisokeefe/easy-cms
```

Then in `next.config.ts`:

```ts
const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["easy-cms"], // it ships TypeScript source
  experimental: { serverActions: { bodySizeLimit: "4mb" } }, // photo uploads
};
```

If pnpm complains about the release age of `@modelcontextprotocol/*`, copy the `minimumReleaseAgeExclude` block from this repo's `pnpm-workspace.yaml`.

### 2. Write `cms.config.ts` and `src/cms.ts`

```ts
// src/cms.ts
import { createCms } from "easy-cms/next";
import config from "../cms.config";

export const cms = createCms(config);
```

### 3. Add the route files

These are one or two lines each. Copy them from [`examples/basic/src`](examples/basic/src):

| File | What it does |
| --- | --- |
| `app/cms-action.ts` | The one server action every admin form posts to |
| `app/(cms)/layout.tsx` | Loads `easy-cms/styles.css` for the admin and sign-in pages |
| `app/(cms)/admin/[[...path]]/page.tsx` | The whole admin |
| `app/(cms)/login/page.tsx`, `login/confirm/page.tsx` | Sign-in. The confirm step stops school and work mail scanners from using up the link |
| `app/(cms)/consent/page.tsx` | Where an admin approves an AI assistant |
| `app/api/auth/[...all]/route.ts` | Sign-in and OAuth endpoints |
| `app/mcp/route.ts`, `app/.well-known/[...path]/route.ts` | The AI assistant connector and its discovery documents |
| `proxy.ts` | Sends signed-out visitors from `/admin` to `/login` |

### 4. Set up the database on deploy

```ts
// scripts/setup-db.ts
import { setupDatabase } from "easy-cms/setup";
import config from "../cms.config";

await setupDatabase(config, {
  // Optional: runs once, on an empty database.
  seed: async (content, actor) => {
    await content.setSingleton(actor, "banner", { enabled: false, message: "" });
  },
});
```

and make your build run it first: `"build": "tsx scripts/setup-db.ts && next build"`. It creates the tables, adds everyone in `ADMINS`, and seeds an empty database. Without `DATABASE_URL` it does nothing, so local builds still work.

### 5. Environment variables

See [`examples/basic/.env.example`](examples/basic/.env.example).

| Variable | |
| --- | --- |
| `DATABASE_URL` | Postgres. Neon URLs use Neon's serverless driver |
| `BETTER_AUTH_SECRET` | Random string: `openssl rand -base64 32` |
| `SITE_URL` | The real public `https://` address in production. AI assistant tokens are tied to it |
| `ADMINS` | `Name\|email\|role;Name\|email\|role`. Added on every deploy |
| `RESEND_API_KEY`, `AUTH_EMAIL_FROM` | Sends sign-in emails. Without a key, links print in the terminal |
| `BLOB_READ_WRITE_TOKEN` | Photo uploads on Vercel. Locally, photos go to `public/uploads` |

## Config reference

**Field types** (all take `label`, and optionally `hint`, `placeholder`, `ai` (extra help for AI assistants), and `row`, which puts fields with the same row name side by side):

| Field | Value you read | Notes |
| --- | --- | --- |
| `field.text({ max, multiline })` | `string` | `field.textarea()` is `text({ multiline: true })` |
| `field.email()`, `field.url()` | `string` | URLs can be site paths like `/calendar` |
| `field.number({ min, max, integer })` | `number` | |
| `field.boolean()` | `boolean` | Always set |
| `field.select({ options })` | one of the option keys | Options are a list or `{ value: "Label" }` |
| `field.multiSelect({ options })` | array of option keys | Always an array |
| `field.date()` | `"YYYY-MM-DD"` | |
| `field.datetime({ split, sameDayAs })` | `Date` | Typed and shown in the config's `timezone`. `split` shows separate date and time boxes; `sameDayAs: "startsAt"` shows only a time and takes the date from that field. `allDayWhen: "allDay"` (naming a boolean field) switches both to dates only while that box is checked, for trips and camps: the start becomes the first day from midnight and the end the last day until 11:59 PM; `allDayLabel` names the date box in that mode |
| `field.image()` | URL `string` | Shrunk in the browser before upload. AI assistants can't upload |
| `field.links()` | `{ label, href }[]` | Typed one per line as `Label \| https://…` |

Add `required: true` to anything except booleans, multi-selects, and links. Optional fields read as `null` when empty.

**`collection({ ... })`**: a list. `label`, `singular`, `fields`, plus optional `description`, `titleField`, `summary(item)` (second line in admin lists), `orderBy` (`"manual"` with an Order box, the default, or `{ field, direction }`), `editableBy` (role names), `validate(item)` (return a message to reject a save, like an end time before the start), and `archived(item)` (tucks items like past events under a collapsed "Past" section in the admin).

**`singleton({ ... })`**: one settings section, like a banner or contact info. `label`, `fields`, optional `description` and `editableBy`.

**Top level**: `name`, `timezone`, `content`, and optional `roles` (the first is the default; roles with `manageUsers` can add and remove people), `brand`, `emailFrom`, `signInNote`, `signInEmail` (your own React Email component), and `ai` (`{ enabled, instructions, icon }`; `icon` is the square picture ChatGPT and other assistants show for the connector, defaulting to `brand.logo`).

## Moving an existing site onto it

`setupDatabase` is safe on a database that already has better-auth's tables (it keeps your people, sessions, and AI connections), and it tracks its own migrations separately from yours. Its `seed` gets the database too, so it can copy content from your old tables into easy-cms in one SQL statement per table. It only runs while easy-cms has no content, so it happens once. Your old tables are left alone.

## Reading and writing from code

- `cms.list(key)`, `cms.get(key, id)`, `cms.getSingleton(key)`: cached reads for public pages
- `cms.content`: uncached reads and writes. Writes take an actor, like `{ name: "Import script", role: "director", via: "dashboard" }`, so they're validated and logged like any other change
- `cms.getAdmin()` / `cms.requireAdmin()`: for custom admin pages of your own
- `CMS_TAG` from `easy-cms/next`: the cache tag every read uses, if you cache your own derived data

## Working on easy-cms itself

```bash
pnpm install
createdb easy_cms_example
cp examples/basic/.env.example examples/basic/.env.local   # fill in BETTER_AUTH_SECRET and ADMINS
pnpm --filter example db:setup
pnpm example            # http://localhost:4330
pnpm typecheck
```

After changing `src/db/schema.ts`, run `pnpm db:generate` and commit the new file in `drizzle/`. Sites pick it up on their next deploy.

## Not in yet

- Rich text, nested lists inside an item, drag-to-reorder, and drafts
- A published npm package. For now, install from GitHub

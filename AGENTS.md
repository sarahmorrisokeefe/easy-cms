# easy-cms

A config-driven CMS package for Next.js 16 sites. `src/` is the package (shipped as TypeScript source; sites use `transpilePackages`). `examples/basic` is a working site that uses it.

- Next.js 16 has breaking changes from older versions. Read the guide in `node_modules/next/dist/docs/` before changing Next-specific code (`"use cache"`, `updateTag`, `proxy.ts`, Suspense rules for Cache Components).
- Every content write goes through `src/content.ts`, which validates with the field definitions in `src/fields.ts` and writes the activity log. The admin (`src/next/actions.ts`) and the AI tools (`src/mcp.ts`) both call it.
- Adding a field type means updating `validator`, `fromForm`, `toFormValue`, `decode`/`encode`, and `aiInput` in `src/fields.ts`, plus `FieldInput` in `src/next/ui/admin.tsx`, and the README table.
- Check changes with `pnpm typecheck` and by building and clicking through `examples/basic`.

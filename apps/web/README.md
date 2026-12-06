# contatempo web

The contatempo app: Next.js on Supabase, deployed to Vercel. The repo uses [Bun](https://bun.sh) as its package manager and script runner.

## Getting started

```bash
bun install          # from the repo root
bun run dev          # from apps/web, then open http://localhost:3000
```

The app reads `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from `.env.local`; `vercel env pull` writes them.

## Checks

```bash
bun run check-types
bun run lint
bun test                   # unit tests, against an in-memory fake, in jsdom
bun run test:integration   # against a local Supabase, see integration/README.md
```

Both run on `bun test`. The unit tests' browser is jsdom, registered as globals by `test/dom.ts`
before `test/setup.ts`, as `bunfig.toml` says.

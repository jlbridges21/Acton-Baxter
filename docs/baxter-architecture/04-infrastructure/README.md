# Infrastructure — hosting, runtime, jobs, auth, testing

```mermaid
flowchart TB
  subgraph Vercel["Vercel (project: acton-baxter)"]
    MW["middleware.ts<br/>session refresh · auth redirects ·<br/>design.actonadu.com → /design"]
    PAGES["App Router pages (114)"]
    API["API routes (226)"]
    CRON["Cron: */2 * * * *<br/>→ /api/internal/process-jobs"]
  end
  subgraph Supabase["Supabase"]
    AUTH["Auth (email + password)"]
    PG[("Postgres + pgvector + pg_trgm<br/>RLS")]
    ST["Storage (11 buckets)"]
  end
  USER["Browser / phone PWA"] --> MW --> PAGES
  USER --> API
  SLACK["Slack"] --> API
  CRON --> API
  PAGES & API --> AUTH & PG & ST
  API --> EXT["External APIs<br/>(see 03-integrations)"]
```

| Layer           | Technology                                                       | Notes                                                                                                               |
| --------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Framework       | **Next.js 16.2** App Router, React 19.2, TypeScript              | Read `node_modules/next/dist/docs/` before coding — this Next version has breaking changes (see `AGENTS.md`)        |
| Hosting         | Vercel                                                           | `vercel.json`: framework nextjs, `npm run build`, one cron. Prod URL `https://acton-baxter.vercel.app`              |
| Database        | Supabase Postgres                                                | 88 migrations, applied **by hand** in the Supabase SQL editor (no `supabase/config.toml`, no seed file)             |
| Auth            | Supabase Auth, email + password                                  | No SSO for app login; Google OAuth is only for connectors                                                           |
| Files           | Supabase Storage                                                 | 11 buckets — see [../05-data/storage-buckets.md](../05-data/storage-buckets.md)                                     |
| Background work | `report_jobs` table + Vercel cron + Next `after()`               | [background-jobs.md](background-jobs.md)                                                                            |
| Styling         | Tailwind v4                                                      |                                                                                                                     |
| Tests           | Vitest (unit ~273 files, integration), Playwright (10 E2E specs) | [deployment-and-testing.md](deployment-and-testing.md)                                                              |
| CI              | **None** — no `.github/workflows`                                | Verification is run locally: `npm run format && npm run lint && npm run typecheck && npm run test && npm run build` |
| Git workflow    | Commit & push directly to `main`                                 |                                                                                                                     |

## Files in this folder

- [background-jobs.md](background-jobs.md) — the durable job queue and the 2-minute cron
- [auth-and-roles.md](auth-and-roles.md) — login, roles, middleware, public paths
- [security.md](security.md) — secrets, encryption, headers, rate limits, RLS approach
- [deployment-and-testing.md](deployment-and-testing.md) — build, env, test suites

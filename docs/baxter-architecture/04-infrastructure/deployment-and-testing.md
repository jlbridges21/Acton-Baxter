# Deployment and testing

## Local development

```bash
npm install
```

```bash
npm run dev
```

Needs a `.env.local` (copy `.env.example`; add the `JOBTREAD_*` vars it's missing). Without provider keys, mock mode (`ENABLE_MOCK_RESEARCH`) keeps Property Research and PEM NEAT usable.

## Before every change ships

```bash
npm run format && npm run lint && npm run typecheck && npm run test && npm run build
```

`npm run build` is required — the other checks don't exercise route-segment analysis or the production bundle.

## Deploying

- Push to `main` → Vercel builds (`npm run build`) and deploys. No CI pipeline gates it.
- **Database migrations are manual:** paste each new `supabase/migrations/NNN_*.sql` into the Baxter project's Supabase SQL editor, in order. Several migration headers warn not to use the Cursor Supabase connector ("that project is not Baxter").
- New env vars must be added in Vercel project settings.
- Checklist: `docs/production-checklist.md`.

## Next.js config (`next.config.ts`)

`poweredByHeader: false`; `serverExternalPackages`: `unpdf`, `archiver`, `ffmpeg-static`; remote images only from `*.supabase.co`.

## Test suites

| Suite       | Command                         | Scope                                                                                                                                  |
| ----------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Unit        | `npm run test` (Vitest)         | ~273 files in `tests/unit` — incl. org-routing evals, slash-command manifest sync, HR checklist mapping                                |
| Integration | `npm run test:integration`      | Live provider tests (`live-providers`, `pem-assessment-live`, `pem-si-live`), only when `RUN_LIVE_INTEGRATION_TESTS` is set            |
| E2E         | `npm run test:e2e` (Playwright) | 10 specs; runs `next dev` on port 3100 with auth bypass, mock research, JobTread fixture, GHL off, local Supabase at `127.0.0.1:54321` |

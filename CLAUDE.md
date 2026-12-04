# Campus social app (working name, TBD)

A private social app for one college campus. Read `SPEC.md` (what we build) and `PLAN.md` (the steps) before doing anything. Work on ONE step of PLAN.md at a time, and only the step I ask for.

## Stack
- Next.js (App Router) + TypeScript + Tailwind CSS
- Supabase: Postgres, Auth, Storage (use `@supabase/ssr` for Next.js)
- Hosting: Vercel (app) + Supabase cloud (data)

## Commands
- `npm run dev` starts the app
- `npm run lint` checks code style
- `npx tsc --noEmit` checks types
- `npm run build` must pass before every commit

## Rules
- Keep code simple and readable. No clever tricks. Short files, plain-English comments.
- Do not add a new library without asking me first.
- Never delete files or old migrations without asking. Database changes go in a NEW file in `supabase/migrations/`.
- Security is enforced in the database (Row Level Security), never only in the UI.
- Never put secret keys in code or in git. Secrets live in `.env.local` only. Never use the Supabase service-role key in browser code.
- Never expose a user's email or real identity in any public table, page or API response.
- After every change run lint, type check and build, and show me the output.

## When something breaks
- Explain the error in plain English first, then find the ROOT CAUSE. Do not hide errors or add workarounds just to silence them.
- IMPORTANT: if a fix fails twice, STOP. Do not try a third time. Tell me what you tried, what you think is wrong, and what you would try next, then wait for me.

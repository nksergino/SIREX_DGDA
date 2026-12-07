# Project memory

## Product intent & audience

- SIREX web application built from a PDF specification; internal/administrative system (DGDA context) with role-based access including a super-admin role.
- Authentication via numeric "matricule" + password (e.g. `907001` / `DGDA@2027`).
- Handles SYDONIA data (≈8,310 rows displayed after login).

## Brand personality & voice

- Not yet explicitly defined; production-quality, polished presentation expected per global instructions.

## Visual design & UX direction

- Stack: Vite + React (JSX), Tailwind CSS, Lucide React icons.
- Path alias `@/` maps to `src/`.
- No UI theme/icon packages beyond Lucide React unless explicitly requested.
- No established design tokens or component patterns yet.

## Decisions, constraints & rationale

- Backend: Supabase. Project was migrated from `afxzsdgolinaqlelenbd` to `mwwdomavlkifgcajdzpp` (new Supabase project); config via `.env`.
- Gotcha learned: the preview/dev server injects env vars at startup — after changing `.env`, a server restart or full page reload is needed or the browser keeps calling the old project (caused a confusing "old project" error on login).
- Super-admin account seeded via SQL migration; matricule `907001`, password `DGDA@2027`; credentials verified working on the new project.
- Migrations are plain SQL files in a migrations directory; three filenames had a double `.sql.sql` extension (fixed).

## Open questions & assumptions

- Full SIREX feature scope beyond admin/auth not yet captured.
- Migration runner not identified; Supabase assumed for data access patterns.
- No confirmation of additional user roles beyond super admin.
- UI/UX direction still to be inferred from PDF spec or future requests.
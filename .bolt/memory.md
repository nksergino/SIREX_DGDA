# Project memory

## Product intent & audience

- SIREX web application built from a PDF specification; internal/administrative system (DGDA context) with role-based access including a super-admin role.
- Handles SYDONIA customs data (≈8,310 rows displayed after login).
- Login uses a 6-digit numeric "matricule" (not email) mapped to a Supabase Auth user.
- Includes a super-admin-only module "Importation des données douanières": select a local `.xls`/`.xlsx` file, parse and import into Supabase, with four separate import types (DCL, Recettes, Prise en charge, Accises locales), each into its own dedicated table. Categories must never be mixed.
- Import screen shows: recognized columns, row count, duplicates, rejected rows/errors, and a 10-row preview before/during import.
- Import history is logged per import: file name, type, date, user, rows read, added, duplicates, rejected.
- Dashboard is filterable by real period (date field from file, not filename labels like month names), bureau, NIF, importer, code ADD, tariff position (position tarifaire), and data type.

## Brand personality & voice

- Not yet explicitly defined; production-quality, polished presentation expected per global instructions.

## Visual design & UX direction

- Stack: Vite + React (JSX), Tailwind CSS, Lucide React icons; `@/` path alias maps to `src/`.
- No UI theme/icon packages beyond Lucide React unless explicitly requested.
- Login shows distinct error messages: matricule introuvable, compte désactivé, compte non lié à Auth, mot de passe invalide, problème réseau.
- Import module lives in the lateral navigation menu, super-admin only; pre-import analysis screen follows a select-file-from-computer flow.

## Decisions, constraints & rationale

- Backend: Supabase. Active project: `mwwdomavlkifgcajdzpp` (SIREX_DGDA). Never touch old project `afxzsdgolinaqlelenbd`; no data deletion.
- GitHub repo `nksergino/SIREX_DGDA` exists but is not accessible from this environment; user must sync manually.
- Environment resets `.env` to the old project at session start; durable fix: Supabase URL and anon key hardcoded in `src/lib/supabase.ts` (env vars only as fallback). Never store these values in memory or docs.
- Login flow: matricule lookup in profiles table; requires active, non-blocked account with role `super_admin` and a linked valid Supabase Auth user. Error handling in `src/App.tsx`.
- Import dedup keys per type (e.g., DCL: declaration number + NIF + tariff position); re-importing the same file is safe (idempotent).
- Excel parsing is a custom multi-type parser in `src/` (no extra packages beyond those allowed); dates converted to real date values, not strings.
- Migrations are plain SQL files; a `.sql.sql` double-extension bug was fixed previously; a misplaced `LIMIT` in aggregate queries was fixed during import-module migration.
- Verification limits: assistant cannot click in preview or test real Excel files; end-to-end validation requires the user to run an actual import. Stale browser sessions may point to the old project until logout/login or reload.

## Open questions & assumptions

- Full SIREX feature scope beyond admin/auth/import not yet captured.
- Exact dedup keys for Recettes, Prise en charge, and Accises locales beyond the DCL example are inferred, not user-confirmed.
- Real-file import behavior (column mapping edge cases, date formats) unvalidated until first user import.
- No confirmation of additional user roles beyond super admin.
- Whether an "habilitation" screen appears after login is unconfirmed.
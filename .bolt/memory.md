# Project memory

## Product intent & audience

- SIREX web application built from a PDF specification; internal/administrative system (DGDA context) with role-based access including a super-admin role.
- Handles SYDONIA customs data (≈8,310 rows displayed after login).
- Login uses a 6-digit numeric "matricule" (not email) mapped to a Supabase Auth user.
- Super-admin-only module "Importation des données douanières": local `.xls`/`.xlsx` file imported into Supabase, four import types (DCL, Recettes, Prise en charge, Accises locales), each into its own dedicated table; categories never mixed.
- Import screen shows recognized column mapping, row count, duplicates, errors, 10-row preview, then import.
- Import history logged per import: file name, type, date, user, rows read/added/duplicates/rejected.
- Dashboard filterable by real period (date field from file), bureau, NIF, importer, code ADD, position tarifaire, data type.
- First real import test (DCL) validated: 3 rows parsed (1 rejected for invalid date), 2 inserted into `sirex_customs_dcl_rows`, visible in consolidated view `sirex_customs_overview` with filters; other categories untouched per user instruction until DCL test is validated.

## Brand personality & voice

- Not yet explicitly defined; production-quality, polished presentation expected per global instructions.

## Visual design & UX direction

- Stack: Vite + React (JSX), Tailwind CSS, Lucide React icons; `@/` path alias maps to `src/`.
- No UI theme/icon packages beyond Lucide React unless explicitly requested.
- Login shows distinct error messages: matricule introuvable, compte désactivé, compte non lié à Auth, mot de passe invalide, problème réseau.
- Import module in lateral nav, super-admin only; select-file-from-computer flow with pre-import analysis (mapping, counts, preview) before confirm.

## Decisions, constraints & rationale

- Backend: Supabase. Active project: `mwwdomavlkifgcajdzpp` (SIREX_DGDA). Never touch old project `afxzsdgolinaqlelenbd`; no data deletion.
- DCL column mapping auto-recognized: NUM_DECLARATION→référence, DATE_DECLARATION→date, CODE_BUREAU/NOM_BUREAU→bureau, NIF_IMPORTATEUR/IMPORTATEUR, CODE_ADD, POS_TARIF→position tarifaire, DESIGNATION, MONTANT_TOTAL (French number format parsed), DEVISE.
- Supabase REST API schema cache was frozen (since ~Oct 13): new tables/functions exist in DB but not exposed to browser until cache reload/project restart from dashboard. Recheck cache state next session before assuming code bugs.
- Do not ask user to send files into chat; test imports can be simulated by generating a replica Excel file and pushing it through the real parser + real authenticated server call.
- GitHub repo `nksergino/SIREX_DGDA` not accessible from environment; user syncs manually.
- Environment resets `.env` to the old project at session start; durable fix: Supabase URL/anon key hardcoded in `src/lib/supabase.ts` (env vars fallback). Never store those values in memory or docs.
- Login flow: matricule lookup in profiles; requires active, non-blocked super_admin with linked Auth user; error handling in `src/App.tsx`.
- Import dedup keys per type (DCL: declaration number + NIF + tariff position); re-importing same file is idempotent.
- Custom multi-type Excel parser in `src/` (no extra packages); dates converted to real date values.
- Migrations are plain SQL files; `.sql.sql` bug and misplaced `LIMIT` in aggregate queries previously fixed.
- Verification limits: assistant cannot click in preview; end-to-end validation needs real user imports. Stale browser sessions may point to old project until logout/login or reload.

## Open questions & assumptions

- Full SIREX feature scope beyond admin/auth/import not yet captured.
- Exact dedup keys for Recettes, Prise en charge, Accises locales are inferred, not user-confirmed.
- Whether REST cache issue is resolved and full DCL flow works in browser remains to be confirmed by user.
- No confirmation of roles beyond super admin; "habilitation" screen after login unconfirmed.
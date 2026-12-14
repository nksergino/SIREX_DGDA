# Project memory

## Product intent & audience

- SIREX web application built from a PDF specification; internal/administrative system (DGDA context) with role-based access including a super-admin role and provincial agents (agents provinciaux limited to their province's data via their member record).
- Handles SYDONIA customs data (≈8,310 rows displayed after login).
- Login uses a 6-digit numeric "matricule" (not email) mapped to a Supabase Auth user.
- Super-admin-only module "Importation des données douanières": local `.xls`/`.xlsx` file imported into Supabase, four import types (DCL, Recettes, Prise en charge, Accises locales), each into its own dedicated table; categories never mixed.
- Import screen shows recognized column mapping, row count, duplicates, errors, 10-row preview, then import; import history logged per import (file name, type, date, user, rows read/added/duplicates/rejected).
- Dashboard filterable by real period (date field from file), bureau, NIF, importer, code ADD, position tarifaire, data type.
- First real DCL import test validated: 3 rows parsed (1 rejected for invalid date), 2 inserted into `sirex_customs_dcl_rows`, visible in consolidated view `sirex_customs_overview`; other categories untouched until full flow validation.

## Brand personality & voice

- Not yet explicitly defined; production-quality, polished presentation expected per global instructions.

## Visual design & UX direction

- Stack: Vite + React (JSX), Tailwind CSS, Lucide React icons; `@/` path alias maps to `src/`.
- Login shows distinct error messages: matricule introuvable, compte désactivé, compte non lié à Auth, mot de passe invalide, problème réseau.
- Import module in lateral nav, super-admin only; select-file-from-computer flow with pre-import analysis before confirm.

## Decisions, constraints & rationale

- Backend: Supabase. Active project: `mwwdomavlkifgcajdzpp` (SIREX_DGDA). Never touch old project `afxzsdgolinaqlelenbd`; never reset/delete existing data — test/fictional data removable only after user validates tests.
- REST schema cache frozen since ~Oct 13. User instructed not to treat it as final and not to refer to support without applying fixes. All fixes applied and verified: objects in `public`, `NOTIFY pgrst, 'reload schema'` run repeatedly, grants to `authenticated` (schema usage, CRUD on import/history tables, EXECUTE on RPC functions), RLS enabled+forced with policies (super-admin only for import/history/national data; provincial agents scoped to province), frontend names match exposed API names.
- Diagnostic result: new tables 404 with `PGRST205`, RPC 404 with `PGRST202` — not permission (42501), wrong schema, or RLS; same objects readable via direct SQL under the connected super-admin JWT; pre-cutoff objects still serve via REST. Conclusion: API schema cache genuinely frozen; only remaining self-service fix is a project restart (Settings → General → Restart, or pause/resume) from the Supabase dashboard.
- Fallback option offered to user if restart is declined: bypass REST API with direct data access so the module works despite the frozen cache (awaiting user's choice).
- DCL column mapping auto-recognized: NUM_DECLARATION→référence, DATE_DECLARATION→date, CODE_BUREAU/NOM_BUREAU→bureau, NIF_IMPORTATEUR/IMPORTATEUR, CODE_ADD, POS_TARIF→position tarifaire, DESIGNATION, MONTANT_TOTAL (French number format parsed), DEVISE.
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
- Whether the user will restart the project, or prefers the direct-access fallback bypassing REST, is pending.
- Once the cache unblocks: full flow to validate (Excel test → aperçu → import → historique → dashboard) with super-admin connected.
- No confirmation of roles beyond super admin and provincial agents; "habilitation" screen after login unconfirmed.
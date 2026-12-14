# Project memory

## Product intent & audience

- SIREX web application built from a PDF specification; internal/administrative system (DGDA context) with role-based access including a super-admin role.
- Handles SYDONIA data (≈8,310 rows displayed after login).
- Login uses a 6-digit numeric "matricule" (not email) mapped to a Supabase Auth user.

## Brand personality & voice

- Not yet explicitly defined; production-quality, polished presentation expected per global instructions.

## Visual design & UX direction

- Stack: Vite + React (JSX), Tailwind CSS, Lucide React icons.
- Path alias `@/` maps to `src/`.
- No UI theme/icon packages beyond Lucide React unless explicitly requested.
- Login must show distinct, clear error messages: matricule introuvable, compte désactivé, compte non lié à Auth, mot de passe invalide, problème réseau.

## Decisions, constraints & rationale

- Backend: Supabase. Active project: `mwwdomavlkifgcajdzpp` (SIREX_DGDA). Never touch the old project `afxzsdgolinaqlelenbd`; no data deletion.
- Gotcha learned: the hosting environment **resets `.env` back to the old project** at session start. Durable fix applied: Supabase URL and anon key are hardcoded in `src/lib/supabase.ts` (env vars used only as fallback), so the bundle always targets the active project.
- Login flow searches by matricule (6 digits) in a profiles table; requires account active, not blocked, role `super_admin`, and a linked valid Supabase Auth user. Credentials are seeded via SQL migration (values kept out of memory; referenced in `.bolt/prompt`-adjacent project docs if needed).
- Login error handling lives in `src/App.tsx` with differentiated messages (see UX section).
- Migrations are plain SQL files in a migrations directory; a `.sql.sql` double-extension issue was fixed previously.
- Verification limits: assistant cannot click in the preview; end-to-end UI test requires user reload/login. Stale browser sessions may still point to the old project until logout/login or reload.

## Open questions & assumptions

- Full SIREX feature scope beyond admin/auth not yet captured.
- Migration runner not identified; Supabase assumed for data access patterns.
- No confirmation of additional user roles beyond super admin.
- Whether an "habilitation" screen appears after login and its intended behavior is unconfirmed.
- UI/UX direction still to be inferred from PDF spec or future requests.
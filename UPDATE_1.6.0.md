# Target & Sales 1.6.0 — release candidate

This release candidate adds the eight items tracked in Issue #18:

1. Append-only administrative audit history with server-derived identity and before/after report-import values.
2. Read-only system health for database access, update and push status, previous-day open shifts, and sales pending review. It never closes a shift automatically.
3. A link to the Supabase backup dashboard. The app has no Management API credential, so it cannot show backup inventory or retention inline. Restore testing is restricted to an isolated database branch.
4. Per-user shift-reminder preferences. Reminders are scheduled only for assigned employees who have not started their shift, and are cancelled after start.
5. Per-device app and build version reporting, keyed to the existing active device binding.
6. Company-report preview and comparison, admin approval, paid-unit input separate from points, and payload-based duplicate protection.
7. Device-only drafts isolated by account and business date. Retry uses a server-owned idempotency ledger and still requires the existing signed-in, GPS-validated, ended-shift flow.
8. Permission-scoped PDF and Excel-compatible CSV export. CSV cells are protected against spreadsheet formula injection.

The migration is additive. It does not update existing sales, SIM target plans, monthly point targets, or package point values. The observed December values before this release were 3,600 monthly points, 6,045 SIM units, and 5/10/10/12 points for packages 35/58/75/104.

## Release gates

- Apply and test 20261209190000_release_160_operations.sql on a temporary Supabase branch before production.
- Verify row-level permissions, idempotent sales sync, audit immutability, and report-import duplicate handling on that branch.
- Complete a signed Android build and install/run it on a physical Android device.
- Confirm the Supabase backup retention and perform any restore test only on an isolated branch.

## Rollback plan

- Stop distributing 1.6.0 and republish the previous signed APK if runtime or data issues appear.
- Keep the additive 1.6.0 database objects in place during app rollback. Previous app builds do not call the new RPCs; keeping the tables also preserves idempotency and import receipts for a later retry.
- Do not drop report overrides or audit rows during rollback. Restore the database only from a verified backup, and only into an isolated branch unless production recovery is explicitly required.

Security scan note: the Expo 54 build-tool dependency tree currently has upstream high and moderate npm advisories. The Android bundle does not include Metro or Expo CLI, but the CI build still uses them; resolve through a compatible Expo upgrade before treating the dependency audit as clean.

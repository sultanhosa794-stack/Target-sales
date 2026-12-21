# Target & Sales 1.6.8 — Build 47

- Report the installed native version/build automatically after employee login, on app startup, foreground, and every five minutes while active.
- Retry failures without blocking shifts or sales; do not record guessed or missing native versions.
- Show active employees, current-device version, last successful report, unknown versions, and comparison with official Android release in the admin system center.
- No database migration, RLS change, employee data deletion or change to sales/target calculations.
- Device-reported version is not proof of installation until the employee opens the app and reporting succeeds.

# Target & Sales 1.6.9 — Build 48

- Refresh employee shift state on focus, foreground, and once per minute while home is visible.
- Confirm the current business day before checkout and prevent duplicate button submissions.
- If checkout already succeeded or its response was lost, verify the server state and open sales rather than attempting to close the shift again.
- Preserve normal hotel activation prompt, checkout GPS checks, attendance, sales, monthly targets and official report balances.
- No database migration or permission change.

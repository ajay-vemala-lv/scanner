# Database

The PostgreSQL schema and deployable migration source of truth are `back-end/prisma/schema.prisma` and `back-end/prisma/migrations/`. `database/migrations/` contains the original bootstrap/archive snapshots and may not mirror newer deployable migrations; do not apply both locations. Recent migration `20261214180000_screenshot_controls_and_idle_default` adds disabled-by-default screenshot controls and sets the default idle threshold for new policies to 300 seconds without changing existing policy values. Use `prisma migrate deploy` for subsequent changes. Keep activity records append-oriented and idempotent using the organization-scoped `eventKey`. Retention cleanup must remain bounded and follow approved organization policy.

Development fixtures belong under `seeds/` and must only run with an explicit development guard. No production or employee records are checked into this repository.

# Progress

Last updated: 2026-12-14

## Stabilization update

- Refresh rotation now conditionally claims the old token in a transaction, so concurrent requests cannot both create replacement tokens. Login and session responses include effective tenant permissions; frontend navigation, route gates, and device actions use them.
- Device inventory and dashboard derive connection status from authenticated heartbeat freshness. `DEVICE_OFFLINE_TIMEOUT_SECONDS` defaults to 120 seconds; employee activity remains a separate field. Authorized same-organization reassignment validates active employees, clears cached policy acknowledgement, and writes an audit event.
- New policies default to a 300-second idle threshold and 30-second warning window. Screenshot capture defaults off with a configurable 10-minute interval (5–60 minutes); the agent captures only under an acknowledged enabled policy and skips locked sessions. Uploads validate JPEG payloads, are limited to one per device per four minutes, capped to 5,000 stored screenshots per organization by default, and retained for 30 days by default.
- Application restriction events now have a device-authenticated ingestion route, idempotency key, and dashboard list. Recent typed device-command outcomes are also shown to users with command permission. Windows enforcement remains best-effort foreground close requests. The agent’s pending violation retry queue is bounded in memory and does not survive process restart.
- Retention cleanup uses batches of at most 500 records per entity and 10 batches per sweep for screenshots and activity tables. The Prisma migration source of truth is `back-end/prisma/migrations/`; `database/migrations/` is archival.
- Applied additive migrations `20261214180000_screenshot_controls_and_idle_default` and `20261214190000_policy_violation_event_keys` to the existing local database after confirming each migration status. They preserve existing rows and do not enable screenshots on existing policies.
- Created a separate, uniquely named PostgreSQL test database, applied all 11 Prisma migrations, and ran the synthetic integration test successfully. The test cleans up only its synthetic organization fixtures. The empty migrated test database is retained separately from the application database.

## Validation on 2026-12-14

- `npm.cmd run build` — passed for shared, backend, frontend, and browser extension.
- `npm.cmd run typecheck` — passed for backend, frontend, and browser extension.
- `npm.cmd test` — passed: 32 tests, 10 suites.
- `npm.cmd run test:integration` against the separate migrated test database — passed: 1 test covering tenant-scoped data, unique event retry behavior, screenshot policy defaults, concurrent refresh rotation, and command state acknowledgement.
- Prisma client generation and the two additive local migrations — passed.
- .NET 10 SDK published EnrollmentTool, SessionAgent, and NativeMessagingHost as self-contained Windows x64 clients using cached NuGet packages. The SessionAgent compile blockers were fixed, and `desktop-agent/artifacts/Luvetha-Windows-Agent-win-x64.zip` contains the employee setup scripts and all three clients. No employee device was enrolled or installed; managed-device runtime behavior remains unverified.
- No agent was installed or started, no native host was registered, and no screenshot or lock action was triggered. Browser policy behavior and endpoint flows still require the ordered manual test in the README after Windows dependencies are available.

## Completed in the current Phase 1 foundation slice

- Inspected the empty workspace and created the documented monorepo.
- Added PostgreSQL Prisma schema and initial migration snapshots.
- Added Argon2id password verification, short-lived JWT access cookies, hashed rotating refresh tokens, logout/revocation, rate limiting, and an explicit CLI for initial org-admin provisioning.
- Added a tenant-scoped audit-log search API with actor/target/date filters and metadata, a permission-gated admin audit page, and mirrored migration 0005_audit_log_read.
- Added tenant-scoped employee and department CRUD, with audit entries for create, edit, and delete operations. Department deletion clears linked employee/user department assignments through the database relations.
- Added organization-scoped employee edit and deactivation, with validation for department and manager references, duplicate email/external IDs, audit records, and an edit form in the employee directory.
- Added database-backed, organization-scoped role permission overrides, default access maps, permission-checked API routes, protected administrator roles, and a role-permission administration screen. Added and mirrored migration 0002_role_permissions.
- Added tenant-scoped organization/department/employee/device policy assignments, hostname-only website rules, application rules, idle/lock and working-hours settings, immutable policy snapshots, rollback-as-new-version, expiring audited device exceptions, device policy sync and acknowledgement APIs, and a policy admin page. Added mirrored migration 0003_policy_management.
- Added privacy-limited foreground executable-name usage ingestion, tenant/department-scoped application activity query and dashboard page, strict shared validation, and mirrored migration 0004_application_activity. The Session Agent now queues and synchronizes application intervals through DPAPI-protected SQLite.
- Added role/department middleware and manager-scoped employee/department reads.
- Added database-backed dashboard aggregates; active/idle duration aggregation merges overlapping activity ranges.
- Added C# Session Agent source for current-user tray status, foreground executable name and idle monitoring, configured warning/auto-lock, lock/unlock notifications, policy synchronization and acknowledgement, durable heartbeats, and reconnect delivery from a DPAPI-protected SQLite active/idle queue. Added current-user scheduled-task install and removal scripts.
- Added bounded Windows WMI inventory source for OS version, manufacturer/model, processor, RAM, and fixed-drive capacity, sent during enrollment with unavailable fields omitted; serial numbers and network identifiers are excluded.
- Added permission-gated UTC-day activity reporting with date, department, and search filters, deduplicated active/idle interval aggregation, pagination, and multi-page CSV export. Added REPORT_READ permission and mirrored migration 0006_report_read.
- Added an audited `DEVICE_COMMAND` permission and expiring typed `LOCK_WORKSTATION` queue. Device-authenticated polling and acknowledgement are bound to the credential's device; the interactive Session Agent requests the Windows lock and reports success/failure. Added a device table action and mirrored migration 0007_device_commands.
- Implemented the tenant notification API and admin page with status filtering, acknowledge/dismiss actions, and audit records. Remote lock request notifications update when the command is confirmed, fails, or expires.
- Added responsive React sign-in, dashboard, and employee directory/create/edit/search/pagination UI.
- Added 15-minute, single-use device enrollment, hashed device credentials, per-device heartbeat authentication, monotonic sequence replay protection, deduplicated active/idle session ingestion, admin device revocation, and a device inventory/enrollment UI.
- Added browser domain-only event storage/ingestion and a department-scoped browser activity API/UI. The MV3 extension tracks focused, non-idle active tabs, persists a capped local outbox, and delivers only through a native messaging host contract.
- Added Windows native messaging host and interactive enrollment source: bounded Chrome/Edge framing, strict domain-only protocol validation, authenticated API forwarding with server-acknowledged event IDs, and current-user DPAPI credential storage. Added current-user host registration/removal scripts.
- Added API liveness and database readiness endpoints and OpenAPI UI.
- Added local PostgreSQL/Redis Compose config and setup/security documentation.

## Validation completed

- `npm.cmd run typecheck` — passed after the remote lock command and notifications API/UI were added. This does not compile C# projects.
- `npx.cmd prisma validate --schema back-end/prisma/schema.prisma` with a temporary local `DATABASE_URL` — passed after schema changes; it did not connect to a database.
- `npm.cmd run db:generate` — passed after adding the command and notification relation; no migration was applied.
- Migration 0007 mirror hash comparison — passed.
- `npm.cmd run typecheck` — passed after the activity report route, API client, and report UI were added.
- `npm.cmd test` — passed: 25 tests across 8 suites; test/build scope covers shared schemas, backend source build, and browser extension build.
- `npx.cmd prisma validate --schema back-end/prisma/schema.prisma` — passed; this validates the schema only and does not connect to or migrate a database.
- `npm.cmd run db:generate` — regenerated Prisma Client from the current schema; no database operation was performed.
- `npm.cmd run db:generate` after migration 0007 schema changes — passed; no database operation was performed.
- Migration mirror hashes for 0007 match between the Prisma and database directories.
- Migration mirror hashes for 0003 through 0006 match their Prisma migration copies.
- `npm run typecheck` — passed after policy authoring/version UI, temporary exception UI, application usage, and MV3 policy sync changes; C# projects are outside this check.
- `npm test` — passed after application activity and policy validation changes (25 unit tests); no database or Windows integration was run.
- `npm test` built the browser extension and copied the MV3 manifest, popup, and blocked notice into `dist/`.
- `npm run build` — passed before policy UI additions; not rerun for this source slice.
- `npx prisma validate --schema back-end/prisma/schema.prisma` — passed with a temporary local DATABASE_URL; no migration was applied to a database.
- `npm audit --audit-level=high` — previously reported zero vulnerabilities; not rerun for this source slice.
- API `/api/health` — previously returned `{"status":"ok"}`; no API server/database was started for the policy source work.

## Not validated / not implemented yet

- Docker and PostgreSQL are unavailable here, so migrations were not applied and database-backed auth/employee/dashboard/policy integration was not executed.
- The .NET SDK is unavailable, so enrollment, native messaging, SQLite outboxes, WMI inventory, remote lock command handling, screenshot capture, and Session Agent source have not been compiled or tested. Windows Service/IPC, OS-level Windows application enforcement, and MSI source remain unimplemented. Current app policies ask the foreground app to close and cannot prevent relaunch.
- The extension native host and managed browser profile cannot be installed or exercised here; policy sync and DNR rules are source implemented but unverified on Chrome/Edge. Excel/PDF and website/application/device/violation report variants, Socket.IO device presence, policy violation lifecycle, and deployment are future work. Deployment workflows are outside scope.

## Next

- Continue source work on the Windows Service/IPC and MSI, browser tab lifecycle and policy violation history, Excel/PDF and specialized reports, and real-time device presence. No local database, .NET SDK, browser, or device setup is to be attempted.
- Windows compilation and manual validation are deferred to the user environment, as requested.

## Endpoint monitoring updates

- Added visible five-minute primary-display screenshot capture, DPAPI-protected retry queue (up to 24 captures), tenant-scoped screenshot review for organization/IT administrators, access audit events, and 30-day cleanup. A new Prisma migration is required before the API can store screenshots.
- Default idle policy now warns at five minutes of inactivity and can lock 30 seconds later when auto-lock is enabled.

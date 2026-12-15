# Luvetha Workforce Endpoint Management

Standalone, privacy-conscious endpoint management for company-owned Windows devices. The system is designed around disclosed monitoring, tenant isolation, auditable administration, and explicit device enrollment.

## Requirements

- Node.js 22+
- PostgreSQL 16+
- .NET 10 SDK on Windows for Windows client builds

Redis is present in the optional compose setup but is not used by the current application. The API and web app use PostgreSQL directly.

## Local development

1. Copy `.env.example` to `.env` and set local-only values. Never commit `.env`.
2. Start the local PostgreSQL service using the repository compose configuration or an existing local PostgreSQL installation.
3. Install Node workspace dependencies with `npm install`.
4. Run `npm run db:generate` and `npm run db:deploy` to apply deployable Prisma migrations without resetting records.
5. Run `npm run dev` (API on port 4000, web app on port 5173).

The API has no default administrator credentials. After applying the schema, set `PROVISION_ORGANIZATION`, `PROVISION_ADMIN_NAME`, `PROVISION_ADMIN_EMAIL`, and `PROVISION_ADMIN_PASSWORD` in the root `.env`, then run `npm run admin:provision`. The password must be at least 14 characters; remove it from the environment after provisioning. This is an explicit CLI action, not an unauthenticated HTTP bootstrap endpoint.

## Current implementation status

The current source includes administrator sessions with effective permissions, tenant-scoped employee/device APIs, audited reassignment, stale-heartbeat presence, notifications, activity UI, and dashboard views for application-policy events and command outcomes. Screenshot capture is disabled by default and requires explicit policy opt-in; uploads are rate limited, capped per organization, and retained for a configurable number of days. The agent defaults to a 300-second idle threshold and warns during the configured final 30 seconds before an enabled lock. Remote lock acknowledgements now wait for Windows session-lock notification. The MV3 extension records hostname-only intervals and applies synchronized hostname rules. Windows Service/IPC, MSI, OS-level application control, signed updates, and production deployment automation remain. TypeScript workspaces build and typecheck; automated and isolated database tests pass. Windows projects have not been published in this environment because a required NuGet package is absent from the local cache and dependency installation was not authorized.

`DEVICE_OFFLINE_TIMEOUT_SECONDS` defaults to 120 seconds and controls the API's displayed connection state. Activity state (`ACTIVE`, `IDLE`, `LOCKED`) is separate. `SCREENSHOT_RETENTION_DAYS` defaults to 30 and `SCREENSHOT_ORG_MAX_ITEMS` defaults to 5,000 stored captures per organization.

## Validation and Windows builds

- `npm.cmd run build`, `npm.cmd run typecheck`, and `npm.cmd test` validate the current JavaScript/TypeScript projects.
- `npm run test:integration` requires `TEST_DATABASE_URL` to point to a separately migrated PostgreSQL database whose name includes `_test_`; the suite refuses the configured application database and uses synthetic rows only.
- Apply database changes with `npm run db:deploy`; do not use reset commands against a database containing user data.
- Publish Windows clients after NuGet dependencies are available: `dotnet publish desktop-agent/EnrollmentTool/EnrollmentTool.csproj -c Release -r win-x64 --self-contained true`, then repeat for `SessionAgent/SessionAgent.csproj` and `NativeMessagingHost/NativeMessagingHost.csproj`.
- Publishing does not install the agent or register a native host. Use the manual managed-device steps in `desktop-agent/README.md` only for an approved test device.

## Ordered manual endpoint test

Use a test organization and a disposable managed Windows device. The agent, host, monitoring, screenshots, and Windows lock actions are intentionally not started by build or test commands.

1. Apply migrations and provision a test administrator, then start the API and web app and sign in. Confirm that the visible menu matches that account's effective permissions.
2. Create an enrollment token for a test employee and enroll the disposable Windows device with `EnrollmentTool`. Confirm the credential is saved for the current Windows user and the device appears Online after authenticated heartbeats.
3. Start the Session Agent manually. Confirm active status and application executable name/duration appear. With an active test policy set to 300 seconds and auto-lock enabled, verify the warning in the final 30 seconds and verify lock only at the threshold. Unlock and confirm status recovers.
4. Open a permitted foreground application long enough for a one-minute checkpoint, then inspect application activity. Test a blocked application and verify the best-effort close warning and a policy-violation dashboard record; confirm the application can be relaunched, since this is not OS-level enforcement.
5. Build/load the extension unpacked. Register the native host for the actual Chrome/Edge extension ID, browse test domains, and confirm only hostnames and durations are stored. Test allow/block rules and ensure page paths and query strings are not recorded.
6. Disconnect the test device from the API, allow activity to queue, reconnect, and confirm acknowledged intervals arrive once. Verify stale devices become Offline after the configured heartbeat timeout.
7. Leave screenshots disabled and confirm no capture is uploaded. Enable screenshots in the test policy, verify the user-facing notice, interval, unlocked-session restriction, administrator-only viewing, audit entry, and retention behavior; disable the policy again after the check.
8. Export a narrow UTC date range to CSV and compare active/idle totals and department filters with the UI.

## Workspace

See [ARCHITECTURE.md](ARCHITECTURE.md), [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), [SECURITY.md](SECURITY.md), and [PROGRESS.md](PROGRESS.md). OpenAPI is served at `/api/docs` when the API is running.

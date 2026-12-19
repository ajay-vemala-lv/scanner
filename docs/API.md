# API overview

Base path: `/api`. Interactive OpenAPI documentation is served at `/api/docs` by the API process.

- `GET /health` — API process liveness check.
- `GET /ready` — PostgreSQL readiness check; returns `503` when the database cannot answer.

## Session

- `POST /auth/login` — email/password validated with Zod, rate limited; sets secure HttpOnly access and rotating refresh cookies.
- `POST /auth/refresh` — rotates and revokes the presented refresh token.
- `POST /auth/logout` — revokes the presented refresh token and clears cookies.
- `GET /auth/me` — current active user.

## Organization administration

- `GET /employees?search=&limit=&cursor=` — paginated, organization scoped list; department managers are scoped to their assigned department.
- `POST /employees` — HR/org admins create a normalized employee record. Department and manager references must belong to the same organization. The mutation is audited.
- `GET /departments` — organization scoped directory; department managers see only their department.
- `POST /departments` — HR/org admins add a department. The mutation is audited.
- `GET /dashboard/summary` — aggregates stored device, activity session, notification, violation, and audit records for the authenticated tenant.
- `GET /browser-activity?search=&from=&to=&limit=&cursor=` — lists stored hostnames and intervals; department managers are scoped to their department.
- `GET /audit-logs?search=&from=&to=&limit=&cursor=` — permission-checked tenant audit history with actor, target, and recorded metadata.
- `GET /reports/activity?from=&to=&departmentId=&employeeId=&search=&page=&limit=` — permission-checked daily active/idle aggregates, capped at 31 days and 10,000 source intervals per request. Durations merge overlapping intervals; days are UTC.
- `GET /notifications?status=&limit=&cursor=` and `PATCH /notifications/{notificationId}` — tenant-scoped notification listing and audited acknowledge/dismiss actions.

## Managed device bootstrap

- `POST /admin/device-enrollments` — IT/org admins issue a 15-minute, single-use enrollment token, optionally bound to an active employee. The plaintext is returned once; only its SHA-256 digest is stored. Issuance is audited.
- `GET /admin/device-enrollments/{enrollmentId}` — authorized admins check a tenant-scoped token's expiry and consumption status. The token is never returned again.
- `POST /device/enroll` — consumes a valid enrollment token, stores the new device credential as a digest, records its initial heartbeat, and returns the device secret once for secure local storage.
- `POST /device/heartbeat` — authenticates with `Authorization: Device <secret>`. A positive, strictly increasing device sequence number prevents replay. Heartbeats update presence and append a server-timestamped record.
- `POST /device/activity-sessions` — accepts batches of closed active/idle intervals with stable UUID event IDs. Device and employee ownership are derived from the credential, duplicate events are ignored, and overlapping intervals are unioned by the dashboard.
- `POST /device/browser-activity` — accepts hostnames and closed usage intervals with stable UUID event IDs. Full URLs, paths, queries, and page content are not represented. Device and employee ownership come from the credential, duplicate events are ignored, and the response acknowledges event IDs for the native host outbox.
- `POST /device/application-activity` — accepts foreground executable names (not paths or window titles) with closed usage intervals and stable event IDs. Device/employee identity comes from the device credential and batches are deduplicated.
- `POST /device/screenshots` accepts an agent JPEG (maximum 1 MB) from the enrolled device. Uploads are tenant scoped and deduplicated; captures expire after 30 days.
- `GET /screenshots` and `GET /screenshots/{screenshotId}/image` list and view captures. Access requires report permission and an organization/IT administrator role; image opens are audited.
- `GET /application-activity?search=&from=&to=&limit=&cursor=` — permission-checked, tenant-scoped application interval listing; department managers are restricted to their department.
- `POST /admin/devices/{deviceId}/revoke` — IT/org admins revoke a device credential; revocation is tenant scoped and audited.
- `POST /admin/devices/{deviceId}/commands/lock` — authorized users queue a reasoned workstation lock that expires after two minutes. The device session agent polls and acknowledges this fixed command type; there is no arbitrary shell command interface.
- `GET /device/commands/next` and `POST /device/commands/{commandId}/ack` — device-authenticated delivery and acknowledgement scoped to the credential's device.

## Device policy management

- `GET /admin/policies` and `POST /admin/policies` — policy administrators list and create organization, department, employee, or device assignments. Targets are checked against the authenticated tenant. Website rules accept hostnames only; application rules accept executable names.
- `PATCH /admin/policies/{policyId}` — update current settings and append a version snapshot. Policies include idle threshold, pre-lock warning, auto-lock intent, website/application lists, and optional working hours.
- `GET /admin/policies/{policyId}/versions` — list revision snapshots for the scoped policy.
- `POST /admin/policies/{policyId}/rollback/{version}` — restore a prior snapshot as a new version, preserving history.
- `POST /admin/devices/{deviceId}/policy-exceptions` — add a reasoned, audited exception expiring within seven days.
- `GET /device/policy` — authenticated agent receives its most specific active policy (device, employee, department, organization) or an active exception.
- `POST /device/policy/ack` — agent reports the version it applied; the server records the acknowledgement.

The Windows agent source warns before idle lock, can lock the workstation, and asks restricted foreground apps to close; this does not prevent relaunch. It shows a monitoring notice. Screenshot capture is disabled by default; an acknowledged policy can enable primary-display captures and set an interval from 5 to 60 minutes (10 minutes by default) while the device is unlocked. The Windows clients compile, but managed-device runtime verification, OS-level Windows application enforcement, and compatibility/recovery remain outstanding.

Enrollment material and device secrets must be delivered only over HTTPS and stored by the agent using Windows protected credential storage. A lost enrollment response requires issuing a new token; registration cannot replay the consumed token.

All timestamps are ISO 8601 UTC. Tenant IDs are derived from the authenticated principal, never accepted from the caller for these endpoints. Errors are returned as JSON with a stable `error` field.

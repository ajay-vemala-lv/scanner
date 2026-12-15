# Security and privacy

## Data minimization

Collect only device identity/health, disclosed foreground application metadata, domain-only managed browser activity, idle/lock state, policy events, and administrative audit history required for approved work purposes. Do not collect keystrokes, page content, full URLs/query strings, passwords, private messages, webcam/microphone data, or covert screenshots. Idle state is not a misconduct, attendance, or payroll judgment.

## Identity and access

Use Argon2id password hashes, short-lived access tokens, rotating refresh credentials stored as hashes, rate-limited login, secure cookies in production, and explicit logout/revocation. Every route is default-deny and checks a permission. Tenant role permissions are stored in PostgreSQL and scoped to the organization; established defaults apply until an organization administrator saves an override. Only organization administrators can manage permissions, and tenant settings cannot grant that privilege or modify the protected organization/platform administrator roles. Tenant-owned reads and writes must include organization scope. Department-limited roles must also scope to authorized departments.

## Devices and commands

Enrollment credentials are short-lived and single-use. Device secrets are revocable and stored hashed server-side. Commands must be a closed set of typed operations, bound to one enrolled device, authenticated, expiring, acknowledged, and audited. The current command surface supports only a reasoned LOCK_WORKSTATION request, expires it after two minutes, and records the device acknowledgement. No remote shell or arbitrary process termination is exposed. Device lock is allowed only for an explicitly enrolled company-owned device and an administrator with DEVICE_COMMAND permission.

Endpoint policy writes require the `POLICY_MANAGE` permission and validate assignment targets inside the authenticated organization. Website restrictions store hostname patterns only; they do not accept full URLs. Policy versions are append-only snapshots, and rollback creates a new version. Temporary exceptions require a reason, target one active tenant device, expire within seven days, and are audited. Policy data is currently synchronized by the API; the Windows agent must still enforce it with compatibility checks and safe recovery behavior.

## Browser extension

The MV3 extension reads the active tab URL only in memory to derive a hostname. It does not persist or transmit the URL, title, path, query string, page content, or credentials. It skips incognito tabs, has no content scripts or website host permissions, and stores only hostname/time intervals in its local outbox. Device credentials are reserved for the Windows native host and are not stored by the extension. Native host and enrollment source now exist under `desktop-agent`; they validate event IDs, forward the documented hostname batch, and acknowledge only server-accepted IDs. They have not been compiled or installed, so queued events remain local in this environment.

## Operations

Require HTTPS/WSS, secret injection from a secret manager, database least privilege, backups and restore drills, dependency updates, log redaction, configurable retention, security review before policy enforcement, and signed releases. Production deployment and modifications to existing production services require explicit approval. This repository does not contain credentials or a production deployment target.

## Incident response

Revoke affected user sessions and device credentials, preserve scoped audit evidence, rotate secrets, assess tenant impact, and follow the organization's incident reporting process. Do not place secrets or unnecessary employee data in logs.

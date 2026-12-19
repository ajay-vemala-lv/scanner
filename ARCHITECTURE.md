# Architecture

## System boundary

This repository is the standalone Luvetha Tech Solutions Pvt. Ltd. workforce endpoint management system. HRMS integration is a future adapter boundary; it does not connect to or modify an existing HRMS. The first phase is a web admin console and API. Device agents and the browser extension are separate clients that authenticate as enrolled devices.

## Monorepo

- `front-end/`: React, TypeScript, Vite admin console.
- `back-end/`: Express API, authentication, authorization, services, Prisma repository layer, OpenAPI.
- `shared/`: API contracts, role names, permission names, and Zod schemas shared by clients and server.
- `database/`: schema notes, migration and seed documentation.
- `desktop-agent/`: Windows service/session agent and MSI source, added when .NET is available.
- `browser-extension/`: Manifest V3 extension source.
- `deployment/`: local and production deployment configuration.
- `tests/`: cross-package test plans and end-to-end tests.

## Request path

React queries the authenticated API using TanStack Query. Express validates request bodies with shared Zod schemas, authenticates a short-lived access token, enforces tenant and permission scope, then calls a service. Services use Prisma; controllers do not issue SQL. Audit events are written for administrative mutations. Dashboard aggregates are queried from persisted records and never synthesized in the browser.

## Security boundaries

Organization ownership is carried on every tenant-owned record. Queries must scope by the authenticated principal's organization. Organization-scoped role permissions map to explicit route permissions; defaults apply until an administrator saves overrides. Tenant settings cannot alter platform or organization administrator roles. UI visibility is only a usability feature. Device commands are typed, expiring, enrolled-device-only actions and never arbitrary shell execution. Employee activity is limited to disclosed work-related metadata. Raw keystrokes, page contents, credentials, covert screenshots, audio, and camera data are out of scope.

## Data flow and offline operation

Device bootstrap uses a 15-minute, single-use random token stored as a digest. Registration returns a separate high-entropy device secret once; only its digest is stored and it can be revoked. Heartbeats are authenticated per device, carry a monotonically increasing sequence, and are rejected when replayed. API connection status derives from heartbeat freshness (120 seconds by default) and remains separate from employee activity status. Device events use UTC timestamps and stable event IDs for deduplication. PostgreSQL stores durable tenant data and activity. Redis is present in the compose configuration but is not currently used by the application; there is no Redis presence service or BullMQ job path. The interactive Windows Session Agent persists bounded active/idle and foreground executable intervals in a SQLite outbox, protects payloads with current-user DPAPI, and retries idempotently after reconnect. Administrators can queue a reasoned, two-minute LOCK_WORKSTATION command for one active device; the authenticated session agent polls, invokes the supported Windows lock API, and acknowledges only after a Windows session-lock notification. Command delivery is a closed set and never exposes arbitrary process execution. No activity stream should contain raw keyboard/mouse events, window titles, or process paths.

Device policies are tenant-scoped assignments to an organization, department, employee, or device. Each edit creates an immutable JSON snapshot and increments the current version. Agents resolve precedence from most specific to broadest and can acknowledge the applied version. A time-limited, reasoned device exception suppresses policy delivery until expiry. New policies default to a 300-second idle threshold, screenshots disabled, and a configurable screenshot interval of 10 minutes (5–60 minutes); screenshot uploads require the current acknowledged policy to enable them. A time-limited device exception clears active policy delivery. Application rules only ask the foreground app to close and are not OS-level application control.

The MV3 extension requests the effective device policy through a narrow native-messaging call and applies hostname-level main-frame restrictions through dynamic declarative rules. It requests no website host permissions and stores no tab title or full URL. The notice page used for blocked navigation has no URL details.

## Future integration

An HRMS adapter will map external organization, department, and employee IDs to local records through versioned APIs. Endpoint activity remains in its own database. SSO will be an identity-provider adapter; local password authentication is for initial standalone operation.

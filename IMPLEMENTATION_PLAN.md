# Implementation plan

## Phase checklist

- [x] Phase 1 foundation: monorepo, architecture, security and progress docs, normalized schema, API and dashboard foundation.
- [~] Phase 1 completion: login/session flows now use atomic refresh rotation and effective permissions; tenant/device and screenshot-policy database integration tests pass on a separate migrated test database. Production review and full HTTP authorization coverage remain.
- [x] Phase 2 backend foundation: single-use enrollment tokens, hashed device credentials, device inventory read/revoke, replay-resistant heartbeat ingestion, and deduplicated active/idle session ingestion.
- [~] Phase 2 Windows agent: source now includes one-minute activity checkpoints, one-instance guard, 300-second idle default, policy-gated screenshots, and lock-event-confirmed command results. Windows publishing could not complete because a local NuGet package is missing; runtime verification, Windows Service/IPC, installer/MSI, and managed-device testing remain.
- [x] Phase 3 browser capture foundation: domain-only MV3 active-tab intervals, local durable outbox, privacy-limited API ingestion, and admin read view.
- [~] Phase 3 native host delivery and browser policy: TypeScript extension build passes; native host uses a narrow policy and event protocol. Windows build/manual verification, extension installation, blocked-domain violation reporting, and managed-profile validation remain.
- [~] Phase 4 endpoint management: device inventory, heartbeat-derived offline state, authorized assignment, scoped policy versioning/sync, opt-in screenshot settings, typed remote lock, and application policy event records are source implemented. OS-level enforcement and durable violation recovery remain.
- [~] Phase 5 dashboard: notifications API/UI and audited acknowledgement are source implemented. Socket.IO device presence and connection history remain.
- [~] Phase 6 reports: UTC-day active/idle aggregation, department/search filters, pagination, and CSV export are source implemented; weekly/monthly and specialized reports plus Excel/PDF exports remain.
- [ ] Phase 6 security/deployment: threat review, test coverage, signed installer process, staging infrastructure and runbooks.
- [ ] Phase 7 HRMS adapter: documented synchronization API and identity mapping.

## Current slice

The current repository slice includes API-backed organization/device workflows, permission-derived UI access, scoped policy sync, hostname-only browser tracking, screenshot opt-in controls, application policy violation events, and CSV activity reports. TypeScript builds and tests pass. Windows publishing and runtime behavior remain unverified; there are no HTTP end-to-end tests yet.

## Validation record

Record exact commands and results in `PROGRESS.md`. Windows agent and installer validation requires a compatible Windows/.NET SDK environment. Database migration validation requires PostgreSQL. Never report these as verified when those dependencies are unavailable.

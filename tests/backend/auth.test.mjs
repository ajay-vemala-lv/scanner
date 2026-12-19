import { before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { activitySessionBatchSchema, applicationActivityBatchSchema, browserActivityBatchSchema, createDepartmentSchema, createEmployeeSchema, createPolicySchema, deviceCommandAcknowledgementSchema, deviceHeartbeatSchema, deviceRegistrationSchema, deviceScreenshotSchema, loginSchema, updateDepartmentSchema, updateEmployeeSchema } from "../../shared/dist/index.js";

process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/workforce";
process.env.ACCESS_TOKEN_SECRET ??= "test-access-token-secret-which-is-long-enough";

let requireRoles;
let unionDuration;
let overlapDuration;
let hashDeviceSecret;
let requireDeviceAuth;
let defaultRoleHasPermission;
let effectiveRoleHasPermission;
let permissionsAvailableTo;
let rotateRefreshToken;
let heartbeatIsFresh;
let resolveEffectivePolicy;
let organizationWhere;
let deviceEventKey;
let applicationActivityQuerySchema;
let readApplicationActivityPage;
before(async () => {
  ({ requireRoles } = await import("../../back-end/dist/auth.js"));
  ({ unionDuration, overlapDuration } = await import("../../back-end/dist/activity.js"));
  ({ hashDeviceSecret, requireDeviceAuth } = await import("../../back-end/dist/device-auth.js"));
  ({ defaultRoleHasPermission } = await import("../../back-end/dist/permissions.js"));
  ({ effectiveRoleHasPermission } = await import("../../back-end/dist/permissions.js"));
  ({ permissionsAvailableTo } = await import("../../back-end/dist/permissions.js"));
  ({ rotateRefreshToken } = await import("../../back-end/dist/refresh-token.js"));
  ({ heartbeatIsFresh } = await import("../../back-end/dist/presence.js"));
  ({ resolveEffectivePolicy } = await import("../../back-end/dist/policy-resolution.js"));
  ({ organizationWhere } = await import("../../back-end/dist/tenant.js"));
  ({ deviceEventKey } = await import("../../back-end/dist/event-key.js"));
  ({ applicationActivityQuerySchema, readApplicationActivityPage } = await import("../../back-end/dist/application-activity.js"));
});

function responseRecorder() {
  const result = { nextCalled: false };
  return {
    result,
    response: {
      status(code) { result.status = code; return this; },
      json(body) { result.body = body; return this; }
    }
  };
}

describe("login input validation", () => {
  it("accepts a valid email and password", () => {
    assert.equal(loginSchema.safeParse({ email: "admin@example.com", password: "a-long-password" }).success, true);
  });
  it("rejects malformed email and empty password", () => {
    assert.equal(loginSchema.safeParse({ email: "not-an-email", password: "" }).success, false);
  });
});

describe("organization record validation", () => {
  it("requires valid employee names and email addresses", () => {
    assert.equal(createEmployeeSchema.safeParse({ name: "Ada Example", email: "ada@example.com", departmentId: "cm123456789012345678901234" }).success, true);
    assert.equal(createEmployeeSchema.safeParse({ name: "Ada Example", email: "ada@example.com" }).success, false);
    assert.equal(createEmployeeSchema.safeParse({ name: "A", email: "invalid" }).success, false);
  });
  it("bounds department names", () => {
    assert.equal(createDepartmentSchema.safeParse({ name: "Engineering" }).success, true);
    assert.equal(createDepartmentSchema.safeParse({ name: " " }).success, false);
    assert.equal(updateDepartmentSchema.safeParse({ name: "Product" }).success, true);
    assert.equal(updateDepartmentSchema.safeParse({ name: "A" }).success, false);
  });
  it("validates partial employee updates and allows explicit field clearing", () => {
    assert.equal(updateEmployeeSchema.safeParse({ name: "Ada Example", departmentId: null, status: "INACTIVE" }).success, true);
    assert.equal(updateEmployeeSchema.safeParse({}).success, false);
    assert.equal(updateEmployeeSchema.safeParse({ email: "invalid" }).success, false);
  });
});

describe("role authorization middleware", () => {
  it("denies a request without an authenticated principal", () => {
    const { result, response } = responseRecorder();
    requireRoles("ORG_ADMIN")({ principal: undefined }, response, () => { result.nextCalled = true; });
    assert.equal(result.status, 401);
    assert.equal(result.nextCalled, false);
  });
  it("denies a role outside the route permission set", () => {
    const { result, response } = responseRecorder();
    requireRoles("ORG_ADMIN")({ principal: { userId: "u", organizationId: "org", role: "EMPLOYEE", departmentId: null } }, response, () => { result.nextCalled = true; });
    assert.equal(result.status, 403);
    assert.equal(result.nextCalled, false);
  });
  it("allows an explicitly authorized role", () => {
    const { result, response } = responseRecorder();
    requireRoles("ORG_ADMIN")({ principal: { userId: "u", organizationId: "org", role: "ORG_ADMIN", departmentId: null } }, response, () => { result.nextCalled = true; });
    assert.equal(result.nextCalled, true);
    assert.equal(result.status, undefined);
  });
});

describe("tenant role permission defaults", () => {
  it("preserves the established department manager read scope", () => {
    assert.equal(defaultRoleHasPermission("DEPARTMENT_MANAGER", "EMPLOYEE_READ"), true);
    assert.equal(defaultRoleHasPermission("DEPARTMENT_MANAGER", "EMPLOYEE_WRITE"), false);
    assert.equal(defaultRoleHasPermission("DEPARTMENT_MANAGER", "DEVICE_REVOKE"), false);
  });
  it("keeps permission administration with organization administrators", () => {
    assert.equal(defaultRoleHasPermission("ORG_ADMIN", "ROLE_PERMISSION_MANAGE"), true);
    assert.equal(defaultRoleHasPermission("IT_ADMIN", "ROLE_PERMISSION_MANAGE"), false);
    assert.equal(defaultRoleHasPermission("IT_ADMIN", "APPLICATION_ACTIVITY_READ"), true);
    assert.equal(defaultRoleHasPermission("IT_ADMIN", "AUDIT_LOG_READ"), true);
    assert.equal(defaultRoleHasPermission("UNKNOWN_ROLE", "DEVICE_READ"), false);
  });
  it("uses tenant overrides while failing closed for unknown roles", () => {
    assert.equal(effectiveRoleHasPermission("IT_ADMIN", "EMPLOYEE_WRITE", true), true);
    assert.equal(effectiveRoleHasPermission("HR_ADMIN", "DEVICE_REVOKE", false), false);
    assert.equal(effectiveRoleHasPermission("UNKNOWN_ROLE", "DEVICE_READ", true), false);
  });
  it("limits department-manager grants to department-scoped reads", () => {
    assert.deepEqual(permissionsAvailableTo("DEPARTMENT_MANAGER"), ["EMPLOYEE_READ", "DEPARTMENT_READ", "BROWSER_ACTIVITY_READ", "REPORT_READ"]);
    assert.deepEqual(permissionsAvailableTo("EMPLOYEE"), []);
    assert.equal(permissionsAvailableTo("ORG_ADMIN").includes("ROLE_PERMISSION_MANAGE"), false);
  });
});

describe("activity duration aggregation", () => {
  it("counts overlapping sessions once", () => {
    assert.equal(unionDuration([{ start: 0, end: 60_000 }, { start: 30_000, end: 90_000 }]), 90_000);
  });
  it("subtracts active time from overlapping idle time", () => {
    const active = [{ start: 0, end: 60_000 }];
    const idle = [{ start: 30_000, end: 90_000 }];
    assert.equal(unionDuration(idle) - overlapDuration(active, idle), 30_000);
  });
  it("validates event batches and caps session length", () => {
    const valid = { items: [{ eventId: "8e39a5f0-47c3-45c2-85f1-39219cb3a522", kind: "ACTIVE", startedAt: "2026-12-11T09:00:00Z", endedAt: "2026-12-11T10:00:00Z" }] };
    assert.equal(activitySessionBatchSchema.safeParse(valid).success, true);
    assert.equal(activitySessionBatchSchema.safeParse({ items: [{ ...valid.items[0], endedAt: "2026-12-12T10:00:00Z" }] }).success, false);
  });
});

describe("concurrent refresh rotation", () => {
  it("allows only one request to claim and rotate a live refresh token", async () => {
    const now = new Date();
    const token = { revokedAt: null, expiresAt: new Date(now.getTime() + 60_000) };
    const created = [];
    const tx = { refreshToken: {
      async updateMany({ where, data }) {
        assert.equal(where.revokedAt, null);
        assert.ok(where.expiresAt.gt instanceof Date);
        if (token.revokedAt || token.expiresAt <= where.expiresAt.gt) return { count: 0 };
        token.revokedAt = data.revokedAt;
        return { count: 1 };
      },
      async create({ data }) { created.push(data); return data; }
    } };
    const result = await Promise.all([
      rotateRefreshToken(tx, "token-id", "user-id", "hash-one", new Date(now.getTime() + 120_000), now),
      rotateRefreshToken(tx, "token-id", "user-id", "hash-two", new Date(now.getTime() + 120_000), now)
    ]);
    assert.deepEqual(result.sort(), [false, true]);
    assert.equal(created.length, 1);
  });
});

describe("tenant isolation and device presence contracts", () => {
  it("forces tenant scope after applying caller filters", () => {
    assert.deepEqual(organizationWhere("tenant-a", { id: "device-a", organizationId: "tenant-b" }), { id: "device-a", organizationId: "tenant-a" });
  });
  it("treats stale heartbeat state as offline without changing employee activity", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    assert.equal(heartbeatIsFresh("ONLINE", new Date(now.getTime() - 119_000), now, 120), true);
    assert.equal(heartbeatIsFresh("ONLINE", new Date(now.getTime() - 121_000), now, 120), false);
    assert.equal(heartbeatIsFresh("OFFLINE", now, now, 120), false);
    assert.equal(heartbeatIsFresh("ONLINE", null, now, 120), false);
  });
  it("deduplicates by a stable device and event key", () => {
    assert.equal(deviceEventKey("device-a", "event-a"), deviceEventKey("device-a", "event-a"));
    assert.notEqual(deviceEventKey("device-a", "event-a"), deviceEventKey("device-b", "event-a"));
  });
});

describe("device application activity reads without database access", () => {
  const deviceId = "cm123456789012345678901234";
  const principal = { userId: "user-example", organizationId: "organization-example", role: "IT_ADMIN", departmentId: null };
  const now = new Date("2026-12-14T12:00:00Z");
  const device = { id: deviceId, name: "Example device", revokedAt: null, lastConnectedAt: now, presence: "ONLINE" };

  function fakeDatabase({ foundDevice = device, receipt = null, rows = [] } = {}) {
    const calls = {};
    return {
      calls,
      database: {
        device: { async findFirst(args) { calls.device = args; return foundDevice; } },
        applicationActivity: {
          async findFirst(args) { calls.receipt = args; return receipt; },
          async findMany(args) { calls.activity = args; return rows; }
        }
      }
    };
  }

  it("validates device IDs, repeated filters, pagination and ordered dates", () => {
    assert.equal(applicationActivityQuerySchema.safeParse({ deviceId }).success, true);
    for (const query of [
      { deviceId: "" }, { deviceId: "../device" }, { deviceId: [deviceId, deviceId] },
      { cursor: "invalid" }, { limit: 101 },
      { from: "2026-12-14T12:00:00Z", to: "2026-12-14T11:00:00Z" }
    ]) assert.equal(applicationActivityQuerySchema.safeParse(query).success, false);
  });

  it("looks up the requested device inside the caller's organization before reading activity", async () => {
    const { database, calls } = fakeDatabase({ foundDevice: null });
    const result = await readApplicationActivityPage(database, principal, { deviceId, limit: 25 }, now, 120);
    assert.equal(result, null);
    assert.deepEqual(calls.device.where, { organizationId: principal.organizationId, id: deviceId });
    assert.equal(calls.receipt, undefined);
    assert.equal(calls.activity, undefined);
  });

  it("returns a separate receipt timestamp, device scope and paginated intervals", async () => {
    const receivedAt = new Date("2026-12-14T11:59:30Z");
    const row = { id: "cm123456789012345678901235", executableName: "notepad.exe", startedAt: new Date("2026-12-14T11:00:00Z"), endedAt: new Date("2026-12-14T11:01:00Z"), employee: null, device: { name: device.name } };
    const { database, calls } = fakeDatabase({ receipt: { createdAt: receivedAt }, rows: [row, { ...row, id: "cm123456789012345678901236" }] });
    const query = { deviceId, limit: 1, search: "notepad", from: "2026-12-14T10:00:00Z", to: "2026-12-14T12:00:00Z" };
    const result = await readApplicationActivityPage(database, principal, query, now, 120);
    assert.deepEqual(result.device, { ...device, revokedAt: null, lastConnectedAt: now.toISOString(), lastApplicationReceivedAt: receivedAt.toISOString() });
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0].durationSeconds, 60);
    assert.equal(result.nextCursor, row.id);
    assert.deepEqual(calls.receipt.where, { organizationId: principal.organizationId, deviceId });
    assert.deepEqual(calls.receipt.orderBy, [{ createdAt: "desc" }, { id: "desc" }]);
    assert.equal(calls.activity.where.deviceId, deviceId);
    assert.equal(calls.activity.where.organizationId, principal.organizationId);
    assert.deepEqual(calls.activity.where.executableName, { contains: "notepad", mode: "insensitive" });
    assert.equal(calls.activity.where.startedAt.gte.toISOString(), new Date(query.from).toISOString());
    assert.equal(calls.activity.where.startedAt.lt.toISOString(), new Date(query.to).toISOString());
    assert.equal(calls.activity.take, 2);
  });

  it("restricts managers to both the device assignment and the historical activity employee", async () => {
    const manager = { ...principal, role: "DEPARTMENT_MANAGER", departmentId: "department-example" };
    const { database, calls } = fakeDatabase();
    await readApplicationActivityPage(database, manager, { deviceId, limit: 25 }, now, 120);
    const employeeScope = { organizationId: principal.organizationId, departmentId: manager.departmentId };
    assert.deepEqual(calls.device.where.employee, { is: employeeScope });
    for (const scope of [calls.receipt.where, calls.activity.where]) {
      assert.equal(scope.organizationId, principal.organizationId);
      assert.equal(scope.deviceId, deviceId);
      assert.deepEqual(scope.employee, { is: employeeScope });
      assert.deepEqual(scope.device, { is: { organizationId: principal.organizationId, employee: { is: employeeScope } } });
    }
  });

  it("fails closed for managers without a department", async () => {
    const { database, calls } = fakeDatabase({ foundDevice: null });
    assert.equal(await readApplicationActivityPage(database, { ...principal, role: "DEPARTMENT_MANAGER" }, { deviceId, limit: 25 }, now, 120), null);
    assert.deepEqual(calls.device.where.employee, { is: { organizationId: principal.organizationId, id: { in: [] } } });
  });

  it("keeps the unfiltered response compatible and all activity scoped to the tenant", async () => {
    const { database, calls } = fakeDatabase();
    assert.deepEqual(await readApplicationActivityPage(database, principal, { limit: 25 }, now, 120), { items: [], nextCursor: null });
    assert.equal(calls.device, undefined);
    assert.equal(calls.receipt, undefined);
    assert.deepEqual(calls.activity.where, { organizationId: principal.organizationId });
  });

  it("does not infer uploads from an online heartbeat and reports stale or revoked devices offline", async () => {
    for (const foundDevice of [
      { ...device, revokedAt: now },
      { ...device, lastConnectedAt: new Date(now.getTime() - 121_000) },
      { ...device, lastConnectedAt: null }
    ]) {
      const { database } = fakeDatabase({ foundDevice });
      const result = await readApplicationActivityPage(database, principal, { deviceId, limit: 25 }, now, 120);
      assert.equal(result.device.presence, "OFFLINE");
      assert.equal(result.device.lastApplicationReceivedAt, null);
      assert.deepEqual(result.items, []);
    }
    const { database } = fakeDatabase();
    const result = await readApplicationActivityPage(database, principal, { deviceId, limit: 25 }, now, 120);
    assert.equal(result.device.presence, "ONLINE");
    assert.equal(result.device.lastApplicationReceivedAt, null);
  });
});

describe("device enrollment and heartbeat contracts", () => {
  it("requires a substantial enrollment token and a device name", () => {
    assert.equal(deviceRegistrationSchema.safeParse({ enrollmentToken: "e".repeat(40), name: "LAPTOP-01" }).success, true);
    assert.equal(deviceRegistrationSchema.safeParse({ enrollmentToken: "short", name: "" }).success, false);
  });
  it("accepts only monotonic heartbeat sequence values and known presence states", () => {
    assert.equal(deviceHeartbeatSchema.safeParse({ sequence: 1, employeePresence: "ACTIVE" }).success, true);
    assert.equal(deviceHeartbeatSchema.safeParse({ sequence: 0, employeePresence: "ACTIVE" }).success, false);
    assert.equal(deviceHeartbeatSchema.safeParse({ sequence: 2, employeePresence: "UNKNOWN" }).success, false);
  });
  it("stores a one-way digest for enrolled device credentials", () => {
    const digest = hashDeviceSecret("device-secret-example-with-enough-entropy-123456789");
    assert.equal(digest.length, 64);
    assert.notEqual(digest, "device-secret-example-with-enough-entropy-123456789");
    assert.equal(hashDeviceSecret("device-secret-example-with-enough-entropy-123456789"), digest);
  });
  it("rejects missing device credentials before database access", async () => {
    const { result, response } = responseRecorder();
    await requireDeviceAuth({ header: () => undefined }, response, () => { result.nextCalled = true; });
    assert.equal(result.status, 401);
    assert.equal(result.nextCalled, false);
  });
});

describe("browser activity privacy contract", () => {
  const baseItem = { eventId: "3c71c21c-a707-4f24-866a-a42d98235aec", browser: "CHROME", domain: "Work.Example.com", startedAt: "2026-12-11T09:00:00Z", endedAt: "2026-12-11T09:01:00Z" };
  it("normalizes and accepts only hostname-level activity", () => {
    const result = browserActivityBatchSchema.safeParse({ items: [baseItem] });
    assert.equal(result.success, true);
    if (result.success) assert.equal(result.data.items[0].domain, "work.example.com");
  });
  it("rejects full URLs, query strings, and empty labels", () => {
    assert.equal(browserActivityBatchSchema.safeParse({ items: [{ ...baseItem, domain: "https://work.example.com/path?query=private" }] }).success, false);
    assert.equal(browserActivityBatchSchema.safeParse({ items: [{ ...baseItem, domain: "work..example.com" }] }).success, false);
  });
  it("requests timing, native sync, and declarative rules without host permissions", () => {
    const manifest = JSON.parse(readFileSync(new URL("../../browser-extension/manifest.json", import.meta.url), "utf8"));
    assert.deepEqual(manifest.permissions, ["tabs", "idle", "storage", "alarms", "nativeMessaging", "declarativeNetRequest"]);
    assert.equal(manifest.host_permissions, undefined);
    assert.equal(manifest.content_scripts, undefined);
    assert.equal(manifest.incognito, "not_allowed");
    const blockedPage = readFileSync(new URL("../../browser-extension/blocked.html", import.meta.url), "utf8");
    assert.equal(blockedPage.includes("location.href"), false);
  });
});

describe("policy and application activity contracts", () => {
  const policy = { name: "Standard devices", scope: "ORGANIZATION", active: true, idleThresholdSeconds: 300, warningSeconds: 30, autoLock: true, websiteAllowlist: ["intranet.example.com"], websiteBlocklist: [], applicationAllowlist: [], applicationBlocklist: [], workingHours: null };
  it("accepts a scoped policy with hostname-only rules", () => {
    assert.equal(createPolicySchema.safeParse(policy).success, true);
  });
  it("defaults screenshots to disabled and enforces a minimum interval", () => {
    const parsed = createPolicySchema.safeParse(policy);
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.equal(parsed.data.captureScreenshots, false);
      assert.equal(parsed.data.screenshotIntervalSeconds, 600);
    }
    assert.equal(createPolicySchema.safeParse({ ...policy, captureScreenshots: true, screenshotIntervalSeconds: 60 }).success, false);
    assert.equal(deviceScreenshotSchema.safeParse({ eventId: "8e39a5f0-47c3-45c2-85f1-39219cb3a522", capturedAt: new Date().toISOString(), imageBase64: "ZmFrZQ==" }).success, true);
  });
  it("resolves scoped policy from most specific to broadest and newest within scope", () => {
    const items = [
      { id: "org", scope: "ORGANIZATION", updatedAt: new Date("2026-01-01") },
      { id: "older-device", scope: "DEVICE", updatedAt: new Date("2026-01-01") },
      { id: "newer-device", scope: "DEVICE", updatedAt: new Date("2026-02-01") }
    ];
    assert.equal(resolveEffectivePolicy(items)?.id, "newer-device");
  });
  it("validates only fixed command acknowledgement statuses", () => {
    assert.equal(deviceCommandAcknowledgementSchema.safeParse({ status: "ACKNOWLEDGED", result: "Session lock confirmed" }).success, true);
    assert.equal(deviceCommandAcknowledgementSchema.safeParse({ status: "ACKNOWLEDGED", command: "anything" }).success, false);
  });
  it("rejects ambiguous scopes and contradictory website rules", () => {
    assert.equal(createPolicySchema.safeParse({ ...policy, scope: "DEVICE" }).success, false);
    assert.equal(createPolicySchema.safeParse({ ...policy, websiteBlocklist: ["intranet.example.com"] }).success, false);
  });
  it("accepts executable names but rejects paths and invalid intervals", () => {
    const now = Date.now();
    const item = { eventId: "f2c4b762-7e21-4cd9-9d65-119b682aa215", executableName: "notepad.exe", startedAt: new Date(now - 60_000).toISOString(), endedAt: new Date(now).toISOString() };
    assert.equal(applicationActivityBatchSchema.safeParse({ items: [item] }).success, true);
    assert.equal(applicationActivityBatchSchema.safeParse({ items: [{ ...item, executableName: "C:\\\\Windows\\\\notepad.exe" }] }).success, false);
  });
});

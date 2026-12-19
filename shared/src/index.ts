import { z } from "zod";

export const roleSchema = z.enum(["SUPER_ADMIN", "ORG_ADMIN", "IT_ADMIN", "HR_ADMIN", "DEPARTMENT_MANAGER", "EMPLOYEE"]);
export type Role = z.infer<typeof roleSchema>;
export const permissionSchema = z.enum(["DASHBOARD_READ", "EMPLOYEE_READ", "EMPLOYEE_WRITE", "DEPARTMENT_READ", "DEPARTMENT_WRITE", "DEVICE_READ", "DEVICE_ENROLL", "DEVICE_REVOKE", "BROWSER_ACTIVITY_READ", "APPLICATION_ACTIVITY_READ", "POLICY_MANAGE", "AUDIT_LOG_READ", "REPORT_READ", "DEVICE_COMMAND", "ROLE_PERMISSION_MANAGE"]);
export type Permission = z.infer<typeof permissionSchema>;
export const updateRolePermissionsSchema = z.object({ permissions: z.array(permissionSchema).max(14) }).strict();
export type UpdateRolePermissionsInput = z.infer<typeof updateRolePermissionsSchema>;

export const loginSchema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(256) });
export type LoginInput = z.infer<typeof loginSchema>;
export const deviceLockCommandSchema = z.object({ reason: z.string().trim().min(3).max(200) }).strict();
export type DeviceLockCommandInput = z.infer<typeof deviceLockCommandSchema>;

export const createEmployeeSchema = z.object({
  externalId: z.string().trim().max(120).optional(),
  employeeNumber: z.string().trim().max(80).optional(),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  designation: z.string().trim().max(120).optional(),
  departmentId: z.string().cuid(),
  managerId: z.string().cuid().optional(),
  workLocation: z.string().trim().max(120).optional()
});
export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;

export const updateEmployeeSchema = z.object({
  externalId: z.string().trim().max(120).nullable().optional(),
  employeeNumber: z.string().trim().max(80).nullable().optional(),
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().max(254).optional(),
  designation: z.string().trim().max(120).nullable().optional(),
  departmentId: z.string().cuid().nullable().optional(),
  managerId: z.string().cuid().nullable().optional(),
  workLocation: z.string().trim().max(120).nullable().optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional()
}).refine(value => Object.keys(value).length > 0, "At least one employee field must be provided");
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;

export const createDepartmentSchema = z.object({ name: z.string().trim().min(2).max(100) });
export const updateDepartmentSchema = createDepartmentSchema;

export const createDeviceEnrollmentSchema = z.object({ employeeId: z.string().cuid().optional(), deviceName: z.string().trim().min(1).max(120).optional() });
export type CreateDeviceEnrollmentInput = z.infer<typeof createDeviceEnrollmentSchema>;

const hostnameListSchema = z.array(z.string().trim().min(1).max(253).transform(value => value.toLowerCase()).refine(value =>
  value.split(".").every(label => label.length > 0 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)),
  "Use hostnames only; URLs and paths are not accepted"
)).max(500);
const applicationListSchema = z.array(z.string().trim().min(1).max(160)).max(200);
export const policyScopeSchema = z.enum(["ORGANIZATION", "DEPARTMENT", "EMPLOYEE", "DEVICE"]);
export const workingHoursSchema = z.object({
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  start: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  end: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  timezone: z.string().min(1).max(80).refine(value => { try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; } }, "Use a valid IANA timezone")
}).strict().superRefine((value, ctx) => {
  if (new Set(value.days).size !== value.days.length) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Working days must be unique", path: ["days"] });
  if (value.start >= value.end) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "The end time must be later than the start time on the same day", path: ["end"] });
});
const policySettingsShape = {
  idleThresholdSeconds: z.number().int().min(60).max(3600),
  warningSeconds: z.number().int().min(0).max(600),
  autoLock: z.boolean(),
  captureScreenshots: z.boolean().default(false),
  screenshotIntervalSeconds: z.number().int().min(300).max(3600).default(600),
  websiteAllowlist: hostnameListSchema,
  websiteBlocklist: hostnameListSchema,
  applicationAllowlist: applicationListSchema,
  applicationBlocklist: applicationListSchema,
  workingHours: workingHoursSchema.nullable()
};
export const createPolicySchema = z.object({
  name: z.string().trim().min(2).max(100),
  scope: policyScopeSchema,
  departmentId: z.string().cuid().optional(),
  employeeId: z.string().cuid().optional(),
  deviceId: z.string().cuid().optional(),
  active: z.boolean().default(true),
  ...policySettingsShape
}).strict().superRefine((value, ctx) => {
  const expected = value.scope === "DEPARTMENT" ? "departmentId" : value.scope === "EMPLOYEE" ? "employeeId" : value.scope === "DEVICE" ? "deviceId" : undefined;
  for (const field of ["departmentId", "employeeId", "deviceId"] as const) {
    if (field === expected && !value[field]) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${field} is required for ${value.scope} scope`, path: [field] });
    if (field !== expected && value[field]) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${field} is only valid for its matching scope`, path: [field] });
  }
  if (value.warningSeconds >= value.idleThresholdSeconds) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Warning must occur before the idle threshold", path: ["warningSeconds"] });
  if (value.websiteAllowlist.some(domain => value.websiteBlocklist.includes(domain))) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "A website cannot be both allowed and blocked", path: ["websiteBlocklist"] });
  if (value.applicationAllowlist.some(name => value.applicationBlocklist.includes(name))) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "An application cannot be both allowed and blocked", path: ["applicationBlocklist"] });
});
export type CreatePolicyInput = z.infer<typeof createPolicySchema>;
export const updatePolicySchema = z.object({ ...policySettingsShape, active: z.boolean().optional() }).partial().strict().refine(value => Object.keys(value).length > 0, "At least one policy field must be provided");
export const createPolicyExceptionSchema = z.object({ reason: z.string().trim().min(3).max(500), expiresAt: z.string().datetime({ offset: true }) }).strict();

export const deviceRegistrationSchema = z.object({
  enrollmentToken: z.string().min(30).max(80),
  name: z.string().trim().min(1).max(120),
  osName: z.string().trim().max(80).optional(),
  osVersion: z.string().trim().max(120).optional(),
  manufacturer: z.string().trim().max(120).optional(),
  model: z.string().trim().max(120).optional(),
  processor: z.string().trim().max(160).optional(),
  ramBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  storageBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  agentVersion: z.string().trim().max(40).optional()
});

export const deviceHeartbeatSchema = z.object({
  sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  employeePresence: z.enum(["ACTIVE", "IDLE", "LOCKED"]),
  agentVersion: z.string().trim().max(40).optional()
});
export const deviceCommandAcknowledgementSchema = z.object({ status: z.enum(["ACKNOWLEDGED", "FAILED"]), result: z.string().trim().max(200).optional() }).strict();
export const devicePolicyViolationBatchSchema = z.object({ items: z.array(z.object({ eventId: z.string().uuid(), reason: z.string().trim().min(3).max(200), occurredAt: z.string().datetime({ offset: true }) }).strict()).min(1).max(50) }).strict().superRefine((value, ctx) => {
  if (new Set(value.items.map(item => item.eventId)).size !== value.items.length) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Violation event IDs must be unique in a batch", path: ["items"] });
  value.items.forEach((item, index) => { if (Date.parse(item.occurredAt) > Date.now() + 5 * 60_000) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Violation time cannot be in the future", path: ["items", index, "occurredAt"] }); });
});

export const activitySessionBatchSchema = z.object({
  items: z.array(z.object({
    eventId: z.string().uuid(),
    kind: z.enum(["ACTIVE", "IDLE"]),
    startedAt: z.string().datetime({ offset: true }),
    endedAt: z.string().datetime({ offset: true })
  }).superRefine((item, ctx) => {
    const start = Date.parse(item.startedAt);
    const end = Date.parse(item.endedAt);
    if (end <= start) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "endedAt must be after startedAt", path: ["endedAt"] });
    if (end - start > 24 * 60 * 60_000) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "A session cannot exceed 24 hours", path: ["endedAt"] });
    if (end > Date.now() + 5 * 60_000) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Session time cannot be in the future", path: ["endedAt"] });
  })).min(1).max(100)
}).superRefine((batch, ctx) => {
  const ids = new Set<string>();
  batch.items.forEach((item, index) => {
    if (ids.has(item.eventId)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Event IDs must be unique within a batch", path: ["items", index, "eventId"] });
    ids.add(item.eventId);
  });
});

const domainSchema = z.string().trim().min(1).max(253).transform(value => value.toLowerCase()).refine(value =>
  value.split(".").every(label => label.length > 0 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)),
  "Send a hostname only; full URLs are not accepted"
);

export const browserActivityBatchSchema = z.object({
  items: z.array(z.object({
    eventId: z.string().uuid(),
    browser: z.enum(["CHROME", "EDGE"]),
    domain: domainSchema,
    startedAt: z.string().datetime({ offset: true }),
    endedAt: z.string().datetime({ offset: true })
  }).superRefine((item, ctx) => {
    const start = Date.parse(item.startedAt);
    const end = Date.parse(item.endedAt);
    if (end <= start) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "endedAt must be after startedAt", path: ["endedAt"] });
    if (end - start > 2 * 60 * 60_000) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "A browser activity interval cannot exceed two hours", path: ["endedAt"] });
    if (end > Date.now() + 5 * 60_000) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Activity time cannot be in the future", path: ["endedAt"] });
  })).min(1).max(100)
}).superRefine((batch, ctx) => {
  const ids = new Set<string>();
  batch.items.forEach((item, index) => {
    if (ids.has(item.eventId)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Event IDs must be unique within a batch", path: ["items", index, "eventId"] });
    ids.add(item.eventId);
  });
});

export const applicationActivityBatchSchema = z.object({
  items: z.array(z.object({
    eventId: z.string().uuid(),
    executableName: z.string().trim().min(5).max(160).regex(/\.exe$/i).refine(value => !/[\\/:*?"<>|\x00-\x1f]/.test(value), "Send the executable name only; paths are not accepted"),
    startedAt: z.string().datetime({ offset: true }),
    endedAt: z.string().datetime({ offset: true })
  }).superRefine((item, ctx) => {
    const start = Date.parse(item.startedAt);
    const end = Date.parse(item.endedAt);
    if (end <= start) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "endedAt must be after startedAt", path: ["endedAt"] });
    if (end - start > 24 * 60 * 60_000) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "An application usage interval cannot exceed 24 hours", path: ["endedAt"] });
    if (end > Date.now() + 5 * 60_000) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Activity time cannot be in the future", path: ["endedAt"] });
  })).min(1).max(100)
}).superRefine((batch, ctx) => {
  const ids = new Set<string>();
  batch.items.forEach((item, index) => {
    if (ids.has(item.eventId)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Event IDs must be unique within a batch", path: ["items", index, "eventId"] });
    ids.add(item.eventId);
  });
});

export const deviceScreenshotSchema = z.object({
  eventId: z.string().uuid(),
  capturedAt: z.string().datetime({ offset: true }),
  imageBase64: z.string().max(1_400_000).regex(/^[A-Za-z0-9+/]+={0,2}$/)
}).strict().superRefine((value, ctx) => {
  if (Date.parse(value.capturedAt) > Date.now() + 5 * 60_000) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Capture time cannot be in the future", path: ["capturedAt"] });
});

export const dashboardSummarySchema = z.object({
  devices: z.object({ total: z.number().int().nonnegative(), online: z.number().int().nonnegative(), offline: z.number().int().nonnegative(), locked: z.number().int().nonnegative() }),
  employees: z.object({ total: z.number().int().nonnegative(), active: z.number().int().nonnegative(), idle: z.number().int().nonnegative() }),
  policyViolations: z.number().int().nonnegative(), pendingAlerts: z.number().int().nonnegative(), averageActiveMinutes: z.number().nonnegative(),
  activityByDay: z.array(z.object({ date: z.string(), activeMinutes: z.number().nonnegative(), idleMinutes: z.number().nonnegative() })),
  departmentActivity: z.array(z.object({ department: z.string(), activeMinutes: z.number().nonnegative() })),
  recentEvents: z.array(z.object({ id: z.string(), type: z.string(), label: z.string(), occurredAt: z.string(), severity: z.enum(["info", "warning", "critical"]) }))
});
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;

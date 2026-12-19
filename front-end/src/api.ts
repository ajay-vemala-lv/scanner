import { createDepartmentSchema, createDeviceEnrollmentSchema, createEmployeeSchema, createPolicyExceptionSchema, createPolicySchema, dashboardSummarySchema, deviceLockCommandSchema, loginSchema, updateDepartmentSchema, updateEmployeeSchema, updatePolicySchema, type CreateDeviceEnrollmentInput, type CreateEmployeeInput, type CreatePolicyInput, type DashboardSummary, type DeviceLockCommandInput, type LoginInput, type Permission, type Role, type UpdateEmployeeInput } from "@luvetha/shared";

const API = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");
let refreshInFlight: Promise<boolean> | null = null;
async function refreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = fetch(`${API}/api/auth/refresh`, { method: "POST", credentials: "include", signal: AbortSignal.timeout(15_000) })
      .then(response => response.ok)
      .catch(() => false)
      .finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}
async function request<T>(path: string, init?: RequestInit, alreadyRefreshed = false): Promise<T> {
  const response = await fetch(`${API}${path}`, { ...init, credentials: "include", signal: init?.signal ?? AbortSignal.timeout(30_000), headers: { "Content-Type": "application/json", ...init?.headers } });
  if (response.status === 401 && !alreadyRefreshed && path !== "/api/auth/login" && path !== "/api/auth/refresh") {
    if (await refreshSession()) return request<T>(path, init, true);
  }
  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("json")) {
    throw new Error(`API returned ${contentType || "an unknown response"} for ${path}. Check that the backend is running and VITE_API_URL or the development API proxy is configured.`);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(body.error ?? `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export type SessionUser = { id: string; name: string; email: string; role: string; organization: string; permissions: Permission[] };
export async function getSession(): Promise<SessionUser> { return (await request<{ user: SessionUser }>("/api/auth/me")).user; }
export async function signIn(input: LoginInput): Promise<SessionUser> {
  const valid = loginSchema.parse(input);
  return (await request<{ user: SessionUser }>("/api/auth/login", { method: "POST", body: JSON.stringify(valid) })).user;
}
export async function signOut(): Promise<void> { await request<void>("/api/auth/logout", { method: "POST" }); }
export async function getSummary(): Promise<DashboardSummary> { return dashboardSummarySchema.parse(await request("/api/dashboard/summary")); }
export type PolicyViolationPage = { items: Array<{ id: string; policyName: string; reason: string; occurredAt: string; device: { name: string } }> };
export async function getPolicyViolations(): Promise<PolicyViolationPage> { return request("/api/policy-violations?limit=10"); }
export type DeviceCommandResultPage = { items: Array<{ id: string; type: string; status: string; result: string | null; requestedAt: string; completedAt: string | null; device: { name: string } }> };
export async function getDeviceCommandResults(): Promise<DeviceCommandResultPage> { return request("/api/device-command-results"); }
export type AuditLogPage = { items: Array<{ id: string; action: string; targetType: string | null; targetId: string | null; metadata: unknown; occurredAt: string; actor: { name: string; email: string } | null }>; nextCursor: string | null };
export async function getAuditLogs(search = "", from?: string, to?: string, cursor?: string): Promise<AuditLogPage> {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  if (cursor) params.set("cursor", cursor);
  return request(`/api/audit-logs${params.size ? `?${params}` : ""}`);
}
export type NotificationItem = { id: string; title: string; body: string; status: "PENDING" | "ACKNOWLEDGED" | "DISMISSED"; createdAt: string };
export type NotificationPage = { items: NotificationItem[]; nextCursor: string | null };
export async function getNotifications(status = "PENDING", cursor?: string): Promise<NotificationPage> { const params = new URLSearchParams(); if (status !== "ALL") params.set("status", status); if (cursor) params.set("cursor", cursor); return request(`/api/notifications${params.size ? `?${params}` : ""}`); }
export async function updateNotification(id: string, status: "ACKNOWLEDGED" | "DISMISSED"): Promise<void> { await request(`/api/notifications/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status }) }); }
export type ActivityReport = { items: Array<{ date: string; employeeId: string | null; name: string; email: string | null; department: string | null; device: string | null; activeSeconds: number; idleSeconds: number }>; page: number; limit: number; total: number; totalPages: number };
export async function getActivityReport(input: { from: string; to: string; search?: string; departmentId?: string; employeeId?: string; page?: number; limit?: number }): Promise<ActivityReport> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) if (value !== undefined && value !== "") params.set(key, String(value));
  return request(`/api/reports/activity?${params}`);
}
export type EmployeeRow = { id: string; externalId: string | null; employeeNumber: string | null; name: string; email: string; designation: string | null; workLocation: string | null; departmentId: string | null; department: { id: string; name: string } | null; status: "ACTIVE" | "INACTIVE"; devices: Array<{ name: string; presence: string; employeePresence: string }> };
export type EmployeePage = { items: EmployeeRow[]; nextCursor: string | null };
export async function getEmployees(search = "", cursor?: string, limit = 25): Promise<EmployeePage> {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (cursor) params.set("cursor", cursor);
  params.set("limit", String(limit));
  return request(`/api/employees${params.size ? `?${params}` : ""}`);
}
export async function getAllEmployees(): Promise<EmployeeRow[]> {
  const items: EmployeeRow[] = [];
  let cursor: string | undefined;
  do {
    const page = await getEmployees("", cursor, 100);
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items;
}
export async function createEmployee(input: CreateEmployeeInput): Promise<void> { const valid = createEmployeeSchema.parse(input); await request("/api/employees", { method: "POST", body: JSON.stringify(valid) }); }
export async function updateEmployee(employeeId: string, input: UpdateEmployeeInput): Promise<void> { const valid = updateEmployeeSchema.parse(input); await request(`/api/employees/${encodeURIComponent(employeeId)}`, { method: "PATCH", body: JSON.stringify(valid) }); }
export type DepartmentRow = { id: string; name: string; employeeCount: number };
export async function getDepartments(): Promise<DepartmentRow[]> { return (await request<{ items: Array<{ id: string; name: string; _count: { employees: number } }> }>("/api/departments")).items.map(item => ({ id: item.id, name: item.name, employeeCount: item._count.employees })); }
export async function createDepartment(name: string): Promise<void> { const valid = createDepartmentSchema.parse({ name }); await request("/api/departments", { method: "POST", body: JSON.stringify(valid) }); }
export async function updateDepartment(id: string, name: string): Promise<void> { const valid = updateDepartmentSchema.parse({ name }); await request(`/api/departments/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(valid) }); }
export async function deleteDepartment(id: string): Promise<void> { await request(`/api/departments/${encodeURIComponent(id)}`, { method: "DELETE" }); }
export type RolePermissionConfig = { items: Array<{ role: Exclude<Role, "SUPER_ADMIN" | "ORG_ADMIN">; permissions: Permission[]; availablePermissions: Permission[] }> };
export async function getRolePermissions(): Promise<RolePermissionConfig> { return request("/api/admin/role-permissions"); }
export async function saveRolePermissions(role: RolePermissionConfig["items"][number]["role"], permissions: Permission[]): Promise<void> { await request(`/api/admin/role-permissions/${encodeURIComponent(role)}`, { method: "PUT", body: JSON.stringify({ permissions }) }); }
export type DeviceRow = { id: string; name: string; employeeId: string | null; employee: { name: string; email: string; employeeNumber: string | null; externalId: string | null; department: { name: string } | null } | null; osName: string | null; osVersion: string | null; manufacturer: string | null; model: string | null; agentVersion: string | null; presence: string; employeePresence: string; lastConnectedAt: string | null; registeredAt: string; revokedAt: string | null; appliedPolicyVersion: number | null };
export type DevicePage = { items: DeviceRow[]; nextCursor: string | null };
export type DeviceEnrollment = { enrollmentId: string; enrollmentToken: string; expiresAt: string };
export async function getDevices(search = "", cursor?: string, limit = 25): Promise<DevicePage> {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (cursor) params.set("cursor", cursor);
  params.set("limit", String(limit));
  return request(`/api/devices${params.size ? `?${params}` : ""}`);
}
export async function getAllDevices(): Promise<DeviceRow[]> {
  const items: DeviceRow[] = [];
  let cursor: string | undefined;
  do {
    const page = await getDevices("", cursor, 100);
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items;
}
export async function createDeviceEnrollment(input: CreateDeviceEnrollmentInput): Promise<DeviceEnrollment> {
  const valid = createDeviceEnrollmentSchema.parse(input);
  return request("/api/admin/device-enrollments", { method: "POST", body: JSON.stringify(valid) });
}
export async function getDeviceEnrollmentStatus(enrollmentId: string): Promise<{ consumedAt: string | null; expiresAt: string }> { return request(`/api/admin/device-enrollments/${encodeURIComponent(enrollmentId)}`); }
export async function revokeDevice(deviceId: string): Promise<void> { await request(`/api/admin/devices/${encodeURIComponent(deviceId)}/revoke`, { method: "POST" }); }
export async function assignDevice(deviceId: string, employeeId: string | null): Promise<void> { await request(`/api/admin/devices/${encodeURIComponent(deviceId)}/assignment`, { method: "PATCH", body: JSON.stringify({ employeeId }) }); }
export async function requestDeviceLock(deviceId: string, input: DeviceLockCommandInput): Promise<{ commandId: string; status: string; expiresAt: string }> { const valid = deviceLockCommandSchema.parse(input); return request(`/api/admin/devices/${encodeURIComponent(deviceId)}/commands/lock`, { method: "POST", body: JSON.stringify(valid) }); }
export type PolicyRow = Omit<CreatePolicyInput, "workingHours"> & { id: string; version: number; createdAt: string; updatedAt: string; workingHours: CreatePolicyInput["workingHours"]; department?: { name: string } | null; employee?: { name: string; email: string } | null; device?: { name: string } | null };
export async function getPolicies(): Promise<PolicyRow[]> { return (await request<{ items: PolicyRow[] }>("/api/admin/policies")).items; }
export async function createPolicy(input: CreatePolicyInput): Promise<PolicyRow> { const valid = createPolicySchema.parse(input); return (await request<{ policy: PolicyRow }>("/api/admin/policies", { method: "POST", body: JSON.stringify(valid) })).policy; }
export async function updatePolicy(id: string, input: Parameters<typeof updatePolicySchema.parse>[0]): Promise<PolicyRow> { const valid = updatePolicySchema.parse(input); return (await request<{ policy: PolicyRow }>(`/api/admin/policies/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(valid) })).policy; }
export type PolicyVersionRow = { version: number; snapshot: Record<string, unknown>; createdAt: string };
export async function getPolicyVersions(id: string): Promise<PolicyVersionRow[]> { return (await request<{ items: PolicyVersionRow[] }>(`/api/admin/policies/${encodeURIComponent(id)}/versions`)).items; }
export async function rollbackPolicy(id: string, version: number): Promise<void> { await request(`/api/admin/policies/${encodeURIComponent(id)}/rollback/${version}`, { method: "POST" }); }
export async function createPolicyException(deviceId: string, reason: string, durationHours = 4): Promise<void> {
  const valid = createPolicyExceptionSchema.parse({ reason, expiresAt: new Date(Date.now() + durationHours * 60 * 60_000).toISOString() });
  await request(`/api/admin/devices/${encodeURIComponent(deviceId)}/policy-exceptions`, { method: "POST", body: JSON.stringify(valid) });
}
export type BrowserActivityPage = { items: Array<{ id: string; domain: string; browser: "CHROME" | "EDGE"; startedAt: string; endedAt: string; durationSeconds: number; employee: { name: string; email: string } | null; device: { name: string } }>; nextCursor: string | null };
export async function getBrowserActivity(search = "", cursor?: string, range?: { from?: string; to?: string; employeeId?: string; departmentId?: string; deviceId?: string; limit?: number }): Promise<BrowserActivityPage> {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (cursor) params.set("cursor", cursor);
  if (range?.from) params.set("from", range.from);
  if (range?.to) params.set("to", range.to);
  if (range?.employeeId) params.set("employeeId", range.employeeId);
  if (range?.departmentId) params.set("departmentId", range.departmentId);
  if (range?.deviceId) params.set("deviceId", range.deviceId);
  if (range?.limit) params.set("limit", String(range.limit));
  return request(`/api/browser-activity${params.size ? `?${params}` : ""}`);
}
export type ApplicationActivityDevice = { id: string; name: string; revokedAt: string | null; lastConnectedAt: string | null; presence: "ONLINE" | "OFFLINE"; lastApplicationReceivedAt: string | null };
export type ApplicationActivityPage = { items: Array<{ id: string; executableName: string; startedAt: string; endedAt: string; durationSeconds: number; employee: { name: string; email: string } | null; device: { name: string } }>; nextCursor: string | null; device?: ApplicationActivityDevice | null };
export async function getApplicationActivity(search = "", cursor?: string, deviceId?: string, range?: { from?: string; to?: string; employeeId?: string; departmentId?: string; limit?: number }): Promise<ApplicationActivityPage> {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (cursor) params.set("cursor", cursor);
  if (deviceId) params.set("deviceId", deviceId);
  if (range?.from) params.set("from", range.from);
  if (range?.to) params.set("to", range.to);
  if (range?.employeeId) params.set("employeeId", range.employeeId);
  if (range?.departmentId) params.set("departmentId", range.departmentId);
  if (range?.limit) params.set("limit", String(range.limit));
  return request(`/api/application-activity${params.size ? `?${params}` : ""}`);
}
export type ScreenshotPage = { items: Array<{ id: string; capturedAt: string; device: { name: string }; employee: { name: string } | null; imageUrl: string }>; nextCursor: string | null; retentionDays: number };
export async function getScreenshots(cursor?: string): Promise<ScreenshotPage> {
  const params = new URLSearchParams();
  if (cursor) params.set("cursor", cursor);
  const page = await request<ScreenshotPage>(`/api/screenshots${params.size ? `?${params}` : ""}`);
  return { ...page, items: page.items.map(item => ({ ...item, imageUrl: `${API}${item.imageUrl}` })) };
}

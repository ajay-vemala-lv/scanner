import type { NextFunction, Request, Response } from "express";
import type { PermissionName, RoleName } from "@prisma/client";
import { prisma } from "./db.js";

const ALL_PERMISSIONS: PermissionName[] = [
  "DASHBOARD_READ", "EMPLOYEE_READ", "EMPLOYEE_WRITE", "DEPARTMENT_READ", "DEPARTMENT_WRITE",
  "DEVICE_READ", "DEVICE_ENROLL", "DEVICE_REVOKE", "BROWSER_ACTIVITY_READ", "APPLICATION_ACTIVITY_READ", "POLICY_MANAGE", "AUDIT_LOG_READ", "REPORT_READ", "DEVICE_COMMAND", "ROLE_PERMISSION_MANAGE"
];

export const DEFAULT_ROLE_PERMISSIONS: Record<RoleName, ReadonlySet<PermissionName>> = {
  SUPER_ADMIN: new Set(ALL_PERMISSIONS),
  ORG_ADMIN: new Set(ALL_PERMISSIONS),
  IT_ADMIN: new Set(["DASHBOARD_READ", "EMPLOYEE_READ", "DEPARTMENT_READ", "DEVICE_READ", "DEVICE_ENROLL", "DEVICE_REVOKE", "DEVICE_COMMAND", "BROWSER_ACTIVITY_READ", "APPLICATION_ACTIVITY_READ", "POLICY_MANAGE", "AUDIT_LOG_READ", "REPORT_READ"]),
  HR_ADMIN: new Set(["DASHBOARD_READ", "EMPLOYEE_READ", "EMPLOYEE_WRITE", "DEPARTMENT_READ", "DEPARTMENT_WRITE", "BROWSER_ACTIVITY_READ", "REPORT_READ"]),
  DEPARTMENT_MANAGER: new Set(["EMPLOYEE_READ", "DEPARTMENT_READ", "BROWSER_ACTIVITY_READ", "REPORT_READ"]),
  EMPLOYEE: new Set()
};

export const CONFIGURABLE_PERMISSIONS: PermissionName[] = ALL_PERMISSIONS.filter(permission => permission !== "ROLE_PERMISSION_MANAGE");

export function permissionsAvailableTo(role: string): PermissionName[] {
  if (role === "DEPARTMENT_MANAGER") return CONFIGURABLE_PERMISSIONS.filter(permission => ["EMPLOYEE_READ", "DEPARTMENT_READ", "BROWSER_ACTIVITY_READ", "REPORT_READ"].includes(permission));
  if (role === "IT_ADMIN") return CONFIGURABLE_PERMISSIONS;
  if (role === "HR_ADMIN") return CONFIGURABLE_PERMISSIONS.filter(permission => permission !== "DEVICE_COMMAND");
  return [];
}

const ROLES = new Set<RoleName>(["SUPER_ADMIN", "ORG_ADMIN", "IT_ADMIN", "HR_ADMIN", "DEPARTMENT_MANAGER", "EMPLOYEE"]);

export function defaultRoleHasPermission(role: string, permission: PermissionName): boolean {
  return ROLES.has(role as RoleName) && DEFAULT_ROLE_PERMISSIONS[role as RoleName].has(permission);
}

export function effectiveRoleHasPermission(role: string, permission: PermissionName, override: boolean | undefined): boolean {
  if (!ROLES.has(role as RoleName)) return false;
  return override ?? defaultRoleHasPermission(role, permission);
}

export async function roleHasPermission(organizationId: string, role: string, permission: PermissionName): Promise<boolean> {
  if (!ROLES.has(role as RoleName)) return false;
  const roleName = role as RoleName;
  const override = await prisma.rolePermission.findUnique({
    where: { organizationId_role_permission: { organizationId, role: roleName, permission } },
    select: { allowed: true }
  });
  return effectiveRoleHasPermission(roleName, permission, override?.allowed);
}

export async function effectivePermissions(organizationId: string, role: string): Promise<PermissionName[]> {
  if (!ROLES.has(role as RoleName)) return [];
  const roleName = role as RoleName;
  const overrides = await prisma.rolePermission.findMany({ where: { organizationId, role: roleName }, select: { permission: true, allowed: true } });
  const byPermission = new Map(overrides.map(row => [row.permission, row.allowed]));
  return ALL_PERMISSIONS.filter(permission => effectiveRoleHasPermission(roleName, permission, byPermission.get(permission)));
}

export function requirePermission(permission: PermissionName) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.principal) { res.status(401).json({ error: "Authentication required" }); return; }
    try {
      if (!await roleHasPermission(req.principal.organizationId, req.principal.role, permission)) {
        res.status(403).json({ error: "Insufficient permissions" }); return;
      }
      next();
    } catch (error) { next(error); }
  };
}

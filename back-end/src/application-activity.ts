import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { Principal } from "./auth.js";
import { heartbeatIsFresh } from "./presence.js";

export const applicationActivityQuerySchema = z.object({
  deviceId: z.string().cuid().optional(),
  employeeId: z.string().cuid().optional(),
  departmentId: z.string().cuid().optional(),
  search: z.string().trim().max(160).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().cuid().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional()
}).refine(query => !query.from || !query.to || Date.parse(query.from) < Date.parse(query.to), {
  message: "The from time must be earlier than the to time", path: ["to"]
});

type ApplicationActivityQuery = z.infer<typeof applicationActivityQuerySchema>;
type ActivityDatabase = Pick<PrismaClient, "device" | "applicationActivity">;

/** A null result deliberately makes absent and inaccessible devices indistinguishable. */
export async function readApplicationActivityPage(
  database: ActivityDatabase,
  principal: Principal,
  query: ApplicationActivityQuery,
  now: Date,
  offlineTimeoutSeconds: number
) {
  const { deviceId, employeeId, departmentId, search, limit, cursor, from, to } = query;
  const organizationId = principal.organizationId;
  const manager = principal.role === "DEPARTMENT_MANAGER";
  // A manager without a department must never match unassigned employees.
  const noManagerDepartment = manager && !principal.departmentId;
  const filteredEmployee: Prisma.EmployeeWhereInput | undefined = manager || employeeId || departmentId
    ? {
        organizationId,
        ...(noManagerDepartment ? { id: { in: [] } } : employeeId ? { id: employeeId } : {}),
        ...(manager && principal.departmentId
          ? { AND: [{ departmentId: principal.departmentId }, ...(departmentId ? [{ departmentId }] : [])] }
          : departmentId ? { departmentId } : {})
      }
    : undefined;
  const deviceScope: Prisma.DeviceWhereInput = {
    organizationId,
    ...(filteredEmployee ? { employee: { is: filteredEmployee } } : {})
  };
  const receiptScope: Prisma.ApplicationActivityWhereInput = {
    organizationId,
    ...(deviceId ? { deviceId } : {}),
    ...(filteredEmployee ? { employee: { is: filteredEmployee }, device: { is: deviceScope } } : {})
  };

  let device;
  if (deviceId) {
    const row = await database.device.findFirst({
      where: { ...deviceScope, id: deviceId },
      select: { id: true, name: true, revokedAt: true, lastConnectedAt: true, presence: true }
    });
    if (!row) return null;
    const latestReceipt = await database.applicationActivity.findFirst({
      where: receiptScope,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { createdAt: true }
    });
    device = {
      id: row.id,
      name: row.name,
      revokedAt: row.revokedAt?.toISOString() ?? null,
      lastConnectedAt: row.lastConnectedAt?.toISOString() ?? null,
      presence: !row.revokedAt && heartbeatIsFresh(row.presence, row.lastConnectedAt, now, offlineTimeoutSeconds) ? "ONLINE" as const : "OFFLINE" as const,
      lastApplicationReceivedAt: latestReceipt?.createdAt.toISOString() ?? null
    };
  }

  const rows = await database.applicationActivity.findMany({
    where: {
      ...receiptScope,
      ...(search ? { executableName: { contains: search, mode: "insensitive" } } : {}),
      ...(from || to ? { startedAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lt: new Date(to) } : {}) } } : {})
    },
    orderBy: [{ startedAt: "desc" }, { id: "desc" }], take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: { id: true, executableName: true, startedAt: true, endedAt: true, employee: { select: { name: true, email: true } }, device: { select: { name: true } } }
  });
  const items = rows.slice(0, limit).map(row => ({
    ...row,
    durationSeconds: Math.max(0, Math.round((row.endedAt.getTime() - row.startedAt.getTime()) / 1000))
  }));
  return { items, nextCursor: rows.length > limit ? items.at(-1)?.id ?? null : null, ...(device ? { device } : {}) };
}

import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import swaggerUi from "swagger-ui-express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { activitySessionBatchSchema, applicationActivityBatchSchema, browserActivityBatchSchema, deviceScreenshotSchema, deviceCommandAcknowledgementSchema, devicePolicyViolationBatchSchema, createDepartmentSchema, createDeviceEnrollmentSchema, createPolicyExceptionSchema, createEmployeeSchema, createPolicySchema, deviceHeartbeatSchema, deviceRegistrationSchema, loginSchema, updateDepartmentSchema, updateEmployeeSchema, updatePolicySchema, updateRolePermissionsSchema } from "@luvetha/shared";
import { config } from "./config.js";
import { prisma } from "./db.js";
import { requireAuth } from "./auth.js";
import { CONFIGURABLE_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS, effectivePermissions, permissionsAvailableTo, requirePermission } from "./permissions.js";
import { overlapDuration, unionDuration, type TimeRange } from "./activity.js";
import { hashDeviceSecret, requireDeviceAuth } from "./device-auth.js";
import { rotateRefreshToken } from "./refresh-token.js";
import { heartbeatIsFresh } from "./presence.js";
import { resolveEffectivePolicy } from "./policy-resolution.js";
import { organizationWhere } from "./tenant.js";
import { deviceEventKey } from "./event-key.js";
import { applicationActivityQuerySchema, readApplicationActivityPage } from "./application-activity.js";

const app = express();
app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

async function deleteInBatches(findIds: (take: number) => Promise<Array<{ id: string }>>, deleteIds: (ids: string[]) => Promise<unknown>): Promise<void> {
  for (let batch = 0; batch < 10; batch++) {
    const rows = await findIds(500);
    if (!rows.length) return;
    await deleteIds(rows.map(row => row.id));
  }
}

async function pruneExpiredRecords(): Promise<void> {
  const screenshotCutoff = new Date(Date.now() - config.SCREENSHOT_RETENTION_DAYS * 86_400_000);
  const activityCutoff = new Date(Date.now() - config.ACTIVITY_RETENTION_DAYS * 86_400_000);
  await Promise.all([
    deleteInBatches(take => prisma.screenshot.findMany({ where: { capturedAt: { lt: screenshotCutoff } }, take, select: { id: true } }), ids => prisma.screenshot.deleteMany({ where: { id: { in: ids } } })),
    deleteInBatches(take => prisma.activitySession.findMany({ where: { startedAt: { lt: activityCutoff }, endedAt: { not: null } }, take, select: { id: true } }), ids => prisma.activitySession.deleteMany({ where: { id: { in: ids } } })),
    deleteInBatches(take => prisma.applicationActivity.findMany({ where: { startedAt: { lt: activityCutoff } }, take, select: { id: true } }), ids => prisma.applicationActivity.deleteMany({ where: { id: { in: ids } } })),
    deleteInBatches(take => prisma.browserActivity.findMany({ where: { startedAt: { lt: activityCutoff } }, take, select: { id: true } }), ids => prisma.browserActivity.deleteMany({ where: { id: { in: ids } } }))
  ]);
}

const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: "Too many attempts. Try again later." } });
const deviceEnrollmentLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { error: "Too many enrollment attempts. Try again later." } });
const screenshotUploadLimiter = rateLimit({ windowMs: 4 * 60_000, limit: 1, keyGenerator: req => req.deviceId ?? req.ip ?? "unknown-device", standardHeaders: true, legacyHeaders: false, message: { error: "Screenshot upload rate limit exceeded" } });
const refreshCookieOptions = { httpOnly: true, secure: config.NODE_ENV === "production", sameSite: "strict" as const, path: "/api/auth", maxAge: config.REFRESH_TOKEN_TTL_DAYS * 86_400_000 };
const accessCookieOptions = { httpOnly: true, secure: config.NODE_ENV === "production", sameSite: "strict" as const, path: "/", maxAge: 15 * 60_000 };
const hashToken = (value: string) => createHash("sha256").update(value).digest("hex");

app.get("/api/health", (_req, res) => res.json({ status: "ok", time: new Date().toISOString() }));
app.get("/api/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ready", database: "available" });
  } catch {
    res.status(503).json({ status: "not_ready", database: "unavailable" });
  }
});
app.post("/api/auth/login", authLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Invalid login details", issues: parsed.error.flatten() }); return; }
    const email = parsed.data.email.trim().toLowerCase();
    const matches = await prisma.user.findMany({ where: { email, active: true }, include: { organization: true }, take: 2 });
    if (matches.length !== 1 || !(await argon2.verify(matches[0]!.passwordHash, parsed.data.password))) { res.status(401).json({ error: "Email or password is incorrect" }); return; }
    const user = matches[0]!;
    const principal = { userId: user.id, organizationId: user.organizationId, role: user.role, departmentId: user.departmentId };
    const access = jwt.sign(principal, config.ACCESS_TOKEN_SECRET, { expiresIn: config.ACCESS_TOKEN_TTL as jwt.SignOptions["expiresIn"] });
    const refresh = randomBytes(48).toString("base64url");
    await prisma.$transaction([
      prisma.refreshToken.create({ data: { userId: user.id, tokenHash: hashToken(refresh), expiresAt: new Date(Date.now() + config.REFRESH_TOKEN_TTL_DAYS * 86_400_000) } }),
      prisma.auditLog.create({ data: { organizationId: user.organizationId, actorUserId: user.id, action: "auth.login" } })
    ]);
    const permissions = await effectivePermissions(user.organizationId, user.role);
    res.cookie("accessToken", access, accessCookieOptions).cookie("refreshToken", refresh, refreshCookieOptions).json({ user: { id: user.id, name: user.name, email: user.email, role: user.role, organization: user.organization.name, permissions } });
  } catch (error) { next(error); }
});

app.post("/api/auth/refresh", async (req, res, next) => {
  try {
    const token = req.cookies?.refreshToken;
    if (typeof token !== "string") { res.status(401).json({ error: "Refresh session required" }); return; }
    const row = await prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
    if (!row || row.revokedAt || row.expiresAt <= new Date() || !row.user.active) { res.clearCookie("refreshToken", { path: "/api/auth" }).status(401).json({ error: "Refresh session expired" }); return; }
    const rotated = randomBytes(48).toString("base64url");
    const access = jwt.sign({ userId: row.user.id, organizationId: row.user.organizationId, role: row.user.role, departmentId: row.user.departmentId }, config.ACCESS_TOKEN_SECRET, { expiresIn: config.ACCESS_TOKEN_TTL as jwt.SignOptions["expiresIn"] });
    const rotationTime = new Date();
    const claimed = await prisma.$transaction(tx => rotateRefreshToken(tx, row.id, row.user.id, hashToken(rotated), new Date(rotationTime.getTime() + config.REFRESH_TOKEN_TTL_DAYS * 86_400_000), rotationTime));
    if (!claimed) { res.clearCookie("refreshToken", { path: "/api/auth" }).status(401).json({ error: "Refresh session was already rotated" }); return; }
    res.cookie("accessToken", access, accessCookieOptions).cookie("refreshToken", rotated, refreshCookieOptions).status(204).end();
  } catch (error) { next(error); }
});

app.post("/api/auth/logout", async (req, res, next) => {
  try {
    const token = req.cookies?.refreshToken;
    if (typeof token === "string") await prisma.refreshToken.updateMany({ where: { tokenHash: hashToken(token), revokedAt: null }, data: { revokedAt: new Date() } });
    res.clearCookie("accessToken", { path: "/" }).clearCookie("refreshToken", { path: "/api/auth" }).status(204).end();
  } catch (error) { next(error); }
});

app.post("/api/admin/device-enrollments", requireAuth, requirePermission("DEVICE_ENROLL"), async (req, res, next) => {
  try {
    const parsed = createDeviceEnrollmentSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Invalid enrollment request", issues: parsed.error.flatten() }); return; }
    const organizationId = req.principal!.organizationId;
    const employeeId = parsed.data.employeeId;
    if (employeeId && !await prisma.employee.findFirst({ where: { id: employeeId, organizationId, status: "ACTIVE" }, select: { id: true } })) {
      res.status(400).json({ error: "Employee is not active in this organization" }); return;
    }
    const enrollmentToken = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + 15 * 60_000);
    const enrollment = await prisma.$transaction(async tx => {
      const created = await tx.deviceEnrollment.create({ data: { organizationId, createdById: req.principal!.userId, employeeId, deviceName: parsed.data.deviceName, tokenHash: hashToken(enrollmentToken), expiresAt } });
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: "device.enrollment.create", targetType: "device_enrollment", targetId: created.id, metadata: { expiresAt: expiresAt.toISOString() } } });
      return created;
    });
    res.status(201).json({ enrollmentId: enrollment.id, enrollmentToken, expiresAt: expiresAt.toISOString() });
  } catch (error) { next(error); }
});

app.get("/api/admin/device-enrollments/:enrollmentId", requireAuth, requirePermission("DEVICE_ENROLL"), async (req, res, next) => {
  try {
    const enrollmentId = z.string().cuid().safeParse(req.params.enrollmentId);
    if (!enrollmentId.success) { res.status(400).json({ error: "Invalid enrollment ID" }); return; }
    const enrollment = await prisma.deviceEnrollment.findFirst({ where: { id: enrollmentId.data, organizationId: req.principal!.organizationId }, select: { consumedAt: true, expiresAt: true } });
    if (!enrollment) { res.status(404).json({ error: "Enrollment not found in this organization" }); return; }
    res.json({ consumedAt: enrollment.consumedAt?.toISOString() ?? null, expiresAt: enrollment.expiresAt.toISOString() });
  } catch (error) { next(error); }
});

class EnrollmentConflict extends Error {}

app.post("/api/device/enroll", deviceEnrollmentLimiter, async (req, res, next) => {
  try {
    const parsed = deviceRegistrationSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Invalid device registration details", issues: parsed.error.flatten() }); return; }
    const { enrollmentToken, ...hardware } = parsed.data;
    const enrollment = await prisma.deviceEnrollment.findUnique({ where: { tokenHash: hashToken(enrollmentToken) }, include: { organization: { select: { name: true } } } });
    if (!enrollment || enrollment.consumedAt || enrollment.expiresAt <= new Date()) { res.status(401).json({ error: "Enrollment token is invalid, expired, or already used" }); return; }
    const deviceSecret = randomBytes(48).toString("base64url");
    const consumedAt = new Date();
    const device = await prisma.$transaction(async tx => {
      const claimed = await tx.deviceEnrollment.updateMany({ where: { id: enrollment.id, consumedAt: null, expiresAt: { gt: consumedAt } }, data: { consumedAt } });
      if (claimed.count !== 1) throw new EnrollmentConflict("Enrollment token was already claimed");
      const created = await tx.device.create({ data: {
        organizationId: enrollment.organizationId,
        employeeId: enrollment.employeeId,
        deviceKeyHash: hashDeviceSecret(deviceSecret),
        name: enrollment.deviceName ?? hardware.name,
        osName: hardware.osName,
        osVersion: hardware.osVersion,
        manufacturer: hardware.manufacturer,
        model: hardware.model,
        processor: hardware.processor,
        ramBytes: hardware.ramBytes === undefined ? undefined : BigInt(hardware.ramBytes),
        storageBytes: hardware.storageBytes === undefined ? undefined : BigInt(hardware.storageBytes),
        agentVersion: hardware.agentVersion,
        lastConnectedAt: consumedAt,
        presence: "ONLINE"
      } });
      await tx.deviceHeartbeat.create({ data: { deviceId: created.id, employeePresence: "ACTIVE", agentVersion: hardware.agentVersion } });
      await tx.auditLog.create({ data: { organizationId: enrollment.organizationId, action: "device.enroll", targetType: "device", targetId: created.id } });
      return created;
    });
    res.status(201).json({ deviceId: device.id, deviceSecret, organizationName: enrollment.organization.name, registeredAt: device.registeredAt.toISOString() });
  } catch (error) {
    if (error instanceof EnrollmentConflict) { res.status(409).json({ error: "Enrollment token was already used" }); return; }
    next(error);
  }
});

app.post("/api/device/heartbeat", requireDeviceAuth, async (req, res, next) => {
  try {
    const parsed = deviceHeartbeatSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Invalid heartbeat", issues: parsed.error.flatten() }); return; }
    const now = new Date();
    const sequence = BigInt(parsed.data.sequence);
    const accepted = await prisma.$transaction(async tx => {
      const updated = await tx.device.updateMany({
        where: { id: req.deviceId!, revokedAt: null, lastSequence: { lt: sequence } },
        data: { presence: "ONLINE", employeePresence: parsed.data.employeePresence, lastConnectedAt: now, agentVersion: parsed.data.agentVersion, lastSequence: sequence }
      });
      if (updated.count !== 1) return false;
      await tx.deviceHeartbeat.create({ data: { deviceId: req.deviceId!, employeePresence: parsed.data.employeePresence, agentVersion: parsed.data.agentVersion, receivedAt: now } });
      return true;
    });
    if (!accepted) { res.status(409).json({ error: "Heartbeat sequence was already received or device was revoked" }); return; }
    res.json({ accepted: true, sequence: parsed.data.sequence, receivedAt: now.toISOString() });
  } catch (error) { next(error); }
});

app.get("/api/device/commands/next", requireDeviceAuth, async (req, res, next) => {
  try {
    const deviceId = req.deviceId!;
    const now = new Date();
    const expired = await prisma.deviceCommand.findMany({ where: { deviceId, status: "PENDING", expiresAt: { lte: now } }, select: { id: true } });
    if (expired.length) await prisma.$transaction([
      prisma.deviceCommand.updateMany({ where: { id: { in: expired.map(item => item.id) } }, data: { status: "EXPIRED", completedAt: now, result: "Command expired before delivery" } }),
      prisma.notification.updateMany({ where: { deviceCommandId: { in: expired.map(item => item.id) }, status: "PENDING" }, data: { title: "Remote lock expired", body: "The device did not receive the command before it expired.", status: "ACKNOWLEDGED" } })
    ]);
    const command = await prisma.deviceCommand.findFirst({ where: { deviceId, status: "PENDING", expiresAt: { gt: now } }, orderBy: { requestedAt: "asc" }, select: { id: true, type: true, expiresAt: true } });
    res.json({ command });
  } catch (error) { next(error); }
});

app.post("/api/device/commands/:commandId/ack", requireDeviceAuth, async (req, res, next) => {
  try {
    const commandId = z.string().cuid().safeParse(req.params.commandId);
    const body = deviceCommandAcknowledgementSchema.safeParse(req.body);
    if (!commandId.success || !body.success) { res.status(400).json({ error: "Invalid command acknowledgement" }); return; }
    const now = new Date();
    const changed = await prisma.$transaction(async tx => {
      const command = await tx.deviceCommand.findFirst({ where: { id: commandId.data, deviceId: req.deviceId!, status: "PENDING", expiresAt: { gt: now } }, select: { id: true, organizationId: true } });
      if (!command) return 0;
      const result = await tx.deviceCommand.updateMany({ where: { id: commandId.data, deviceId: req.deviceId!, status: "PENDING", expiresAt: { gt: now } }, data: { status: body.data.status, result: body.data.result ?? null, completedAt: now } });
      if (result.count === 1) {
        await tx.auditLog.create({ data: { organizationId: command.organizationId, action: `device.command.${body.data.status.toLowerCase()}`, targetType: "device_command", targetId: command.id, metadata: { deviceId: req.deviceId!, result: body.data.result ?? null } } });
        await tx.notification.updateMany({ where: { deviceCommandId: command.id, status: "PENDING" }, data: { title: body.data.status === "ACKNOWLEDGED" ? "Remote lock confirmed" : "Remote lock failed", body: body.data.result ?? "The device returned no additional details.", status: "ACKNOWLEDGED" } });
      }
      return result.count;
    });
    if (changed !== 1) { res.status(409).json({ error: "Command is unavailable, expired, or already acknowledged" }); return; }
    res.status(204).end();
  } catch (error) { next(error); }
});

app.post("/api/device/activity-sessions", requireDeviceAuth, async (req, res, next) => {
  try {
    const parsed = activitySessionBatchSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Invalid activity session batch", issues: parsed.error.flatten() }); return; }
    const device = await prisma.device.findFirst({ where: { id: req.deviceId!, revokedAt: null }, select: { id: true, organizationId: true, employeeId: true } });
    if (!device) { res.status(401).json({ error: "Device credential is revoked" }); return; }
    const result = await prisma.activitySession.createMany({
      data: parsed.data.items.map(item => ({
        organizationId: device.organizationId,
        deviceId: device.id,
        employeeId: device.employeeId,
        eventKey: deviceEventKey(device.id, item.eventId),
        kind: item.kind,
        startedAt: new Date(item.startedAt),
        endedAt: new Date(item.endedAt)
      })),
      skipDuplicates: true
    });
    res.status(202).json({ accepted: result.count, duplicates: parsed.data.items.length - result.count, acceptedEventIds: parsed.data.items.map(item => item.eventId), receivedAt: new Date().toISOString() });
  } catch (error) { next(error); }
});

app.post("/api/device/policy-violations", requireDeviceAuth, async (req, res, next) => {
  try {
    const parsed = devicePolicyViolationBatchSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Invalid policy violation batch", issues: parsed.error.flatten() }); return; }
    const device = await prisma.device.findFirst({ where: { id: req.deviceId!, organizationId: req.deviceOrganizationId!, revokedAt: null }, select: { id: true, organizationId: true, appliedPolicy: { select: { id: true, name: true, active: true } } } });
    if (!device) { res.status(401).json({ error: "Device credential is revoked" }); return; }
    if (!device.appliedPolicy?.active) { res.status(409).json({ error: "No active policy is acknowledged by this device" }); return; }
    const result = await prisma.policyViolation.createMany({ data: parsed.data.items.map(item => ({
      organizationId: device.organizationId,
      deviceId: device.id,
      eventKey: deviceEventKey(device.id, item.eventId),
      policyName: device.appliedPolicy!.name,
      reason: item.reason,
      occurredAt: new Date(item.occurredAt)
    })), skipDuplicates: true });
    res.status(202).json({ accepted: result.count, duplicates: parsed.data.items.length - result.count });
  } catch (error) { next(error); }
});

app.get("/api/policy-violations", requireAuth, requirePermission("POLICY_MANAGE"), async (req, res, next) => {
  try {
    const limit = z.coerce.number().int().min(1).max(50).default(20).safeParse(req.query.limit);
    if (!limit.success) { res.status(400).json({ error: "Invalid limit" }); return; }
    const items = await prisma.policyViolation.findMany({ where: { organizationId: req.principal!.organizationId }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: limit.data, select: { id: true, policyName: true, reason: true, occurredAt: true, device: { select: { name: true } } } });
    res.json({ items });
  } catch (error) { next(error); }
});

app.get("/api/device-command-results", requireAuth, requirePermission("DEVICE_COMMAND"), async (req, res, next) => {
  try {
    const items = await prisma.deviceCommand.findMany({ where: { organizationId: req.principal!.organizationId }, orderBy: [{ requestedAt: "desc" }, { id: "desc" }], take: 10, select: { id: true, type: true, status: true, result: true, requestedAt: true, completedAt: true, device: { select: { name: true } } } });
    res.json({ items });
  } catch (error) { next(error); }
});

app.post("/api/device/browser-activity", requireDeviceAuth, async (req, res, next) => {
  try {
    const parsed = browserActivityBatchSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Invalid browser activity batch", issues: parsed.error.flatten() }); return; }
    const device = await prisma.device.findFirst({ where: { id: req.deviceId!, revokedAt: null }, select: { id: true, organizationId: true, employeeId: true } });
    if (!device) { res.status(401).json({ error: "Device credential is revoked" }); return; }
    const result = await prisma.browserActivity.createMany({
      data: parsed.data.items.map(item => ({
        organizationId: device.organizationId,
        deviceId: device.id,
        employeeId: device.employeeId,
        eventKey: deviceEventKey(device.id, item.eventId),
        browser: item.browser,
        domain: item.domain,
        startedAt: new Date(item.startedAt),
        endedAt: new Date(item.endedAt)
      })),
      skipDuplicates: true
    });
    res.status(202).json({ accepted: result.count, duplicates: parsed.data.items.length - result.count, acceptedEventIds: parsed.data.items.map(item => item.eventId), receivedAt: new Date().toISOString() });
  } catch (error) { next(error); }
});

app.post("/api/device/application-activity", requireDeviceAuth, async (req, res, next) => {
  try {
    const parsed = applicationActivityBatchSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Invalid application activity batch", issues: parsed.error.flatten() }); return; }
    const device = await prisma.device.findFirst({ where: { id: req.deviceId!, organizationId: req.deviceOrganizationId!, revokedAt: null }, select: { id: true, organizationId: true, employeeId: true } });
    if (!device) { res.status(401).json({ error: "Device credential is revoked" }); return; }
    const result = await prisma.applicationActivity.createMany({
      data: parsed.data.items.map(item => ({
        organizationId: device.organizationId,
        deviceId: device.id,
        employeeId: device.employeeId,
        eventKey: deviceEventKey(device.id, item.eventId),
        executableName: item.executableName,
        startedAt: new Date(item.startedAt),
        endedAt: new Date(item.endedAt)
      })),
      skipDuplicates: true
    });
    res.status(202).json({ accepted: result.count, duplicates: parsed.data.items.length - result.count, acceptedEventIds: parsed.data.items.map(item => item.eventId), receivedAt: new Date().toISOString() });
  } catch (error) { next(error); }
});

app.post("/api/device/screenshots", requireDeviceAuth, screenshotUploadLimiter, async (req, res, next) => {
  try {
    const parsed = deviceScreenshotSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Invalid screenshot upload", issues: parsed.error.flatten() }); return; }
    const imageData = Buffer.from(parsed.data.imageBase64, "base64");
    if (imageData.length < 4 || imageData.length > 1_000_000 || imageData[0] !== 0xff || imageData[1] !== 0xd8 || imageData.at(-2) !== 0xff || imageData.at(-1) !== 0xd9) {
      res.status(400).json({ error: "Screenshot must be a JPEG image up to 1 MB" }); return;
    }
    const device = await prisma.device.findFirst({ where: { id: req.deviceId!, revokedAt: null }, select: { id: true, organizationId: true, employeeId: true } });
    if (!device) { res.status(401).json({ error: "Device credential is revoked" }); return; }
    const exception = await prisma.policyException.findFirst({ where: { organizationId: device.organizationId, deviceId: device.id, expiresAt: { gt: new Date() } }, select: { id: true } });
    if (exception) { res.status(403).json({ error: "Screenshot capture is disabled during a device policy exception" }); return; }
    const policy = await prisma.device.findFirst({ where: { id: device.id, revokedAt: null }, select: { appliedPolicy: { select: { active: true, captureScreenshots: true } } } });
    if (policy?.appliedPolicy?.active !== true || policy.appliedPolicy.captureScreenshots !== true) { res.status(403).json({ error: "Screenshot capture is not enabled by the active device policy" }); return; }
    const storedCount = await prisma.screenshot.count({ where: { organizationId: device.organizationId } });
    const duplicate = await prisma.screenshot.findUnique({ where: { organizationId_eventKey: { organizationId: device.organizationId, eventKey: deviceEventKey(device.id, parsed.data.eventId) } }, select: { id: true } });
    if (!duplicate && storedCount >= config.SCREENSHOT_ORG_MAX_ITEMS) { res.status(429).json({ error: "Organization screenshot storage limit reached" }); return; }
    await prisma.screenshot.upsert({
      where: { organizationId_eventKey: { organizationId: device.organizationId, eventKey: deviceEventKey(device.id, parsed.data.eventId) } },
      create: { organizationId: device.organizationId, deviceId: device.id, employeeId: device.employeeId, eventKey: deviceEventKey(device.id, parsed.data.eventId), imageData, capturedAt: new Date(parsed.data.capturedAt) },
      update: {}
    });
    res.status(202).json({ received: true });
  } catch (error) { next(error); }
});

const screenshotAdminsOnly = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!req.principal || !["SUPER_ADMIN", "ORG_ADMIN", "IT_ADMIN"].includes(req.principal.role)) {
    res.status(403).json({ error: "Screenshot access is limited to organization and IT administrators" }); return;
  }
  next();
};

app.get("/api/screenshots", requireAuth, requirePermission("REPORT_READ"), screenshotAdminsOnly, async (req, res, next) => {
  try {
    const query = z.object({ limit: z.coerce.number().int().min(1).max(100).default(25), cursor: z.string().optional() }).safeParse(req.query);
    if (!query.success) { res.status(400).json({ error: "Invalid query", issues: query.error.flatten() }); return; }
    const rows = await prisma.screenshot.findMany({
      where: { organizationId: req.principal!.organizationId },
      orderBy: [{ capturedAt: "desc" }, { id: "desc" }], take: query.data.limit + 1,
      ...(query.data.cursor ? { cursor: { id: query.data.cursor }, skip: 1 } : {}),
      select: { id: true, capturedAt: true, device: { select: { name: true } }, employee: { select: { name: true } } }
    });
    const hasMore = rows.length > query.data.limit;
    const items = rows.slice(0, query.data.limit).map(row => ({ ...row, imageUrl: `/api/screenshots/${encodeURIComponent(row.id)}/image` }));
    res.json({ items, nextCursor: hasMore ? items.at(-1)?.id ?? null : null, retentionDays: config.SCREENSHOT_RETENTION_DAYS });
  } catch (error) { next(error); }
});

app.get("/api/screenshots/:screenshotId/image", requireAuth, requirePermission("REPORT_READ"), screenshotAdminsOnly, async (req, res, next) => {
  try {
    const row = await prisma.screenshot.findFirst({ where: { id: req.params.screenshotId, organizationId: req.principal!.organizationId }, select: { imageData: true } });
    if (!row) { res.status(404).json({ error: "Screenshot not found" }); return; }
    await prisma.auditLog.create({ data: { organizationId: req.principal!.organizationId, actorUserId: req.principal!.userId, action: "screenshot.view", targetType: "screenshot", targetId: req.params.screenshotId } });
    res.set({ "Content-Type": "image/jpeg", "Content-Disposition": "inline", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }).send(Buffer.from(row.imageData));
  } catch (error) { next(error); }
});

app.get("/api/browser-activity", requireAuth, requirePermission("BROWSER_ACTIVITY_READ"), async (req, res, next) => {
  try {
    const query = z.object({ search: z.string().trim().max(100).optional(), deviceId: z.string().cuid().optional(), employeeId: z.string().cuid().optional(), departmentId: z.string().cuid().optional(), limit: z.coerce.number().int().min(1).max(100).default(25), cursor: z.string().optional(), from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional() }).safeParse(req.query);
    if (!query.success) { res.status(400).json({ error: "Invalid query", issues: query.error.flatten() }); return; }
    const { search, deviceId, employeeId, departmentId: requestedDepartmentId, limit, cursor, from, to } = query.data;
    if (from && to && Date.parse(from) >= Date.parse(to)) { res.status(400).json({ error: "The from time must be earlier than the to time" }); return; }
    const managerDepartmentId = req.principal!.role === "DEPARTMENT_MANAGER" ? req.principal!.departmentId ?? "__no_department__" : undefined;
    const departmentId = managerDepartmentId ?? requestedDepartmentId;
    const rows = await prisma.browserActivity.findMany({
      where: {
        organizationId: req.principal!.organizationId,
        ...(search ? { domain: { contains: search.toLowerCase(), mode: "insensitive" } } : {}),
        ...(deviceId ? { deviceId } : {}),
        ...(employeeId || departmentId ? { employee: { is: { organizationId: req.principal!.organizationId, ...(employeeId ? { id: employeeId } : {}), ...(departmentId ? { departmentId } : {}) } } } : {}),
        ...(from || to ? { startedAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lt: new Date(to) } : {}) } } : {})
      },
      orderBy: [{ startedAt: "desc" }, { id: "desc" }], take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, domain: true, browser: true, startedAt: true, endedAt: true, employee: { select: { name: true, email: true } }, device: { select: { name: true } } }
    });
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit).map(row => ({ ...row, durationSeconds: Math.max(0, Math.round((row.endedAt.getTime() - row.startedAt.getTime()) / 1000)) }));
    res.json({ items, nextCursor: hasMore ? items.at(-1)?.id ?? null : null });
  } catch (error) { next(error); }
});

app.get("/api/application-activity", requireAuth, requirePermission("APPLICATION_ACTIVITY_READ"), async (req, res, next) => {
  try {
    const query = applicationActivityQuerySchema.safeParse(req.query);
    if (!query.success) { res.status(400).json({ error: "Invalid query", issues: query.error.flatten() }); return; }
    const result = await readApplicationActivityPage(prisma, req.principal!, query.data, new Date(), config.DEVICE_OFFLINE_TIMEOUT_SECONDS);
    if (!result) { res.status(404).json({ error: "Device not found" }); return; }
    res.json(result);
  } catch (error) { next(error); }
});

app.get("/api/devices", requireAuth, requirePermission("DEVICE_READ"), async (req, res, next) => {
  try {
    const query = z.object({ search: z.string().trim().max(100).optional(), limit: z.coerce.number().int().min(1).max(100).default(25), cursor: z.string().optional() }).safeParse(req.query);
    if (!query.success) { res.status(400).json({ error: "Invalid query", issues: query.error.flatten() }); return; }
    const { search, limit, cursor } = query.data;
    const rows = await prisma.device.findMany({
      where: { organizationId: req.principal!.organizationId, ...(search ? { name: { contains: search, mode: "insensitive" } } : {}) },
      orderBy: [{ name: "asc" }, { id: "asc" }], take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, name: true, employeeId: true, employee: { select: { name: true, email: true, employeeNumber: true, externalId: true, department: { select: { name: true } } } }, osName: true, osVersion: true, manufacturer: true, model: true, agentVersion: true, presence: true, employeePresence: true, lastConnectedAt: true, registeredAt: true, revokedAt: true, appliedPolicyVersion: true }
    });
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    const now = Date.now();
    const presenceItems = items.map(item => ({ ...item, presence: heartbeatIsFresh(item.presence, item.lastConnectedAt, new Date(now), config.DEVICE_OFFLINE_TIMEOUT_SECONDS) ? "ONLINE" : "OFFLINE" }));
    res.json({ items: presenceItems, nextCursor: hasMore ? items.at(-1)?.id ?? null : null });
  } catch (error) { next(error); }
});

app.patch("/api/admin/devices/:deviceId/assignment", requireAuth, requirePermission("DEVICE_ENROLL"), async (req, res, next) => {
  try {
    const deviceId = z.string().cuid().safeParse(req.params.deviceId);
    const body = z.object({ employeeId: z.string().cuid().nullable() }).strict().safeParse(req.body);
    if (!deviceId.success || !body.success) { res.status(400).json({ error: "A valid device and employee assignment are required" }); return; }
    const organizationId = req.principal!.organizationId;
    if (body.data.employeeId && !await prisma.employee.findFirst({ where: { id: body.data.employeeId, organizationId, status: "ACTIVE" }, select: { id: true } })) {
      res.status(400).json({ error: "Employee is not active in this organization" }); return;
    }
    const updated = await prisma.$transaction(async tx => {
      const result = await tx.device.updateMany({ where: organizationWhere(organizationId, { id: deviceId.data, revokedAt: null }), data: { employeeId: body.data.employeeId, appliedPolicyId: null, appliedPolicyVersion: null } });
      if (result.count !== 1) return false;
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: "device.assignment.update", targetType: "device", targetId: deviceId.data, metadata: { employeeId: body.data.employeeId } } });
      return true;
    });
    if (!updated) { res.status(404).json({ error: "Active device not found in this organization" }); return; }
    res.status(204).end();
  } catch (error) { next(error); }
});

app.post("/api/admin/devices/:deviceId/revoke", requireAuth, requirePermission("DEVICE_REVOKE"), async (req, res, next) => {
  try {
    const deviceId = z.string().cuid().safeParse(req.params.deviceId);
    if (!deviceId.success) { res.status(400).json({ error: "Invalid device ID" }); return; }
    const organizationId = req.principal!.organizationId;
    const revokedAt = new Date();
    const result = await prisma.$transaction(async tx => {
      const changed = await tx.device.updateMany({ where: { id: deviceId.data, organizationId, revokedAt: null }, data: { revokedAt, presence: "OFFLINE" } });
      if (changed.count !== 1) return false;
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: "device.revoke", targetType: "device", targetId: deviceId.data } });
      return true;
    });
    if (!result) { res.status(404).json({ error: "Active device not found in this organization" }); return; }
    res.status(204).end();
  } catch (error) { next(error); }
});

app.post("/api/admin/devices/:deviceId/commands/lock", requireAuth, requirePermission("DEVICE_COMMAND"), async (req, res, next) => {
  try {
    const deviceId = z.string().cuid().safeParse(req.params.deviceId);
    const body = z.object({ reason: z.string().trim().min(3).max(200) }).strict().safeParse(req.body);
    if (!deviceId.success || !body.success) { res.status(400).json({ error: "A valid device ID and reason are required" }); return; }
    const organizationId = req.principal!.organizationId;
    const now = new Date();
    const command = await prisma.$transaction(async tx => {
      const device = await tx.device.findFirst({ where: { id: deviceId.data, organizationId, revokedAt: null }, select: { id: true, name: true } });
      if (!device) return null;
      const existing = await tx.deviceCommand.findFirst({ where: { deviceId: device.id, status: "PENDING", expiresAt: { gt: now } }, select: { id: true } });
      if (existing) return { pendingCommandId: existing.id };
      const created = await tx.deviceCommand.create({ data: { organizationId, deviceId: device.id, requestedById: req.principal!.userId, type: "LOCK_WORKSTATION", expiresAt: new Date(now.getTime() + 2 * 60_000) } });
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: "device.command.lock.request", targetType: "device", targetId: device.id, metadata: { commandId: created.id, reason: body.data.reason, expiresAt: created.expiresAt.toISOString() } } });
      await tx.notification.create({ data: { organizationId, deviceCommandId: created.id, title: "Remote lock requested", body: `${device.name}: ${body.data.reason}` } });
      return created;
    });
    if (!command) { res.status(404).json({ error: "Active device not found in this organization" }); return; }
    if ("pendingCommandId" in command) { res.status(409).json({ error: "A workstation lock request is already pending for this device" }); return; }
    res.status(202).json({ commandId: command.id, status: command.status, expiresAt: command.expiresAt.toISOString() });
  } catch (error) { next(error); }
});

const policySelect = { id: true, name: true, scope: true, departmentId: true, employeeId: true, deviceId: true, idleThresholdSeconds: true, warningSeconds: true, autoLock: true, captureScreenshots: true, screenshotIntervalSeconds: true, websiteAllowlist: true, websiteBlocklist: true, applicationAllowlist: true, applicationBlocklist: true, workingHours: true, active: true, version: true, createdAt: true, updatedAt: true } as const;
app.get("/api/admin/policies", requireAuth, requirePermission("POLICY_MANAGE"), async (req, res, next) => {
  try {
    const organizationId = req.principal!.organizationId;
    const policies = await prisma.monitoringPolicy.findMany({ where: { organizationId }, orderBy: [{ scope: "asc" }, { name: "asc" }], select: { ...policySelect, department: { select: { name: true } }, employee: { select: { name: true, email: true } }, device: { select: { name: true } } } });
    res.json({ items: policies });
  } catch (error) { next(error); }
});

app.post("/api/admin/policies", requireAuth, requirePermission("POLICY_MANAGE"), async (req, res, next) => {
  try {
    const parsed = createPolicySchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Invalid device policy", issues: parsed.error.flatten() }); return; }
    const organizationId = req.principal!.organizationId;
    const input = parsed.data;
    const targetValid = input.scope === "ORGANIZATION" ? true : input.scope === "DEPARTMENT"
      ? Boolean(await prisma.department.findFirst({ where: { id: input.departmentId, organizationId }, select: { id: true } }))
      : input.scope === "EMPLOYEE" ? Boolean(await prisma.employee.findFirst({ where: { id: input.employeeId, organizationId, status: "ACTIVE" }, select: { id: true } }))
      : Boolean(await prisma.device.findFirst({ where: { id: input.deviceId, organizationId, revokedAt: null }, select: { id: true } }));
    if (!targetValid) { res.status(400).json({ error: "Policy target must be active and belong to this organization" }); return; }
    const snapshot = { ...input };
    const policy = await prisma.$transaction(async tx => {
      const created = await tx.monitoringPolicy.create({ data: { ...input, organizationId, workingHours: input.workingHours ?? undefined } });
      await tx.policyVersion.create({ data: { policyId: created.id, version: 1, snapshot: JSON.parse(JSON.stringify(snapshot)) } });
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: "policy.create", targetType: "policy", targetId: created.id, metadata: { scope: input.scope, version: 1 } } });
      return created;
    });
    res.status(201).json({ policy });
  } catch (error) { next(error); }
});

app.patch("/api/admin/policies/:policyId", requireAuth, requirePermission("POLICY_MANAGE"), async (req, res, next) => {
  try {
    const id = z.string().cuid().safeParse(req.params.policyId);
    const parsed = updatePolicySchema.safeParse(req.body);
    if (!id.success || !parsed.success) { res.status(400).json({ error: "Invalid policy update", ...(parsed.success ? {} : { issues: parsed.error.flatten() }) }); return; }
    const organizationId = req.principal!.organizationId;
    const current = await prisma.monitoringPolicy.findFirst({ where: { id: id.data, organizationId } });
    if (!current) { res.status(404).json({ error: "Policy not found in this organization" }); return; }
    const candidate = createPolicySchema.safeParse({ name: current.name, scope: current.scope, ...(current.departmentId ? { departmentId: current.departmentId } : {}), ...(current.employeeId ? { employeeId: current.employeeId } : {}), ...(current.deviceId ? { deviceId: current.deviceId } : {}), active: current.active, idleThresholdSeconds: current.idleThresholdSeconds, warningSeconds: current.warningSeconds, autoLock: current.autoLock, captureScreenshots: current.captureScreenshots, screenshotIntervalSeconds: current.screenshotIntervalSeconds, websiteAllowlist: current.websiteAllowlist, websiteBlocklist: current.websiteBlocklist, applicationAllowlist: current.applicationAllowlist, applicationBlocklist: current.applicationBlocklist, workingHours: current.workingHours ?? null, ...parsed.data });
    if (!candidate.success) { res.status(400).json({ error: "Policy settings conflict", issues: candidate.error.flatten() }); return; }
    const version = current.version + 1;
    const { name: _name, scope: _scope, departmentId: _departmentId, employeeId: _employeeId, deviceId: _deviceId, ...settings } = candidate.data;
    const snapshot = candidate.data;
    const policy = await prisma.$transaction(async tx => {
      const updated = await tx.monitoringPolicy.update({ where: { id: current.id }, data: { ...settings, workingHours: settings.workingHours ?? Prisma.DbNull, version } });
      await tx.policyVersion.create({ data: { policyId: current.id, version, snapshot: JSON.parse(JSON.stringify(snapshot)) } });
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: "policy.update", targetType: "policy", targetId: current.id, metadata: { version } } });
      return updated;
    });
    res.json({ policy });
  } catch (error) { next(error); }
});

app.get("/api/admin/policies/:policyId/versions", requireAuth, requirePermission("POLICY_MANAGE"), async (req, res, next) => {
  try {
    const id = z.string().cuid().safeParse(req.params.policyId);
    if (!id.success) { res.status(400).json({ error: "Invalid policy ID" }); return; }
    const policy = await prisma.monitoringPolicy.findFirst({ where: { id: id.data, organizationId: req.principal!.organizationId }, select: { id: true } });
    if (!policy) { res.status(404).json({ error: "Policy not found in this organization" }); return; }
    const items = await prisma.policyVersion.findMany({ where: { policyId: policy.id }, orderBy: { version: "desc" }, select: { version: true, snapshot: true, createdAt: true } });
    res.json({ items });
  } catch (error) { next(error); }
});

app.post("/api/admin/policies/:policyId/rollback/:version", requireAuth, requirePermission("POLICY_MANAGE"), async (req, res, next) => {
  try {
    const id = z.string().cuid().safeParse(req.params.policyId);
    const versionParam = z.coerce.number().int().positive().safeParse(req.params.version);
    if (!id.success || !versionParam.success) { res.status(400).json({ error: "Invalid policy or version" }); return; }
    const organizationId = req.principal!.organizationId;
    const policy = await prisma.monitoringPolicy.findFirst({ where: { id: id.data, organizationId } });
    const revision = policy && await prisma.policyVersion.findUnique({ where: { policyId_version: { policyId: policy.id, version: versionParam.data } } });
    if (!policy || !revision) { res.status(404).json({ error: "Policy version not found in this organization" }); return; }
    const snapshot = revision.snapshot as Record<string, unknown>;
    const parsed = createPolicySchema.safeParse(snapshot);
    if (!parsed.success) { res.status(409).json({ error: "Stored policy revision is invalid and cannot be restored" }); return; }
    const nextVersion = policy.version + 1;
    const { name: _name, scope: _scope, departmentId: _departmentId, employeeId: _employeeId, deviceId: _deviceId, ...settings } = parsed.data;
    const updated = await prisma.$transaction(async tx => {
      const saved = await tx.monitoringPolicy.update({ where: { id: policy.id }, data: { ...settings, workingHours: settings.workingHours ?? Prisma.DbNull, version: nextVersion } });
      await tx.policyVersion.create({ data: { policyId: policy.id, version: nextVersion, snapshot: JSON.parse(JSON.stringify(parsed.data)) } });
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: "policy.rollback", targetType: "policy", targetId: policy.id, metadata: { fromVersion: versionParam.data, version: nextVersion } } });
      return saved;
    });
    res.json({ policy: updated });
  } catch (error) { next(error); }
});

app.post("/api/admin/devices/:deviceId/policy-exceptions", requireAuth, requirePermission("POLICY_MANAGE"), async (req, res, next) => {
  try {
    const id = z.string().cuid().safeParse(req.params.deviceId);
    const parsed = createPolicyExceptionSchema.safeParse(req.body);
    if (!id.success || !parsed.success) { res.status(400).json({ error: "Invalid policy exception", ...(parsed.success ? {} : { issues: parsed.error.flatten() }) }); return; }
    const expiresAt = new Date(parsed.data.expiresAt);
    const now = new Date();
    if (expiresAt <= now || expiresAt.getTime() > now.getTime() + 7 * 86_400_000) { res.status(400).json({ error: "Exception expiry must be within the next seven days" }); return; }
    const organizationId = req.principal!.organizationId;
    const device = await prisma.device.findFirst({ where: { id: id.data, organizationId, revokedAt: null }, select: { id: true } });
    if (!device) { res.status(404).json({ error: "Active device not found in this organization" }); return; }
    const exception = await prisma.$transaction(async tx => {
      const created = await tx.policyException.create({ data: { organizationId, deviceId: device.id, reason: parsed.data.reason, expiresAt, createdById: req.principal!.userId } });
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: "policy.exception.create", targetType: "policy_exception", targetId: created.id, metadata: { deviceId: device.id, expiresAt: expiresAt.toISOString(), reason: parsed.data.reason } } });
      return created;
    });
    res.status(201).json({ exception });
  } catch (error) { next(error); }
});

app.get("/api/device/policy", requireDeviceAuth, async (req, res, next) => {
  try {
    const now = new Date();
    const device = await prisma.device.findFirst({ where: { id: req.deviceId!, revokedAt: null }, include: { employee: { select: { id: true, departmentId: true } } } });
    if (!device) { res.status(401).json({ error: "Device credential is revoked" }); return; }
    const exception = await prisma.policyException.findFirst({ where: { organizationId: device.organizationId, deviceId: device.id, expiresAt: { gt: now } }, orderBy: { expiresAt: "desc" }, select: { reason: true, expiresAt: true } });
    if (exception) { res.json({ policy: null, exception: { reason: exception.reason, expiresAt: exception.expiresAt.toISOString() } }); return; }
    const policies = await prisma.monitoringPolicy.findMany({ where: { organizationId: device.organizationId, active: true, OR: [
      { scope: "DEVICE", deviceId: device.id },
      ...(device.employeeId ? [{ scope: "EMPLOYEE" as const, employeeId: device.employeeId }] : []),
      ...(device.employee?.departmentId ? [{ scope: "DEPARTMENT" as const, departmentId: device.employee.departmentId }] : []),
      { scope: "ORGANIZATION" }
    ] }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], select: policySelect });
    const policy = resolveEffectivePolicy(policies);
    if (!policy) { res.json({ policy: null, exception: null }); return; }
    res.json({ policy: { ...policy, workingHours: policy.workingHours }, exception: null });
  } catch (error) { next(error); }
});

app.post("/api/device/policy/ack", requireDeviceAuth, async (req, res, next) => {
  try {
    const parsed = z.object({ policyId: z.string().cuid().nullable(), version: z.number().int().nonnegative() }).strict().safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Invalid policy acknowledgement" }); return; }
    const device = await prisma.device.findFirst({ where: { id: req.deviceId!, organizationId: req.deviceOrganizationId!, revokedAt: null }, include: { employee: { select: { departmentId: true } } } });
    if (!device) { res.status(401).json({ error: "Device credential is revoked" }); return; }
    if (parsed.data.policyId === null && parsed.data.version !== 0) { res.status(400).json({ error: "A cleared policy must use version zero" }); return; }
    if (parsed.data.policyId !== null) {
      const policies = await prisma.monitoringPolicy.findMany({ where: { organizationId: device.organizationId, active: true, OR: [
        { scope: "DEVICE", deviceId: device.id },
        ...(device.employeeId ? [{ scope: "EMPLOYEE" as const, employeeId: device.employeeId }] : []),
        ...(device.employee?.departmentId ? [{ scope: "DEPARTMENT" as const, departmentId: device.employee.departmentId }] : []),
        { scope: "ORGANIZATION" }
      ] }, select: { id: true, version: true, scope: true, updatedAt: true } });
      const effectivePolicy = resolveEffectivePolicy(policies);
      if (effectivePolicy?.id !== parsed.data.policyId || effectivePolicy?.version !== parsed.data.version) { res.status(409).json({ error: "Policy version is not the effective policy for this device" }); return; }
    }
    await prisma.device.update({ where: { id: device.id }, data: { appliedPolicyId: parsed.data.policyId, appliedPolicyVersion: parsed.data.policyId ? parsed.data.version : null } });
    res.status(204).end();
  } catch (error) { next(error); }
});

app.get("/api/auth/me", requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findFirst({ where: { id: req.principal!.userId, organizationId: req.principal!.organizationId, active: true }, select: { id: true, name: true, email: true, role: true, organization: { select: { name: true } } } });
    if (!user) { res.status(401).json({ error: "Session is no longer valid" }); return; }
    res.json({ user: { ...user, organization: user.organization.name, permissions: await effectivePermissions(req.principal!.organizationId, user.role) } });
  } catch (error) { next(error); }
});

app.get("/api/dashboard/summary", requireAuth, requirePermission("DASHBOARD_READ"), async (req, res, next) => {
  try {
    const organizationId = req.principal!.organizationId;
    const now = new Date();
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const weekStart = new Date(today.getTime() - 6 * 86_400_000);
    const [devices, sessions, violations, alerts, auditRows, totalEmployees] = await Promise.all([
      prisma.device.findMany({ where: { organizationId, revokedAt: null }, select: { presence: true, employeePresence: true, employeeId: true, lastConnectedAt: true } }),
      prisma.activitySession.findMany({ where: { organizationId, startedAt: { lt: now }, OR: [{ endedAt: null }, { endedAt: { gt: weekStart } }] }, include: { employee: { select: { department: { select: { name: true } } } } } }),
      prisma.policyViolation.count({ where: { organizationId, occurredAt: { gte: new Date(now.getTime() - 86_400_000) } } }),
      prisma.notification.count({ where: { organizationId, status: "PENDING" } }),
      prisma.auditLog.findMany({ where: { organizationId }, orderBy: { occurredAt: "desc" }, take: 8, select: { id: true, action: true, targetType: true, occurredAt: true } }),
      prisma.employee.count({ where: { organizationId, status: "ACTIVE", ...(req.principal!.role === "DEPARTMENT_MANAGER" ? { departmentId: req.principal!.departmentId ?? "__no_department__" } : {}) } })
    ]);
    const assignedEmployees = new Map<string, Set<string>>();
    for (const device of devices) if (device.employeeId) {
      const set = assignedEmployees.get(device.employeePresence) ?? new Set<string>();
      set.add(device.employeeId);
      assignedEmployees.set(device.employeePresence, set);
    }
    const byDay = new Map<string, { activeMinutes: number; idleMinutes: number }>();
    const byDepartment = new Map<string, number>();
    const activeTodayByEmployee = new Map<string, number>();
    const intervalGroups = new Map<string, { date: string; employeeId: string | null; department: string | null; active: TimeRange[]; idle: TimeRange[] }>();
    for (let offset = 0; offset < 7; offset++) byDay.set(new Date(weekStart.getTime() + offset * 86_400_000).toISOString().slice(0, 10), { activeMinutes: 0, idleMinutes: 0 });
    for (const session of sessions) {
      const start = session.startedAt.getTime();
      const end = Math.min(session.endedAt?.getTime() ?? now.getTime(), now.getTime());
      if (end <= start) continue;
      const dayCursor = new Date(Math.max(start, weekStart.getTime()));
      dayCursor.setUTCHours(0, 0, 0, 0);
      while (dayCursor.getTime() < end) {
        const dayEnd = dayCursor.getTime() + 86_400_000;
        const sliceStart = Math.max(start, dayCursor.getTime());
        const sliceEnd = Math.min(end, dayEnd);
        const key = dayCursor.toISOString().slice(0, 10);
        if (sliceEnd > sliceStart) {
          const ownerId = session.employeeId ?? `device:${session.deviceId}`;
          const groupKey = `${ownerId}:${key}`;
          const group = intervalGroups.get(groupKey) ?? { date: key, employeeId: session.employeeId, department: session.employee?.department?.name ?? null, active: [], idle: [] };
          group[session.kind === "ACTIVE" ? "active" : "idle"].push({ start: sliceStart, end: sliceEnd });
          intervalGroups.set(groupKey, group);
        }
        dayCursor.setTime(dayEnd);
      }
    }
    for (const group of intervalGroups.values()) {
      const activeMs = unionDuration(group.active);
      const idleMs = Math.max(0, unionDuration(group.idle) - overlapDuration(group.active, group.idle));
      const activeMinutes = activeMs / 60_000;
      const idleMinutes = idleMs / 60_000;
      const day = byDay.get(group.date);
      if (day) { day.activeMinutes += activeMinutes; day.idleMinutes += idleMinutes; }
      if (group.date === today.toISOString().slice(0, 10) && group.employeeId && activeMinutes > 0) activeTodayByEmployee.set(group.employeeId, (activeTodayByEmployee.get(group.employeeId) ?? 0) + activeMinutes);
      if (group.date === today.toISOString().slice(0, 10) && group.department && activeMinutes > 0) byDepartment.set(group.department, (byDepartment.get(group.department) ?? 0) + activeMinutes);
    }
    const activeValues = [...activeTodayByEmployee.values()];
    const averageActiveMinutes = activeValues.length ? activeValues.reduce((a, b) => a + b, 0) / activeValues.length : 0;
    const heartbeatFresh = (device: typeof devices[number]) => heartbeatIsFresh(device.presence, device.lastConnectedAt, now, config.DEVICE_OFFLINE_TIMEOUT_SECONDS);
    res.json({ devices: { total: devices.length, online: devices.filter(heartbeatFresh).length, offline: devices.filter(device => !heartbeatFresh(device)).length, locked: devices.filter(d => d.employeePresence === "LOCKED").length }, employees: { total: totalEmployees, active: assignedEmployees.get("ACTIVE")?.size ?? 0, idle: assignedEmployees.get("IDLE")?.size ?? 0 }, policyViolations: violations, pendingAlerts: alerts, averageActiveMinutes, activityByDay: [...byDay].map(([date, value]) => ({ date, ...value })), departmentActivity: [...byDepartment].map(([department, activeMinutes]) => ({ department, activeMinutes })), recentEvents: auditRows.map(row => ({ id: row.id, type: row.action, label: `${row.action}${row.targetType ? ` · ${row.targetType}` : ""}`, occurredAt: row.occurredAt.toISOString(), severity: "info" as const })) });
  } catch (error) { next(error); }
});

app.get("/api/audit-logs", requireAuth, requirePermission("AUDIT_LOG_READ"), async (req, res, next) => {
  try {
    const query = z.object({ search: z.string().trim().max(120).optional(), from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional(), limit: z.coerce.number().int().min(1).max(100).default(50), cursor: z.string().optional() }).safeParse(req.query);
    if (!query.success) { res.status(400).json({ error: "Invalid audit query", issues: query.error.flatten() }); return; }
    const { search, from, to, limit, cursor } = query.data;
    if (from && to && Date.parse(from) >= Date.parse(to)) { res.status(400).json({ error: "The from time must be earlier than the to time" }); return; }
    const rows = await prisma.auditLog.findMany({
      where: {
        organizationId: req.principal!.organizationId,
        ...(search ? { OR: [
          { action: { contains: search, mode: "insensitive" } },
          { targetType: { contains: search, mode: "insensitive" } },
          { targetId: { contains: search, mode: "insensitive" } },
          { actor: { is: { name: { contains: search, mode: "insensitive" } } } },
          { actor: { is: { email: { contains: search, mode: "insensitive" } } } }
        ] } : {}),
        ...(from || to ? { occurredAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lt: new Date(to) } : {}) } } : {})
      },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, action: true, targetType: true, targetId: true, metadata: true, occurredAt: true, actor: { select: { name: true, email: true } } }
    });
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    res.json({ items, nextCursor: hasMore ? items.at(-1)?.id ?? null : null });
  } catch (error) { next(error); }
});

app.get("/api/notifications", requireAuth, requirePermission("DASHBOARD_READ"), async (req, res, next) => {
  try {
    const query = z.object({ status: z.enum(["PENDING", "ACKNOWLEDGED", "DISMISSED"]).optional(), limit: z.coerce.number().int().min(1).max(100).default(50), cursor: z.string().optional() }).safeParse(req.query);
    if (!query.success) { res.status(400).json({ error: "Invalid notification query", issues: query.error.flatten() }); return; }
    const { status, limit, cursor } = query.data;
    const rows = await prisma.notification.findMany({ where: { organizationId: req.principal!.organizationId, ...(status ? { status } : {}) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), select: { id: true, title: true, body: true, status: true, createdAt: true } });
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    res.json({ items, nextCursor: hasMore ? items.at(-1)?.id ?? null : null });
  } catch (error) { next(error); }
});

app.patch("/api/notifications/:notificationId", requireAuth, requirePermission("DASHBOARD_READ"), async (req, res, next) => {
  try {
    const id = z.string().cuid().safeParse(req.params.notificationId);
    const body = z.object({ status: z.enum(["ACKNOWLEDGED", "DISMISSED"]) }).strict().safeParse(req.body);
    if (!id.success || !body.success) { res.status(400).json({ error: "Invalid notification update" }); return; }
    const organizationId = req.principal!.organizationId;
    const updated = await prisma.$transaction(async tx => {
      const result = await tx.notification.updateMany({ where: { id: id.data, organizationId, status: "PENDING" }, data: { status: body.data.status } });
      if (result.count !== 1) return false;
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: `notification.${body.data.status.toLowerCase()}`, targetType: "notification", targetId: id.data } });
      return true;
    });
    if (!updated) { res.status(404).json({ error: "Pending notification not found in this organization" }); return; }
    res.status(204).end();
  } catch (error) { next(error); }
});

app.get("/api/reports/activity", requireAuth, requirePermission("REPORT_READ"), async (req, res, next) => {
  try {
    const query = z.object({ from: z.string().datetime({ offset: true }), to: z.string().datetime({ offset: true }), search: z.string().trim().max(120).optional(), departmentId: z.string().cuid().optional(), employeeId: z.string().cuid().optional(), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(10).max(100).default(25) }).safeParse(req.query);
    if (!query.success) { res.status(400).json({ error: "Invalid report query", issues: query.error.flatten() }); return; }
    const { from, to, search, departmentId, employeeId, page, limit } = query.data;
    const fromAt = new Date(from);
    const toAt = new Date(to);
    const fromMs = fromAt.getTime();
    const toMs = toAt.getTime();
    if (fromMs >= toMs || toMs - fromMs > 31 * 86_400_000) { res.status(400).json({ error: "Choose a valid report range of 31 days or less" }); return; }
    const principal = req.principal!;
    if (principal.role === "DEPARTMENT_MANAGER" && departmentId && departmentId !== principal.departmentId) { res.status(403).json({ error: "Department managers can only report on their assigned department" }); return; }
    const managerDepartment = principal.role === "DEPARTMENT_MANAGER" ? principal.departmentId ?? "__no_department__" : undefined;
    const sessions = await prisma.activitySession.findMany({
      where: {
        organizationId: principal.organizationId,
        ...(employeeId ? { employeeId } : {}),
        ...(departmentId ? { employee: { is: { departmentId } } } : {}),
        ...(managerDepartment ? { employee: { is: { departmentId: managerDepartment } } } : {}),
        startedAt: { lt: toAt },
        OR: [{ endedAt: null }, { endedAt: { gt: fromAt } }]
      },
      take: 10_001,
      select: { employeeId: true, deviceId: true, kind: true, startedAt: true, endedAt: true, employee: { select: { name: true, email: true, department: { select: { name: true } } } }, device: { select: { name: true } } }
    });
    if (sessions.length > 10_000) { res.status(413).json({ error: "This report contains too many activity intervals. Narrow the time range or select an employee." }); return; }
    type ReportBucket = { date: string; employeeId: string | null; name: string; email: string | null; department: string | null; device: string | null; active: TimeRange[]; idle: TimeRange[] };
    const buckets = new Map<string, ReportBucket>();
    for (const session of sessions) {
      let cursorMs = Math.max(session.startedAt.getTime(), fromMs);
      const endMs = Math.min(session.endedAt?.getTime() ?? Date.now(), toMs);
      if (endMs <= cursorMs) continue;
      const ownerKey = session.employeeId ?? `device:${session.deviceId}`;
      while (cursorMs < endMs) {
        const day = new Date(cursorMs);
        day.setUTCHours(0, 0, 0, 0);
        const dayEnd = Math.min(day.getTime() + 86_400_000, endMs);
        const date = day.toISOString().slice(0, 10);
        const key = `${date}:${ownerKey}`;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = { date, employeeId: session.employeeId, name: session.employee?.name ?? session.device.name, email: session.employee?.email ?? null, department: session.employee?.department?.name ?? null, device: session.employeeId ? null : session.device.name, active: [], idle: [] };
          buckets.set(key, bucket);
        }
        (session.kind === "ACTIVE" ? bucket.active : bucket.idle).push({ start: cursorMs, end: dayEnd });
        cursorMs = dayEnd;
      }
    }
    const rows = [...buckets.values()].map(bucket => ({ date: bucket.date, employeeId: bucket.employeeId, name: bucket.name, email: bucket.email, department: bucket.department, device: bucket.device, activeSeconds: Math.round(unionDuration(bucket.active) / 1000), idleSeconds: Math.max(0, Math.round((unionDuration(bucket.idle) - overlapDuration(bucket.active, bucket.idle)) / 1000)) }))
      .filter(row => !search || [row.name, row.email, row.department, row.device].some(value => value?.toLowerCase().includes(search.toLowerCase())))
      .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
    const start = (page - 1) * limit;
    res.json({ items: rows.slice(start, start + limit), page, limit, total: rows.length, totalPages: Math.ceil(rows.length / limit) });
  } catch (error) { next(error); }
});

app.get("/api/employees", requireAuth, requirePermission("EMPLOYEE_READ"), async (req, res, next) => {
  try {
    const query = z.object({ search: z.string().trim().max(100).optional(), limit: z.coerce.number().int().min(1).max(100).default(25), cursor: z.string().optional() }).safeParse(req.query);
    if (!query.success) { res.status(400).json({ error: "Invalid query", issues: query.error.flatten() }); return; }
    const { search, limit, cursor } = query.data;
    const rows = await prisma.employee.findMany({ where: { organizationId: req.principal!.organizationId, ...(req.principal!.role === "DEPARTMENT_MANAGER" ? { departmentId: req.principal!.departmentId ?? "__no_department__" } : {}), ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { email: { contains: search, mode: "insensitive" } }] } : {}) }, orderBy: [{ name: "asc" }, { id: "asc" }], take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), include: { department: { select: { id: true, name: true } }, devices: { where: { revokedAt: null }, select: { id: true, name: true, presence: true, employeePresence: true } } } });
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    res.json({ items: page, nextCursor: hasMore ? page.at(-1)?.id ?? null : null });
  } catch (error) { next(error); }
});

app.post("/api/employees", requireAuth, requirePermission("EMPLOYEE_WRITE"), async (req, res, next) => {
  try {
    const parsed = createEmployeeSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Invalid employee details", issues: parsed.error.flatten() }); return; }
    const input = parsed.data;
    const organizationId = req.principal!.organizationId;
    if (!await prisma.department.findFirst({ where: { organizationId }, select: { id: true } })) {
      res.status(400).json({ error: "Add a department before creating an employee" }); return;
    }
    if (input.departmentId) {
      const department = await prisma.department.findFirst({ where: { id: input.departmentId, organizationId }, select: { id: true } });
      if (!department) { res.status(400).json({ error: "Department is not part of this organization" }); return; }
    }
    if (input.managerId) {
      const manager = await prisma.employee.findFirst({ where: { id: input.managerId, organizationId, status: "ACTIVE" }, select: { id: true } });
      if (!manager) { res.status(400).json({ error: "Manager is not an active employee in this organization" }); return; }
    }
    const normalizedEmail = input.email.toLowerCase();
    const duplicate = await prisma.employee.findFirst({ where: { organizationId, OR: [{ email: { equals: normalizedEmail, mode: "insensitive" } }, ...(input.externalId ? [{ externalId: input.externalId }] : [])] }, select: { id: true } });
    if (duplicate) { res.status(409).json({ error: "An employee with this email or external ID already exists" }); return; }
    const employee = await prisma.$transaction(async tx => {
      const created = await tx.employee.create({ data: { ...input, email: normalizedEmail, organizationId }, include: { department: { select: { name: true } } } });
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: "employee.create", targetType: "employee", targetId: created.id } });
      return created;
    });
    res.status(201).json(employee);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") { res.status(409).json({ error: "An employee with this email or external ID already exists" }); return; }
    next(error);
  }
});

app.patch("/api/employees/:employeeId", requireAuth, requirePermission("EMPLOYEE_WRITE"), async (req, res, next) => {
  try {
    const employeeId = z.string().cuid().safeParse(req.params.employeeId);
    const parsed = updateEmployeeSchema.safeParse(req.body);
    if (!employeeId.success || !parsed.success) { res.status(400).json({ error: "Invalid employee update", issues: parsed.success ? undefined : parsed.error.flatten() }); return; }
    const organizationId = req.principal!.organizationId;
    const current = await prisma.employee.findFirst({ where: { id: employeeId.data, organizationId }, select: { id: true } });
    if (!current) { res.status(404).json({ error: "Employee not found in this organization" }); return; }
    const input = parsed.data;
    if (input.departmentId === null) { res.status(400).json({ error: "Every employee must have a department" }); return; }
    if (input.departmentId) {
      const department = await prisma.department.findFirst({ where: { id: input.departmentId, organizationId }, select: { id: true } });
      if (!department) { res.status(400).json({ error: "Department is not part of this organization" }); return; }
    }
    if (input.managerId) {
      if (input.managerId === employeeId.data || !await prisma.employee.findFirst({ where: { id: input.managerId, organizationId, status: "ACTIVE" }, select: { id: true } })) {
        res.status(400).json({ error: "Manager must be a different active employee in this organization" }); return;
      }
    }
    const normalizedEmail = input.email?.toLowerCase();
    if (normalizedEmail || input.externalId) {
      const duplicate = await prisma.employee.findFirst({ where: { organizationId, id: { not: employeeId.data }, OR: [
        ...(normalizedEmail ? [{ email: { equals: normalizedEmail, mode: "insensitive" as const } }] : []),
        ...(input.externalId ? [{ externalId: input.externalId }] : [])
      ] }, select: { id: true } });
      if (duplicate) { res.status(409).json({ error: "Another employee already uses this email or external ID" }); return; }
    }
    const employee = await prisma.$transaction(async tx => {
      const updated = await tx.employee.update({ where: { id: employeeId.data }, data: { ...input, ...(normalizedEmail ? { email: normalizedEmail } : {}) }, include: { department: { select: { id: true, name: true } } } });
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: input.status === "INACTIVE" ? "employee.deactivate" : "employee.update", targetType: "employee", targetId: employeeId.data } });
      return updated;
    });
    res.json(employee);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") { res.status(409).json({ error: "Another employee already uses this email or external ID" }); return; }
    next(error);
  }
});

app.get("/api/departments", requireAuth, requirePermission("DEPARTMENT_READ"), async (req, res, next) => {
  try {
    const departments = await prisma.department.findMany({ where: { organizationId: req.principal!.organizationId, ...(req.principal!.role === "DEPARTMENT_MANAGER" ? { id: req.principal!.departmentId ?? "__no_department__" } : {}) }, orderBy: { name: "asc" }, select: { id: true, name: true, _count: { select: { employees: true } } } });
    res.json({ items: departments });
  } catch (error) { next(error); }
});

app.post("/api/departments", requireAuth, requirePermission("DEPARTMENT_WRITE"), async (req, res, next) => {
  try {
    const parsed = createDepartmentSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Invalid department name", issues: parsed.error.flatten() }); return; }
    const organizationId = req.principal!.organizationId;
    const duplicate = await prisma.department.findFirst({ where: { organizationId, name: { equals: parsed.data.name, mode: "insensitive" } }, select: { id: true } });
    if (duplicate) { res.status(409).json({ error: "A department with this name already exists" }); return; }
    const department = await prisma.$transaction(async tx => {
      const created = await tx.department.create({ data: { organizationId, name: parsed.data.name } });
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: "department.create", targetType: "department", targetId: created.id } });
      return created;
    });
    res.status(201).json(department);
  } catch (error) { next(error); }
});

app.patch("/api/departments/:departmentId", requireAuth, requirePermission("DEPARTMENT_WRITE"), async (req, res, next) => {
  try {
    const departmentId = z.string().cuid().safeParse(req.params.departmentId);
    const parsed = updateDepartmentSchema.safeParse(req.body);
    if (!departmentId.success || !parsed.success) { res.status(400).json({ error: "Invalid department update", issues: parsed.success ? undefined : parsed.error.flatten() }); return; }
    const organizationId = req.principal!.organizationId;
    const duplicate = await prisma.department.findFirst({ where: { organizationId, id: { not: departmentId.data }, name: { equals: parsed.data.name, mode: "insensitive" } }, select: { id: true } });
    if (duplicate) { res.status(409).json({ error: "A department with this name already exists" }); return; }
    const changed = await prisma.$transaction(async tx => {
      const updated = await tx.department.updateMany({ where: { id: departmentId.data, organizationId }, data: { name: parsed.data.name } });
      if (updated.count !== 1) return false;
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: "department.update", targetType: "department", targetId: departmentId.data } });
      return true;
    });
    if (!changed) { res.status(404).json({ error: "Department not found in this organization" }); return; }
    res.json({ id: departmentId.data, name: parsed.data.name });
  } catch (error) { next(error); }
});

app.delete("/api/departments/:departmentId", requireAuth, requirePermission("DEPARTMENT_WRITE"), async (req, res, next) => {
  try {
    const departmentId = z.string().cuid().safeParse(req.params.departmentId);
    if (!departmentId.success) { res.status(400).json({ error: "Invalid department ID" }); return; }
    const organizationId = req.principal!.organizationId;
    const assignedEmployees = await prisma.employee.count({ where: { organizationId, departmentId: departmentId.data } });
    if (assignedEmployees > 0) { res.status(409).json({ error: "Move employees to another department before deleting this one" }); return; }
    const deleted = await prisma.$transaction(async tx => {
      const result = await tx.department.deleteMany({ where: { id: departmentId.data, organizationId } });
      if (result.count !== 1) return false;
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: "department.delete", targetType: "department", targetId: departmentId.data } });
      return true;
    });
    if (!deleted) { res.status(404).json({ error: "Department not found in this organization" }); return; }
    res.status(204).end();
  } catch (error) { next(error); }
});

const configurableRoles = ["IT_ADMIN", "HR_ADMIN", "DEPARTMENT_MANAGER", "EMPLOYEE"] as const;

app.get("/api/admin/role-permissions", requireAuth, requirePermission("ROLE_PERMISSION_MANAGE"), async (req, res, next) => {
  try {
    const organizationId = req.principal!.organizationId;
    const overrides = await prisma.rolePermission.findMany({ where: { organizationId, role: { in: [...configurableRoles] } } });
    const items = configurableRoles.map(role => {
      const roleOverrides = new Map(overrides.filter(row => row.role === role).map(row => [row.permission, row.allowed]));
      const availablePermissions = permissionsAvailableTo(role);
      const permissions = availablePermissions.filter(permission => roleOverrides.get(permission) ?? DEFAULT_ROLE_PERMISSIONS[role].has(permission));
      return { role, permissions, availablePermissions };
    });
    res.json({ items });
  } catch (error) { next(error); }
});

app.put("/api/admin/role-permissions/:role", requireAuth, requirePermission("ROLE_PERMISSION_MANAGE"), async (req, res, next) => {
  try {
    const roleParam = z.enum(configurableRoles).safeParse(req.params.role);
    const parsed = updateRolePermissionsSchema.safeParse(req.body);
    if (!roleParam.success || !parsed.success) { res.status(400).json({ error: "Invalid role permissions", issues: parsed.success ? undefined : parsed.error.flatten() }); return; }
    if (parsed.data.permissions.includes("ROLE_PERMISSION_MANAGE")) { res.status(400).json({ error: "Role permission management can only be assigned to organization administrators" }); return; }
    const available = new Set(permissionsAvailableTo(roleParam.data));
    if (parsed.data.permissions.some(permission => !available.has(permission))) { res.status(400).json({ error: "This role can only receive permissions compatible with its organization or department scope" }); return; }
    const organizationId = req.principal!.organizationId;
    const allowedPermissions = new Set(parsed.data.permissions);
    await prisma.$transaction(async tx => {
      await Promise.all(CONFIGURABLE_PERMISSIONS.map(permission => tx.rolePermission.upsert({
        where: { organizationId_role_permission: { organizationId, role: roleParam.data, permission } },
        update: { allowed: allowedPermissions.has(permission) },
        create: { organizationId, role: roleParam.data, permission, allowed: allowedPermissions.has(permission) }
      })));
      await tx.auditLog.create({ data: { organizationId, actorUserId: req.principal!.userId, action: "role.permissions.update", targetType: "role", targetId: roleParam.data, metadata: { permissions: parsed.data.permissions } } });
    });
    res.json({ role: roleParam.data, permissions: [...allowedPermissions] });
  } catch (error) { next(error); }
});

const openApi = {
  openapi: "3.0.3",
  info: { title: "Luvetha Endpoint Management API", version: "0.1.0" },
  servers: [{ url: "/" }],
  paths: {
    "/api/health": {
      get: { summary: "API liveness check", responses: { "200": { description: "Process is running" } } }
    },
    "/api/ready": {
      get: { summary: "Database readiness check", responses: { "200": { description: "Ready" }, "503": { description: "Database unavailable" } } }
    },
    "/api/auth/login": {
      post: { summary: "Create an administrator session", responses: { "200": { description: "Authenticated" }, "401": { description: "Invalid credentials" } } }
    },
    "/api/auth/refresh": {
      post: { summary: "Rotate a refresh session", responses: { "204": { description: "Session rotated" }, "401": { description: "Session invalid" } } }
    },
    "/api/auth/logout": {
      post: { summary: "Revoke the current session", responses: { "204": { description: "Session revoked" } } }
    },
    "/api/auth/me": {
      get: { summary: "Read current administrator", security: [{ bearerAuth: [] }], responses: { "200": { description: "Current principal" } } }
    },
    "/api/dashboard/summary": {
      get: { summary: "Tenant dashboard aggregates", security: [{ bearerAuth: [] }], responses: { "200": { description: "Persisted organization aggregates" } } }
    },
    "/api/audit-logs": {
      get: { summary: "Search tenant-scoped administrator audit events", security: [{ bearerAuth: [] }], responses: { "200": { description: "Audit page" }, "403": { description: "Insufficient permissions" } } }
    },
    "/api/notifications": {
      get: { summary: "List tenant notifications by status", security: [{ bearerAuth: [] }], responses: { "200": { description: "Notification page" }, "403": { description: "Insufficient permissions" } } }
    },
    "/api/notifications/{notificationId}": {
      patch: { summary: "Acknowledge or dismiss a pending notification", security: [{ bearerAuth: [] }], parameters: [{ in: "path", name: "notificationId", required: true, schema: { type: "string" } }], responses: { "204": { description: "Updated and audited" }, "404": { description: "Pending notification not found" } } }
    },
    "/api/reports/activity": {
      get: { summary: "Read daily active and idle time aggregates", security: [{ bearerAuth: [] }], parameters: [{ in: "query", name: "from", required: true, schema: { type: "string", format: "date-time" } }, { in: "query", name: "to", required: true, schema: { type: "string", format: "date-time" } }, { in: "query", name: "departmentId", schema: { type: "string" } }, { in: "query", name: "employeeId", schema: { type: "string" } }, { in: "query", name: "search", schema: { type: "string", maxLength: 120 } }, { in: "query", name: "page", schema: { type: "integer", minimum: 1 } }, { in: "query", name: "limit", schema: { type: "integer", minimum: 10, maximum: 100 } }], responses: { "200": { description: "Daily activity report page" }, "400": { description: "Invalid or overlong date range" }, "403": { description: "Insufficient permission or department scope" }, "413": { description: "Too many source intervals; narrow the range" } } }
    },
    "/api/employees": {
      get: { summary: "List organization employees", security: [{ bearerAuth: [] }], parameters: [{ in: "query", name: "search", schema: { type: "string", maxLength: 100 } }, { in: "query", name: "limit", schema: { type: "integer", minimum: 1, maximum: 100 } }, { in: "query", name: "cursor", schema: { type: "string" } }], responses: { "200": { description: "Employee page" } } },
      post: { summary: "Create an employee in an existing department", security: [{ bearerAuth: [] }], responses: { "201": { description: "Created" }, "400": { description: "Department is required or invalid" }, "403": { description: "Insufficient permissions" }, "409": { description: "Email or external ID already exists" } } }
    },
    "/api/employees/{employeeId}": {
      patch: { summary: "Update an organization employee or deactivate the record", security: [{ bearerAuth: [] }], parameters: [{ in: "path", name: "employeeId", required: true, schema: { type: "string" } }], responses: { "200": { description: "Updated employee" }, "400": { description: "Invalid employee data or cross-organization reference" }, "404": { description: "Employee not found in tenant" }, "409": { description: "Email or external ID already exists" } } }
    },
    "/api/devices": {
      get: { summary: "List tenant devices without credential material", security: [{ bearerAuth: [] }], responses: { "200": { description: "Device page" }, "403": { description: "Insufficient permissions" } } }
    },
    "/api/browser-activity": {
      get: { summary: "List tenant-scoped browser domain activity without full URLs", security: [{ bearerAuth: [] }], responses: { "200": { description: "Browser activity page" }, "403": { description: "Insufficient permissions" } } }
    },
    "/api/departments": {
      get: { summary: "List organization departments", security: [{ bearerAuth: [] }], responses: { "200": { description: "Department list" } } },
      post: { summary: "Create a department", security: [{ bearerAuth: [] }], responses: { "201": { description: "Created" }, "403": { description: "Insufficient permissions" } } }
    },
    "/api/departments/{departmentId}": {
      patch: { summary: "Rename a department within the current organization", security: [{ bearerAuth: [] }], parameters: [{ in: "path", name: "departmentId", required: true, schema: { type: "string" } }], responses: { "200": { description: "Department renamed" }, "404": { description: "Department not found in tenant" }, "409": { description: "Department name already exists" } } },
      delete: { summary: "Delete an organization department with no assigned employees", security: [{ bearerAuth: [] }], parameters: [{ in: "path", name: "departmentId", required: true, schema: { type: "string" } }], responses: { "204": { description: "Department deleted" }, "404": { description: "Department not found in tenant" }, "409": { description: "Move assigned employees before deleting" } } }
    },
    "/api/admin/device-enrollments": {
      post: { summary: "Issue a short-lived device enrollment token", security: [{ bearerAuth: [] }], responses: { "201": { description: "Single-use token returned once" }, "403": { description: "Insufficient permissions" } } }
    },
    "/api/admin/device-enrollments/{enrollmentId}": {
      get: { summary: "Check whether an organization enrollment token was consumed", security: [{ bearerAuth: [] }], parameters: [{ in: "path", name: "enrollmentId", required: true, schema: { type: "string" } }], responses: { "200": { description: "Enrollment expiry and consumption status, without token material" }, "403": { description: "Insufficient permissions" }, "404": { description: "Enrollment not found in tenant" } } }
    },
    "/api/admin/role-permissions": {
      get: { summary: "Read configurable tenant role permissions", security: [{ bearerAuth: [] }], responses: { "200": { description: "Effective role permissions" }, "403": { description: "Insufficient permissions" } } }
    },
    "/api/admin/role-permissions/{role}": {
      put: { summary: "Replace permissions for a configurable tenant role", security: [{ bearerAuth: [] }], parameters: [{ in: "path", name: "role", required: true, schema: { type: "string", enum: configurableRoles } }], responses: { "200": { description: "Permissions updated" }, "400": { description: "Invalid or unsafe permission set" }, "403": { description: "Insufficient permissions" } } }
    },
    "/api/device/enroll": {
      post: { summary: "Register a device with a one-time enrollment token", responses: { "201": { description: "Device credential returned once" }, "401": { description: "Token invalid, expired, or used" } } }
    },
    "/api/device/heartbeat": {
      post: { summary: "Submit a replay-resistant device heartbeat", security: [{ deviceAuth: [] }], responses: { "200": { description: "Heartbeat accepted" }, "409": { description: "Sequence replayed" } } }
    },
    "/api/device/commands/next": {
      get: { summary: "Fetch one unexpired typed command for this device", security: [{ deviceAuth: [] }], responses: { "200": { description: "Pending device command or null" } } }
    },
    "/api/device/commands/{commandId}/ack": {
      post: { summary: "Acknowledge a typed device command", security: [{ deviceAuth: [] }], parameters: [{ in: "path", name: "commandId", required: true, schema: { type: "string" } }], responses: { "204": { description: "Acknowledged" }, "409": { description: "Command expired or unavailable" } } }
    },
    "/api/device/activity-sessions": {
      post: { summary: "Ingest deduplicated active/idle activity intervals", security: [{ deviceAuth: [] }], responses: { "202": { description: "Batch accepted" }, "400": { description: "Invalid or oversized session interval" } } }
    },
    "/api/device/browser-activity": {
      post: { summary: "Ingest only browser domain and usage intervals", security: [{ deviceAuth: [] }], responses: { "202": { description: "Batch accepted" }, "400": { description: "Invalid metadata or full URL supplied" } } }
    },
    "/api/device/application-activity": {
      post: { summary: "Ingest foreground executable names and usage intervals", security: [{ deviceAuth: [] }], responses: { "202": { description: "Batch accepted" }, "400": { description: "Invalid executable name or interval" } } }
    },
    "/api/application-activity": {
      get: {
        summary: "List tenant-scoped foreground application intervals, optionally for one device",
        security: [{ bearerAuth: [] }],
        parameters: [
          { in: "query", name: "deviceId", schema: { type: "string" }, description: "Device CUID. Inaccessible devices return the same 404 as missing devices." },
          { in: "query", name: "search", schema: { type: "string", maxLength: 160 } },
          { in: "query", name: "from", schema: { type: "string", format: "date-time" } },
          { in: "query", name: "to", schema: { type: "string", format: "date-time" } },
          { in: "query", name: "cursor", schema: { type: "string" } },
          { in: "query", name: "limit", schema: { type: "integer", minimum: 1, maximum: 100, default: 25 } }
        ],
        responses: {
          "200": { description: "items and nextCursor. With deviceId, includes device { id, name, revokedAt, lastConnectedAt, presence, lastApplicationReceivedAt }. Receipt time is independent of search/date filters; heartbeat presence does not prove application uploads. Managers are limited to their current department's devices and activity employees." },
          "400": { description: "Invalid device/cursor ID, filters, or date range" },
          "403": { description: "Insufficient permissions" },
          "404": { description: "Device missing or outside permitted organization/department scope" }
        }
      }
    },
    "/api/admin/devices/{deviceId}/revoke": {
      post: { summary: "Revoke an enrolled device credential", security: [{ bearerAuth: [] }], parameters: [{ in: "path", name: "deviceId", required: true, schema: { type: "string" } }], responses: { "204": { description: "Device revoked" }, "404": { description: "Device not found in tenant" } } }
    },
    "/api/admin/devices/{deviceId}/commands/lock": {
      post: { summary: "Request a reasoned, expiring workstation lock", security: [{ bearerAuth: [] }], parameters: [{ in: "path", name: "deviceId", required: true, schema: { type: "string" } }], responses: { "202": { description: "Command queued for up to two minutes" }, "403": { description: "Insufficient permissions" }, "404": { description: "Active device not found in tenant" } } }
    },
    "/api/admin/policies": {
      get: { summary: "List tenant device policy assignments", security: [{ bearerAuth: [] }], responses: { "200": { description: "Policy assignments and current versions" }, "403": { description: "Insufficient permissions" } } },
      post: { summary: "Create a scoped device policy", security: [{ bearerAuth: [] }], responses: { "201": { description: "Created and versioned policy" }, "400": { description: "Invalid policy or cross-tenant target" } } }
    },
    "/api/admin/policies/{policyId}": {
      patch: { summary: "Update a device policy and create a revision", security: [{ bearerAuth: [] }], parameters: [{ in: "path", name: "policyId", required: true, schema: { type: "string" } }], responses: { "200": { description: "Policy updated" }, "404": { description: "Policy not found in tenant" } } }
    },
    "/api/admin/policies/{policyId}/versions": {
      get: { summary: "List tenant-scoped policy revision snapshots", security: [{ bearerAuth: [] }], parameters: [{ in: "path", name: "policyId", required: true, schema: { type: "string" } }], responses: { "200": { description: "Policy versions" }, "404": { description: "Policy not found in tenant" } } }
    },
    "/api/admin/policies/{policyId}/rollback/{version}": {
      post: { summary: "Restore a stored policy revision as a new version", security: [{ bearerAuth: [] }], parameters: [{ in: "path", name: "policyId", required: true, schema: { type: "string" } }, { in: "path", name: "version", required: true, schema: { type: "integer", minimum: 1 } }], responses: { "200": { description: "Revision restored as a new current version" }, "404": { description: "Policy revision not found in tenant" } } }
    },
    "/api/admin/devices/{deviceId}/policy-exceptions": {
      post: { summary: "Create a reasoned temporary policy exception for one device", security: [{ bearerAuth: [] }], parameters: [{ in: "path", name: "deviceId", required: true, schema: { type: "string" } }], responses: { "201": { description: "Exception created and audited" }, "400": { description: "Expiry must be within seven days" } } }
    },
    "/api/device/policy": {
      get: { summary: "Fetch the most specific active device policy", security: [{ deviceAuth: [] }], responses: { "200": { description: "Policy configuration or active exception" }, "401": { description: "Device credential revoked" } } }
    },
    "/api/device/policy/ack": {
      post: { summary: "Acknowledge the applied policy version", security: [{ deviceAuth: [] }], responses: { "204": { description: "Policy version recorded" }, "409": { description: "Policy version is not active for this device" } } }
    }
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      deviceAuth: { type: "apiKey", in: "header", name: "Authorization", description: "Device <enrolled secret>" }
    }
  }
};app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(openApi));
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("request failed", error instanceof Error ? error.name : "unknown error");
  res.status(500).json({ error: "Internal server error" });
});

const server = app.listen(config.API_PORT, () => console.info(`API listening on ${config.API_PORT}`));
const screenshotRetentionSweep = setInterval(() => { void pruneExpiredRecords().catch(() => console.error("Retention cleanup failed")); }, 6 * 60 * 60_000);
screenshotRetentionSweep.unref();
async function shutdown() { server.close(); await prisma.$disconnect(); }
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

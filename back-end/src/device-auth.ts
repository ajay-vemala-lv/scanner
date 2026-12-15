import { createHash } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { prisma } from "./db.js";

declare global {
  namespace Express {
    interface Request { deviceId?: string; deviceOrganizationId?: string }
  }
}

const hashDeviceSecret = (secret: string) => createHash("sha256").update(secret).digest("hex");

export async function requireDeviceAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.header("authorization");
  const secret = header?.startsWith("Device ") ? header.slice("Device ".length) : "";
  if (secret.length < 40 || secret.length > 100) { res.status(401).json({ error: "Device authentication required" }); return; }
  try {
    const device = await prisma.device.findUnique({ where: { deviceKeyHash: hashDeviceSecret(secret) }, select: { id: true, organizationId: true, revokedAt: true } });
    if (!device || device.revokedAt) { res.status(401).json({ error: "Device credential is invalid or revoked" }); return; }
    req.deviceId = device.id;
    req.deviceOrganizationId = device.organizationId;
    next();
  } catch (error) { next(error); }
}

export { hashDeviceSecret };

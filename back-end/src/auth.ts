import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "./config.js";

export type Principal = { userId: string; organizationId: string; role: string; departmentId: string | null };
declare global { namespace Express { interface Request { principal?: Principal } } }

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.header("authorization");
  const bearer = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  const token = bearer ?? req.cookies?.accessToken;
  if (!token) { res.status(401).json({ error: "Authentication required" }); return; }
  try {
    const payload = jwt.verify(token, config.ACCESS_TOKEN_SECRET) as jwt.JwtPayload & Principal;
    if (typeof payload.userId !== "string" || typeof payload.organizationId !== "string" || typeof payload.role !== "string") throw new Error("Invalid claims");
    req.principal = { userId: payload.userId, organizationId: payload.organizationId, role: payload.role, departmentId: payload.departmentId ?? null };
    next();
  } catch { res.status(401).json({ error: "Invalid or expired session" }); }
}

export function requireRoles(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.principal) { res.status(401).json({ error: "Authentication required" }); return; }
    if (!roles.includes(req.principal.role)) { res.status(403).json({ error: "Insufficient permissions" }); return; }
    next();
  };
}

import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_ORIGIN: z.string().url().default("http://localhost:5173"),
  DATABASE_URL: z.string().min(1),
  ACCESS_TOKEN_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL: z.string().default("15m"),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(14),
  DEVICE_OFFLINE_TIMEOUT_SECONDS: z.coerce.number().int().min(60).max(3600).default(120),
  SCREENSHOT_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  SCREENSHOT_ORG_MAX_ITEMS: z.coerce.number().int().min(1).max(100_000).default(5000),
  ACTIVITY_RETENTION_DAYS: z.coerce.number().int().min(30).max(3650).default(180)
});

export const config = envSchema.parse(process.env);

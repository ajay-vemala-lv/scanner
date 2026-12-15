import "dotenv/config";
import argon2 from "argon2";
import { z } from "zod";
import { prisma } from "../src/db.js";

const inputSchema = z.object({
  PROVISION_ORGANIZATION: z.string().trim().min(2).max(160),
  PROVISION_ADMIN_NAME: z.string().trim().min(2).max(120),
  PROVISION_ADMIN_EMAIL: z.string().email().max(254),
  PROVISION_ADMIN_PASSWORD: z.string().min(14).max(256)
});

try {
  const input = inputSchema.parse(process.env);
  const email = input.PROVISION_ADMIN_EMAIL.toLowerCase();
  const existing = await prisma.user.findFirst({ where: { email } });
  if (existing) throw new Error("An account with this email already exists; provisioning made no changes.");
  const passwordHash = await argon2.hash(input.PROVISION_ADMIN_PASSWORD, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 });
  await prisma.$transaction(async tx => {
    const organization = await tx.organization.create({ data: { name: input.PROVISION_ORGANIZATION, timezone: process.env.ORGANIZATION_TIMEZONE ?? "UTC" } });
    await tx.user.create({ data: { organizationId: organization.id, email, name: input.PROVISION_ADMIN_NAME, passwordHash, role: "ORG_ADMIN" } });
  });
  console.info(`Provisioned the first organization administrator for ${email}. Remove the PROVISION_ADMIN_PASSWORD environment variable now.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Administrator provisioning failed");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}

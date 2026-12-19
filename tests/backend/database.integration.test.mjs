import "dotenv/config";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { rotateRefreshToken } from "../../back-end/dist/refresh-token.js";

test("isolated PostgreSQL integration: tenant keys, policy defaults, and refresh rotation", async () => {
  const testUrl = process.env.TEST_DATABASE_URL;
  assert.ok(testUrl, "Set TEST_DATABASE_URL to a separate migrated test database.");
  const target = new URL(testUrl);
  const configured = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
  assert.match(target.pathname, /_test_/i, "Refusing to run outside an explicitly named test database.");
  assert.notEqual(target.pathname, configured?.pathname, "Refusing to use the configured application database.");

  const prisma = new PrismaClient({ datasources: { db: { url: testUrl } } });
  const suffix = randomUUID();
  const createdOrganizations = [];
  try {
    const databases = await prisma.$queryRaw`SELECT current_database() AS name`;
    assert.equal(databases[0].name, target.pathname.slice(1));

    const orgA = await prisma.organization.create({ data: { name: `Synthetic Test A ${suffix}` } });
    const orgB = await prisma.organization.create({ data: { name: `Synthetic Test B ${suffix}` } });
    createdOrganizations.push(orgA.id, orgB.id);
    const deviceA = await prisma.device.create({ data: { organizationId: orgA.id, deviceKeyHash: `test-${suffix}-a`, name: "SYNTHETIC-DEVICE-A" } });
    await prisma.device.create({ data: { organizationId: orgB.id, deviceKeyHash: `test-${suffix}-b`, name: "SYNTHETIC-DEVICE-B" } });

    const policy = await prisma.monitoringPolicy.create({ data: { organizationId: orgA.id, name: "Synthetic policy" } });
    assert.equal(policy.idleThresholdSeconds, 300);
    assert.equal(policy.warningSeconds, 30);
    assert.equal(policy.captureScreenshots, false);
    assert.equal(policy.screenshotIntervalSeconds, 600);

    const violationKey = `${deviceA.id}:synthetic-violation`;
    const violation = { organizationId: orgA.id, deviceId: deviceA.id, eventKey: violationKey, policyName: policy.name, reason: "Synthetic restricted application event" };
    assert.equal((await prisma.policyViolation.createMany({ data: [violation], skipDuplicates: true })).count, 1);
    assert.equal((await prisma.policyViolation.createMany({ data: [violation], skipDuplicates: true })).count, 0);

    const eventKey = `${deviceA.id}:synthetic-event`;
    const first = await prisma.applicationActivity.createMany({ data: [{ organizationId: orgA.id, deviceId: deviceA.id, eventKey, executableName: "demo.exe", startedAt: new Date(), endedAt: new Date() }], skipDuplicates: true });
    const retry = await prisma.applicationActivity.createMany({ data: [{ organizationId: orgA.id, deviceId: deviceA.id, eventKey, executableName: "demo.exe", startedAt: new Date(), endedAt: new Date() }], skipDuplicates: true });
    assert.equal(first.count, 1);
    assert.equal(retry.count, 0);
    assert.equal(await prisma.applicationActivity.count({ where: { organizationId: orgB.id, eventKey } }), 0);

    const user = await prisma.user.create({ data: { organizationId: orgA.id, email: `synthetic-${suffix}@example.invalid`, name: "Synthetic Admin", passwordHash: "test-only-hash", role: "ORG_ADMIN" } });
    const refresh = await prisma.refreshToken.create({ data: { userId: user.id, tokenHash: `refresh-${suffix}`, expiresAt: new Date(Date.now() + 60_000) } });
    const rotationTime = new Date();
    const rotations = await Promise.all(["next-a", "next-b"].map(hash => prisma.$transaction(tx => rotateRefreshToken(tx, refresh.id, user.id, `${hash}-${suffix}`, new Date(Date.now() + 120_000), rotationTime))));
    assert.deepEqual(rotations.sort(), [false, true]);
    assert.equal(await prisma.refreshToken.count({ where: { userId: user.id, revokedAt: null } }), 1);

    const command = await prisma.deviceCommand.create({ data: { organizationId: orgA.id, deviceId: deviceA.id, type: "LOCK_WORKSTATION", expiresAt: new Date(Date.now() + 60_000) } });
    const ack = await prisma.deviceCommand.updateMany({ where: { id: command.id, deviceId: deviceA.id, status: "PENDING" }, data: { status: "ACKNOWLEDGED", completedAt: new Date(), result: "Synthetic confirmation" } });
    const duplicateAck = await prisma.deviceCommand.updateMany({ where: { id: command.id, deviceId: deviceA.id, status: "PENDING" }, data: { status: "ACKNOWLEDGED", completedAt: new Date() } });
    assert.equal(ack.count, 1);
    assert.equal(duplicateAck.count, 0);
  } finally {
    if (createdOrganizations.length) await prisma.organization.deleteMany({ where: { id: { in: createdOrganizations } } });
    await prisma.$disconnect();
  }
});

ALTER TYPE "PermissionName" ADD VALUE 'POLICY_MANAGE';

CREATE TYPE "PolicyScope" AS ENUM ('ORGANIZATION', 'DEPARTMENT', 'EMPLOYEE', 'DEVICE');

DROP INDEX "MonitoringPolicy_organizationId_name_key";

ALTER TABLE "MonitoringPolicy"
  ADD COLUMN "scope" "PolicyScope" NOT NULL DEFAULT 'ORGANIZATION',
  ADD COLUMN "departmentId" TEXT,
  ADD COLUMN "employeeId" TEXT,
  ADD COLUMN "deviceId" TEXT,
  ADD COLUMN "websiteAllowlist" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "websiteBlocklist" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "applicationAllowlist" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "applicationBlocklist" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "workingHours" JSONB,
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "Device" ADD COLUMN "appliedPolicyId" TEXT;

ALTER TABLE "MonitoringPolicy"
  ADD CONSTRAINT "MonitoringPolicy_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MonitoringPolicy_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MonitoringPolicy_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Device" ADD CONSTRAINT "Device_appliedPolicyId_fkey" FOREIGN KEY ("appliedPolicyId") REFERENCES "MonitoringPolicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "MonitoringPolicy_organizationId_scope_active_idx" ON "MonitoringPolicy"("organizationId", "scope", "active");
CREATE INDEX "MonitoringPolicy_organizationId_departmentId_idx" ON "MonitoringPolicy"("organizationId", "departmentId");
CREATE INDEX "MonitoringPolicy_organizationId_employeeId_idx" ON "MonitoringPolicy"("organizationId", "employeeId");
CREATE INDEX "MonitoringPolicy_organizationId_deviceId_idx" ON "MonitoringPolicy"("organizationId", "deviceId");

CREATE TABLE "PolicyVersion" (
  "id" TEXT NOT NULL,
  "policyId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PolicyVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PolicyVersion_policyId_version_key" ON "PolicyVersion"("policyId", "version");
CREATE INDEX "PolicyVersion_policyId_createdAt_idx" ON "PolicyVersion"("policyId", "createdAt");
ALTER TABLE "PolicyVersion" ADD CONSTRAINT "PolicyVersion_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "MonitoringPolicy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PolicyException" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PolicyException_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PolicyException_organizationId_deviceId_expiresAt_idx" ON "PolicyException"("organizationId", "deviceId", "expiresAt");
ALTER TABLE "PolicyException"
  ADD CONSTRAINT "PolicyException_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PolicyException_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PolicyException_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "PolicyVersion" ("id", "policyId", "version", "snapshot")
SELECT 'policy_revision_' || md5(p."id"), p."id", p."version",
       jsonb_build_object('name', p."name", 'scope', 'ORGANIZATION', 'active', p."active",
         'idleThresholdSeconds', p."idleThresholdSeconds", 'warningSeconds', p."warningSeconds", 'autoLock', p."autoLock",
         'websiteAllowlist', ARRAY[]::TEXT[], 'websiteBlocklist', ARRAY[]::TEXT[],
         'applicationAllowlist', ARRAY[]::TEXT[], 'applicationBlocklist', ARRAY[]::TEXT[], 'workingHours', NULL)
FROM "MonitoringPolicy" p;

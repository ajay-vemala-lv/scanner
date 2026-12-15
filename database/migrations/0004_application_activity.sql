ALTER TYPE "PermissionName" ADD VALUE 'APPLICATION_ACTIVITY_READ';

CREATE TABLE "ApplicationActivity" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "employeeId" TEXT,
  "eventKey" TEXT NOT NULL,
  "executableName" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL,
  "endedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ApplicationActivity_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ApplicationActivity_organizationId_eventKey_key" ON "ApplicationActivity"("organizationId", "eventKey");
CREATE INDEX "ApplicationActivity_organizationId_startedAt_idx" ON "ApplicationActivity"("organizationId", "startedAt");
CREATE INDEX "ApplicationActivity_organizationId_executableName_startedAt_idx" ON "ApplicationActivity"("organizationId", "executableName", "startedAt");
CREATE INDEX "ApplicationActivity_deviceId_startedAt_idx" ON "ApplicationActivity"("deviceId", "startedAt");
ALTER TABLE "ApplicationActivity"
  ADD CONSTRAINT "ApplicationActivity_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ApplicationActivity_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ApplicationActivity_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

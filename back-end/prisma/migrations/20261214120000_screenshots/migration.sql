CREATE TABLE "Screenshot" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "employeeId" TEXT,
  "eventKey" TEXT NOT NULL,
  "imageData" BYTEA NOT NULL,
  "capturedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Screenshot_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Screenshot_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Screenshot_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Screenshot_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Screenshot_organizationId_eventKey_key" ON "Screenshot"("organizationId", "eventKey");
CREATE INDEX "Screenshot_organizationId_capturedAt_idx" ON "Screenshot"("organizationId", "capturedAt");
CREATE INDEX "Screenshot_deviceId_capturedAt_idx" ON "Screenshot"("deviceId", "capturedAt");
ALTER TABLE "MonitoringPolicy" ALTER COLUMN "idleThresholdSeconds" SET DEFAULT 330;

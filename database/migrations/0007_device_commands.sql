ALTER TYPE "PermissionName" ADD VALUE 'DEVICE_COMMAND';
CREATE TYPE "DeviceCommandType" AS ENUM ('LOCK_WORKSTATION');
CREATE TYPE "DeviceCommandStatus" AS ENUM ('PENDING', 'ACKNOWLEDGED', 'FAILED', 'EXPIRED');
CREATE TABLE "DeviceCommand" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "requestedById" TEXT,
  "type" "DeviceCommandType" NOT NULL,
  "status" "DeviceCommandStatus" NOT NULL DEFAULT 'PENDING',
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "completedAt" TIMESTAMP(3),
  "result" TEXT,
  CONSTRAINT "DeviceCommand_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DeviceCommand_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "DeviceCommand_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "DeviceCommand_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "DeviceCommand_organizationId_requestedAt_idx" ON "DeviceCommand"("organizationId", "requestedAt");
CREATE INDEX "DeviceCommand_deviceId_status_expiresAt_idx" ON "DeviceCommand"("deviceId", "status", "expiresAt");
ALTER TABLE "Notification" ADD COLUMN "deviceCommandId" TEXT;
CREATE UNIQUE INDEX "Notification_deviceCommandId_key" ON "Notification"("deviceCommandId");
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_deviceCommandId_fkey" FOREIGN KEY ("deviceCommandId") REFERENCES "DeviceCommand"("id") ON DELETE SET NULL ON UPDATE CASCADE;

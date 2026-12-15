ALTER TABLE "MonitoringPolicy"
  ADD COLUMN "captureScreenshots" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "screenshotIntervalSeconds" INTEGER NOT NULL DEFAULT 300;

ALTER TABLE "MonitoringPolicy"
  ALTER COLUMN "idleThresholdSeconds" SET DEFAULT 300;

ALTER TABLE "PolicyViolation" ADD COLUMN "eventKey" TEXT;

CREATE UNIQUE INDEX "PolicyViolation_organizationId_eventKey_key"
  ON "PolicyViolation"("organizationId", "eventKey");

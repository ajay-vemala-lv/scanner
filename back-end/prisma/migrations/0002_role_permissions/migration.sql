-- CreateEnum
CREATE TYPE "PermissionName" AS ENUM ('DASHBOARD_READ', 'EMPLOYEE_READ', 'EMPLOYEE_WRITE', 'DEPARTMENT_READ', 'DEPARTMENT_WRITE', 'DEVICE_READ', 'DEVICE_ENROLL', 'DEVICE_REVOKE', 'BROWSER_ACTIVITY_READ', 'ROLE_PERMISSION_MANAGE');

-- CreateTable
CREATE TABLE "RolePermission" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "role" "RoleName" NOT NULL,
    "permission" "PermissionName" NOT NULL,
    "allowed" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RolePermission_organizationId_role_permission_key" ON "RolePermission"("organizationId", "role", "permission");

-- CreateIndex
CREATE INDEX "RolePermission_organizationId_role_idx" ON "RolePermission"("organizationId", "role");

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
